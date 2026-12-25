import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clipShader } from '../../common.js';
import { mulberry32 } from '../../../core/noise.js';
import { CITY, ROAD } from './plan.js';
import { NOISE, MIST, LAMPS } from './look.js';

/* Everything that moves or shines in the streets: cars, trams, people under umbrellas, neon, the haloes and wet streaks of lights, and rain. */

const f = (x) => x.toFixed(3);
const TURN = 5, Q = TURN * Math.PI / 2, SIDE = 60, LONG = 860, LANE = 4.6; // cars turn between the avenue and the street in front of the hotel

/** Lanes: 0 comes down the avenue and turns off, 1 turns into it and drives away, 2 passes the hotel. */
export const LANES = [{ length: LONG + Q + SIDE, straight: LONG, speed: 8.2, cars: 25 }, { length: SIDE + Q + LONG, speed: 8.8, cars: 25 }, { length: 170, speed: 9.5, cars: 1 }];

const DRIVE = /* glsl */`
  uniform vec3 uGone; // metres driven in each lane so far
  uniform vec2 uTram; // metres between the end of the line and each tram
  /** Where a car is after s metres of its lane: position in the ground plane, then the way it points. */
  vec4 laneAt(float lane, float s) {
    if (lane < 0.5) {
      float a = s - ${f(LONG)}, th = a / ${f(TURN)};
      if (a < 0.0) return vec4(${f(-LANE)}, -36.3 + a, 0.0, 1.0);
      if (a < ${f(Q)}) return vec4(vec2(${f(-LANE - TURN)}, -36.3) + ${f(TURN)} * vec2(cos(th), sin(th)), -sin(th), cos(th));
      return vec4(${f(-LANE - TURN)} - a + ${f(Q)}, -31.3, -1.0, 0.0);
    }
    if (lane < 1.5) {
      float b = s - ${f(SIDE)}, th = b / ${f(TURN)};
      if (b < 0.0) return vec4(${f(LANE + TURN)} - b, -31.3, -1.0, 0.0);
      if (b < ${f(Q)}) return vec4(vec2(${f(LANE + TURN)}, -36.3) + ${f(TURN)} * vec2(-sin(th), cos(th)), -cos(th), -sin(th));
      return vec4(${f(LANE)}, -36.3 - b + ${f(Q)}, 0.0, -1.0);
    }
    if (lane < 2.5) return vec4(s - 85.0, -28.1, 1.0, 0.0);
    if (lane < 4.5) return vec4(lane < 3.5 ? -7.35 : 7.35, s, 0.0, lane < 3.5 ? 1.0 : -1.0); // parked
    return vec4(lane < 5.5 ? -1.6 : 1.6, s - (lane < 5.5 ? uTram.x : uTram.y), 0.0, 1.0);
  }
  vec4 carAt(vec4 car) { // lane, metres to start with, length of the lane, seed
    float s = car.y; if (car.x < 2.5) s = mod(car.y + (car.x < 0.5 ? uGone.x : car.x < 1.5 ? uGone.y : uGone.z), car.z);
    return laneAt(car.x, s);
  }
  vec3 onCar(vec4 at, vec3 p) { return vec3(at.xy + at.zw * p.x + vec2(-at.w, at.z) * p.z, p.y).xzy; }
`;

/* ---------------- shapes ---------------- */
const PART = { paint: 0, chrome: 1, glass: 2, rubber: 3, head: 4, tail: 5, sign: 6 };

function part(g, id) {
  g.deleteAttribute('uv'); g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(id), 1));
  return g.index ? g.toNonIndexed() : g;
}

/** A skin stretched over rounded sections: [x, half width, bottom, top, squareness] */
function loft(sections, n = 12, cz = 0) {
  const P = [], I = [];
  for (const [x, w, y0, y1, sq] of sections) for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = (v) => Math.sign(v) * Math.abs(v) ** sq;
    P.push(x, (y0 + y1) / 2 + k(s) * (y1 - y0) / 2, cz + k(c) * w);
  }
  const m = sections.length;
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n; I.push(a, b + n, b, a, a + n, b + n); }
  for (const [j, flip] of [[0, false], [m - 1, true]]) { const c = P.length / 3; P.push(sections[j][0], (sections[j][2] + sections[j][3]) / 2, cz); for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + (i + 1) % n; I.push(...(flip ? [c, b, a] : [c, a, b])); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); g.computeVertexNormals();
  return g;
}

