import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../core/noise.js';
import { P, ZC } from './build.js';
import { BOOK_SKIN } from './books.js';
import { K, LENGTH, T, createSwim, SWIM_GLSL } from './swim.js';

/*
 * The flock becomes a whale. Books leave the shelves, wheel in the shaft, and settle on seats spread over the body of a
 * humpback (scripts/bake/library/whale.py): covers for its hide, rows of spines for the pleats of its throat, open books
 * for flippers and flukes. Each one knows its shelf, its seat and four seconds: when it leaves, joins, lets go, is home.
 */
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** The table written by scripts/bake/library/whale.py. */
export function readWhale(buffer) {
  const raw = new Uint8Array(buffer), len = new DataView(raw.buffer, raw.byteOffset).getUint32(0, true), { n, lo, hi, eye, look, rings } = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + len)));
  let o = raw.byteOffset + 4 + len;
  const points = (m) => { const q = new Uint16Array(raw.buffer.slice(o, o += m * 6)), out = new Float32Array(m * 3); for (let i = 0; i < m; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = lo[k] + q[k * m + i] / 65535 * (hi[k] - lo[k]); return out; };
  const bytes = (signed) => new (signed ? Int8Array : Uint8Array)(raw.buffer, o, (o += n, n));
  const seat = points(n), hull = points(rings[0] * rings[1]), nx = bytes(true), nz = bytes(true), kind = bytes(), tone = bytes(), along = bytes(), normal = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let x = nx[i] / 127, z = nz[i] / 127; const y = 1 - Math.abs(x) - Math.abs(z);
    if (y < 0) { const q = (1 - Math.abs(z)) * (x < 0 ? -1 : 1); z = (1 - Math.abs(x)) * (z < 0 ? -1 : 1); x = q; }
    const l = Math.hypot(x, y, z); normal.set([x / l, y / l, z / l], i * 3);
  }
  return { n, seat, normal, kind, tone, along, hull, rings, eye: V3(...eye), look: V3(...look).normalize() };
}

/**
 * A book that can open. position: (distance from the spine 0..1, depth from the cover 0 to the middle of the pages 1, height -0.5..0.5),
 * normal: (side, which face, where across the back). Faces as in BOOK_SKIN; 4 is a loose leaf.
 */
function openBook() {
  const pos = [], nor = [], uv = [], idx = [];
  const v = (side, face, w, k, z, u, q, e = 0) => { pos.push(w, k, z); nor.push(side, face, e); uv.push(u, q); return pos.length / 3 - 1; };
  const strip = (n, make) => { for (let i = 0, a = make(0); i < n; i++) { const b = make((i + 1) / n); idx.push(a[0], b[0], a[1], a[1], b[0], b[1]); a = b; } };
  for (const s of [1, -1]) {
    strip(1, (t) => [v(s, 1, t, 0, -0.5, t, 0), v(s, 1, t, 0, 0.5, t, 1)]);
    const W = [0, 0.12, 0.5, 0.955];
    strip(3, (t) => { const w = W[Math.round(t * 3)]; return [v(s, 3, w, 1, -0.475, w, 0), v(s, 3, w, 1, 0.475, w, 1)]; });
    strip(1, (t) => [v(s, 5, 0.955, t, -0.475, t, 0), v(s, 5, 0.955, t, 0.475, t, 1)]); // fore-edge
    for (const e of [-0.475, 0.475]) strip(1, (t) => [v(s, 6, 0.05 + t * 0.905, 0, e, 0, t, Math.sign(e)), v(s, 6, 0.05 + t * 0.905, 1, e, 1, t, Math.sign(e))]); // head and tail
    strip(2, (t) => [v(s, 4, t * 0.94, 1, -0.47, t, 0), v(s, 4, t * 0.94, 1, 0.47, t, 1)]);
  }
  strip(3, (t) => [v(1, 0, 0, 0, -0.5, t, 0, t * 2 - 1), v(1, 0, 0, 0, 0.5, t, 1, t * 2 - 1)]);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}

