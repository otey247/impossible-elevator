import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { FONT_DISPLAY, FONT_MONO } from '../../cab/textures.js';

const SERIF = '"Playfair Display", "Bodoni 72", Didot, Georgia, "Times New Roman", serif';

export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function tex(c, { srgb = true, aniso = 8, repeat = null } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

/** Blotchy age: tea-coloured stains, foxing and grime over whatever is on the canvas. */
function age(ctx, W, H, rnd, k = 1) {
  for (let i = 0; i < 26 * k; i++) {
    const x = rnd() * W, y = rnd() * H, r = 20 + rnd() * W * 0.18;
    const g = ctx.createRadialGradient(x, y, r * 0.6, x, y, r);
    g.addColorStop(0, 'rgba(120,85,40,0.0)'); g.addColorStop(0.85, `rgba(110,72,30,${0.12 + rnd() * 0.18})`); g.addColorStop(1, 'rgba(110,72,30,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  for (let i = 0; i < 400 * k; i++) { ctx.fillStyle = `rgba(90,60,30,${rnd() * 0.25})`; ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 3); }
}

/** The front page that dates the floor: HALCYON HOUSE CLOSES, Thursday 16 October 2064. */
export function newspaperCanvas() {
  const W = 1024, H = 1400, c = canvas(W, H), ctx = c.getContext("2d", { willReadFrequently: true }); // the photo gets a grain pass (one readback)
  const rnd = mulberry32(2064);
  ctx.fillStyle = '#d8ccb0'; ctx.fillRect(0, 0, W, H);
  const ink = '#1d1a16';
  ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = `900 112px ${SERIF}`;
  ctx.fillText('The Evening Meridian', W / 2, 140);
  ctx.fillRect(50, 168, W - 100, 5); ctx.fillRect(50, 178, W - 100, 2);
  ctx.font = `600 26px ${FONT_MONO}`;
  ctx.textAlign = 'left'; ctx.fillText('THURSDAY · 16 OCTOBER · 2064', 56, 212);
  ctx.textAlign = 'right'; ctx.fillText('VOL. CXXXIII · Nº 41 · 4 CR', W - 56, 212);
  ctx.fillRect(50, 228, W - 100, 2);
  ctx.textAlign = 'center';
  ctx.font = `900 138px ${FONT_DISPLAY}`;
  ctx.fillText('HALCYON HOUSE', W / 2, 380);
  ctx.fillText('CLOSES', W / 2, 520);
  ctx.font = `italic 600 46px ${SERIF}`;
  ctx.fillText('Lift car Nº ∞ sealed after passenger vanishes', W / 2, 600);
  ctx.fillRect(50, 628, W - 100, 2);
  // photo: the hotel facade at night, grainy
  const px = 56, py = 650, pw = 560, ph = 400;
  ctx.fillStyle = '#2b2722'; ctx.fillRect(px, py, pw, ph);
  ctx.fillStyle = '#4a443b';
  ctx.beginPath(); ctx.moveTo(px + 140, py + ph); ctx.lineTo(px + 140, py + 120); ctx.lineTo(px + 200, py + 120); ctx.lineTo(px + 200, py + 70); ctx.lineTo(px + 240, py + 70); ctx.lineTo(px + 240, py + 20);
  ctx.lineTo(px + 320, py + 20); ctx.lineTo(px + 320, py + 70); ctx.lineTo(px + 360, py + 70); ctx.lineTo(px + 360, py + 120); ctx.lineTo(px + 420, py + 120); ctx.lineTo(px + 420, py + ph); ctx.fill();
  ctx.fillStyle = '#8a8170';
  for (let y = py + 140; y < py + ph - 60; y += 26) for (let x = px + 156; x < px + 404; x += 22) if (rnd() < 0.18) ctx.fillRect(x, y, 9, 12);
  ctx.fillStyle = '#16130f'; ctx.fillRect(px + 250, py + ph - 70, 60, 70); // boarded entrance
  ctx.strokeStyle = '#6a6252'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(px + 250, py + ph - 70); ctx.lineTo(px + 310, py + ph); ctx.moveTo(px + 310, py + ph - 70); ctx.lineTo(px + 250, py + ph); ctx.stroke();
  const id = ctx.getImageData(px, py, pw, ph);
  for (let i = 0; i < id.data.length; i += 4) { const n = (rnd() - 0.5) * 50; id.data[i] += n; id.data[i + 1] += n; id.data[i + 2] += n; }
  ctx.putImageData(id, px, py);
  ctx.fillStyle = ink; ctx.font = `italic 500 22px ${SERIF}`; ctx.textAlign = 'left';
  ctx.fillText('The Halcyon, boarded up on Tuesday night.', px, py + ph + 30);
  // body columns of type
  const col = (x0, y0, w, lines, first = '') => {
    ctx.font = `500 21px ${SERIF}`; ctx.fillStyle = ink;
    let y = y0;
    if (first) { ctx.font = `700 24px ${SERIF}`; ctx.fillText(first, x0, y); y += 32; ctx.font = `500 21px ${SERIF}`; }
    for (let i = 0; i < lines; i++) {
      let x = x0; const end = x0 + w - (i % 9 === 8 ? w * 0.4 : 0);
      while (x < end - 20) { const ww = 14 + rnd() * 56; if (x + ww > end) break; ctx.fillRect(x, y - 13, ww, 11); x += ww + 8; }
      y += 27;
    }
  };
  col(640, 670, 330, 15, 'The last guest');
  ctx.font = `500 21px ${SERIF}`;
  ctx.fillText('"It went down to the', 640, 1110); ctx.fillText('basement and came back', 640, 1137); ctx.fillText('up empty," said a porter.', 640, 1164);
  col(640, 1200, 330, 6);
  col(56, 1120, 260, 9);
  col(340, 1120, 276, 9);
  ctx.fillRect(626, 650, 2, 700);
  age(ctx, W, H, rnd, 1.2);
  // fold crease + water tide line
  ctx.fillStyle = 'rgba(60,40,20,0.25)'; ctx.fillRect(0, H / 2 - 2, W, 4);
  ctx.strokeStyle = 'rgba(90,60,25,0.45)'; ctx.lineWidth = 5; ctx.beginPath();
  for (let x = 0; x <= W; x += 16) ctx.lineTo(x, H * 0.82 + Math.sin(x * 0.02) * 22 + rnd() * 8); ctx.stroke();
  ctx.fillStyle = 'rgba(70,48,20,0.22)'; ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 16) ctx.lineTo(x, H * 0.82 + Math.sin(x * 0.02) * 22); ctx.lineTo(W, H); ctx.fill();
  return c;
}

/** A dropped staff badge. */
export function badgeCanvas() {
  const W = 512, H = 320, c = canvas(W, H), ctx = c.getContext('2d');
  const rnd = mulberry32(13);
  const r = 26;
  ctx.fillStyle = '#e9e1cf';
  ctx.beginPath(); ctx.roundRect(4, 4, W - 8, H - 8, r); ctx.fill();
  ctx.fillStyle = '#0f3b3c'; ctx.beginPath(); ctx.roundRect(4, 4, W - 8, 74, [r, r, 0, 0]); ctx.fill();
  ctx.fillStyle = '#d6b066'; ctx.font = `800 34px ${FONT_DISPLAY}`; ctx.textAlign = 'left'; ctx.letterSpacing = '6px';
  ctx.fillText('HALCYON HOUSE', 28, 54); ctx.letterSpacing = '0px';
  ctx.font = `700 16px ${FONT_MONO}`; ctx.textAlign = 'right'; ctx.fillText('STAFF', W - 28, 50);
  // photo
  ctx.fillStyle = '#8e8a80'; ctx.fillRect(28, 98, 150, 186);
  ctx.fillStyle = '#4c4943'; ctx.beginPath(); ctx.arc(103, 168, 42, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(103, 290, 70, 72, 0, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(233,225,207,0.55)'; ctx.fillRect(28, 150, 150, 26); // face washed out by water
  ctx.textAlign = 'left'; ctx.fillStyle = '#1d1a16';
  ctx.font = `800 38px ${FONT_DISPLAY}`; ctx.fillText('M. ARDEN', 200, 140);
  ctx.font = `600 22px ${FONT_DISPLAY}`; ctx.fillText('LIFT ATTENDANT', 200, 176);
  ctx.font = `700 26px ${FONT_MONO}`; ctx.fillText('Nº 0013', 200, 222);
  ctx.font = `500 16px ${FONT_MONO}`; ctx.fillText('ISSUED 03·2061  ·  CAR ∞', 200, 252);
  for (let i = 0; i < 46; i++) { const w = 1 + Math.floor(rnd() * 4); ctx.fillRect(200 + i * 6.4, 266, w, 22); }
  age(ctx, W, H, rnd, 0.5);
  return c;
}

/** Vertical stains: water running down from the ceiling, rust bleeding from steel. Alpha texture. */
export function streakCanvas({ w = 512, h = 1024, seed = 1, color = [70, 48, 26], n = 22, maxA = 0.55, top = true } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  const [r, g, b] = color;
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, ww = 4 + rnd() * 34, len = h * (0.2 + rnd() * 0.75);
    const y0 = top ? 0 : rnd() * h * 0.5;
    const gr = ctx.createLinearGradient(0, y0, 0, y0 + len);
    const a = maxA * (0.3 + rnd() * 0.7);
    gr.addColorStop(0, `rgba(${r},${g},${b},${a})`); gr.addColorStop(0.7, `rgba(${r},${g},${b},${a * 0.6})`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.moveTo(x - ww / 2, y0);
    for (let k = 0; k <= 10; k++) { const t = k / 10; ctx.lineTo(x - ww / 2 * (1 - t * 0.7) + Math.sin(t * 9 + i) * 3, y0 + t * len); }
    for (let k = 10; k >= 0; k--) { const t = k / 10; ctx.lineTo(x + ww / 2 * (1 - t * 0.7) + Math.sin(t * 9 + i) * 3, y0 + t * len); }
    ctx.fill();
    // a darker tide line at the head of the stain
    ctx.fillStyle = `rgba(${r * 0.6},${g * 0.6},${b * 0.6},${a * 0.8})`; ctx.fillRect(x - ww / 2, y0, ww, 3 + rnd() * 5);
  }
  // blotches
  for (let i = 0; i < n * 2; i++) {
    const x = rnd() * w, y = rnd() * h * (top ? 0.35 : 1), rr = 6 + rnd() * 40;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, rr);
    gr.addColorStop(0, `rgba(${r},${g},${b},${maxA * 0.5 * rnd()})`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = gr; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
  }
  return c;
}

/** Moss / mould patches with alpha (for floor corners and wall bases). */
export function mossCanvas(seed = 3, size = 512) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  for (let i = 0; i < 900; i++) {
    const a = rnd() * Math.PI * 2, d = Math.pow(rnd(), 0.7) * size * 0.45;
    const x = size / 2 + Math.cos(a) * d, y = size / 2 + Math.sin(a) * d * 0.8;
    const r = 2 + rnd() * 10 * (1 - d / (size * 0.5));
    const gch = 60 + Math.floor(rnd() * 60);
    ctx.fillStyle = `rgba(${30 + Math.floor(rnd() * 30)},${gch},${20 + Math.floor(rnd() * 20)},${0.25 + rnd() * 0.6})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  return c;
}

/** Concrete for the shaft walls (greyscale, tiling). */
export function concreteCanvas(seed = 9, size = 512) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.fillStyle = '#5a5650'; ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 3000; i++) { const v = 60 + Math.floor(rnd() * 70); ctx.fillStyle = `rgba(${v},${v - 3},${v - 8},${0.08 + rnd() * 0.2})`; ctx.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 6, 1 + rnd() * 6); }
  for (let i = 0; i < 40; i++) { const x = rnd() * size; ctx.fillStyle = `rgba(40,30,20,${0.05 + rnd() * 0.12})`; ctx.fillRect(x, 0, 2 + rnd() * 12, size); }
  ctx.fillStyle = 'rgba(30,28,25,0.5)'; ctx.fillRect(0, size - 3, size, 3); // formwork seam
  return c;
}
