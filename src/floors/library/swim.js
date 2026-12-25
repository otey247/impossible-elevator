import * as THREE from 'three';
import { P, HC, AI, ZC, GLOBE_PHI } from './build.js';

/*
 * The whale as a formula: where it swims, how it bends, and where any point of its resting body is right now.
 * The same body as in The Deep (17 m at rest, nose at +x, back at +y), at two thirds of its size.
 */
export const K = 0.66, LENGTH = 17, NOSE = 8.5;

/** Seconds of the moment. */
export const T = { leave: 3.0, join: 10.5, blow: 33.4, home: 53.8, end: 55 };

// its way through the gallery, from the gallery's centre: out of the cloud and across the shaft, back along the visitor's
// balustrade, round once more, up over the middle, and down with its flukes spread toward the doorway
const WAY = [
  [-18, 2.3, -0.9], [-11, 2.3, -0.9], [-5, 2.3, -0.9], [0, 2.35, -1.0], [3.6, 2.35, -0.95], [5.6, 2.4, 0.45], [3.9, 2.3, 1.85], [0.6, 2.15, 2.0], [-2.6, 2.15, 1.8], [-4.8, 2.3, 0.2],
  [-4.0, 2.6, -1.7], [-1.9, 3.1, -2.0], [-0.35, 3.5, -0.7], [0, 3.35, 0.75], [0, 2.0, 1.65], [0, 0, 1.75], [0, -3, 1.3], [0.3, -7, 0.3], [0, -13, 0], [0, -22, 0], [0, -44, 0],
];
// when its nose is where: [second, index into WAY]
const CLOCK = [[0, 0], [10.3, 2.6], [14.7, 4.2], [17.4, 4.7], [20.3, 6], [22.7, 7], [25, 8], [27.4, 9], [29.6, 10], [31.3, 11], [33, 12], [34.2, 13], [35.4, 14], [36.8, 15], [38.6, 16], [42, 17], [44.8, 17.42], [46, 18], [47.6, 19], [51, 20]];

const N = 512;

