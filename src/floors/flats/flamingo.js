import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { prop } from './props.js';

const ni = (g) => (g.index ? g.toNonIndexed() : g);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const PINK = [0.95, 0.60, 0.58], PALE = [0.97, 0.74, 0.72], COVERT = [0.93, 0.44, 0.44], BLACK = [0.04, 0.035, 0.04];
const LEG = [0.80, 0.42, 0.44], BILL = [0.96, 0.86, 0.8];

/** finalize a part: non-indexed, colour function per vertex, scalar attributes */
function prep(g, colorFn, neck = 0, span = 0, poses = null) {
  if (poses) [['aMid', 'position', 0], ['aDown', 'position', 1], ['aDownN', 'normal', 1]].forEach(([k, from, i]) => g.setAttribute(k, poses[i].attributes[from]));
  g = ni(g);
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'aMid', 'aDown', 'aDownN'].includes(k)) g.deleteAttribute(k);
  const p = g.attributes.position, n = p.count;
  const c = new Float32Array(n * 3), a = new Float32Array(n), s = new Float32Array(n);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i);
    const col = typeof colorFn === 'function' ? colorFn(v) : colorFn;
    c.set(col, i * 3);
    a[i] = typeof neck === 'function' ? neck(v) : neck;
    s[i] = typeof span === 'function' ? span(v) : span;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('aNeck', new THREE.BufferAttribute(a, 1));
  g.setAttribute('aSpan', new THREE.BufferAttribute(s, 1));
  return g;
}
function rod(a, b, r0, r1 = r0, seg = 5) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1, true);
  g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}
