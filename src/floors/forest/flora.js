import * as THREE from 'three';
import { Simplex, mulberry32 } from '../../core/noise.js';
import { FERN_WIDTHS } from './textures.js';

const TAU = Math.PI * 2;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * A fern clump: a rosette of arching fronds. Each frond is a ribbon with a raised midrib
 * (arched cross-section) textured from the fern atlas. aSway = (along frond, phase).
 */
export function fernClumpGeometry({ fronds = 14, segs = 5, type = 'sword', seed = 1, size = 1, fold = true, fiddleheads = 0 }) {
  const rnd = mulberry32(seed);
  const pos = [], uv = [], col = [], sway = [], idx = [];
  const up = new THREE.Vector3(0, 1, 0);
  const across = fold ? 3 : 2;
  for (let f = 0; f < fronds; f++) {
    const cell = type === 'lady' ? 2 : type === 'deer' ? 3 : (rnd() < 0.7 ? 0 : 1);
    const az = (f / fronds) * TAU + (rnd() - 0.5) * 0.7;
    const inner = rnd();
    const elev = (type === 'deer' ? 60 : 72) * Math.PI / 180 - inner * 0.6;
    const L = size * (type === 'lady' ? 0.85 + rnd() * 0.45 : type === 'deer' ? 0.45 + rnd() * 0.25 : 0.75 + rnd() * 0.55) * (1 - inner * 0.2);
    const droopEnd = (type === 'lady' ? 0.25 : 0.55) + rnd() * 0.5 + inner * 0.3;
    const halfW = FERN_WIDTHS[cell] * 0.5 * L;
    const roll = (rnd() - 0.5) * 0.6;
    const hdir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const side0 = new THREE.Vector3().crossVectors(up, hdir).normalize();
    const p = new THREE.Vector3(hdir.x * 0.04 * size, 0.0, hdir.z * 0.04 * size);
    const ds = L / segs;
    const base = pos.length / 3;
    const k = 0.78 + rnd() * 0.35 - inner * 0.1;
    const yellow = type === 'sword' && inner > 0.85 && rnd() < 0.5 ? 1 : 0; // the odd old, yellowing frond
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const ang = elev * (1 - Math.pow(t, 0.9)) - droopEnd * Math.pow(t, 1.6);
      const tan = hdir.clone().multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang)).normalize();
      const side = side0.clone().applyAxisAngle(tan, roll * t);
      const nrm = new THREE.Vector3().crossVectors(side, tan).normalize();
      const w = halfW;
      const lift = fold ? w * 0.28 : 0;
      const pts = fold
        ? [p.clone().addScaledVector(side, -w), p.clone().addScaledVector(nrm, lift), p.clone().addScaledVector(side, w)]
        : [p.clone().addScaledVector(side, -w), p.clone().addScaledVector(side, w)];
      const us = fold ? [0, 0.5, 1] : [0, 1];
      for (let a = 0; a < across; a++) {
        pos.push(pts[a].x, pts[a].y, pts[a].z);
        uv.push((cell + us[a]) / 4, Math.min(0.985, t * 0.98 + 0.004));
        const shade = (0.72 + 0.28 * t) * k;
        if (yellow) col.push(shade * 1.6, shade * 1.25, shade * 0.5);
        else col.push(shade, shade, shade);
        sway.push(t, f * 0.37 + rnd() * 0.2);
      }
      if (s < segs) p.addScaledVector(tan, ds);
    }
    for (let s = 0; s < segs; s++) for (let a = 0; a < across - 1; a++) {
      const i0 = base + s * across + a, i1 = i0 + 1, i2 = i0 + across, i3 = i2 + 1;
      idx.push(i0, i1, i2, i1, i3, i2);
    }
  }
  // fiddleheads: young coiled croziers rising from the centre
  for (let fh = 0; fh < fiddleheads; fh++) {
    const az = rnd() * TAU, h = (0.25 + rnd() * 0.25) * size;
    const base = pos.length / 3;
    const segN = 10, radN = 4;
    const ctr = [];
    for (let s = 0; s <= segN; s++) {
      const t = s / segN;
      // straight stalk then a coil
      if (t < 0.6) ctr.push(new THREE.Vector3(Math.cos(az) * t * 0.05, t / 0.6 * h, Math.sin(az) * t * 0.05));
      else {
        const u = (t - 0.6) / 0.4, a = u * Math.PI * 1.6, rr = 0.045 * size * (1 - u * 0.5);
        ctr.push(new THREE.Vector3(Math.cos(az) * (0.03 + Math.sin(a) * rr), h + (1 - Math.cos(a)) * rr * 0.9 - (u > 0.5 ? (u - 0.5) * rr : 0), Math.sin(az) * (0.03 + Math.sin(a) * rr)));
      }
    }
    for (let s = 0; s <= segN; s++) {
      const c = ctr[s];
      const tan = (s < segN ? ctr[s + 1].clone().sub(c) : c.clone().sub(ctr[s - 1])).normalize();
      const sd = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(Math.sin(az), 0, -Math.cos(az))).normalize();
      const nn = new THREE.Vector3().crossVectors(sd, tan).normalize();
      const r = 0.008 * size * (s / segN > 0.6 ? 1.6 : 1);
      for (let j = 0; j <= radN; j++) {
        const a = (j / radN) * TAU;
        const v = sd.clone().multiplyScalar(Math.cos(a)).addScaledVector(nn, Math.sin(a));
        pos.push(c.x + v.x * r, c.y + v.y * r, c.z + v.z * r);
        uv.push(0.5 / 4, 0.02); // rachis colour of cell 0
        col.push(1.1, 1.0, 0.7);
        sway.push((s / segN) * 0.6, fh);
      }
    }
    for (let s = 0; s < segN; s++) for (let j = 0; j < radN; j++) {
      const a = base + s * (radN + 1) + j, b = a + 1, c = a + radN + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // bias normals upward a little: reads as a soft canopy of leaves rather than flat ribbons
  const n = g.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) { v.fromBufferAttribute(n, i); v.y += 0.35; v.normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return g;
}

