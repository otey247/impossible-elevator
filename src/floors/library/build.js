import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/*
 * Architecture of the Library of Babel: hexagonal galleries (shelves on the walls, a central air shaft
 * with a low balustrade, two globe lamps), a hallway with a spiral stair between neighbouring galleries.
 * One level of each piece is built once and drawn for every level (and both galleries) by instancing.
 */

export const P = 4.1;        // level pitch
export const HC = 3.6;       // gallery ceiling height
export const AO = 7.5;       // apothem of the wall behind the shelves
export const SD = 0.34;      // shelf depth
export const AF = AO - SD;   // apothem of the shelf fronts
export const AI = 3.2;       // apothem of the air shaft
export const AB = AI + 0.08; // balustrade line
export const ZC = -(0.34 + AO);          // gallery 0 centre (gate wall face at z = -0.34)
export const HALL = 4.0, HW = 2.4, HH = 3.0;
export const Z1 = ZC - 2 * AO - HALL;    // gallery 1 centre
export const HZ0 = ZC - AO, HZ1 = Z1 + AO, HZM = (HZ0 + HZ1) / 2; // hallway z range and middle
export const STAIR = { x: HW / 2 + 1.55, z: HZM, r: 1.55 };
export const LEVELS = 12;
export const GLOBE_PHI = [Math.PI / 6, Math.PI * 5 / 6, Math.PI * 7 / 6, Math.PI * 11 / 6];
export const T30 = Math.tan(Math.PI / 6);
export const ROWS = 7;
export const ROWH = (3.32 - 0.12) / ROWS;
export const BOARDS = Array.from({ length: ROWS + 1 }, (_, i) => 0.12 + i * ROWH);
const STRIP_Y = 3.26;
export const PW = 0.3;       // pilaster half-width along a side
export const DOOR44 = { x: -HW / 2, z: HZM, w: 1.7, h: 2.6 };
export const ARCH = { w: 1.4, h: 2.5 };

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const sideM = (i) => new THREE.Matrix4().makeRotationY(i * Math.PI / 3);

export function clean(g) {
  if (!g.index) {
    const n = g.attributes.position.count;
    const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

export class Batch {
  constructor() { this.groups = new Map(); }
  add(mat, geo, m) { if (m) geo.applyMatrix4(m); if (!this.groups.has(mat)) this.groups.set(mat, []); this.groups.get(mat).push(geo); return geo; }
  /** One InstancedMesh per material, drawn at every matrix. */
  instanced(parent, matrices, { cast = false, receive = true, name = '' } = {}) {
    const out = [];
    for (const [mat, geos] of this.groups) {
      const g = mergeGeometries(geos.map(clean), false);
      const im = new THREE.InstancedMesh(g, mat, matrices.length);
      matrices.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = cast; im.receiveShadow = receive;
      im.name = name;
      parent.add(im);
      out.push(im);
    }
    this.groups.clear();
    return out;
  }
  meshes(parent, { name = '' } = {}) {
    const out = [];
    for (const [mat, geos] of this.groups) {
      const m = new THREE.Mesh(mergeGeometries(geos.map(clean), false), mat);
      m.name = name;
      parent.add(m);
      out.push(m);
    }
    this.groups.clear();
    return out;
  }
}

/** Quad from 4 points (any winding), oriented to face `toward` (a direction). uv: per-point array. */
export function quad(p, uv, toward) {
  const g = new THREE.BufferGeometry();
  const n = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0]));
  const order = n.dot(toward) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
  const pos = [], uvs = [];
  for (const i of order) { pos.push(p[i].x, p[i].y, p[i].z); uvs.push(uv[i][0], uv[i][1]); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

export function box(w, h, d, x = 0, y = 0, z = 0, su = 0, sv = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (su) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); }
  g.translate(x, y, z);
  return g;
}

/** Wood-grain friendly box: UVs scaled to metres so the walnut texture keeps its scale. */
function wbox(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const px = pos.getX(i) + x, py = pos.getY(i) + y, pz = pos.getZ(i) + z;
    // grain runs along the longest dimension
    const along = w >= h && w >= d ? px : h >= d ? py : pz;
    const across = nx > 0.5 ? (w >= h && w >= d ? py : pz) : ny > 0.5 ? (w >= d ? pz : px) : (w >= h ? py : px);
    uv.setXY(i, across * 0.9, along * 0.35);
  }
  g.translate(x, y, z);
  return g;
}

