import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { paintLine, paintPolyline, paintEllipse, paintStroke, fieldsToFoliageTex, makeCanvas, dataTex, valueNoise, fbmTile, fbmTileFast, blobSprite, normalFromHeight, blurField, canvasField, foliageTex, smooth, lerp, clamp01 } from './util.js';

/* ------------------------------------------------------------------ */
/* Bark: long fibrous plates split by narrow, deep anastomosing fissures */
/* (redwood: broad rounded cinnamon ridges, dark fissures, stringy fibre) */
/* ------------------------------------------------------------------ */
/** Cheap per-pixel hash in [0,1) (replaces calling the seeded RNG once per texel). */
const hash01 = (i) => { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
/** Wide blur computed at half resolution and upsampled bilinearly (4x cheaper than full-res). */
function halfResBlur(f, W, H, r, passes) {
  const w = W >> 1, h = H >> 1, lo = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * 2) * W + x * 2; lo[y * w + x] = (f[i] + f[i + 1] + f[i + W] + f[i + W + 1]) * 0.25; }
  const bl = blurField(lo, w, h, r, passes);
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const fy = (y - 0.5) / 2, y0 = Math.floor(fy), ty = fy - y0, ya = ((y0 % h) + h) % h, yb = (ya + 1) % h;
    for (let x = 0; x < W; x++) {
      const fx = (x - 0.5) / 2, x0 = Math.floor(fx), tx = fx - x0, xa = ((x0 % w) + w) % w, xb = (xa + 1) % w;
      const a = bl[ya * w + xa], b = bl[ya * w + xb], c = bl[yb * w + xa], d = bl[yb * w + xb];
      out[y * W + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}
export function barkTextures(seed = 7, aniso = 8) {
  // a 512x512 tile shown twice per 2.5 m of trunk (texture repeat y = 2): same texel density as
  // the old 512x1024 tile at half the build cost
  const W = 512, H = 512, VK = H / 1024;
  const rnd = mulberry32(seed);
  // fissure mask: 1 = plate, 0 = deep crack (painted straight into a field; wraps, so it tiles)
  const h0 = new Float32Array(W * H).fill(1);
  const F1 = [h0], BLACK = [0];
  const strokePts = (pts, lw, a) => paintStroke(F1, BLACK, W, H, pts, lw, a);
  // main fissures: wavy, roughly vertical, full height (tileable: integer wave counts)
  const nF = 15;
  const fiss = [];
  const jag = (k) => (rnd() - 0.5) * k;
  for (let f = 0; f < nF; f++) {
    const x0 = (f + 0.2 + rnd() * 0.6) / nF * W;
    const waves = [[5 + rnd() * 8, 1, rnd() * 6.28], [3 + rnd() * 5, 2 + Math.floor(rnd() * 2), rnd() * 6.28], [1.5 + rnd() * 2.5, 5 + Math.floor(rnd() * 3), rnd() * 6.28]];
    const xf = (y) => { let v = x0; for (const [a, k, ph] of waves) v += a * Math.sin(6.2831853 * k * y / H + ph); return v; };
    fiss.push(xf);
    // the fissure opens and closes along its length, with ragged edges
    const segs = 3 + Math.floor(rnd() * 3);
    let y = rnd() * H;
    for (let s = 0; s < segs; s++) {
      const len = (H / segs) * (0.6 + rnd() * 0.9);
      const gap = rnd() < 0.3 ? 8 + rnd() * 30 : 0;
      const w = 3 + rnd() * 7;
      const n = Math.ceil(len / 7);
      for (let pass = 0; pass < 3; pass++) {
        const pts = [];
        for (let k = 0; k <= n; k++) { const yy = y + (k / n) * len; pts.push([xf(yy) + jag(w * 0.55), yy]); }
        // the wide soft shoulder only needs every other point
        strokePts(pass === 0 ? pts.filter((_, k) => k % 2 === 0 || k === n) : pts, pass === 0 ? w * 2.2 : w * (0.45 + rnd() * 0.5), pass === 0 ? 0.28 : 0.9);
      }
      y += len + gap;
    }
  }
  // anastomosing splits between neighbouring fissures (long diagonals -> elongated diamond plates)
  for (let i = 0; i < 22; i++) {
    const f = Math.floor(rnd() * nF), g = (f + 1) % nF;
    const y0 = rnd() * H, len = (90 + rnd() * 170) * VK * 1.3;
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16, yy = y0 + t * len;
      const xa = fiss[f](yy); let xb = fiss[g](yy);
      if (g === 0) xb += W;
      pts.push([xa + (xb - xa) * t + jag(3), yy]);
    }
    const w = 2 + rnd() * 3.5;
    strokePts(pts, w * 2, 0.25);
    strokePts(pts, w, 0.85);
  }
  // short shallow checks inside plates
  for (let i = 0; i < 160; i++) {
    const cx = rnd() * W, cy = rnd() * H, l = 15 + rnd() * 50;
    strokePts([[cx, cy], [cx + jag(5), cy + l * 0.5], [cx + jag(6), cy + l]], 1.4, 0.4);
  }
  // plate rounding: a wide blur of the fissure mask acts like distance-to-fissure
  const hw = halfResBlur(h0, W, H, 4, 2);
  const hn = blurField(Float32Array.from(h0), W, H, 1, 1);
  // stringy fibres running along the plates
  const fib = new Float32Array(W * H).fill(0.5);
  const FB = [fib];
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < 360; i++) {
      const x0 = rnd() * W, y0 = rnd() * H, len = 40 + rnd() * 200, a1 = 2 + rnd() * 5, k1 = rnd() * 0.03, ph = rnd() * 6.28;
      const pts = [[x0, y0]];
      for (let k = 1; k <= 6; k++) { const yy = y0 + (k / 6) * len; pts.push([x0 + a1 * Math.sin(yy * k1 + ph), yy]); }
      paintStroke(FB, [pass ? 1 : 0], W, H, pts, pass ? 1.6 : 1.2, pass ? 0.32 : 0.34);
    }
  }
  // a few loose fibrous strips peeling off: bright strand with a dark shadow beside it
  for (let i = 0; i < 24; i++) {
    const x0 = rnd() * W, y0 = rnd() * H, len = 80 + rnd() * 220, w = 2 + rnd() * 4, a1 = 2 + rnd() * 4, ph = rnd() * 6.28;
    const pts = [];
    for (let k = 0; k <= 12; k++) { const yy = y0 + (k / 12) * len; pts.push([x0 + a1 * Math.sin(yy * 0.02 + ph), yy]); }
    paintStroke(FB, [0], W, H, pts.map((p) => [p[0] + w * 0.6, p[1]]), w, 0.5);
    paintStroke(FB, [1], W, H, pts, w * 0.8, 0.6);
  }
  const patch = fbmTileFast(W, H, 4, 3, 3, rnd);
  const lich = fbmTileFast(W, H, 8, 7, 3, rnd);
  const streak = valueNoise(W, H, 22, 2, rnd);
  const hf = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const plate = smooth(0.18, 0.92, hw[i]);
    let v = 0.12 + 0.62 * Math.pow(plate, 0.8);
    v *= 0.22 + 0.78 * hn[i];
    v += (fib[i] - 0.5) * 0.42 * (0.3 + 0.7 * plate) + (patch[i] - 0.5) * 0.12;
    hf[i] = clamp01(v);
  }
  const col = new Uint8Array(W * H * 4), orm = new Uint8Array(W * H * 4);
  const deep = [34, 16, 11], side = [78, 36, 23], top = [128, 62, 40], top2 = [104, 60, 44], fresh = [160, 84, 52], weather = [118, 102, 92], lichen = [122, 128, 104];
  for (let i = 0; i < W * H; i++) {
    const v = hf[i];
    let r, g, b;
    if (v < 0.4) { const t = smooth(0.04, 0.4, v); r = lerp(deep[0], side[0], t); g = lerp(deep[1], side[1], t); b = lerp(deep[2], side[2], t); }
    else {
      const t = smooth(0.4, 0.8, v), m = smooth(0.3, 0.7, streak[i]);
      const tr = lerp(top2[0], top[0], m), tg = lerp(top2[1], top[1], m), tb = lerp(top2[2], top[2], m);
      r = lerp(side[0], tr, t); g = lerp(side[1], tg, t); b = lerp(side[2], tb, t);
    }
    // freshly exposed fibres (orange) vs weathered grey plate tops
    const fr = smooth(0.55, 0.75, fib[i]) * smooth(0.45, 0.7, v) * (0.4 + 0.6 * (1 - patch[i]));
    r = lerp(r, fresh[0], fr); g = lerp(g, fresh[1], fr); b = lerp(b, fresh[2], fr);
    const wv = smooth(0.55, 0.85, v) * smooth(0.4, 0.75, patch[i]) * 0.7;
    r = lerp(r, weather[0], wv); g = lerp(g, weather[1], wv); b = lerp(b, weather[2], wv);
    const hsh = hash01(i);
    const lv = smooth(0.74, 0.8, lich[i]) * smooth(0.6, 0.8, v) * smooth(0.5, 0.9, hsh) * 0.8;
    r = lerp(r, lichen[0], lv); g = lerp(g, lichen[1], lv); b = lerp(b, lichen[2], lv);
    const dk = 0.8 + 0.2 * smooth(0.2, 0.75, streak[i]);
    const n = 1 + (hash01(i + 7919) - 0.5) * 0.07;
    col[i * 4] = r * dk * n; col[i * 4 + 1] = g * dk * n; col[i * 4 + 2] = b * dk * n; col[i * 4 + 3] = 255;
    orm[i * 4] = 255 * (0.22 + 0.78 * smooth(0.02, 0.5, v));
    orm[i * 4 + 1] = 255 * (0.96 - 0.14 * smooth(0.6, 1.0, v));
    orm[i * 4 + 2] = 0; orm[i * 4 + 3] = 255;
  }
  const nrm = normalFromHeight(hf, W, H, 3.2);
  const out = {
    map: dataTex(col, W, H, { srgb: true, aniso }),
    normalMap: dataTex(nrm, W, H, { aniso }),
    ormMap: dataTex(orm, W, H, { aniso }),
  };
  for (const t of Object.values(out)) t.repeat.set(1, 2);
  return out;
}