/** Slightly domed card lying on the ground (sorrel patches). */
/** A patch of redwood sorrel: trefoils on invisible stalks at varying heights (2x2 atlas cells). */
export function sorrelClumpGeometry({ leaves = 12, seed = 1, radius = 0.26 } = {}) {
  const rnd = mulberry32(seed);
  const pos = [], uv = [], nrm = [], sway = [], idx = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < leaves; i++) {
    const r = Math.sqrt(rnd()) * radius, a = rnd() * Math.PI * 2;
    const h = 0.03 + rnd() * 0.12;
    const s = 0.075 + rnd() * 0.055;
    e.set((rnd() - 0.5) * 0.7, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.7, 'YXZ');
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(Math.cos(a) * r, h, Math.sin(a) * r), q, new THREE.Vector3(s, s, s));
    const cell = Math.floor(rnd() * 4), cu = (cell % 2) * 0.5, cv = cell < 2 ? 0.5 : 0.0;
    const base = pos.length / 3;
    for (const [px, pz, u, w] of [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [-0.5, 0.5, 0, 1], [0.5, 0.5, 1, 1]]) {
      v.set(px, -0.12 * (px * px + pz * pz), pz).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      n.set(0, 1, 0).applyQuaternion(q);
      nrm.push(n.x * 0.5, 0.85, n.z * 0.5);
      uv.push(cu + u * 0.5, cv + (1 - w) * 0.5);
      sway.push(h / 0.15, rnd());
    }
    idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 2));
  g.setIndex(idx);
  const na = g.attributes.normal;
  for (let i = 0; i < na.count; i++) { v.fromBufferAttribute(na, i).normalize(); na.setXYZ(i, v.x, v.y, v.z); }
  return g;
}
export function groundCardGeometry() {
  const g = new THREE.PlaneGeometry(1, 1, 2, 2);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const sway = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const r = Math.hypot(x, z);
    p.setY(i, 0.06 * (1 - r * 1.6));
    sway.push(r, 0);
  }
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 2));
  g.computeVertexNormals();
  return g;
}

