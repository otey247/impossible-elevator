import * as THREE from 'three';

/*
 * What nobody was meant to see: the barque below the ice. Her lines are those of ship_model.py, carried on
 * from the last strake there down to the keel; the copper on them is baked (scripts/bake/polar/copper.py).
 */
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const sheer = (x) => 2.9 + 0.9 * (x / 17) ** 2 + (x > 0 ? 0.75 : 0.2) * Math.abs(x / 17) ** 3;
const rail = (x) => sheer(x) + 0.95 + 0.85 * sm(-8.7, -9.1, x) + 0.45 * sm(10.6, 11, x);
const beam = (x) => (x >= 0 ? 4.1 * Math.max(1 - Math.abs(x / 17.05) ** 2.4, 0) ** 0.72 : 4.1 * (1 - 0.32 * Math.abs(x / 17) ** 3));
const YB = -1.6, YW = 1.75;
export const KEEL = -4.35;
const half = (x, y) => {
  const H = beam(x), v = Math.min(1, Math.max(0, (YW - y) / (YW - YB))), a = 0.3 + 0.62 * sm(4, 17, x) + 0.66 * sm(-7, -17, x), p = 1.7 - 0.6 * sm(4, 17, x) - 0.75 * sm(-7, -17, x);
  return y >= YW ? H * (1 - 0.07 * Math.min(1, (y - YW) / (rail(x) - YW)) ** 2 * (1 - sm(8, 15, x))) + 0.02 : H * (1 - a * v ** p) + 0.02;
};
const shift = (x, y) => { const st = sm(-11, -17, x), bw = sm(9, 17, x), low = Math.max(y, YB); return x - st * 0.24 * Math.max(low - 1.15, 0) + st * Math.max(1.15 - low, 0) * 1.5 + bw * (0.16 * (low - 1) + 0.035 * Math.max(low, 0) ** 2); };

/** Point on her side: x along the keel, y up from the ice, s -1 port, 1 starboard. */
export function hullAt(x, y, s, out = new THREE.Vector3()) {
  if (y >= YB) return out.set(shift(x, y), y, s * half(x, y));
  const keel = KEEL + 1.5 * sm(11, 17, x) ** 2, v = Math.min(1, (YB - y) / (YB - keel)), w = half(x, YB), full = 1 - sm(6, 16, Math.abs(x)); // full amidships, hollow toward both ends
  const D = YB - keel, slope = (half(x, YB + 0.1) - w) / 0.1, body = Math.max(0, w - slope * D * v * 0.92) * Math.sqrt(Math.max(0, 1 - v ** 4)), run = w * (1 - v) ** Math.min(3, Math.max(1.1, slope * D / w)); // falls in at the slope the planks end with
  const fore = sm(13, 17, x) * 1.5 * v * v;
  return out.set(shift(x, YB) - fore, YB + (keel - YB) * v, s * Math.max(0.13, full * body + (1 - full) * run));
}

