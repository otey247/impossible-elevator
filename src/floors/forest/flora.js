import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Simplex, mulberry32 } from '../../core/noise.js';
import { Build, bend } from './build.js';
import { weldSeam } from './trees.js';
import { UNDER } from './atlas.js';

const TAU = Math.PI * 2;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/**
 * A crown of arching fronds, about a metre long. `kind`: 'sword' (evergreen, a skirt of last year's brown
 * fronds below) or 'lady' (pale, lacy, upright). Fewer fronds and segments make the distant versions.
 */
export function fernGeometry({ fronds = 20, segs = 6, kind = 'sword', seed = 1, fold = 0.35, wide = 1 } = {}) {
  const rnd = mulberry32(seed), b = new Build({ sway: true }), lady = kind === 'lady';
  for (let f = 0; f < fronds; f++) {
    const ring = f / fronds, az = f * 2.39996 + rnd() * 0.4;
    const dead = !lady && f < fronds * 0.14, cell = lady ? UNDER.lady : dead ? UNDER.swordDead : rnd() < 0.62 ? UNDER.sword : UNDER.swordB;
    // young fronds stand in the middle, old ones lie out to the sides
    const elev = dead ? 0.15 + rnd() * 0.25 : (lady ? 0.75 : 0.5) + ring * (lady ? 0.65 : 0.85) + (rnd() - 0.5) * 0.25, L = (lady ? 0.75 : 0.85) * (0.72 + rnd() * 0.45) * (dead ? 0.85 : 1);
    const droop = (dead ? 1.0 : lady ? 0.8 : 1.35) * (0.75 + rnd() * 0.5), yaw = (rnd() - 0.5) * 0.7;
    const pts = [V(Math.cos(az) * 0.035, 0, Math.sin(az) * 0.035)], sides = [], p = pts[0].clone();
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, a = elev - droop * Math.pow(t, 1.4), h = az + yaw * t * t, d = V(Math.cos(h) * Math.cos(a), Math.sin(a), Math.sin(h) * Math.cos(a));
      sides.push(new THREE.Vector3().crossVectors(d, UP).normalize().applyAxisAngle(d, (rnd() - 0.5) * 0.25 + yaw * 0.5 * t));
      if (s < segs) { p.addScaledVector(d, L / segs); pts.push(p.clone()); }
    }
    const k = (dead ? 0.7 : 0.78 + ring * 0.3) * (0.88 + rnd() * 0.24);
    const c = [cell[0] + (cell[4] - cell[0]) * (1 - wide), cell[1], cell[2], cell[3], cell[4], cell[5]];
    b.card(UNDER, c, pts, sides, L / 1000, { col: [k * 0.42, k * 0.44, k * 0.42], tip: [k * 1.1, k * 1.08, k], fold, sway: [0, 1], ph: rnd(), up: 0.45 });
  }
  return b.geometry();
}

/** A patch of redwood sorrel: trefoils on short stalks at different heights, tilted every way. */
export function sorrelGeometry({ leaves = 11, radius = 0.32, size = 0.085, seed = 1 } = {}) {
  const rnd = mulberry32(seed), b = new Build({ sway: true });
  for (let i = 0; i < leaves; i++) {
    const r = Math.sqrt((i + 0.5) / leaves) * radius, a = i * 2.39996 + rnd() * 0.8, h = 0.035 + rnd() * 0.10, s = size * (0.65 + rnd() * 0.75);
    const cell = [UNDER.sorrelA, UNDER.sorrelA, UNDER.sorrelB, UNDER.sorrelC][Math.floor(rnd() * 4)], ya = rnd() * TAU, tilt = (rnd() - 0.5) * 0.9;
    const t = V(Math.cos(ya), Math.sin(tilt) * 0.8, Math.sin(ya)).normalize(), c = V(Math.cos(a) * r, h, Math.sin(a) * r), side = new THREE.Vector3().crossVectors(t, UP).normalize(); side.y += (rnd() - 0.5) * 0.7; side.normalize();
    const k = 0.72 + rnd() * 0.4 + h * 2;
    b.card(UNDER, cell, [c.clone().addScaledVector(t, -s / 2), c.clone().addScaledVector(t, s / 2)], [side], s / 238, { col: [k, k, k], sway: [0.4 + h * 3, 0.4 + h * 3], ph: rnd(), up: 0.8 });
  }
  return b.geometry();
}