function lathe(profile, seg) { return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg); }

/* ------------------------------------------------------------------ */
/* one gallery level                                                   */
/* ------------------------------------------------------------------ */
/**
 * Fills batches with one level of one gallery, in gallery-local coordinates (centre at the origin,
 * side 0 facing +z, side 3 holding the hallway opening facing -z).
 *  A:   shared by every level of every gallery
 *  S0:  side-0 shelving (absent around the elevator gate)
 *  PB:  distant-shelf book walls (absent where real books are placed)
 *  BAL: balusters drawn as cut-outs (absent where real balusters are placed)
 */
export function buildGalleryLevel(M, { A, S0, PB, BAL }) {
  const lampSpots = [];
  for (let i = 0; i < 6; i++) {
    const R = sideM(i);
    const tr = (v) => v.clone().applyMatrix4(R);
    const inward = V3(0, 0, -1).applyMatrix4(R);
    // floor ring (parquet, planar UVs)
    {
      const pts = [V3(-AI * T30, 0, AI), V3(AI * T30, 0, AI), V3(AO * T30, 0, AO), V3(-AO * T30, 0, AO)].map(tr);
      A.add(M.parquet, quad(pts, pts.map((p) => [p.x / 1.6, p.z / 1.6]), V3(0, 1, 0)));
    }
    // rug band
    {
      const a0 = 4.15, a1 = 6.25;
      const pts = [V3(-a0 * T30, 0.006, a0), V3(a0 * T30, 0.006, a0), V3(a1 * T30, 0.006, a1), V3(-a1 * T30, 0.006, a1)].map(tr);
      const L0 = a1 * T30 * 2;
      A.add(M.rug, quad(pts, [[(L0 / 2 - a0 * T30) / 2.6 + i * 3, 0], [(L0 / 2 + a0 * T30) / 2.6 + i * 3, 0], [L0 / 2.6 + i * 3, 1], [i * 3, 1]], V3(0, 1, 0)));
    }
    // shaft fascia with inscriptions
    {
      const h = AI * T30;
      const pts = [V3(-h, -0.5, AI), V3(h, -0.5, AI), V3(h, 0, AI), V3(-h, 0, AI)].map(tr);
      const u0 = i / 2, u1 = u0 + 0.5; // the inscription runs three times round the shaft
      A.add(M.frieze, quad(pts, [[u1, 0], [u0, 0], [u0, 1], [u1, 1]], inward));
    }
    // ceiling
    {
      const pts = [V3(-AI * T30, HC, AI), V3(AI * T30, HC, AI), V3(AO * T30, HC, AO), V3(-AO * T30, HC, AO)].map(tr);
      A.add(M.coffer, quad(pts, pts.map((p) => [p.x / 1.15, p.z / 1.15]), V3(0, -1, 0)));
    }
    // back wall (side 3: around the hallway opening)
    const wallQ = (x0, x1, y0, y1, batch) => {
      const pts = [V3(x0, y0, AO), V3(x1, y0, AO), V3(x1, y1, AO), V3(x0, y1, AO)].map(tr);
      batch.add(M.wall, quad(pts, [[x0 / 2, y0 / 2], [x1 / 2, y0 / 2], [x1 / 2, y1 / 2], [x0 / 2, y1 / 2]], inward));
    };
    const target = i === 0 ? S0 : A;
    if (i === 3) {
      wallQ(-AO * T30, -HW / 2, 0, HC, A); wallQ(HW / 2, AO * T30, 0, HC, A); wallQ(-HW / 2, HW / 2, HH, HC, A);
    } else wallQ(-AO * T30, AO * T30, 0, HC, target);

    // shelving
    const xa = -(AF * T30 - PW), xb = AF * T30 - PW;
    const segs = i === 3 ? [[xa, -HW / 2 - 0.14], [HW / 2 + 0.14, xb]] : [[xa, xb]];
    for (const [s0, s1] of segs) shelfRun(M, target, i === 0 ? PB : PB, R, s0, s1);
    if (i === 3) {
      // hallway casing
      for (const s of [-1, 1]) target.add(M.walnut, wbox(0.14, HH + 0.1, SD + 0.04, s * (HW / 2 + 0.07), (HH + 0.1) / 2, AF + SD / 2 - 0.02), R);
      target.add(M.walnut, wbox(HW + 0.28, 0.16, SD + 0.04, 0, HH + 0.08, AF + SD / 2 - 0.02), R);
      target.add(M.walnut, wbox(HW + 0.28, HC - HH - 0.16, 0.05, 0, (HC + HH + 0.16) / 2, AF + 0.02), R);
    }
    // corner pilaster at corner i (between side i and i+1)
    {
      const phi = i * Math.PI / 3 + Math.PI / 6;
      const rc = ((AF + AO) / 2) / Math.cos(Math.PI / 6);
      const pm = new THREE.Matrix4().makeRotationY(phi).setPosition(Math.sin(phi) * rc, 0, Math.cos(phi) * rc);
      A.add(M.walnut, wbox(0.52, HC, 0.62, 0, HC / 2, 0), pm);
      A.add(M.walnut, wbox(0.6, 0.18, 0.7, 0, 0.09, -0.02), pm);
      A.add(M.walnut, wbox(0.62, 0.22, 0.72, 0, HC - 0.11, -0.03), pm);
      A.add(M.brass, box(0.5, 0.025, 0.02, 0, 2.2, -0.315), pm);
    }
    // balustrade: base, handrail, newel posts, balusters
    {
      const h = AB * T30;
      A.add(M.walnut, wbox(2 * h - 0.18, 0.12, 0.16, 0, 0.06, AB), R);
      A.add(M.walnut, wbox(2 * h - 0.1, 0.07, 0.13, 0, 0.915, AB), R);
      A.add(M.brass, box(2 * h - 0.14, 0.012, 0.02, 0, 0.954, AB), R);
      const pts = [V3(-h + 0.09, 0.12, AB), V3(h - 0.09, 0.12, AB), V3(h - 0.09, 0.88, AB), V3(-h + 0.09, 0.88, AB)].map(tr);
      const nb = Math.round((2 * h - 0.18) / 0.16);
      BAL.add(M.baluster, quad(pts, [[0, 0], [nb, 0], [nb, 1], [0, 1]], inward));
      const phi = i * Math.PI / 3 + Math.PI / 6, rc = AB / Math.cos(Math.PI / 6);
      const nm = new THREE.Matrix4().makeRotationY(phi).setPosition(Math.sin(phi) * rc, 0, Math.cos(phi) * rc);
      A.add(M.walnut, wbox(0.17, 1.0, 0.17, 0, 0.5, 0), nm);
      A.add(M.walnut, wbox(0.21, 0.06, 0.21, 0, 1.02, 0), nm);
      A.add(M.brass, new THREE.SphereGeometry(0.055, 12, 8).translate(0, 1.1, 0), nm);
    }
  }
  // two globe lamps, transversally placed at the far corners of the shaft
  for (const phi of GLOBE_PHI) {
    const r = 4.2, x = Math.sin(phi) * r, z = Math.cos(phi) * r;
    A.add(M.brass, new THREE.CylinderGeometry(0.012, 0.012, 0.66, 6).translate(x, HC - 0.33, z));
    A.add(M.brass, new THREE.CylinderGeometry(0.09, 0.05, 0.06, 16).translate(x, HC - 0.03, z));
    A.add(M.brass, new THREE.CylinderGeometry(0.05, 0.075, 0.07, 16).translate(x, 2.95, z));
    A.add(M.globe, new THREE.SphereGeometry(0.21, 20, 12).translate(x, 2.72, z));
    A.add(M.brass, new THREE.TorusGeometry(0.212, 0.008, 4, 24).rotateX(Math.PI / 2).translate(x, 2.72, z));
    lampSpots.push(V3(x, 2.72, z));
  }
  return lampSpots;
}