/* ------------------------------------------------------------------ */
/* Forest floor: needle litter, twigs, cones, bark flakes on dark duff  */
/* ------------------------------------------------------------------ */
export function groundTextures(seed = 11, aniso = 8) {
  const S = 512, K = S / 1024; // sizes were authored for 1024 px; K scales them
  const rnd = mulberry32(seed);
  // colour (0..255 per channel) and height (0..1) fields, painted with the array rasteriser
  const R = new Float32Array(S * S), G = new Float32Array(S * S), B = new Float32Array(S * S), Hh = new Float32Array(S * S);
  const CH = [R, G, B, Hh], C3 = [R, G, B], H1 = [Hh];
  // base duff with mottling
  const mott = fbmTileFast(S, S, 6, 6, 4, rnd, 0.5, 4);
  for (let i = 0; i < S * S; i++) { const m = mott[i]; R[i] = 44 + m * 34; G[i] = 29 + m * 20; B[i] = 21 + m * 12; Hh[i] = (30 + m * 40) / 255; }
  // fine specks
  for (let i = 0; i < 9000; i++) {
    const px = rnd() * S, py = rnd() * S, sz = Math.max(0.8, (0.8 + rnd() * 1.6) * K * 1.3);
    const b = Math.floor(rnd() * 8), t = b / 7;
    const c = b < 4 ? [70 + t * 80, 40 + t * 40, 25 + t * 20] : [30 + (t - 0.5) * 40, 20 + (t - 0.5) * 24, 14 + (t - 0.5) * 16];
    const hv = (60 + Math.floor(rnd() * 4) * 20) / 255;
    paintEllipse(CH, [c[0], c[1], c[2], hv], S, S, px, py, sz * 0.5, sz * 0.5, 0, 1);
  }
  // needles (several layers: older + darker underneath, fresher on top)
  const needleCols = [[150, 74, 40], [172, 96, 52], [118, 58, 34], [84, 46, 30], [126, 104, 86], [160, 88, 46], [104, 70, 40]];
  const drawNeedles = (layer, n) => {
    for (let i = 0; i < n; i++) {
      const px = rnd() * S, py = rnd() * S;
      const a = rnd() * Math.PI * 2, l = (3 + rnd() * 6) * K;
      const c = needleCols[Math.floor(rnd() * needleCols.length)], wi = rnd() < 0.5 ? 0 : 1, hi = Math.floor(rnd() * 3);
      const ex = Math.cos(a) * l, ey = Math.sin(a) * l;
      const dim = 0.55 + layer * 0.22 + (wi ? 0.08 : 0);
      paintLine(CH, [c[0] * dim, c[1] * dim, c[2] * dim, (90 + layer * 50 + hi * 18) / 255], S, S, px - ex, py - ey, px + ex, py + ey, wi ? 1.35 : 1.0, 1);
    }
  };
  drawNeedles(0, 6000);
  drawNeedles(1, 6000);
  // twigs: gently bent sticks
  for (let i = 0; i < 120; i++) {
    const px = rnd() * S, py = rnd() * S, a = rnd() * Math.PI * 2, l = (12 + rnd() * 50) * K, bend = (rnd() - 0.5) * 0.6;
    const lw = Math.max(1, (1.5 + rnd() * 2.2) * K), g = 70 + rnd() * 40;
    const qx = px + Math.cos(a + bend) * l * 0.5, qy = py + Math.sin(a + bend) * l * 0.5, ex = px + Math.cos(a) * l, ey = py + Math.sin(a) * l;
    const pts = [];
    for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; pts.push([u * u * px + 2 * u * t * qx + t * t * ex, u * u * py + 2 * u * t * qy + t * t * ey]); }
    paintPolyline(C3, [g, g * 0.78, g * 0.62], S, S, pts, lw, 1);
    paintPolyline(H1, [235 / 255], S, S, pts, lw, 1);
  }
  // bark flakes
  for (let i = 0; i < 70; i++) {
    const px = rnd() * S, py = rnd() * S, r = (3 + rnd() * 6) * K, a = rnd() * 6.28;
    const g = 0.7 + rnd() * 0.5;
    paintEllipse(CH, [120 * g, 56 * g, 36 * g, 200 / 255], S, S, px, py, r * 1.4, r * 0.75, a, 1);
  }
  drawNeedles(2, 4500);
  // little redwood cones
  for (let i = 0; i < 46; i++) {
    const px = rnd() * S, py = rnd() * S, r = (3.5 + rnd() * 2.5) * K, a = rnd() * 6.28;
    paintEllipse(C3, [92, 52, 32], S, S, px, py, r * 1.3, r, a, 1);
    paintEllipse(H1, [1], S, S, px, py, r * 1.2, r * 1.2, 0, 1);
    const co = Math.cos(a), si = Math.sin(a);
    for (let k = -1; k <= 1; k++) paintLine(C3, [48, 26, 16], S, S, px + co * k * r * 0.5 + si * r, py + si * k * r * 0.5 - co * r, px + co * k * r * 0.5 - si * r, py + si * k * r * 0.5 + co * r, 0.6, 0.8);
    paintLine(C3, [48, 26, 16], S, S, px - co * r * 1.2, py - si * r * 1.2, px + co * r * 1.2, py + si * r * 1.2, 0.6, 0.8);
  }
  const h = blurField(Hh, S, S, 1, 1);
  const col = new Uint8Array(S * S * 4), orm = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    const v = h[i];
    const ao = 0.45 + 0.55 * smooth(0.1, 0.7, v);
    col[i * 4] = R[i]; col[i * 4 + 1] = G[i]; col[i * 4 + 2] = B[i]; col[i * 4 + 3] = 255;
    orm[i * 4] = ao * 255; orm[i * 4 + 1] = (0.92 - v * 0.12) * 255; orm[i * 4 + 2] = 0; orm[i * 4 + 3] = 255;
  }
  return {
    map: dataTex(col, S, S, { srgb: true, aniso }),
    normalMap: dataTex(normalFromHeight(h, S, S, 2.2), S, S, { aniso }),
    ormMap: dataTex(orm, S, S, { aniso }),
  };
}