/** The bottom: sheets of points from the last strake down both sides, the keel, stem and rudder. Attributes as the baked ship's, in metres. */
export function underbody(quality) {
  const NX = quality === 'high' ? 84 : 48, NY = quality === 'high' ? 18 : 12, pos = [], nor = [], uv = [], kind = [], idx = [], p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  const X = (i) => -16.9 + 33.6 * i / NX, Y = (x, j) => { const keel = KEEL + 1.5 * sm(11, 17, x) ** 2; return j === 0 ? 1.0 : YB + 0.9 - (YB + 0.9 - keel) * ((j - 1) / (NY - 1)) ** 0.8; };
  for (const s of [-1, 1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= NX; i++) {
      let girth = 0; hullAt(X(i), Y(X(i), 0), s, b);
      for (let j = 0; j <= NY; j++) {
        const x = X(i), y = Y(x, j), e = 0.06; hullAt(x, y, s, p); girth += p.distanceTo(b); b.copy(p);
        hullAt(x + e, y, s, a).sub(hullAt(x - e, y, s, n)); const t = a.clone(); hullAt(x, Math.min(y + e, 1.2), s, a).sub(hullAt(x, Math.max(y - e, KEEL + 1.5 * sm(11, 17, x) ** 2), s, n)); n.crossVectors(t, a).multiplyScalar(s); if (n.lengthSq() < 1e-9) n.set(0, 0, s); n.normalize(); if (j === NY) n.set(0, -0.6, s * 0.8);
        p.addScaledVector(n, -0.012 * (j < 2 ? 1 : 0)); // tucked under the planks where the two meet
        pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(x / 4.8 + (s > 0 ? 0 : 0.37), -girth / 2.8); kind.push(0);
      }
    }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) { const k = base + i * (NY + 1) + j, m = k + NY + 1; if (s > 0) idx.push(k, k + 1, m, m, k + 1, m + 1); else idx.push(k, m, k + 1, k + 1, m, m + 1); }
  }
  // timbers: [from, to, width, height], squared oak shod with iron
  const beamOf = (P, Q, w, h, k) => {
    const d = Q.clone().sub(P), L = d.length(), g = new THREE.BoxGeometry(L, h, w, Math.max(1, Math.round(L / 1.5)), 1, 1), m = new THREE.Matrix4().makeBasis(d.normalize(), new THREE.Vector3(-d.y, d.x, 0), new THREE.Vector3(0, 0, 1)).setPosition(P.clone().add(Q).multiplyScalar(0.5)); g.applyMatrix4(m);
    const o = pos.length / 3; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) { const f = g.attributes.position; uv.push(f.getX(i) / 4.8, f.getY(i) / 2.8 + f.getZ(i) / 2.8); kind.push(k); } idx.push(...Array.from(g.index.array, (i) => i + o));
  };
  const v = (x, y) => new THREE.Vector3(x, y, 0);
  beamOf(v(-13.2, KEEL - 0.12), v(11.4, KEEL - 0.12), 0.36, 0.46, 1); beamOf(v(11.3, KEEL - 0.12), v(14.2, KEEL + 1.25), 0.34, 0.44, 1); beamOf(v(14.1, KEEL + 1.2), v(16.3, 0.2), 0.34, 0.42, 1); beamOf(v(-13.0, KEEL - 0.05), v(-14.0, 0.4), 0.34, 0.5, 1);
  beamOf(v(-13.75, KEEL + 0.25), v(-14.75, 1.2), 0.22, 1.25, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1)); g.setIndex(idx);
  return g;
}

