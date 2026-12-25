import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Simplex, mulberry32 } from '../../core/noise.js';
import { patchUnderwater, animatedDepthMaterial } from './env.js';

/*
 * Something seventy metres long. The near side of its head is a sculpted relief (scripts/bake/deep/leviathan.py)
 * laid on a lofted body; behind the gills the hide is a repeating tile broken up at two scales. The body has no
 * skeleton: every vertex knows how far it lies behind the snout and rides that far back along a path that passes
 * behind the temple, turns in the murk and comes along the reef, so the whole animal bends as it turns.
 *
 * Body space: x = minus the distance behind the snout, y up from the belly, z out of the flank that is seen.
 */
export const LENGTH = 70;
export const EYE = { back: 10, y: 2.1, z: -2.25, r: 3.0 }; // keep in step with the bake
export const MID = -3.8; // the spine lies this far behind the near flank

/* ---------------- the path ---------------- */

const PATH_GLSL = /* glsl */`
  uniform vec4 uPath; // snout along the path, x where the last straight begins, z of the far straight (its sign says which way round), lift out there
  uniform vec3 uSwim; // stroke, reach of the stroke, breath
  void beast(inout vec3 p, inout vec3 n, out vec2 T) {
    float X = -p.x, a = uPath.x - X, R = abs(uPath.z) * 0.5, sg = -sign(uPath.z), arc = 3.14159265 * R; vec2 c;
    if (a >= 0.0) { c = vec2(uPath.y + a, 0.0); T = vec2(1.0, 0.0); }
    else if (a > -arc) { float q = -a / R; c = vec2(uPath.y - R * sin(q), -sg * R * (1.0 - cos(q))); T = vec2(cos(q), sg * sin(q)); }
    else { c = vec2(uPath.y - arc - a, -2.0 * R * sg); T = vec2(-1.0, 0.0); }
    // the stroke travels down the body and only ever swings away from the flank that is seen; the head hardly takes part
    float s = smoothstep(13.0, 66.0, X), w = X * 0.115 - uSwim.x, off = uSwim.y * s * (sin(w) - 1.0) * 0.5;
    p.z += 0.07 * uSwim.z * sin(uTime * 1.25 - X * 1.05) * smoothstep(16.6, 17.6, X) * smoothstep(24.0, 22.6, X) * smoothstep(-4.0, -1.0, p.z); // gills breathe
    vec2 N = vec2(-T.y, T.x); c += N * off; T = normalize(T - N * uSwim.y * s * cos(w) * 0.0575); N = vec2(-T.y, T.x);
    p = vec3(c.x + N.x * p.z, p.y + uPath.w * smoothstep(0.0, arc, -a), c.y + N.y * p.z);
    n = vec3(T.x * n.x + N.x * n.z, n.y, T.y * n.x + N.y * n.z);
  }`;

/** The same for one point on the centre line near the head: { x, z, yaw }. */
export function pathAt(path, back) {
  const a = path.x - back, R = Math.abs(path.z) / 2, sg = -Math.sign(path.z), arc = Math.PI * R;
  if (a >= 0) return { x: path.y + a, y: 0, z: 0, yaw: 0 };
  const k = Math.min(1, -a / arc), lift = path.w * k * k * (3 - 2 * k);
  if (a > -arc) { const q = -a / R; return { x: path.y - R * Math.sin(q), y: lift, z: -sg * R * (1 - Math.cos(q)), yaw: -sg * q }; }
  return { x: path.y - arc - a, y: lift, z: -2 * R * sg, yaw: Math.PI };
}

/* ---------------- how wet skin takes the light of the car and of the visitor's lamp ---------------- */

