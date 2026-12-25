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

/** An old web, gathering dust, spun out from the lower left corner. */
export function webCanvas(size = 512) {
  const c = canvas(size, size), x = c.getContext('2d'), rnd = mulberry32(8), N = 15;
  const spoke = (i) => ((i + 0.35 * Math.sin(i * 7.1)) / (N - 1)) * (Math.PI / 2), reach = (i) => size * (0.80 + 0.2 * Math.sin(i * 2.9)) / (Math.cos(spoke(i)) + Math.sin(spoke(i)));
  x.translate(0, size); x.scale(1, -1); x.strokeStyle = '#fff'; x.lineCap = 'round';
  const at = (i, d) => [Math.cos(spoke(i)) * d, Math.sin(spoke(i)) * d];
  for (let i = 0; i < N; i++) { x.globalAlpha = 0.35 + rnd() * 0.3; x.lineWidth = 0.8 + rnd() * 0.8; x.beginPath(); x.moveTo(0, 0); x.lineTo(...at(i, reach(i))); x.stroke(); }
  for (let k = 3; k < 38; k++) for (let i = 0; i < N - 1; i++) {
    if (rnd() < 0.20 + k * 0.006) continue; // torn long ago
    const d = k * size * 0.026 + rnd() * 4, e = d + (rnd() - 0.5) * 9;
    if (d > reach(i) || e > reach(i + 1)) continue;
    const p = at(i, d), q = at(i + 1, e), m = 0.90 - 0.05 * rnd();
    x.globalAlpha = 0.16 + rnd() * 0.28; x.lineWidth = 0.6 + rnd() * 0.7;
    x.beginPath(); x.moveTo(...p); x.quadraticCurveTo(((p[0] + q[0]) / 2) * m, ((p[1] + q[1]) / 2) * m, ...q); x.stroke();
  }
  // dust and what the spider left
  for (let i = 0; i < 260; i++) { const a = rnd() * 1.57, d = Math.pow(rnd(), 1.3) * size * 0.85; x.globalAlpha = 0.10 + rnd() * 0.45; x.fillStyle = '#fff'; x.beginPath(); x.arc(Math.cos(a) * d, Math.sin(a) * d, 0.6 + rnd() * rnd() * 3.4, 0, 6.283); x.fill(); }
  const g = x.createRadialGradient(0, 0, 0, 0, 0, size * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0.42)'); g.addColorStop(0.35, 'rgba(255,255,255,0.13)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.globalAlpha = 1; x.fillStyle = g; x.fillRect(0, 0, size, size);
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