/** Monotone cubic through (x, y) pairs. */
function through(keys) {
  const n = keys.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return (x) => {
    let i = 0; while (i < n - 2 && x > keys[i + 1][0]) i++;
    const h = keys[i + 1][0] - keys[i][0], t = Math.min(1, Math.max(0, (x - keys[i][0]) / h)), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * keys[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (3 * t2 - 2 * t3) * keys[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createSwim() {
  const curve = new THREE.CatmullRomCurve3(WAY.map(([x, y, z]) => new THREE.Vector3(x, y, z + ZC)), false, 'centripetal');
  curve.arcLengthDivisions = 1600;
  const total = curve.getLength(), lengths = curve.getLengths(), last = WAY.length - 1;
  const at = (i) => lengths[Math.round(i / last * 1600)]; // metres along the way to a point of WAY
  const nose = through(CLOCK.map(([t, i]) => [t, at(i)]));
  const cell = total / (N - 1), data = new Float32Array(N * 3 * 4), pos = [], tan = [], up = [];
  for (let i = 0; i < N; i++) { pos.push(curve.getPointAt(i / (N - 1))); tan.push(curve.getTangentAt(i / (N - 1))); }
  const dive = at(12), sheer = at(15), v = new THREE.Vector3(), ref = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    // it leans into its turns; going down, it shows the visitor its back
    const w = step(dive, sheer, i * cell); v.subVectors(tan[Math.min(N - 1, i + 6)], tan[Math.max(0, i - 6)]).divideScalar(12 * cell); v.y = 0;
    ref.set(0, 1, 0).addScaledVector(v, 0.75 * (1 - w)).lerp(new THREE.Vector3(0, 0, 1), w);
    up.push(ref.clone().addScaledVector(tan[i], -ref.dot(tan[i])).normalize());
  }
  for (let i = 0; i < N; i++) { data.set([...pos[i], 0], i * 4); data.set([...tan[i], 0], (N + i) * 4); data.set([...up[i], 0], (2 * N + i) * 4); }
  const tex = new THREE.DataTexture(data, N, 3, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;

  /** First second at which the point a share `s` of the body behind the nose has come `d` metres along. */
  const when = (s, d) => { let a = 0, b = T.end; for (let i = 0; i < 26; i++) { const m = (a + b) / 2; if (nose(m) - s * LENGTH * K < d) a = m; else b = m; } return b; };
  const uniforms = { uT: { value: -1 }, uWay: { value: tex }, uNose: { value: 0 }, uPace: { value: 0 }, uBeat: { value: 0 }, uFin: { value: new THREE.Vector2() }, uHeart: { value: new THREE.Vector3(0, 0, ZC) }, uGlobe: { value: GLOBE_PHI.map((p) => new THREE.Vector2(Math.sin(p) * 4.2, Math.cos(p) * 4.2 + ZC)) }, uCloud: { value: new THREE.Vector3() }, uWheel: { value: 0 } };
  /** Centre line of the body, a share s behind the nose. */
  const along = (s, out) => { const x = Math.min(N - 2, Math.max(0, (uniforms.uNose.value - s * LENGTH * K) / cell)), i = Math.floor(x); return out.copy(pos[i]).lerp(pos[i + 1], x - i); };
  let beat = 0;
  const pose = (t, calm) => {
    const U = uniforms; U.uT.value = t; U.uNose.value = nose(t); U.uPace.value = (nose(t + 0.05) - nose(t)) / 0.05;
    beat = 1.15 * t + 0.5 * Math.sin(t * 0.21); U.uBeat.value = beat; // one stroke of the flukes in five seconds and a half
    // the flipper on the visitor's side is lifted over the balustrade, and over their head
    const lift = step(18.5, 22, t) * (1 - step(27.5, 30.5, t)); U.uFin.value.set(0.95 * lift * (calm ? 0.55 : 1), 0.35 * step(15, 18, t));
    U.uCloud.value.set(-0.2 - 2.3 * step(9.5, 15, t) + 0.8 * Math.sin(t * 0.55), 2.35 + 0.75 * Math.sin(t * 0.8 + 0.6) * (1 - 0.6 * step(9.5, 14, t)), -0.5 + 0.5 * Math.sin(t * 0.43));
    U.uWheel.value = (calm ? 0.65 : 1) * (t * 0.95 + 0.9 * step(6, 12, t));
  };
  return { uniforms, pose, when, along, at, cell };
}

/** GLSL for the vertex stage: `swim` puts a point of the resting body where it is; `keep` holds things clear of floors, rails and lamps. */
export const SWIM_GLSL = /* glsl */`
  uniform sampler2D uWay; uniform float uT, uNose, uPace, uBeat, uWheel; uniform vec2 uFin, uGlobe[4]; uniform vec3 uHeart, uCloud;
  float amble(float a, float b, float x) { return smoothstep(a, b, x); }
  void way(float metres, out vec3 p, out vec3 f, out vec3 u) {
    float x = clamp(metres / WAY_CELL, 0.0, ${(N - 2).toFixed(1)}), i = floor(x); x -= i; int k = int(i);
    p = mix(texelFetch(uWay, ivec2(k, 0), 0).xyz, texelFetch(uWay, ivec2(k + 1, 0), 0).xyz, x);
    f = normalize(mix(texelFetch(uWay, ivec2(k, 1), 0).xyz, texelFetch(uWay, ivec2(k + 1, 1), 0).xyz, x));
    u = normalize(mix(texelFetch(uWay, ivec2(k, 2), 0).xyz, texelFetch(uWay, ivec2(k + 1, 2), 0).xyz, x));
  }
  // r: point of the resting body. n, f: two directions there, turned along. flipper, fluke: how far out along either. later: seconds from now
  vec3 swim(vec3 r, inout vec3 n, inout vec3 f, float flipper, float fluke, float later) {
    float beat = uBeat + later * 1.15, s = 0.5 - r.x / 17.0;
    if (flipper > 0.0) { // turns in its shoulder, the tip trailing
      float side = sign(r.z), a = (side < 0.0 ? uFin.x : uFin.y) * (0.75 + 0.25 * flipper) + 0.20 * sin(beat * 0.5 - flipper * 1.1 + side * 0.4) * flipper, c = cos(a), q = sin(a) * side;
      vec2 o = vec2(-1.15, side * 1.45), d = r.yz - o; r.yz = o + vec2(c * d.x + q * d.y, c * d.y - q * d.x);
      n.yz = vec2(c * n.y + q * n.z, c * n.z - q * n.y); f.yz = vec2(c * f.y + q * f.z, c * f.z - q * f.y);
    }
    float amp = 0.05 + 0.95 * pow(smoothstep(0.25, 1.0, s), 1.6), wave = amp * sin(beat - s * 4.0) + fluke * fluke * 0.6 * sin(beat - 5.3);
    float a = atan(amp * cos(beat - s * 4.0) * 4.0 / 17.0), c = cos(a), q = sin(a);
    vec3 p, F, U; way(uNose + later * uPace - (${NOSE.toFixed(1)} - r.x) * ${K.toFixed(2)}, p, F, U);
    vec3 R = cross(F, U), F1 = F * c + U * q, U1 = U * c - F * q;
    n = F1 * n.x + U1 * n.y + R * n.z; f = F1 * f.x + U1 * f.y + R * f.z;
    return p + ${K.toFixed(2)} * (U * (r.y + wave) + R * r.z);
  }
  vec3 keep(vec3 p, float room) {
    vec2 o = p.xz - uHeart.xz, q = abs(o); bool flat_ = q.y > q.y * 0.5 + q.x * 0.8660254;
    float a = max(q.y, q.y * 0.5 + q.x * 0.8660254) - ${AI.toFixed(2)} + room; // past the edge of the shaft
    if (a <= 0.0) return p;
    vec2 back = (flat_ ? vec2(0.0, 1.0) : vec2(0.8660254, 0.5)) * -sign(o);
    float storey = floor((p.y + 0.25) / ${P.toFixed(2)}) * ${P.toFixed(2)}, y = p.y - storey, top = y - ${HC.toFixed(2)} + room;
    float low = (1.08 + room) * (1.0 - smoothstep(0.35, 1.9, a)) + room * 0.5, up = low - y;
    if (top > 0.0) { if (a < top) p.xz += back * a; else p.y -= top; }
    else if (up > 0.0) { if (a < up) p.xz += back * a; else p.y += up; }
    if (abs(storey) < 0.1 && y > 2.2) for (int i = 0; i < 4; i++) { // round the lamps, and the rods they hang from
      vec2 d = p.xz - uGlobe[i]; float l = length(d), r = 0.16 + room + 0.2 * smoothstep(3.1, 2.9, y); if (l < r) p.xz += d / max(l, 0.01) * (r - l);
    }
    return p;
  }
`;