export const LAMP_GLSL = /* glsl */`
  float ggx(vec3 N, vec3 V, vec3 L, float rough) {
    vec3 H = normalize(V + L); float a = rough * rough, a2 = a * a, nh = max(dot(N, H), 0.0), nl = max(dot(N, L), 0.0), nv = max(dot(N, V), 0.05), d = nh * nh * (a2 - 1.0) + 1.0;
    float vis = 0.5 / (nl * (nv * (1.0 - a) + a) + nv * (nl * (1.0 - a) + a) + 1e-4), F = 0.03 + 0.97 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    return a2 / (3.14159 * d * d + 1e-5) * vis * F * nl;
  }
  vec3 lamps(vec3 P, vec3 N, vec3 V, vec3 albedo, float rough, float wrap) {
    vec4 a = doorLight(P), b = torchLight(P);
    vec3 ca = DOOR_WARM * a.w * 1.7 * throughWater(P, vec3(0.0, 1.2, 0.0)), cb = TORCH_WHITE * b.w * throughWater(P, uTorch.xyz);
    return albedo * (ca * max((dot(N, a.xyz) + wrap) / (1.0 + wrap), 0.0) + cb * max((dot(N, b.xyz) + wrap) / (1.0 + wrap), 0.0)) / 3.14159
      + (ca * ggx(N, V, a.xyz, rough) + cb * ggx(N, V, b.xyz, rough));
  }`;

/* ---------------- hide ---------------- */