/** Evergreen huckleberry, a metre or so across: wiry stems with flat leafy twigs in every direction. */
export function huckleberryGeometry({ twigs = 26, seed = 1, segs = 2 } = {}) {
  const rnd = mulberry32(seed), b = new Build({ sway: true });
  for (let i = 0; i < twigs; i++) {
    const az = i * 2.39996 + rnd(), f = (i + 0.5) / twigs, h = 0.05 + 0.62 * f, r = 0.10 + 0.22 * Math.sin(Math.PI * Math.min(1, f + 0.15)) * rnd(), el = 0.35 + f * 0.75 + (rnd() - 0.5) * 0.5;
    const d = V(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)), p = V(Math.cos(az) * r, h, Math.sin(az) * r), L = 0.42 + rnd() * 0.3;
    const side = new THREE.Vector3().crossVectors(d, UP).normalize().applyAxisAngle(d, (rnd() - 0.5) * 1.2), pts = [];
    for (let s = 0; s <= segs; s++) { const t = s / segs; pts.push(p.clone().addScaledVector(d, L * t).add(V(0, -0.16 * L * t * t, 0))); }
    const k = 0.55 + 0.5 * f + rnd() * 0.15;
    b.card(UNDER, i % 2 ? UNDER.huckA : UNDER.huckB, pts, [side], L / 505, { col: [k * 0.7, k * 0.7, k * 0.7], tip: [k * 1.15, k * 1.1, k], fold: 0.18, sway: [0.1 + f * 0.3, 0.8], ph: rnd(), up: 0.5 });
  }
  return b.geometry();
}

/** A few dead leaves and shed sprays lying just proud of the ground. */
export function litterGeometry(seed = 1) {
  const rnd = mulberry32(seed), b = new Build({ sway: true });
  for (let i = 0; i < 7; i++) {
    const a = rnd() * TAU, r = Math.sqrt(rnd()) * 0.5, y = rnd() * TAU, s = 0.06 + rnd() * 0.05, t = V(Math.cos(y), (rnd() - 0.5) * 0.5, Math.sin(y)).normalize(), c = V(Math.cos(a) * r, 0.018 + rnd() * 0.012, Math.sin(a) * r);
    const side = new THREE.Vector3().crossVectors(t, UP).normalize(), k = 0.7 + rnd() * 0.7;
    b.card(UNDER, UNDER.leaf, [c.clone().addScaledVector(t, -s / 2), c.clone().add(V(0, 0.012 * rnd(), 0)), c.clone().addScaledVector(t, s / 2)], [side], s / 238, { col: [k, k * (0.8 + rnd() * 0.45), k * 0.8], up: 0.6 });
  }
  const y = rnd() * TAU, d = V(Math.cos(y), 0, Math.sin(y)), L = 0.45 + rnd() * 0.25; // a fallen frond
  b.card(UNDER, UNDER.swordDead, [V(0, 0.02, 0), d.clone().multiplyScalar(L / 2).add(V(0, 0.05, 0)), d.clone().multiplyScalar(L).add(V(0, 0.015, 0))], [new THREE.Vector3().crossVectors(d, UP)], L / 1000, { col: [0.75, 0.72, 0.7], up: 0.6 });
  return b.geometry();
}

