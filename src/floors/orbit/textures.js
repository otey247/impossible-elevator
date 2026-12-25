import * as THREE from 'three';
import { mulberry32, Simplex } from '../../core/noise.js';

/* The few station textures that are drawn rather than baked: solar cells, stencils, a lit window. */

function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function texture(c, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

/**
 * Two metres square of solar blanket. `front` is the dark face,
 * `back` what the Sun shows when it shines through: opaque cells on glowing amber film.
 */
export function solarTextures() {
  const S = 512, n = 12, k = S / n, rnd = mulberry32(11); // two metres: twelve cells across, hinged every other row
  const [front, f] = canvas(S), [back, b] = canvas(S);
  f.fillStyle = '#8d6a3c'; f.fillRect(0, 0, S, S);
  b.fillStyle = '#ffd695'; b.fillRect(0, 0, S, S);
  const cell = (x, i, j, m, cut) => {
    const x0 = i * k + m, y0 = j * k + m, w = k - m * 2, h = k - m * 2;
    x.beginPath(); x.moveTo(x0 + cut, y0); x.lineTo(x0 + w - cut, y0); x.lineTo(x0 + w, y0 + cut); x.lineTo(x0 + w, y0 + h - cut); x.lineTo(x0 + w - cut, y0 + h); x.lineTo(x0 + cut, y0 + h); x.lineTo(x0, y0 + h - cut); x.lineTo(x0, y0 + cut); x.fill();
  };
  for (let j = 0; j < n; j++) {
    const row = rnd();
    for (let i = 0; i < n; i++) {
      const v = rnd() * 0.5 + row * 0.5;
      f.fillStyle = `rgb(${14 + v * 12},${20 + v * 14},${52 + v * 26})`; cell(f, i, j, 0.9, 6.5);
      f.fillStyle = 'rgba(160,170,195,0.32)'; for (let q = 1; q < 6; q++) f.fillRect(i * k + 2, j * k + q * k / 6, k - 4, 0.6);
      b.fillStyle = `rgb(${128 + v * 50},${72 + v * 32},${26 + v * 16})`; cell(b, i, j, 2.5, 7.5);
      b.fillStyle = 'rgba(255,206,130,0.28)'; b.fillRect(i * k + k * 0.46, j * k + 4, 2.5, k - 8); // wiring
    }
  }
  for (let j = 0; j < n; j += 2) {
    f.fillStyle = '#b98f52'; f.fillRect(0, j * k - 1.5, S, 3); f.fillStyle = 'rgba(20,14,8,0.6)'; f.fillRect(0, j * k, S, 1);
    b.fillStyle = '#3a200c'; b.fillRect(0, j * k - 3, S, 6);
  }
  for (const i of [0, 6]) { b.fillStyle = '#6e431c'; b.fillRect(i * k - 2.5, 0, 5, S); }
  return { front: texture(front), back: texture(back) };
}

/** Stencils and markings on one sheet. `DECAL` gives each one's corner and size in the sheet, and its proportions. */
export const DECAL = {
  number: [0, 0.5, 0.25, 0.5], hazard: [0.25, 0.875, 0.75, 0.125], tether: [0.25, 0.75, 0.375, 0.125], platform: [0.625, 0.75, 0.375, 0.125],
  line: [0.25, 0.70, 0.75, 0.03], name: [0.25, 0.30, 0.75, 0.16], flight: [0.25, 0.16, 0.75, 0.1], arrow: [0.25, 0.5, 0.125, 0.1875], plate: [0, 0.30, 0.234, 0.1875], card: [0, 0.02, 0.1367, 0.2637], tag: [0.1445, 0.0527, 0.0898, 0.1797], ring: [0.375, 0.5, 0.125, 0.1875], serial: [0.5, 0.5, 0.5, 0.0938], caution: [0.5, 0.6, 0.5, 0.0938],
};
export function decalTexture() {
  const W = 1024, H = 512, [c, x] = canvas(W, H), at = (k) => { const [u, v, w, h] = DECAL[k]; return [u * W, (1 - v - h) * H, w * W, h * H]; };
  const text = (k, s, font, colour, bg) => {
    const [X, Y, w, h] = at(k);
    if (bg) { x.fillStyle = bg; x.fillRect(X, Y, w, h); }
    x.fillStyle = colour; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s, X + w / 2, Y + h * 0.54, w * 0.94);
  };
  const amber = 'rgba(222,160,38,0.92)', ink = 'rgba(24,26,30,0.88)';
  text('number', '12', '900 200px "Inter Tight", Arial, sans-serif', amber);
  text('tether', 'TETHER BEFORE UNLATCHING', '800 27px "Inter Tight", Arial, sans-serif', ink, amber);
  text('platform', 'EVA PLATFORM 12-A', '700 34px "JetBrains Mono", monospace', 'rgba(225,228,232,0.8)');
  text('serial', 'NODE 12  /  FWD  /  P/N 683-13004', '700 25px "JetBrains Mono", monospace', ink);
  text('caution', 'NO STEP  -  RADIATOR SURFACE', '700 27px "JetBrains Mono", monospace', 'rgba(170,40,24,0.9)');
  text('name', 'ORBITAL  PLATFORM  12', '800 78px "Inter Tight", Arial, sans-serif', 'rgba(26,38,66,0.94)');
  text('flight', '400 KM   /   7.66 KM/S   /   16 SUNRISES A DAY', '600 34px "JetBrains Mono", monospace', 'rgba(26,38,66,0.85)');
  { const [X, Y, w, h] = at('hazard'); x.save(); x.beginPath(); x.rect(X, Y, w, h); x.clip(); for (let i = -2; i < 26; i++) { x.fillStyle = i % 2 ? ink : amber; x.beginPath(); x.moveTo(X + i * 32, Y); x.lineTo(X + i * 32 + 32, Y); x.lineTo(X + i * 32 - 32, Y + h); x.lineTo(X + i * 32 - 64, Y + h); x.fill(); } x.restore(); }
  { const [X, Y, w, h] = at('line'); x.fillStyle = amber; x.fillRect(X, Y, w, h); }
  { const [X, Y, w, h] = at('arrow'); x.fillStyle = amber; x.beginPath(); x.moveTo(X + w / 2, Y + 6); x.lineTo(X + w - 14, Y + h * 0.5); x.lineTo(X + w * 0.62, Y + h * 0.5); x.lineTo(X + w * 0.62, Y + h - 6); x.lineTo(X + w * 0.38, Y + h - 6); x.lineTo(X + w * 0.38, Y + h * 0.5); x.lineTo(X + 14, Y + h * 0.5); x.fill(); }
  { const [X, Y, w, h] = at('ring'); x.strokeStyle = amber; x.lineWidth = 9; x.beginPath(); x.arc(X + w / 2, Y + h / 2, 34, 0, 7); x.stroke(); }
  { // the plate beside the lift, a checklist somebody has written on, a tag
    const [X, Y, w, h] = at('plate'), line = (s, y, font, colour = '#191a1c') => { x.fillStyle = colour; x.font = font; x.fillText(s, X + w / 2, Y + y, w - 22); };
    x.fillStyle = '#c9c6bb'; x.beginPath(); x.roundRect(X + 1, Y + 1, w - 2, h - 2, 7); x.fill(); x.fillStyle = '#a3231a'; x.fillRect(X + 1, Y + 9, w - 2, 21);
    line('LIFT 12  -  PRESSURE DOOR', 20.5, '800 14px "Inter Tight", Arial, sans-serif', '#f1ede2'); line('EQUALISE BEFORE OPENING', 45, '700 13px "JetBrains Mono", monospace'); line('MIND THE GAP: 400 KM', 63, '800 15px "Inter Tight", Arial, sans-serif'); line('HALCYON LIFT CO.   CAR No 1', 82, '600 10px "JetBrains Mono", monospace', '#55534c');
    for (const [u, v] of [[8, 8], [w - 8, 8], [8, h - 8], [w - 8, h - 8]]) { x.fillStyle = '#4b4a46'; x.beginPath(); x.arc(X + u, Y + v, 2.4, 0, 7); x.fill(); }
  }
  { const [X, Y, w, h] = at('card'); x.fillStyle = '#d9d5c6'; x.fillRect(X, Y, w, h); x.fillStyle = '#23406e'; x.fillRect(X, Y, w, 17); x.textAlign = 'left'; x.fillStyle = '#e9e6dc'; x.font = '700 10px "JetBrains Mono", monospace'; x.fillText('EVA 12  EGRESS', X + 8, Y + 9.5);
    x.fillStyle = '#2a2a2c'; x.font = '600 8px "JetBrains Mono", monospace'; ['TETHER - LOCAL', 'TETHER - WAIST', 'VISOR - DOWN', 'GLOVE HTRS - ON', 'LIFT DOOR - CLEAR', 'DO NOT LOOK DOWN'].forEach((s, i) => { x.fillText(s, X + 22, Y + 31 + i * 16.5); x.strokeStyle = '#2a2a2c'; x.lineWidth = 1; x.strokeRect(X + 9, Y + 27 + i * 16.5, 7, 7); });
    x.strokeStyle = 'rgba(28,50,140,0.9)'; x.lineWidth = 1.7; for (let i = 0; i < 5; i++) { const a = X + 10, b = Y + 31 + i * 16.5; x.beginPath(); x.moveTo(a, b); x.lineTo(a + 3, b + 3); x.lineTo(a + 9, b - 6); x.stroke(); } x.beginPath(); x.ellipse(X + 62, Y + 113, 46, 8, -0.04, 0, 7); x.stroke(); }
  { const [X, Y, w, h] = at('tag'); x.fillStyle = '#b3261c'; x.fillRect(X, Y, w, h); x.fillStyle = '#efe9db'; x.textAlign = 'center'; x.save(); x.translate(X + w / 2, Y + h / 2); x.rotate(-Math.PI / 2); x.font = '900 17px "Inter Tight", Arial, sans-serif'; x.fillText('REMOVE', 0, -20, h - 8); x.fillText('BEFORE', 0, 0, h - 8); x.fillText('FLIGHT', 0, 20, h - 8); x.restore(); }
  // paint wears off in specks
  const rnd = mulberry32(5); x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) { x.globalAlpha = rnd() * 0.7; x.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 2); }
  return texture(c, { repeat: false });
}

