import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { patchUnderwater, animatedDepthMaterial } from './env.js';

const TAU = Math.PI * 2;

/**
 * Low-poly fish, forward +x, length 1 (x in [-0.5, 0.5]), laterally compressed.
 * uv.x = along-body coordinate s (0 tail tip .. 1 nose), uv.y = 1 on fins.
 */
export function fishGeometry({ depth = 0.17, width = 0.42, rings = 10, radial = 8, forked = true } = {}) {
  const pos = [], uv = [], idx = [];
  const body = [];
  for (let i = 0; i <= rings; i++) {
    const s = 0.1 + (i / rings) * 0.9; // body from peduncle (0.1) to nose (1.0)
    const x = s - 0.5 - 0.1;
    const t = (s - 0.1) / 0.9;
    let hh = depth * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04)), 0.7);
    if (t < 0.18) hh *= 0.35 + 0.65 * t / 0.18;
    if (i === rings) hh = 0.004;
    const hw = hh * width;
    const ringIdx = [];
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU;
      const cy = Math.sin(a), cz = Math.cos(a);
      const belly = cy < 0 ? 0.92 : 1.0;
      ringIdx.push(pos.length / 3);
      pos.push(x, cy * hh * belly + hh * 0.05, cz * hw);
      uv.push(s, 0);
    }
    body.push(ringIdx);
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < radial; j++) {
    const a = body[i][j], b = body[i][(j + 1) % radial], c = body[i + 1][j], d = body[i + 1][(j + 1) % radial];
    idx.push(a, c, b, b, c, d);
  }
  // tail cap
  const tc = pos.length / 3; pos.push(-0.5, 0.0, 0); uv.push(0.08, 0);
  for (let j = 0; j < radial; j++) idx.push(tc, body[0][j], body[0][(j + 1) % radial]);
  // fins: double sided triangles (vertical plane)
  const tri = (pts) => {
    const base = pos.length / 3;
    for (const [x, y, s] of pts) { pos.push(x, y, 0); uv.push(s, 1); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 1);
  };
  const tx = -0.42;
  if (forked) {
    tri([[tx, 0.0, 0.1], [-0.68, 0.17, 0.0], [-0.56, 0.0, 0.03]]);
    tri([[tx, 0.0, 0.1], [-0.56, 0.0, 0.03], [-0.68, -0.15, 0.0]]);
    tri([[tx + 0.02, 0.02, 0.1], [tx - 0.04, 0.04, 0.08], [-0.68, 0.17, 0.0]]);
    tri([[tx + 0.02, -0.02, 0.1], [-0.68, -0.15, 0.0], [tx - 0.04, -0.04, 0.08]]);
  } else {
    tri([[tx, 0.0, 0.1], [-0.66, 0.15, 0.0], [-0.66, -0.15, 0.0]]);
  }
  tri([[0.05, depth * 0.9, 0.55], [-0.14, depth * 1.35, 0.45], [-0.2, depth * 0.6, 0.4]]); // dorsal
  tri([[-0.08, -depth * 0.75, 0.42], [-0.22, -depth * 1.05, 0.35], [-0.26, -depth * 0.45, 0.32]]); // anal
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* Shared GLSL: orient a fish (local +x forward) along F, wiggle its tail. */
const FISH_COMMON = /* glsl */`
  attribute vec4 aA; attribute vec4 aB;
  uniform float uWiggle; uniform vec3 uAvoid;
  varying vec2 vFishUv; varying float vFishVar;
  mat3 fishBasis(vec3 F, float roll){
    vec3 Z = normalize(cross(F, vec3(0.0, 1.0, 0.0)));
    vec3 U = cross(Z, F);
    float c = cos(roll), s = sin(roll);
    vec3 U2 = U * c + Z * s; vec3 Z2 = Z * c - U * s;
    return mat3(F, U2, Z2);
  }
  void fishLocal(inout vec3 p, inout vec3 n, float phase, float amp){
    float s = uv.x;
    float k = pow(clamp(1.0 - s, 0.0, 1.0), 1.6);
    float w = sin(phase - s * 6.0);
    p.z += w * amp * k * 0.22;
    p.z += sin(phase - 1.2) * amp * 0.012; // head counter-sway
    // rotate normal approx by local slope
    float sl = cos(phase - s * 6.0) * amp * k * 0.22 * 6.0;
    n = normalize(n + vec3(0.0, 0.0, -sl * n.x));
  }
`;