/** A saloon of about 1938, nose toward +x. */
function carGeometry() {
  const G = [], add = (g, id, m) => { if (m) g.applyMatrix4(m); G.push(part(g, id)); }, T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  add(loft([[-2.25, 0.35, 0.48, 0.80, 0.8], [-2.05, 0.60, 0.40, 1.02, 0.7], [-1.4, 0.72, 0.36, 1.12, 0.6], [0.55, 0.74, 0.34, 1.10, 0.55], [1.0, 0.58, 0.36, 1.12, 0.6], [1.75, 0.42, 0.40, 1.08, 0.65], [2.08, 0.33, 0.44, 0.98, 0.7]]), PART.paint);
  add(loft([[-1.95, 0.36, 0.9, 1.12, 0.8], [-1.45, 0.56, 0.9, 1.50, 0.7], [-0.85, 0.64, 0.9, 1.68, 0.62], [0.05, 0.65, 0.9, 1.70, 0.6], [0.42, 0.62, 0.9, 1.62, 0.6], [0.78, 0.56, 0.9, 1.12, 0.7]]), PART.paint);
  // windows sit a finger proud of the cabin
  for (const s of [-1, 1]) for (const [x0, x1] of [[-0.92, -0.36], [-0.28, 0.36]]) add(new THREE.BoxGeometry(x1 - x0, 0.34, 0.02), PART.glass, T((x0 + x1) / 2, 1.38, s * 0.645));
  add(new THREE.BoxGeometry(0.02, 0.36, 1.0).rotateZ(0.62), PART.glass, T(0.62, 1.40, 0));
  add(new THREE.BoxGeometry(0.02, 0.24, 0.62).rotateZ(-0.62), PART.glass, T(-1.52, 1.42, 0));
  for (const s of [-1, 1]) {
    for (const [x, l] of [[1.32, 0.66], [-1.32, 0.62]]) {
      add(loft([[x - l, 0.10, 0.30, 0.48, 0.9], [x - l * 0.75, 0.17, 0.30, 0.74, 0.7], [x - l * 0.25, 0.19, 0.42, 0.90, 0.65], [x + l * 0.25, 0.19, 0.42, 0.88, 0.65], [x + l * 0.8, 0.17, 0.34, 0.68, 0.7], [x + l, 0.08, 0.34, 0.48, 0.9]], 8, s * 0.74), PART.paint);
      add(new THREE.CylinderGeometry(0.35, 0.35, 0.18, 14).rotateX(Math.PI / 2), PART.rubber, T(x, 0.35, s * 0.76)); add(new THREE.CylinderGeometry(0.15, 0.17, 0.2, 10).rotateX(Math.PI / 2), PART.chrome, T(x, 0.35, s * 0.765));
    }
    add(new THREE.BoxGeometry(1.5, 0.05, 0.22), PART.rubber, T(0, 0.36, s * 0.80));
    add(new THREE.SphereGeometry(0.13, 10, 7).scale(1.4, 1, 1), PART.chrome, T(1.70, 0.92, s * 0.55)); add(new THREE.CircleGeometry(0.115, 12).rotateY(Math.PI / 2), PART.head, T(1.885, 0.92, s * 0.55));
    add(new THREE.SphereGeometry(0.055, 8, 6), PART.tail, T(-1.98, 0.74, s * 0.70));
  }
  add(new THREE.BoxGeometry(0.05, 0.5, 0.34), PART.chrome, T(2.06, 0.72, 0));
  for (const x of [2.28, -2.36]) add(new THREE.CylinderGeometry(0.055, 0.055, 1.62, 8).rotateX(Math.PI / 2), PART.chrome, T(x, 0.46, 0));
  add(new THREE.BoxGeometry(0.12, 0.13, 0.42), PART.sign, T(-0.1, 1.76, 0));
  return mergeGeometries(G);
}

