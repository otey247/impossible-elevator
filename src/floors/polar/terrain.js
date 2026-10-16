import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Simplex, mulberry32 } from '../../core/noise.js';

const TAU = Math.PI * 2;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Polar-grid terrain: fine near the gate, coarse toward the mountains. */
export function snowGround(heightFn, { radius = 1900, rings = 170, seg = 260, r0 = 0.6 } = {}) {
  const pos = [], uv = [], idx = [];
  pos.push(0, heightFn(0, 0), 0); uv.push(0, 0);
  const rr = [];
  for (let i = 1; i <= rings; i++) {
    const t = i / rings;
    rr.push(r0 + (radius - r0) * Math.pow(t, 2.6) + t * 0.0);
  }
  for (let i = 0; i < rings; i++) {
    const r = rr[i];
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      pos.push(x, heightFn(x, z), z); uv.push(x, z);
    }
  }
  for (let j = 0; j < seg; j++) idx.push(0, 1 + ((j + 1) % seg), 1 + j);
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < seg; j++) {
    const a = 1 + i * seg + j, b = 1 + i * seg + ((j + 1) % seg), c = a + seg, d = b + seg;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * A ring of snowy mountains / fjord walls far out on the horizon. `profile(az)` scales the
 * height by azimuth (radians, 0 = -z, positive toward +x) so the hero direction can stay open.
 * Vertex colours: dark rock on steep faces, snow in gullies and on ledges.
 */
export function mountainRing({ seed = 5, r0 = 1750, r1 = 3100, seg = 480, rings = 34, height = 480, profile }) {
  const sx = new Simplex(seed);
  const pos = new Float32Array((rings + 1) * (seg + 1) * 3), idx = [];
  let k = 0;
  for (let i = 0; i <= rings; i++) {
    const t = Math.pow(i / rings, 1.6); // dense rows near the front edge, where the silhouette is
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= seg; j++) {
      const az = (j / seg) * TAU - Math.PI;
      const x = Math.sin(az) * r, z = -Math.cos(az) * r;
      const p = profile(az);
      // ridged multifractal peaks, steep near the front edge (cliffs), rolling behind
      // fewer, broader massifs (low base frequency) with ridged detail riding on them
      let h = 0, amp = 1, f = 1 / 1500, w = 1;
      for (let o = 0; o < 5; o++) {
        let n = 1 - Math.abs(sx.noise2(x * f, z * f));
        n = n * n * w;
        w = Math.min(1, n * 1.7);
        h += n * amp; amp *= o === 0 ? 0.55 : 0.42; f *= 2.1;
      }
      h = Math.pow(h * 0.75, 1.35) * 1.4;
      const front = smooth(0.0, 0.1, t) * (0.6 + 0.4 * smooth(0.08, 0.5, t));
      const back = 1 - 0.3 * smooth(0.6, 1.0, t);
      pos[k++] = x; pos[k++] = h * height * p * front * back - 6; pos[k++] = z;
    }
  }
  const row = seg + 1;
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
    const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nrm = g.attributes.normal.array, n = pos.length / 3;
  const col = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    const ny = nrm[v * 3 + 1];
    const gn = sx.noise2(x / 140, z / 140) * 0.6 + sx.noise2(x / 45 + 9, z / 45) * 0.4;
    let snow = smooth(0.5, 0.78, ny + gn * 0.28 + smooth(60, 400, y) * 0.08);
    snow = Math.max(snow, smooth(18, 2, y)); // snowfield at the foot
    const rk = 0.03 + 0.015 * (gn * 0.5 + 0.5);
    col[v * 3] = rk + (0.6 - rk) * snow;
    col[v * 3 + 1] = rk * 1.05 + (0.66 - rk) * snow;
    col[v * 3 + 2] = rk * 1.25 + (0.78 - rk) * snow;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** A displaced iceberg: tabular (flat top, sheer walls) or pinnacled. Unit-ish size, base at y=0. */
export function icebergGeometry(seed, { tabular = true, w = 60, d = 30, h = 22 } = {}) {
  const sx = new Simplex(seed);
  const rnd = mulberry32(seed);
  const radial = 40, rows = 14;
  const pos = [], idx = [];
  const sh = rnd() * 10;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * TAU;
      const c = Math.cos(a), s = Math.sin(a);
      let rr = 1 + sx.noise2(c * 1.2 + sh, s * 1.2) * 0.25 + sx.noise2(c * 4 + sh, s * 4 + t * 2) * 0.08;
      let y;
      if (tabular) {
        // sheer walls with a slight undercut, then a flat snowy top
        y = t < 0.86 ? h * t / 0.86 : h + sx.noise2(c * 3, s * 3) * 1.2;
        rr *= t < 0.86 ? (1 - 0.06 * Math.sin(t * 3.0)) : (1 - (t - 0.86) / 0.14 * 0.9);
        rr *= 1 + sx.noise2(a * 3, t * 6) * 0.05;
      } else {
        // pinnacled: tapering lumpy spires
        const pk = 0.55 + 0.45 * (sx.noise2(c * 1.6 + 4, s * 1.6) * 0.5 + 0.5);
        y = h * t * pk * (1 + 0.6 * Math.max(0, sx.noise2(c * 2.2 + sh, s * 2.2)));
        rr *= Math.pow(1 - t, 0.7) * (1 + sx.noise2(c * 5, s * 5 + t * 3) * 0.18);
      }
      pos.push(c * rr * w * 0.5, Math.max(0, y) - 1.0, s * rr * d * 0.5);
    }
  }
  const row = radial + 1;
  for (let i = 0; i < rows; i++) for (let j = 0; j < radial; j++) {
    const a = i * row + j, b = a + 1, c = a + row, e = c + 1;
    idx.push(a, c, b, b, c, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Jumbled ice blocks along pressure-ridge polylines. Returns transforms for an InstancedMesh. */
export function ridgeBlocks(ridges, seed = 7) {
  const rnd = mulberry32(seed);
  const out = [];
  for (const r of ridges) {
    const pts = r.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.ceil(L / r.step);
      for (let k = 0; k < n; k++) {
        const t = (k + rnd()) / n;
        const tx = (x1 - x0) / L, tz = (z1 - z0) / L;
        const off = (rnd() - 0.5) * r.width;
        const x = x0 + (x1 - x0) * t - tz * off, z = z0 + (z1 - z0) * t + tx * off;
        const crest = 1 - Math.abs(off) / (r.width * 0.5);
        const s = r.size * (0.5 + rnd() * 0.8) * (0.6 + 0.6 * crest);
        out.push({
          x, z, y: s * (0.15 + 0.5 * crest * rnd()),
          // slabs of sea ice (thin relative to their width), shoved up and tilted along the crest
          sx: s * (1.0 + rnd() * 1.4), sy: s * (0.2 + rnd() * 0.28), sz: s * (0.8 + rnd() * 1.0),
          rx: (rnd() - 0.5) * (0.6 + 1.2 * crest), ry: Math.atan2(tx, tz) + (rnd() - 0.5) * 1.2, rz: (rnd() - 0.5) * (0.6 + 1.2 * crest),
        });
      }
    }
  }
  return out;
}

/** Bevelled box for ice blocks (a little chamfer catches the light). */
export function blockGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2);
  const p = g.attributes.position;
  const rnd = mulberry32(3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 - 0.12 * (Math.abs(x) > 0.49 && Math.abs(y) > 0.49 ? 1 : 0) - 0.12 * (Math.abs(z) > 0.49 && Math.abs(y) > 0.49 ? 1 : 0);
    p.setXYZ(i, x * (k + (rnd() - 0.5) * 0.08), y * (1 + (rnd() - 0.5) * 0.1), z * (k + (rnd() - 0.5) * 0.08));
  }
  const ng = g.toNonIndexed();
  ng.computeVertexNormals();
  return ng;
}

export { mergeGeometries };
