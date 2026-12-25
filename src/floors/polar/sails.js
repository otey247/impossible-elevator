import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';

/*
 * Her sails, set. They are not in the baked ship, where the canvas is furled or in rags: these drop from the
 * same yards, belly out ahead of a wind nobody feels, and hold the light of the aurora like lamps of silk.
 * Every point knows where it lies furled and where it stands set. Ship frame, metres.
 */
const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** The yards as ship_model.py hung them: [centre, along the yard to starboard, half length], from the deck up. */
export const YARDS = [
  [[[9.738, 11.48, 0], [0.154, 0.0015, 0.9881], 6.486], [[9.694, 15.897, 0], [0.1292, 0.086, 0.9879], 5.264], [[9.427, 20.597, 0], [0.1224, -0.0089, 0.9924], 3.666]],
  [[[0.559, 11.597, 0], [-0.1109, -0.0241, 0.9935], 6.9], [[0.418, 16.294, 0], [-0.1123, 0.0128, 0.9936], 5.6], [[0.048, 21.292, 0], [-0.0896, 0.0051, 0.996], 3.9]],
  [[[-9.765, 13.865, 0], [0.0976, -0.0065, 0.9952], 3.68], [[-9.956, 17.06, 0], [0.044, 0.0198, 0.9988], 2.72]],
];
const BOOM = [V(-10.125, 6.199, 0), V(-19.325, 6.949, 0)];
export const GAFF = [V(-10.36, 11.789, 0), V(-16.46, 14.889, 0)];

