import * as THREE from 'three';
import { Simplex, mulberry32 } from '../core/noise.js';

const N = new Simplex(4242);

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function toTexture(c, { srgb = true, repeat = null, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.needsUpdate = true;
  return t;
}

/** Build a tangent-space normal map from a height function sampled into a Float32Array. */
export function heightToNormal(heights, w, h, strength = 2) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = heights[y * w + ((x - 1 + w) % w)], r = heights[y * w + ((x + 1) % w)];
      const u = heights[((y - 1 + h) % h) * w + x], dn = heights[((y + 1) % h) * w + x];
      let nx = (l - r) * strength, ny = (dn - u) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * w + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: false });
}

function lerp(a, b, t) { return a + (b - a) * t; }
function mix3(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

/* ---------------- grime (shared decay layer) ---------------- */
function grimeSample(u, v, decay, seed) {
  const big = N.fbm2(u * 3 + seed, v * 3 - seed, 5) * 0.5 + 0.5;
  const streak = N.fbm2(u * 40 + seed, v * 2.5, 3) * 0.5 + 0.5; // vertical drip streaks
  const edge = Math.pow(Math.max(0, v - 0.55) / 0.45, 1.6); // dirt accumulates low
  const dirt = clamp01((big * 0.8 + streak * 0.5 * v + edge * 0.7 - 0.55) * 1.8) * decay;
  const rustN = N.fbm2(u * 9 + 11 + seed, v * 9 + 7, 4) * 0.5 + 0.5;
  const rust = clamp01((rustN - 0.62 + edge * 0.25) * 4) * decay;
  const wet = clamp01((N.fbm2(u * 2 + 30, v * 6 + seed, 3) - 0.35) * 3) * decay * (0.3 + v * 0.7);
  return [dirt, rust, wet];
}

/**
 * Grime is low frequency, so it is evaluated on a coarse grid and sampled bilinearly:
 * the per-pixel cost drops from ~15 noise octaves to a few multiplies.
 * `extra(u, v)` may add more low-frequency channels (returned after dirt, rust, wet).
 */
function grimeField(decay, seed, { gw = 192, gh = 112, extra = null } = {}) {
  if (decay <= 0) return null;
  const nch = 3 + (extra ? extra(0, 0).length : 0);
  const grid = new Float32Array(gw * gh * nch);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const u = i / (gw - 1), v = j / (gh - 1);
    const g = grimeSample(u, v, decay, seed);
    const e = extra ? extra(u, v) : [];
    const o = (j * gw + i) * nch;
    grid[o] = g[0]; grid[o + 1] = g[1]; grid[o + 2] = g[2];
    for (let k = 0; k < e.length; k++) grid[o + 3 + k] = e[k];
  }
  const out = new Float32Array(nch);
  return function at(x, y, w, h) {
    const fx = (x / w) * (gw - 1), fy = (y / h) * (gh - 1);
    const i0 = Math.min(gw - 2, fx | 0), j0 = Math.min(gh - 2, fy | 0);
    const tx = fx - i0, ty = fy - j0;
    const a = (j0 * gw + i0) * nch, b = a + nch, c = a + gw * nch, d = c + nch;
    for (let k = 0; k < nch; k++) {
      const top = grid[a + k] + (grid[b + k] - grid[a + k]) * tx;
      const bot = grid[c + k] + (grid[d + k] - grid[c + k]) * tx;
      out[k] = top + (bot - top) * ty;
    }
    return out;
  };
}

// seed-independent base patterns are shared between the clean and the decayed cab
const BASE_CACHE = new Map();
function cached(key, fn) {
  if (!BASE_CACHE.has(key)) BASE_CACHE.set(key, fn());
  return BASE_CACHE.get(key);
}

