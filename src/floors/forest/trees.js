import * as THREE from 'three';
import { Simplex, mulberry32 } from '../../core/noise.js';

const TAU = Math.PI * 2;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => { let d = a - b; d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI; return d; };

/**
 * A giant redwood / sequoia trunk: tapered, flared at the base into buttress lobes that plunge
 * below ground, with deep spiralling vertical furrows, a fire scar and moss tint (vertex colour).
 */
export function trunkGeometry({ R = 2, H = 70, seed = 1, radial = 64, rings = 48, flare = 1.0, lobes = 6, scar = 0.5, below = 1.6, twist = 0.004, furrow = 1, mossDir = 0, crown = 0.55, lod = false }) {
  const sx = new Simplex(seed);
  const rnd = mulberry32(seed * 7 + 3);
  const lob = [];
  for (let k = 0; k < lobes; k++) lob.push({ a: (k / lobes) * TAU + (rnd() - 0.5) * 0.9, w: 0.55 + rnd() * 0.75, p: 3 + rnd() * 5 });
  const leanX = (rnd() - 0.5) * 0.025 * H, leanZ = (rnd() - 0.5) * 0.025 * H;
  const scarDir = rnd() * TAU, scarW = 0.5 + rnd() * 0.5, scarH = (2 + rnd() * 6) * scar * (R / 2.5);
  const ridgeF = R * 1.15;
  const depth = Math.min(0.24, 0.045 * R + 0.035) * furrow;
  // texture repeats chosen for the lower trunk (flare stretches a little, the crown compresses)
  const uRep = Math.max(1, Math.round((TAU * R * 1.3) / 1.25));
  const nV = (rings + 1) * (radial + 1);
  const pos = new Float32Array(nV * 3), uv = new Float32Array(nV * 2), col = new Float32Array(nV * 3);
  // per-column precompute: angle, trig, buttress lobe weight
  const colC = new Float32Array(radial + 1), colS = new Float32Array(radial + 1), colL = new Float32Array(radial + 1), colMoss = new Float32Array(radial + 1), colScar = new Float32Array(radial + 1);
  for (let j = 0; j <= radial; j++) {
    const th = (j / radial) * TAU;
    colC[j] = Math.cos(th); colS[j] = Math.sin(th);
    let L = 0;
    for (const l of lob) { const d = Math.cos(angDiff(th, l.a)); if (d > 0) L += l.w * Math.pow(d, l.p); }
    colL[j] = L;
    colMoss[j] = 0.35 + 0.65 * Math.max(0, Math.cos(angDiff(th, mossDir)));
    colScar[j] = Math.abs(angDiff(th, scarDir));
  }
  let vi = 0;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = -below + (H + below) * Math.pow(t, 2.05);
    const yp = Math.max(0, y);
    const yn = Math.min(1, yp / H);
    const r0 = R * (1 - 0.62 * Math.pow(yn, 1.05));
    const fl = flare * R * Math.exp(-yp / (R * 0.8));
    const lobFall = Math.exp(-yp / (R * 0.95));
    const below01 = y < 0 ? -y / below : 0;
    const cxo = leanX * yn * yn + sx.noise2(y * 0.025, 3.7) * 0.12 * R;
    const czo = leanZ * yn * yn + sx.noise2(y * 0.025, 9.1) * 0.12 * R;
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * TAU;
      const c = colC[j], s = colS[j];
      const L = colL[j];
      // one low-frequency field drives both the trunk's irregularity and the broad ribs
      const tt = th + y * twist, ct = Math.cos(tt), st = Math.sin(tt);
      const lowN = sx.noise3(ct * 1.3 + 7, st * 1.3, y * 0.04);
      const irr = lowN * 0.08 * R;
      // broad rounded flutes split by narrow deep fissures (valleys at the noise zero-crossings)
      const fn = sx.noise3(ct * ridgeF, st * ridgeF, y * 0.05);
      let val = 1 - Math.min(1, Math.abs(fn) * 3.2); val = val * val * (3 - 2 * val);
      const fd = (0.25 - val) * depth * 1.5 * (1 + 0.5 * lobFall) + lowN * depth * 0.9;
      // burls and swellings low on the trunk (skipped where they would be negligible)
      let burl = 0;
      if (!lod && yp < R * 4) { const bn = sx.noise3(c * 1.7 + 11, s * 1.7, y * 0.2); if (bn > 0.25) burl = (bn - 0.25) * (bn - 0.25) * R * 0.55 * Math.exp(-yp / (R * 1.3)); }
      const r = r0 + fl * (0.35 + 0.65 * Math.min(1.4, L)) + L * R * 0.5 * lobFall + irr + fd + burl + below01 * R * 0.35;
      pos[vi * 3] = cxo + c * r;
      pos[vi * 3 + 1] = y;
      pos[vi * 3 + 2] = czo + s * r;
      uv[vi * 2] = (j / radial) * uRep;
      // v follows the surface (arc length per column) so bark flows down the flare unsquashed
      if (i === 0) uv[vi * 2 + 1] = y / 2.5;
      else {
        const pv = vi - (radial + 1);
        const ddx = pos[vi * 3] - pos[pv * 3], ddy = y - pos[pv * 3 + 1], ddz = pos[vi * 3 + 2] - pos[pv * 3 + 2];
        uv[vi * 2 + 1] = uv[pv * 2 + 1] + Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz) / 2.5;
      }
      // colour: soil splash, moss on the lobes, charred fire scar, sun-bleaching high up
      let cr = 1, cg = 1, cb = 1;
      const base = 0.62 + 0.38 * smooth(-0.4, 1.8, y);
      cr *= base; cg *= base; cb *= base;
      const mn = y < 3.2 + R * 0.6 ? sx.noise3(c * 2.0, s * 2.0, y * 0.4) * 0.5 + 0.5 : 0;
      const moss = y < 3.2 + R * 0.6 ? smooth(3.2 + R * 0.6, 0.2, y) * colMoss[j] * smooth(0.35, 0.7, mn) * Math.min(1, 0.4 + L) : 0;
      cr = cr * (1 - moss) + moss * 0.42; cg = cg * (1 - moss) + moss * 0.78; cb = cb * (1 - moss) + moss * 0.30;
      let ch = 0;
      if (scar > 0 && yp < scarH + 1) {
        const sd = colScar[j];
        const sn = sx.noise3(c * 3, s * 3, y * 0.6) * 0.35;
        const scarEdge = scarW * (1 - Math.min(1, yp / Math.max(0.01, scarH))) + sn;
        ch = smooth(scarEdge, scarEdge - 0.25, sd) * smooth(-0.6, 0.0, y);
      }
      cr = cr * (1 - ch) + ch * 0.16; cg = cg * (1 - ch) + ch * 0.14; cb = cb * (1 - ch) + ch * 0.13;
      const fade = smooth(H * crown * 0.6, H * 0.95, y) * 0.25;
      cr += fade * 0.1; cg += fade * 0.12; cb += fade * 0.14;
      col[vi * 3] = cr; col[vi * 3 + 1] = cg; col[vi * 3 + 2] = cb;
      vi++;
    }
  }
  const idx = [];
  const row = radial + 1;
  for (let i = 0; i < rings; i++) for (let j = 0; j < radial; j++) {
    const a = i * row + j, b = a + 1, c2 = a + row, d = c2 + 1;
    idx.push(a, c2, b, b, c2, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // weld normals across the uv seam
  const n = g.attributes.normal;
  for (let i = 0; i <= rings; i++) {
    const a = i * row, b = a + radial;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
  // footprint at knee height (for colliders): sampled ring points around the flare
  let iy = 0, best = 1e9;
  for (let i = 0; i <= rings; i++) { const yy = pos[(i * row) * 3 + 1]; if (Math.abs(yy - 0.9) < best) { best = Math.abs(yy - 0.9); iy = i; } }
  const foot = [];
  const stepJ = Math.max(1, Math.floor(radial / 24));
  for (let j = 0; j < radial; j += stepJ) { const k = (iy * row + j) * 3; foot.push([pos[k], pos[k + 2]]); }
  g.userData = { R, H, crown, leanX, leanZ, foot };
  return g;
}

/** Tapered, bent branch tube appended to arrays. */
function branchTube(out, p0, dir, len, r0, droop, rnd, seg = 5, rad = 5) {
  const up = new THREE.Vector3(0, 1, 0);
  const pts = [];
  const d = dir.clone().normalize();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const p = p0.clone().addScaledVector(d, len * t);
    p.y += len * (-droop * Math.sin(t * Math.PI * 0.8) + droop * 0.9 * t * t * t);
    pts.push(p);
  }
  const base = out.pos.length / 3;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const p = pts[i];
    const tan = (i < seg ? pts[i + 1].clone().sub(p) : p.clone().sub(pts[i - 1])).normalize();
    const side = new THREE.Vector3().crossVectors(tan, up).normalize();
    const nrm = new THREE.Vector3().crossVectors(side, tan).normalize();
    const r = r0 * (1 - t * 0.82);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * TAU;
      const v = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(nrm, Math.sin(a));
      out.pos.push(p.x + v.x * r, p.y + v.y * r, p.z + v.z * r);
      out.nrm.push(v.x, v.y, v.z);
      out.uv.push((j / rad) * 1, t * len / 2.5);
      const k = 0.55 + 0.25 * t;
      out.col.push(k, k * 0.95, k * 0.9);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) {
    const a = base + i * (rad + 1) + j, b = a + 1, c = a + rad + 1, e = c + 1;
    out.idx.push(a, c, b, b, c, e);
  }
  return pts;
}