/* ------------------------------------------------------------------ */
/* Moss: fuzzy, clumpy, yellow-green highlights                        */
/* ------------------------------------------------------------------ */
export function mossTextures(seed = 21, aniso = 8) {
  const S = 512;
  const rnd = mulberry32(seed);
  const base = fbmTile(S / 2, S / 2, 8, 8, 4, rnd, 0.55);
  const clump = fbmTileFast(S, S, 3, 3, 3, rnd);
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x; h[i] = clamp01(base[(y >> 1) * (S / 2) + (x >> 1)] * 0.7 + clump[i] * 0.3 + (hash01(i) - 0.5) * 0.25); }
  // fuzzy fronds: tiny bright strokes
  const fr = new Float32Array(S * S), FR = [fr], ONE = [1];
  for (let i = 0; i < 9000; i++) {
    const px = rnd() * S, py = rnd() * S, a = rnd() * 6.28, l = 1.5 + rnd() * 3.5;
    paintLine(FR, ONE, S, S, px, py, px + Math.cos(a) * l, py + Math.sin(a) * l, 1.1, 0.3 + Math.floor(rnd() * 3) * 0.2);
  }
  for (let i = 0; i < h.length; i++) h[i] = clamp01(h[i] * 0.75 + fr[i] * 0.35);
  const col = new Uint8Array(S * S * 4);
  const dark = [22, 40, 10], midc = [62, 92, 22], hi = [128, 150, 44];
  for (let i = 0; i < S * S; i++) {
    const v = h[i];
    let r, g, b;
    if (v < 0.5) { const t = v / 0.5; r = lerp(dark[0], midc[0], t); g = lerp(dark[1], midc[1], t); b = lerp(dark[2], midc[2], t); }
    else { const t = (v - 0.5) / 0.5; r = lerp(midc[0], hi[0], t); g = lerp(midc[1], hi[1], t); b = lerp(midc[2], hi[2], t); }
    const k = 0.85 + clump[i] * 0.3;
    col[i * 4] = r * k; col[i * 4 + 1] = g * k; col[i * 4 + 2] = b * k; col[i * 4 + 3] = v * 255;
  }
  return {
    map: dataTex(col, S, S, { srgb: true, aniso }),
    normalMap: dataTex(normalFromHeight(h, S, S, 2.5), S, S, { aniso }),
  };
}

