import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLSL_NOISE, mulberry32, Simplex } from '../../core/noise.js';
import { FL_ENV_GLSL } from './sky.js';

const ni = (g) => (g.index ? g.toNonIndexed() : g);
const TAU = Math.PI * 2;

/** Normalise a geometry for merging: non-indexed, no uv, constant colour + grain direction attributes. */
function part(g, color, grain = [0, 1, 0]) {
  g = ni(g);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3), gr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c.set(color, i * 3); gr.set(grain, i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('aGrain', new THREE.BufferAttribute(gr, 3));
  return g;
}
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
const cyl = (r0, r1, h, seg = 10) => new THREE.CylinderGeometry(r1, r0, h, seg, 1);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);

/** Stick between two points. */
function rod(a, b, r0, r1 = r0, seg = 8) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = cyl(r0, r1, d.length(), seg);
  g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

/* ---------------- shared material patch: wood grain / paint + candle glow (in object space) --------------- */
const PROP_GLSL = /* glsl */`
  varying vec3 vLP; varying vec3 vLN; varying vec3 vGrain;
  uniform vec3 uCandle; uniform vec3 uCandleCol; uniform float uFlicker; uniform float uCandleOn;
`;
export function patchProp(mat, { fragColor = '', fragPars = '', candle = false, uniforms = {}, vertexPars = '', vertexBegin = '', normalBegin = '', env = 1, noise = true } = {}) {
  const sig = JSON.stringify([fragColor, fragPars, candle, vertexPars, vertexBegin, normalBegin, mat.type, env, noise]);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uCandle ??= { value: new THREE.Vector3() };
    shader.uniforms.uCandleCol ??= { value: new THREE.Color() };
    shader.uniforms.uFlicker ??= { value: 1 };
    shader.uniforms.uCandleOn ??= { value: candle ? 1 : 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PROP_GLSL}\n#ifdef USE_GRAIN\nattribute vec3 aGrain;\n#endif\n${vertexPars}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${normalBegin}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexBegin}\nvLP = transformed; vLN = objectNormal;\n#ifdef USE_GRAIN\nvGrain = aGrain;\n#else\nvGrain = vec3(0.0, 1.0, 0.0);\n#endif`);
    let fs = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PROP_GLSL}\n${noise ? GLSL_NOISE : ''}\n${FL_ENV_GLSL}\n${fragPars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${fragColor}`)
      // the sky (and its reflection) as image-based light, evaluated analytically
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( STANDARD ) && !defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
      {
        vec3 fwN = inverseTransformDirection( geometryNormal, viewMatrix );
        vec3 fwV = inverseTransformDirection( geometryViewDir, viewMatrix );
        vec3 fwR = reflect( -fwV, fwN );
        iblIrradiance += PI * flEnvDiffuse( fwN ) * ${(0.5 * env).toFixed(3)};
        radiance += mix( flEnv( fwR ), flEnvDiffuse( fwR ), sqrt( material.roughness ) ) * ${(0.5 * env).toFixed(3)};
      }
#endif`);
    if (candle) {
      fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          vec3 toC = uCandle - vLP; float dc = length(toC);
          float facing = max(dot(normalize(vLN), toC / max(dc, 1e-3)), 0.0) * 0.85 + 0.15;
          totalEmissiveRadiance += diffuseColor.rgb * uCandleCol * uFlicker * uCandleOn * facing / (1.0 + dc * dc * 22.0);
        }`);
    }
    shader.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => 'flats' + sig;
  return mat;
}

const WOOD_GLSL = /* glsl */`
  {
    vec3 gdir = normalize(vGrain);
    float t = dot(vLP, gdir);
    vec3 acr = vLP - gdir * t;
    float n = snoise(acr * 38.0 + gdir * (t * 2.2));
    float n2 = snoise(acr * 140.0 + gdir * (t * 9.0));
    float ring = sin(length(acr.xz + acr.y) * 160.0 + n * 3.0) * 0.5 + 0.5;
    float wood = 0.78 + 0.16 * n + 0.08 * n2 - 0.1 * ring * ring;
    diffuseColor.rgb *= wood;
  }
