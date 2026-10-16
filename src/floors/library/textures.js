import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';

/* Procedural canvas textures for the Infinite Library. Pixel-heavy work is done in JS on ImageData
   (canvas path rendering is comparatively slow), everything is generated once at build time. */

export const SERIF = 'Georgia, "Times New Roman", "Liberation Serif", serif';

// CPU-backed canvases: reading pixels back never waits on queued GPU work
function cv(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d', { willReadFrequently: true }); return c; }
function tex(c, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

// linear [0,1] -> sRGB byte
const LUT = new Uint8ClampedArray(4097);
for (let i = 0; i <= 4096; i++) LUT[i] = Math.round(Math.pow(i / 4096, 1 / 2.2) * 255);
const g8 = (v) => LUT[Math.max(0, Math.min(4096, (v * 4096) | 0))];

/** Tileable value noise on a lattice of size p (wraps every p units). */
function makeNoise(seed) {
  const rnd = mulberry32(seed);
  const P = 256;
  const h = new Float32Array(P * P);
  for (let i = 0; i < h.length; i++) h[i] = rnd();
  const n = (x, y, p) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x0 = (((xi % p) + p) % p) & 255, y0 = (((yi % p) + p) % p) & 255, x1 = ((x0 + 1) % p) & 255, y1 = ((y0 + 1) % p) & 255;
    const a = h[y0 * P + x0], b = h[y0 * P + x1], c = h[y1 * P + x0], d = h[y1 * P + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const fbm = (x, y, p, oct = 4) => { let s = 0, a = 0.5, f = 1; for (let o = 0; o < oct; o++) { s += a * n(x * f, y * f, p * f); a *= 0.5; f *= 2; } return s / (1 - Math.pow(0.5, oct)); };
  return { n, fbm };
}

/** Tileable low-frequency field evaluated on a coarse grid and bilinearly interpolated. */
function coarse(fn, gw, gh = gw) {
  const G = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) G[j * gw + i] = fn(i / gw, j / gh);
  return (u, v) => {
    const x = u * gw, y = v * gh;
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const x0 = ((xi % gw) + gw) % gw, y0 = ((yi % gh) + gh) % gh, x1 = (x0 + 1) % gw, y1 = (y0 + 1) % gh;
    const a = G[y0 * gw + x0], b = G[y0 * gw + x1], c = G[y1 * gw + x0], d = G[y1 * gw + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

function normalFromHeight(H, w, h, strength) {
  const out = cv(w, h), x = out.getContext('2d');
  const img = x.createImageData(w, h), d = img.data;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const l = H[j * w + ((i - 1 + w) % w)], r = H[j * w + ((i + 1) % w)];
      const u = H[((j - 1 + h) % h) * w + i], dn = H[((j + 1) % h) * w + i];
      const dx = (l - r) * strength, dy = (dn - u) * strength;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const k = (j * w + i) * 4;
      d[k] = (dx / len * 0.5 + 0.5) * 255; d[k + 1] = (dy / len * 0.5 + 0.5) * 255; d[k + 2] = (1 / len * 0.5 + 0.5) * 255; d[k + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return out;
}

/** Walnut: figured grain along v. Returns map + normal + roughness. */
export function walnutTextures({ size = 512, seed = 3, tone = [0.25, 0.125, 0.058], dark = [0.068, 0.033, 0.016] } = {}) {
  const N = makeNoise(seed);
  const c = cv(size), x = c.getContext('2d');
  const img = x.createImageData(size, size), d = img.data;
  const H = new Float32Array(size * size);
  // long, gently flowing grain: low-frequency warp mostly across the board, slow along it
  const W = coarse((u, v) => N.fbm(u * 2, v * 2, 2, 3), 96, 96);
  const F = coarse((u, v) => N.fbm(u * 8, v * 8, 8, 2), 64);
  const FN = coarse((u, v) => N.fbm(u * 60, v * 4, 60, 2), 512, 48);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size;
      const warp = W(u, v) - 0.5;
      // cathedral figure: rings bow a little around the board centre line
      const cath = Math.cos((u - 0.5) * Math.PI * 2) * Math.sin(v * Math.PI * 2) * 0.35;
      const ring = 0.5 + 0.5 * Math.sin((u * 34 + warp * 2.6 + cath) * Math.PI);
      const fine = FN(u, v);
      const fig = F(u, v);
      let t = Math.pow(ring, 1.4) * 0.5 + fine * 0.5;
      t = t * (0.78 + fig * 0.44);
      const pore = ((((i * 73856093) ^ ((j >> 2) * 19349663) ^ ((i >> 1) * 83492791)) >>> 0) % 1000) > 955 ? 0.9 : 1;
      const k = (j * size + i) * 4;
      for (let ch = 0; ch < 3; ch++) d[k + ch] = g8((dark[ch] + (tone[ch] - dark[ch]) * t) * pore);
      d[k + 3] = 255;
      H[j * size + i] = fine * 0.6 + ring * 0.25 + (pore < 1 ? -0.3 : 0);
    }
  }
  x.putImageData(img, 0, 0);
  return { map: tex(c), normalMap: tex(normalFromHeight(H, size, size, 1.6), { srgb: false }), canvas: c };
}

/** A darker/lighter 256 px variant of an existing walnut canvas (cheap: downscale + tint). */
export function walnutVariant(src, { size = 256, shade = 0.6, warm = 0 } = {}) {
  const c = cv(size), x = c.getContext('2d');
  x.drawImage(src, 0, 0, size, size);
  if (shade < 1) { x.fillStyle = `rgba(0,0,0,${1 - shade})`; x.fillRect(0, 0, size, size); }
  else if (shade > 1) { x.globalCompositeOperation = 'lighter'; x.fillStyle = `rgba(90,50,25,${Math.min(1, shade - 1)})`; x.fillRect(0, 0, size, size); x.globalCompositeOperation = 'source-over'; }
  if (warm) { x.fillStyle = `rgba(120,50,10,${warm})`; x.globalCompositeOperation = 'overlay'; x.fillRect(0, 0, size, size); x.globalCompositeOperation = 'source-over'; }
  return { map: tex(c), canvas: c };
}

/** Herringbone walnut parquet (tile = 1.6 m square). */
export function parquetTextures(seed = 5) {
  // true herringbone: planks of 1 x K plank-widths, lattice (1,1), (K,-K); 32 px planks tile 512 px
  const S = 512, w = 32, K = 4;
  const N = makeNoise(seed);
  const rnd = mulberry32(seed);
  const c = cv(S), x = c.getContext('2d');
  const img = x.createImageData(S, S), d = img.data;
  const H = new Float32Array(S * S);
  const tones = [];
  for (let i = 0; i < 64; i++) tones.push(0.72 + rnd() * 0.56);
  const base = [0.33, 0.165, 0.07], dk = [0.11, 0.05, 0.02];
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const px = i / w, py = j / w;
      let fu = 0, fv = 0, id = 0, vert = false, found = false;
      const m0 = Math.floor((px - py) / (2 * K));
      for (let m = m0 - 1; m <= m0 + 1 && !found; m++) {
        const xs = px - m * K, ys = py + m * K;
        let n = Math.floor(ys);
        if (xs - n >= 0 && xs - n < K) { fu = (xs - n) / K; fv = ys - n; id = n * 3 + m * 17; found = true; break; }
        n = Math.floor(xs);
        if (ys - n - 1 >= 0 && ys - n - 1 < K) { fu = (ys - n - 1) / K; fv = xs - n; id = n * 5 + m * 11 + 7; vert = true; found = true; }
      }
      id = ((id % 64) + 64) % 64;
      const g = N.fbm(fu * 3 + id * 1.7, fv * 9 + id * 3.1, 128, 2);
      const ring = 0.5 + 0.5 * Math.sin((fv * 5 + g * 3 + fu * 0.6) * Math.PI);
      const t = (ring * 0.45 + g * 0.55) * tones[id];
      const edge = Math.min(fu, 1 - fu) * K * w < 1.2 || Math.min(fv, 1 - fv) * w < 1.2;
      const k = (j * S + i) * 4;
      for (let ch = 0; ch < 3; ch++) d[k + ch] = g8((dk[ch] + (base[ch] - dk[ch]) * t) * (edge ? 0.4 : 1));
      d[k + 3] = 255;
      H[j * S + i] = edge ? 0 : 0.6 + g * 0.15 + (vert ? 0.02 : 0);
    }
  }
  x.putImageData(img, 0, 0);
  return { map: tex(c), normalMap: tex(normalFromHeight(H, S, S, 2.0), { srgb: false }) };
}

/** Oxblood rug with a deep green and gold border (u along the run, v across 0..1). */
export function rugTexture(seed = 7) {
  const W = 512, Hh = 192;
  const N = makeNoise(seed);
  const c = cv(W, Hh), x = c.getContext('2d');
  const img = x.createImageData(W, Hh), d = img.data;
  const RW = coarse((u, v) => N.fbm(u * 64, v * 16, 64, 2), 256, 64);
  const ox = [0.14, 0.024, 0.02], green = [0.022, 0.075, 0.048], gold = [0.44, 0.29, 0.1], cream = [0.44, 0.37, 0.25];
  const madder = [0.075, 0.013, 0.012], gold2 = [0.3, 0.19, 0.07], cream2 = [0.22, 0.12, 0.07];
  for (let j = 0; j < Hh; j++) {
    const v = j / Hh;
    for (let i = 0; i < W; i++) {
      const u = i / W;
      let col = ox;
      const e = Math.min(v, 1 - v);
      if (e < 0.06) col = green;
      else if (e < 0.075) col = gold;
      else if (e < 0.16) {
        // running border motif
        const m = Math.abs(Math.sin(u * Math.PI * 48)) * 0.5 + Math.abs(Math.cos((e - 0.115) * 70)) * 0.5;
        col = m > 0.72 ? gold : green;
      } else if (e < 0.175) col = cream;
      else {
        // field: a fine diamond trellis in darker madder with small gold-and-green florets
        const fu = u * 10, fv = (v - 0.5) * 7 + 0.5;
        const du = Math.abs(fu - Math.floor(fu) - 0.5), dv = Math.abs(fv - Math.floor(fv) - 0.5);
        const dd = du + dv;
        if (Math.abs(dd - 0.5) < 0.05) col = madder;
        else if (dd < 0.09) col = gold2;
        else if (dd < 0.16) col = green;
        else if (dd > 0.9) col = cream2;
      }
      // abrash: hand-dyed wool drifts in tone along the run
      const abr = 0.9 + 0.1 * Math.sin(u * 7.3 + Math.sin(u * 3.1) * 2.0);
      const wear = (0.82 + RW(u, v) * 0.3) * abr;
      const pile = 0.92 + (((i * 73856093) ^ (j * 19349663)) & 1023) / 1023 * 0.14;
      const k = (j * W + i) * 4;
      for (let ch = 0; ch < 3; ch++) d[k + ch] = g8(col[ch] * wear * pile);
      d[k + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  const t = tex(c);
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Carved fascia/frieze: dark walnut with gold-leaf inscriptions in the 25 orthographic symbols. */
export function friezeTexture(src, seed = 9) {
  const W = 2048, Hh = 128;
  const rnd = mulberry32(seed);
  const wal = walnutVariant(src, { shade: 0.62 });
  const c = cv(W, Hh), x = c.getContext('2d');
  for (let i = 0; i < W; i += 256) x.drawImage(wal.canvas, i, 0, 256, Hh);
  x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, 0, W, 10); x.fillRect(0, Hh - 12, W, 12);
  x.fillStyle = '#b8893a'; x.fillRect(0, 12, W, 3); x.fillRect(0, Hh - 16, W, 3);
  const letters = 'abcdefghijlmnopqrstuvxz';
  let line = 'dhcmrlchtdj ';
  while (line.length < 160) {
    const n = 2 + Math.floor(rnd() * 8);
    for (let k = 0; k < n; k++) line += letters[Math.floor(rnd() * letters.length)];
    line += rnd() < 0.1 ? ', ' : rnd() < 0.08 ? '. ' : ' ';
  }
  x.font = `italic 600 54px ${SERIF}`;
  x.textBaseline = 'middle';
  x.fillStyle = 'rgba(20,10,4,0.8)';
  x.fillText(line, 6, Hh / 2 + 3);
  x.fillStyle = '#d9a94e';
  x.fillText(line, 4, Hh / 2);
  return tex(c);
}

/** Coffered ceiling panel (tile = one coffer). */
export function cofferTexture(src) {
  const S = 256;
  const wal = walnutVariant(src, { shade: 0.5 });
  const c = cv(S), x = c.getContext('2d');
  x.drawImage(wal.canvas, 0, 0);
  const g = x.createLinearGradient(0, 0, 0, S);
  x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 26; x.strokeRect(13, 13, S - 26, S - 26);
  x.strokeStyle = 'rgba(190,140,60,0.75)'; x.lineWidth = 3; x.strokeRect(30, 30, S - 60, S - 60);
  x.fillStyle = 'rgba(255,220,160,0.06)'; x.fillRect(32, 32, S - 64, S - 64);
  x.fillStyle = 'rgba(200,150,70,0.8)';
  x.beginPath(); x.arc(S / 2, S / 2, 9, 0, 7); x.fill();
  void g;
  return tex(c);
}

/** Aged plaster / dark wall behind books (very dark). */
export function wallTexture() {
  const S = 256;
  const N = makeNoise(17);
  const c = cv(S), x = c.getContext('2d');
  const img = x.createImageData(S, S), d = img.data;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const t = N.fbm(i / S * 6, j / S * 6, 6, 4);
    const k = (j * S + i) * 4;
    d[k] = 60 + t * 40; d[k + 1] = 40 + t * 28; d[k + 2] = 26 + t * 18; d[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return tex(c);
}

/* ------------------------------------------------------------------ */
/* books                                                               */
/* ------------------------------------------------------------------ */
const LEATHERS = [
  [0.27, 0.045, 0.035], [0.2, 0.03, 0.028], [0.32, 0.075, 0.045],      // oxbloods
  [0.035, 0.12, 0.07], [0.03, 0.085, 0.055], [0.065, 0.15, 0.095],     // deep greens
  [0.045, 0.06, 0.13], [0.035, 0.045, 0.085],                          // navy
  [0.28, 0.18, 0.1], [0.33, 0.235, 0.14], [0.22, 0.125, 0.07],        // tans and browns
  [0.045, 0.038, 0.034], [0.12, 0.075, 0.045], [0.16, 0.09, 0.05],     // black, dark browns
  [0.09, 0.055, 0.035], [0.19, 0.11, 0.06],                            // more old calf
  [0.44, 0.36, 0.24],                                                  // vellum
  [0.29, 0.21, 0.09],                                                  // ochre
];

/**
 * Spine atlas: COLS x ROWS cells, each a complete spine design (albedo in the map; a gold-leaf mask
 * in a second texture drives metalness/roughness in the book shader).
 */
export function spineAtlas({ cols = 16, rows = 4, cw = 64, ch = 256, seed = 21 } = {}) {
  const rnd = mulberry32(seed);
  const k = ch / 448, kw = cw / 96;
  const N = makeNoise(seed);
  const W = cols * cw, Hh = rows * ch;
  const c = cv(W, Hh), x = c.getContext('2d');
  const m = cv(W, Hh), mx = m.getContext('2d');
  mx.fillStyle = '#000'; mx.fillRect(0, 0, W, Hh);
  const designs = [];
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
    const x0 = q * cw, y0 = r * ch;
    const L = LEATHERS[Math.floor(rnd() * LEATHERS.length)];
    const vellum = L[0] > 0.42;
    const cloth = !vellum && rnd() < 0.25;
    const rgb = (k, f = 1) => `rgb(${Math.min(255, Math.pow(L[0] * k, 1 / 2.2) * 255 * f) | 0},${Math.min(255, Math.pow(L[1] * k, 1 / 2.2) * 255 * f) | 0},${Math.min(255, Math.pow(L[2] * k, 1 / 2.2) * 255 * f) | 0})`;
    // base with a rounded-spine shading (lighter centre)
    const g = x.createLinearGradient(x0, 0, x0 + cw, 0);
    g.addColorStop(0, rgb(0.55)); g.addColorStop(0.35, rgb(1.05)); g.addColorStop(0.6, rgb(1.0)); g.addColorStop(1, rgb(0.5));
    x.fillStyle = g; x.fillRect(x0, y0, cw, ch);
    const gold = (gx, gy, gw, gh, a = 1) => { x.fillStyle = `rgba(214,170,84,${a})`; x.fillRect(gx, gy, gw, gh); mx.fillStyle = `rgba(255,255,255,${a})`; mx.fillRect(gx, gy, gw, gh); };
    const style = rnd();
    if (vellum) {
      // vellum: hand-lettered title in brown ink, faint label
      x.fillStyle = 'rgba(70,45,20,0.75)';
      x.save(); x.translate(x0 + cw / 2, y0 + ch * 0.45); x.rotate(-Math.PI / 2);
      x.font = `italic 600 ${cw * 0.42}px ${SERIF}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      let s = ''; const n = 5 + Math.floor(rnd() * 9); for (let k = 0; k < n; k++) s += 'abcdefghilmnopqrstuvxyz'[Math.floor(rnd() * 23)];
      x.fillText(s, 0, 0); x.restore();
      x.fillStyle = 'rgba(90,60,30,0.5)'; x.fillRect(x0 + 6 * kw, y0 + ch * 0.86, cw - 12 * kw, 3 * k);
    } else if (cloth) {
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(x0, y0 + ch * 0.12, cw, 4 * k); x.fillRect(x0, y0 + ch * 0.88, cw, 4 * k);
      if (rnd() < 0.6) { x.fillStyle = 'rgba(230,220,190,0.85)'; x.fillRect(x0 + cw * 0.18, y0 + ch * 0.2, cw * 0.64, ch * 0.16); x.fillStyle = 'rgba(40,30,20,0.7)'; for (let q = 0; q < 3; q++) x.fillRect(x0 + cw * 0.26, y0 + ch * (0.235 + q * 0.04), cw * (0.3 + rnd() * 0.18), 3 * k); }
    } else {
      // leather: raised bands with gold rules, title label, ornaments, head and tail fillets
      const nb = style < 0.5 ? 5 : 4;
      const bands = [];
      for (let q = 0; q < nb; q++) bands.push(y0 + ch * (0.1 + q * (0.8 / (nb - 1))));
      for (const by of bands) {
        x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(x0, by + 5 * k, cw, 5 * k);
        x.fillStyle = 'rgba(255,240,220,0.12)'; x.fillRect(x0, by - 6 * k, cw, 5 * k);
        gold(x0, by - k, cw, 2.5 * k); gold(x0, by + 7 * k, cw, 1.5 * k, 0.8); gold(x0, by - 8 * k, cw, 1.5 * k, 0.8);
      }
      // title label between bands 1 and 2
      const ly0 = bands[0] + 14 * k, ly1 = bands[1] - 14 * k;
      const lab = rnd() < 0.55 ? (rnd() < 0.5 ? [0.32, 0.05, 0.04] : [0.05, 0.05, 0.05]) : null;
      if (lab) { x.fillStyle = `rgb(${Math.pow(lab[0], 1 / 2.2) * 255 | 0},${Math.pow(lab[1], 1 / 2.2) * 255 | 0},${Math.pow(lab[2], 1 / 2.2) * 255 | 0})`; x.fillRect(x0 + 4 * kw, ly0, cw - 8 * kw, ly1 - ly0); }
      // gold "title" lines
      const nl = 1 + Math.floor(rnd() * 3);
      for (let q = 0; q < nl; q++) {
        const yy = ly0 + (ly1 - ly0) * (q + 1) / (nl + 1);
        const ww = cw * (0.4 + rnd() * 0.42);
        for (let s = 0; s < ww; s += (7 + rnd() * 6) * kw) gold(x0 + (cw - ww) / 2 + s, yy - 4 * k, (4 + rnd() * 3) * kw, (7 + rnd() * 3) * k, 0.95);
      }
      // ornaments in the other panels
      for (let q = 1; q < nb - 1; q++) {
        const cy = (bands[q] + bands[q + 1]) / 2;
        if (rnd() < 0.75) { const s = (6 + rnd() * 6) * k; x.save(); x.translate(x0 + cw / 2, cy); x.rotate(Math.PI / 4); gold(-s / 2, -s / 2, s, s); x.restore(); mx.save(); mx.translate(x0 + cw / 2, cy); mx.rotate(Math.PI / 4); mx.fillStyle = '#fff'; mx.fillRect(-s / 2, -s / 2, s, s); mx.restore(); }
        if (rnd() < 0.4) { gold(x0 + cw * 0.2, cy - 14 * k, cw * 0.6, 1.5 * k, 0.7); gold(x0 + cw * 0.2, cy + 13 * k, cw * 0.6, 1.5 * k, 0.7); }
      }
      // volume number
      if (rnd() < 0.5) { const cy = (bands[nb - 2] + bands[nb - 1]) / 2; gold(x0 + cw / 2 - 6 * kw, cy - 6 * k, 12 * kw, 12 * k, 0.9); }
      gold(x0, y0 + 6 * k, cw, 2 * k, 0.8); gold(x0, y0 + ch - 8 * k, cw, 2 * k, 0.8);
    }
    designs.push({ vellum, cloth, L });
  }
  // wear, in one pass: leather grain, darker dusty heads, scuffed head and tail
  {
    const T = new Float32Array(256 * 256);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) T[j * 256 + i] = N.n(i * 0.4, j * 0.4, 256) * 0.5 + N.n(i * 0.13 + 7, j * 0.13, 256) * 0.5;
    const img = x.getImageData(0, 0, W, Hh), d = img.data;
    for (let j = 0; j < Hh; j++) {
      const jc = j % ch;
      const top = jc < 6 ? 0.8 : 1;
      const edgeRow = jc < 3 || jc > ch - 4;
      const row = (j & 255) * 256;
      for (let i = 0; i < W; i++) {
        const t = T[row + (i & 255)];
        const f = (0.86 + t * 0.22) * top * (edgeRow && t > 0.56 ? 1.35 : 1);
        const k = (j * W + i) * 4;
        d[k] = d[k] * f; d[k + 1] = d[k + 1] * f; d[k + 2] = d[k + 2] * f;
      }
    }
    x.putImageData(img, 0, 0);
  }
  const map = tex(c, { repeat: false });
  const mask = tex(m, { srgb: false, repeat: false });
  return { map, mask, cols, rows, designs };
}

/** Distant shelves: a whole bay of books per tile (u: one bay ~1.08 m, v: shelf height 3.25 m). */
export function bookWallTextures(seed = 31) {
  const W = 512, Hh = 1536;
  const rnd = mulberry32(seed);
  const c = cv(W, Hh), x = c.getContext('2d');
  const H = new Float32Array((W / 2) * (Hh / 2));
  x.fillStyle = '#120a06'; x.fillRect(0, 0, W, Hh);
  const rows = 7, rowH = Hh / rows;
  const toHex = (L, k) => `rgb(${Math.min(255, Math.pow(L[0] * k, 1 / 2.2) * 255) | 0},${Math.min(255, Math.pow(L[1] * k, 1 / 2.2) * 255) | 0},${Math.min(255, Math.pow(L[2] * k, 1 / 2.2) * 255) | 0})`;
  for (let r = 0; r < rows; r++) {
    const base = (r + 1) * rowH - 10;
    let px = 2;
    while (px < W - 4) {
      const bw = 12 + rnd() * 22;
      if (px + bw > W - 2) break;
      const bh = rowH * (0.6 + rnd() * 0.3);
      const L = LEATHERS[Math.floor(rnd() * LEATHERS.length)];
      const lean = rnd() < 0.04;
      if (rnd() < 0.035) { px += bw * 1.4; continue; } // gap
      const g = x.createLinearGradient(px, 0, px + bw, 0);
      g.addColorStop(0, toHex(L, 0.5)); g.addColorStop(0.4, toHex(L, 1.05)); g.addColorStop(1, toHex(L, 0.45));
      x.fillStyle = g;
      if (lean) { x.save(); x.translate(px, base); x.rotate(-0.12); x.fillRect(0, -bh, bw, bh); x.restore(); }
      else x.fillRect(px, base - bh, bw, bh);
      if (L[0] < 0.42 && rnd() < 0.7) {
        x.fillStyle = 'rgba(214,170,84,0.9)';
        const nb = 3 + Math.floor(rnd() * 2);
        for (let k = 0; k < nb; k++) x.fillRect(px + 1, base - bh + 8 + k * (bh - 16) / (nb - 1), bw - 2, 2);
        x.fillRect(px + bw * 0.25, base - bh * 0.78, bw * 0.5, bh * 0.08);
      }
      // height map for spine rounding
      for (let yy = Math.floor((base - bh) / 2); yy < base / 2; yy++) for (let xx = Math.floor(px / 2); xx < (px + bw) / 2; xx++) {
        const t = (xx * 2 - px) / bw;
        H[yy * (W / 2) + xx] = 0.4 + Math.sin(Math.PI * Math.min(1, Math.max(0, t))) * 0.6;
      }
      px += bw + (rnd() < 0.2 ? 1 : 0);
    }
    // shadow above the books (under the shelf above) and at the base
    const sg = x.createLinearGradient(0, r * rowH, 0, r * rowH + 40);
    sg.addColorStop(0, 'rgba(0,0,0,0.85)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = sg; x.fillRect(0, r * rowH, W, 40);
  }
  return { map: tex(c), normalMap: tex(normalFromHeight(H, W / 2, Hh / 2, 3), { srgb: false }) };
}

/** Turned-baluster silhouette strip (alpha) for distant balustrades. One baluster per tile. */
export function balusterTexture() {
  const W = 64, Hh = 256;
  const c = cv(W, Hh), x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, W, Hh);
  x.fillStyle = '#fff';
  for (let j = 0; j < Hh; j++) {
    const v = j / Hh;
    let r = 0.13 + 0.05 * Math.sin(v * Math.PI * 2);
    if (v > 0.15 && v < 0.55) r = 0.1 + 0.16 * Math.sin((v - 0.15) / 0.4 * Math.PI);
    if (v < 0.06 || v > 0.94) r = 0.3;
    x.fillRect(W / 2 - r * W, j, r * W * 2, 1);
  }
  const t = tex(c, { srgb: false });
  return t;
}

/** Open book pages with text lines and a drop cap. */
export function pageTexture(seed = 41) {
  const W = 512, Hh = 320;
  const rnd = mulberry32(seed);
  const c = cv(W, Hh), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#cdbb92'); g.addColorStop(0.46, '#e8dcbc'); g.addColorStop(0.5, '#a89670'); g.addColorStop(0.54, '#e8dcbc'); g.addColorStop(1, '#cdbb92');
  x.fillStyle = g; x.fillRect(0, 0, W, Hh);
  x.fillStyle = 'rgba(40,28,16,0.75)';
  for (const p of [0, 1]) {
    const ox = p * W / 2 + 34;
    for (let l = 0; l < 22; l++) {
      let xx = ox;
      const yy = 36 + l * 11.5;
      while (xx < ox + W / 2 - 70) { const w = 6 + rnd() * 22; x.fillRect(xx, yy, w, 3); xx += w + 4; }
    }
  }
  x.fillStyle = '#7a1c12'; x.fillRect(34, 32, 22, 26);
  return tex(c, { repeat: false });
}

/** Clock face (parchment, roman numerals). */
export function clockTexture() {
  const S = 256;
  const c = cv(S), x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#efe3c4'); g.addColorStop(0.85, '#d6c39a'); g.addColorStop(1, '#6b4b22');
  x.fillStyle = g; x.beginPath(); x.arc(S / 2, S / 2, S / 2, 0, 7); x.fill();
  x.fillStyle = '#2a1a0c'; x.font = `600 26px ${SERIF}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  const R = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; x.fillText(R[i], S / 2 + Math.sin(a) * 92, S / 2 - Math.cos(a) * 92); }
  x.strokeStyle = '#2a1a0c'; x.lineWidth = 2; x.beginPath(); x.arc(S / 2, S / 2, 112, 0, 7); x.stroke();
  return tex(c, { repeat: false });
}

/** Raised walnut panelling (tile = one panel, 1.2 m). */
export function panelTexture(src) {
  const S = 256;
  const wal = walnutVariant(src, { shade: 0.85 });
  const c = cv(S), x = c.getContext('2d');
  x.drawImage(wal.canvas, 0, 0);
  // stiles and rails darker, a bevelled raised field with light on top/left edges
  x.fillStyle = 'rgba(0,0,0,0.28)';
  x.fillRect(0, 0, S, 22); x.fillRect(0, S - 22, S, 22); x.fillRect(0, 0, 22, S); x.fillRect(S - 22, 0, 22, S);
  x.strokeStyle = 'rgba(0,0,0,0.6)'; x.lineWidth = 4; x.strokeRect(24, 24, S - 48, S - 48);
  x.strokeStyle = 'rgba(255,215,160,0.16)'; x.lineWidth = 3;
  x.beginPath(); x.moveTo(30, S - 30); x.lineTo(30, 30); x.lineTo(S - 30, 30); x.stroke();
  x.strokeStyle = 'rgba(0,0,0,0.35)';
  x.beginPath(); x.moveTo(S - 30, 30); x.lineTo(S - 30, S - 30); x.lineTo(30, S - 30); x.stroke();
  x.strokeStyle = 'rgba(190,140,60,0.5)'; x.lineWidth = 1.5; x.strokeRect(44, 44, S - 88, S - 88);
  return tex(c);
}

/** Green leather writing surface with a gold tooled border. */
export function leatherTexture() {
  const W = 256, Hh = 160;
  const N = makeNoise(23);
  const c = cv(W, Hh), x = c.getContext('2d');
  const img = x.createImageData(W, Hh), d = img.data;
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const g = 0.8 + N.n(i * 0.7, j * 0.7, 256) * 0.25 + N.n(i / 32, j / 32, 8) * 0.15;
    const k = (j * W + i) * 4;
    d[k] = g8(0.035 * g); d[k + 1] = g8(0.13 * g); d[k + 2] = g8(0.075 * g); d[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  x.strokeStyle = 'rgba(214,170,84,0.9)'; x.lineWidth = 2; x.strokeRect(7, 7, W - 14, Hh - 14);
  x.lineWidth = 1; x.strokeRect(11, 11, W - 22, Hh - 22);
  return tex(c, { repeat: false });
}