/* School that swirls around a moving centre (a living tornado / bait ball). */
const SWIRL_PARS = FISH_COMMON + /* glsl */`
  uniform vec3 uCenter; uniform float uRadius, uHeight, uSpin, uScale;
  void fishXform(inout vec3 p, inout vec3 n){
    // aA: x=radius frac, y=angle0, z=height frac, w=speed factor ; aB: x=scale, y=phase, z=colour var, w=seed
    float spin = uSpin * aA.w;
    float r = uRadius * (0.35 + 0.65 * aA.x) * (1.0 + 0.18 * sin(uTime * 0.21 + aB.w * 6.0));
    float th = aA.y + uTime * spin / max(r, 0.5);
    float h = (aA.z - 0.5) * uHeight;
    // the ring tilts and breathes; layers shear
    vec3 c = uCenter + vec3(sin(h * 0.35 + uTime * 0.15) * 0.8, 0.0, cos(h * 0.3 + uTime * 0.12) * 0.8);
    float wob = sin(uTime * 0.9 + aB.w * 13.0) * 0.25;
    vec3 P = c + vec3(cos(th) * r, h + sin(th * 2.0 + aB.w * 6.0) * 0.35 + wob, sin(th) * r);
    vec3 F = normalize(vec3(-sin(th), 0.12 * cos(th * 2.0 + aB.w * 6.0) * 2.0 / max(r, 0.5), cos(th)) * sign(spin));
    // avoid the diver
    vec3 dv = P - uAvoid; float dd = length(dv);
    float push = smoothstep(3.2, 0.6, dd);
    P += dv / max(dd, 1e-3) * push * 1.4;
    F = normalize(F + dv / max(dd, 1e-3) * push * 0.8);
    float phase = uTime * uWiggle * (1.0 + aA.w * 0.3) + aB.y;
    fishLocal(p, n, phase, 1.0 + push);
    mat3 B = fishBasis(F, -0.35 * sign(spin));
    float sc = aB.x * uScale;
    p = B * (p * sc) + P;
    n = B * n;
    vFishUv = uv; vFishVar = aB.z;
  }
`;

/* School that streams along a looping Lissajous path (a river of fish). */
const STREAM_PARS = FISH_COMMON + /* glsl */`
  uniform vec3 uC; uniform vec3 uAmp; uniform float uSpeed, uScale, uPhi;
  vec3 pathP(float s){ return uC + vec3(uAmp.x * sin(s), uAmp.y * sin(3.0 * s + uPhi), uAmp.z * sin(2.0 * s)); }
  vec3 pathD(float s){ return vec3(uAmp.x * cos(s), 3.0 * uAmp.y * cos(3.0 * s + uPhi), 2.0 * uAmp.z * cos(2.0 * s)); }
  void fishXform(inout vec3 p, inout vec3 n){
    // aA: x=s0, y=lateral, z=vertical, w=speed ; aB: x=scale, y=phase, z=var, w=seed
    float s = aA.x + uTime * uSpeed * (1.0 + aA.w * 0.04);
    vec3 P = pathP(s);
    vec3 F = normalize(pathD(s));
    vec3 Z = normalize(cross(F, vec3(0.0, 1.0, 0.0)));
    vec3 Y = cross(Z, F);
    float breathe = 1.0 + 0.3 * sin(uTime * 0.5 + aA.x * 3.0);
    P += Z * aA.y * breathe + Y * aA.z * breathe;
    P += vec3(sin(uTime * 0.8 + aB.w * 9.0), sin(uTime * 0.6 + aB.w * 5.0) * 0.5, cos(uTime * 0.7 + aB.w * 7.0)) * 0.2;
    vec3 dv = P - uAvoid; float dd = length(dv);
    float push = smoothstep(3.5, 0.8, dd);
    P += dv / max(dd, 1e-3) * push * 1.6;
    F = normalize(F + dv / max(dd, 1e-3) * push * 0.6);
    float phase = uTime * uWiggle + aB.y;
    fishLocal(p, n, phase, 1.0 + push);
    mat3 B = fishBasis(F, 0.0);
    p = B * (p * aB.x * uScale) + P;
    n = B * n;
    vFishUv = uv; vFishVar = aB.z;
  }
`;

