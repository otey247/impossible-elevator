import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/* Small toolkit shared by the lobby modules: matrix shorthands, a geometry batcher that
   merges everything static into one draw call per material, and canvas helpers. */

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

/** Matrix from position / euler rotation / scale. */
export function M(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

/**
 * Collects geometry per material key and merges it into single meshes.
 * uv: 'keep' | 'world' (box projection per triangle, in metres * scale) .
 */
export class Batch {
  constructor() { this.parts = new Map(); }

  add(key, geo, matrix = null, { uv = 'keep', uvScale = 1, uvOffset = null } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.morphAttributes = {};
    if (matrix) g.applyMatrix4(matrix);
    if (uv === 'world') worldUV(g, uvScale, uvOffset);
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(g);
    return this;
  }

  /** Build meshes. materials: { key: Material }. Returns { key: Mesh }. */
  build(materials, parent, { cast = true, receive = true } = {}) {
    const out = {};
    for (const [key, list] of this.parts) {
      const mat = materials[key];
      if (!mat) { console.warn('lobby batch: no material for', key); continue; }
      const geo = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `batch-${key}`;
      mesh.castShadow = cast && !mat.transparent;
      mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      if (parent) parent.add(mesh);
      out[key] = mesh;
    }
    this.parts.clear();
    return out;
  }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();
/** Planar box projection of UVs chosen per triangle from its face normal (world metres). */
export function worldUV(g, scale = 1, offset = null) {
  const pos = g.attributes.position, uv = g.attributes.uv;
  const ox = offset ? offset.x : 0, oy = offset ? offset.y : 0;
  for (let i = 0; i < pos.count; i += 3) {
    _a.fromBufferAttribute(pos, i); _b.fromBufferAttribute(pos, i + 1); _c.fromBufferAttribute(pos, i + 2);
    _n.subVectors(_c, _b).cross(_b.clone().sub(_a)).normalize();
    const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
    for (let k = 0; k < 3; k++) {
      const v = k === 0 ? _a : k === 1 ? _b : _c;
      let u, w;
      if (ay >= ax && ay >= az) { u = v.x; w = v.z; }
      else if (ax >= az) { u = v.z; w = v.y; }
      else { u = v.x; w = v.y; }
      uv.setXY(i + k, u * scale + ox, w * scale + oy);
    }
  }
  uv.needsUpdate = true;
}

/** Fluted column shaft: radius r, height h, flutes n, flute depth d. Centred on the y axis, base at y=0. */
export function flutedShaft(r, h, n = 20, d = 0.025, rings = 1, segsPerFlute = 6) {
  const seg = n * segsPerFlute;
  const g = new THREE.CylinderGeometry(r, r, h, seg, rings, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const f = Math.abs(Math.sin(a * n / 2));      // 0 at the ribs, 1 in the flute centre
    const k = 1 - d / r * Math.pow(f, 0.6);
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  g.translate(0, h / 2, 0);
  g.computeVertexNormals();
  return g;
}

/** Stepped (ziggurat) profile extruded: returns a Shape for a stepped deco crest. */
export function steppedShape(w, h, steps = 3, inset = 0.12) {
  const s = new THREE.Shape();
  const sh = h / steps;
  s.moveTo(-w / 2, 0);
  let x = w / 2;
  s.lineTo(x, 0);
  for (let i = 0; i < steps; i++) {
    s.lineTo(x, (i + 1) * sh);
    if (i < steps - 1) { x -= inset; s.lineTo(x, (i + 1) * sh); }
  }
  s.lineTo(-x, steps * sh);
  for (let i = steps - 1; i >= 0; i--) {
    s.lineTo(-x, i * sh);
    if (i > 0) { x += inset; s.lineTo(-x, i * sh); }
  }
  s.closePath();
  return s;
}

/** Half-disc fan of rays as thin boxes, lying in the XY plane, origin at the hub. */
export function rays(batch, key, matrix, { n = 9, r0 = 0.05, r1 = 0.4, w = 0.012, d = 0.01, a0 = 0, a1 = Math.PI, taper = false } = {}) {
  for (let i = 0; i < n; i++) {
    const a = a0 + (a1 - a0) * (n === 1 ? 0.5 : i / (n - 1));
    const len = r1 - r0;
    const box = new THREE.BoxGeometry(len, w, d);
    if (taper) {
      const p = box.attributes.position;
      for (let k = 0; k < p.count; k++) if (p.getX(k) > 0) p.setY(k, p.getY(k) * 0.35);
    }
    const m = new THREE.Matrix4().multiplyMatrices(matrix, M(Math.cos(a) * (r0 + len / 2), Math.sin(a) * (r0 + len / 2), 0, 0, 0, a));
    batch.add(key, box, m);
  }
}

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function tex(c, { srgb = true, repeat = null, aniso = 8, clamp = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.needsUpdate = true;
  return t;
}

/** Cheap value noise for canvas work (tileable on a period). */
export function makeValueNoise(seed = 1) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const P = 256, tbl = new Float32Array(P * P);
  for (let i = 0; i < P * P; i++) tbl[i] = rnd();
  const sm = (t) => t * t * (3 - 2 * t);
  function n2(x, y, period = P) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const x0 = ((xi % period) + period) % period, y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
    const a = tbl[y0 * P + x0], b = tbl[y0 * P + x1], c = tbl[y1 * P + x0], d = tbl[y1 * P + x1];
    const u = sm(xf), v = sm(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, oct = 4, period = P) {
    let a = 0.5, f = 1, s2 = 0, n = 0;
    for (let i = 0; i < oct; i++) { s2 += a * n2(x * f, y * f, period * f); n += a; a *= 0.5; f *= 2; }
    return s2 / n;
  }
  return { n2, fbm, rnd };
}

/** Linear-space colour helper from sRGB hex. */
export function lin(hex) { return new THREE.Color(hex); }