const FLIGHT = /* glsl */`
  attribute vec4 aHome, aTurn, aSize, aSkin, aSeat, aFace, aWhen, aSeed;
  varying float vFace, vShade, vGlow; varying vec4 vBook; varying vec2 vBUv; varying vec3 vDim;
  uniform vec3 uEye;
  mat3 turned(vec4 q) { vec3 a = q.xyz * 2.0, x = q.x * a, w = q.w * a; float yy = q.y * a.y, yz = q.y * a.z, zz = q.z * a.z; return mat3(1.0 - yy - zz, x.y + w.z, x.z - w.y, x.y - w.z, 1.0 - x.x - zz, yz + w.x, x.z + w.y, yz - w.x, 1.0 - x.x - yy); }

  // starlings: a ball that is wound up, stretched and folded over itself while waves run through it
  vec3 cloud(float t) {
    float w = uWheel + (t - uT) * 0.95; vec3 q = aSeed.xyz; float r = length(q), a = w * (1.35 - 0.5 * r) + aSeed.w * 0.5;
    q.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * q.xz;
    q += 0.30 * sin(q.yzx * 3.1 + vec3(0.9, 1.3, 0.7) * w) + 0.13 * sin(q.zxy * 6.3 - vec3(1.7, 1.1, 2.1) * w);
    float b = 0.35 * w, stretch = 0.75 + 0.35 * sin(w * 0.6);
    q.xy = mat2(cos(0.5 * sin(b)), sin(0.5 * sin(b)), -sin(0.5 * sin(b)), cos(0.5 * sin(b))) * q.xy;
    return uHeart + uCloud + q * vec3(2.3 + 0.7 * stretch, 1.75 - 0.5 * stretch, 1.75);
  }
  // six rivers wind up the shaft, one for each wall of shelves
  vec3 river(float t, vec3 home) {
    float k = clamp((t - aWhen.z) / (aWhen.w - aWhen.z), 0.0, 1.0), e = k * k * (3.0 - 2.0 * k); vec2 h = home.xz - uHeart.xz;
    float a = atan(h.x, h.y) - (1.0 - e) * (3.4 + 0.10 * (home.y + 9.0)) + (aSeed.x + 0.6 * sin(t * 2.1 + aSeed.w * 6.3) * aSeed.y) * 0.24;
    float r = 2.25 + 0.4 * aSeed.z + 0.7 * smoothstep(0.75, 1.0, k); // the ones that let go last have the farthest to climb
    return vec3(uHeart.x + sin(a) * r, mix(-10.5 - 3.0 * aSeed.w, home.y + 1.1 + 0.4 * aSeed.y, pow(k, 0.85)), uHeart.z + cos(a) * r);
  }
  vec3 place(float t, vec3 out_, vec3 seat) {
    float push = 0.075 * amble(aWhen.x - 2.6, aWhen.x - 0.4, t) + 0.95 * amble(aWhen.x - 0.1, aWhen.x + 1.0, t) + aSize.w * 0.5 * amble(aWhen.x, aWhen.x + 1.0, t);
    vec3 p = aHome.xyz + out_ * push; p.y += 0.22 * amble(aWhen.x + 0.4, aWhen.x + 1.3, t);
    if (t < aWhen.y + 2.0) { float k = amble(aWhen.x + 0.3, aWhen.x + 3.1, t); if (k > 0.0) { p = mix(p, cloud(t), k); p.y += 0.5 * sin(k * 3.1416) * aSeed.w; } }
    p = mix(p, seat, amble(aWhen.y, aWhen.y + 1.8, t));
    if (t > aWhen.z) {
      p = mix(p, river(t, aHome.xyz), amble(aWhen.z, aWhen.z + 1.3, t));
      p = mix(p, aHome.xyz + out_ * 0.85 * (1.0 - amble(aWhen.w - 0.7, aWhen.w, t)), amble(aWhen.w - 1.9, aWhen.w - 0.6, t));
    }
    float loose = amble(aWhen.x + 0.3, aWhen.x + 1.2, t) * (1.0 - amble(aWhen.w - 1.3, aWhen.w - 0.8, t));
    return loose > 0.0 ? mix(p, keep(p, 0.13), loose) : p;
  }
  void book(out vec3 at, out vec3 facing) {
    float t = uT; at = vec3(0.0, -900.0, 0.0); facing = vec3(0.0, 1.0, 0.0); if (t < aWhen.x || t > aWhen.w) return; // still, or again, one of the books on the shelves
    mat3 H = turned(aTurn); vec3 out_ = -H[1];
    float kind = aSeat.w, fin = step(1.5, kind), flipper = fin * step(kind, 2.5) * aFace.w, fluke = step(2.5, kind) * aFace.w;
    // the seat, now and a moment later
    vec3 n = aFace.xyz, f = vec3(1.0, 0.0, 0.0), n1 = n, f1 = f, seat = swim(aSeat.xyz, n, f, flipper, fluke, 0.0), seat1 = swim(aSeat.xyz, n1, f1, flipper, fluke, 0.06);
    float slim = (1.0 - fin) * smoothstep(0.60, 0.88, 0.5 - aSeat.x / 17.0), grown = mix(1.0, uGrow * (1.0 - 0.38 * aFace.w * fin) * (1.0 - 0.36 * slim) * (kind > 0.5 && kind < 1.5 ? 0.92 : 1.0), amble(aWhen.y, aWhen.y + 1.8, t) * (1.0 - amble(aWhen.z, aWhen.z + 1.3, t)));
    float thick = aSize.x * grown, wide = aSize.y * grown, high = aSize.z * grown;
    f = normalize(f - n * dot(n, f)); mat3 S; float shimmer = 0.5 + 0.5 * sin(uBeat * 2.0 - (0.5 - aSeat.x / 17.0) * 16.0 + aSeed.w * 1.5);
    if (kind < 0.5) { S[0] = n; S[1] = normalize(n * (0.13 + 0.10 * aSeed.w) * (1.0 - 0.6 * slim) - f + cross(n, f) * (aSeed.x * 0.22)); S[2] = cross(S[0], S[1]); S[2] = normalize(S[2]); S[0] = cross(S[1], S[2]); } // a scale: its back to the front, its pages trailing
    else if (kind < 1.5) { S[1] = -n; S[2] = normalize(f + cross(n, f) * aSeed.x * 0.04); S[0] = cross(S[1], S[2]); } // a pleat: only its spine shows
    else { S[1] = n * (aSeed.w < 0.42 ? 1.0 : -1.0); S[2] = normalize(f + cross(n, f) * (aSeed.x * 0.5 - 0.35 * sign(aSeat.z))); S[0] = cross(S[1], S[2]); }
    vec3 pivot = kind < 0.5 ? -S[1] * wide * 0.5 - S[0] * 0.01 : kind < 1.5 ? n * (0.015 + 0.03 * aSeed.w) : vec3(0.0);
    seat += pivot; seat1 += pivot;
    vec3 p = place(t, out_, seat), go = place(t + 0.06, out_, seat1) - p;
    float seated = amble(aWhen.y + 0.3, aWhen.y + 1.7, t) * (1.0 - amble(aWhen.z, aWhen.z + 0.8, t));
    float shelved = 1.0 - amble(aWhen.x + 0.15, aWhen.x + 1.1, t) + amble(aWhen.w - 1.5, aWhen.w - 0.6, t);
    // on the wing: head first, up is up, leaning into the turn
    vec3 fly2 = normalize(go + H[2] * 0.0004), in_ = normalize(vec3(uHeart.x - p.x, 0.0, uHeart.z - p.z) + 1e-3), fly0 = normalize(cross(fly2, vec3(0.05, 1.0, 0.05) + in_ * 0.45)), fly1 = cross(fly2, fly0) * -1.0;
    float wing = (1.0 - shelved) * (1.0 - seated);
    vec3 z = normalize(H[2] * shelved + S[2] * seated + fly2 * wing + 1e-4), x = H[0] * shelved + S[0] * seated + fly0 * wing; x = normalize(x - z * dot(x, z) + 1e-5); vec3 y = cross(z, x);
    // how far it is open: 0 flat, pi/2 shut
    float ph = 6.2832 * (2.1 + 1.3 * aSeed.w) * t + aSeed.x * 17.0, amp = 0.22 + 0.55 * smoothstep(-0.4, 0.6, sin(0.9 * t + aSeed.w * 20.0));
    float shut = 1.5708, flap = 0.12 + amp * sin(ph), held = fin > 0.5 ? 0.20 + 0.16 * sin(uBeat * 2.0 + aFace.w * 3.0 + aSeed.w * 2.0) : shut - 0.16 * shimmer * shimmer * step(kind, 0.5);
    float open = shut * shelved + held * seated + flap * wing, c = cos(open), s = sin(open);
    float side = normal.x, half_ = thick * 0.5; vec3 W = vec3(side * c, s, 0.0), I = vec3(-side * s, c, 0.0), q, o;
    if (normal.y < 0.5) { float bow = 0.09 * wide * (1.0 - normal.z * normal.z) * (0.35 + 0.65 * s); q = vec3(normal.z * half_, -bow, position.z * high); o = normalize(vec3(normal.z * 0.75, -1.0, 0.0)); }
    else {
      float w = position.x, fan = mix(0.72, 1.0, s) * mix(1.0, 0.9, w); vec3 gutter = vec3(0.0, half_ * 0.3, 0.0);
      q = vec3(side * half_, 0.0, 0.0) + W * (w * wide) + I * (position.y * half_ * fan * 0.995);
      if (normal.y > 2.5 && normal.y < 4.5) q = mix(gutter, q, smoothstep(0.0, 0.12, w));
      o = normal.y < 1.5 ? -I : normal.y < 4.5 ? I : normal.y < 5.5 ? W : vec3(0.0, 0.0, normal.z);
      if (normal.y > 3.5 && normal.y < 4.5) { // a leaf that lags behind the covers
        float a = open + c * (0.35 + 0.45 * sin(ph - 1.1 - w * 0.8)) * (0.4 + 0.6 * wing); q = gutter + vec3(side * cos(a), sin(a), 0.0) * w * wide * 0.96 + I * half_ * fan * smoothstep(0.0, 0.2, w); o = vec3(-side * sin(a), cos(a), 0.0);
      }
      q.z = position.z * high;
    }
    at = p + x * q.x + y * q.y + z * q.z; facing = x * o.x + y * o.y + z * o.z;
    vFace = normal.y; vBook = aSkin; vBUv = uv; vDim = vec3(thick, high, wide);
    // shade: tucked under its neighbour on the whale, deep in the cloud, or still between its neighbours on the shelf
    float under = kind < 0.5 ? mix(0.42, 1.0, smoothstep(0.0, 0.55, position.x)) : kind < 1.5 ? mix(0.35, 1.0, smoothstep(0.35, 0.0, position.x)) : 1.0;
    vShade = mix(mix(1.0, 0.5 + 0.5 * length(aSeed.xyz), wing), under, seated);
    vShade *= mix(1.0, mix(1.0, 0.4, smoothstep(0.08, 0.7, position.x)), shelved);
    vec3 e = vec3(aSeat.xy, abs(aSeat.z)) - uEye; vGlow = seated * 0.30 / (dot(e, e) * 2.2 + 0.12);
  }
`;