/* Reef fish pottering around a home point. */
const REEF_PARS = FISH_COMMON + /* glsl */`
  uniform float uScale;
  attribute vec4 aC;
  varying vec3 vFishCol;
  void fishXform(inout vec3 p, inout vec3 n){
    // aA: xyz = home, w = radius ; aB: x scale, y phase, z var, w seed ; aC: rgb colour, w speed
    float t = uTime * aC.w + aB.w * 10.0;
    vec3 off = vec3(sin(t) * aA.w, sin(t * 1.7 + aB.w) * 0.25 * aA.w, sin(t * 0.6 + aB.w * 2.0) * aA.w * 0.8);
    vec3 d = vec3(cos(t) * aA.w, 1.7 * cos(t * 1.7 + aB.w) * 0.25 * aA.w, 0.6 * cos(t * 0.6 + aB.w * 2.0) * aA.w * 0.8);
    vec3 P = aA.xyz + off;
    vec3 F = normalize(d + vec3(1e-4, 0.0, 0.0));
    float phase = uTime * uWiggle * (0.7 + aC.w) + aB.y;
    fishLocal(p, n, phase, 0.8);
    mat3 B = fishBasis(F, 0.0);
    p = B * (p * aB.x * uScale) + P;
    n = B * n;
    vFishUv = uv; vFishVar = aB.z; vFishCol = aC.rgb;
  }
`;

const XFORM_NORMAL = '{ vec3 pp = position; fishXform(pp, objectNormal); }';
const XFORM_POS = '{ vec3 nn = vec3(0.0, 1.0, 0.0); fishXform(transformed, nn); }';

function schoolMesh(geo, count, attrs, pars, uniforms, colorGLSL, { metal = 0.6, rough = 0.32, extra = {} } = {}) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = geo.index;
  for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, geo.getAttribute(k));
  for (const [k, [arr, size]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(arr, size));
  g.instanceCount = count;
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: metal, roughness: rough, side: THREE.DoubleSide, ...extra }), {
    vertexPars: pars, normalBegin: XFORM_NORMAL, vertexBegin: XFORM_POS, uniforms,
    fragPars: 'varying vec2 vFishUv; varying float vFishVar;' + (pars.includes('vFishCol') ? 'varying vec3 vFishCol;' : ''),
    fragColor: colorGLSL,
    causticScale: 0.8,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.customDepthMaterial = animatedDepthMaterial({ vertexPars: pars, vertexBegin: XFORM_POS, uniforms });
  return mesh;
}

// colour by local position: dark back, silver flank, white belly
const SILVER = /* glsl */`
  {
    float y = vFishUv.y;
    // we stored nothing for height; use the view-independent world normal instead
    float up = normalize(vDeepWN).y;
    vec3 back = vec3(0.04, 0.11, 0.15), flank = vec3(0.36, 0.42, 0.46), belly = vec3(0.52, 0.56, 0.58);
    vec3 c = mix(flank, back, smoothstep(0.2, 0.75, up));
    c = mix(c, belly, smoothstep(-0.35, -0.8, up));
    c *= 0.85 + 0.3 * vFishVar;
    if (vFishUv.y > 0.5) c = vec3(0.35, 0.45, 0.5);
    diffuseColor.rgb = c;
  }
`;
const FUSILIER = /* glsl */`
  {
    float up = normalize(vDeepWN).y;
    vec3 c = mix(vec3(0.5, 0.56, 0.62), vec3(0.05, 0.18, 0.42), smoothstep(-0.25, 0.45, up));
    // yellow tail & dorsal stripe
    float tail = smoothstep(0.24, 0.1, vFishUv.x);
    c = mix(c, vec3(0.95, 0.75, 0.1), max(tail, smoothstep(0.55, 0.75, up) * smoothstep(0.3, 0.5, vFishUv.x) * 0.0));
    if (vFishUv.y > 0.5) c = mix(vec3(0.95, 0.72, 0.12), c, 0.3);
    c *= 0.85 + 0.3 * vFishVar;
    diffuseColor.rgb = c;
  }
`;
const REEF = /* glsl */`
  {
    float up = normalize(vDeepWN).y;
    vec3 c = vFishCol;
    // pattern: vertical bars for some, pale belly for all
    float bars = step(0.5, fract(vFishVar * 7.0)) * step(0.55, fract(vFishUv.x * 4.5 + 0.2));
    c = mix(c, vec3(0.95), bars * 0.8);
    c = mix(c, c * 0.5 + 0.4, smoothstep(-0.2, -0.8, up));
    if (vFishUv.y > 0.5) c *= 0.8;
    diffuseColor.rgb = c;
  }
`;