/* ------------------------------------------------------------------ */
/* Fern atlas: 4 cells of 256x512. 0,1 sword fern, 2 lady fern, 3 deer */
/* ------------------------------------------------------------------ */
export const FERN_WIDTHS = [0.26, 0.24, 0.36, 0.16];

function drawFrond(ctx, cell, type, seed, mode) {
  const rnd = mulberry32(seed);
  const CW = 256, CH = 512;
  const physW = FERN_WIDTHS[type];
  // drawing units: 1u = 1/512 m along the frond; x is stretched to the cell width
  const sx = (CW / physW) / 512;
  ctx.save();
  ctx.translate(cell * CW + CW / 2, CH);
  ctx.scale(sx, -1); // y up, x in drawing units
  const pal = [
    { base: [26, 60, 20], tip: [58, 104, 34], vein: [70, 110, 40] },
    { base: [24, 54, 18], tip: [70, 100, 30], vein: [80, 112, 44] },
    { base: [62, 112, 30], tip: [128, 166, 58], vein: [150, 180, 80] },
    { base: [30, 70, 24], tip: [70, 116, 40], vein: [90, 130, 50] },
  ][type];
  const colAt = (t, k = 1) => {
    const r = lerp(pal.base[0], pal.tip[0], t) * k, g = lerp(pal.base[1], pal.tip[1], t) * k, b = lerp(pal.base[2], pal.tip[2], t) * k;
    return mode === 'alpha' ? 'rgba(255,255,255,1)' : `rgb(${r | 0},${g | 0},${b | 0})`;
  };
  const L = 500;
  const rach = (t) => Math.sin(t * Math.PI) * 4;
  const brown = type === 1 ? 0.25 : 0;
  // stipe/rachis
  ctx.lineCap = 'round';
  ctx.strokeStyle = mode === 'alpha' ? 'white' : `rgb(${pal.vein[0] * 0.8 | 0},${pal.vein[1] * 0.8 | 0},${pal.vein[2] * 0.7 | 0})`;
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(rach(0), 0); for (let i = 1; i <= 20; i++) ctx.lineTo(rach(i / 20), (i / 20) * L); ctx.stroke();
  const maxHalf = (physW * 512) / 2 - 2;
  if (type === 0 || type === 1 || type === 3) {
    const pairs = type === 3 ? 34 : 38;
    const start = type === 3 ? 0.04 : 0.1;
    for (let i = 0; i < pairs; i++) {
      const t = start + (1 - start) * (i + 0.5) / pairs;
      const prof = Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.88 + 0.1)), 0.75) * (1 - 0.15 * t);
      const len = maxHalf * prof * (0.9 + rnd() * 0.12);
      for (const side of [-1, 1]) {
        const y0 = t * L + (side > 0 ? 3 : -2);
        const x0 = rach(t);
        const ang = (type === 3 ? 82 : 66 - 18 * t + (rnd() - 0.5) * 6) * Math.PI / 180;
        const dx = Math.sin(ang) * side, dy = Math.cos(ang);
        const w = type === 3 ? 6.5 : 7 + 3 * prof;
        const nx = -dy * side, ny = dx * side; // normal (pointing toward tip side)
        const tipx = x0 + dx * len, tipy = y0 + dy * len;
        const k = 0.85 + rnd() * 0.25;
        const tt = clamp01(t + (rnd() - 0.5) * 0.2);
        let fill = colAt(tt, k);
        if (mode !== 'alpha' && brown > 0 && rnd() < brown * (0.3 + t)) fill = `rgb(${(110 + rnd() * 40) | 0},${(90 + rnd() * 30) | 0},${(40 + rnd() * 10) | 0})`;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        // upper edge with serrations
        const steps = 7;
        for (let s = 1; s <= steps; s++) {
          const u = s / steps;
          const wid = w * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)) * (s === 1 && type !== 3 ? 1.6 : 1);
          const px = x0 + dx * len * u + nx * wid, py = y0 + dy * len * u + ny * wid;
          ctx.lineTo(px, py);
          if (type !== 3 && s < steps) ctx.lineTo(px + dx * 2.5 + nx * 1.5, py + dy * 2.5 + ny * 1.5);
        }
        ctx.lineTo(tipx, tipy);
        for (let s = steps; s >= 1; s--) {
          const u = s / steps;
          const wid = w * 0.8 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1));
          ctx.lineTo(x0 + dx * len * u - nx * wid, y0 + dy * len * u - ny * wid);
        }
        ctx.closePath(); ctx.fill();
        if (mode !== 'alpha') {
          ctx.strokeStyle = `rgba(${pal.vein[0]},${pal.vein[1]},${pal.vein[2]},0.55)`; ctx.lineWidth = 1.1;
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + dx * len * 0.92, y0 + dy * len * 0.92); ctx.stroke();
        }
      }
    }
  } else {
    // lady fern: bipinnate, lacy
    const pairs = 26;
    for (let i = 0; i < pairs; i++) {
      const t = 0.08 + 0.92 * (i + 0.5) / pairs;
      const prof = Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.03)), 1.1);
      const len = maxHalf * prof * (0.9 + rnd() * 0.12);
      for (const side of [-1, 1]) {
        const y0 = t * L + (side > 0 ? 4 : -3);
        const x0 = rach(t);
        const ang = (72 - 22 * t + (rnd() - 0.5) * 6) * Math.PI / 180;
        const dx = Math.sin(ang) * side, dy = Math.cos(ang);
        const nx = -dy * side, ny = dx * side;
        const k = 0.85 + rnd() * 0.25;
        ctx.strokeStyle = mode === 'alpha' ? 'white' : colAt(t, k * 0.9);
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + dx * len, y0 + dy * len); ctx.stroke();
        const lobes = Math.max(3, Math.floor(len / 6));
        for (let s = 0; s < lobes; s++) {
          const u = (s + 0.6) / lobes;
          const lw = (1 - u * 0.75) * 7.5 * (0.6 + prof * 0.5);
          for (const ls of [-1, 1]) {
            const px = x0 + dx * len * u, py = y0 + dy * len * u;
            const ex = px + (nx * ls * 0.9 + dx * 0.5) * lw, ey = py + (ny * ls * 0.9 + dy * 0.5) * lw;
            ctx.fillStyle = colAt(clamp01(t * 0.7 + u * 0.3), k * (0.9 + rnd() * 0.2));
            ctx.beginPath(); ctx.ellipse((px + ex) / 2, (py + ey) / 2, lw * 0.62, lw * 0.34, Math.atan2(ey - py, ex - px), 0, 6.283); ctx.fill();
          }
        }
      }
    }
  }
  ctx.restore();
}

