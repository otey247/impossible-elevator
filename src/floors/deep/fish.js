import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { clipShader } from '../common.js';
import { U, WATER_GLSL, PRESS_GLSL, patchUnderwater, animatedDepthMaterial } from './env.js';

const TAU = Math.PI * 2;

/** A fish, nose at +x, 1 long, narrow in z. uv.x runs from the tail tip (0) to the nose (1); uv.y is 1 on fins. */
function fishGeometry({ depth = 0.17, width = 0.42, rings = 6, radial = 6, fork = 0.6, tail = 0.16 } = {}) {
  const pos = [], uv = [], idx = [], body = [];
  for (let i = 0; i <= rings; i++) {
    const t = (i / rings) ** 0.9, x = -0.32 + t * 0.82;
    const h = i === rings ? 0.012 : depth * Math.sin(Math.PI * (0.07 + 0.86 * t ** 0.85)) ** 0.8;
    body.push(Array.from({ length: radial }, (_, j) => { const a = (j + 0.5) / radial * TAU, c = Math.sin(a); pos.push(x, c * h * (c < 0 ? 1 : 0.94), Math.cos(a) * h * width); uv.push(x + 0.5, 0); return pos.length / 3 - 1; }));
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < radial; j++) { const a = body[i][j], b = body[i][(j + 1) % radial], c = body[i + 1][j], d = body[i + 1][(j + 1) % radial]; idx.push(a, c, b, b, c, d); }
  const fin = (...pts) => { const o = pos.length / 3; for (const [x, y] of pts) { pos.push(x, y, 0); uv.push(x + 0.5, 1); } for (let i = 1; i < pts.length - 1; i++) idx.push(o, o + i, o + i + 1); };
  const notch = -0.5 + fork * 0.1;
  fin([-0.29, 0.02], [-0.5, tail], [notch, 0], [-0.5, -tail], [-0.29, -0.02]);
  fin([0.18, depth * 0.8], [0.02, depth * 1.42], [-0.2, depth * 1.05], [-0.26, depth * 0.4]);
  fin([-0.02, -depth * 0.85], [-0.12, -depth * 1.35], [-0.25, -depth * 0.4]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* ---------------- where each fish of a school is, and which way it faces ---------------- */
const COMMON = /* glsl */`
  attribute vec4 aA, aB; // aB: scale, phase, random, random
  uniform float uWiggle, uScale, uFear; uniform vec3 uAvoid;
  varying vec4 vFish; varying float vVar;
  mat3 fishBasis(vec3 F, float roll) {
    vec3 Z = normalize(cross(F, vec3(0.0, 1.0, 0.0))), Y = cross(Z, F);
    float c = cos(roll), s = sin(roll);
    return mat3(F, Y * c + Z * s, Z * c - Y * s);
  }
  void place(inout vec3 p, inout vec3 n, vec3 P, vec3 F, float roll, float phase, float amp) {
    vec3 dv = P - uAvoid; float dd = length(dv), push = smoothstep(3.4, 0.7, dd); // part around the visitor
    dv /= max(dd, 1e-3); P += dv * push * 1.5; F = normalize(F + dv * push * 0.7); amp += push;
    vFish = vec4(p.xy, uv.y, phase); vVar = aB.z;
    float k = pow(clamp(1.0 - uv.x, 0.0, 1.0), 1.6), w = phase - uv.x * 6.0;
    p.z += sin(w) * amp * k * 0.22 + sin(phase - 1.2) * amp * 0.012;
    n = normalize(n - vec3(0.0, 0.0, cos(w) * amp * k * 1.3 * n.x));
    mat3 B = fishBasis(F, roll);
    p = B * (p * aB.x * uScale) + P; n = B * n;
  }`;
/** A ball turning about a drifting centre; waves of turning run through it and flash. aA: radius, angle, height, speed. */
const BALL = /* glsl */`${COMMON}
  uniform vec3 uCenter; uniform float uRadius, uHeight, uSpin;
  void fishXform(inout vec3 p, inout vec3 n) {
    float r = uRadius * (0.35 + 0.65 * aA.x) * (1.0 + 0.18 * sin(uTime * 0.21 + aB.w * 6.0)), th = aA.y + uTime * uSpin * aA.w / max(r, 0.5), h = (aA.z - 0.5) * uHeight;
    vec3 c = uCenter + vec3(sin(h * 0.35 + uTime * 0.15) * 0.8, 0.0, cos(h * 0.3 + uTime * 0.12) * 0.8);
    vec3 P = c + vec3(cos(th) * r, h + sin(th * 2.0 + aB.w * 6.0) * 0.35 + sin(uTime * 0.9 + aB.w * 13.0) * 0.25, sin(th) * r);
    vec3 F = normalize(vec3(-sin(th), 0.24 * cos(th * 2.0 + aB.w * 6.0) / max(r, 0.5), cos(th)));
    float wave = pow(0.5 + 0.5 * sin(uTime * 1.1 - th * 2.0 + h * 1.6), 6.0);
    place(p, n, P, F, -0.3 + wave * 1.1 + (aB.w - 0.5) * 0.4, uTime * uWiggle * (1.0 + aA.w * 0.3) + aB.y, 1.0);
  }`;
/** A river of fish along a looping path. aA: place along it, sideways, up, speed. */
const RIVER = /* glsl */`${COMMON}
  uniform vec3 uC, uAmp; uniform float uSpeed;
  void fishXform(inout vec3 p, inout vec3 n) {
    float s = aA.x + uTime * uSpeed * (1.0 + aA.w * 0.04), breathe = 1.0 + 0.3 * sin(uTime * 0.5 + aA.x * 3.0);
    vec3 P = uC + uAmp * vec3(sin(s), sin(3.0 * s + 0.7), sin(2.0 * s)), F = normalize(uAmp * vec3(cos(s), 3.0 * cos(3.0 * s + 0.7), 2.0 * cos(2.0 * s)));
    vec3 Z = normalize(cross(F, vec3(0.0, 1.0, 0.0)));
    P += (Z * aA.y + cross(Z, F) * aA.z) * breathe + vec3(sin(uTime * 0.8 + aB.w * 9.0), sin(uTime * 0.6 + aB.w * 5.0) * 0.5, cos(uTime * 0.7 + aB.w * 7.0)) * 0.2;
    float wave = pow(0.5 + 0.5 * sin(uTime * 0.8 + s * 14.0), 8.0);
    place(p, n, P, F, wave * 0.8 * sign(aB.w - 0.3), uTime * uWiggle + aB.y, 1.0);
  }`;
/** Fish about their business near a home on the reef. aA: home, roaming radius. aC: colour, speed. */
const HOME = /* glsl */`${COMMON}${PRESS_GLSL}
  attribute vec4 aC; varying vec3 vHue;
  void fishXform(inout vec3 p, inout vec3 n) {
    float t = uTime * aC.w + aB.w * 10.0, u = t * 1.7 + aB.w, v = t * 0.6 + aB.w * 2.0;
    vec3 P = aA.xyz + vec3(sin(t), sin(u) * 0.25, sin(v) * 0.8) * aA.w * (1.0 - 0.7 * uFear), F = normalize(vec3(cos(t), 0.4 * cos(u), 0.48 * cos(v)) + vec3(1e-4, 0.0, 0.0));
    float bolt = smoothstep(aB.w * 0.5, aB.w * 0.5 + 0.5, uFear); P.y -= bolt * (0.35 + 1.1 * fract(aB.w * 7.7)); // down between the corals
    F = normalize(F - vec3(0.0, 2.4 * bolt * (1.0 - bolt), 0.0));
    p *= standing(P); vHue = aC.rgb;
    place(p, n, P, F, 0.0, uTime * uWiggle * (0.7 + aC.w) + aB.y, 0.8 + 3.0 * bolt * (1.0 - bolt));
  }`;

/* ---------------- skins: vFish.xy is the point on the fish ---------------- */
const EYE = 'float eye = length((vFish.xy - vec2(0.375, 0.022)) * vec2(1.0, 1.0)); c = mix(c, mix(vec3(0.01), vec3(0.8, 0.75, 0.55), smoothstep(0.014, 0.022, eye)), 1.0 - smoothstep(0.026, 0.034, eye));';
const SILVER = `{ float y = vFish.y; vec3 c = mix(vec3(0.80, 0.86, 0.88), vec3(0.05, 0.13, 0.17), smoothstep(0.045, 0.09, y)); c = mix(c, vec3(0.92, 0.80, 0.35), 0.5 * smoothstep(0.012, 0.0, abs(y - 0.042))); if (vFish.z > 0.5) c = vec3(0.32, 0.40, 0.42); ${EYE} diffuseColor.rgb = c * (0.8 + 0.3 * vVar); }`;
const FUSILIER = `{ float y = vFish.y; vec3 c = mix(vec3(0.62, 0.74, 0.84), vec3(0.03, 0.20, 0.62), smoothstep(-0.03, 0.05, y)); float yel = max(smoothstep(-0.20, -0.30, vFish.x), smoothstep(0.055, 0.075, y) * smoothstep(0.35, 0.2, vFish.x)); c = mix(c, vec3(1.0, 0.72, 0.03), yel); ${EYE} diffuseColor.rgb = c * (0.8 + 0.3 * vVar); }`;
const REEF = `{ float y = vFish.y, kind = fract(vVar * 7.31); vec3 c = vHue;
  float bars = smoothstep(0.35, 0.45, abs(fract(vFish.x * 3.3 + 0.12) - 0.5)); // clowns and sergeants
  if (kind > 0.72) c = mix(c, vec3(0.95, 0.95, 0.9), bars); else if (kind > 0.5) c = mix(c, vec3(1.0, 0.78, 0.08), smoothstep(-0.05, -0.2, vFish.x + y)); else c = mix(c, min(c * 0.55 + 0.42, 1.0), smoothstep(0.02, -0.10, y));
  if (vFish.z > 0.5) c = mix(c * 0.85, c * 1.25 + 0.05, smoothstep(0.1, 0.25, abs(y))); ${EYE} diffuseColor.rgb = c; }`;

const NORMAL = '{ vec3 pp = position; fishXform(pp, objectNormal); }', POSITION = '{ vec3 nn = vec3(0.0, 1.0, 0.0); fishXform(transformed, nn); }';

/** One school in one draw. `fill(i, set)` calls set(name, ...values) for fish i. */
function school(world, geo, count, sizes, fill, pars, uniforms, skin, { metal, rough, cast = false, glint = 0 }) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = geo.index;
  for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, geo.getAttribute(k));
  const data = Object.fromEntries(sizes.map((k) => [k, new Float32Array(count * 4)]));
  for (let i = 0; i < count; i++) fill(i, (k, ...v) => data[k].set(v, i * 4));
  for (const k of sizes) g.setAttribute(k, new THREE.InstancedBufferAttribute(data[k], 4));
  g.instanceCount = count;
  const mesh = new THREE.Mesh(g, patchUnderwater(new THREE.MeshStandardMaterial({ metalness: metal, roughness: rough, side: THREE.DoubleSide }), {
    vertexPars: pars, normalBegin: NORMAL, vertexBegin: POSITION, uniforms, causticScale: 0.8,
    fragPars: `varying vec4 vFish; varying float vVar;${pars === HOME ? 'varying vec3 vHue;' : ''}`,
    fragColor: skin, fragRough: 'if (vFish.z > 0.5) metalnessFactor = 0.0;',
    // scales are little mirrors: a flank that swings toward the light flashes
    fragEmissive: glint ? `{ vec3 fn = normalize(vDeepWN), h = normalize(uSunDir - normalize(vDeepWP - cameraPosition)); float f = pow(max(abs(dot(fn, h)), 0.0), 40.0) * step(vFish.z, 0.5); totalEmissiveRadiance += vec3(0.95, 1.0, 0.95) * f * ${glint.toFixed(2)} * deepDaylight(vDeepWP.y); }` : '',
  }));
  mesh.frustumCulled = false;
  mesh.castShadow = cast;
  if (cast) mesh.customDepthMaterial = animatedDepthMaterial({ vertexPars: pars, vertexBegin: POSITION, uniforms });
  world.add(mesh);
}