// vB: metres behind the snout, metres up, metres out; vK: what it is (0 hide, 1 fin, 2 barnacle, 3 eyelid), open sky, two numbers of its own
export const HIDE_VARYINGS = 'varying vec3 vB, vBN, vAhead; varying vec4 vK;';
const HIDE_PARS = /* glsl */`
  ${HIDE_VARYINGS} ${LAMP_GLSL} uniform sampler2D uHide, uHead, uHeadN; uniform float uVeil;
  vec3 hideN; float hideOpen, hideWet;
  vec2 slopeOf(vec2 rg) { vec2 q = rg * 2.0 - 1.0; return q / max(sqrt(max(1.0 - dot(q, q), 0.0)), 0.35); }
  // the net of light on the sand is thrown back up the flank
  vec3 ripple(vec3 P, vec3 N) { vec3 c = deepCaustics(vec3(P.x * 0.8, P.y * 1.5, P.z * 0.4)); return vec3(0.62, 0.86, 0.80) * c * (0.10 + 0.55 * smoothstep(-0.7, 0.5, N.y + 0.3)) * (1.0 - 0.45 * uGloom) * deepDaylight(P.y); }
  vec3 readHide() {
    float kind = floor(vK.x + 0.5), dist = length(vDeepWP - cameraPosition);
    vec3 n = normalize(vBN), bend = vec3(0.0); vec2 side = vB.xy, top = vec2(vB.x, vB.z);
    float s = smoothstep(0.30, 0.62, abs(n.z)), flankK = smoothstep(22.5, 24.0, vB.x), cav = 1.0, nearSide = smoothstep(-0.2, 0.2, n.z);
    // bare skin at arm's length, and the same creases again as folds a stride apart
    vec3 a = mix(texture2D(uHide, top / 2.6).rgb, texture2D(uHide, side / 2.6).rgb, s), b = texture2D(uHide, mix(top, side, step(0.5, s)).yx * vec2(1.0, -1.0) / 9.7 + 0.37).rgb;
    float lid = step(2.5, kind), relief = (1.0 - lid * 0.35) * (1.0 - step(0.5, kind) * (1.0 - lid));
    vec2 q = slopeOf(a.rg) * 0.95 * relief, qb = slopeOf(b.rg) * 0.42 * (1.0 - lid) * relief; q += vec2(qb.y, -qb.x);
    cav = mix(1.0, (0.42 + 0.58 * smoothstep(0.1, 0.7, a.b)) * (0.62 + 0.38 * smoothstep(0.1, 0.7, b.b)), relief);
    // the sculpted head; the flank borrows its scars, stretched
    vec2 uv = vec2(vB.x / 24.0, vB.y / 13.5); float ping = 15.0 - abs(mod(vB.x - 24.0, 30.0) - 15.0);
    vec2 uf = vec2(ping / 24.0, 0.50 + vB.y / 13.5 * 0.47);
    vec3 hn = mix(texture2D(uHeadN, uv).rgb, texture2D(uHeadN, uf).rgb, flankK), hc = mix(texture2D(uHead, uv).rgb, texture2D(uHead, uf).rgb, flankK);
    float on = s * (1.0 - lid) * relief; vec2 qh = slopeOf(hn.rg); if (vB.x > 24.0 && mod(vB.x - 24.0, 30.0) > 15.0) qh.x = -qh.x;
    q += qh * on; cav *= mix(1.0, hn.b, on * mix(0.4, 1.0, nearSide));
    vec3 c = mix(vec3(0.085, 0.09, 0.08), hc, max(s, 0.35));
    float fine = texture2D(uLight, side * 0.21 + 0.4).b, wide = texture2D(uLight, side * 0.043 + 0.1).b;
    c *= (0.66 + 0.58 * a.b) * (0.72 + 0.62 * wide); c = mix(c, c * vec3(1.18, 1.0, 0.86), smoothstep(0.4, 0.7, fine));
    // silt lies on whatever faces up, a green fur grows under it
    float up_ = smoothstep(0.25, 0.8, n.y + (a.b - 0.5) * 0.5); c = mix(c, vec3(0.17, 0.17, 0.115) * (0.7 + 0.6 * fine), up_ * 0.7 * (1.0 - lid));
    hideWet = mix(0.36, 0.62, up_) + 0.22 * (1.0 - a.b);
    if (kind == 1.0) { // fin: leather stretched between rays, torn at the edge
      float rz = vK.z + 0.32 * sin(vK.z * 1.9) + 0.10 * sin(vK.w * 7.0 + vK.z), ray = abs(fract(rz) - 0.5) * 2.0, r = smoothstep(0.55, 0.97, ray) * (0.75 + 0.5 * fine); vec2 w = vec2(vK.z * 0.5, vK.w * 3.0);
      float web = texture2D(uLight, w * vec2(0.9, 0.5)).b, vein = texture2D(uLight, w * vec2(0.35, 0.22)).r;
      if (vK.w > 0.80 + 0.17 * r + 0.16 * (texture2D(uLight, vec2(vK.z * 0.11, 0.3)).b - 0.5) + 0.05 * web) discard;
      c = mix(vec3(0.125, 0.105, 0.085), c * 1.15, clamp(r + smoothstep(0.35, 0.0, vK.w), 0.0, 1.0)) * (0.55 + 0.8 * web) * (0.7 + 0.5 * a.b) + vec3(0.10, 0.03, 0.02) * vein * vein * 0.6; q = slopeOf(a.rg) * 0.6;
      cav = 0.55 + 0.45 * smoothstep(0.0, 0.3, vK.w); deepTrans = 0.8 * (1.0 - r) * smoothstep(0.1, 0.6, vK.w); hideWet = 0.45; bend += vec3((fract(rz) - 0.5) * 0.55 * smoothstep(0.0, 0.3, vK.w), 0.0, 0.0);
    } else if (kind == 2.0) { // barnacle: chalky plates, a dark mouth
      float plates = 0.6 + 0.4 * abs(sin(vK.z * 9.0 + fine * 2.0)); c = mix(vec3(0.42, 0.39, 0.32), vec3(0.56, 0.54, 0.46), fine) * plates * mix(0.55, 1.0, a.b);
      c = mix(c, vec3(0.13, 0.14, 0.075), smoothstep(0.55, 0.75, wide + 0.2 * fine) * 0.8); cav = smoothstep(-0.1, 0.55, vK.w) * vK.y; hideWet = 0.75;
    } else if (kind == 3.0) { // eyelid: thin, dark, damp; raw along the rim (vK.z: metres from the rim)
      c = mix(vec3(0.055, 0.044, 0.040), vec3(0.16, 0.135, 0.115), smoothstep(0.25, 1.1, vK.z + (fine - 0.5) * 0.5)) * (0.55 + 0.7 * a.b);
      float mott = texture2D(uLight, side * vec2(0.42, 0.9)).b, vein = texture2D(uLight, side * vec2(0.8, 0.5) + 0.6).r; // pigment creeps over it in blots, vessels show between them
      vec3 raw = mix(vec3(0.165, 0.062, 0.050), vec3(0.24, 0.045, 0.032), vein * vein) * (0.45 + 0.9 * a.b); raw = mix(raw, vec3(0.030, 0.024, 0.024), smoothstep(0.42, 0.62, mott + vK.z * 1.1));
      c = mix(raw, c, smoothstep(0.03, 0.17, vK.z + (a.b - 0.5) * 0.05)); hideWet = mix(0.20, 0.42, smoothstep(0.05, 0.3, vK.z)); cav *= 0.85; q *= smoothstep(-0.02, 0.22, vK.z);
    }
    bend += vec3(-q.x, mix(0.0, q.y, s), mix(q.y, 0.0, s)); // x of the tile runs toward the tail
    n = normalize(n + bend * (1.0 - 0.75 * smoothstep(18.0, 60.0, dist)));
    vec3 T = normalize(vec3(vAhead.x, 0.0, vAhead.z)); hideN = normalize(T * n.x + vec3(0.0, n.y, 0.0) + vec3(-T.z, 0.0, T.x) * n.z);
    hideOpen = cav * vK.y; return c;
  }`;