/** A storm-felled bough, about 1 unit long: crooked, forked, snapped at the thick end. */
export function stickGeometry(seed = 1) {
  const rnd = mulberry32(seed), b = new Build({ alpha: true }), j = (k) => (rnd() - 0.5) * k;
  const main = bend(V(0, 0.03, 0), V(0.5, 0.06 + rnd() * 0.05, j(0.3)), V(1, 0.02, j(0.35)), 6); for (const p of main) p.add(V(0, j(0.02), j(0.03)));
  b.tube(main, 0.030, 0.007, { sides: 6, col: [0.75, 0.72, 0.7], moss: 0.75, grain: 3, top: 0.7 });
  for (let i = 1; i < 6; i++) if (rnd() < 0.62) { const p = main[i], sd = rnd() < 0.5 ? -1 : 1, l = 0.12 + rnd() * 0.25; b.tube(bend(p, p.clone().add(V(l * 0.6, l * 0.3 * rnd(), sd * l * 0.4)), p.clone().add(V(l, l * (rnd() * 0.5 - 0.05), sd * l)), 2), 0.011, 0.003, { sides: 4, col: [0.7, 0.68, 0.66], moss: 0.5, grain: 3 }); }
  return b.geometry();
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
  const cap = new THREE.LatheGeometry(prof.reverse(), 9);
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
    const c = r > 0.93 ? [0.50, 0.42, 0.29] : [0.17 + band * 0.12, 0.095 + band * 0.075, 0.045 + band * 0.035];
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

/**
 * Huge fallen nurse log along +x (axis at y=0, z=0), hollow broken end at x=0.
 */
export function logGeometry({ L = 32, R = 1.4, seed = 5, radial = 64, segs = 72 }) {
  const sx = new Simplex(seed);
  const rnd = mulberry32(seed);
  const prof = [];
  // [x, rFactor, kind] kind: 0 inner, 1 rim, 2 outer, 3 far cap
  prof.push([3.2, 0.02, 0], [3.0, 0.45, 0], [2.0, 0.6, 0], [1.0, 0.66, 0], [0.25, 0.7, 0], [-0.08, 0.8, 1], [-0.12, 0.9, 1], [0.0, 0.99, 1]);
  for (let i = 0; i <= segs; i++) { const t = i / segs; prof.push([0.15 + t * (L - 0.15), 1 - 0.18 * t, 2]); }
  prof.push([L + 0.05, 0.75, 3], [L + 0.12, 0.35, 3], [L + 0.1, 0.02, 3]);
  const P = prof.length, row = radial + 1;
  const pos = new Float32Array(P * row * 3), uv = new Float32Array(P * row * 2), col = new Float32Array(P * row * 4);
  const uRep = Math.max(1, Math.round((TAU * R) / 2));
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
        const jag = (sx.noise2(th * 3.0, 1.3) * 0.5 + 0.5) * 0.45 + Math.pow(Math.abs(sx.noise2(th * 11.0, 4.1)), 1.5) * 1.0;
        x = x0 - jag * (kind === 1 ? 1 : 0.6) * (x0 < 0.6 ? 1 : 0);
      }
      if (kind === 0) { r += sx.noise3(c * 2, s * 2, x * 0.5) * 0.06; }
      if (kind === 3) { x += sx.noise2(th * 2, 7.7) * 0.15; }
      const i = k * row + j;
      pos[i * 3] = x; pos[i * 3 + 1] = s * r; pos[i * 3 + 2] = c * r;
      uv[i * 2] = (j / radial) * uRep; uv[i * 2 + 1] = x / 4;
      let cc = [1, 1, 1];
      if (kind === 0) cc = [0.42, 0.25, 0.2];
      else if (kind === 1) cc = [1.25, 0.82, 0.62];
      else if (kind === 3) cc = [0.8, 0.6, 0.5];
      const under = 1 - 0.5 * smooth(0.2, -0.6, s), o = i * 4; // darker underneath, moss along the top
      col[o] = cc[0] * under; col[o + 1] = cc[1] * under; col[o + 2] = cc[2] * under;
      col[o + 3] = kind === 2 ? smooth(-0.35, 0.75, s + 0.45 * sx.noise3(c * 1.5, s * 1.5, x * 0.35)) * 1.25 * smooth(0.1, 1.4, x0) : 0;
    }
  }
  const idx = [];
  for (let k = 0; k < P - 1; k++) for (let j = 0; j < radial; j++) {
    const a = k * row + j, b = a + 1, c = a + row, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  weldSeam(g, P - 1, row);
  return g;
}

/** Rounded boulder, smooth shaded. */
export function rockGeometry(seed = 3, detail = 4) {
  const sx = new Simplex(seed), ico = new THREE.IcosahedronGeometry(1, detail);
  ico.deleteAttribute('uv'); ico.deleteAttribute('normal');
  const g = mergeVertices(ico), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + sx.noise3(v.x * 1.2, v.y * 1.2, v.z * 1.2) * 0.24 + sx.noise3(v.x * 3, v.y * 3, v.z * 3) * 0.08 + sx.noise3(v.x * 7, v.y * 7, v.z * 7) * 0.02);
    p.setXYZ(i, v.x, v.y * (v.y > 0 ? 0.75 : 0.5), v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Ground: polar grid, dense near the centre. Vertex colour rgb = tint, a = moss amount.
 */
export function groundGeometry(heightFn, colorFn, { radius = 320, rings = 150, seg = 220, near = 0.35 } = {}) {
  const pos = [], col = [], idx = [];
  pos.push(0, heightFn(0, 0), 0);
  const c0 = colorFn(0, 0); col.push(c0[0], c0[1], c0[2], c0[3]);
  for (let i = 1; i <= rings; i++) {
    const t = i / rings;
    const r = radius * (near * t + (1 - near) * t * t * t);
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
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
