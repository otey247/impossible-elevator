// dev-only texture preview (not part of the build)
import * as T from './textures.js';
const q = new URLSearchParams(location.search);
const which = (q.get('t') || 'bark').split(',');
const out = {};
function toURL(tex, alpha) {
  const img = tex.image;
  if (img instanceof HTMLCanvasElement) return img.toDataURL();
  const { width: w, height: h, data } = img;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); const id = x.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
    const s = ((h - 1 - y) * w + i) * 4, d = (y * w + i) * 4;
    if (alpha) { id.data[d] = id.data[d + 1] = id.data[d + 2] = data[s + 3]; }
    else { id.data[d] = data[s]; id.data[d + 1] = data[s + 1]; id.data[d + 2] = data[s + 2]; }
    id.data[d + 3] = 255;
  }
  x.putImageData(id, 0, 0); return c.toDataURL();
}
const t0 = performance.now();
for (const k of which) {
  const t1 = performance.now();
  let r;
  if (k === 'bark') r = T.barkTextures();
  else if (k === 'ground') r = T.groundTextures();
  else if (k === 'moss') r = T.mossTextures();
  else if (k === 'fern') r = T.fernAtlas();
  else if (k === 'sorrel') r = { map: T.sorrelTex() };
  else if (k === 'spray') r = { map: T.sprayAtlas() };
  out[k + '_ms'] = Math.round(performance.now() - t1);
  for (const [n, tex] of Object.entries(r)) {
    if (!tex || !tex.image) continue;
    out[`${k}_${n}`] = toURL(tex, false);
    if (n === 'map' && !(tex.image instanceof HTMLCanvasElement)) out[`${k}_${n}_a`] = toURL(tex, true);
  }
}
out.total = Math.round(performance.now() - t0);
window.__tex = out;