/* ---------------- walnut veneer ---------------- */
export function woodTextures({ decay = 0, w = 1024, h = 1024, seed = 1 } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  const rc = canvas(w, h), rctx = rc.getContext('2d');
  const rimg = rctx.createImageData(w, h), rd = rimg.data;
  const heights = new Float32Array(w * h);
  const dark = [38, 22, 13], mid = [92, 56, 32], light = [140, 92, 55];
  const rand = mulberry32(seed);
  // veneer book-matched flitches: 4 vertical strips (figure is seed independent, so it is cached)
  const strips = 4;
  const base = cached(`wood${w}x${h}`, () => {
    const T = new Float32Array(w * h), P = new Uint8Array(w * h), S = new Uint8Array(w * h);
    // the low-frequency warp + figure are evaluated on a coarse grid per flitch
    const GU = 97, GV = 257;
    const lowGrid = [];
    for (let st = 0; st < strips; st++) {
      const g = new Float32Array(GU * GV);
      for (let j = 0; j < GV; j++) for (let i = 0; i < GU; i++) {
        const u = i / (GU - 1), v = j / (GV - 1);
        g[j * GU + i] = N.fbm2(u * 1.5 + st * 0.37, v * 0.6, 4) * 1.6 * 2.2 + N.fbm2(u * 6, v * 1.2 + 4, 3) * 0.6;
      }
      lowGrid.push(g);
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const strip = Math.floor((x / w) * strips);
        let lx = (x / w) * strips - strip;
        if (strip % 2) lx = 1 - lx; // book match
        const u = lx, v = y / h;
        const g = lowGrid[strip];
        const fu = u * (GU - 1), fv = v * (GV - 1);
        const i0 = Math.min(GU - 2, fu | 0), j0 = Math.min(GV - 2, fv | 0), tu = fu - i0, tv = fv - j0;
        const a = g[j0 * GU + i0], b = g[j0 * GU + i0 + 1], c2 = g[(j0 + 1) * GU + i0], d2 = g[(j0 + 1) * GU + i0 + 1];
        const low = (a + (b - a) * tu) + ((c2 + (d2 - c2) * tu) - (a + (b - a) * tu)) * tv;
        const ring = Math.sin((u * 14 + low) * Math.PI * 2);
        const fine = N.noise2(u * 220, v * 6) * 0.5 + 0.5;
        const k = y * w + x;
        P[k] = N.noise2(u * 600 + 3, v * 40) > 0.62 ? 1 : 0;
        T[k] = Math.pow(clamp01(0.5 + ring * 0.32 + (fine - 0.5) * 0.35), 1.25);
        S[k] = Math.min(lx, 1 - lx) < 0.003 ? 1 : 0; // seams between flitches
      }
    }
    return { T, P, S };
  });
  // grime plus bleached / water-damaged patches, on the coarse grid
  const grime = grimeField(decay, seed * 3.1, { extra: (u, v) => [clamp01((N.fbm2(u * 2 + 9, v * 3, 4) - 0.25) * 2.5) * decay] });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      const t = base.T[k], pores = base.P[k], seam = base.S[k];
      let col = t < 0.5 ? mix3(dark, mid, t * 2) : mix3(mid, light, (t - 0.5) * 2);
      if (pores) col = mix3(col, dark, 0.45);
      if (seam) col = mix3(col, dark, 0.6);
      let rough = 0.42 + (1 - t) * 0.12 + pores * 0.15;
      if (grime) {
        const g = grime(x, y, w, h); // dirt, rust, wet, bleach
        col = mix3(col, [52, 46, 38], g[0] * 0.85);
        col = mix3(col, [70, 62, 50], clamp01(g[2] * 0.6));
        col = mix3(col, [120, 104, 86], g[3] * 0.55);
        rough = lerp(rough, 0.92, Math.max(g[0], g[3] * 0.8));
      }
      const i = k * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
      const rv = clamp01(rough) * 255;
      rd[i] = rv; rd[i + 1] = rv; rd[i + 2] = rv; rd[i + 3] = 255;
      heights[k] = t * 0.25 - pores * 0.3 - (seam ? 0.6 : 0);
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  if (decay > 0) {
    // peeling veneer flakes + scratches
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 70 * decay; i++) {
      const x = rand() * w, y = h * (0.3 + rand() * 0.7), r = 6 + rand() * 40 * decay;
      ctx.fillStyle = `rgba(${150 + rand() * 30},${130 + rand() * 20},${100 + rand() * 20},${0.5 + rand() * 0.4})`;
      ctx.beginPath();
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2, rr = r * (0.5 + rand() * 0.7);
        ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.6);
      }
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(200,180,150,0.35)';
    for (let i = 0; i < 120 * decay; i++) {
      ctx.lineWidth = 0.5 + rand() * 1.5;
      const x = rand() * w, y = rand() * h, a = rand() * Math.PI, l = 20 + rand() * 120;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.3); ctx.stroke();
    }
  }
  return {
    map: toTexture(c),
    roughnessMap: toTexture(rc, { srgb: false }),
    normalMap: heightToNormal(heights, w, h, 1.4),
  };
}