/** Skin over a spine in the yz plane; pts are [y, z, half width, half height]. */
function loft(pts, seg = 16, radial = 10) {
  const spine = new THREE.CatmullRomCurve3(pts.map(([y, z]) => V(0, y, z)), false, 'centripetal'), size = new THREE.CatmullRomCurve3(pts.map(([, , w, h]) => V(w, h, 0)), false, 'centripetal');
  const pos = [], idx = [], c = V(), r = V(), t = V();
  for (let i = 0; i <= seg; i++) {
    const u = i / seg; spine.getPoint(u, c); size.getPoint(u, r); spine.getTangent(u, t);
    for (let j = 0; j <= radial; j++) { const a = j / radial * Math.PI * 2, s = Math.sin(a) * Math.max(r.y, 0.001); pos.push(Math.cos(a) * Math.max(r.x, 0.001), c.y - t.z * s, c.z + t.y * s); }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < radial; j++) { const k = i * (radial + 1) + j, n = k + radial + 1; idx.push(k, k + 1, n, k + 1, n + 1, n); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* ---------------- standing flamingo (facing -z), ~1.5 m tall ---------------- */
export function standingFlamingoGeometry(oneLeg = false) {
  const parts = [], base = V(0, 0.93, -0.22), top = 1.47; // the neck turns about its base
  const feather = (v) => 0.88 + 0.12 * Math.sin(v.z * 95 + Math.cos(v.y * 70) * 1.6);
  const shade = (c, k) => c.map((x) => x * k);
  parts.push(prep(loft([[0.895, -0.275, 0.03, 0.035], [0.895, -0.22, 0.085, 0.09], [0.89, -0.10, 0.128, 0.137], [0.885, 0.05, 0.135, 0.145], [0.90, 0.19, 0.105, 0.112], [0.925, 0.31, 0.058, 0.05], [0.935, 0.40, 0.022, 0.012]], 18, 14), (v) => shade(v.y < 0.82 ? PALE : PINK, feather(v))));
  const up = (v) => Math.min(1, Math.max(0, (v.y - base.y) / (top - base.y) + Math.max(0, -v.z - 0.34) * 0.5));
  // neck and bill in three attitudes: head up, reaching forward, and feeding with the bill upside down in the water
  const NECK = [[[0.90, -0.17], [0.935, -0.275], [1.005, -0.355], [1.11, -0.375], [1.23, -0.32], [1.335, -0.262], [1.425, -0.262], [1.472, -0.305], [1.476, -0.345], [1.467, -0.383]],
    [[0.90, -0.17], [0.94, -0.285], [0.98, -0.385], [1.0, -0.49], [0.985, -0.595], [0.94, -0.69], [0.875, -0.765], [0.835, -0.80], [0.80, -0.82], [0.765, -0.83]],
    [[0.90, -0.17], [0.90, -0.30], [0.83, -0.42], [0.70, -0.50], [0.54, -0.535], [0.38, -0.53], [0.235, -0.50], [0.15, -0.465], [0.112, -0.432], [0.085, -0.395]]];
  const BEAK = [[[1.466, -0.374], [1.452, -0.415], [1.425, -0.446], [1.385, -0.455]], [[0.772, -0.828], [0.73, -0.835], [0.69, -0.82], [0.655, -0.79]], [[0.088, -0.402], [0.055, -0.372], [0.03, -0.335], [0.025, -0.295]]];
  const NW = [[0.075, 0.085], [0.048, 0.055], [0.034, 0.036], [0.028, 0.029], [0.024, 0.025], [0.022, 0.022], [0.021, 0.021], [0.024, 0.026], [0.029, 0.033], [0.021, 0.024]], BW = [[0.020, 0.023], [0.017, 0.021], [0.013, 0.017], [0.004, 0.005]];
  const three = (lines, size, seg, radial) => lines.map((l) => loft(l.map((p, i) => [...p, ...size[i]]), seg, radial)), neck = three(NECK, NW, 34, 9), beak = three(BEAK, BW, 9, 7);
  parts.push(prep(neck[0], (v) => (v.y < 1.0 ? PINK : PALE), up, 0, neck.slice(1)));
  for (const s of [-1, 1]) for (const [r, x, col] of [[0.0058, 0.0255, [0.95, 0.85, 0.42]], [0.0036, 0.0292, BLACK]]) { const eye = NECK.map((l) => new THREE.SphereGeometry(r, 8, 6).translate(s * x, l[8][0] + 0.004, l[8][1])); parts.push(prep(eye[0], col, 1, 0, eye.slice(1))); }
  parts.push(prep(beak[0], (v) => (v.y < 1.437 ? BLACK : BILL), 1, 0, beak.slice(1)));
  for (const s of [-1, 1]) { // folded wings, their dark flight feathers crossing under the tail
    const wing = loft([[0.925, -0.215, 0.010, 0.02], [0.925, -0.12, 0.055, 0.085], [0.915, 0.05, 0.064, 0.105], [0.905, 0.20, 0.046, 0.075], [0.90, 0.33, 0.020, 0.030], [0.895, 0.43, 0.004, 0.006]], 18, 12);
    wing.rotateY(-s * 0.12); wing.translate(s * 0.088, 0.012, 0);
    parts.push(prep(wing, (v) => { const k = THREE.MathUtils.smoothstep(v.z - (v.y - 0.86) * 0.8, 0.17, 0.25), c = shade(COVERT, 0.62 + 0.44 * feather(v)), b = THREE.MathUtils.smoothstep(v.z, -0.2, 0.0); return c.map((x, i) => (PINK[i] * (1 - b) + x * b) * (1 - k) + BLACK[i] * k); }));
  }
  for (const [x, tucked] of [[0.05, false], [-0.05, oneLeg]]) { // what bends backward halfway up is the ankle
    const hip = V(x, 0.82, 0.03), ankle = tucked ? V(x * 0.5, 0.60, 0.13) : V(x, 0.45, 0.075), foot = tucked ? V(x * 0.3, 0.76, -0.09) : V(x, -0.03, 0.03);
    parts.push(prep(rod(hip, ankle, 0.017, 0.0085, 6), LEG), prep(rod(ankle, foot, 0.0085, 0.0075, 6), LEG), prep(new THREE.SphereGeometry(0.0145, 7, 5).translate(ankle.x, ankle.y, ankle.z), LEG));
  }
  for (const p of parts) if (!p.attributes.aMid) { p.setAttribute('aMid', p.attributes.position); p.setAttribute('aDown', p.attributes.position); p.setAttribute('aDownN', p.attributes.normal); }
  return mergeGeometries(parts);
}

/* ---------------- flying flamingo (heading -z), wings in the xz plane ---------------- */
export function flyingFlamingoGeometry() {
  const parts = [];
  const body = new THREE.SphereGeometry(1, 14, 10);
  body.scale(0.13, 0.12, 0.3);
  parts.push(prep(body, (v) => (v.y < -0.04 ? PALE : PINK)));
  const nk = loft([[0.02, -0.22, 0.05, 0.05], [0.03, -0.5, 0.028, 0.028], [0, -0.78, 0.022, 0.022], [-0.02, -0.9, 0.022, 0.024]], 10, 6);
  parts.push(prep(nk, PALE));
  const head = new THREE.SphereGeometry(0.035, 8, 6); head.translate(0, -0.02, -0.93);
  parts.push(prep(head, PALE));
  parts.push(prep(rod(V(0, -0.02, -0.955), V(0, -0.04, -1.02), 0.017, 0.012), BILL), prep(rod(V(0, -0.04, -1.02), V(0, -0.08, -1.05), 0.012, 0.004), BLACK));
  for (const x of [0.03, -0.03]) parts.push(prep(rod(V(x, -0.06, 0.18), V(x * 1.4, -0.1, 1.05), 0.01, 0.007, 4), LEG));
  const tail = new THREE.ConeGeometry(0.05, 0.14, 5); tail.rotateX(Math.PI / 2); tail.translate(0, 0.0, 0.33);
  parts.push(prep(tail, PINK));
  // wings: span 0.11 -> 0.82 each side; aSpan = signed fraction of the span
  for (const s of [1, -1]) {
    const NX = 8, NZ = 3;
    const pos = [], idx = [];
    for (let i = 0; i <= NX; i++) {
      const t = i / NX;
      const x = 0.11 + t * 0.71;
      const lead = -0.12 - 0.06 * Math.sin(t * Math.PI) + t * t * 0.1; // leading edge (swept slightly)
      const chord = 0.36 * (1 - t * 0.62) + 0.05;
      for (let j = 0; j <= NZ; j++) {
        const u = j / NZ;
        pos.push(s * x, 0.03 - u * 0.01 + Math.sin(t * Math.PI) * 0.01, lead + u * chord);
      }
    }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      const a = i * (NZ + 1) + j, b = a + NZ + 1;
      if (s > 0) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push(prep(g, (v) => {
      const t = (Math.abs(v.x) - 0.11) / 0.71;
      const lead = -0.12 - 0.06 * Math.sin(t * Math.PI) + t * t * 0.1, chord = 0.36 * (1 - t * 0.62) + 0.05;
      const u = (v.z - lead) / chord;
      if (t > 0.62) return u < 0.15 && t < 0.75 ? COVERT : BLACK; // primaries
      return u < 0.55 ? (u < 0.18 ? PINK : COVERT) : BLACK; // coverts in front, black secondaries behind
    }, 0, (v) => Math.sign(v.x) * Math.max(0, (Math.abs(v.x) - 0.11) / 0.71)));
  }
  return mergeGeometries(parts);
}

/** A bird that is told what to do: `pose.value` = (how far the head is down, how far it is turned). */
export const posedFlamingo = (pose) => standingFlamingo({ value: 0 }, pose);

function standingFlamingo(timeU, pose, awake) {
  return prop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), {
    through: 0.10,
    uniforms: pose ? { uTime: timeU, uPose: pose } : { uTime: timeU, uAwake: awake },
    vPars: /* glsl */`
      attribute float aNeck; uniform float uTime; ${pose ? 'uniform vec2 uPose;' : 'uniform vec3 uAwake;'}
      attribute vec3 aMid, aDown, aDownN;
      void flNeck(inout vec3 p, inout vec3 n) {
        // phase from the instance position so every bird feeds on its own rhythm
        float ph = 0.0;
        #ifdef USE_INSTANCING
          ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 0.9;
        #endif
        float dip = smoothstep(0.0, 1.0, clamp(sin(uTime * 0.21 + ph) * 2.2 - 0.6, 0.0, 1.0)), look = sin(uTime * 0.5 + ph * 2.0) * 0.25;
        ${pose ? 'dip = uPose.x; look = uPose.y;' : `
        if (cameraPosition.y < 0.0 && uAwake.x > 0.0) { // a reflection that has noticed the visitor
          vec2 ahead = normalize(-instanceMatrix[2].xz), to = normalize(uAwake.yz - instanceMatrix[3].xz); float w = clamp(uAwake.x * 1.6 - 0.6 * fract(ph * 3.7), 0.0, 1.0);
          dip *= 1.0 - w; look = mix(look, clamp(atan(ahead.y * to.x - ahead.x * to.y, dot(ahead, to)), -2.3, 2.3), w);
        }`}
        p = mix(mix(p, aMid, dip), mix(aMid, aDown, dip), dip); n = normalize(mix(n, aDownN, dip) + 1e-4);
        float a = look * smoothstep(0.0, 1.0, aNeck) * (1.0 - 0.8 * dip), c = cos(a), s = sin(a);
        p = vec3(p.x * c + (p.z + 0.22) * s, p.y, -p.x * s + (p.z + 0.22) * c - 0.22); n = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
      }`,
    nBegin: '{ vec3 pp = position; flNeck(pp, objectNormal); }',
    vBegin: '{ vec3 nn = normal; flNeck(transformed, nn); }',
  });
}