export const hideHooks = (uniforms, extra) => ({
  uniforms, fragPars: HIDE_PARS, lamplight: 0, fogScale: 0.7, ...extra,
  fragColor: 'diffuseColor.rgb = readHide(); deepAO = hideOpen;',
  fragRough: 'roughnessFactor = hideWet;',
  fragNormal: 'if (!gl_FrontFacing && vK.x > 0.5 && vK.x < 1.5) hideN = -hideN; normal = normalize((viewMatrix * vec4(hideN, 0.0)).xyz);',
  fragEmissive: 'totalEmissiveRadiance += lamps(vDeepWP, hideN, normalize(cameraPosition - vDeepWP), diffuseColor.rgb, hideWet, 0.12) * hideOpen + ripple(vDeepWP, hideN) * diffuseColor.rgb * hideOpen;',
});

/** Far off it is only a darkness in the water; at uVeil 1 there is nothing but water, so it comes out of the murk and goes back into it without an edge. */
const veil = (mat) => {
  const before = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => { before(sh, r); sh.fragmentShader = sh.fragmentShader.replace('gl_FragColor.rgb = deepFog(', 'gl_FragColor.rgb *= mix(1.0, 0.22, smoothstep(12.0, 34.0, distance(vDeepWP, cameraPosition))); gl_FragColor.rgb = mix(deepWater(normalize(vDeepWP - cameraPosition)), gl_FragColor.rgb, 1.0 - uVeil); if (uVeil < 1.0) gl_FragColor.rgb = deepFog('); };
  mat.customProgramCacheKey = () => `${key()}-veil`;
  return mat;
};
export const hideMaterial = (uniforms, extra, side = THREE.FrontSide) => veil(patchUnderwater(new THREE.MeshStandardMaterial({ metalness: 0, side }), hideHooks(uniforms, extra)));

/* ---------------- the body ---------------- */