`;

/* -------------------------------------------------------------------------------------------- */
/* Table set for one: rustic table under a white linen cloth, a ladder-back chair, a candle.     */
/* All geometry is built in the set's local frame so the candle glow works on mirrored copies.   */
/* -------------------------------------------------------------------------------------------- */
export function tableForOne() {
  const group = new THREE.Group();
  group.name = 'table-for-one';
  const WOOD = [0.42, 0.25, 0.13], WOOD2 = [0.36, 0.21, 0.11];
  const TOP = 0.74, TS = 0.36; // table half size
  const candle = new THREE.Vector3(0.12, TOP + 0.02 + 0.115 + 0.02, 0.1);
  const uniforms = { uCandle: { value: candle }, uCandleCol: { value: new THREE.Color(1.0, 0.5, 0.18).multiplyScalar(0.85) }, uFlicker: { value: 1 } };

  // ---- table ----
  const woodParts = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const g = cyl(0.022, 0.016, TOP - 0.03, 8);
    woodParts.push(part(at(g, sx * (TS - 0.05), (TOP - 0.03) / 2, sz * (TS - 0.05)), WOOD2, [0, 1, 0]));
  }
  woodParts.push(part(at(box(TS * 2 - 0.12, 0.07, 0.018), 0, TOP - 0.07, TS - 0.05), WOOD2, [1, 0, 0]));
  woodParts.push(part(at(box(TS * 2 - 0.12, 0.07, 0.018), 0, TOP - 0.07, -TS + 0.05), WOOD2, [1, 0, 0]));
  woodParts.push(part(at(box(0.018, 0.07, TS * 2 - 0.12), TS - 0.05, TOP - 0.07, 0), WOOD2, [0, 0, 1]));
  woodParts.push(part(at(box(0.018, 0.07, TS * 2 - 0.12), -TS + 0.05, TOP - 0.07, 0), WOOD2, [0, 0, 1]));

  // ---- chair (facing -z, toward the horizon; its back to the elevator) ----
  const C = { x: -0.02, z: 0.62, seat: 0.45, w: 0.42, d: 0.4 };
  const legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const [sx, sz] of legs) {
    const back = sz > 0;
    const x = C.x + sx * (C.w / 2 - 0.02), z = C.z + sz * (C.d / 2 - 0.02);
    const h = back ? 0.9 : C.seat;
    const top = new THREE.Vector3(x + sx * 0.0, h, z + (back ? 0.07 : 0));
    woodParts.push(part(rod(new THREE.Vector3(x, 0, z + (back ? 0.02 : 0)), top, 0.018, back ? 0.014 : 0.016, 8), WOOD, [0, 1, 0]));
    if (back) { const f = new THREE.SphereGeometry(0.02, 8, 6); woodParts.push(part(at(f, top.x, top.y + 0.01, top.z), WOOD, [0, 1, 0])); }
  }
  // seat frame
  woodParts.push(part(at(box(C.w, 0.03, 0.03), C.x, C.seat, C.z - C.d / 2 + 0.02), WOOD, [1, 0, 0]));
  woodParts.push(part(at(box(C.w, 0.03, 0.03), C.x, C.seat, C.z + C.d / 2 - 0.02), WOOD, [1, 0, 0]));
  // ladder back: two gently curved slats
  for (let k = 0; k < 2; k++) {
    const y = 0.64 + k * 0.17, zz = C.z + C.d / 2 - 0.02 + (y / 0.9) * 0.07;
    const g = new THREE.BoxGeometry(C.w - 0.04, 0.05, 0.014, 8, 1, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + (p.getX(i) / (C.w / 2)) ** 2 * 0.025);
    g.computeVertexNormals();
    woodParts.push(part(at(g, C.x, y, zz), WOOD, [1, 0, 0]));
  }
  const woodGeo = mergeGeometries(woodParts);
  const woodMat = patchProp(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 }), { fragColor: WOOD_GLSL, candle: true, uniforms });
  woodMat.defines = { USE_GRAIN: '' };
  group.add(new THREE.Mesh(woodGeo, woodMat));

  // woven rush seat
  {
    const g = part(at(new THREE.BoxGeometry(C.w - 0.04, 0.025, C.d - 0.04, 1, 1, 1), C.x, C.seat + 0.008, C.z), [0.62, 0.5, 0.3], [1, 0, 0]);
    const m = patchProp(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), {
      candle: true, uniforms,
      fragColor: `{ vec2 q = vLP.xz * 70.0; float w1 = abs(fract(q.x + q.y) - 0.5), w2 = abs(fract(q.x - q.y) - 0.5);
        float weave = smoothstep(0.1, 0.4, min(w1, w2) + 0.12 * snoise(vLP * 30.0)); diffuseColor.rgb *= 0.65 + 0.4 * weave; }`,
    });
    group.add(new THREE.Mesh(g, m));
  }

  // ---- linen cloth draped over the table ----
  {
    const S = 0.6, N = 56;
    const g = new THREE.PlaneGeometry(S * 2, S * 2, N, N);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const sim = new Simplex(77);
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getZ(i);
      const e = Math.max(Math.abs(u), Math.abs(v)) - TS; // beyond the table edge
      let x = u, z = v, y = TOP + 0.012;
      if (e > 0) {
        const fx = Math.min(Math.abs(u), TS) * Math.sign(u), fz = Math.min(Math.abs(v), TS) * Math.sign(v);
        const ang = Math.atan2(v, u);
        // the excess hangs straight down from the edge, flaring a little, with soft folds (bunched at the corners)
        const corner = Math.min(Math.abs(u), Math.abs(v)) > TS - 0.02 ? 1 : 0;
        const fold = Math.sin(ang * 22 + sim.noise2(u * 6, v * 6) * 2) * 0.012 * Math.min(1, e / 0.1) * (1 + corner);
        const out = 0.012 + e * 0.07 + fold;
        const nx = Math.abs(u) - TS > 0 ? Math.sign(u) : 0, nz = Math.abs(v) - TS > 0 ? Math.sign(v) : 0;
        const nl = Math.hypot(nx, nz) || 1;
        x = fx + (nx / nl) * out; z = fz + (nz / nl) * out;
        y = TOP + 0.012 - e - Math.max(0, 0.004 - e) * 0.0 - (Math.abs(nx) > 0 && Math.abs(nz) > 0 ? e * 0.12 : 0);
        // round over the edge
        if (e < 0.03) { y = TOP + 0.012 - e * e / 0.06; x = fx + (nx / nl) * (0.012 * Math.sqrt(e / 0.03)); z = fz + (nz / nl) * (0.012 * Math.sqrt(e / 0.03)); }
      } else {
        y += sim.noise2(u * 8, v * 8) * 0.0015;
      }
      p.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    const cl = part(g, [0.86, 0.84, 0.8], [1, 0, 0]);
    const m = patchProp(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }), {
      candle: true, uniforms,
      fragColor: `{ float w = sin(vLP.x * 900.0) * sin(vLP.z * 900.0); diffuseColor.rgb *= 0.97 + 0.03 * w; }`,
    });
    group.add(new THREE.Mesh(cl, m));
  }

  // ---- the setting ----
  const ceramic = patchProp(new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.25 }), { candle: true, uniforms });
  const silver = patchProp(new THREE.MeshStandardMaterial({ color: 0xd8d8dc, roughness: 0.22, metalness: 1 }), { candle: true, uniforms });
  const glass = patchProp(new THREE.MeshStandardMaterial({ color: 0xdfe8f0, roughness: 0.05, metalness: 0.0, transparent: true, opacity: 0.22, depthWrite: false }), { env: 2, noise: false });
  const bottleMat = patchProp(new THREE.MeshStandardMaterial({ color: 0x0c2414, roughness: 0.08, metalness: 0.0 }), { candle: true, uniforms, env: 1.6, noise: false });
  const wineMat = patchProp(new THREE.MeshStandardMaterial({ color: 0x3a0308, roughness: 0.1, emissive: 0x200004 }), { noise: false });
  const waxMat = patchProp(new THREE.MeshStandardMaterial({ color: 0xf0e6cf, roughness: 0.6, emissive: 0x40220a }), { candle: true, uniforms });
  const brass = patchProp(new THREE.MeshStandardMaterial({ color: 0xc89a55, roughness: 0.3, metalness: 1 }), { candle: true, uniforms });
  const Y = TOP + 0.014;
  const lathe = (pts, seg = 28) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  const plate = lathe([[0, 0], [0.07, 0], [0.085, 0.004], [0.12, 0.012], [0.135, 0.02], [0.13, 0.021], [0.115, 0.014], [0.08, 0.008], [0, 0.008]], 40);
  plate.translate(-0.06, Y, -0.02);
  group.add(new THREE.Mesh(plate, ceramic));
  // folded napkin + cutlery
  const nap = new THREE.BoxGeometry(0.11, 0.012, 0.2); nap.translate(-0.06 - 0.21, Y + 0.006, -0.02);
  group.add(new THREE.Mesh(nap, ceramic));
  const fork = new THREE.BoxGeometry(0.014, 0.004, 0.19); fork.translate(-0.06 - 0.155, Y + 0.002, -0.02);
  const knife = new THREE.BoxGeometry(0.016, 0.004, 0.21); knife.translate(-0.06 + 0.16, Y + 0.002, -0.02);
  group.add(new THREE.Mesh(mergeGeometries([ni(fork), ni(knife)]), silver));
  // wine glass (half full)
  const wg = lathe([[0, 0], [0.034, 0], [0.034, 0.003], [0.006, 0.008], [0.004, 0.09], [0.012, 0.1], [0.036, 0.13], [0.042, 0.17], [0.038, 0.21], [0.037, 0.21], [0.04, 0.17], [0.034, 0.13], [0.01, 0.102]], 24);
  wg.translate(0.08, Y, -0.16);
  const gl = new THREE.Mesh(wg, glass); gl.renderOrder = 2;
  group.add(gl);
  const wine = lathe([[0, 0.105], [0.03, 0.12], [0.038, 0.14], [0.039, 0.15], [0, 0.15]], 20); wine.translate(0.08, Y, -0.16);
  group.add(new THREE.Mesh(wine, wineMat));
  // bottle
  const bt = lathe([[0, 0], [0.036, 0], [0.037, 0.2], [0.03, 0.24], [0.014, 0.27], [0.013, 0.32], [0.016, 0.325], [0.0, 0.325]], 24);
  bt.translate(-0.2, Y, -0.22);
  group.add(new THREE.Mesh(bt, bottleMat));
  // candle in a little brass holder
  const holder = lathe([[0, 0], [0.04, 0], [0.042, 0.006], [0.02, 0.012], [0.015, 0.02], [0.018, 0.026], [0, 0.026]], 20);
  holder.translate(candle.x, Y, candle.z);
  group.add(new THREE.Mesh(holder, brass));
  const wax = lathe([[0, 0], [0.011, 0], [0.011, 0.115], [0.009, 0.118], [0.0, 0.116]], 14);
  wax.translate(candle.x, Y + 0.022, candle.z);
  group.add(new THREE.Mesh(wax, waxMat));
  // flame: camera-facing glowing teardrop
  const flameMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFlicker: uniforms.uFlicker },
    vertexShader: /* glsl */`
      #include <clipping_planes_pars_vertex>
      varying vec2 vUv; uniform float uTime;
      void main(){
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sway = sin(uTime * 7.0) * 0.08 + sin(uTime * 13.0) * 0.04;
        vec2 q = (uv - vec2(0.5, 0.0)) * vec2(0.022, 0.055);
        q.x += sway * q.y * 0.6;
        // keep the flame upright in view space (it lives in a mirrored group too: use the world up)
        vec3 upV = normalize((viewMatrix * vec4(0.0, sign(modelMatrix[1][1]), 0.0, 0.0)).xyz);
        vec3 rightV = normalize(cross(upV, vec3(0.0, 0.0, 1.0)));
        mvPosition.xyz += rightV * q.x + upV * q.y;
        #include <clipping_planes_vertex>
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      #include <clipping_planes_pars_fragment>
      varying vec2 vUv; uniform float uFlicker;
      void main(){
        #include <clipping_planes_fragment>
        vec2 p = vUv - vec2(0.5, 0.0);
        float y = vUv.y;
        float w = 0.5 * sin(3.14159 * pow(y, 0.7)) * (1.0 - y * 0.35);
        float d = abs(p.x) / max(w, 1e-3);
        float a = smoothstep(1.0, 0.4, d) * smoothstep(0.0, 0.08, y) * smoothstep(1.0, 0.75, y);
        vec3 core = mix(vec3(0.5, 0.6, 1.4), vec3(3.2, 1.6, 0.5), smoothstep(0.08, 0.3, y));
        core = mix(core, vec3(4.5, 3.2, 1.6), smoothstep(0.6, 0.0, d) * smoothstep(0.15, 0.5, y));
        gl_FragColor = vec4(core * a * uFlicker, a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, clipping: true,
  });
  const flame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flameMat);
  flame.geometry.translate(0, 0.5, 0);
  flame.position.set(candle.x, Y + 0.022 + 0.118, candle.z);
  flame.frustumCulled = false;
  flame.renderOrder = 3;
  group.add(flame);
  // soft halo around the flame
  const haloMat = new THREE.ShaderMaterial({
    uniforms: { uFlicker: uniforms.uFlicker },
    vertexShader: /* glsl */`
      #include <clipping_planes_pars_vertex>
      varying vec2 vUv;
      void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); mvPosition.xy += (uv - 0.5) * 0.5;
        #include <clipping_planes_vertex>
        gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: /* glsl */`
      #include <clipping_planes_pars_fragment>
      varying vec2 vUv; uniform float uFlicker;
      void main(){
        #include <clipping_planes_fragment>
        float d = length(vUv - 0.5) * 2.0; float a = exp(-d * d * 9.0) * (1.0 - d);
        gl_FragColor = vec4(vec3(1.0, 0.55, 0.2) * 0.35 * a * uFlicker, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, clipping: true,
  });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
  halo.position.set(candle.x, Y + 0.17, candle.z);
  halo.frustumCulled = false;
  halo.renderOrder = 3;
  group.add(halo);

  group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return { group, uniforms, flameMat, candleLocal: candle };
}

/* -------------------------------------------------------------------------------------------- */
/* An old clinker-built rowboat, stranded on the salt                                             */
/* -------------------------------------------------------------------------------------------- */
export function rowboat() {
  const L = 4.3, NU = 44, NV = 30, STRAKES = 7;
  const halfBeam = (u) => 0.68 * Math.pow(Math.sin(Math.PI * (0.16 + 0.84 * u)), 0.62);
  const sheer = (u) => 0.56 + 0.2 * Math.pow((u - 0.42) / 0.58, 2);
  const keel = (u) => 0.32 * Math.pow(Math.max(0, (u - 0.72) / 0.28), 1.7) + 0.05 * Math.pow(Math.max(0, (0.12 - u) / 0.12), 2);
  // v in [-1,1]: -1 port gunwale, 0 keel, 1 starboard gunwale
  const hull = (u, v, inset) => {
    const b = Math.max(0.004, halfBeam(u) - inset), k = keel(u) + inset * 0.8, s = sheer(u);
    const th = v * Math.PI / 2;
    const sv = Math.sin(th), cv = Math.cos(th);
    const av = Math.abs(v);
    // clinker step: each strake's lower edge stands proud of the next one
    const st = Math.min(STRAKES - 1e-4, av * STRAKES);
    const step = inset > 0 ? 0 : 0.011 * (1 - (st - Math.floor(st))) * (av > 0.08 ? 1 : 0);
    const x = Math.sign(sv) * Math.pow(Math.abs(sv), 0.72) * (b + step);
    const y = k + (s - k) * (1 - Math.pow(Math.abs(cv), 0.62)) - step * 0.3;
    const z = (0.5 - u) * L; // bow toward -z
    return [x, y, z];
  };
  const build = (inset, flip) => {
    const pos = [], idx = [], col = [];
    for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
      const u = i / NU, v = j / NV * 2 - 1;
      const [x, y, z] = hull(u, v, inset);
      pos.push(x, y, z);
      col.push(u, v, inset > 0 ? 1 : 0);
    }
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const a = i * (NV + 1) + j, b = a + NV + 1;
      if (flip) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aHull', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return ni(g);
  };
  const outer = build(0, false), inner = build(0.035, true);
  // gunwale rail capping the two shells + transom + ribs + thwarts
  const extra = [];
  const addExtra = (g, kind) => {
    g = ni(g);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = 0.5; a[i * 3 + 1] = 0; a[i * 3 + 2] = kind; }
    g.setAttribute('aHull', new THREE.BufferAttribute(a, 3));
    extra.push(g);
  };
  for (const side of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= NU; i++) { const u = i / NU; const [x, y, z] = hull(u, side, 0.017); pts.push(new THREE.Vector3(x, y + 0.012, z)); }
    addExtra(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 44, 0.028, 5, false), 2);
  }
  // transom (stern board)
  {
    const sh = new THREE.Shape();
    const n = 16;
    for (let j = 0; j <= n; j++) { const v = j / n * 2 - 1; const [x, y] = hull(0.0, v, 0); if (j === 0) sh.moveTo(x, y); else sh.lineTo(x, y); }
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false });
    g.translate(0, 0, L * 0.5 - 0.02);
    addExtra(g, 3);
  }
  // ribs
  for (let k = 1; k <= 9; k++) {
    const u = 0.08 + k * 0.085;
    const pts = [];
    for (let j = 0; j <= 12; j++) { const v = j / 12 * 2 - 1; const [x, y, z] = hull(u, v * 0.97, 0.05); pts.push(new THREE.Vector3(x, y, z)); }
    addExtra(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.016, 4, false), 1);
  }
  // thwarts (seats)
  for (const u of [0.3, 0.58]) {
    const b = halfBeam(u) * 1.72, y = sheer(u) - 0.16, z = (0.5 - u) * L;
    addExtra(new THREE.BoxGeometry(b, 0.035, 0.22).translate(0, y, z), 1);
  }
  // oar lying across the thwarts
  {
    const shaft = new THREE.CylinderGeometry(0.022, 0.022, 2.3, 8);
    shaft.rotateZ(Math.PI / 2); shaft.rotateY(0.25); shaft.translate(0.1, sheer(0.45) - 0.1, (0.5 - 0.45) * L);
    const blade = new THREE.BoxGeometry(0.5, 0.012, 0.14); blade.rotateY(0.25); blade.translate(1.25, sheer(0.45) - 0.1, (0.5 - 0.45) * L - 0.32);
    addExtra(shaft, 1); addExtra(blade, 1);
  }
  const g = mergeGeometries([outer, inner, ...extra]);
  const mat = patchProp(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 }), {
    vertexPars: 'attribute vec3 aHull; varying vec3 vHull;',
    vertexBegin: 'vHull = aHull;',
    fragPars: 'varying vec3 vHull;',
    fragColor: /* glsl */`
      {
        vec3 p = vLP;
        float n1 = snoise(p * 3.0), n2 = snoise(p * 11.0 + 4.0), n3 = snoise(vec3(p.x * 30.0, p.y * 30.0, p.z * 2.5));
        // weathered grey-brown wood with grain running along the boat
        vec3 wood = mix(vec3(0.32, 0.26, 0.2), vec3(0.46, 0.4, 0.33), n1 * 0.5 + 0.5) * (0.85 + 0.15 * n3);
        vec3 c = wood;
        float kind = vHull.z;
        if (kind < 0.5) {
          // outside: old teal paint, peeling, with a faded red band under the gunwale
          float vv = abs(vHull.y);
          vec3 paint = mix(vec3(0.07, 0.3, 0.33), vec3(0.12, 0.38, 0.4), n2 * 0.5 + 0.5);
          paint = mix(paint, vec3(0.5, 0.12, 0.08), smoothstep(0.84, 0.86, vv) * (1.0 - smoothstep(0.93, 0.95, vv)));
          paint = mix(paint, vec3(0.8, 0.78, 0.7), smoothstep(0.955, 0.965, vv));
          // paint worn through in small flakes, mostly along the plank edges and the keel
          float plank = abs(fract(vv * 7.0) - 0.5);
          float peel = smoothstep(0.62, 0.8, n2 * 0.55 + n3 * 0.35 + smoothstep(0.32, 0.5, plank) * 0.35 + (1.0 - vv) * 0.15);
          c = mix(paint * (0.85 + 0.15 * n3), wood * 0.8, peel * 0.8);
          // salt crust creeping up the bottom planks
          c = mix(c, vec3(0.78, 0.76, 0.72), smoothstep(0.35, 0.05, p.y + n2 * 0.06) * 0.8);
        } else if (kind < 1.5) {
          c = wood * 0.9;
        } else if (kind < 2.5) {
          c = mix(vec3(0.5, 0.13, 0.09), wood, smoothstep(0.0, 0.4, n2 + 0.1));
        } else {
          // transom: the same teal, flaking in small patches, a painted waterline at the bottom
          vec3 paint = mix(vec3(0.07, 0.3, 0.33), vec3(0.12, 0.38, 0.4), n2 * 0.5 + 0.5) * (0.85 + 0.15 * n3);
          c = mix(paint, wood * 0.8, smoothstep(0.58, 0.78, n2 * 0.6 + n3 * 0.4));
          c = mix(c, vec3(0.78, 0.76, 0.72), smoothstep(0.32, 0.12, p.y + n2 * 0.05) * 0.75);
        }
        diffuseColor.rgb = c;
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'rowboat';
  return mesh;
}

/* -------------------------------------------------------------------------------------------- */
/* Salt harvest mounds in rows (scale cues on the horizon)                                         */
/* -------------------------------------------------------------------------------------------- */
export function saltMounds(spots) {
  const g = new THREE.ConeGeometry(0.8, 0.95, 16, 5);
  g.translate(0, 0.45, 0);
  const sim = new Simplex(31);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const k = 1 + sim.noise2(Math.cos(a) * 1.5 + y, Math.sin(a) * 1.5) * 0.12;
    const top = y > 0.9 ? 0.85 : 1;
    p.setXYZ(i, x * k, Math.min(y, 0.88) * top + (y > 0.9 ? 0.02 : 0), z * k);
  }
  g.computeVertexNormals();
  const mat = patchProp(new THREE.MeshStandardMaterial({ color: 0xb4b2b0, roughness: 0.95 }), { noise: false });
  const im = new THREE.InstancedMesh(g, mat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const rnd = mulberry32(8);
  spots.forEach(([x, z, sc], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * TAU);
    s.set(sc * (0.9 + rnd() * 0.2), sc * (0.85 + rnd() * 0.3), sc * (0.9 + rnd() * 0.2));
    m.compose(new THREE.Vector3(x, -0.03, z), q, s);
    im.setMatrixAt(i, m);
  });
  im.computeBoundingSphere();
  im.name = 'salt-mounds';
  return im;
}

/* -------------------------------------------------------------------------------------------- */
/* A pair of polished black oxfords, left neatly at the edge of the mirror                         */
/* -------------------------------------------------------------------------------------------- */
export function pairOfShoes() {
  const parts = [];
  const shoe = (side) => {
    const out = [];
    // the upper: a sphere moulded into a last (toe toward -z), flat underneath
    const up = new THREE.SphereGeometry(1, 28, 16);
    const p = up.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const sx = p.getX(i), sy = p.getY(i), sz = p.getZ(i);
      const z = sz * 0.142;
      const t = (z + 0.142) / 0.284; // 0 toe .. 1 heel
      const w = 0.043 + 0.012 * Math.sin(Math.PI * Math.min(1, t * 1.6)) - 0.008 * Math.max(0, t - 0.7) / 0.3;
      const h = 0.046 + 0.05 * Math.pow(Math.min(1, t * 1.35), 0.8);
      const x = sx * w + side * 0.006 * (1 - t) * (1 - t); // toes turn very slightly out
      const y = 0.016 + Math.max(0, sy) * h + Math.min(0, sy) * 0.012;
      p.setXYZ(i, x, y, z);
    }
    up.computeVertexNormals();
    out.push(part(up, [0.018, 0.016, 0.016]));
    // collar opening (dark interior) and a little heel tab
    const op = new THREE.CircleGeometry(1, 20);
    op.scale(0.03, 0.052, 1); op.rotateX(-Math.PI / 2 + 0.12); op.translate(side * 0.002, 0.096, 0.062);
    out.push(part(op, [0.004, 0.003, 0.003]));
    // laces across the instep
    for (let k = 0; k < 4; k++) {
      const l = new THREE.BoxGeometry(0.032 - k * 0.002, 0.003, 0.004);
      l.rotateX(-0.55); l.translate(0, 0.075 + k * 0.006, -0.012 + k * 0.014);
      out.push(part(l, [0.03, 0.028, 0.026]));
    }
    // sole and heel
    const so = new THREE.CylinderGeometry(1, 1, 0.012, 24, 1);
    const sp = so.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const z = sp.getZ(i) * 0.15, t = (z + 0.15) / 0.3;
      sp.setXYZ(i, sp.getX(i) * (0.047 + 0.012 * Math.sin(Math.PI * Math.min(1, t * 1.6))), sp.getY(i) + 0.012, z);
    }
    so.computeVertexNormals();
    out.push(part(so, [0.06, 0.035, 0.022]));
    const he = new THREE.BoxGeometry(0.072, 0.022, 0.065);
    he.translate(0, 0.011, 0.105);
    out.push(part(he, [0.05, 0.03, 0.02]));
    return out;
  };
  const place = (geos, x, z, yaw) => geos.forEach((g) => { g.rotateY(yaw); g.translate(x, 0, z); parts.push(g); });
  place(shoe(-1), -0.075, 0.0, 0.08);
  place(shoe(1), 0.075, 0.02, -0.06);
  const g = mergeGeometries(parts);
  const mat = patchProp(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0 }), { noise: false, env: 1.8 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'shoes';
  return mesh;
}