/** homes: [{ x, y, z, r?, s?, c?, v? }] for the reef fish; the rest swim in two schools. */
export function buildFish(world, { swirlCenter, streamCenter, homes, quality }) {
  const avoid = { value: new THREE.Vector3(0, -100, 0) }, fear = { value: 0 }, rnd = mulberry32(31), dens = quality === 'high' ? 1 : 0.5;
  const swirl = { uCenter: { value: swirlCenter.clone() }, uRadius: { value: 2.6 }, uHeight: { value: 3.0 }, uSpin: { value: 1.35 }, uScale: { value: 0.27 }, uWiggle: { value: 11 }, uAvoid: avoid, uFear: fear };
  const small = fishGeometry({ depth: 0.125, width: 0.42, rings: 5 });
  school(world, small, 560 * dens | 0, ['aA', 'aB'], (i, set) => {
    set('aA', Math.sqrt(rnd()), rnd() * TAU, (rnd() + rnd() + rnd()) / 3, 0.9 + rnd() * 0.2); set('aB', 0.8 + rnd() * 0.4, rnd() * TAU, rnd(), rnd());
  }, BALL, swirl, SILVER, { metal: 0.75, rough: 0.3, cast: quality === 'high', glint: 1.6 });
  const river = { uC: { value: streamCenter.clone() }, uAmp: { value: new THREE.Vector3(24, 1.5, 7) }, uSpeed: { value: 0.07 }, uScale: { value: 0.36 }, uWiggle: { value: 8 }, uAvoid: avoid, uFear: fear };
  school(world, small, 240 * dens | 0, ['aA', 'aB'], (i, set) => {
    const r = Math.sqrt(rnd()) * 1.6, a = rnd() * TAU;
    set('aA', rnd() * 1.5, Math.cos(a) * r * 1.4, Math.sin(a) * r * 0.7, rnd()); set('aB', 0.75 + rnd() * 0.5, rnd() * TAU, rnd(), rnd());
  }, RIVER, river, FUSILIER, { metal: 0.2, rough: 0.42, glint: 0.5 });
  if (quality !== 'high') homes = homes.filter((h, i) => h.k === 0.11 || i % 2);
  const HUES = [[1.0, 0.72, 0.03], [1.0, 0.30, 0.03], [0.05, 0.22, 0.85], [0.92, 0.9, 0.85], [0.85, 0.10, 0.12], [0.45, 0.12, 0.62], [0.03, 0.05, 0.10]];
  school(world, fishGeometry({ depth: 0.23, width: 0.36, rings: 5, radial: 5, fork: 0.2, tail: 0.13 }), homes.length, ['aA', 'aB', 'aC'], (i, set) => {
    const h = homes[i];
    set('aA', h.x, h.y, h.z, h.r ?? 0.4 + rnd() * 1.4); set('aB', h.s ?? 0.7 + rnd() * 0.6, rnd() * TAU, h.k ?? rnd(), rnd()); set('aC', ...(h.c || HUES[Math.floor(rnd() * HUES.length)]), h.v ?? 0.25 + rnd() * 0.35);
  }, HOME, { uScale: { value: 0.2 }, uWiggle: { value: 7 }, uAvoid: avoid, uFear: fear }, REEF, { metal: 0.05, rough: 0.45 });
  return { avoid, fear, swirl, river };
}