const curve = (pts) => (x) => { // smooth through [x, y] pairs
  let i = 1; while (i < pts.length - 1 && x > pts[i][0]) i++;
  const p = (k) => pts[Math.min(pts.length - 1, Math.max(0, k))], [x0, y0] = p(i - 1), [x1, y1] = p(i), h = x1 - x0, t = Math.min(1, Math.max(0, (x - x0) / h));
  const m = (k) => { const [a, b] = p(k - 1), [c, d] = p(k + 1); return c > a ? (d - b) / (c - a) * h : 0; }, t2 = t * t, t3 = t2 * t;
  return y0 * (2 * t3 - 3 * t2 + 1) + m(i - 1) * (t3 - 2 * t2 + t) + y1 * (3 * t2 - 2 * t3) + m(i) * (t3 - t2);
};
const TOP = curve([[0, 3.6], [0.5, 4.9], [1.5, 6.0], [3.5, 7.3], [6.5, 8.9], [10, 10.6], [16, 12.4], [24, 13.1], [36, 12.3], [48, 9.9], [58, 7.6], [66, 6.2], [70, 5.9]]);
const BOTTOM = curve([[0, 2.6], [0.5, 1.6], [1.5, 0.9], [3.5, 0.5], [6.5, 0.3], [24, 0.3], [36, 0.6], [48, 1.8], [58, 3.2], [66, 4.2], [70, 4.6]]);
const DEEP = curve([[0, 0.05], [0.5, 1.0], [1.5, 1.75], [3.5, 2.55], [6.5, 3.15], [10, 3.6], [16, 3.75], [24, 3.8], [36, 3.3], [48, 2.1], [58, 1.0], [66, 0.35], [70, 0.12]]);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Point on the bare loft: q runs from the belly (0) up the near side to the back (0.5) and down the far side (1). */
function loft(X, q, out) {
  const t = TOP(X), b = BOTTOM(X), d = DEEP(X), a = q * Math.PI * 2 - Math.PI / 2, s = Math.sin(a), c = Math.cos(a), e = 2 / (s < 0 ? 3.7 : 2.7);
  return out.set(-X, (t + b) / 2 + Math.sign(s) * Math.abs(s) ** e * (t - b) / 2, MID + Math.sign(c) * Math.abs(c) ** e * d);
}