/* ---------------- brushed metal ---------------- */
export function brushedTextures({ decay = 0, w = 512, h = 512, tone = [200, 200, 205], seed = 2 } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  const rc = canvas(w, h), rctx = rc.getContext('2d');
  const rimg = rctx.createImageData(w, h), rd = rimg.data;
  // vertical satin brushing: fine lines along v, very low-frequency tonal drift (shared by every tone)
  const base = cached(`brushed${w}x${h}`, () => {
    const st = new Float32Array(w * h), bl = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      st[y * w + x] = N.noise2(u * 520, v * 2.2) * 0.55 + N.noise2(u * 1400 + 7, v * 5) * 0.45;
      bl[y * w + x] = N.fbm2(u * 2, v * 2, 3) * 0.025;
    }
    return { st, bl };
  });
  const grime = grimeField(decay, seed, { gw: 144, gh: 96 });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      const streak = base.st[k], blot = base.bl[k];
      const lum = 1 + streak * 0.05 + blot;
      let col = [tone[0] * lum, tone[1] * lum, tone[2] * lum];
      let rough = 0.27 + streak * 0.05 + blot;
      if (grime) {
        const g = grime(x, y, w, h);
        col = mix3(col, [96, 84, 70], g[0] * 0.8);
        col = mix3(col, [128, 62, 28], g[1] * 0.9);
        rough = lerp(rough, 0.85, Math.max(g[0], g[1]));
      }
      const i = k * 4;
      d[i] = Math.min(255, col[0]); d[i + 1] = Math.min(255, col[1]); d[i + 2] = Math.min(255, col[2]); d[i + 3] = 255;
      const rv = clamp01(rough) * 255;
      rd[i] = rv; rd[i + 1] = rv; rd[i + 2] = rv; rd[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  return { map: toTexture(c), roughnessMap: toTexture(rc, { srgb: false }) };
}

/* ---------------- terrazzo floor ---------------- */
export function terrazzoTextures({ decay = 0, w = 1024, h = 1024, seed = 3 } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d', { willReadFrequently: decay > 0 });
  const rand = mulberry32(seed);
  // subtle cloudy base (seed independent, cached; written directly, no read-back)
  const cloud = cached(`terrazzo${w}x${h}`, () => {
    const a = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = N.fbm2(x / 180, y / 180, 4) * 10;
    return a;
  });
  const img = ctx.createImageData(w, h), d = img.data;
  for (let k = 0; k < w * h; k++) {
    const n = cloud[k], i = k * 4;
    d[i] = 0x17 + n; d[i + 1] = 0x17 + n; d[i + 2] = 0x1a + n + 1; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const chips = [
    ['#e9e6df', 0.45], ['#9b9893', 0.25], ['#5a5853', 0.2], ['#b88a4a', 0.06], ['#3d4a52', 0.04],
  ];
  const pick = () => { let r = rand(); for (const [col, p] of chips) { if ((r -= p) <= 0) return col; } return chips[0][0]; };
  for (let i = 0; i < 5200; i++) {
    const x = rand() * w, y = rand() * h;
    const s = Math.pow(rand(), 3) * 22 + 1.2;
    ctx.fillStyle = pick();
    ctx.beginPath();
    const sides = 5 + Math.floor(rand() * 4), rot = rand() * 6.28;
    for (let k = 0; k < sides; k++) {
      const a = rot + (k / sides) * Math.PI * 2, rr = s * (0.6 + rand() * 0.5);
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      // wrap so the texture tiles
      ctx.lineTo(px, py);
    }
    ctx.fill();
  }
  const rc = canvas(w, h), rctx = rc.getContext('2d');
  rctx.fillStyle = 'rgb(60,60,60)';
  rctx.fillRect(0, 0, w, h);
  if (decay > 0) {
    const im = ctx.getImageData(0, 0, w, h), dd = im.data;
    const rim = rctx.createImageData(w, h), rdd = rim.data;
    const grime = grimeField(decay * 1.1, seed, { gw: 160, gh: 160, extra: (u, v) => [clamp01((N.fbm2(u * w / 260 + 3, v * h / 260, 4) - 0.18) * 5) * decay] });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const g = grime(x, y, w, h);
      const puddle = g[3];
      const i = (y * w + x) * 4;
      rdd[i + 3] = 255;
      const k = g[0] * 0.85;
      dd[i] = lerp(dd[i], 64, k); dd[i + 1] = lerp(dd[i + 1], 56, k); dd[i + 2] = lerp(dd[i + 2], 44, k);
      const rough = lerp(lerp(60, 230, g[0]), 18, puddle);
      rdd[i] = rdd[i + 1] = rdd[i + 2] = rough;
      if (puddle > 0.5) { dd[i] *= 0.75; dd[i + 1] *= 0.75; dd[i + 2] *= 0.75; }
    }
    ctx.putImageData(im, 0, 0);
    rctx.putImageData(rim, 0, 0);
    // debris & cracks
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    for (let i = 0; i < 9; i++) {
      ctx.lineWidth = 1 + rand() * 2;
      let x = rand() * w, y = rand() * h;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 14; k++) { x += (rand() - 0.5) * 70; y += (rand() - 0.3) * 50; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }
  return { map: toTexture(c), roughnessMap: toTexture(rc, { srgb: false }) };
}

/* ---------------- simple procedural generic ---------------- */
export function noiseTexture({ w = 256, h = 256, scale = 8, oct = 4, lo = [0, 0, 0], hi = [255, 255, 255], srgb = true, seed = 0 } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // tileable by sampling a torus in 3D noise
    const a = (x / w) * Math.PI * 2, b = (y / h) * Math.PI * 2;
    const r = scale / (Math.PI * 2);
    const n = N.fbm3(Math.cos(a) * r + seed, Math.sin(a) * r, Math.cos(b) * r + Math.sin(b) * r * 0.5, oct) * 0.5 + 0.5;
    const col = mix3(lo, hi, clamp01(n));
    const i = (y * w + x) * 4;
    d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb });
}