/** Shelf run along side frame R from s0 to s1 (side-0 coordinates). */
export function shelfRun(M, batch, proxyBatch, R, s0, s1, { proxy = true } = {}) {
  const L = s1 - s0, cx = (s0 + s1) / 2;
  const nb = Math.max(1, Math.round(L / 1.1));
  const bw = L / nb;
  const zc = AF + SD / 2;
  for (let k = 0; k <= nb; k++) batch.add(M.walnut, wbox(0.045, BOARDS[ROWS], SD, s0 + k * bw, BOARDS[ROWS] / 2, zc), R);
  for (const y of BOARDS) batch.add(M.walnut, wbox(L, 0.032, SD, cx, y - 0.016, zc), R);
  batch.add(M.walnut, wbox(L, 0.12, 0.04, cx, 0.06, AF + 0.02), R);
  batch.add(M.walnut, wbox(L + 0.04, 0.26, SD + 0.06, cx, 3.47, zc - 0.03), R);
  batch.add(M.walnut, wbox(L + 0.06, 0.05, SD + 0.1, cx, 3.335, zc - 0.05), R);
  // the strip lamp that washes the spines, held out from the cornice on brass arms
  batch.add(M.brass, box(L - 0.16, 0.05, 0.1, cx, STRIP_Y + 0.045, AF - 0.55), R);
  batch.add(M.brass, box(L - 0.16, 0.07, 0.012, cx, STRIP_Y + 0.01, AF - 0.605), R);
  batch.add(M.strip, box(L - 0.2, 0.022, 0.055, cx, STRIP_Y + 0.012, AF - 0.555), R);
  for (let k = 0; k <= nb; k += Math.max(1, Math.floor(nb / 3))) batch.add(M.brass, box(0.018, 0.018, 0.5, s0 + Math.min(L - 0.12, Math.max(0.12, k * bw)), STRIP_Y + 0.07, AF - 0.3), R);
  // brass ladder rail on brackets
  batch.add(M.brass, new THREE.CylinderGeometry(0.014, 0.014, L, 8).rotateZ(Math.PI / 2).translate(cx, 3.06, AF - 0.075), R);
  for (let k = 0; k <= nb; k += 2) batch.add(M.brass, box(0.02, 0.02, 0.09, s0 + k * bw, 3.06, AF - 0.035), R);
  if (proxy) {
    const tr = (v) => v.applyMatrix4(R);
    const z = AF + 0.035;
    const pts = [V3(s0, BOARDS[0], z), V3(s1, BOARDS[0], z), V3(s1, BOARDS[ROWS], z), V3(s0, BOARDS[ROWS], z)].map(tr);
    proxyBatch.add(M.bookwall, quad(pts, [[0, 0], [nb, 0], [nb, 1], [0, 1]], V3(0, 0, -1).applyMatrix4(R)));
  }
  return { nb, bw };
}

