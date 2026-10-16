import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../core/noise.js';

/*
 * An old three-masted barque frozen into the pack ice. Local frame: x along the keel (bow +x),
 * y up (keel at 0), z to starboard. Built from lofted stations; spars are tapered tubes; the
 * rigging is a single LineSegments; icicles hang from rails, yards and bowsprit.
 */
const L = 30, B = 7.6, D = 4.6;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const keelY = (x) => (x > 8.5 ? Math.pow((x - 8.5) / 6.5, 2) * 3.4 : 0) + (x < -10 ? Math.pow((-10 - x) / 5, 1.6) * 2.3 : 0);
export const deckY = (x) => D + 0.75 * Math.pow(x / 15, 2) + (x > 0 ? 0.7 * Math.pow(x / 15, 3) : 0);
export const halfB = (x) => (x >= 0 ? (B / 2) * Math.pow(Math.max(0, 1 - Math.pow(x / 15.05, 2.2)), 0.75) : (B / 2) * Math.pow(Math.max(0, 1 - Math.pow(-x / 17.2, 4)), 0.7));
const shape = (t) => Math.pow(Math.sin(Math.min(1, t) * Math.PI / 2), 0.5) * (1 - 0.05 * sm(0.85, 1, t));

function hullGeometry() {
  const NX = 64, NY = 12;
  const pos = [], uv = [], idx = [];
  const ringN = 2 * NY + 1 + 2;
  for (let i = 0; i <= NX; i++) {
    const x = -15 + (i / NX) * L;
    const k0 = keelY(x), dk = deckY(x), hb = Math.max(0.04, halfB(x));
    const ring = [];
    const bw = dk + 0.95 + (x > 12 ? (x - 12) * 0.12 : 0);
    ring.push([x, bw, -hb * 0.97]);
    for (let j = NY; j >= 0; j--) { const t = j / NY; ring.push([x, k0 + (dk - k0) * t, -hb * shape(t) - 0.08 * (1 - t)]); }
    for (let j = 1; j <= NY; j++) { const t = j / NY; ring.push([x, k0 + (dk - k0) * t, hb * shape(t) + 0.08 * (1 - t)]); }
    ring.push([x, bw, hb * 0.97]);
    // arc length for v
    let s = 0; const sl = [0];
    for (let j = 1; j < ring.length; j++) { s += Math.hypot(ring[j][1] - ring[j - 1][1], ring[j][2] - ring[j - 1][2]); sl.push(s); }
    for (let j = 0; j < ring.length; j++) { pos.push(...ring[j]); uv.push(x / 4.2, (sl[j] - s / 2) / 2.6); }
  }
  for (let i = 0; i < NX; i++) for (let j = 0; j < ringN - 1; j++) {
    const a = i * ringN + j, b = a + 1, c = a + ringN, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  // transom: fan closing the stern
  const base = pos.length / 3;
  const x0 = -15, k0 = keelY(x0), dk = deckY(x0);
  pos.push(x0 - 0.05, (k0 + dk) / 2 + 0.6, 0); uv.push(0, 0);
  for (let j = 0; j < ringN; j++) idx.push(base, j + 1 < ringN ? j + 1 : j, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function deckGeometry() {
  const NX = 40, NZ = 6;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= NX; i++) {
    const x = -14.9 + (i / NX) * 29.6;
    const hb = halfB(x) * 0.97, dk = deckY(x);
    for (let j = 0; j <= NZ; j++) {
      const t = j / NZ * 2 - 1;
      pos.push(x, dk + 0.12 * (1 - t * t) + 0.25 * (1 - t * t) * (0.6 + 0.4 * Math.sin(x * 0.7)), t * hb);
      uv.push(x / 3, t * hb / 3);
    }
  }
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const a = i * (NZ + 1) + j, b = a + 1, c = a + NZ + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function spar(a, b, r0, r1, seg = 7) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, false);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return g;
}

export function buildShip(mats, seed = 11) {
  const rnd = mulberry32(seed);
  const group = new THREE.Group();
  group.name = 'ship';
  const hull = new THREE.Mesh(hullGeometry(), mats.hull);
  const deck = new THREE.Mesh(deckGeometry(), mats.snow);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const spars = [], sails = [], lines = [], icicles = [];
  const masts = [{ x: 8.6, h: 23 }, { x: 0.6, h: 26.5 }, { x: -8.0, h: 19 }];
  const tops = [];
  for (const m of masts) {
    const y0 = deckY(m.x);
    spars.push(spar(V(m.x, y0 - 1, 0), V(m.x, y0 + m.h * 0.58, 0), 0.34, 0.26, 9));
    spars.push(spar(V(m.x, y0 + m.h * 0.52, 0), V(m.x, y0 + m.h, 0), 0.22, 0.1, 7));
    // fighting top
    const top = new THREE.CylinderGeometry(1.2, 1.2, 0.18, 10); top.scale(1, 1, 1.5); top.translate(m.x, y0 + m.h * 0.55, 0);
    spars.push(top);
    tops.push({ x: m.x, yTop: y0 + m.h, yMid: y0 + m.h * 0.55, y0 });
    if (m.x > -5) {
      const levels = [0.36, 0.55, 0.72, 0.87];
      levels.forEach((f, k) => {
        const yy = y0 + m.h * f, half = (m.x > 5 ? 7.0 : 7.6) * (1 - k * 0.2);
        const brace = (rnd() - 0.5) * 0.35 + (m.x > 5 ? 0.18 : -0.1);
        const ax = Math.sin(brace) * half, az = Math.cos(brace) * half;
        spars.push(spar(V(m.x - ax, yy, -az), V(m.x + ax, yy, az), 0.12, 0.12, 6));
        // furled sail bundled under the yard (lowest yard of the foremast hangs loose and torn)
        if (!(m.x > 5 && k === 1)) {
          const s = new THREE.CylinderGeometry(0.26, 0.26, half * 1.6, 7, 3);
          const p = s.attributes.position;
          for (let i = 0; i < p.count; i++) { const yv = p.getY(i); p.setX(i, p.getX(i) * (1 + 0.25 * Math.sin(yv * 2.1 + k))); p.setZ(i, p.getZ(i) * (1 + 0.2 * Math.cos(yv * 1.7))); }
          s.computeVertexNormals();
          s.rotateX(Math.PI / 2);
          s.rotateY(-brace);
          s.translate(m.x, yy - 0.3, 0);
          sails.push(s);
        }
        lines.push([V(m.x - ax, yy, -az), V(m.x, yy + m.h * 0.12, 0)], [V(m.x + ax, yy, az), V(m.x, yy + m.h * 0.12, 0)]);
        for (let i = 0; i < half * 2 / 0.7; i++) {
          const t = (i + rnd() * 0.5) / (half * 2 / 0.7) * 2 - 1;
          if (rnd() < 0.4) icicles.push({ x: m.x + ax * t, y: yy - 0.62, z: az * t, l: 0.2 + rnd() * 0.5, r: 0.035 + rnd() * 0.02 });
        }
      });
    } else {
      // mizzen gaff and boom
      spars.push(spar(V(m.x, y0 + 2.2, 0), V(m.x - 9, y0 + 2.6, 0.4), 0.14, 0.1, 6));
      spars.push(spar(V(m.x, y0 + m.h * 0.62, 0), V(m.x - 7, y0 + m.h * 0.62 + 2.6, 0.3), 0.12, 0.08, 6));
      const s = new THREE.CylinderGeometry(0.3, 0.3, 8.6, 7, 3); s.rotateZ(Math.PI / 2 + 0.04); s.translate(m.x - 4.5, y0 + 2.75, 0.2); sails.push(s);
    }
    // shrouds down to the channels on either side
    for (const side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const xx = m.x - 1.4 + k * 0.6;
        lines.push([V(m.x, y0 + m.h * 0.54, side * 0.3), V(xx, deckY(xx) + 0.9, side * halfB(xx) * 0.98)]);
      }
      lines.push([V(m.x, y0 + m.h * 0.92, side * 0.15), V(m.x, y0 + m.h * 0.56, side * 1.2)]);
      lines.push([V(m.x, y0 + m.h * 0.95, 0), V(m.x - 6, deckY(m.x - 6) + 0.9, side * halfB(m.x - 6) * 0.98)]);
    }
  }
  // bowsprit + jib boom
  const bs0 = V(14.2, deckY(14.2) + 0.5, 0), bsd = V(Math.cos(0.36), Math.sin(0.36), 0);
  const bs1 = bs0.clone().addScaledVector(bsd, 6.5), bs2 = bs0.clone().addScaledVector(bsd, 11);
  spars.push(spar(bs0, bs1, 0.3, 0.2, 8), spar(bs1.clone().addScaledVector(bsd, -1.5), bs2, 0.14, 0.08, 6));
  for (let i = 0; i < 26; i++) {
    const t = i / 26, p = bs0.clone().addScaledVector(bsd, 11 * t);
    if (rnd() < 0.75) icicles.push({ x: p.x, y: p.y - 0.25, z: (rnd() - 0.5) * 0.2, l: 0.25 + rnd() * 0.9 * (1 - t * 0.5), r: 0.05 + rnd() * 0.03 });
  }
  // stays
  lines.push([V(tops[0].x, tops[0].yTop, 0), bs2], [V(tops[0].x, tops[0].yMid, 0), bs1]);
  lines.push([V(tops[1].x, tops[1].yTop, 0), V(tops[0].x, tops[0].yTop - 2, 0)], [V(tops[1].x, tops[1].yMid, 0), V(tops[0].x, tops[0].y0 + 1, 0)]);
  lines.push([V(tops[2].x, tops[2].yTop, 0), V(tops[1].x, tops[1].yMid + 4, 0)]);
  // deckhouse aft with a lit stern window
  const house = new THREE.BoxGeometry(5.2, 2.0, 3.8, 1, 1, 1); house.translate(-10.5, deckY(-10.5) + 1.0, 0);
  const roof = new THREE.BoxGeometry(5.6, 0.35, 4.2); roof.translate(-10.5, deckY(-10.5) + 2.15, 0);
  const hatch = new THREE.BoxGeometry(2.4, 0.7, 2.0); hatch.translate(4.2, deckY(4.2) + 0.35, 0);
  // rail icicles along both bulwarks
  for (const side of [-1, 1]) for (let x = -14.5; x < 13.5; x += 0.42) {
    if (rnd() < 0.45) continue;
    const hb = halfB(x) * 0.99;
    icicles.push({ x, y: deckY(x) + 0.9, z: side * (hb + 0.02), l: 0.15 + Math.pow(rnd(), 2) * 1.1, r: 0.03 + rnd() * 0.035 });
  }
  const sparMesh = new THREE.Mesh(mergeGeometries([...spars, hatch]), mats.spar);
  const houseMesh = new THREE.Mesh(mergeGeometries([house, roof]), mats.hull);
  const sailMesh = new THREE.Mesh(mergeGeometries(sails), mats.sail);
  const lp = [];
  for (const [a, b] of lines) {
    // a little sag in each rope
    const n = 4;
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const p0 = a.clone().lerp(b, t0), p1 = a.clone().lerp(b, t1);
      p0.y -= Math.sin(Math.PI * t0) * a.distanceTo(b) * 0.012; p1.y -= Math.sin(Math.PI * t1) * a.distanceTo(b) * 0.012;
      lp.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    }
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  const rig = new THREE.LineSegments(lg, mats.rig);
  // icicles
  const cone = new THREE.ConeGeometry(1, 1, 6, 1); cone.rotateX(Math.PI); cone.translate(0, -0.5, 0);
  const ici = new THREE.InstancedMesh(cone, mats.ice, icicles.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pp = new THREE.Vector3();
  icicles.forEach((c, i) => { pp.set(c.x, c.y, c.z); sc.set(c.r, c.l, c.r); ici.setMatrixAt(i, m4.compose(pp, q, sc)); });
  // torn sail hanging from the fore lower-topsail yard
  const sail = new THREE.PlaneGeometry(10.5, 6.2, 14, 8);
  sail.translate(0, -3.1, 0);
  const sp = sail.attributes.position, sw = [];
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i), y = sp.getY(i);
    const hang = -y / 6.2;
    sp.setZ(i, Math.sin(x * 0.5) * 0.4 * hang + hang * hang * 1.4);
    sp.setX(i, x * (1 - 0.12 * hang));
    sw.push(hang, (x + 5) / 10.5);
  }
  sail.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 2));
  sail.computeVertexNormals();
  const ys = deckY(8.6) + 23 * 0.55;
  sail.rotateY(Math.PI / 2 - 0.18);
  sail.translate(8.6, ys - 0.2, 0);
  const torn = new THREE.Mesh(sail, mats.torn);
  // lantern light in the stern windows
  const win = new THREE.Group();
  const wg = [];
  for (const z of [-1.1, 0, 1.1]) { const w = new THREE.PlaneGeometry(0.5, 0.42); w.rotateY(-Math.PI / 2); w.translate(-13.13, deckY(-10.5) + 1.15, z); wg.push(w); }
  for (const z of [-0.9, 0.9]) { const w = new THREE.PlaneGeometry(0.45, 0.4); w.rotateY(-Math.PI / 2); w.translate(-15.12, deckY(-15) - 0.7, z); wg.push(w); }
  // starboard side of the deckhouse (the side that faces the gate) and the aft cabin's portholes
  for (const x of [-12.1, -10.5, -8.9]) { const w = new THREE.PlaneGeometry(0.55, 0.45); w.translate(x, deckY(-10.5) + 1.15, 1.915); wg.push(w); }
  for (const x of [-13.2, -11.6, -10.0, -8.4]) {
    const y = deckY(x) - 0.75, hb = halfB(x), t = (y - keelY(x)) / (deckY(x) - keelY(x));
    const w = new THREE.CircleGeometry(0.17, 10);
    w.rotateX(-0.12);
    w.translate(x, y, hb * shape(t) + 0.03);
    wg.push(w);
  }
  const lamp = new THREE.Mesh(mergeGeometries(wg), mats.lamp);
  win.add(lamp);
  const parts = [hull, deck, sparMesh, houseMesh, sailMesh, rig, ici, torn, lamp];
  for (const p of parts) { p.castShadow = p !== rig && p !== lamp; p.receiveShadow = true; group.add(p); }
  return { group, parts, lampLocal: new THREE.Vector3(-10.5, deckY(-10.5) + 1.0, 3.2), length: L, beam: B };
}