/**
 * Crown for one tree: branches (merged into `branchOut`) + foliage clump transforms (pushed to `clumps`).
 * tree: { x, y, z, R, H, crown, leanX, leanZ, seed, sprouts }
 */
export function crownFor(tree, branchOut, clumps) {
  const rnd = mulberry32(tree.seed * 13 + 5);
  const { R, H } = tree;
  const crownStart = tree.crown;
  const nb = Math.floor((10 + R * 7) * (tree.sparse || 1));
  const golden = 2.39996;
  for (let i = 0; i < nb; i++) {
    const f = Math.pow((i + rnd() * 0.8) / nb, 0.85);
    const h = H * (crownStart + (0.97 - crownStart) * f);
    const yn = h / H;
    const rt = R * (1 - 0.62 * Math.pow(yn, 1.05)) * 0.92;
    const az = i * golden + rnd() * 0.6;
    const dir = new THREE.Vector3(Math.cos(az), -0.08 + rnd() * 0.18, Math.sin(az));
    const cx = tree.x + tree.leanX * yn * yn, cz = tree.z + tree.leanZ * yn * yn;
    const p0 = new THREE.Vector3(cx + Math.cos(az) * rt, tree.y + h, cz + Math.sin(az) * rt);
    const life = 1 - f * 0.55;
    const len = (3.5 + R * 1.9) * life * (0.65 + rnd() * 0.6);
    const pts = branchTube(branchOut, p0, dir, len, Math.min(0.45, 0.1 + R * 0.06) * (0.7 + rnd() * 0.4), 0.18 + rnd() * 0.12, rnd);
    const nc = 3 + Math.floor(rnd() * 3 + R * 0.5);
    for (let k = 0; k < nc; k++) {
      const u = 0.4 + 0.6 * (k + rnd() * 0.5) / nc;
      const pi = Math.min(pts.length - 1, Math.floor(u * (pts.length - 1)));
      const p = pts[pi];
      clumps.push({
        x: p.x + (rnd() - 0.5) * 1.4, y: p.y + (rnd() - 0.3) * 1.0, z: p.z + (rnd() - 0.5) * 1.4,
        s: (2.6 + R * 0.5) * (0.7 + rnd() * 0.6), ry: rnd() * TAU, rx: (rnd() - 0.5) * 0.8, rz: (rnd() - 0.5) * 0.8,
        // inner / lower foliage is self-shaded, outer tips and the upper crown catch the light
        k: (0.38 + 0.4 * u + 0.32 * f) * (0.85 + rnd() * 0.3),
      });
    }
  }
  // crown top
  const top = new THREE.Vector3(tree.x + tree.leanX, tree.y + H, tree.z + tree.leanZ);
  for (let k = 0; k < 5 + R * 2; k++) {
    clumps.push({ x: top.x + (rnd() - 0.5) * R * 2, y: top.y - rnd() * 8, z: top.z + (rnd() - 0.5) * R * 2, s: 2.5 + rnd() * 2.5, ry: rnd() * TAU, rx: (rnd() - 0.5) * 0.7, rz: (rnd() - 0.5) * 0.7, k: 0.85 + rnd() * 0.3 });
  }
  // epicormic sprouts low on the trunk: little green tufts on the bark
  if (tree.sprouts) {
    const ns = Math.floor(rnd() * 5 * tree.sprouts);
    for (let k = 0; k < ns; k++) {
      const h = 4 + rnd() * 18;
      const az = rnd() * TAU;
      const rt = R * (1 - 0.62 * Math.pow(h / H, 1.05)) + 0.2;
      clumps.push({ x: tree.x + Math.cos(az) * rt, y: tree.y + h, z: tree.z + Math.sin(az) * rt, s: 0.6 + rnd() * 0.7, ry: rnd() * TAU, rx: (rnd() - 0.5) * 0.6, rz: (rnd() - 0.5) * 0.6, k: 1.1 });
    }
  }
}