/* ---------------- labels ---------------- */
export const FONT_DISPLAY = '"Inter Tight", "Helvetica Neue", Arial, sans-serif';
export const FONT_MONO = '"JetBrains Mono", "SFMono-Regular", Menlo, monospace';

export function labelTexture(text, { size = 256, weight = 700, font = FONT_DISPLAY, color = '#fff', fontScale = 0.5, bg = null, glyphScaleX = 1 } = {}) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size); }
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${weight} ${Math.round(size * fontScale)}px ${font}`;
  ctx.save();
  ctx.translate(size / 2, size / 2 + size * 0.03);
  ctx.scale(glyphScaleX, 1);
  ctx.fillText(text, 0, 0);
  ctx.restore();
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Engraved placard texture (multi-line). */
export function placardTexture(lines, { w = 1024, h = 512, bg = '#1b1a18', fg = '#d9c9a3', border = true, decay = 0 } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d', { willReadFrequently: decay > 0 });
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  if (border) {
    ctx.strokeStyle = fg; ctx.globalAlpha = 0.6; ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.lineWidth = 1.5; ctx.strokeRect(30, 30, w - 60, h - 60);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let y = h * 0.5 - ((lines.length - 1) * 0.5) * (h * 0.14);
  for (const l of lines) {
    const sz = l.size || 0.09;
    ctx.font = `${l.weight || 600} ${Math.round(h * sz)}px ${l.mono ? FONT_MONO : FONT_DISPLAY}`;
    if (l.tracking) ctx.letterSpacing = `${l.tracking}px`;
    ctx.globalAlpha = l.alpha ?? 1;
    ctx.fillText(l.text, w / 2, y + (l.dy || 0) * h);
    ctx.letterSpacing = '0px';
    y += h * (l.gap || 0.14);
  }
  ctx.globalAlpha = 1;
  if (decay > 0) {
    const im = ctx.getImageData(0, 0, w, h), d = im.data;
    const grime = grimeField(decay, 9, { gw: 128, gh: 64 });
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
      const g = grime(xx, yy, w, h);
      const i = (yy * w + xx) * 4;
      d[i] = lerp(d[i], 70, g[0]); d[i + 1] = lerp(d[i + 1], 60, g[0]); d[i + 2] = lerp(d[i + 2], 48, g[0]);
      d[i] = lerp(d[i], 120, g[1] * 0.8); d[i + 1] = lerp(d[i + 1], 60, g[1] * 0.8); d[i + 2] = lerp(d[i + 2], 30, g[1] * 0.8);
    }
    ctx.putImageData(im, 0, 0);
  }
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/* ---------------- dot-matrix display ---------------- */
export class DotMatrix {
  constructor({ cols = 96, rows = 24, dot = 8, on = '#ffb547', off = 'rgba(255,170,60,0.06)' } = {}) {
    this.cols = cols; this.rows = rows; this.dot = dot;
    this.on = on; this.off = off;
    this.canvas = canvas(cols * dot, rows * dot);
    this.ctx = this.canvas.getContext('2d');
    this.buf = canvas(cols, rows);
    this.bctx = this.buf.getContext('2d', { willReadFrequently: true });
    this.texture = toTexture(this.canvas);
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.last = '';
  }

  /** draw(fn) where fn draws into a cols x rows 1-bit-ish canvas using white. */
  draw(key, fn) {
    if (key === this.last) return;
    this.last = key;
    const b = this.bctx;
    b.clearRect(0, 0, this.cols, this.rows);
    b.fillStyle = '#fff';
    b.textBaseline = 'alphabetic';
    fn(b, this.cols, this.rows);
    const data = b.getImageData(0, 0, this.cols, this.rows).data;
    const ctx = this.ctx, s = this.dot, r = s * 0.36;
    ctx.fillStyle = '#060504';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const a = data[(y * this.cols + x) * 4 + 3] / 255;
        ctx.fillStyle = a > 0.45 ? this.on : this.off;
        ctx.beginPath();
        ctx.arc(x * s + s / 2, y * s + s / 2, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    this.texture.needsUpdate = true;
  }
}