/** What the flying books and the whale's own parts share: their place in the world, computed in the vertex shader. */
function posed(lamp, mat, uniforms, cell, { pars, begin, frag, key }) {
  return lamp.patch(mat, (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uGrow;\n${SWIM_GLSL.replaceAll('WAY_CELL', cell.toFixed(6))}\n${pars}`)
      .replace('#include <beginnormal_vertex>', `vec3 poseAt, objectNormal; ${begin}\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3(tangent.xyz);\n#endif`)
      .replace('#include <begin_vertex>', 'vec3 transformed = poseAt;');
    frag?.(s);
  }, key);
}

/** Choose a shelf for every seat: near ones first, by the colour the whale wants there. */
function homes(whale, count, layout, rnd) {
  const near = [], n = layout.mats.length;
  for (let i = 0; i < n; i++) { const e = layout.mats[i].elements; if (e[14] > ZC - 7.6 && !layout.flat[i]) near.push(i); }
  const lum = (i) => layout.data[i * 4 + 1] * 0.3 + layout.data[i * 4 + 2] * 0.5 + layout.data[i * 4 + 3] * 0.2;
  // storeys the books come from, and how many of each hundred
  const share = [[0, 46], [1, 18], [-1, 16], [2, 8], [-2, 8], [-3, 4]], used = new Set(), out = [];
  for (let i = 0; i < count; i++) {
    let r = rnd() * 100, storey = 0; for (const [k, w] of share) { if ((r -= w) < 0) { storey = k; break; } }
    const want = whale.tone[i] / 255, target = 0.035 + 0.33 * want ** 1.2; let best = -1, d = 1e9;
    for (let q = 0; q < 26; q++) { const j = near[Math.floor(rnd() * near.length)]; if (used.has(j * 8 + storey + 3)) continue; const e = Math.abs(Math.sqrt(lum(j)) - Math.sqrt(target)); if (e < d) { d = e; best = j; } }
    used.add(best * 8 + storey + 3); out.push({ i: best, storey });
  }
  return out;
}