export function copperMaterial(env, light, copper) {
  return env.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0, side: THREE.DoubleSide }), {
    key: 'copper', side: 'above', uniforms: { uCopperT: { value: copper } },
    attrs: 'attribute float aKind; varying vec2 vSheet; varying vec3 vHull; varying float vWood;', vertex: 'vSheet = uv; vHull = position; vWood = aKind;',
    pars: `${light}\nuniform sampler2D uCopperT; varying vec2 vSheet; varying vec3 vHull; varying float vWood; vec3 cuN, cuT; float cuIce, cuWet;`,
    surface: /* glsl */`
      cuT = texture2D(uCopperT, vSheet).rgb; cuN = toWorld(normalize(vNormal)); float turn = cuT.b; vec2 on = vec2(vHull.x, vSheet.y * 2.8 + vHull.z * vWood); // along her, and round her girth
      float big = pN2(on * vec2(0.35, 0.8) + 3.0), mid = pN2(on * 2.1), fine = pN2(on * 9.0) * 0.6 + pN2(on * 31.0) * 0.4, run = pN2(on * vec2(4.6, 0.38)) * 0.65 + pN2(on * vec2(13.0, 0.9) + 5.0) * 0.35;
      turn += (big - 0.5) * 0.5 * step(0.05, turn);
      vec3 bare = vec3(0.34, 0.125, 0.055), brown = vec3(0.080, 0.044, 0.030), green = vec3(0.070, 0.225, 0.180), chalk = vec3(0.34, 0.40, 0.35);
      vec3 c = mix(bare, brown, smoothstep(0.10, 0.36, turn)); c = mix(c, green, smoothstep(0.46, 0.70, turn + (run - 0.5) * 0.45)); c = mix(c, chalk, smoothstep(0.84, 0.97, cuT.b));
      if (cuT.b < 0.06) c = vec3(0.045, 0.034, 0.027) * (0.6 + 0.8 * run); // the planks under a lost sheet
      if (vWood > 0.5) c = mix(vec3(0.045, 0.036, 0.030), vec3(0.15, 0.13, 0.11), run * fine * 1.6);
      c = mix(c, vec3(0.045, 0.060, 0.030), 0.75 * smoothstep(0.60, 0.72, mid * 0.5 + fine * 0.35 + big * 0.22) * (1.0 - vWood)); // weed
      c *= (0.45 + 0.75 * mid) * (0.7 + 0.6 * fine);
      // sea ice still grips her: a thick white belt where she lay in it, tongues down the frames, rime in the seams
      float hold = pN2(on * vec2(0.9, 0.7)) * 0.42 + mid * 0.22 + fine * 0.24 + (run - 0.5) * 0.34 + smoothstep(-1.9, 0.4, vHull.y) * 0.30;
      cuIce = smoothstep(0.545, 0.64, hold); cuIce = max(cuIce, 0.5 * smoothstep(0.60, 0.85, fine * 0.55 + run * 0.6));
      cuWet = smoothstep(0.35, 0.75, run) * (1.0 - cuIce);
      diffuseColor.rgb = mix(c, mix(vec3(0.16, 0.30, 0.37), vec3(0.66, 0.76, 0.83), smoothstep(0.35, 0.9, fine * 0.7 + (hold - 0.54) * 1.6)), cuIce);
      metalnessFactor = 0.55 * (1.0 - cuIce) * (1.0 - vWood) * (1.0 - smoothstep(0.45, 0.8, turn)); roughnessFactor = mix(mix(0.62, 0.26, cuWet), 0.35 + 0.45 * fine, cuIce);`,
    normal: /* glsl */`{
      vec3 px = dFdx(vWPos), py = dFdy(vWPos), n = cuN; vec2 ux = dFdx(vSheet), uy = dFdy(vSheet); vec3 t = cross(py, n) * ux.x + cross(n, px) * uy.x, b = cross(py, n) * ux.y + cross(n, px) * uy.y; float k = inversesqrt(max(dot(t, t), dot(b, b)) + 1e-12);
      vec2 sl = (cuT.rg - 0.5) * 1.9 * (1.0 - 0.8 * cuIce) * (1.0 - 0.8 * vWood); vec2 on = vec2(vHull.x, vSheet.y * 2.8); vec3 lump = vec3(pN2(on * 4.0) + 0.6 * pN2(on * 13.0), pN2(on * 4.0 + 4.0) + 0.6 * pN2(on * 13.0 + 4.0), pN2(on * 4.0 + 8.0) + 0.6 * pN2(on * 13.0 + 8.0)) - 0.8;
      normal = toView(normalize((gl_FrontFacing ? 1.0 : -1.0) * (n - (t * sl.x + b * sl.y) * k + lump * (0.12 + 0.75 * cuIce)))); }`,
    light: /* glsl */`{
      vec3 n = toWorld(normal), V = normalize(cameraPosition - vWPos), r = reflect(-V, n); float occ = 0.55 + 0.45 * smoothstep(${KEEL.toFixed(2)}, 0.5, vHull.y);
      // from below she is lit by the ice: moonlit snow, the aurora in it, the lamps
      vec3 snow = (uMoonCol * 0.045 + uSkyCol * 0.8) * (0.55 - 0.45 * n.y);
      reflectedLight.indirectDiffuse += diffuseColor.rgb * (1.0 - metalnessFactor) * (auroraOn(n) + snow) * occ; float F = 0.04 + 0.5 * metalnessFactor + 0.5 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
      reflectedLight.indirectSpecular += (aurora(r, 5.0 * roughnessFactor + 2.0) * uAur * 0.9 + snow * 0.6 + shine(r) * 1.4) * mix(vec3(1.0), diffuseColor.rgb * 3.0, metalnessFactor) * F * (1.2 - roughnessFactor) * occ;
      vec3 la = uLampA - vWPos; reflectedLight.directDiffuse += diffuseColor.rgb * uLampCol * uLampK * (max(dot(n, normalize(la)), 0.0) * 0.9 / (1.0 + dot(la, la))); }`,
  });
}
