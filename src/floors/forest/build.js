import * as THREE from 'three';

/** Accumulates vertices for one merged geometry: tubes for wood, bent cards for foliage. */
export class Build {
  constructor({ alpha = false, sway = false } = {}) {
    this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.idx = [];
    this.alpha = alpha; this.sway = sway ? [] : null;
  }

  get count() { return this.pos.length / 3; }

  vertex(p, n, u, v, c, a, s = 0, ph = 0) {
    this.pos.push(p.x, p.y, p.z); this.nrm.push(n.x, n.y, n.z); this.uv.push(u, v);
    if (this.alpha) this.col.push(c[0], c[1], c[2], a); else this.col.push(c[0], c[1], c[2]);
    if (this.sway) this.sway.push(s, ph);
  }

  /** Quads between consecutive rows of `across` vertices, starting at `base`. */
  stitch(base, rows, across, flip = false) {
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < across - 1; j++) {
      const a = base + i * across + j, b = a + 1, c = a + across, d = c + 1;
      if (flip) this.idx.push(a, c, b, b, c, d); else this.idx.push(a, b, c, b, d, c);
    }
  }

  /** Round wood along `pts`, radius r0 to r1. Bark texture is counted in tiles of 2 x 4 m, shrunk by `grain`. */
  tube(pts, r0, r1, { sides = 6, col = [1, 1, 1], moss = 0, grain = 1, swell = null, top = 0.6 } = {}) {
    const n = pts.length, base = this.count, side = new THREE.Vector3(), nn = new THREE.Vector3(), t = new THREE.Vector3(), v = new THREE.Vector3(), p = new THREE.Vector3();
    let along = 0;
    side.set(0, 0, 0);
    for (let i = 0; i < n; i++) {
      t.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      if (i === 0) side.crossVectors(t, Math.abs(t.y) > 0.9 ? v.set(1, 0, 0) : v.set(0, 1, 0)).normalize();
      else { side.addScaledVector(t, -side.dot(t)).normalize(); along += pts[i].distanceTo(pts[i - 1]); }
      nn.crossVectors(side, t);
      const f = i / (n - 1), r = (r0 + (r1 - r0) * f) * (swell ? swell(f) : 1);
      for (let j = 0; j <= sides; j++) {
        const a = (j / sides) * Math.PI * 2;
        v.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(nn, Math.sin(a));
        p.copy(pts[i]).addScaledVector(v, r);
        // moss sits on top of a limb and thins out underneath
        this.vertex(p, v, (j / sides) * Math.max(0.12, (Math.PI * 2 * r0) / 2 * grain), (along / 4) * grain, col, moss * (1 - top + top * Math.max(0, v.y * 0.6 + 0.5)));
      }
    }
    this.stitch(base, n, sides + 1, true);
    return this;
  }

  /**
   * A strip of an atlas sheet along `pts`; `side` gives its flat direction at each point.
   * cell = [x0, y0, x1, y1, stalk x, stalk y]; `m` metres per texel. `fold` lifts the midrib.
   */
  card(sheet, cell, pts, sides, m, { col = [1, 1, 1], tip = null, fold = 0, sway = [0, 1], ph = 0, up = 0.35, y0 = cell[1], y1 = cell[3] } = {}) {
    const n = pts.length, across = fold ? 3 : 2, base = this.count, t = new THREE.Vector3(), nn = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
    const xs = fold ? [cell[0], cell[4], cell[2]] : [cell[0], cell[2]];
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      t.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      const s = sides.length ? sides[Math.min(i, sides.length - 1)] : sides;
      nn.crossVectors(s, t).normalize();
      const c = tip ? [col[0] + (tip[0] - col[0]) * f, col[1] + (tip[1] - col[1]) * f, col[2] + (tip[2] - col[2]) * f] : col;
      for (let j = 0; j < across; j++) {
        const w = (xs[j] - cell[4]) * m;
        p.copy(pts[i]).addScaledVector(s, w).addScaledVector(nn, -Math.abs(w) * fold);
        // normals lean outward from the rib and a little to the sky, so a fan of flat cards shades like a plant
        q.copy(nn).addScaledVector(s, fold ? Math.sign(w) * fold * 0.9 : 0); q.y += up; q.normalize();
        this.vertex(p, q, xs[j] / sheet.w, (y0 + (y1 - y0) * f) / sheet.h, c, 1, sway[0] + (sway[1] - sway[0]) * f, ph);
      }
    }
    this.stitch(base, n, across);
    return this;
  }

  geometry() {
    const g = new THREE.BufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k);
    g.setAttribute('position', f(this.pos, 3)); g.setAttribute('normal', f(this.nrm, 3)); g.setAttribute('uv', f(this.uv, 2));
    g.setAttribute('color', f(this.col, this.alpha ? 4 : 3));
    if (this.sway) g.setAttribute('aSway', f(this.sway, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/** Points on a quadratic curve. */
export function bend(a, b, c, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push(new THREE.Vector3().addScaledVector(a, u * u).addScaledVector(b, 2 * u * t).addScaledVector(c, t * t));
  }
  return out;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
/** Placement { x, y, z, s | sx sy sz, rx, ry, rz } to a matrix. */
export function placement(it, target = _m) {
  _q.setFromEuler(_e.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ'));
  return target.compose(_p.set(it.x, it.y, it.z), _q, _s.set(it.sx ?? it.s, it.sy ?? it.s, it.sz ?? it.s));
}

/** One instanced mesh from placements; `c` on an item tints it. */
export function scatter(geo, mat, items, name, { cast = false, receive = true, cull = false } = {}) {
  const im = new THREE.InstancedMesh(geo, mat, items.length), c = new THREE.Color();
  im.name = name; im.castShadow = cast; im.receiveShadow = receive;
  items.forEach((it, i) => { im.setMatrixAt(i, placement(it)); if (it.c) im.setColorAt(i, c.setRGB(...it.c)); });
  if (cull) im.computeBoundingSphere(); else im.frustumCulled = false;
  return im;
}

/**
 * Thousands of plants that are detailed near the visitor and simple far away. The split is redone only
 * after the visitor has walked a couple of metres, and copies ready-made matrices.
 */
export class Field {
  constructor(name, mat, items, lods, { cast = false } = {}) {
    const n = items.length, c = new THREE.Color();
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.keep = new Float32Array(n);
    this.m = new Float32Array(n * 16); this.c = new Float32Array(n * 3);
    items.forEach((it, i) => {
      this.x[i] = it.x; this.z[i] = it.z; this.keep[i] = (i * 0.61803) % 1;
      placement(it).toArray(this.m, i * 16); c.setRGB(...(it.c || [1, 1, 1])).toArray(this.c, i * 3);
    });
    this.lods = lods;
    this.meshes = lods.map((l, k) => {
      const im = new THREE.InstancedMesh(l.geo, mat, Math.max(1, n));
      im.name = `${name}-${k}`; im.frustumCulled = false; im.receiveShadow = true; im.castShadow = cast && k === 0;
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n) * 3), 3);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      return im;
    });
  }

  split(px, pz) {
    const { x, z, m, c, lods, meshes, keep } = this, L = lods.length, counts = new Int32Array(L), mats = meshes.map((k) => k.instanceMatrix.array), cols = meshes.map((k) => k.instanceColor.array);
    const far = lods.map((l) => l.to * l.to);
    for (let i = 0; i < x.length; i++) {
      const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2;
      // rings overlap a little so the change of detail is never a line on the ground
      const e = d * (0.8 + 0.4 * keep[i]);
      let k = 0; while (k < L && e > far[k]) k++;
      if (k === L) continue;
      const j = counts[k]++, a = i * 16, b = j * 16, A = mats[k], C = cols[k];
      for (let q = 0; q < 16; q++) A[b + q] = m[a + q];
      C[j * 3] = c[i * 3]; C[j * 3 + 1] = c[i * 3 + 1]; C[j * 3 + 2] = c[i * 3 + 2];
    }
    meshes.forEach((im, k) => {
      im.count = counts[k];
      for (const [at, size] of [[im.instanceMatrix, 16], [im.instanceColor, 3]]) { at.clearUpdateRanges(); at.addUpdateRange(0, counts[k] * size); at.needsUpdate = true; }
    });
  }
}