export function buildWhale({ bytes, layout, books, atlas, lamp, quality, eyeMats }) {
  const whale = readWhale(bytes), swim = createSwim(), rnd = mulberry32(2100), count = Math.round(whale.n * (quality === 'high' ? 1 : quality === 'medium' ? 0.62 : 0.4));
  const U = { ...swim.uniforms, uGrow: { value: Math.min(1.38, Math.sqrt(whale.n / count) * 1.04) }, uEye: { value: whale.eye.clone() }, uAtlas: { value: atlas.map }, uGold: { value: atlas.mask } };
  const joinAt = swim.at(2.6), shedAt = swim.at(17.45); // the cloud it swims out of, and the depth at which it comes apart
  const joins = (s) => swim.when(s, joinAt - 4.6 * Math.min(1, s)), sheds = (s) => swim.when(s, shedAt);

  /* ---------------- the books ---------------- */
  const geo = openBook(), A = Object.fromEntries(['aHome', 'aTurn', 'aSize', 'aSkin', 'aSeat', 'aFace', 'aWhen', 'aSeed'].map((k) => [k, new Float32Array(count * 4)])), away = new Float32Array(layout.mats.length * 2).fill(1e6);
  const X = V3(), Y = V3(), Z = V3(), Q = new THREE.Quaternion(), B = new THREE.Matrix4(), S = V3(), O = V3();
  const from = homes(whale, count, layout, rnd);
  for (let i = 0; i < count; i++) {
    const h = from[i], M = layout.mats[h.i]; M.extractBasis(X, Y, Z); S.set(X.length(), Y.length(), Z.length()); X.divideScalar(-S.x); Y.divideScalar(S.y); Z.divideScalar(S.z);
    O.setFromMatrixPosition(M).addScaledVector(Z, -S.z / 2); O.y += h.storey * P; Q.setFromRotationMatrix(B.makeBasis(X, Z, Y));
    const s = 0.5 - whale.seat[i * 3] / LENGTH, join = joins(s) + rnd() * 0.9, shed = sheds(s) + rnd() * 1.1;
    // a wave of departures runs along the shelves: a few at first, then all at once
    const wave = 0.5 + 0.5 * Math.sin(Math.atan2(O.x, O.z - ZC) * 2 + O.y * 0.9), r = 0.62 * rnd() + 0.38 * wave, leave = Math.min(join - 3.3, T.leave + 6.4 * r ** 0.62);
    const land = Math.min(T.home, shed + 4.6 + 0.12 * Math.abs(h.storey - 1) + rnd() * 1.4);
    let a, b, c; do { a = rnd() * 2 - 1; b = rnd() * 2 - 1; c = rnd() * 2 - 1; } while (a * a + b * b + c * c > 1);
    A.aHome.set([O.x, O.y, O.z, h.storey], i * 4); A.aTurn.set([Q.x, Q.y, Q.z, Q.w], i * 4); A.aSize.set([S.x, S.z, S.y, S.z], i * 4); A.aSkin.set(layout.data.subarray(h.i * 4, h.i * 4 + 4), i * 4);
    A.aSeat.set([...whale.seat.subarray(i * 3, i * 3 + 3), whale.kind[i]], i * 4); A.aFace.set([...whale.normal.subarray(i * 3, i * 3 + 3), whale.along[i] / 255], i * 4);
    A.aWhen.set([leave, join, shed, land], i * 4); A.aSeed.set([a, b, c, rnd()], i * 4);
    if (h.storey === 0) { away[h.i * 2] = leave; away[h.i * 2 + 1] = land; }
  }
  for (const k in A) geo.setAttribute(k, new THREE.InstancedBufferAttribute(A[k], 4));
  geo.instanceCount = count; books.geometry.setAttribute('aAway', new THREE.InstancedBufferAttribute(away, 2));
  const paper = posed(lamp, new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }), U, swim.cell, {
    key: 'flight', pars: FLIGHT, begin: 'book(poseAt, objectNormal);',
    frag: (s) => {
      s.fragmentShader = s.fragmentShader
        .replace('vec3 shaftIrr = uShaftLight *', 'vec3 shaftIrr = uShaftLight * (vFace > 2.5 ? 0.24 : 0.5) *') // most of the light from above is caught by the books above
        .replace('max(d2, 0.09)', 'max(d2, 1.6)') // they brush past lamps that would otherwise burn them white
        .replace('#include <common>', `#include <common>\nvarying float vShade, vGlow;\n${BOOK_SKIN}`)
        .replace('#include <map_fragment>', 'float goldM = 0.0, bRough = 0.62; bookSkin(diffuseColor.rgb, goldM, bRough, gl_FrontFacing); diffuseColor.rgb *= vShade;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = goldM * 0.85; roughnessFactor = mix(bRough, 0.26, goldM);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.62, 0.30) * vGlow;');
    },
  });
  const flight = new THREE.Mesh(geo, paper); flight.name = 'whale-books';

  /* ---------------- the dark under them, and its eyes: two reading lamps ---------------- */
  const [R, C] = whale.rings, hull = new THREE.BufferGeometry(), idx = [], life = [];
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
    const s = 0.5 - whale.hull[(i * C + j) * 3] / LENGTH; life.push(joins(s) + 1.5, sheds(s) + 0.2);
    if (i < R - 1) { const a = i * C + j, b = i * C + (j + 1) % C; idx.push(a, a + C, b, b, a + C, b + C); }
  }
  hull.setAttribute('position', new THREE.Float32BufferAttribute(whale.hull, 3)); hull.setIndex(idx); hull.computeVertexNormals(); hull.setAttribute('aLife', new THREE.Float32BufferAttribute(life, 2));
  const solid = (mat, key, frag) => posed(lamp, mat, U, swim.cell, { key: `whale${key}`, frag, pars: 'attribute vec2 aLife; attribute vec4 aFrom;', begin: /* glsl */`
    float here = smoothstep(aLife.x, aLife.x + 0.9, uT) * (1.0 - smoothstep(aLife.y, aLife.y + 0.7, uT)); vec3 ahead = vec3(1.0, 0.0, 0.0); objectNormal = normal;
    poseAt = keep(swim(mix(vec3(position.x, aFrom.yz), position, here), objectNormal, ahead, 0.0, 0.0, 0.0), 0.10);` });
  const from4 = (g, f) => { const n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) f(i, a); g.setAttribute('aFrom', new THREE.BufferAttribute(a, 4)); return g; };
  from4(hull, (i, a) => { a[i * 4 + 1] = -0.1; });
  const dark = new THREE.Mesh(hull, solid(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.012, 0.009, 0.007), roughness: 0.9 }), 'hull')); dark.name = 'whale-hull';
  const eyeGeo = (make) => mergeGeometries([1, -1].map((side) => {
    const look = whale.look.clone().multiply(V3(1, 1, side)), at = whale.eye.clone().multiply(V3(1, 1, side)).addScaledVector(look, 0.04), up = V3(0, 1, 0).addScaledVector(look, -look.y).normalize();
    const g = make().applyMatrix4(new THREE.Matrix4().makeBasis(V3().crossVectors(up, look), up, look).setPosition(at)), s = 0.5 - at.x / LENGTH, n = g.attributes.position.count, l = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) l.set([joins(s) + 1.1, sheds(s) + 0.3], i * 2);
    g.setAttribute('aLife', new THREE.BufferAttribute(l, 2)); g.deleteAttribute('uv');
    return from4(g, (i, a) => { a[i * 4 + 1] = at.y; a[i * 4 + 2] = at.z; });
  }));
  // the glass shade of a reading lamp for a lid, a brass collar, and a globe that always looks at the visitor
  const lid = eyeGeo(() => new THREE.SphereGeometry(0.30, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.40).rotateX(0.12).scale(1.08, 1.0, 1.06)), collar = eyeGeo(() => mergeGeometries([new THREE.TorusGeometry(0.285, 0.035, 8, 32), new THREE.TorusGeometry(0.36, 0.022, 6, 32).translate(0, 0, -0.05)])), ball = eyeGeo(() => new THREE.SphereGeometry(0.235, 24, 16));
  const iris = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    float facing = saturate(dot(normalize(normal), normalize(vViewPosition))), pupil = smoothstep(0.865, 0.90, facing), ring = smoothstep(0.55, 0.88, facing);
    totalEmissiveRadiance *= mix(0.30, 1.0, ring) * (1.0 - 0.985 * pupil); diffuseColor.rgb *= 0.2;`); };
  const parts = [new THREE.Mesh(lid, solid(eyeMats.glass, 'lid')), new THREE.Mesh(collar, solid(eyeMats.brass, 'collar')), new THREE.Mesh(ball, solid(eyeMats.globe, 'eye', iris))];
  parts.forEach((m) => { m.name = 'whale-eye'; });

  /* ---------------- its breath: loose pages ---------------- */
  const pages = new THREE.InstancedBufferGeometry(), sheet = new THREE.PlaneGeometry(1, 1, 3, 3), np = quality === 'high' ? 420 : 240, seed = new Float32Array(np * 4);
  for (let i = 0; i < np * 4; i++) seed[i] = rnd();
  pages.setIndex(sheet.index); for (const k of ['position', 'normal', 'uv']) pages.setAttribute(k, sheet.attributes[k]);
  pages.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); pages.instanceCount = np;
  U.uBlow = { value: V3(T.blow, 0, 0) };
  { const a = swim.uniforms; swim.pose(T.blow, false); U.uBlow.value.set(T.blow, a.uNose.value, a.uPace.value); a.uT.value = -1; }
  const leaf = posed(lamp, new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), U, swim.cell, {
    key: 'breath', pars: /* glsl */`attribute vec4 aSeed; uniform vec3 uBlow; varying vec2 vBUv; varying float vTint;
      void breath(out vec3 at, out vec3 n) {
        float born = uBlow.x + aSeed.x * aSeed.x * 1.5, t = uT - born, on = step(0.0, t); t = max(t, 0.0);
        vec3 o, f, u; way(uBlow.y + (born - uBlow.x) * uBlow.z - ${(0.17 * LENGTH * K).toFixed(3)}, o, f, u); vec3 r = cross(f, u); o += u * 0.50;
        float a = aSeed.y * 6.2832, w = aSeed.z * 0.34; vec3 go = normalize(u + vec3(0.0, 0.6, 0.0) + (r * cos(a) * 1.4 + f * sin(a)) * w) * mix(6.0, 11.5, aSeed.w) * mix(1.0, 0.6, aSeed.x);
        float slow = 2.1, sink = max(0.0, t - 0.6); vec3 p = o + go * (1.0 - exp(-slow * t)) / slow; // thrown up, then it rocks down like any sheet of paper
        p.y -= 0.62 * sink * (0.75 + 0.5 * aSeed.y) * smoothstep(0.0, 2.0, sink);
        float rock = t * (1.7 + aSeed.z) + aSeed.w * 6.3; p.xz += vec2(sin(rock), cos(rock * 0.83 + aSeed.x * 5.0)) * 0.35 * smoothstep(0.5, 2.5, t); p.y -= 0.10 * cos(rock * 2.0) * smoothstep(0.5, 2.0, t);
        vec2 c = p.xz - uHeart.xz; float far = length(c); p.xz = uHeart.xz + c * mix(1.0, min(1.0, 2.75 / max(far, 0.01)), smoothstep(3.4, 0.6, p.y)); // the shaft takes them all
        p = keep(p, 0.12);
        float spin = t * mix(1.0, 5.0, aSeed.y) * exp(-t * 0.25) * 2.0, tip = 0.5 * cos(rock) + spin; vec3 x = vec3(cos(a + rock * 0.2), 0.0, sin(a + rock * 0.2)), y = vec3(-x.z, 0.0, x.x), z = vec3(0.0, 1.0, 0.0);
        vec3 y1 = y * cos(tip) + z * sin(tip), z1 = z * cos(tip) - y * sin(tip); float size = on * smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(13.0, 16.0, t)), curl = 0.16 * sin(t * 6.0 + aSeed.w * 9.0) + 0.10;
        at = p + (x * position.x * 0.16 + y1 * position.y * 0.225 + z1 * curl * (position.y * position.y * 0.5 + position.x * position.y * 0.35)) * size; n = normalize(z1 - y1 * curl * position.y * 4.0); vBUv = uv; vTint = aSeed.z;
      }`,
    begin: 'breath(poseAt, objectNormal);',
    frag: (s) => {
      s.fragmentShader = s.fragmentShader.replace('vec3 shaftIrr = uShaftLight *', 'vec3 shaftIrr = uShaftLight * 0.3 *').replace('max(d2, 0.09)', 'max(d2, 1.6)')
        .replace('#include <common>', '#include <common>\nvarying vec2 vBUv; varying float vTint;')
        .replace('#include <map_fragment>', `vec2 q = vBUv; float row = q.y * 34.0, ink = step(0.42, fract(row)) * step(0.12, q.x) * step(q.x, 0.62 + 0.26 * fract(sin(floor(row) * 12.99 + vTint * 40.0) * 437.5)) * step(0.1, q.y) * step(q.y, 0.9);
          diffuseColor.rgb = mix(vec3(0.58, 0.50, 0.36), vec3(0.50, 0.38, 0.22), vTint * 0.8) * (1.0 - 0.42 * ink) * (0.8 + 0.2 * smoothstep(0.0, 0.08, min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y))));`);
    },
  });
  const breath = new THREE.Mesh(pages, leaf); breath.name = 'whale-breath';

  const meshes = [flight, dark, ...parts, breath], bodyAt = [0.07, 0.2, 0.34, 0.48, 0.63, 0.8], girth = [0.05, 0.085, 0.1, 0.09, 0.06, 0.035];
  for (const m of meshes) m.frustumCulled = false;
  const show = (on) => { for (const m of meshes) m.visible = on; };
  let warm = 3; // drawn empty for its first frames, so that nothing has to be prepared in the middle of the moment
  const at = V3();
  return {
    meshes, stays: (i) => away[i * 2] > 1e5, // which of the shelved books never leave
    /** t: seconds into the moment, or -1. Also moves the shadow the body throws (six balls along it). */
    pose(t, calm) {
      if (t < 0) { U.uT.value = -1; lamp.uniforms.uBeastOn.value = 0; show(warm > 0); if (warm > 0) warm--; return; }
      swim.pose(t, calm); show(true); breath.visible = t > T.blow - 0.1 && t < T.blow + 18; dark.visible = parts[0].visible = parts[1].visible = parts[2].visible = t > T.join && t < T.home;
      lamp.uniforms.uBeastOn.value = t > T.join && t < T.home ? 1 : 0;
      bodyAt.forEach((s, i) => { swim.along(s, at); const k = THREE.MathUtils.smoothstep(t, joins(s) + 0.4, joins(s) + 2); lamp.uniforms.uBeast.value[i].set(at.x, at.y, at.z, girth[i] * LENGTH * K * k + 1e-3); });
    },
    along: swim.along,
  };
}
