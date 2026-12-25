import * as THREE from 'three';
import { unzlibSync } from 'three/examples/jsm/libs/fflate.module.js';
import { loadTexture, loadBytes } from '../../core/assets.js';
import { FIELD, MOON } from './layout.js';
import fieldUrl from '../../assets/polar/field.bin?url';
import shipUrl from '../../assets/polar/ship.bin?url';
import shipLightUrl from '../../assets/polar/shiplight.webp?url';
import snowUrl from '../../assets/polar/snow.webp?url';
import iceUrl from '../../assets/polar/ice.webp?url';
import woodUrl from '../../assets/polar/wood.webp?url';
import mountainsUrl from '../../assets/polar/mountains.webp?url';
import mountainsBin from '../../assets/polar/mountains.bin?url';
import bergsUrl from '../../assets/polar/bergs.webp?url';
import copperUrl from '../../assets/polar/copper.webp?url';

/* Everything the bakes in scripts/bake/polar produced, unpacked. */

/** Three grey planes stacked in one picture become the R, G and B of a tiling texture. */
async function planes(url, aniso) {
  const img = new Image(); img.src = url; await img.decode();
  const w = img.width, h = img.height / 3, c = new OffscreenCanvas(w, img.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, img.height).data, out = new Uint8Array(w * h * 4), n = w * h * 4;
  for (let i = 0; i < n; i += 4) { out[i] = d[i]; out[i + 1] = d[i + n]; out[i + 2] = d[i + 2 * n]; out[i + 3] = 255; }
  const t = new THREE.DataTexture(out, w, h);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}

const inflate = async (url) => unzlibSync(new Uint8Array(await loadBytes(url)));

/** Snow depth (metres, negative over bare ice), its slope and what the low moon reaches. */
function surveyField(raw) {
  const n = FIELD.n, H = new Float32Array(n * n), q = new Int32Array(n * n), N = n * n;
  for (let z = 0, i = 0; z < n; z++) {
    let row = 0; // stored as differences along x of differences along z
    for (let x = 0; x < n; x++, i++) {
      row += ((raw[i] | (raw[i + N] << 8)) << 16) >> 16;
      q[i] = row + (z ? q[i - n] : 0); H[i] = q[i] * 0.005 - 0.5;
    }
  }
  const step = FIELD.size / (n - 1), px = new Uint8Array(N * 4), up = (i) => (H[i] > 0 ? H[i] : 0);
  // toward the moon: how far does the ground ahead rise above this spot?
  const ml = Math.hypot(MOON[0], MOON[2]), mx = MOON[0] / ml, mz = MOON[2] / ml, tan = MOON[1] / ml, reach = [];
  for (let k = 1; k <= 22; k++) { const r = k < 8 ? k : k * k / 8; reach.push([Math.round(mx * r), Math.round(mz * r), r * step]); }
  for (let z = 0, i = 0; z < n; z++) for (let x = 0; x < n; x++, i++) {
    const a = up(i), l = x ? up(i - 1) : a, r = x < n - 1 ? up(i + 1) : a, u = z ? up(i - n) : a, d = z < n - 1 ? up(i + n) : a;
    let worst = -9;
    for (const [ox, oz, dist] of reach) {
      const X = x + ox, Z = z + oz; if (X < 0 || Z < 0 || X >= n || Z >= n) break;
      const s = (up(Z * n + X) - a) / dist; if (s > worst) worst = s;
    }
    const lit = Math.min(1, Math.max(0, (tan + 0.07 - worst) / 0.15)), o = i * 4;
    px[o] = 127.5 + Math.max(-1, Math.min(1, (r - l) / (2 * step) / 1.5)) * 127.5;
    px[o + 1] = 127.5 + Math.max(-1, Math.min(1, (d - u) / (2 * step) / 1.5)) * 127.5;
    px[o + 2] = lit * lit * (3 - 2 * lit) * 255;
    px[o + 3] = Math.max(0, Math.min(255, 127.5 + H[i] / 0.2 * 127.5));
  }
  const tex = new THREE.DataTexture(px, n, n);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const depth = (x, z) => {
    const fx = ((x - FIELD.x) / FIELD.size + 0.5) * (n - 1), fz = ((z - FIELD.z) / FIELD.size + 0.5) * (n - 1);
    if (fx < 0 || fz < 0 || fx >= n - 1 || fz >= n - 1) return 0.15;
    const x0 = fx | 0, z0 = fz | 0, tx = fx - x0, tz = fz - z0, i = z0 * n + x0;
    return (H[i] + (H[i + 1] - H[i]) * tx) * (1 - tz) + (H[i + n] + (H[i + n + 1] - H[i + n]) * tx) * tz;
  };
  return { H, tex, depth, n, step };
}