/* ---------------- jellyfish: glass bells with a light of their own, in the shade ---------------- */
export function jellies(spots) {
  const pos = [], att = [], idx = [], A = 24, B = 9;
  // the bell, turned under at the rim
  for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) { const t = j / B, a = i / A * TAU, k = t * 1.95, r = Math.sin(k) * 0.5, y = Math.cos(k) * 0.36; pos.push(Math.cos(a) * r, y, Math.sin(a) * r); att.push(t, 0); }
  for (let j = 0; j < B; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, b = a + A + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  // four frilled arms and a fringe of threads
  const ribbon = (ang, r0, w, len, n, kind) => { const o = pos.length / 3; for (let i = 0; i <= n; i++) for (const e of [-1, 1]) { const t = i / n, r = r0 * (1 - 0.3 * t); pos.push(Math.cos(ang) * r - Math.sin(ang) * e * w * (1 - t * 0.7), -0.05 - t * len, Math.sin(ang) * r + Math.cos(ang) * e * w * (1 - t * 0.7)); att.push(t, kind); if (i < n && e < 0) { const b = o + i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } } };
  for (let i = 0; i < 4; i++) ribbon(i / 4 * TAU, 0.08, 0.07, 1.1, 10, 1);
  for (let i = 0; i < 20; i++) ribbon((i + 0.5) / 20 * TAU, 0.42, 0.006, 1.5 + (i * 7 % 5) * 0.2, 9, 2);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(att, 2)); g.setIndex(idx);
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap(([x, y, z, s]) => [x, y, z, s])), 4));
  g.instanceCount = spots.length;
  const mat = clipShader({
    uniforms: U,
    vertexShader: /* glsl */`
      attribute vec2 aT; attribute vec4 aAt; uniform float uTime; varying vec3 vWP, vN, vP; varying vec3 vT;
      void main() {
        float seed = fract(aAt.x * 3.17 + aAt.z * 1.71), ph = uTime * (0.9 + seed * 0.4) + seed * 20.0, beat = pow(0.5 + 0.5 * sin(ph), 2.0);
        vec3 p = position; vP = p;
        if (aT.y < 0.5) { p.xz *= 1.0 - beat * 0.26 * aT.x; p.y *= 1.0 + beat * 0.18; }
        else { p.xz *= 1.0 - beat * 0.2 * (1.0 - aT.x); float t = aT.x; p.xz += vec2(sin(ph - t * 3.6 + p.x * 5.0), cos(ph * 0.8 - t * 3.0 + p.z * 5.0)) * 0.16 * t; if (aT.y < 1.5) p.xz += vec2(sin(t * 26.0 + ph), cos(t * 22.0 - ph)) * 0.025; }
        float lean = sin(seed * 40.0) * 0.35; p.xy = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * p.xy;
        vec3 wp = aAt.xyz + p * aAt.w + vec3(sin(uTime * 0.07 + seed * 9.0) * 1.2, sin(uTime * 0.11 + seed * 6.0) * 0.8 - cos(ph) * 0.06, cos(uTime * 0.06 + seed * 5.0) * 1.2);
        vWP = wp; vN = normalize(vec3(position.x, position.y * 1.6 + 0.1, position.z)); vT = vec3(aT, seed);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${WATER_GLSL}
      varying vec3 vWP, vN, vP, vT;
      void main() {
        vec3 V = vWP - cameraPosition; float d = length(V); V /= d;
        vec3 hue = mix(vec3(0.95, 0.42, 0.72), vec3(0.45, 0.62, 1.0), smoothstep(0.35, 0.65, vT.z)), c;
        if (vT.y < 0.5) {
          float rim = pow(1.0 - abs(dot(V, vN)), 2.2), a = atan(vP.z, vP.x);
          float organ = smoothstep(0.05, 0.0, abs(length(fract(vP.xz * 2.4 + 0.5) - 0.5) - 0.24)) * smoothstep(0.55, 0.25, vT.x); // the four rings
          float ribs = pow(abs(cos(a * 8.0)), 24.0) * smoothstep(0.25, 0.9, vT.x);
          c = hue * (0.05 + 0.75 * rim + 0.35 * organ + 0.18 * ribs) + vec3(0.7, 0.9, 1.0) * 0.5 * smoothstep(0.88, 0.97, vT.x) * (0.4 + 0.6 * pow(abs(cos(a * 16.0)), 4.0));
        } else c = hue * (vT.y < 1.5 ? 0.22 : 0.4) * (1.0 - vT.x) * (0.7 + 0.3 * sin(vT.x * 60.0));
        gl_FragColor = vec4(c * exp(-d * uAbsorb) * smoothstep(0.4, 1.5, d), 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false; m.renderOrder = 9; m.name = 'jellyfish';
  return m;
}
