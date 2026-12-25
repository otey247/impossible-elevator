import * as THREE from 'three';
import { Simplex, mulberry32 } from '../../core/noise.js';
import { Build, bend } from './build.js';
import { CONIFER, UNDER } from './atlas.js';

const TAU = Math.PI * 2;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => { let d = a - b; d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI; return d; };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/**
 * An old redwood: tapered, fluted, flaring at the foot into buttresses that plunge below ground, with a
 * fire scar. Vertex colour carries the tint and, in alpha, how much moss the spot wants.
 */
export function trunkGeometry({ R = 2, H = 70, seed = 1, radial = 64, rings = 48, flare = 1.0, lobes = 6, scar = 0.5, below = 1.6, twist = 0.004, furrow = 1, mossDir = 0, mossH = 3.2, crown = 0.55, lod = false }) {
  const sx = new Simplex(seed);
  const rnd = mulberry32(seed * 7 + 3);
  const lob = [];
  for (let k = 0; k < lobes; k++) lob.push({ a: (k / lobes) * TAU + (rnd() - 0.5) * 0.8, w: 0.6 + rnd() * 0.8, p: 5 + rnd() * 9 });
  const leanX = (rnd() - 0.5) * 0.025 * H, leanZ = (rnd() - 0.5) * 0.025 * H;
  const scarDir = rnd() * TAU, scarW = 0.5 + rnd() * 0.5, scarH = (2 + rnd() * 6) * scar * (R / 2.5);
  const ridgeF = R * 0.95;
  const depth = Math.min(0.26, 0.05 * R + 0.035) * furrow;
  const uRep = Math.max(1, Math.round((TAU * R * 1.35) / 2)); // bark tiles are 2 m wide, 4 m tall
  const row = radial + 1, nV = (rings + 1) * row;
  const pos = new Float32Array(nV * 3), uv = new Float32Array(nV * 2), col = new Float32Array(nV * 4);
  const C = [], S = [], LB = [], MS = [], SC = [];
  for (let j = 0; j <= radial; j++) {
    const th = (j / radial) * TAU;
    C[j] = Math.cos(th); S[j] = Math.sin(th);
    let L = 0;
    for (const l of lob) { const d = Math.cos(angDiff(th, l.a) * 0.5); L += l.w * Math.pow(Math.max(0, d), l.p * 2.2); }
    LB[j] = Math.min(1.35, L);
    MS[j] = 0.45 + 0.55 * Math.max(0, Math.cos(angDiff(th, mossDir)));
    SC[j] = Math.abs(angDiff(th, scarDir));
  }
  let vi = 0;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = -below + (H + below) * Math.pow(t, 2.15);
    const yp = Math.max(0, y), yn = Math.min(1, yp / H);
    const r0 = R * (1 - 0.62 * Math.pow(yn, 1.05)), tip = 1 - 0.96 * smooth(0.62, 0.99, yn); // runs out to a tip, up in the crown
    const fl = flare * R * Math.exp(-yp / (R * 0.55));
    const run = Math.exp(-yp / (R * 1.9)); // the buttresses die out slowly as ribs
    const below01 = y < 0 ? -y / below : 0;
    const cxo = leanX * yn * yn + sx.noise2(y * 0.025, 3.7) * 0.10 * R * smooth(0, 6, y), czo = leanZ * yn * yn + sx.noise2(y * 0.025, 9.1) * 0.10 * R * smooth(0, 6, y);
    for (let j = 0; j <= radial; j++) {
      const c = C[j], s = S[j], L = LB[j], th = (j / radial) * TAU;
      const tt = th + y * twist, ct = Math.cos(tt), st = Math.sin(tt);
      const low = sx.noise3(ct * 1.3 + 7, st * 1.3, y * 0.04);
      // broad rounded flutes split by narrow valleys
      let fd = 0;
      if (!lod || yp < 12) { const fn = sx.noise3(ct * ridgeF, st * ridgeF, y * 0.05); let val = 1 - Math.min(1, Math.abs(fn) * 2.6); val = val * val * (3 - 2 * val); fd = (0.25 - val) * depth * 1.7 * (1 + 0.8 * run); }
      let burl = 0;
      if (!lod && yp < R * 4) { const bn = sx.noise3(c * 1.7 + 11, s * 1.7, y * 0.2); if (bn > 0.25) burl = (bn - 0.25) * (bn - 0.25) * R * 0.7 * Math.exp(-yp / (R * 1.3)); }
      const r = (r0 + fl * (0.12 + 0.95 * L) + (L - 0.45) * R * 0.20 * run + low * (0.08 * R + depth) + fd + burl + below01 * R * 0.3) * tip;
      const k = vi * 3;
      pos[k] = cxo + c * r; pos[k + 1] = y; pos[k + 2] = czo + s * r;
      uv[vi * 2] = (j / radial) * uRep;
      // v follows the surface, so bark flows down the flare unsquashed
      if (i === 0) uv[vi * 2 + 1] = y / 4;
      else { const pv = vi - row, q = pv * 3; uv[vi * 2 + 1] = uv[pv * 2 + 1] + Math.hypot(pos[k] - pos[q], pos[k + 1] - pos[q + 1], pos[k + 2] - pos[q + 2]) / 4; }
      const base = 0.62 + 0.38 * smooth(-0.2, 1.6, y);
      let ch = 0;
      if (scar > 0 && yp < scarH + 1) {
        const edge = scarW * (1 - Math.min(1, yp / Math.max(0.01, scarH))) + sx.noise3(c * 3, s * 3, y * 0.6) * 0.35;
        ch = smooth(edge, edge - 0.25, SC[j]) * smooth(-0.6, 0.0, y);
      }
      const v = base * (1 - ch * 0.82), top = smooth(H * crown * 0.6, H * 0.95, y) * 0.1;
      const mn = sx.noise3(c * 2.0, s * 2.0, y * 0.35) * 0.5 + 0.5, reach = mossH + R * 0.7;
      const moss = y < reach ? smooth(reach, 0.1, y) * MS[j] * (0.45 + 0.75 * mn) * (0.55 + 0.5 * L) * (1 - ch) : 0;
      const o = vi * 4;
      col[o] = v + top; col[o + 1] = v + top; col[o + 2] = v + top * 1.2; col[o + 3] = moss;
      vi++;
    }
  }
  const idx = [];
  for (let i = 0; i < rings; i++) for (let j = 0; j < radial; j++) { const a = i * row + j, b = a + 1, c2 = a + row, d = c2 + 1; idx.push(a, c2, b, b, c2, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  weldSeam(g, rings, row);
  // footprint at knee height (for colliders): sampled ring points around the flare
  let iy = 0, best = 1e9;
  for (let i = 0; i <= rings; i++) { const d = Math.abs(pos[(i * row) * 3 + 1] - 0.9); if (d < best) { best = d; iy = i; } }
  const foot = [], stepJ = Math.max(1, Math.floor(radial / 24));
  for (let j = 0; j < radial; j += stepJ) { const k = (iy * row + j) * 3; foot.push([pos[k], pos[k + 2]]); }
  g.userData = { leanX, leanZ, foot };
  return g;
}

/** Average the normals where a wrapped grid meets itself. */
export function weldSeam(g, rings, row) {
  const n = g.attributes.normal;
  for (let i = 0; i <= rings; i++) {
    const a = i * row, b = a + row - 1;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
}

/** One limb, 1 unit long, along +x: foliage seen from above plus a curtain hanging beneath it. */
export function limbGeometry() {
  const b = new Build({ sway: true });
  const m = 1 / 496, droop = (t) => 0.06 * t - 0.26 * t * t;
  const line = (n, f) => Array.from({ length: n + 1 }, (_, i) => V(i / n, f(i / n), 0));
  b.card(CONIFER, CONIFER.limbTop, line(3, droop), [V(0, 0, 1)], m, { fold: 0.32, sway: [0, 1], up: 0.5 });
  b.card(CONIFER, CONIFER.limbSide, line(2, (t) => droop(t) + 0.02), [V(0.05, 1, 0.22).normalize()], m, { sway: [0, 1], up: 0.4, ph: 0.3 });
  return b.geometry();
}

/** Where the limbs of one crown go. `list` receives placements for limbGeometry(). */
export function crownFor(tree, list, { thin = 1 } = {}) {
  const rnd = mulberry32(tree.seed * 13 + 5), { R, H } = tree;
  const limb = (h, az, len, pitch, k) => {
    const yn = h / H, rt = R * (1 - 0.62 * Math.pow(yn, 1.05)) * 0.85;
    const x = tree.x + tree.leanX * yn * yn + Math.cos(az) * rt, z = tree.z + tree.leanZ * yn * yn + Math.sin(az) * rt;
    const y = k * 0.9;
    list.push({ x, y: tree.y + h, z, sx: len, sy: len * (0.8 + rnd() * 0.5), sz: len * (0.85 + rnd() * 0.5) * (rnd() < 0.5 ? -1 : 1), ry: -az, rz: pitch, rx: (rnd() - 0.5) * 0.5, c: [k, y + 0.1 * k, k * (0.75 + rnd() * 0.25)] });
  };
  const nb = Math.floor((22 + R * 9) * thin);
  for (let i = 0; i < nb; i++) {
    const f = Math.pow((i + rnd() * 0.9) / nb, 0.9), life = Math.sin(Math.PI * Math.min(1, 0.22 + f * 0.72));
    limb(H * (tree.crown + (0.985 - tree.crown) * f), i * 2.39996 + rnd() * 0.8, (4.2 + R * 1.7) * (0.35 + 0.75 * life) * (0.65 + rnd() * 0.6), -0.22 + 0.55 * f + (rnd() - 0.5) * 0.4, 0.55 + 0.4 * f + rnd() * 0.25);
  }
  // the leader, clothed right up to its tip
  for (let i = 0; i < 9; i++) { const f = i / 8; limb(H * (0.86 + 0.135 * f), i * 2.39996 + rnd(), (3.6 - 2.2 * f) * (0.8 + rnd() * 0.4), 0.15 + 0.85 * f, 0.9 + rnd() * 0.25); }
  // sprouts and stray low limbs soften the long bare stretch below the crown
  const ns = Math.floor((3 + rnd() * 5) * (tree.sprouts ?? 1) * thin);
  for (let i = 0; i < ns; i++) limb(7 + rnd() * (H * tree.crown - 7), rnd() * TAU, 1.3 + rnd() * rnd() * 3.6, -0.35 + rnd() * 0.5, 0.85 + rnd() * 0.3);
}

/** A young redwood or hemlock, 1 unit tall: whorled drooping sprays down to the ground. */
export function saplingGeometry({ seed = 1, limbs = 46, wide = 0.26 } = {}) {
  const rnd = mulberry32(seed), wood = new Build({ alpha: true }), leaf = new Build({ sway: true });
  const lean = (rnd() - 0.5) * 0.08, at = (t) => V(lean * t * t, t, lean * 0.6 * Math.sin(t * 3));
  wood.tube(Array.from({ length: 7 }, (_, i) => at(i / 6)), 0.011, 0.0015, { sides: 6, col: [0.8, 0.8, 0.8], moss: 0.5, grain: 3 });
  for (let i = 0; i < limbs; i++) {
    const t = 0.07 + 0.92 * Math.pow((i + rnd()) / limbs, 0.92), az = i * 2.39996 + rnd() * 0.7;
    const L = wide * Math.pow(1 - t, 0.75) * (0.7 + rnd() * 0.55) + 0.035, dir = V(Math.cos(az), 0, Math.sin(az)), side = V(-Math.sin(az), (rnd() - 0.5) * 0.5, Math.cos(az)).normalize();
    const p = at(t), rise = 0.10 + 0.35 * t, sag = 0.28 + rnd() * 0.35;
    const pts = [0, 1, 2, 3].map((k) => { const u = k / 3; return p.clone().addScaledVector(dir, L * u * (1 - 0.12 * u)).add(V(0, L * (rise * u - (rise + sag) * u * u), 0)); });
    const k = 0.62 + 0.45 * t + rnd() * 0.2;
    leaf.card(CONIFER, CONIFER.spray, pts, [side], L / 1010, { col: [k * 0.72, k * 0.74, k * 0.66], tip: [k * 1.15, k * 1.12, k * 0.8], fold: 0.22, sway: [0, 0.35 + L], ph: rnd(), up: 0.5 });
  }
  return { wood: wood.geometry(), leaf: leaf.geometry() };
}

/**
 * An old vine maple leaning into the light: several mossy stems that arch over, flat tiers of leaves along
 * the upper side and curtains of moss below. `reach` is where the main stem ends, relative to its foot.
 */
export function vineMaple(wood, leaf, moss, { foot, reach, height = 4.2, stems = 3, seed = 1, r = 0.075, drapes = 1, leaves = 1 }) {
  const rnd = mulberry32(seed), end = V(reach[0], 0, reach[1]), dir = end.clone().normalize(), across = V(-dir.z, 0, dir.x);
  const spray = (p, d, size, k) => {
    const flat = V(-d.z, (rnd() - 0.5) * 1.5, d.x).normalize(), q = d.clone().normalize();
    const pts = [0, 1, 2, 3].map((i) => p.clone().addScaledVector(q, size * (i / 3 - 0.02 * i * i)).add(V(0, size * (0.16 * i - 0.095 * i * i), 0))); // arched, so it is never seen as a flat plate
    leaf.card(UNDER, UNDER.maple, pts, [flat], size / 508, { col: [k, k, k * 0.9], sway: [0.15, 0.9], ph: rnd(), up: 0.5, fold: 0.38 });
  };
  const drape = (p, len, k) => {
    // a few strands cut from the sheet, never the whole curtain
    const a = rnd() * TAU, c = rnd() < 0.5 ? UNDER.drapeA : UNDER.drapeB, w = 1.0 + rnd() * 0.7, wide = 34 + rnd() * 46, x = c[0] + rnd() * (c[2] - c[0] - wide);
    moss.card(UNDER, [x, c[3], x + wide, c[1], x + wide / 2], [p, p.clone().add(V(0, -len * 0.5, 0)), p.clone().add(V((rnd() - 0.5) * 0.06, -len, (rnd() - 0.5) * 0.06))], [V(Math.cos(a), 0, Math.sin(a))], w / 1000, { col: [k, k, k], sway: [0, 0.55 * len], ph: rnd(), up: 0.1 });
  };
  const limb = (a, b, c, r0, r1, depth) => {
    const L = a.distanceTo(c), n = depth ? 6 : 12, pts = bend(a, b, c, n);
    for (let i = 1; i < n; i++) pts[i].add(V((rnd() - 0.5) * 0.06 * L * 0.25, (rnd() - 0.5) * 0.05 * L * 0.25, (rnd() - 0.5) * 0.06 * L * 0.25));
    wood.tube(pts, r0, r1, { sides: depth ? 6 : 9, col: [0.72, 0.72, 0.7], moss: 1.15, grain: 1.6, top: 0.4, swell: (f) => 1 + 0.22 * Math.sin(f * 23 + seed) * Math.sin(f * 9) });
    for (let i = depth ? 1 : Math.floor(n * 0.35); i <= n; i++) {
      const p = pts[i], f = i / n, t = pts[Math.min(n, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
      for (let k = 0; k < drapes * (depth ? 1 : 2); k++) if (rnd() < 0.6) drape(p.clone().addScaledVector(t, (rnd() - 0.5) * L / n), (0.25 + rnd() * rnd() * 1.0) * (0.6 + 0.6 * f), 0.75 + rnd() * 0.45);
      if (f > (depth ? 0.45 : 0.6)) for (const sd of [-1, 1]) if (rnd() < 0.62 * leaves) spray(p, t.clone().multiplyScalar(0.5).add(V(-t.z * sd, 0.12 + rnd() * 0.25, t.x * sd)), 0.38 + rnd() * 0.34, 0.8 + rnd() * 0.4);
      if (!depth && f > 0.42 && f < 0.95 && rnd() < 0.8) {
        const sd = rnd() < 0.5 ? -1 : 1, l = L * (0.16 + rnd() * 0.16), e = p.clone().addScaledVector(t, l * 0.6).add(V(-t.z * sd * l * 0.8, l * (0.15 + rnd() * 0.3), t.x * sd * l * 0.8));
        limb(p, p.clone().lerp(e, 0.5).add(V(0, l * 0.22, 0)), e, r0 * 0.42 * (1.2 - f), 0.006, 1);
      }
    }
    if (depth) spray(c, c.clone().sub(b), 0.7, 1);
  };
  for (let s = 0; s < stems; s++) {
    const k = s === 0 ? 1 : 0.55 + rnd() * 0.45, off = s === 0 ? 0 : (rnd() - 0.5) * 1.5;
    const a = foot.clone().add(V((rnd() - 0.5) * 0.35, -0.15, (rnd() - 0.5) * 0.35));
    const c = foot.clone().addScaledVector(end, k).addScaledVector(across, off * end.length() * 0.5).add(V(0, height * (s === 0 ? 0.78 : 0.5 + rnd() * 0.5), 0));
    const b = a.clone().lerp(c, 0.32); b.y = foot.y + height * (1.05 + rnd() * 0.3) * (0.75 + 0.25 * k);
    limb(a, b, c, r * (s === 0 ? 1 : 0.7), r * 0.22, 0);
  }
}
