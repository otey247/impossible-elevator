import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../core/noise.js';
import { prepGeometry } from './bake.js';
import { canvas, tex, newspaperCanvas, badgeCanvas, streakCanvas, mossCanvas } from './textures.js';

/* Extra decay for the abandoned car, built directly in world space (the car itself is the
   decayed cab from cab.js, rotated so its door plane is z = 0 and its interior is z < 0). */

export const HATCH = { x0: 0.1, x1: 0.62, z0: -1.82, z1: -1.28, y: 2.45 };
HATCH.cx = (HATCH.x0 + HATCH.x1) / 2; HATCH.cz = (HATCH.z0 + HATCH.z1) / 2;

const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));

/** Collects geometry per material and emits one mesh per material. */
class Bucket {
  constructor() { this.map = new Map(); }
  add(mat, geo, m) { if (!this.map.has(mat)) this.map.set(mat, []); this.map.get(mat).push(prepGeometry(geo, m)); }
  build(parent, name) {
    const out = [];
    for (const [mat, geos] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
      mesh.name = name; mesh.receiveShadow = true;
      if (mat.transparent) mesh.renderOrder = 1;
      parent.add(mesh); out.push(mesh);
    }
    return out;
  }
}

export function buildDressing(world, cab) {
  const scene = world.scene;
  const rnd = mulberry32(64);
  const mats = cab.mats;
  const B = new Bucket();
  const group = new THREE.Group(); group.name = 'decay-extra';
  scene.add(group);
  const out = {};

  /* ---------------- ceiling half with the open escape hatch ---------------- */
  {
    const { x0, x1, z0, z1, y } = HATCH;
    const slab = (xa, xb, za, zb) => B.add(mats.ceilingMat, new THREE.BoxGeometry(xb - xa, 0.06, zb - za), M((xa + xb) / 2, y + 0.03, (za + zb) / 2));
    slab(0, 1.05, z1, 0.05); slab(0, 1.05, -2.25, z0); slab(0, x0, z0, z1); slab(x1, 1.05, z0, z1);
    // hatch frame: steel angle around the opening
    const fr = (w, d, x, z) => B.add(mats.darkMetal, new THREE.BoxGeometry(w, 0.03, d), M(x, y - 0.012, z));
    fr(x1 - x0 + 0.05, 0.025, (x0 + x1) / 2, z0 - 0.012); fr(x1 - x0 + 0.05, 0.025, (x0 + x1) / 2, z1 + 0.012);
    fr(0.025, z1 - z0, x0 - 0.012, (z0 + z1) / 2); fr(0.025, z1 - z0, x1 + 0.012, (z0 + z1) / 2);
    // inner lining (the slab thickness, seen from below)
    for (const [w, d, x, z] of [[x1 - x0, 0.004, (x0 + x1) / 2, z0 + 0.002], [x1 - x0, 0.004, (x0 + x1) / 2, z1 - 0.002], [0.004, z1 - z0, x0 + 0.002, (z0 + z1) / 2], [0.004, z1 - z0, x1 - 0.002, (z0 + z1) / 2]])
      B.add(mats.shellMat, new THREE.BoxGeometry(w, 0.07, d), M(x, y + 0.035, z));
    // the lid, thrown open on its hinge and resting against the crosshead
    const lid = new THREE.BoxGeometry(x1 - x0, 0.018, z1 - z0);
    lid.translate((x1 - x0) / 2, 0.009, 0);
    B.add(mats.shellMat, lid, M(x0 - 0.01, y + 0.06, (z0 + z1) / 2, 0, 0, 1.95));
    // the surviving half of the dead light diffuser, cracked, and its brass frame
    B.add(mats.blackMat, new THREE.PlaneGeometry(0.6, 0.62).rotateX(Math.PI / 2), M(0.31, y - 0.003, -0.93));
    B.add(mats.brassMat, new THREE.BoxGeometry(0.012, 0.012, 0.64), M(0.615, y - 0.006, -0.93));
    B.add(mats.brassMat, new THREE.BoxGeometry(0.6, 0.012, 0.012), M(0.31, y - 0.006, -1.245));
    // a dangling strip of the diffuser frame
    B.add(mats.brassMat, new THREE.BoxGeometry(0.012, 0.012, 0.5), new THREE.Matrix4().multiplyMatrices(M(0.04, y - 0.006, -1.25), M(0, 0, 0, 0.75, 0.2, 0).multiply(M(0, 0, -0.25))));
  }

  /* ---------------- the hoistway above the hatch ---------------- */
  {
    const steel = new THREE.MeshStandardMaterial({ color: 0x2a2724, metalness: 0.8, roughness: 0.6 });
    const rope = new THREE.MeshStandardMaterial({ color: 0x3a3836, metalness: 0.9, roughness: 0.45 });
    // crosshead beam across the car top with the rope hitch
    B.add(steel, new THREE.BoxGeometry(2.0, 0.16, 0.12), M(0, 2.72, -1.1));
    for (const s of [-1, 1]) B.add(steel, new THREE.BoxGeometry(0.1, 0.22, 0.14), M(s * 0.98, 2.62, -1.1));
    B.add(steel, new THREE.BoxGeometry(0.3, 0.12, 0.2), M(0, 2.86, -1.1));
    // hoist ropes, straight up into the dark
    for (let i = 0; i < 6; i++) {
      const x = -0.1 + (i % 3) * 0.1, z = -1.14 + Math.floor(i / 3) * 0.08;
      B.add(rope, new THREE.CylinderGeometry(0.007, 0.007, 200, 5, 1, true), M(x, 2.9 + 100, z));
    }
    // travelling cable loop hanging in a lazy curve
    const pts = [];
    for (let k = 0; k <= 20; k++) { const t = k / 20; pts.push(new THREE.Vector3(0.75 - t * 0.15, 2.55 + Math.pow(t, 1.5) * 40, -0.3 - Math.sin(t * Math.PI) * 0.2)); }
    B.add(mats.blackMat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.018, 6), null);
    // guide rails with brackets
    for (const s of [-1, 1]) {
      B.add(steel, new THREE.BoxGeometry(0.03, 200, 0.12), M(s * 1.16, 100, -1.1));
      B.add(steel, new THREE.BoxGeometry(0.12, 200, 0.02), M(s * 1.2, 100, -1.1));
      for (let y = 3.2; y < 60; y += 2.6) B.add(steel, new THREE.BoxGeometry(0.16, 0.08, 0.3), M(s * 1.24, y, -1.1));
    }
    // a steel divider beam at every storey on the back and front walls: a ladder receding up into the haze
    // (just above each landing door's head, which the shaft shader draws at y = 3.62 + 3.4k)
    for (let y = 3.8; y < 90; y += 3.4) {
      B.add(steel, new THREE.BoxGeometry(2.56, 0.1, 0.08), M(0, y, -2.54));
      B.add(steel, new THREE.BoxGeometry(2.56, 0.1, 0.08), M(0, y, 0.3));
    }
    // guide shoes on the car
    for (const s of [-1, 1]) B.add(steel, new THREE.BoxGeometry(0.12, 0.2, 0.16), M(s * 1.08, 2.62, -1.1));
  }

  /* ---------------- the dangling fluorescent tube ---------------- */
  {
    // housing still screwed to the ceiling; the tube hangs from one intact clip and a wire
    const hx = -0.3, hz = -1.0, hy = 2.42;
    B.add(mats.darkMetal, new THREE.BoxGeometry(0.1, 0.05, 0.96), M(hx, hy, hz));
    B.add(mats.darkMetal, new THREE.BoxGeometry(0.11, 0.012, 0.98), M(hx, hy + 0.028, hz));
    const A = new THREE.Vector3(hx, 2.385, hz + 0.43), Bp = new THREE.Vector3(hx + 0.04, 2.06, hz - 0.4);
    const dir = Bp.clone().sub(A).normalize();
    const center = A.clone().addScaledVector(dir, 0.45);
    const Bend = A.clone().addScaledVector(dir, 0.9);
    out.tubeA = A.clone(); out.tubeB = Bend.clone(); out.tubeCenter = center.clone();
    // the cab's own tube mesh lives in the rotated root: convert to root-local
    const tube = cab.tube;
    const toLocal = (v) => new THREE.Vector3(-v.x, v.y, -v.z);
    tube.position.copy(toLocal(center));
    tube.rotation.set(0, 0, 0);
    tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), toLocal(dir).normalize());
    cab.lights.tubeLight.position.copy(toLocal(center.clone().add(new THREE.Vector3(0, -0.06, 0))));
    // end caps + pins
    const capG = new THREE.CylinderGeometry(0.017, 0.017, 0.03, 12);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    for (const p of [A, Bend]) B.add(mats.railMat, capG, new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)));
    // the hanging wire at the dropped end, the short clip at the other
    const wire = (p0, p1, r = 0.0015) => {
      const d = p1.clone().sub(p0), len = d.length();
      B.add(mats.blackMat, new THREE.CylinderGeometry(r, r, len, 4), new THREE.Matrix4().compose(p0.clone().lerp(p1, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)));
    };
    wire(new THREE.Vector3(hx, hy - 0.025, hz - 0.42), Bend);
    wire(new THREE.Vector3(hx + 0.01, hy - 0.025, hz - 0.42), Bend.clone().add(new THREE.Vector3(0.01, 0, 0.01)));
    B.add(mats.darkMetal, new THREE.BoxGeometry(0.04, 0.04, 0.03), M(A.x, A.y + 0.015, A.z));
    // a frayed ballast lead
    const lead = [];
    for (let k = 0; k <= 8; k++) { const t = k / 8; lead.push(new THREE.Vector3(hx - 0.04 + Math.sin(t * 4) * 0.02, hy - 0.03 - t * 0.28, hz + 0.1 + t * 0.05)); }
    B.add(mats.blackMat, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lead), 12, 0.004, 5), null);
  }

  /* ---------------- stains, rust, moss: decals ---------------- */
  {
    const decal = (c, color, opts = {}) => new THREE.MeshStandardMaterial({ map: tex(c), color, transparent: true, depthWrite: false, roughness: opts.rough ?? 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const water = decal(streakCanvas({ seed: 5, color: [52, 38, 22], n: 18, maxA: 0.7 }), 0xffffff);
    const rust = decal(streakCanvas({ seed: 8, color: [120, 52, 18], n: 26, maxA: 0.75, top: false }), 0xffffff, { rough: 0.95 });
    const moss = decal(mossCanvas(4), 0xffffff, { rough: 1 });
    const ceilStain = decal(dampRingCanvas(), 0xffffff);
    // water running down both side walls from the ceiling seams
    for (const s of [-1, 1]) {
      B.add(water, new THREE.PlaneGeometry(1.5, 2.3), M(s * 0.92, 1.28, -1.2, 0, -s * Math.PI / 2, 0));
    }
    B.add(water, new THREE.PlaneGeometry(1.7, 1.0), M(0, 0.6, -2.17));
    // rust bleeding from the steel front wall, under the panel and down the jambs
    B.add(rust, new THREE.PlaneGeometry(0.46, 2.2), M(-0.7, 1.1, -0.126, 0, Math.PI, 0));
    B.add(rust, new THREE.PlaneGeometry(0.46, 2.2), M(0.7, 1.1, -0.126, 0, Math.PI, 0));
    B.add(rust, new THREE.PlaneGeometry(0.9, 0.3), M(0, 2.27, -0.126, 0, Math.PI, 0));
    // the jammed leaves: rust from the bottom track up
    for (const s of [-1, 1]) B.add(rust, new THREE.PlaneGeometry(0.46, 1.3), M(s * 0.59, 0.66, -0.078, 0, Math.PI, Math.PI));
    // damp ring on the ceiling round the hatch
    B.add(ceilStain, new THREE.PlaneGeometry(1.1, 1.0).rotateX(Math.PI / 2), M(0.38, 2.446, -1.5));
    // moss in the corners and along the skirting
    for (const [x, z, s] of [[-0.75, -2.0, 0.9], [0.8, -2.05, 0.7], [0.82, -0.35, 0.55], [-0.85, -0.9, 0.5], [0.3, -1.55, 1.2]]) {
      B.add(moss, new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2), M(x, 0.006, z, 0, rnd() * 6, 0));
    }
    for (const s of [-1, 1]) B.add(moss, new THREE.PlaneGeometry(1.6, 0.35), M(s * 0.925, 0.16, -1.3, 0, -s * Math.PI / 2, 0));
  }

  /* ---------------- peeling veneer on the side walls ---------------- */
  {
    const wm = mats.woodMat;
    const veneer = new THREE.MeshStandardMaterial({ map: wm.map, color: 0x9a8a78, roughness: 0.85, side: THREE.DoubleSide });
    const ply = new THREE.MeshStandardMaterial({ map: wm.map, color: 0x7a5f44, roughness: 1 }); // raw plywood where the veneer let go
    const strip = (x, y, z, w, h, side, curl, twist) => {
      // exposed plywood where the veneer let go, then the curling strip itself
      B.add(ply, new THREE.PlaneGeometry(w, h * 0.9), M(x - side * 0.002, y, z, 0, -side * Math.PI / 2, 0));
      const g = new THREE.PlaneGeometry(w, h, 1, 10);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const v = Math.min(1, Math.max(0, (h / 2 - p.getY(i)) / h)); // 0 at top (still glued) .. 1 at the free end (clamped: float32 rounding made pow() NaN)
        const a = Math.pow(v, 1.6) * curl;
        const r = h / Math.max(curl, 0.01);
        p.setXYZ(i, p.getX(i) + Math.sin(v * 3) * twist, h / 2 - Math.sin(a) * r, (1 - Math.cos(a)) * r);
      }
      g.computeVertexNormals();
      B.add(veneer, g, M(x - side * 0.004, y, z, 0, -side * Math.PI / 2, 0));
    };
    strip(0.928, 1.62, -0.62, 0.13, 0.5, 1, 1.15, 0.02);
    strip(0.928, 1.25, -1.86, 0.11, 0.62, 1, 0.9, -0.03);
    strip(-0.928, 1.5, -1.45, 0.12, 0.55, -1, 1.3, 0.03);
    strip(-0.928, 0.9, -0.5, 0.09, 0.4, -1, 0.8, 0.0);
  }

  /* ---------------- fallen ceiling panel and broken diffuser ---------------- */
  {
    const panel = new THREE.BoxGeometry(0.62, 0.012, 0.6);
    B.add(mats.ceilingMat, panel, M(-0.58, 0.32, -1.85, 0.05, 0.25, 1.1));
    const shards = new THREE.MeshPhysicalMaterial({ color: 0x1c2125, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false, envMapIntensity: 4 });
    for (let i = 0; i < 14; i++) {
      const s = 0.03 + rnd() * 0.07;
      const g = new THREE.CircleGeometry(s, 3 + Math.floor(rnd() * 2));
      g.rotateX(-Math.PI / 2);
      B.add(shards, g, M(-0.2 + rnd() * 0.5, 0.004 + i * 0.0004, -1.15 + (rnd() - 0.5) * 0.5, 0, rnd() * 6, 0));
    }
  }

  /* ---------------- the newspaper and the badge ---------------- */
  {
    const np = new THREE.MeshStandardMaterial({ map: tex(newspaperCanvas(), { aniso: 16 }), roughness: 0.95, side: THREE.DoubleSide });
    const g = new THREE.PlaneGeometry(0.42, 0.575, 6, 6);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, Math.abs(x) * 0.03 + Math.pow(Math.max(0, y - 0.18), 2) * 0.25 + (y < -0.2 ? (y + 0.2) * -0.04 : 0)); }
    g.computeVertexNormals();
    g.rotateX(-Math.PI / 2);
    B.add(np, g, M(0.12, 0.024, -0.78, 0, 0.32, 0)); // on top of the older litter
    const bm = new THREE.MeshStandardMaterial({ map: tex(badgeCanvas(), { aniso: 16 }), roughness: 0.4, metalness: 0.05 });
    const bg = new THREE.PlaneGeometry(0.086, 0.054).rotateX(-Math.PI / 2);
    B.add(bm, bg, M(-0.42, 0.008, -0.5, 0, -0.5, 0));
    // lanyard trailing off the card
    const pts = [];
    for (let k = 0; k <= 14; k++) { const t = k / 14; pts.push(new THREE.Vector3(-0.42 - 0.02 + Math.sin(t * 5) * 0.06 - t * 0.1, 0.006, -0.5 - 0.03 - t * 0.28 + Math.cos(t * 4) * 0.03)); }
    const lan = new THREE.MeshStandardMaterial({ color: 0x0f3b3c, roughness: 0.8 });
    B.add(lan, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 28, 0.004, 4), null);
  }

  /* ---------------- vines finding their way in through the hatch ---------------- */
  {
    const vine = new THREE.MeshStandardMaterial({ color: 0x24301a, roughness: 0.9 });
    const leafT = leafCanvas();
    const leafMat = new THREE.MeshStandardMaterial({ map: tex(leafT), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, color: 0x8a9a70 });
    const leafG = new THREE.PlaneGeometry(0.07, 0.09); leafG.translate(0, 0.045, 0);
    const leaves = [];
    const curves = [];
    const { x0, x1, z0, z1 } = HATCH;
    const starts = [[x0 + 0.03, z1 - 0.05, 1.6], [x1 - 0.04, z0 + 0.06, 1.1], [x0 + 0.2, z0 + 0.02, 0.8], [x1 - 0.02, z1 - 0.15, 1.9], [x0 + 0.1, z1 - 0.02, 0.55]];
    for (const [sx, sz, len] of starts) {
      const pts = [];
      for (let k = 0; k <= 16; k++) {
        const t = k / 16;
        pts.push(new THREE.Vector3(sx + Math.sin(t * 5 + sx * 9) * 0.05 * t, 2.7 - t * (len + 0.25), sz + Math.cos(t * 4 + sz * 7) * 0.05 * t));
      }
      // the first part runs over the hatch rim
      pts[0].y = 2.75; pts[1].y = 2.6;
      const c = new THREE.CatmullRomCurve3(pts);
      curves.push(c);
      B.add(vine, new THREE.TubeGeometry(c, 40, 0.007, 5), null);
      const n = Math.round(len * 26);
      for (let k = 0; k < n; k++) leaves.push({ c, t: 0.12 + rnd() * 0.88 });
    }
    // creeping along the ceiling from the hatch toward the back wall
    {
      const pts = [];
      for (let k = 0; k <= 12; k++) { const t = k / 12; pts.push(new THREE.Vector3(0.62 + t * 0.3, 2.44, -1.6 - t * 0.55 + Math.sin(t * 6) * 0.05)); }
      for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push(new THREE.Vector3(0.93, 2.42 - t * 1.6, -2.15 + Math.sin(t * 5) * 0.04)); }
      const c = new THREE.CatmullRomCurve3(pts);
      B.add(vine, new THREE.TubeGeometry(c, 60, 0.008, 5), null);
      for (let k = 0; k < 60; k++) leaves.push({ c, t: rnd() });
    }
    const im = new THREE.InstancedMesh(leafG, leafMat, leaves.length);
    const pos = new THREE.Vector3(), tan = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3();
    leaves.forEach((l, i) => {
      l.c.getPointAt(l.t, pos); l.c.getTangentAt(l.t, tan);
      e.set((rnd() - 0.5) * 2.4, rnd() * 6.28, (rnd() - 0.5) * 2.4 + Math.PI * (rnd() < 0.5 ? 0.6 : -0.6));
      q.setFromEuler(e);
      const sc = 0.6 + rnd() * 0.8; s.set(sc, sc, sc);
      im.setMatrixAt(i, new THREE.Matrix4().compose(pos, q, s));
    });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.name = 'hatch-leaves';
    group.add(im);
    out.leaves = im;
  }

  out.meshes = B.build(group, 'decay-extra');
  return out;
}