export function buildFish(world, { swirlCenter, streamCenter, reefHomes }) {
  const out = { meshes: [], uniforms: [] };
  const avoid = { value: new THREE.Vector3(0, -100, 0) };
  // ---- swirling bait ball ----
  {
    const N = 520, rnd = mulberry32(31);
    const aA = new Float32Array(N * 4), aB = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      aA[i * 4] = Math.sqrt(rnd()); aA[i * 4 + 1] = rnd() * TAU; aA[i * 4 + 2] = (rnd() + rnd() + rnd()) / 3; aA[i * 4 + 3] = 0.9 + rnd() * 0.2;
      aB[i * 4] = 0.8 + rnd() * 0.4; aB[i * 4 + 1] = rnd() * TAU; aB[i * 4 + 2] = rnd(); aB[i * 4 + 3] = rnd();
    }
    const u = { uCenter: { value: swirlCenter.clone() }, uRadius: { value: 2.6 }, uHeight: { value: 2.6 }, uSpin: { value: 1.35 }, uScale: { value: 0.24 }, uWiggle: { value: 11.0 }, uAvoid: avoid };
    const m = schoolMesh(fishGeometry({ depth: 0.15, width: 0.4, radial: 6, rings: 8 }), N, { aA: [aA, 4], aB: [aB, 4] }, SWIRL_PARS, u, SILVER, { metal: 0.3, rough: 0.45 });
    world.add(m); out.meshes.push(m); out.swirl = u;
  }
  // ---- streaming fusiliers ----
  {
    const N = 220, rnd = mulberry32(57);
    const aA = new Float32Array(N * 4), aB = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      const rr = Math.sqrt(rnd()) * 1.6, aa = rnd() * TAU;
      aA[i * 4] = rnd() * 1.5; aA[i * 4 + 1] = Math.cos(aa) * rr * 1.4; aA[i * 4 + 2] = Math.sin(aa) * rr * 0.7; aA[i * 4 + 3] = rnd();
      aB[i * 4] = 0.75 + rnd() * 0.5; aB[i * 4 + 1] = rnd() * TAU; aB[i * 4 + 2] = rnd(); aB[i * 4 + 3] = rnd();
    }
    const u = { uC: { value: streamCenter.clone() }, uAmp: { value: new THREE.Vector3(24, 1.5, 7) }, uSpeed: { value: 0.07 }, uScale: { value: 0.33 }, uPhi: { value: 0.7 }, uWiggle: { value: 8.0 }, uAvoid: avoid };
    const m = schoolMesh(fishGeometry({ depth: 0.13, width: 0.45, radial: 6, rings: 8 }), N, { aA: [aA, 4], aB: [aB, 4] }, STREAM_PARS, u, FUSILIER, { metal: 0.2, rough: 0.5 });
    world.add(m); out.meshes.push(m); out.stream = u;
  }
  // ---- reef fish ----
  {
    const N = reefHomes.length, rnd = mulberry32(77);
    const aA = new Float32Array(N * 4), aB = new Float32Array(N * 4), aC = new Float32Array(N * 4);
    const palette = [[0.95, 0.75, 0.08], [0.95, 0.42, 0.1], [0.1, 0.35, 0.85], [0.92, 0.9, 0.85], [0.85, 0.2, 0.25], [0.35, 0.8, 0.7], [0.6, 0.3, 0.75]];
    reefHomes.forEach((h, i) => {
      aA[i * 4] = h.x; aA[i * 4 + 1] = h.y; aA[i * 4 + 2] = h.z; aA[i * 4 + 3] = h.r ?? (0.4 + rnd() * 1.4);
      aB[i * 4] = h.s ?? (0.7 + rnd() * 0.6); aB[i * 4 + 1] = rnd() * TAU; aB[i * 4 + 2] = rnd(); aB[i * 4 + 3] = rnd();
      const c = h.c || palette[Math.floor(rnd() * palette.length)];
      aC[i * 4] = c[0]; aC[i * 4 + 1] = c[1]; aC[i * 4 + 2] = c[2]; aC[i * 4 + 3] = h.v ?? (0.25 + rnd() * 0.35);
    });
    const u = { uScale: { value: 0.2 }, uWiggle: { value: 7.0 }, uAvoid: avoid };
    const m = schoolMesh(fishGeometry({ depth: 0.26, width: 0.38, radial: 8, rings: 8, forked: false }), N, { aA: [aA, 4], aB: [aB, 4], aC: [aC, 4] }, REEF_PARS, u, REEF, { metal: 0.15, rough: 0.5 });
    m.castShadow = false;
    world.add(m); out.meshes.push(m); out.reef = u;
  }
  out.avoid = avoid;
  return out;
}