export function fernAtlas(seed = 31, aniso = 8) {
  const W = 1024, H = 512;
  const [cc, cx] = makeCanvas(W, H);
  const [ac, ax] = makeCanvas(W, H);
  const mean = ['rgb(40,80,26)', 'rgb(42,74,24)', 'rgb(96,140,44)', 'rgb(48,90,30)'];
  for (let k = 0; k < 4; k++) { cx.fillStyle = mean[k]; cx.fillRect(k * 256, 0, 256, H); }
  for (let k = 0; k < 4; k++) {
    drawFrond(cx, k, k, seed + k * 101, 'color');
    drawFrond(ax, k, k, seed + k * 101, 'alpha');
  }
  return foliageTex(cx, ax, W, H, aniso);
}

/* ------------------------------------------------------------------ */
/* Redwood sorrel (Oxalis oregana) trefoil clusters                     */
/* ------------------------------------------------------------------ */
export function sorrelTex(seed = 41, aniso = 8) {
  // 2 x 2 atlas, one redwood-sorrel trefoil per cell (fresh, deep, folded, sun-yellowed)
  const S = 512, C = 256;
  const rnd = mulberry32(seed);
  const [cc, cx] = makeCanvas(S, S);
  const [ac, ax] = makeCanvas(S, S);
  cx.fillStyle = 'rgb(40,72,26)'; cx.fillRect(0, 0, S, S);
  const leaflet = (ctx, s, w) => {
    // obcordate leaflet, notch outward
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-s * 0.5 * w, s * 0.22, -s * 0.78 * w, s * 0.92, -s * 0.3 * w, s * 1.0);
    ctx.quadraticCurveTo(-s * 0.07, s * 1.01, 0, s * 0.84);
    ctx.quadraticCurveTo(s * 0.07, s * 1.01, s * 0.3 * w, s * 1.0);
    ctx.bezierCurveTo(s * 0.78 * w, s * 0.92, s * 0.5 * w, s * 0.22, 0, 0);
    ctx.fill();
  };
  const styles = [
    { a: [52, 98, 30], b: [80, 132, 44], w: 1.0, blotch: 0.32 },
    { a: [34, 70, 24], b: [56, 100, 34], w: 1.0, blotch: 0.18 },
    { a: [46, 88, 28], b: [70, 118, 40], w: 0.62, blotch: 0.25 },
    { a: [70, 98, 32], b: [112, 138, 52], w: 0.92, blotch: 0.3 },
  ];
  styles.forEach((st, k) => {
    const ox = (k % 2) * C + C / 2, oy = Math.floor(k / 2) * C + C / 2;
    const L = C * 0.47, rot = rnd() * 6.28;
    for (const [ctx, mode] of [[cx, 'c'], [ax, 'a']]) {
      ctx.save(); ctx.translate(ox, oy); ctx.rotate(rot);
      for (let j = 0; j < 3; j++) {
        ctx.save(); ctx.rotate(j * 2.094 + (rnd() - 0.5) * 0.15);
        const s2 = L * (0.92 + rnd() * 0.08);
        if (mode === 'a') ctx.fillStyle = 'white';
        else {
          const g = ctx.createLinearGradient(0, 0, 0, s2);
          g.addColorStop(0, `rgb(${st.a.join(',')})`);
          g.addColorStop(0.8, `rgb(${st.b.join(',')})`);
          g.addColorStop(1, `rgb(${st.a.map((v) => (v * 0.85) | 0).join(',')})`);
          ctx.fillStyle = g;
        }
        leaflet(ctx, s2, st.w);
        if (mode === 'c') {
          // pale central blotch, fine midrib and veins
          ctx.fillStyle = `rgba(185,210,140,${st.blotch})`;
          ctx.beginPath(); ctx.ellipse(0, s2 * 0.42, s2 * 0.1 * st.w, s2 * 0.3, 0, 0, 6.28); ctx.fill();
          ctx.strokeStyle = 'rgba(30,55,18,0.45)'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(0, 3); ctx.lineTo(0, s2 * 0.8); ctx.stroke();
          ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(30,55,18,0.25)';
          ctx.beginPath();
          for (let v = 1; v < 5; v++) { const yy = s2 * v * 0.17; ctx.moveTo(0, yy); ctx.lineTo(-s2 * 0.28 * st.w, yy + s2 * 0.12); ctx.moveTo(0, yy); ctx.lineTo(s2 * 0.28 * st.w, yy + s2 * 0.12); }
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.restore();
    }
  });
  return foliageTex(cx, ax, S, S, aniso);
}

/* ------------------------------------------------------------------ */
/* Redwood spray atlas for canopy (2 cells of 512x512)                  */
/* ------------------------------------------------------------------ */
export function sprayAtlas(seed = 51, aniso = 4) {
  // two cells (256 x 256): a flattened, drooping redwood branch spray seen from any side
  const W = 512, H = 256, C = 256;
  const rnd = mulberry32(seed);
  const R = new Float32Array(W * H).fill(30), G = new Float32Array(W * H).fill(48), B = new Float32Array(W * H).fill(22), A = new Float32Array(W * H);
  const RGBA = [R, G, B, A];
  const NB = 5;
  const bandCol = Array.from({ length: NB }, (_, b) => { const g = b / (NB - 1); return [28 + 40 * g, 50 + 52 * g, 26 + 14 * g, 1]; });
  const TWIG = [62, 46, 30, 1];
  let clip = null;
  const twigSegs = [], needles = [];
  // a twig with two ranks of short flat needles
  const twig = (x, y, ang, len, light) => {
    const steps = Math.max(2, Math.ceil(len / 4));
    const st = len / steps;
    for (let s = 0; s < steps; s++) {
      const nx = x + Math.cos(ang) * st, ny = y + Math.sin(ang) * st;
      twigSegs.push([x, y, nx, ny]);
      const t = s / steps;
      const nl = (3.2 + 2.6 * Math.sin(Math.PI * Math.min(1, 0.15 + t))) * (0.85 + rnd() * 0.3);
      const b = Math.min(NB - 1, Math.max(0, Math.floor(light * NB + (t > 0.75 ? 1 : 0) + (rnd() - 0.5) * 1.2)));
      for (const sd of [-1, 1]) {
        const na = ang + sd * (1.05 + (rnd() - 0.5) * 0.35);
        needles.push([x, y, x + Math.cos(na) * nl, y + Math.sin(na) * nl, b]);
      }
      ang += (rnd() - 0.5) * 0.18;
      x = nx; y = ny;
    }
  };
  for (let cell = 0; cell < 2; cell++) {
    const ox = cell * C;
    twigSegs.length = 0; needles.length = 0;
    // main axis across the cell, gently arched
    const ax0 = ox + 16, ay0 = 128 + (rnd() - 0.5) * 24, ax1 = ox + C - 44, ay1 = 128 + (rnd() - 0.5) * 30;
    const n = 14 + cell * 3;
    let prev = [ax0, ay0];
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const px = ax0 + (ax1 - ax0) * t, py = ay0 + (ay1 - ay0) * t - Math.sin(Math.PI * t) * 10;
      twigSegs.push([prev[0], prev[1], px, py]); prev = [px, py];
      // alternate laterals, longest in the middle (ovate spray)
      const reach = 34 + 62 * Math.sin(Math.PI * Math.min(1, t * 1.05)) * (0.75 + rnd() * 0.45);
      const dir = Math.atan2(ay1 - ay0, ax1 - ax0);
      for (const sd of (i % 2 ? [1, -1] : [-1, 1])) {
        if (rnd() < 0.12) continue;
        const la = dir + sd * (0.75 + rnd() * 0.45);
        const lx = px, ly = py;
        const lt = 0.35 + 0.6 * t + (sd < 0 ? 0.15 : 0);
        twig(lx, ly, la, reach, Math.min(0.99, lt));
        // sub-laterals
        const ns = Math.floor(reach / 18);
        for (let k = 1; k <= ns; k++) {
          const f = k / (ns + 1);
          const sx2 = lx + Math.cos(la) * reach * f, sy2 = ly + Math.sin(la) * reach * f;
          const sa = la + (k % 2 ? 1 : -1) * (0.7 + rnd() * 0.4);
          twig(sx2, sy2, sa, reach * (0.42 - f * 0.25) * (0.7 + rnd() * 0.5), Math.min(0.99, lt + 0.1));
        }
      }
    }
    // twigs first, then needles band by band (as the canvas version stroked them)
    clip = [ox + 2, 2, ox + C - 2, H - 2];
    for (const [x0, y0, x1, y1] of twigSegs) paintLine(RGBA, TWIG, W, H, x0, y0, x1, y1, 1.6, 1, clip);
    for (let bb = 0; bb < NB; bb++) for (const nd of needles) if (nd[4] === bb) paintLine(RGBA, bandCol[bb], W, H, nd[0], nd[1], nd[2], nd[3], 1.5, 1, clip);
  }
  return fieldsToFoliageTex(R, G, B, A, W, H, aniso);
}