/** A small mushroom (stem + cap), vertex coloured, base at the origin. */
export function mushroomGeometry(seed = 1) {
  const rnd = mulberry32(seed);
  const parts = [];
  const stem = new THREE.CylinderGeometry(0.012, 0.016, 0.09, 7, 2);
  stem.translate(0, 0.045, 0);
  parts.push([stem, [0.66, 0.58, 0.46]]);
  const prof = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    prof.push(new THREE.Vector2(Math.sin(t * Math.PI * 0.5) * 0.05 + 0.002, Math.cos(t * Math.PI * 0.5) * 0.028));
  }
  prof.push(new THREE.Vector2(0.046, -0.004), new THREE.Vector2(0.012, 0.0));
  const cap = new THREE.LatheGeometry(prof.reverse(), 12);
  cap.translate(0, 0.088, 0);
  parts.push([cap, null]);
  const geos = [];
  for (const [g, c] of parts) {
    const gg = g.index ? g.toNonIndexed() : g;
    const n = gg.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      let cc = c;
      if (!cc) {
        const y = gg.attributes.position.getY(i), ny = gg.attributes.normal.getY(i);
        cc = ny < 0 ? [0.58, 0.48, 0.36] : (y > 0.105 ? [0.36, 0.18, 0.08] : [0.6, 0.36, 0.17]);
      }
      col[i * 3] = cc[0]; col[i * 3 + 1] = cc[1]; col[i * 3 + 2] = cc[2];
    }
    gg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    gg.deleteAttribute('uv');
    geos.push(gg);
  }
  return geos;
}

/** Shelf / bracket fungus (half disc) for log sides and trunk bases. */
export function bracketGeometry() {
  const g = new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI, 0, Math.PI / 2);
  g.scale(1, 0.25, 0.8);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i)) / 0.2;
    const band = 0.5 + 0.5 * Math.sin(r * 22);
    const c = r > 0.9 ? [0.95, 0.88, 0.7] : [0.55 + band * 0.12, 0.38 + band * 0.08, 0.22];
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

/**
 * Huge fallen nurse log along +x (axis at y=0, z=0), hollow broken end at x=0.
 */