const CAR_FRAGMENT = /* glsl */`
  varying vec3 vP, vN, vEye; varying float vPart; varying vec2 vCar; uniform float uTime; uniform sampler2D tStrip;
  ${NOISE} ${MIST} ${LAMPS}
  void main() {
    vec3 N = normalize(vN), V = normalize(vEye - vP), R = reflect(-V, N); int id = int(vPart + 0.5); float seed = vCar.x, taxi = step(0.72, seed), on = vCar.y;
    float lamp = lampLight(vP, N), fr = 0.05 + 0.95 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    vec3 paint = taxi > 0.5 ? (vP.y > 1.1 ? vec3(0.55, 0.30, 0.03) : vec3(0.50, 0.26, 0.02)) : mix(vec3(0.012, 0.013, 0.016), h11(seed * 77.0) < 0.4 ? vec3(0.10, 0.012, 0.012) : vec3(0.02, 0.05, 0.045), h11(seed * 31.0));
    // what the wet paint mirrors: the fronts of the avenue, smeared
    float t = (sign(R.x) * ${f(CITY.half)} - vP.x) / (abs(R.x) < 1e-3 ? 1e-3 : R.x); vec3 q = vP + R * t; float along = 1.0 - abs(1.0 - mod((${f(CITY.front)} - q.z) / ${f(CITY.period * 4)}, 2.0)), row = step(0.0, R.x);
    vec3 env = q.y > 0.0 && R.y > -0.05 ? textureLod(tStrip, vec2(row > 0.5 ? 1.0 - along : along, (row + clamp(q.y / 48.0, 0.012, 0.985)) / 3.0), 3.0).rgb : uHaze.rgb * 0.3; if (R.y > 0.75) env = mix(uHaze.rgb, vec3(0.5, 0.34, 0.25), uFold);
    vec2 l = lampAt(vP); float glint = pow(max(dot(R, normalize(vec3(l.x, 4.3, l.y) - vP)), 0.0), 220.0);
    vec3 up = mix(vec3(0.02, 0.018, 0.024), vec3(0.16, 0.11, 0.09), uFold) * (0.5 + 0.5 * N.y), c;
    if (id == 0) c = paint * (LAMP * lamp + up) + env * fr * 0.9 + LAMP * glint * 2.5;
    else if (id == 1) c = env * 0.75 + LAMP * (glint * 4.0 + lamp * 0.12) + up * 0.4;
    else if (id == 2) c = vec3(0.012, 0.009, 0.007) + env * (0.1 + fr) + LAMP * glint * 3.0;
    else if (id == 3) c = vec3(0.012) * (LAMP * lamp + up);
    else if (id == 4) c = vec3(1.0, 0.86, 0.62) * 14.0 * on;
    else if (id == 5) c = vec3(1.0, 0.05, 0.02) * (0.5 + 5.0 * on);
    else { if (taxi < 0.5) discard; c = vec3(1.0, 0.62, 0.2) * 2.6; }
    gl_FragColor = vec4(mist(c, vP.y), 1.0);
  }`;

/** A single-deck streetcar, long side along x. Its windows are drawn by the shader. */
function tramGeometry() {
  const G = [], T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z), body = [], roof = [];
  for (let i = 0; i <= 12; i++) { const x = -5.7 + i * 0.95; body.push([x, 1.18, 0.62, 2.95, 0.22]); roof.push([x * 0.92, 0.72, 2.9, 3.42, 0.45]); }
  body.unshift([-6.35, 0.72, 0.68, 2.84, 0.4], [-6.12, 1.02, 0.64, 2.92, 0.3]); body.push([6.12, 1.02, 0.64, 2.92, 0.3], [6.35, 0.72, 0.68, 2.84, 0.4]);
  roof.unshift([-5.8, 0.5, 2.88, 3.2, 0.5]); roof.push([5.8, 0.5, 2.88, 3.2, 0.5]);
  G.push(part(loft(body, 20), 0), part(loft(roof, 12), 1));
  for (const x of [-3.6, 3.6]) { G.push(part(new THREE.BoxGeometry(2.6, 0.42, 1.7).applyMatrix4(T(x, 0.42, 0)), 2)); for (const d of [-0.85, 0.85]) for (const z of [-0.75, 0.75]) G.push(part(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 12).rotateX(Math.PI / 2).applyMatrix4(T(x + d, 0.36, z)), 2)); }
  for (const s of [-1, 1]) { G.push(part(new THREE.BoxGeometry(0.3, 0.12, 1.9).applyMatrix4(T(s * 6.42, 0.62, 0)), 2), part(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 12).rotateZ(Math.PI / 2).applyMatrix4(T(s * 6.38, 1.15, 0)), s > 0 ? 3 : 2)); }
  G.push(part(new THREE.CylinderGeometry(0.025, 0.035, 3.6, 5).rotateZ(-1.05).applyMatrix4(T(-1.9, 4.3, 0)), 2));
  return mergeGeometries(G);
}