/** A pointed ivy-like leaf with veins (alpha). */
function leafCanvas() {
  const W = 128, H = 160, c = canvas(W, H), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#3c5a26';
  ctx.beginPath();
  ctx.moveTo(W / 2, H - 4);
  ctx.bezierCurveTo(W * 0.05, H * 0.75, W * 0.02, H * 0.3, W / 2, 4);
  ctx.bezierCurveTo(W * 0.98, H * 0.3, W * 0.95, H * 0.75, W / 2, H - 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,190,110,0.6)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(W / 2, H - 6); ctx.lineTo(W / 2, 10); ctx.stroke();
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 5; i++) { const y = H * 0.8 - i * 22; ctx.beginPath(); ctx.moveTo(W / 2, y); ctx.lineTo(W * 0.22, y - 20); ctx.moveTo(W / 2, y); ctx.lineTo(W * 0.78, y - 20); ctx.stroke(); }
  ctx.fillStyle = 'rgba(90,70,30,0.35)'; ctx.beginPath(); ctx.arc(W * 0.65, H * 0.4, 14, 0, Math.PI * 2); ctx.fill();
  return c;
}

/** Tide-marked damp patch round the hatch (the opening itself is left clear). */
function dampRingCanvas() {
  const W = 512, H = 512, c = canvas(W, H), ctx = c.getContext('2d');
  const rnd = mulberry32(77);
  const cx = W * 0.48, cy = H * 0.55;
  for (let i = 0; i < 7; i++) {
    const r = W * (0.3 + i * 0.03 + rnd() * 0.02);
    ctx.strokeStyle = `rgba(60,42,22,${0.25 + rnd() * 0.25})`; ctx.lineWidth = 3 + rnd() * 6;
    ctx.beginPath();
    for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2; const rr = r * (0.85 + 0.15 * Math.sin(a * 3 + i) + (rnd() - 0.5) * 0.05); const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * 0.9; if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
  }
  const g = ctx.createRadialGradient(cx, cy, W * 0.15, cx, cy, W * 0.42);
  g.addColorStop(0, 'rgba(30,22,12,0.75)'); g.addColorStop(1, 'rgba(30,22,12,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // keep the hatch opening clear (u 0.245..0.718, v from top 0.28..0.82)
  ctx.clearRect(W * 0.245, H * 0.28, W * 0.473, H * 0.54);
  return c;
}