/* ------------------------------------------------------------------ */
/* Canopy gobo: pools of sun (in canopy-plane uv) + random flecks        */
/* ------------------------------------------------------------------ */
export function goboTexture(pools, seed = 61) {
  const S = 1024;
  const rnd = mulberry32(seed);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = 'rgb(0,0,0)'; x.fillRect(0, 0, S, S);
  x.globalCompositeOperation = 'lighter';
  const spr = blobSprite();
  const blob = (px, py, r, a) => { x.globalAlpha = Math.min(1, a); x.drawImage(spr, px - r, py - r, r * 2, r * 2); };
  // scattered small sun flecks everywhere
  for (let i = 0; i < 2600; i++) blob(rnd() * S, rnd() * S, 0.8 + rnd() * 2.2, 0.25 + rnd() * 0.5);
  // pools: a cluster of dapples that adds up to a soft-edged patch
  for (const p of pools) {
    const px = p.u * S, py = p.v * S, R = p.r * S;
    blob(px, py, R * 1.25, 0.35 * p.k);
    const n = Math.ceil(30 + R * 4);
    for (let i = 0; i < n; i++) {
      const rr = Math.sqrt(rnd()) * R, a = rnd() * 6.283;
      blob(px + Math.cos(a) * rr * (p.sx || 1), py + Math.sin(a) * rr, R * (0.12 + rnd() * 0.22), (0.35 + rnd() * 0.5) * p.k);
    }
  }
  x.globalCompositeOperation = 'source-over';
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  return t;
}