/** Real turned balusters for the levels the player can touch. */
export function realBalusters(M, batch) {
  const prof = [[0.032, 0], [0.032, 0.05], [0.022, 0.08], [0.02, 0.16], [0.04, 0.3], [0.042, 0.4], [0.026, 0.55], [0.018, 0.66], [0.026, 0.71], [0.03, 0.76]];
  const base = lathe(prof, 7);
  for (let i = 0; i < 6; i++) {
    const R = sideM(i);
    const h = AB * T30 - 0.09;
    const n = Math.round((2 * h) / 0.16);
    for (let k = 0; k < n; k++) {
      const x = -h + (k + 0.5) * (2 * h / n);
      batch.add(M.walnut, base.clone(), new THREE.Matrix4().makeTranslation(x, 0.12, AB).premultiply(R));
    }
  }
}

/* ------------------------------------------------------------------ */
/* hallway + spiral stair (world coordinates, one level)               */
/* ------------------------------------------------------------------ */
export function buildHallLevel(M, { H, HB }) {
  const x0 = -HW / 2, x1 = HW / 2;
  const lamps = [];
  // floor + ceiling
  {
    const f = [V3(x0, 0, HZ0), V3(x1, 0, HZ0), V3(x1, 0, HZ1), V3(x0, 0, HZ1)];
    H.add(M.parquet, quad(f, f.map((p) => [p.x / 1.6, p.z / 1.6]), V3(0, 1, 0)));
    const c = [V3(x0, HH, HZ0), V3(x1, HH, HZ0), V3(x1, HH, HZ1), V3(x0, HH, HZ1)];
    H.add(M.coffer, quad(c, c.map((p) => [p.x / 1.2, p.z / 1.2]), V3(0, -1, 0)));
    // runner
    const r = [V3(-0.55, 0.006, HZ0 - 0.1), V3(0.55, 0.006, HZ0 - 0.1), V3(0.55, 0.006, HZ1 + 0.1), V3(-0.55, 0.006, HZ1 + 0.1)];
    H.add(M.rug, quad(r, [[0, 0], [0, 1], [HALL / 1.6, 1], [HALL / 1.6, 0]], V3(0, 1, 0)));
  }
  // walls with openings (left: closet / doorway, right: arch to the stair)
  const wall = (x, za, zb, ya, yb, toward) => {
    const pts = [V3(x, ya, za), V3(x, ya, zb), V3(x, yb, zb), V3(x, yb, za)];
    H.add(M.panel, quad(pts, pts.map((p) => [p.z / 1.2, p.y / 1.2]), toward));
  };
  const dz0 = DOOR44.z + DOOR44.w / 2, dz1 = DOOR44.z - DOOR44.w / 2;
  wall(x0, HZ0, dz0, 0, HH, V3(1, 0, 0)); wall(x0, dz1, HZ1, 0, HH, V3(1, 0, 0)); wall(x0, dz0, dz1, DOOR44.h, HH, V3(1, 0, 0));
  const az0 = STAIR.z + ARCH.w / 2, az1 = STAIR.z - ARCH.w / 2;
  wall(x1, HZ0, az0, 0, HH, V3(-1, 0, 0)); wall(x1, az1, HZ1, 0, HH, V3(-1, 0, 0)); wall(x1, az0, az1, ARCH.h, HH, V3(-1, 0, 0));
  // wainscot + dado rail + picture rail
  for (const [x, s] of [[x0, 1], [x1, -1]]) {
    const segs = s > 0 ? [[HZ0, dz0], [dz1, HZ1]] : [[HZ0, az0], [az1, HZ1]];
    for (const [za, zb] of segs) {
      const L = Math.abs(zb - za), zc = (za + zb) / 2;
      H.add(M.walnut, wbox(0.03, 0.95, L, x + s * 0.015, 0.475, zc));
      H.add(M.walnut, wbox(0.05, 0.05, L, x + s * 0.025, 0.97, zc));
    }
    H.add(M.walnut, wbox(0.05, 0.12, HALL, x + s * 0.025, HH - 0.06, HZM));
    H.add(M.brass, box(0.012, 0.012, HALL, x + s * 0.05, HH - 0.14, HZM));
  }
  // closet door (on every level except the one where the doorway to the Polar Night stands)
  HB.add(M.walnut, wbox(0.06, DOOR44.h, DOOR44.w, x0 - 0.04, DOOR44.h / 2, DOOR44.z));
  for (const dz of [-0.36, 0.36]) {
    HB.add(M.walnut, wbox(0.03, 1.0, 0.56, x0 + 0.005, 0.68, DOOR44.z + dz));
    HB.add(M.walnut, wbox(0.03, 0.9, 0.56, x0 + 0.005, 1.86, DOOR44.z + dz));
  }
  HB.add(M.brass, new THREE.SphereGeometry(0.035, 10, 8).translate(x0 + 0.06, 1.05, DOOR44.z - 0.6));
  // door casings
  for (const dz of [dz0 + 0.06, dz1 - 0.06]) H.add(M.walnut, wbox(0.06, DOOR44.h + 0.08, 0.12, x0 + 0.02, (DOOR44.h + 0.08) / 2, dz));
  // arch casing and reveals into the stairwell
  for (const dz of [az0, az1]) {
    H.add(M.walnut, wbox(0.06, ARCH.h + 0.06, 0.12, x1 - 0.02, (ARCH.h + 0.06) / 2, dz + Math.sign(dz - STAIR.z) * 0.06));
    const pts = [V3(x1, 0, dz), V3(x1 + 0.2, 0, dz), V3(x1 + 0.2, ARCH.h, dz), V3(x1, ARCH.h, dz)];
    H.add(M.panel, quad(pts, pts.map((p) => [p.x, p.y]), V3(0, 0, Math.sign(STAIR.z - dz))));
  }
  H.add(M.walnut, wbox(0.26, 0.08, ARCH.w + 0.24, x1 + 0.08, ARCH.h + 0.04, STAIR.z));
  // hallway lamp
  H.add(M.brass, new THREE.CylinderGeometry(0.01, 0.01, 0.2, 6).translate(0, HH - 0.1, HZM));
  H.add(M.globe, new THREE.SphereGeometry(0.14, 20, 12).translate(0, HH - 0.36, HZM));
  H.add(M.brass, new THREE.CylinderGeometry(0.035, 0.055, 0.05, 12).translate(0, HH - 0.22, HZM));
  lamps.push(V3(0, HH - 0.36, HZM));

  // ---- the spiral stair, which sinks abysmally and soars upwards ----
  const { x: sx, z: sz, r: sr } = STAIR;
  const open = Math.asin((ARCH.w / 2) / sr);
  const back = 3 * Math.PI / 2; // direction of the arch (toward -x) in CylinderGeometry's theta
  {
    const lower = new THREE.CylinderGeometry(sr, sr, ARCH.h, 40, 1, true, back + open, Math.PI * 2 - 2 * open);
    lower.translate(sx, ARCH.h / 2, sz);
    const upper = new THREE.CylinderGeometry(sr, sr, P - ARCH.h, 40, 1, true);
    upper.translate(sx, ARCH.h + (P - ARCH.h) / 2, sz);
    for (const g of [lower, upper]) {
      const pos = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (Math.atan2(pos.getX(i) - sx, pos.getZ(i) - sz) + Math.PI) * sr / 1.1, pos.getY(i) / P);
      H.add(M.well, g);
    }
  }
  const N = 16;
  for (let j = 0; j < N; j++) {
    const a0 = back - Math.PI / N * (j === 0 ? 2.2 : 1.0) + j * (2 * Math.PI / N);
    const a1 = back + Math.PI / N * 1.08 + j * (2 * Math.PI / N);
    const y = j * P / N;
    const sh = new THREE.Shape();
    const r0 = 0.12, r1 = sr - 0.05;
    sh.moveTo(Math.sin(a0) * r0, Math.cos(a0) * r0);
    for (let k = 0; k <= 6; k++) { const a = a0 + (a1 - a0) * k / 6; sh.lineTo(Math.sin(a) * r1, Math.cos(a) * r1); }
    sh.lineTo(Math.sin(a1) * r0, Math.cos(a1) * r0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: false });
    // shape is in XY; lay it flat so shape-y becomes world z
    g.rotateX(Math.PI / 2);
    g.translate(sx, y, sz);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.8, uv.getY(i) * 0.8);
    H.add(M.walnut, g);
    // baluster at the outer end
    const am = (a0 + a1) / 2, br = sr - 0.1;
    H.add(M.brass, new THREE.CylinderGeometry(0.011, 0.011, 0.9, 5).translate(sx + Math.sin(am) * br, y + 0.45, sz + Math.cos(am) * br));
  }
  H.add(M.walnut, new THREE.CylinderGeometry(0.12, 0.12, P, 16, 1, true).translate(sx, P / 2, sz));
  {
    class Helix extends THREE.Curve {
      getPoint(t, out = new THREE.Vector3()) { const a = back + t * Math.PI * 2; return out.set(sx + Math.sin(a) * (sr - 0.1), t * P + 0.9, sz + Math.cos(a) * (sr - 0.1)); }
    }
    H.add(M.brass, new THREE.TubeGeometry(new Helix(), 64, 0.022, 6, false));
  }
  // a small lamp on the stairwell wall, opposite the arch
  {
    const lx = sx - 0.3, lz = sz;
    H.add(M.brass, box(0.2, 0.025, 0.025, sx - 0.15, 3.05, lz));
    H.add(M.brass, new THREE.CylinderGeometry(0.008, 0.008, 0.3, 5).translate(lx, 2.9, lz));
    H.add(M.globe, new THREE.SphereGeometry(0.1, 16, 10).translate(lx, 2.7, lz));
    lamps.push(V3(lx, 2.7, lz));
  }
  return lamps;
}

/** All instance matrices. */
export function levelMatrices() {
  const G = [], GB = [], GS0 = [], HA = [], HBm = [];
  const rotPi = new THREE.Matrix4().makeRotationY(Math.PI);
  for (let k = -LEVELS; k <= LEVELS; k++) {
    const m0 = new THREE.Matrix4().makeTranslation(0, k * P, ZC);
    const m1 = new THREE.Matrix4().makeTranslation(0, k * P, Z1).multiply(rotPi);
    G.push(m0, m1);
    if (k !== 0) GB.push(m0, m1);
    if (k !== 0) GS0.push(m0);
    GS0.push(m1);
    HA.push(new THREE.Matrix4().makeTranslation(0, k * P, 0));
    if (k !== 0) HBm.push(new THREE.Matrix4().makeTranslation(0, k * P, 0));
  }
  return { G, GB, GS0, HA, HB: HBm, g0: new THREE.Matrix4().makeTranslation(0, 0, ZC), g1: new THREE.Matrix4().makeTranslation(0, 0, Z1).multiply(rotPi) };
}