function sculpt({ relief, quality }) {
  const S = new Simplex(909), high = quality === 'high', p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  const { w, h, sx, sy, data } = relief, height = (X, y) => { // the sculpted relief, and slow folds along the flank behind it
    const u = Math.min(w - 1.001, Math.max(0, X / sx * (w - 1))), v = Math.min(h - 1.001, Math.max(0, y / sy * (h - 1))), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, k = j * w + i;
    const head = X < sx ? (data[k] * (1 - f) + data[k + 1] * f) * (1 - g) + (data[k + w] * (1 - f) + data[k + w + 1] * f) * g : 0, t = smooth(21.8, 24, X), thin = smooth(68, 46, X);
    const flank = t > 0 ? (0.26 * S.noise2(X * 0.16, y * 0.3) + 0.20 * (Math.abs(Math.sin(X * 0.62 + S.noise2(X * 0.1, y * 0.18) * 2.2)) ** 0.5 - 0.7) * (0.5 + 0.5 * S.noise2(X * 0.13 + 7, y * 0.2)) + 0.10 * S.noise2(X * 0.5, y * 0.8)) * (0.25 + 0.75 * thin) : 0;
    return head * (1 - t) + flank * t;
  };
  const normalAt = (X, q) => { const e = 0.002, x0 = Math.max(0.02, X - 0.06), x1 = X + 0.06; loft(x1, q, a).sub(loft(x0, q, p)); loft(X, q + e, b).sub(loft(X, q - e, p)); return n.crossVectors(b, a).normalize(); };
  const skin = (X, q, out) => { normalAt(X, q); loft(X, q, out); const k = height(X, out.y) * smooth(-0.35, 0.35, n.z) * smooth(0, 1.2, X) + (n.z < 0 ? 0.2 * S.noise2(X * 0.3, out.y * 0.5) : 0); return out.addScaledVector(n, k); };

  /* rings, close together round the eye; columns likewise */
  const step = high ? 0.17 : 0.25, xs = []; for (let x = 0; x < 24.5; x += x < 1 ? 0.12 : step) xs.push(x); for (let x = 24.6; x < LENGTH; x += high ? 0.7 : 1.1) xs.push(x); xs.push(LENGTH);
  const near = high ? 84 : 58, far = high ? 26 : 16, qs = [], M = 400, len = [0]; { let last = loft(10, 0, new THREE.Vector3()).clone(); for (let i = 1; i <= M; i++) { const c = loft(10, i / M * 0.5, p).clone(); len.push(len[i - 1] + c.distanceTo(last) * (c.y < 6.2 ? 1.6 : 1)); last = c; } }
  for (let i = 0, k = 0; i < near; i++) { const L = i / near * len[M]; while (len[k + 1] < L) k++; qs.push((k + (L - len[k]) / Math.max(1e-6, len[k + 1] - len[k])) / M * 0.5); }
  for (let i = 0; i <= far; i++) qs.push(0.5 + i / far * 0.5);
  const R = xs.length, C = qs.length, pos = new Float32Array(R * C * 3), kind = new Float32Array(R * C * 4), idx = [];
  for (let i = 0, k = 0; i < R; i++) for (let j = 0; j < C; j++, k++) { skin(xs[i], qs[j], p).toArray(pos, k * 3); kind[k * 4 + 1] = 0.45 + 0.55 * smooth(0.02, 0.16, Math.min(qs[j], 1 - qs[j])); }
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) { const k = i * C + j; idx.push(k, k + 1, k + C, k + 1, k + C + 1, k + C); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aK', new THREE.BufferAttribute(kind, 4)); g.setIndex(idx); g.computeVertexNormals();
  const N = g.attributes.normal; for (let i = 0; i < R; i++) { const k = i * C, m = k + C - 1; n.set(N.getX(k) + N.getX(m), N.getY(k) + N.getY(m), N.getZ(k) + N.getZ(m)).normalize(); N.setXYZ(k, n.x, n.y, n.z); N.setXYZ(m, n.x, n.y, n.z); }
  const parts = [g];

  /* fins: a ragged sail along the back, a tail like a door, and one long paddle folded against each flank */
  const fin = (nu, nv, rays, at) => {
    const P = [], K = [], I = []; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { at(i / nu, j / nv, p); P.push(p.x, p.y, p.z); K.push(1, 1, i / nu * rays, j / nv); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const k = i * (nv + 1) + j; I.push(k, k + nv + 1, k + 1, k + 1, k + nv + 1, k + nv + 2); }
    const f = new THREE.BufferGeometry(); f.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); f.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4)); f.setIndex(I); f.computeVertexNormals(); parts.push(f);
  };
  fin(high ? 80 : 48, 5, 34, (u, v, o) => { const X = 27 + u * 38; o.set(-X - v * 2.2, TOP(X) - 0.35 + v * (0.5 + 3.4 * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.7 * (0.8 + 0.2 * Math.sin(X * 0.9))), MID + 0.25 * v * Math.sin(X * 0.55)); });
  fin(28, 8, 16, (u, v, o) => { const k = u * 2 - 1, s = Math.abs(k) ** 0.8; o.set(-66.5 - v * (3.2 + 5.6 * s) - 2.2 * s * v, 5.25 + k * (0.7 + v * (3.4 + 2.6 * s)), MID + 0.35 * Math.sin(k * 4) * v); });
  for (const s of [1, -1]) fin(high ? 22 : 14, 8, 13, (u, v, o) => { // u across the root, v out to the tip
    const X = 24.6 + u * 2.6 + v * (8.5 - u * 3.4), y = 5.0 - u * 1.9 - v * 1.4 + 0.5 * v * v; loft(Math.min(X, 60), 0.2, a);
    o.set(-X, y, s > 0 ? Math.max(a.z, -1.2) + 0.05 + 0.75 * Math.sin(v * 2.4) + 0.12 * Math.sin(u * 9) * v : 2 * MID - a.z - 0.4 - v * 1.5);
  });

  /* barnacles */
  const rnd = mulberry32(12), cone = [[1.05, -0.15], [0.94, 0.28], [0.66, 0.74], [0.5, 0.86], [0.38, 0.74], [0.24, 0.34], [0, 0.26]], q4 = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), m = new THREE.Matrix4(), c = new THREE.Vector3();
  const seat = (X, y, o) => { let lo = 0, hi = 0.5; for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; loft(X, mid, p); if (p.y < y) lo = mid; else hi = mid; } const q = (lo + hi) / 2; skin(X, q, o); return q; };
  const shell = (X, y, r) => {
    const q = seat(X, y, c), e = 0.012; skin(X + 0.1, q, a).sub(skin(X - 0.1, q, p)); skin(X, q + e, b).sub(skin(X, q - e, p)); const nn = new THREE.Vector3().crossVectors(b, a).normalize(), P = [], K = [], I = [], sides = r > 0.07 ? 11 : 7, tall = 0.75 + rnd() * 0.7, turn = rnd() * 7;
    nn.x += (rnd() - 0.5) * 0.35; nn.y += (rnd() - 0.5) * 0.35; nn.normalize();
    cone.forEach(([rad, hh], i) => { for (let j = 0; j <= sides; j++) { const t = j % sides / sides * Math.PI * 2, rib = 1 + (j % 2 ? 0.13 : -0.07) * (i < 4 ? 1 : 0.4) + 0.12 * Math.sin(t * 2 + turn); P.push(Math.cos(t) * rad * rib, hh * tall * (1 + (i > 1 && i < 5 ? 0.14 * Math.sin(t * 3 + turn) : 0)), Math.sin(t) * rad * rib); K.push(2, i < 4 ? 0.55 + 0.45 * Math.min(1, i / 2) : [0.55, 0.16, 0.05][i - 4], j + turn, i < 4 ? 1 : 0.3); } });
    for (let i = 0; i < cone.length - 1; i++) for (let j = 0; j < sides; j++) { const k = i * (sides + 1) + j; I.push(k, k + sides + 1, k + 1, k + 1, k + sides + 1, k + sides + 2); }
    const f = new THREE.BufferGeometry(); f.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); f.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4)); f.setIndex(I);
    f.applyMatrix4(m.compose(c, q4.setFromUnitVectors(up, nn), a.set(r, r, r))); f.computeVertexNormals(); parts.push(f);
  };
  relief.shells.forEach(([X, y, r], i) => { if (high || r > 0.06) shell(X, y, r); });
  for (let i = 0; i < (high ? 130 : 60); i++) { const k = Math.floor(i / 13), X = 27 + k * 3.1 + rnd() * 1.6, y = 3 + (k * 37 % 7) + rnd() * 1.4; if (y < TOP(X) - 1.5 && y > BOTTOM(X) + 0.8) shell(X, y, 0.05 + 0.14 * rnd() ** 2); }
  return mergeGeometries(parts);
}