const TRAM_FRAGMENT = /* glsl */`
  varying vec3 vP, vN, vL, vEye; varying float vPart; ${NOISE} ${MIST} ${LAMPS}
  void main() {
    vec3 N = normalize(vN), V = normalize(vEye - vP), R = reflect(-V, N); int id = int(vPart + 0.5); float lamp = lampLight(vP, N), fr = 0.05 + 0.95 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    vec3 up = mix(vec3(0.02, 0.018, 0.024), vec3(0.20, 0.14, 0.11), uFold) * (0.5 + 0.5 * N.y), c = vec3(0.012) * (LAMP * lamp + up);
    if (id == 3) c = vec3(1.0, 0.86, 0.62) * 9.0;
    else if (id == 1) c = vec3(0.07, 0.065, 0.06) * (LAMP * lamp + up * 2.0);
    else if (id == 0) {
      bool front = abs(N.z) > 0.6; float u = front ? vL.z / 0.72 : vL.x / 1.05, y = vL.y, cell = floor(u), q = fract(u);
      vec3 paint = y < 1.36 ? vec3(0.012, 0.055, 0.038) : vec3(0.42, 0.35, 0.22); if (abs(y - 1.36) < 0.035 || abs(y - 0.82) < 0.02) paint = vec3(0.55, 0.36, 0.12);
      c = paint * (LAMP * lamp * 1.4 + up * 1.6) + uHaze.rgb * fr * 1.5;
      float w = smoothstep(0.07, 0.10, q) * smoothstep(0.93, 0.90, q) * smoothstep(1.50, 1.54, y) * smoothstep(2.50, 2.46, y) * (abs(vL.x) < 6.3 ? 1.0 : 0.0);
      if (w > 0.0) { // lit from inside: a lamp in the ceiling, the far windows, and whoever is still up
        vec2 p = vec2(q + dot(V, vec3(N.z, 0.0, -N.x)) * -0.45, (y - 1.5) + V.y * -0.4); float seat = h21(vec2(cell, vP.x > 0.0 ? 3.0 : 9.0) + 2.0);
        vec3 in_ = mix(vec3(0.75, 0.42, 0.17), vec3(1.0, 0.72, 0.40), smoothstep(0.1, 0.9, p.y)) * (1.0 - 0.5 * smoothstep(0.03, 0.0, abs(fract(p.x) - 0.02)));
        in_ += vec3(1.0, 0.82, 0.55) * 2.4 * smoothstep(0.10, 0.03, length((vec2(fract(p.x) - 0.5, p.y - 0.95)) * vec2(1.0, 1.4)));
        if (seat > 0.45 && !front) { vec2 h = vec2(fract(p.x) - 0.5, p.y - 0.33 - 0.1 * h11(seat * 9.0)); float who = max(smoothstep(0.15, 0.13, length(h * vec2(1.0, 0.85))), max(smoothstep(0.29, 0.26, abs(h.x)) * step(h.y, -0.16), step(abs(h.x), 0.2) * smoothstep(0.02, 0.0, abs(h.y - 0.10)))); in_ = mix(in_, vec3(0.05, 0.03, 0.025), who); }
        c = mix(c, in_ * 1.15, w);
      }
      if (abs(vL.x) > 5.9 && y > 2.6 && abs(vL.z) < 0.42) c = vec3(1.0, 0.62, 0.25) * 1.6 * step(0.35, vn(vec2(vL.z * 26.0, y * 14.0)));
    }
    gl_FragColor = vec4(mist(c, vP.y), 1.0);
  }`;

function instanced(base, attrs, count) {
  const g = new THREE.InstancedBufferGeometry(); g.index = base.index; for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.attributes[k]);
  for (const [k, [a, n]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(a instanceof Float32Array ? a : new Float32Array(a), n));
  g.instanceCount = count; return g;
}

const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

/** Lights as cards that turn to the eye: the halo of a lamp in the rain. Vertices: aLight = position, size; aColor. */
const HALO = {
  vertex: (where) => /* glsl */`
    attribute vec4 aLight; attribute vec3 aColor; varying vec2 vUv; varying vec3 vC; varying float vH; ${where.pars}
    void main() {
      vec3 at; float size = aLight.w, k = 1.0; ${where.main}
      vec3 to = normalize(eyeFrom(at) - at), side = normalize(cross(vec3(0.0, 1.0, 0.0), to)), up = cross(to, side);
      vUv = position.xy * 2.0; vC = aColor * k; vH = at.y; vec4 mvPosition = viewMatrix * vec4(at + (side * position.x + up * position.y) * size + to * 0.35, 1.0);
      // @clip
      gl_Position = projectionMatrix * mvPosition;
    }`,
  fragment: /* glsl */`
    varying vec2 vUv; varying vec3 vC; varying float vH; uniform vec4 uHaze; uniform float uFold;
    void main() { float r = length(vUv), a = max(0.0, 1.0 - r); a = a * a * (0.16 + 0.5 * a * a * a); gl_FragColor = vec4(vC * a * exp(-uHaze.w * 0.8 / gl_FragCoord.w), 1.0); }`,
};