export function branchGeometry(out) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(out.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
  g.setIndex(out.idx);
  return g;
}

/** A foliage clump: crossed, arched spray cards (unit size, centred). `cheap`: 3 flat cards for distant crowns. */
export function sprayClumpGeometry(cheap = false) {
  const pos = [], uv = [], nrm = [], sway = [], idx = [];
  const cards = cheap ? [
    { ry: 0, rx: -0.1, cell: 0, flip: false },
    { ry: 1.2, rx: 0.95, cell: 1, flip: false },
    { ry: 2.4, rx: -0.9, cell: 0, flip: true },
  ] : [
    { ry: 0, rx: -0.15, cell: 0, flip: false },
    { ry: 1.75, rx: 0.22, cell: 1, flip: true },
    { ry: 0.8, rx: 0.9, cell: 1, flip: false },
    { ry: 2.5, rx: -0.85, cell: 0, flip: true },
  ];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), nn = new THREE.Vector3();
  for (const c of cards) {
    e.set(c.rx - Math.PI / 2, c.ry, 0, 'YXZ');
    q.setFromEuler(e);
    m.makeRotationFromQuaternion(q);
    const base = pos.length / 3;
    const N = 1, NU = cheap ? 1 : 2;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= NU; j++) {
      const u = j / NU, w = i / N;
      const px = u - 0.5, py = w - 0.5;
      // arched spray: raised along the axis, tips drooping
      const droop = 0.05 - 0.42 * px * px - 0.12 * py * py;
      v.set(px, py, droop).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      nn.set(0, 0, 1).applyMatrix4(m).normalize();
      nrm.push(nn.x * 0.6, nn.y * 0.6 + 0.6, nn.z * 0.6);
      const uu = c.flip ? 1 - u : u;
      uv.push((c.cell + uu) * 0.5, w);
      sway.push(Math.min(1, Math.hypot(px, py) * 1.6), c.ry * 0.3);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < NU; j++) {
      const a = base + i * (NU + 1) + j, b = a + 1, cc = a + NU + 1, d = cc + 1;
      idx.push(a, b, cc, b, d, cc);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.normalizeNormals?.();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 2));
  g.setIndex(idx);
  const na = g.attributes.normal;
  for (let i = 0; i < na.count; i++) { v.fromBufferAttribute(na, i).normalize(); na.setXYZ(i, v.x, v.y, v.z); }
  return g;
}