export function buildLeviathan({ tex, relief, quality }) {
  const uniforms = {
    uPath: { value: new THREE.Vector4(-400, -22, -57, 3) }, uSwim: { value: new THREE.Vector3(0, 3.4, 1) }, uVeil: { value: 1 },
    uHide: { value: tex.hide }, uHead: { value: tex.beast }, uHeadN: { value: tex.beastN },
  };
  const vertexPars = `${PATH_GLSL} attribute vec4 aK; ${HIDE_VARYINGS}`;
  const mat = hideMaterial(uniforms, {
    vertexPars, normalBegin: 'vec2 bT; { vec3 q = position; vBN = normal; beast(q, objectNormal, bT); vAhead = mat3(modelMatrix) * vec3(bT.x, 0.0, bT.y); vK = aK; vB = vec3(-position.x, position.yz); }',
    vertexBegin: '{ vec3 nn = vec3(0.0, 0.0, 1.0); beast(transformed, nn, bT); }',
  }, THREE.DoubleSide);
  const mesh = new THREE.Mesh(sculpt({ relief, quality }), mat);
  mesh.castShadow = true; mesh.frustumCulled = false; mesh.name = 'leviathan';
  mesh.customDepthMaterial = animatedDepthMaterial({ vertexPars: PATH_GLSL, vertexBegin: '{ vec3 nn = vec3(0.0, 0.0, 1.0); vec2 t2; beast(transformed, nn, t2); }', uniforms });
  return { mesh, uniforms };
}