/* ------------------------------------------------------------------ */
/* Tileable fbm noise for mist (R: large, G: detail)                    */
/* ------------------------------------------------------------------ */
export function mistNoise(seed = 71) {
  const S = 256;
  const rnd = mulberry32(seed);
  const a = fbmTileFast(S, S, 4, 4, 5, rnd, 0.55, 2);
  const b = fbmTileFast(S, S, 8, 8, 4, rnd, 0.5, 2);
  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { out[i * 4] = a[i] * 255; out[i * 4 + 1] = b[i] * 255; out[i * 4 + 2] = 0; out[i * 4 + 3] = 255; }
  return dataTex(out, S, S, { aniso: 1 });
}

/* ------------------------------------------------------------------ */
/* Butterfly wing (western tiger swallowtail)                           */
/* ------------------------------------------------------------------ */
export function wingTex() {
  const S = 256;
  const [cc, cx] = makeCanvas(S, S);
  const [ac, ax] = makeCanvas(S, S);
  cx.fillStyle = 'rgb(20,16,10)'; cx.fillRect(0, 0, S, S);
  const shape = (ctx) => {
    // right wing, body at x=0; fore-wing up, hind-wing with tail down
    ctx.beginPath();
    ctx.moveTo(4, 128);
    ctx.bezierCurveTo(60, 20, 200, 4, 248, 30);
    ctx.bezierCurveTo(236, 80, 200, 120, 120, 132);
    ctx.bezierCurveTo(190, 150, 200, 200, 150, 226);
    ctx.lineTo(140, 254);
    ctx.lineTo(126, 228);
    ctx.bezierCurveTo(80, 230, 30, 190, 4, 140);
    ctx.closePath();
  };
  ax.fillStyle = 'white'; shape(ax); ax.fill();
  cx.save(); shape(cx); cx.clip();
  cx.fillStyle = 'rgb(250,206,60)'; cx.fillRect(0, 0, S, S);
  cx.strokeStyle = 'rgb(18,14,10)'; cx.lineCap = 'round';
  for (const [x0, y0, x1, y1, w] of [[30, 100, 90, 20, 12], [80, 112, 150, 22, 10], [130, 120, 200, 28, 8], [10, 128, 40, 60, 14], [40, 140, 120, 220, 10]]) {
    cx.lineWidth = w; cx.beginPath(); cx.moveTo(x0, y0); cx.lineTo(x1, y1); cx.stroke();
  }
  // black border with yellow spots
  cx.lineWidth = 26; cx.strokeStyle = 'rgb(16,12,8)'; shape(cx); cx.stroke();
  cx.fillStyle = 'rgb(250,206,60)';
  for (let i = 0; i < 9; i++) { cx.beginPath(); cx.arc(60 + i * 20, 22 + i * 1.2, 3, 0, 6.28); cx.fill(); }
  cx.fillStyle = 'rgb(70,110,200)'; cx.beginPath(); cx.arc(140, 200, 6, 0, 6.28); cx.fill();
  cx.fillStyle = 'rgb(230,110,30)'; cx.beginPath(); cx.arc(126, 212, 5, 0, 6.28); cx.fill();
  cx.restore();
  return foliageTex(cx, ax, S, S, 1);
}