export function sailGeometry(quality) {
  const n = quality === 'high' ? 18 : 12, set = [], fold = [], belly = [], uv = [], own = [], idx = [], rnd = mulberry32(77), up = V(0, 1, 0);
  /** at(u, v): point of the flat sail; furled(u, v): where that point lies when it is taken in; fill(u, v): how far and which way it bellies */
  const sheet = (at, furled, fill, late, w, h) => {
    const base = set.length / 3, seed = rnd() * 50;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const u = i / n, v = j / n; set.push(...at(u, v).toArray()); fold.push(...furled(u, v).toArray()); belly.push(...fill(u, v).toArray()); uv.push((u - 0.5) * w, v * h, u, v); own.push(late, seed, w, h);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const k = base + i * (n + 1) + j, m = k + n + 1; idx.push(k, m, k + 1, k + 1, m, m + 1); }
  };
  const square = (head, foot, late) => { // hangs from one yard, sheeted home to the ends of the next (or to the deck)
    const [c, a, l] = head, C = V(...c), A = V(...a), F = foot, ahead = up.clone().cross(A).normalize(), h = C.y - F.y, w = l * 1.9;
    const drop = (u, v) => { const s = u * 2 - 1, p = C.clone().addScaledVector(A, s * l * 0.95).setY(C.y + A.y * s * l * 0.95 - 0.10), q = V(F.x, F.y + F.tilt * s + 0.55 * (1 - s * s), 0).addScaledVector(F.a, s * F.l * 0.95); return p.lerp(q, v); };
    sheet(drop, (u) => { const p = drop(u, 0); p.y -= 0.06; return p.addScaledVector(ahead, 0.05); },
      (u, v) => { const s = Math.abs(u * 2 - 1); return ahead.clone().multiplyScalar(h * 0.36 * (1 - s ** 3.2 * (0.55 + 0.45 * (1 - v)) - s ** 9 * 0.4 * v) * Math.sin(Math.min(1, v * 1.25 + 0.02) * Math.PI * 0.62) ** 0.9 * (1 - 0.38 * v * v)).add(V(0, 0.10 * h * v * v * (1 - s * s), 0)); }, late, w, h);
  };
  const next = ([c, a, l]) => ({ x: c[0], y: c[1] + 0.35, a: V(...a), l, tilt: a[1] * l });
  YARDS.forEach((mast, m) => mast.forEach((yard, i) => {
    if (m === 2 && i === 0) return; // the crossjack yard carries no sail: the spanker needs the room
    square(yard, i ? next(mast[i - 1]) : { x: yard[0][0] + 0.3, y: yard[0][1] - (m ? 6.9 : 6.2), a: V(...yard[1]), l: yard[2] * 0.96, tilt: 0 }, [0.0, 0.05, 0.12][m] + (i ? 0.30 - 0.14 * i : 0.34));
  }));
  // jibs on the head stays: along the stay, then back to a corner held to leeward
  const jib = (hi, lo, clew, late) => { const at = (u, v) => hi.clone().lerp(lo, u).lerp(clew, v * u); sheet(at, (u, v) => hi.clone().lerp(lo, 0.55 + 0.45 * u).add(V(0, 0.1 + 0.1 * v, 0)), (u, v) => V(0.2, 0, 1).multiplyScalar(1.9 * Math.sin(Math.PI * v) ** 0.8 * u * (1.25 - u) * 2.4), late, clew.distanceTo(lo), hi.distanceTo(lo)); };
  jib(V(10.8, 12.4, 0), V(20.8, 7.7, 0), V(12.2, 6.9, 1.5), 0.36); jib(V(11.4, 17.7, 0), V(23.8, 8.7, 0), V(15.6, 7.6, 1.7), 0.42); jib(V(11.6, 18.8, 0), V(26.2, 9.6, 0), V(19.2, 8.4, 1.8), 0.50);
  sheet((u, v) => GAFF[0].clone().lerp(GAFF[1], u).lerp(BOOM[0].clone().lerp(BOOM[1], u * 0.96).add(V(0, 0.35, 0)), v), (u, v) => GAFF[0].clone().lerp(BOOM[0], v).add(V(-0.25 - 0.3 * u, 0, 0)), (u, v) => V(0, 0, 1).multiplyScalar(1.5 * Math.sin(Math.PI * Math.min(1, u * 0.9)) * Math.sin(Math.PI * (0.12 + 0.8 * v))), 0.40, 8, 6);
  const g = new THREE.BufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k);
  // normals of the sail as it stands full
  const full = set.map((x, i) => x + belly[i]); g.setAttribute('position', f(full, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute('aSet', f(set, 3)); g.setAttribute('aFold', f(fold, 3)); g.setAttribute('aBelly', f(belly, 3)); g.setAttribute('aCloth', f(uv, 4)); g.setAttribute('aOwn', f(own, 4));
  g.computeBoundingSphere(); g.boundingSphere.radius += 3;
  return g;
}

export function sailMaterial(env, light) {
  const U = { uSet: { value: 0 }, uFill: { value: 0 }, uGlow: { value: 0 }, uFlap: { value: 1 } };
  const mat = env.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide }), {
    key: 'sail', side: 'above', uniforms: U,
    attrs: 'attribute vec3 aSet, aFold, aBelly; attribute vec4 aCloth, aOwn; uniform float uSet, uFill, uFlap; varying vec4 vCloth; varying vec4 vOwn; varying float vDown;',
    move: `{
      float d = clamp((uSet * 1.7 - aOwn.x * 1.4) , 0.0, 1.0); d = d * d * (3.0 - 2.0 * d); vDown = d; vCloth = aCloth; vOwn = aOwn;
      float f = uFill * smoothstep(0.55, 1.0, d), v = aCloth.w, t = uTime;
      vec3 b = aBelly * (f * (1.0 + 0.05 * sin(t * 0.9 + aOwn.y) + 0.03 * sin(t * 1.7 + aOwn.y * 2.0 + v * 3.0)) + 0.16 * (1.0 - f));
      vec3 slack = normalize(aBelly + vec3(1e-4)) * (1.0 - 0.93 * f) * uFlap * v * d * (0.45 * sin(t * 6.3 + v * 5.0 + aCloth.z * 4.0 + aOwn.y) + 0.25 * sin(t * 10.1 + v * 9.0 - aCloth.z * 7.0));
      transformed = mix(aFold, aSet, d) + b * d + slack; }`,
    pars: `${light}\nuniform float uGlow, uFill; varying vec4 vCloth; varying vec4 vOwn; varying float vDown; float saSeam, saFold; vec3 saN;`,
    cut: `if (vDown < 0.02) discard;
      { // a century of moths and gales: rents along the seams, a chewed leech
        vec2 q = vCloth.xy + vOwn.y; float e = min(min(vCloth.z, 1.0 - vCloth.z) * vOwn.z, (1.0 - vCloth.w) * vOwn.w);
        float r = pN2(q * vec2(1.7, 0.55)) * 0.62 + pN2(q * vec2(5.0, 1.8)) * 0.38; if (r > 0.835 + 0.05 * smoothstep(0.0, 0.8, e) || e < 0.16 * pN2(q * 3.1) - 0.05) discard; }`,
    surface: /* glsl */`
      saN = toWorld(normalize(vNormal)) * (gl_FrontFacing ? 1.0 : -1.0); vec2 q = vCloth.xy; float w = fwidth(q.x) + 1e-4;
      float panel = floor(q.x / 0.62 + vOwn.y), sx = abs(fract(q.x / 0.62 + vOwn.y) - 0.5) * 0.62; saSeam = smoothstep(0.022 + w, 0.012, 0.31 - sx) * smoothstep(0.5, 0.1, w);
      float band = smoothstep(0.10, 0.07, abs(vCloth.w - 0.30) * vOwn.w) + smoothstep(0.10, 0.07, abs(vCloth.w - 0.55) * vOwn.w) * step(5.0, vOwn.w), rope = smoothstep(0.10, 0.05, min(min(vCloth.z, 1.0 - vCloth.z) * vOwn.z, min(vCloth.w, 1.0 - vCloth.w) * vOwn.w));
      // creases run from the corners that hold it
      vec2 c0 = vec2(vCloth.z * vOwn.z, (1.0 - vCloth.w) * vOwn.w), c1 = vec2((1.0 - vCloth.z) * vOwn.z, c0.y); float a0 = atan(c0.y, c0.x), a1 = atan(c1.y, c1.x);
      saFold = (pN2(vec2(a0 * 13.0, 1.0 + vOwn.y)) - 0.5) * exp(-length(c0) * 0.30) + (pN2(vec2(a1 * 13.0, 5.0 + vOwn.y)) - 0.5) * exp(-length(c1) * 0.30) + 0.35 * (pN2(q * vec2(1.1, 0.35) + vOwn.y) - 0.5);
      float stain = pN2(q * vec2(0.9, 0.45) + 11.0) * 0.6 + pN2(q * 3.7) * 0.4, weave = 0.94 + 0.12 * pN2(q * 38.0);
      vec3 c = mix(vec3(0.46, 0.43, 0.36), vec3(0.24, 0.215, 0.17), smoothstep(0.42, 0.80, stain)) * (0.86 + 0.22 * pH2(vec2(panel, vOwn.y))) * weave; if (pH2(vec2(panel, floor(q.y * 0.55) + vOwn.y)) > 0.93) c *= vec3(0.62, 0.60, 0.58); // patches
      c = mix(c, vec3(0.70, 0.76, 0.82), smoothstep(0.62, 0.85, stain + 0.25 * (1.0 - vCloth.w)) * 0.55);
      c *= 1.0 - 0.30 * saSeam - 0.22 * min(band, 1.0) - 0.6 * rope; diffuseColor.rgb = c; saSeam = max(saSeam, max(min(band, 1.0) * 0.7, rope));`,
    normal: 'normal = toView(normalize(saN + (vec3(pN2(vCloth.xy * vec2(1.3, 0.5) + 3.0), pN2(vCloth.xy * vec2(0.9, 0.7) + 7.0), pN2(vCloth.yx * vec2(0.6, 1.1))) - 0.5) * 0.5 + saFold * 0.7 * vec3(0.3, 0.5, 1.0)));',
    light: /* glsl */`{
      vec3 n = toWorld(normal), V = normalize(cameraPosition - vWPos);
      reflectedLight.indirectDiffuse += diffuseColor.rgb * auroraOn(n);
      reflectedLight.directDiffuse += diffuseColor.rgb * uMoonCol * vec3(0.9, 0.95, 0.85) * max(dot(-n, uMoonDir), 0.0) * 0.10; // moonlight through the canvas
      vec3 la = uLampB - vWPos; reflectedLight.directDiffuse += diffuseColor.rgb * uLampCol * uLampK * 0.55 / (1.5 + dot(la, la)) * step(-20.0, uLampB.y); }`,
    // the aurora is in the cloth: rays climb it, thick at the belly, stopped by every seam
    final: /* glsl */`{
      vec2 q = vCloth.xy + vOwn.y; float v = vCloth.w, t = uTime;
      float drift = pN2(vec2(q.x * 0.5 - t * 0.10, q.y * 0.12 + t * 0.16)), r1 = pN2(vec2(q.x * 1.6 + drift * 1.6, t * 0.32 + q.y * 0.10)), r2 = pN2(vec2(q.x * 5.2 - drift, t * 0.7 + q.y * 0.22));
      float ray = 0.22 + 0.95 * r1 * r1 + 0.42 * r2 * r2 * r2, wave = 0.55 + 0.75 * smoothstep(0.25, 0.8, pN2(vec2(q.x * 0.22 + 2.0, q.y * 0.32 + t * 0.42)));
      float core = pow(max(sin(3.14159 * clamp(vCloth.z, 0.0, 1.0)), 0.0), 0.55) * mix(0.55, 1.0, sin(3.14159 * clamp(v * 0.85 + 0.12, 0.0, 1.0)));
      vec3 g = mix(vec3(0.028, 1.0, 0.31), vec3(0.016, 0.70, 0.46), smoothstep(0.8, 0.25, v)); g = mix(g, vec3(0.34, 0.20, 0.72), smoothstep(0.42, 0.02, v) * 0.55 * drift * 1.6);
      float cloth = dot(diffuseColor.rgb, vec3(0.9)) * (1.0 - 0.55 * saSeam) * (1.0 + saFold * 1.5); outgoingLight += g * ray * wave * core * cloth * uGlow * uAur * 2.9; }`,
  });
  // the shadow pass has to see the same shape
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, env.U, U); sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSet, aFold, aBelly; attribute vec4 aOwn; uniform float uSet, uFill;').replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float d = clamp(uSet * 1.7 - aOwn.x * 1.4, 0.0, 1.0); d = d * d * (3.0 - 2.0 * d); transformed = mix(aFold, aSet, d) + aBelly * d * uFill; }'); };
  depth.customProgramCacheKey = () => 'polar-sail-depth';
  return { mat, depth, U };
}
