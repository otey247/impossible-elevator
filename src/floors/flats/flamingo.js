import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchProp } from './props.js';

const ni = (g) => (g.index ? g.toNonIndexed() : g);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const PINK = [1.0, 0.56, 0.6], PALE = [1.0, 0.72, 0.74], COVERT = [0.96, 0.3, 0.4], BLACK = [0.04, 0.035, 0.04];
const LEG = [0.92, 0.42, 0.5], BILL = [0.96, 0.86, 0.8];

/** finalize a part: non-indexed, colour function per vertex, scalar attributes */
function prep(g, colorFn, neck = 0, span = 0) {
  g = ni(g);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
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
function tube(pts, r0, r1, seg = 18, radial = 6) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
  // taper: rebuild radii by scaling each ring around its centre
  const p = g.attributes.position;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, c = curve.getPointAt(t), r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r);
    }
  }
  g.computeVertexNormals();
  return g;
}

/* ---------------- standing flamingo (facing -z), ~1.3 m tall ---------------- */
export function standingFlamingoGeometry(oneLeg = false) {
  const parts = [];
  const NB = V(0, 0.93, -0.22); // neck base
  // body
  const body = new THREE.SphereGeometry(1, 18, 12);
  body.scale(0.15, 0.14, 0.29); body.rotateX(-0.12); body.translate(0, 0.88, 0.03);
  parts.push(prep(body, (v) => {
    const side = Math.abs(v.x) > 0.06 && v.y > 0.84;
    if (side && v.z > 0.2) return BLACK;
    if (side && v.z > -0.02) return COVERT;
    return v.y < 0.82 ? PALE : PINK;
  }));
  const tail = new THREE.ConeGeometry(0.06, 0.16, 6); tail.rotateX(Math.PI / 2 + 0.25); tail.translate(0, 0.92, 0.33);
  parts.push(prep(tail, (v) => (v.z > 0.36 ? BLACK : PINK)));
  // the S-curved neck
  const neckPts = [NB, V(0, 1.03, -0.32), V(0, 1.17, -0.3), V(0, 1.28, -0.2), V(0, 1.38, -0.18), V(0, 1.45, -0.24), V(0, 1.47, -0.3)];
  const nk = tube(neckPts, 0.04, 0.019, 22, 6);
  const L = neckPts.at(-1).y - NB.y;
  parts.push(prep(nk, PALE, (v) => Math.min(1, Math.max(0, (v.y - NB.y) / L + Math.max(0, -v.z - 0.3) * 0.5))));
  // head + bent bill
  const H = V(0, 1.47, -0.31);
  const head = new THREE.SphereGeometry(0.036, 10, 8); head.scale(1, 0.95, 1.2); head.translate(H.x, H.y, H.z);
  parts.push(prep(head, PALE, 1));
  const bill1 = rod(V(0, 1.47, -0.335), V(0, 1.455, -0.4), 0.019, 0.014, 6);
  const bill2 = rod(V(0, 1.455, -0.4), V(0, 1.4, -0.43), 0.014, 0.004, 6);
  parts.push(prep(bill1, BILL, 1), prep(bill2, BLACK, 1));
  // legs (backward-bending ankles)
  const legs = [[0.045, false], [-0.045, oneLeg]];
  for (const [x, tucked] of legs) {
    const hip = V(x, 0.82, 0.05);
    if (tucked) {
      const ank = V(x * 0.6, 0.6, 0.12);
      parts.push(prep(rod(hip, ank, 0.012, 0.009), LEG), prep(rod(ank, V(x * 0.4, 0.74, -0.06), 0.009, 0.008), LEG));
    } else {
      const ank = V(x, 0.42, 0.09), foot = V(x, -0.02, 0.04);
      parts.push(prep(rod(hip, ank, 0.012, 0.009), LEG), prep(rod(ank, foot, 0.009, 0.008), LEG));
      const knee = new THREE.SphereGeometry(0.014, 6, 4); knee.translate(ank.x, ank.y, ank.z);
      parts.push(prep(knee, LEG));
    }
  }
  const g = mergeGeometries(parts);
  g.userData.neckBase = NB;
  return g;
}

/* ---------------- flying flamingo (heading -z), wings in the xz plane ---------------- */
export function flyingFlamingoGeometry() {
  const parts = [];
  const body = new THREE.SphereGeometry(1, 14, 10);
  body.scale(0.13, 0.12, 0.3);
  parts.push(prep(body, (v) => (v.y < -0.04 ? PALE : PINK)));
  const nk = tube([V(0, 0.02, -0.22), V(0, 0.03, -0.5), V(0, 0.0, -0.78), V(0, -0.02, -0.9)], 0.04, 0.02, 12, 5);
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

/** Materials: standing birds dip their heads to feed; flying birds flap (instanced, per-instance phase). */
export function flamingoMaterials(timeU) {
  const standing = patchProp(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), {
    uniforms: { uTime: timeU },
    vertexPars: /* glsl */`
      attribute float aNeck; uniform float uTime;
      #ifdef USE_INSTANCING
      #endif
      vec3 flNeck(vec3 p, out float ang){
        // phase from the instance position so every bird feeds on its own rhythm
        float ph = 0.0;
        #ifdef USE_INSTANCING
          ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 0.9;
        #endif
        float dip = clamp(sin(uTime * 0.21 + ph) * 2.2 - 0.9, 0.0, 1.0);
        float look = sin(uTime * 0.5 + ph * 2.0) * 0.25 * (1.0 - dip);
        float w = smoothstep(0.0, 1.0, aNeck);
        ang = -dip * 1.85 * w;
        vec3 q = p - vec3(0.0, 0.93, -0.22);
        float c = cos(ang), s = sin(ang);
        q = vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c);
        float cy = cos(look * w), sy = sin(look * w);
        q = vec3(q.x * cy + q.z * sy, q.y, -q.x * sy + q.z * cy);
        return q + vec3(0.0, 0.93, -0.22);
      }`,
    normalBegin: '{ float a; vec3 pp = flNeck(position, a); float c = cos(a), s = sin(a); objectNormal = vec3(objectNormal.x, objectNormal.y * c - objectNormal.z * s, objectNormal.y * s + objectNormal.z * c); }',
    vertexBegin: '{ float a; transformed = flNeck(transformed, a); }',
  });
  const flying = patchProp(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), {
    uniforms: { uTime: timeU },
    vertexPars: /* glsl */`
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
    normalBegin: '{ vec3 pp = position; pp = flFlap(pp, objectNormal); }',
    vertexBegin: '{ vec3 nn = vec3(0.0, 1.0, 0.0); transformed = flFlap(transformed, nn); }',
  });
  return { standing, flying };
}