export function logGeometry({ L = 32, R = 1.4, seed = 5, radial = 56, segs = 64 }) {
  const sx = new Simplex(seed);
  const rnd = mulberry32(seed);
  const prof = [];
  // [x, rFactor, kind] kind: 0 inner, 1 rim, 2 outer, 3 far cap
  prof.push([3.2, 0.02, 0], [3.0, 0.45, 0], [2.0, 0.6, 0], [1.0, 0.66, 0], [0.25, 0.7, 0], [-0.08, 0.8, 1], [-0.12, 0.9, 1], [0.0, 0.99, 1]);
  for (let i = 0; i <= segs; i++) { const t = i / segs; prof.push([0.15 + t * (L - 0.15), 1 - 0.18 * t, 2]); }
  prof.push([L + 0.05, 0.75, 3], [L + 0.12, 0.35, 3], [L + 0.1, 0.02, 3]);
  const P = prof.length, row = radial + 1;
  const pos = new Float32Array(P * row * 3), uv = new Float32Array(P * row * 2), col = new Float32Array(P * row * 3);
  const uRep = Math.max(1, Math.round((TAU * R) / 1.25));
  for (let k = 0; k < P; k++) {
    const [x0, rf, kind] = prof[k];
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * TAU;
      const c = Math.cos(th), s = Math.sin(th);
      let r = rf * R, x = x0;
      if (kind === 2 || kind === 1) {
        const fn = sx.noise3(c * R * 1.15, s * R * 1.15, x * 0.06);
        let fur = 1 - Math.abs(fn); fur *= fur;
        r += (fur - 0.55) * 0.12 + sx.noise3(c, s, x * 0.08) * 0.08 * R;
        // bark peeled away in places
        r -= smooth(0.55, 0.75, sx.noise3(c * 2, s * 2, x * 0.15)) * 0.06;
      }
      if (kind === 1 || (kind === 2 && x0 < 0.6)) {
        // jagged splintered rim
        const jag = (sx.noise2(th * 3.0, 1.3) * 0.5 + 0.5) * 0.9 + Math.pow(Math.abs(sx.noise2(th * 9.0, 4.1)), 2) * 1.2;
        x = x0 - jag * (kind === 1 ? 1 : 0.6) * (x0 < 0.6 ? 1 : 0);
      }
      if (kind === 0) { r += sx.noise3(c * 2, s * 2, x * 0.5) * 0.06; }
      if (kind === 3) { x += sx.noise2(th * 2, 7.7) * 0.15; }
      const i = k * row + j;
      pos[i * 3] = x; pos[i * 3 + 1] = s * r; pos[i * 3 + 2] = c * r;
      uv[i * 2] = (j / radial) * uRep; uv[i * 2 + 1] = x / 2.5;
      let cc = [1, 1, 1];
      if (kind === 0) cc = [0.42, 0.25, 0.2];
      else if (kind === 1) cc = [1.25, 0.82, 0.62];
      else if (kind === 3) cc = [0.8, 0.6, 0.5];
      const under = smooth(0.2, -0.6, s); // darker underneath
      col[i * 3] = cc[0] * (1 - under * 0.5); col[i * 3 + 1] = cc[1] * (1 - under * 0.5); col[i * 3 + 2] = cc[2] * (1 - under * 0.5);
    }
  }
  const idx = [];
  for (let k = 0; k < P - 1; k++) for (let j = 0; j < radial; j++) {
    const a = k * row + j, b = a + 1, c = a + row, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let k = 0; k < P; k++) {
    const a = k * row, b = a + radial;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

/** Rounded mossy boulder. */
export function rockGeometry(seed = 3, detail = 3) {
  const sx = new Simplex(seed);
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = 1 + sx.noise3(v.x * 1.2, v.y * 1.2, v.z * 1.2) * 0.22 + sx.noise3(v.x * 3, v.y * 3, v.z * 3) * 0.07;
    v.multiplyScalar(d);
    v.y = v.y > 0 ? v.y * 0.75 : v.y * 0.5;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.5 + p.getZ(i) * 0.2, p.getY(i) * 0.5);
  return g;
}

/**
 * Ground: polar grid, dense near the centre. Vertex colour rgb = tint, a = moss amount.
 */
export function groundGeometry(heightFn, colorFn, { radius = 320, rings = 150, seg = 220 } = {}) {
  const pos = [], col = [], idx = [];
  pos.push(0, heightFn(0, 0), 0);
  const c0 = colorFn(0, 0); col.push(c0[0], c0[1], c0[2], c0[3]);
  for (let i = 1; i <= rings; i++) {
    const t = i / rings;
    const r = radius * (0.35 * t + 0.65 * t * t * t) + 0.0;
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      pos.push(x, heightFn(x, z), z);
      const c = colorFn(x, z); col.push(c[0], c[1], c[2], c[3]);
    }
  }
  for (let j = 0; j < seg; j++) idx.push(0, 1 + ((j + 1) % seg), 1 + j);
  for (let i = 1; i < rings; i++) {
    const r0 = 1 + (i - 1) * seg, r1 = 1 + i * seg;
    for (let j = 0; j < seg; j++) {
      const j1 = (j + 1) % seg;
      idx.push(r0 + j, r0 + j1, r1 + j1, r0 + j, r1 + j1, r1 + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const uv = [];
  for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] / 3.2, pos[i + 2] / 3.2);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