/** Undo the delta coding of ship_bake.py: low bytes, then high bytes. */
function reader(bytes) {
  let o = 0;
  const head = (k) => { const v = new Int32Array(bytes.slice(0, k * 4).buffer); o = k * 4; return v; };
  const s16 = (n, out = new Int32Array(n), st = 1, at = 0) => { let v = 0; for (let i = 0; i < n; i++) { v = ((v + (bytes[o + i] | (bytes[o + n + i] << 8))) << 16) >> 16; out[i * st + at] = v; } o += 2 * n; return out; };
  const s8 = (n) => { const out = new Uint8Array(n); let v = 0; for (let i = 0; i < n; i++) { v = (v + bytes[o + i]) & 255; out[i] = v; } o += n; return out; };
  return { head, s16, s8 };
}
function unpackShip(bytes) {
  const r = reader(bytes), [nv, nf, nr, ni, nl] = r.head(5);
  const position = new Int16Array(nv * 4), normal = new Int8Array(nv * 4), uv = new Int16Array(nv * 2), light = new Uint8Array(nv * 4);
  for (let k = 0; k < 3; k++) r.s16(nv, position, 4, k);
  const a = r.s8(nv), b = r.s8(nv);
  for (let i = 0; i < nv; i++) { // unfold the octahedron
    let x = (a[i] << 24 >> 24) / 127, y = (b[i] << 24 >> 24) / 127; const z = 1 - Math.abs(x) - Math.abs(y);
    if (z < 0) { const t = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = t; }
    const l = 127 / Math.hypot(x, y, z); normal[i * 4] = x * l; normal[i * 4 + 1] = y * l; normal[i * 4 + 2] = z * l;
  }
  r.s16(nv, uv, 2, 0); r.s16(nv, uv, 2, 1);
  [2, 0, 1].forEach((k) => { const c = r.s8(nv); for (let i = 0; i < nv; i++) light[i * 4 + k] = c[i]; }); // lantern, sky, material
  const index = r.s16(nf, new Uint16Array(nf));
  const col = (n, c, small) => { const f = Array.from({ length: c }, () => r.s16(n)); if (small) f.push(r.s8(n)); return Array.from({ length: n }, (_, i) => f.map((x) => x[i] / 1000)); };
  return { position, normal, uv, light, index, ropes: col(nr, 6, true), icicles: col(ni, 5), lamps: col(nl, 4) };
}

export async function loadPolar({ quality, renderer }) {
  const aniso = Math.min(quality === 'high' ? 8 : 4, renderer.capabilities.getMaxAnisotropy());
  const plain = { srgb: false, flipY: false, aniso: 4 };
  const [field, ship, shipLight, snow, ice, wood, mountains, layers, bergs, copper] = await Promise.all([
    inflate(fieldUrl).then(surveyField), inflate(shipUrl).then(unpackShip), loadTexture(shipLightUrl, plain), planes(snowUrl, aniso), planes(iceUrl, aniso), planes(woodUrl, aniso),
    loadTexture(mountainsUrl, plain), loadBytes(mountainsBin), loadTexture(bergsUrl, plain), loadTexture(copperUrl, { ...plain, aniso, repeat: true }),
  ]);
  return { field, ship, shipLight, snow, ice, wood, mountains, layers, bergs, copper };
}