/** Ninety centimetres of use, tiling. Red: grime and wiped streaks. Green: scratches. Blue: the marks of gloves and fingers. */
export function wearTexture() {
  const S = 512, [c, x] = canvas(S), rnd = mulberry32(31), N = new Simplex(7);
  const n = 128, lo = document.createElement('canvas'); lo.width = lo.height = n; const lx = lo.getContext('2d'), im = lx.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { // wraps round: noise on a torus
    const a = i / n * Math.PI * 2, b = j / n * Math.PI * 2, v = N.fbm3(Math.cos(a) * 0.9 + 3, Math.sin(a) * 0.9 + Math.cos(b) * 0.9, Math.sin(b) * 0.9, 5) * 0.5 + 0.5, w = N.fbm3(Math.cos(a) * 3.2, Math.sin(a) * 3.2 + Math.cos(b) * 0.4, Math.sin(b) * 0.4 + 5, 4) * 0.5 + 0.5;
    im.data[(j * n + i) * 4] = 255 * Math.min(1, Math.max(0, v * 0.7 + w * 0.45 - 0.1)); im.data[(j * n + i) * 4 + 3] = 255;
  }
  lx.putImageData(im, 0, 0); x.imageSmoothingQuality = 'high'; x.drawImage(lo, 0, 0, S, S); x.globalCompositeOperation = 'lighter';
  const wrap = (X, Y, r, draw) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) if (X + dx > -r && X + dx < S + r && Y + dy > -r && Y + dy < S + r) { x.save(); x.translate(X + dx, Y + dy); draw(); x.restore(); } };
  for (let i = 0; i < 150; i++) { // scratches, most of them short, a few long and curved
    const a = rnd() * Math.PI, L = 6 + rnd() ** 4 * 190, bend = (rnd() - 0.5) * L * 0.3; x.strokeStyle = `rgba(0,255,0,${0.12 + rnd() ** 2 * 0.75})`; x.lineWidth = 0.6 + rnd() ** 3 * 1.6;
    wrap(rnd() * S, rnd() * S, L, () => { x.rotate(a); x.beginPath(); x.moveTo(-L / 2, 0); x.quadraticCurveTo(0, bend, L / 2, 0); x.stroke(); });
  }
  for (let i = 0; i < 7; i++) { // a hand: four fingers side by side, and where they slid
    const a = rnd() * 6.3, k = 0.25 + rnd() * 0.5, slip = rnd() < 0.4 ? 14 + rnd() * 40 : 0;
    wrap(rnd() * S, rnd() * S, 80, () => { x.rotate(a); for (let f = 0; f < 4; f++) { x.fillStyle = `rgba(0,0,255,${k * (0.5 + 0.5 * rnd())})`; const y = f * 11 - 17 + rnd() * 3, d = [4, 0, 1, 9][f] + rnd() * 4; for (let q = 0; q < 5; q++) { x.beginPath(); x.ellipse(d + q * slip / 5, y, 5.6 - q * 0.5, 3.9 - q * 0.3, 0, 0, 7); x.globalAlpha = q ? 0.35 : 1; x.fill(); } x.globalAlpha = 1; } });
  }
  return texture(c, { srgb: false });
}

/** A porthole seen from outside: racks, a lamp and a laptop, out of focus in warm light. */
export function windowTexture() {
  const [c, x] = canvas(256), r = (col, ...a) => { x.fillStyle = col; x.fillRect(...a); };
  const g = x.createRadialGradient(120, 70, 8, 128, 120, 170);
  g.addColorStop(0, '#fff3d8'); g.addColorStop(0.35, '#f0c284'); g.addColorStop(1, '#6b4320');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  x.filter = 'blur(3px)';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) r(`rgba(${70 + i * 16},${52 + j * 12},36,0.55)`, 14 + i * 62, 96 + j * 52, 52, 44);
  r('#cfe4ff', 150, 118, 44, 28); r('#fffaf0', 60, 30, 130, 12); r('rgba(30,24,20,0.8)', 0, 236, 256, 20);
  x.filter = 'none';
  return texture(c, { repeat: false });
}