/** The long smear of a light on wet ground, from below it toward the eye. */
const SMEAR = {
  vertex: (where) => /* glsl */`
    attribute vec4 aLight; attribute vec3 aColor; varying vec4 vS; varying vec3 vC; varying vec2 vG; varying float vHeight; ${where.pars}
    void main() {
      vec3 at; float size = aLight.w, k = 1.0; ${where.main}
      vec3 foot = vec3(at.x, 0.03, at.z), eye = eyeFrom(foot); vec2 d = eye.xz - foot.xz; float D = max(length(d), 0.5); d /= D;
      float he = max(eye.y, 0.3), m = D * at.y / (at.y + he), t = min(m * 3.2, D * 0.985) * position.y, w = (0.10 + size * 0.10 + 0.010 * D) * mix(1.0, 0.16, t / D);
      vec2 g = foot.xz + d * t + vec2(-d.y, d.x) * position.x * 2.0 * w; vS = vec4(position.x * 2.0, t, D, he); vC = aColor * k / (1.0 + 0.0007 * D * D); vG = g;
      vec4 mvPosition = viewMatrix * vec4(g.x, 0.03, g.y, 1.0); vHeight = at.y;
      // @clip
      gl_Position = projectionMatrix * mvPosition;
    }`,
  fragment: /* glsl */`
    varying vec4 vS; varying vec3 vC; varying vec2 vG; varying float vHeight; uniform vec4 uHaze; uniform float uFold, uRain; ${NOISE}
    void main() {
      if (vG.y > ${f(CITY.near - 0.25)}) discard; // it stops at the hotel's step
      float t = vS.y, D = vS.z, he = vS.w, tilt = 0.5 * (atan(he / max(D - t, 0.05)) - atan(vHeight / max(t, 0.05)));
      float near = exp(-(D - t) * 0.05), fine = exp(-(D - t) * 0.12), grain = vn(vG * 6.0) * 0.30 + mix(0.5, vn(vG * 19.0 + uRain * 0.6), sqrt(fine)) * 0.35 + mix(0.5, vn(vG * 47.0), fine) * 0.35, big = vn(vG * 0.21) * 0.6 + vn(vG * 0.9) * 0.4, pool = smoothstep(0.52, 0.68, big);
      float s = mix(0.135, 0.05, pool), a = exp(-tilt * tilt / (s * s)) * exp(-vS.x * vS.x * mix(3.2, 7.0, pool)) * smoothstep(1.0, 0.6, abs(vS.x));
      a *= mix(1.0, smoothstep(0.30, 0.78, grain) * 1.7, 0.35 + 0.45 * near) * mix(0.5, 0.85, pool) * (0.25 + 0.75 * smoothstep(0.35, 0.02, he / D));
      gl_FragColor = vec4(vC * a * exp(-uHaze.w * D), 1.0);
    }`,
};