/** Materials: standing birds dip their heads to feed; flying birds flap (instanced, per-instance phase). `awake.value`: how far the reflections of the standing ones have turned to the visitor, and where that is (x, z). */
export function flamingoMaterials(timeU, awake) {
  const standing = standingFlamingo(timeU, null, awake);
  const flying = prop(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), {
    through: 0.45,
    uniforms: { uTime: timeU },
    vPars: /* glsl */`
      attribute float aSpan; attribute float aPhase; uniform float uTime;
      vec3 flFlap(vec3 p, inout vec3 n){
        float ph = uTime * 15.0 + aPhase * 6.2831;
        float a = sin(ph) * 0.72 + 0.12;
        float sp = abs(aSpan);
        if (sp > 0.0) {
          float sg = sign(aSpan);
          float a2 = a + 0.4 * sin(ph - 0.9) * smoothstep(0.45, 1.0, sp);
          float ang = sg * mix(a, a2, smoothstep(0.4, 0.9, sp));
          vec2 q = vec2(p.x - sg * 0.11, p.y);
          float c = cos(ang), s = sin(ang);
          p.xy = vec2(q.x * c - q.y * s, q.x * s + q.y * c) + vec2(sg * 0.11, 0.0);
          n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
        }
        p.y -= sin(ph) * 0.035;
        return p;
      }`,
    nBegin: '{ vec3 pp = position; pp = flFlap(pp, objectNormal); }',
    vBegin: '{ vec3 nn = vec3(0.0, 1.0, 0.0); transformed = flFlap(transformed, nn); }',
  });
  return { standing, flying };
}
