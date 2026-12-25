import * as THREE from 'three';
import { gunzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { loadBytes, loadTextures } from '../../core/assets.js';
import lightUrl from '../../assets/deep/light.webp?url';
import sandUrl from '../../assets/deep/sand.webp?url';
import stoneUrl from '../../assets/deep/stone.webp?url';
import reefUrl from '../../assets/deep/reef.webp?url';
import reefNUrl from '../../assets/deep/reef_n.webp?url';
import detailUrl from '../../assets/deep/detail.webp?url';
import laceUrl from '../../assets/deep/lace.webp?url';
import whaleUrl from '../../assets/deep/whale.webp?url';
import whaleNUrl from '../../assets/deep/whale_n.webp?url';
import beastUrl from '../../assets/deep/beast.webp?url';
import beastNUrl from '../../assets/deep/beast_n.webp?url';
import hideUrl from '../../assets/deep/hide.webp?url';
import irisUrl from '../../assets/deep/iris.webp?url';
import reliefUrl from '../../assets/deep/beast.bin?url';
import meshUrl from '../../assets/deep/meshes.bin?url';

/** Everything baked offline for this floor (scripts/bake/deep). */
export async function loadDeep() {
  const data = { srgb: false, repeat: true };
  const [tex, bytes, beast] = await Promise.all([
    loadTextures({
      light: [lightUrl, data], sand: [sandUrl, data], stone: [stoneUrl, data], reef: [reefUrl, { repeat: true }], reefN: [reefNUrl, data], detail: [detailUrl, data],
      lace: [laceUrl, { srgb: false }], whale: [whaleUrl, {}], whaleN: [whaleNUrl, { srgb: false }],
      beast: [beastUrl, {}], beastN: [beastNUrl, { srgb: false }], hide: [hideUrl, data], iris: [irisUrl, { ...data, flipY: false }],
    }),
    loadBytes(meshUrl), loadBytes(reliefUrl),
  ]);
  return { tex, geo: unpack(gunzipSync(new Uint8Array(bytes))), relief: unpackRelief(gunzipSync(new Uint8Array(beast))) };
}

/** Heights and barnacles from scripts/bake/deep/leviathan.py: metres on a grid, and [back, up, radius] each. */
function unpackRelief(raw) {
  const len = new DataView(raw.buffer, raw.byteOffset).getUint32(0, true), { w, h, sx, sy, lo, range, shells: n } = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + len)));
  const data = new Float32Array(w * h), a = raw.subarray(4 + len), b = a.subarray(w * h), s = new DataView(raw.buffer, raw.byteOffset + 4 + len + 2 * w * h);
  for (let i = 0, q = 0; i < w * h; i++) { const z = a[i] | (b[i] << 8); q = (q + ((z >> 1) ^ -(z & 1))) & 65535; data[i] = lo + q / 65535 * range; }
  return { w, h, sx, sy, data, shells: Array.from({ length: n }, (_, i) => [sx, sy, 0.25].map((k, j) => s.getUint16((j * n + i) * 2, true) / 65535 * k)) };
}

/**
 * Meshes written by scripts/bake/deep/geo.py: a JSON header, then byte planes per mesh.
 * Attribute `aM` holds (share of open water seen, tip, variation, polyps or hollow).
 */
function unpack(raw) {
  const len = new DataView(raw.buffer, raw.byteOffset).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + len)));
  const out = {};
  let o = 4 + len;
  const plane = (n) => raw.subarray(o, o += n);
  for (const { n, v, f, lo, s, uv: hasUv } of head) {
    const pos = new Float32Array(v * 3), nor = new Float32Array(v * 3), mask = new Uint8Array(v * 4);
    const wide = (dst, size, k, from, range) => {
      const a = plane(v), b = plane(v);
      for (let i = 0, q = 0; i < v; i++) { const z = a[i] | (b[i] << 8); q = (q + ((z >> 1) ^ -(z & 1))) & 65535; dst[i * size + k] = from + q / 65535 * range; }
    };
    for (let k = 0; k < 3; k++) wide(pos, 3, k, lo[k], s[k]);
    const uv = hasUv && new Float32Array(v * 2);
    if (uv) for (let k = 0; k < 2; k++) wide(uv, 2, k, 0, 1);
    const a = plane(v), b = plane(v);
    let x = 0, z = 0;
    for (let i = 0; i < v; i++) {
      x = (x + a[i]) << 24 >> 24; z = (z + b[i]) << 24 >> 24;
      let nx = x / 127, nz = z / 127;
      const ny = 1 - Math.abs(nx) - Math.abs(nz);
      if (ny < 0) { const t = (1 - Math.abs(nz)) * (nx < 0 ? -1 : 1); nz = (1 - Math.abs(nx)) * (nz < 0 ? -1 : 1); nx = t; }
      const l = Math.hypot(nx, ny, nz) || 1;
      nor[i * 3] = nx / l; nor[i * 3 + 1] = ny / l; nor[i * 3 + 2] = nz / l;
    }
    for (let k = 0; k < 4; k++) { const p = plane(v); let q = 0; for (let i = 0; i < v; i++) { q = (q + p[i]) & 255; mask[i * 4 + k] = q; } }
    const il = plane(f * 3), ih = plane(f * 3), idx = v < 65536 ? new Uint16Array(f * 3) : new Uint32Array(f * 3);
    for (let i = 0, top = 0; i < idx.length; i++) { const c = top - (il[i] | (ih[i] << 8)); idx[i] = c; if (c === top) top++; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aM', new THREE.BufferAttribute(mask, 4, true));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    out[n] = g;
  }
  return out;
}