export function buildLife(U, { lamps, signs, maps, high }) {
  const group = new THREE.Group(); group.name = 'street-life';
  const rnd = mulberry32(88), add = (g, m, name, order = 0) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.name = name; o.renderOrder = order; group.add(o); return o; };
  const drive = { ...U, uGone: { value: new THREE.Vector3() }, uTram: { value: new THREE.Vector2() }, tStrip: maps.strip };

  /* ---------------- cars ---------------- */
  const cars = [];
  LANES.forEach((l, k) => { for (let i = 0; i < l.cars; i++) cars.push([k, (i + 0.72 * rnd()) * l.length / l.cars, l.length, rnd()]); });
  for (const lane of [3, 4]) for (let z = CITY.front - 9; z > CITY.front - CITY.period * (high ? 6 : 4); z -= 5.6 + rnd() * 1.6) { const q = (CITY.front - z) % CITY.period; if (q > 6 && q < CITY.block - 6 && rnd() < 0.62) cars.push([lane, z, 1, rnd() * 0.7]); }
  add(instanced(carGeometry(), { aCar: [cars.flat(), 4] }, cars.length), clipShader({
    uniforms: drive, fragmentShader: CAR_FRAGMENT,
    vertexShader: /* glsl */`
      attribute vec4 aCar; attribute float aPart; varying vec3 vP, vN, vEye; varying float vPart; varying vec2 vCar; ${DRIVE}
      void main() {
        vec4 at = carAt(aCar); vP = onCar(at, position); vP.y += ${f(ROAD)}; vN = onCar(vec4(0.0, 0.0, at.zw), normal); vPart = aPart; vCar = vec2(aCar.w, step(aCar.x, 2.5)); vEye = eyeFrom(vP);
        vec4 mvPosition = viewMatrix * vec4(vP, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
  }), 'cars');

  /* ---------------- two trams, whose line ends in front of the hotel ---------------- */
  const trams = [5, 6].map((lane) => [lane, CITY.front - 9, 1, 0.3]);
  add(instanced(tramGeometry(), { aCar: [trams.flat(), 4] }, 2), clipShader({
    uniforms: drive, fragmentShader: TRAM_FRAGMENT,
    vertexShader: /* glsl */`
      attribute vec4 aCar; attribute float aPart; varying vec3 vP, vN, vL, vEye; varying float vPart; ${DRIVE}
      void main() {
        vec4 at = carAt(aCar); vL = position; vP = onCar(at, position); vP.y += ${f(ROAD)}; vN = onCar(vec4(0.0, 0.0, at.zw), normal); vPart = aPart; vEye = eyeFrom(vP);
        vec4 mvPosition = viewMatrix * vec4(vP, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
  }), 'trams');

  /* ---------------- lights: haloes in the rain, smears on the road ---------------- */
  const quad = new THREE.PlaneGeometry(1, 1), strip = new THREE.PlaneGeometry(1, 1, 1, 14); strip.translate(0, 0.5, 0);
  const still = { pars: '', main: 'at = aLight.xyz;' };
  const moving = { pars: `attribute vec4 aCar; ${DRIVE}`, main: `vec4 car = carAt(aCar); at = onCar(car, aLight.xyz); at.y += ${f(ROAD)}; vec3 seen = eyeFrom(at) - at; float ahead = dot(normalize(seen.xz), car.zw) * sign(aLight.x); k = smoothstep(-0.05, 0.75, ahead) * (aLight.x > 0.0 ? 1.0 + 2.5 * smoothstep(0.9, 1.0, ahead) : 1.0);` };
  const L = [], C = [], push = (x, y, z, s, c) => { L.push(x, y, z, s); C.push(...c); };
  for (const [x, y, z] of lamps) push(x, y, z, 5.2, [1.0, 0.6, 0.29]);
  for (const s of signs) push(s.lx, s.ly, s.lz, s.size * 1.9, s.colour.map((v) => v * 0.75));
  const A = [], AL = [], AC = [];
  for (const c of cars) if (c[0] < 2.5) for (const z of [-0.55, 0.55]) { A.push(...c, ...c); AL.push(1.9, 0.92, z, 1.7, -2.05, 0.74, z * 1.25, 0.7); AC.push(1.7, 1.45, 1.05, 1.3, 0.07, 0.03); }
  for (const c of trams) { A.push(...c, ...c, ...c); AL.push(6.45, 1.15, 0, 2.6, 0.6, 1.9, 1.3, 2.4, 0.6, 1.9, -1.3, 2.4); AC.push(1.8, 1.5, 1.05, 0.30, 0.20, 0.10, 0.30, 0.20, 0.10); }
  const nStill = L.length / 4, nMove = AL.length / 4;
  const halo = (where, attrs, n, u) => add(instanced(quad, attrs, n), clipShader({ uniforms: u, vertexShader: HALO.vertex(where), fragmentShader: HALO.fragment, ...ADD }), 'haloes', 3);
  const smear = (where, attrs, n, u) => add(instanced(strip, attrs, n), clipShader({ uniforms: u, vertexShader: SMEAR.vertex(where), fragmentShader: SMEAR.fragment, ...ADD }), 'smears', 2);
  halo(still, { aLight: [L, 4], aColor: [C, 3] }, nStill, U); halo(moving, { aLight: [AL, 4], aColor: [AC, 3], aCar: [A, 4] }, nMove, drive);
  smear(still, { aLight: [L, 4], aColor: [C.map((v) => v * 1.5), 3] }, nStill, U); smear(moving, { aLight: [AL, 4], aColor: [AC.map((v) => v * 0.9), 3], aCar: [A, 4] }, nMove, drive);

  /* ---------------- neon ---------------- */
  {
    const P = [], uv = [], tag = [], I = [];
    for (const s of signs) for (const face of s.faces) {
      const b = P.length / 3; for (const [a, h] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) { P.push(face.x + face.ux * a * s.w, s.y + h * s.h, face.z + face.uz * a * s.w); uv.push(s.u[0] + (s.u[2] - s.u[0]) * (a + 0.5), s.u[1] + (s.u[3] - s.u[1]) * (h + 0.5)); tag.push(s.seed); }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aSeed', new THREE.Float32BufferAttribute(tag, 1)); g.setIndex(I);
    add(g, clipShader({
      uniforms: { ...U, map: { value: maps.signs } },
      vertexShader: /* glsl */`attribute float aSeed; varying vec2 vUv; varying float vS, vH; void main() { vUv = uv; vS = aSeed; vH = position.y; vec4 mvPosition = viewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`varying vec2 vUv; varying float vS, vH; uniform sampler2D map; uniform float uTime; ${NOISE} ${MIST}
        void main() { vec3 t = texture2D(map, vUv).rgb; float slow = h11(floor(uTime * 0.7) + vS * 57.0), off = vS > 0.82 ? step(slow, 0.82) * 0.12 + step(0.82, slow) : 1.0;
          gl_FragColor = vec4(mist(vec3(0.010, 0.009, 0.010) + t * t * 5.2 * off * (0.96 + 0.04 * sin(uTime * 40.0 + vS * 60.0)), vH), 1.0); }`,
    }), 'neon');
  }

  /* ---------------- people under umbrellas ---------------- */
  {
    const G = [], put = (g, part_) => { g.deleteAttribute('uv'); g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(part_), 1)); G.push(g.index ? g.toNonIndexed() : g); };
    const lathe = (p, n) => new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a, b)), n);
    put(lathe([[0.19, 0.42], [0.20, 0.7], [0.17, 1.05], [0.21, 1.30], [0.16, 1.44], [0.06, 1.50]], 9).scale(1, 1, 0.72), 0);
    put(new THREE.SphereGeometry(0.105, 8, 6).translate(0, 1.60, 0), 1); put(lathe([[0.17, 1.65], [0.16, 1.67], [0.10, 1.68], [0.09, 1.77], [0, 1.79]], 8), 0);
    for (const s of [-1, 1]) put(new THREE.CylinderGeometry(0.075, 0.05, 0.5, 5).translate(s * 0.09, 0.25, 0), 2 + (s + 1) / 2);
    put(lathe([[0.62, 1.80], [0.56, 1.92], [0.40, 2.03], [0.20, 2.10], [0.0, 2.13]], 8), 4); put(lathe([[0.0, 2.12], [0.20, 2.085], [0.40, 2.015], [0.61, 1.80]], 8), 4); put(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 4).translate(0.0, 1.6, 0.16), 0);
    const n = high ? 74 : 44, W = []; // side of the avenue, start, pace, seed
    for (let i = 0; i < n; i++) W.push((rnd() < 0.5 ? -1 : 1) * (9.9 + rnd() * 1.3), rnd() * 344, (rnd() < 0.5 ? -1 : 1) * (1.0 + rnd() * 0.6), rnd());
    add(instanced(mergeGeometries(G), { aWalk: [W, 4] }, n), clipShader({
      uniforms: U, side: THREE.DoubleSide,
      vertexShader: /* glsl */`attribute vec4 aWalk; attribute float aPart; uniform float uTime; varying vec3 vP, vN, vEye; varying vec2 vWho;
        void main() {
          float s = mod(aWalk.y + aWalk.z * uTime, 344.0), stride = uTime * aWalk.z * 3.6 + aWalk.w * 40.0; vec3 p = position;
          if (aPart > 1.5 && aPart < 3.5) p.z += sin(stride + (aPart > 2.5 ? 3.14159 : 0.0)) * (0.5 - p.y) * 0.62 * sign(aWalk.z); else p.y += abs(cos(stride)) * 0.035;
          p.xz *= 0.92 + 0.2 * aWalk.w; vP = vec3(aWalk.x + p.x, p.y, ${f(CITY.front - 1)} - s + p.z); vN = normal; vWho = vec2(aPart, aWalk.w); vEye = eyeFrom(vP);
          vec4 mvPosition = viewMatrix * vec4(vP, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`varying vec3 vP, vN, vEye; varying vec2 vWho; ${NOISE} ${MIST} ${LAMPS}
        void main() {
          vec3 N = normalize(gl_FrontFacing ? vN : -vN), V = normalize(vEye - vP), base = vWho.x > 3.5 ? (vWho.y > 0.86 ? vec3(0.30, 0.02, 0.02) : vec3(0.014)) : vWho.x == 1.0 ? vec3(0.30, 0.17, 0.11) : mix(vec3(0.03, 0.028, 0.03), vec3(0.12, 0.09, 0.06), h11(vWho.y * 9.0));
          float lamp = lampLight(vP, N), shop = max(dot(N, vec3(sign(vP.x), 0.0, 0.0)), 0.0) * exp(-vP.y * 0.3); vec3 up = mix(vec3(0.02, 0.017, 0.022), vec3(0.22, 0.15, 0.12), uFold);
          vec3 c = base * (LAMP * lamp * 1.3 + vec3(1.0, 0.66, 0.4) * shop * 0.9 + up * (0.6 + 0.4 * N.y));
          vec2 l = lampAt(vP); if (vWho.x > 3.5) c += LAMP * pow(max(dot(reflect(-V, N), normalize(vec3(l.x, 4.3, l.y) - vP)), 0.0), 30.0) * lamp * 0.35 + up * 0.10 * pow(1.0 - abs(dot(N, V)), 3.0);
          gl_FragColor = vec4(mist(c, vP.y), 1.0); }`,
    }), 'people');
  }

  /* ---------------- steam from the manholes ---------------- */
  {
    const P = [], n = high ? 9 : 6; for (const [x, z] of [[3.3, -44], [-5.7, -64], [5.3, -91], [-4.1, -128], [13.6, -30.5], [-15.5, -32]]) for (let i = 0; i < n; i++) P.push(x, z, i / n, rnd());
    add(instanced(quad, { aPuff: [P, 4] }, P.length / 4), clipShader({
      uniforms: U, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`attribute vec4 aPuff; uniform float uTime; varying vec2 vUv; varying vec3 vP; varying vec2 vAge;
        void main() {
          float a = fract(aPuff.z + uTime * 0.085); vec3 at = vec3(aPuff.x + a * a * 2.6 + 0.3 * sin(aPuff.w * 40.0 + a * 5.0), ${f(ROAD)} + 0.1 + 5.2 * pow(a, 0.8), aPuff.y + 0.4 * sin(aPuff.w * 90.0 + a * 4.0));
          vec3 to = normalize(eyeFrom(at) - at), side = normalize(cross(vec3(0.0, 1.0, 0.0), to)); float size = 0.7 + 3.4 * a;
          vUv = position.xy * 2.0; vAge = vec2(a, aPuff.w); vP = at + (side * position.x + cross(to, side) * position.y * 1.25) * size; vec4 mvPosition = viewMatrix * vec4(vP, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`varying vec2 vUv; varying vec3 vP; varying vec2 vAge; uniform float uTime; ${NOISE} ${MIST} ${LAMPS}
        void main() {
          vec2 q = vUv * (1.2 + vAge.x) + vAge.y * 30.0; float n = vn(q * 1.7 - vec2(0.0, uTime * 0.5)) * 0.6 + vn(q * 4.1 - vec2(0.0, uTime * 0.8)) * 0.4;
          float a = smoothstep(1.0, 0.15, length(vUv)) * smoothstep(0.25, 0.8, n) * smoothstep(0.0, 0.08, vAge.x) * pow(1.0 - vAge.x, 1.4) * 0.42;
          vec2 l = lampAt(vP); vec3 d = vec3(l.x, 4.3, l.y) - vP; vec3 c = vec3(0.10, 0.075, 0.075) + LAMP * 3.2 / (2.5 + dot(d, d)) + vec3(0.30, 0.20, 0.12) * exp(-vP.y * 0.7) + vec3(0.12, 0.09, 0.08) * uFold;
          gl_FragColor = vec4(mist(c, vP.y) * a, a); }`,
    }), 'steam', 2.5);
  }

  /* ---------------- rain ---------------- */
  const rainU = { ...U, uFall: { value: new THREE.Vector2() }, uStreak: { value: 1 } };
  {
    const n = high ? 10000 : 5000, a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const far = rnd() < 0.45; a.set([(rnd() - 0.5) * (far ? 24 : 60), far ? CITY.front - rnd() ** 1.5 * 190 : CITY.near - 0.45 - rnd() * 24, rnd(), 7.5 + rnd() * 3.5], i * 4); }
    const base = new THREE.PlaneGeometry(1, 1); base.translate(0, 0.5, 0);
    add(instanced(base, { aRain: [a, 4] }, n), clipShader({
      uniforms: rainU, ...ADD,
      vertexShader: /* glsl */`attribute vec4 aRain; uniform vec2 uFall; uniform float uStreak, uFold; varying vec2 vUv; varying vec3 vC; ${LAMPS}
        void main() {
          float H = 17.0, up = step(0.62, fract(aRain.z * 91.7)), y = mod(aRain.z * H - (up > 0.5 ? uFall.y : uFall.x) * aRain.w / 9.0, H) - 0.2; vec3 c = vec3(aRain.x + y * 0.05, y, aRain.y), to = eyeFrom(c) - c; float D = length(to); to.y = 0.0; to = normalize(to);
          vec3 p = c + normalize(cross(vec3(0.0, 1.0, 0.0), to)) * position.x * (0.012 + 0.0011 * D) + vec3(0.05, 1.0, 0.0) * position.y * mix(0.035, 0.42 + aRain.w * 0.03, uStreak);
          vec2 l = lampAt(c); vec3 d = vec3(l.x, 4.3, l.y) - c; float near = 1.0 / (1.0 + dot(d, d) * 0.55);
          vUv = uv; vC = (vec3(0.045, 0.045, 0.055) * (1.0 + 0.6 * uFold) + vec3(1.0, 0.62, 0.32) * near * 1.9) * mix(2.6, 1.0, uStreak) / (1.0 + D * 0.012);
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`varying vec2 vUv; varying vec3 vC; void main() { float a = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.6, vUv.y) * smoothstep(0.5, 0.0, abs(vUv.x - 0.5)); gl_FragColor = vec4(vC * a, 1.0); }`,
    }), 'rain', 4);
  }
  return { group, drive, rain: rainU, start: LANES.map((_, k) => cars.filter((c) => c[0] === k).map((c) => c[1])) };
}
