import * as THREE from 'three';
import { canvas, toTexture, heightToNormal, FONT_DISPLAY, FONT_MONO } from './textures.js';
import { finishTextures } from './finish.js';
import { mulberry32 } from '../core/noise.js';

const SERIF = 'Georgia, "Times New Roman", "DejaVu Serif", serif';
const clamped = (t) => { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };

/** One line of text, set as wide as it wants but never wider than `max`. */
function line(x, text, cx, y, size, max, { font = SERIF, weight = 400, style = '', track = 0, align = 'center' } = {}) {
  x.textAlign = align; x.textBaseline = 'alphabetic';
  for (let s = size; ; s -= 1) {
    x.font = `${style} ${weight} ${s}px ${font}`; x.letterSpacing = `${track * s}px`;
    if (x.measureText(text).width <= max || s < 8) break;
  }
  x.fillText(text, cx, y); x.letterSpacing = '0px';
}

/** Somebody's initials, in a hurry. */
function scrawl(x, cx, cy, w, h, rand) {
  x.beginPath(); x.moveTo(cx - w / 2, cy + (rand() - 0.5) * h);
  const n = 4 + (rand() * 3 | 0);
  for (let i = 1; i <= n; i++) {
    const px = cx - w / 2 + (i / n) * w;
    x.bezierCurveTo(px - w / n * (0.9 - rand() * 1.2), cy - h * (0.4 + rand() * 0.8), px + w / n * (rand() - 0.2), cy + h * (0.3 + rand() * 0.7), px, cy + (rand() - 0.6) * h * 0.5);
  }
  x.stroke();
}

/** The certificate of inspection: a printed form, filled in by hand every few years since 1964. */
export function certificate() {
  const W = 800, H = 1024, c = canvas(W, H), x = c.getContext('2d'), r = mulberry32(64);
  x.fillStyle = '#e6dabd'; x.fillRect(0, 0, W, H);
  const old = x.createRadialGradient(W / 2, H * 0.45, 200, W / 2, H / 2, 720); // sixty years of light, from the middle out
  old.addColorStop(0, 'rgba(255,250,232,0.55)'); old.addColorStop(0.6, 'rgba(214,190,142,0)'); old.addColorStop(1, 'rgba(120,84,40,0.42)');
  x.fillStyle = old; x.fillRect(0, 0, W, H);
  // an engraved border: two waves that cross, over and over
  x.strokeStyle = 'rgba(58,78,66,0.62)'; x.lineWidth = 1;
  for (let k = 0; k < 9; k++) {
    x.beginPath();
    const m = 44, per = 2 * (W + H - 4 * m);
    for (let i = 0; i <= 1600; i++) {
      let s = i / 1600 * per; const q = Math.sin(i / 1600 * 6.2832 * 74 + k * 0.7) * 15; let px, py;
      if (s < W - 2 * m) { px = m + s; py = m + q; } else if ((s -= W - 2 * m) < H - 2 * m) { px = W - m + q; py = m + s; } else if ((s -= H - 2 * m) < W - 2 * m) { px = W - m - s; py = H - m + q; } else { s -= W - 2 * m; px = m + q; py = H - m - s; }
      if (i) x.lineTo(px, py); else x.moveTo(px, py);
    }
    x.stroke();
  }
  x.strokeStyle = 'rgba(40,52,44,0.85)'; x.lineWidth = 3; x.strokeRect(24, 24, W - 48, H - 48); x.lineWidth = 1.5; x.strokeRect(68, 68, W - 136, H - 136);
  // the office's mark: a sheave, its rope, and what hangs from it
  x.save(); x.translate(W / 2, 142); x.strokeStyle = x.fillStyle = '#2b2a24'; x.lineWidth = 3;
  x.beginPath(); x.arc(0, 0, 34, 0, 6.3); x.stroke(); x.lineWidth = 1.5; x.beginPath(); x.arc(0, 0, 27, 0, 6.3); x.stroke();
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; x.beginPath(); x.moveTo(Math.cos(a) * 7, Math.sin(a) * 7); x.lineTo(Math.cos(a) * 27, Math.sin(a) * 27); x.stroke(); }
  x.beginPath(); x.arc(0, 0, 6, 0, 6.3); x.fill(); x.beginPath(); x.moveTo(-34, 0); x.lineTo(-34, 38); x.moveTo(34, 0); x.lineTo(34, 30); x.stroke(); x.strokeRect(-44, 38, 20, 22); x.fillRect(27, 30, 14, 26);
  x.restore();
  x.fillStyle = '#16140f';
  line(x, 'CERTIFICATE OF INSPECTION', W / 2, 258, 46, W - 190, { weight: 700, track: 0.04 });
  line(x, 'Office of Vertical Conveyance', W / 2, 298, 27, W - 200, { style: 'italic' });
  const field = (label, value, y) => {
    x.fillStyle = '#302c22'; line(x, label, 104, y, 21, 190, { align: 'left', style: 'italic' });
    x.strokeStyle = 'rgba(60,54,40,0.55)'; x.lineWidth = 1; x.beginPath(); x.moveTo(270, y + 6); x.lineTo(W - 104, y + 6); x.stroke();
    x.fillStyle = '#101c3e'; line(x, value, 284, y - 1, 27, W - 400, { align: 'left', font: FONT_MONO, weight: 700 });
  };
  field('Maker', 'HALCYON LIFT CO.', 358); field('Car', 'No. 0013', 398); field('Load', '4 persons, 320 kg', 438); field('Serves', 'all floors, including', 478); field('', 'those that do not exist', 518);
  // the inspections, each with its stamp and somebody's hand
  x.fillStyle = '#26241e'; line(x, 'INSPECTED AND FOUND TO GO UP AND DOWN', W / 2, 572, 21, W - 220, { weight: 700, track: 0.06 });
  const years = ['11 MAR 1964', '02 JUN 1971', '19 SEP 1978', '27 JAN 1986', '08 NOV 1994', '14 APR 2003', '30 AUG 2012', '05 FEB 2024'];
  years.forEach((d, i) => {
    const cx = i % 2 ? 580 : 252, cy = 616 + (i >> 1) * 62; x.strokeStyle = 'rgba(60,54,40,0.45)'; x.lineWidth = 1; x.strokeRect(cx - 150, cy - 26, 300, 56);
    x.save(); x.translate(cx - 62 + (r() - 0.5) * 14, cy + 9 + (r() - 0.5) * 8); x.rotate((r() - 0.5) * 0.09); x.globalAlpha = 0.78 + r() * 0.2; x.fillStyle = i % 3 === 1 ? '#7a2230' : '#2e3560'; line(x, d, 0, 0, 23, 170, { font: FONT_MONO, weight: 700 }); x.restore();
    x.strokeStyle = i % 2 ? 'rgba(22,30,74,0.85)' : 'rgba(20,20,26,0.8)'; x.lineWidth = 2.6; scrawl(x, cx + 84, cy + 2, 84, 26, r);
  });
  // passed, in red, not quite straight
  x.save(); x.translate(600, 880); x.rotate(-0.17); x.globalAlpha = 0.8; x.strokeStyle = x.fillStyle = '#96241c'; x.lineWidth = 5; x.beginPath(); x.ellipse(0, 0, 122, 50, 0, 0, 6.3); x.stroke(); x.lineWidth = 2; x.beginPath(); x.ellipse(0, 0, 111, 41, 0, 0, 6.3); x.stroke();
  line(x, 'PASSED', 0, 15, 42, 180, { font: FONT_DISPLAY, weight: 800, track: 0.08 }); x.restore();
  x.fillStyle = '#4a463b'; line(x, 'To be shown in the car at all times.', 104, 916, 20, 340, { align: 'left', style: 'italic' });
  x.fillStyle = 'rgba(230,218,189,0.75)'; for (let i = 0; i < 260; i++) x.fillRect(480 + r() * 240, 830 + r() * 100, 1 + r() * 4, 1 + r() * 2); // ink that did not take
  // it was folded in four before it was framed, and once the frame leaked
  for (const [a, b, w, h] of [[0, H * 0.5, W, 3], [W * 0.5, 0, 3, H]]) { x.fillStyle = 'rgba(92,68,36,0.22)'; x.fillRect(a, b, w, h); x.fillStyle = 'rgba(255,248,226,0.35)'; x.fillRect(a + (w < 9 ? 3 : 0), b + (h < 9 ? 3 : 0), w, h); }
  x.strokeStyle = 'rgba(122,82,38,0.30)'; x.fillStyle = 'rgba(122,82,38,0.10)'; x.lineWidth = 5; x.beginPath(); x.moveTo(0, 930);
  for (let i = 0; i <= 14; i++) x.lineTo(i * 22, 930 + Math.sin(i * 1.3) * 12 + i * i * 0.5); x.lineTo(308, H); x.lineTo(0, H); x.fill(); x.stroke();
  return clamped(toTexture(c));
}

/** Cast letters on a brass plate, the ground between them painted black long ago. Returns { map, normalMap }. */
export function castPlate(rows, w, h) {
  const c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true }), r = mulberry32(w + h);
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = x.strokeStyle = '#fff';
  x.lineWidth = h * 0.03; x.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1);
  for (const [text, y, size, opt] of rows) line(x, text, w / 2, y * h, size * h, w * 0.84, { font: FONT_DISPLAY, weight: 800, track: 0.05, ...opt });
  const d = x.getImageData(0, 0, w, h).data, height = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) height[i] = d[i * 4] / 255;
  const soft = height.slice(); // letters come out of sand with round shoulders
  for (let y = 1; y < h - 1; y++) for (let q = 1; q < w - 1; q++) { const i = y * w + q; soft[i] = (height[i] * 2 + height[i - 1] + height[i + 1] + height[i - w] + height[i + w]) / 6; }
  const im = x.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = soft[i], lost = r() > 0.55 ? 0.12 * r() : 0, k = Math.min(1, v + lost * (1 - v)), rub = 0.86 + 0.14 * height[i];
    im.data[i * 4] = (20 + 208 * k) * rub; im.data[i * 4 + 1] = (17 + 164 * k) * rub; im.data[i * 4 + 2] = (14 + 96 * k) * rub; im.data[i * 4 + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  return { map: clamped(toTexture(c)), normalMap: clamped(heightToNormal(soft, w, h, 1.6)) };
}

/** The opal sheet under the lamps, both halves: two old tubes behind it, dust along the frame, and two flies that got in. */
export function diffuser() {
  const S = 512, c = canvas(S, S), x = c.getContext('2d'), im = x.createImageData(S, S), g = (a, b) => Math.exp(-(a * a) / (b * b)), r = mulberry32(8);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const u = i / S, v = j / S, across = g(u - 0.26, 0.13) + 0.94 * g(u - 0.74, 0.13), ends = Math.min(1, 0.45 + 2.6 * Math.min(v, 1 - v) * (u < 0.5 ? 1 : 0.86));
    const rim = Math.min(u, 1 - u, v, 1 - v), l = (0.52 + 0.44 * Math.min(1, across) * ends) * (1 - 0.45 * Math.exp(-rim * 34)) * (0.985 + 0.03 * Math.sin(j * 1.57)) + (r() - 0.5) * 0.012, k = (j * S + i) * 4;
    im.data[k] = 255 * Math.min(1, l * 1.01); im.data[k + 1] = 255 * l; im.data[k + 2] = 255 * l * (0.95 + 0.05 * across); im.data[k + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  x.fillStyle = 'rgba(58,40,22,0.5)'; for (let i = 0; i < 70; i++) { const e = r() * r() * 40, s = r() * S; x.beginPath(); x.arc(...(i % 2 ? [s, r() < 0.5 ? e : S - e] : [r() < 0.5 ? e : S - e, s]), 0.4 + r() * 0.9, 0, 6.3); x.fill(); }
  for (const [fx, fy, a] of [[88, 446, 0.6], [402, 462, 2.4], [414, 88, 4.1]]) { // flies, on their backs
    x.save(); x.translate(fx, fy); x.rotate(a); x.fillStyle = 'rgba(30,18,10,0.82)'; x.beginPath(); x.ellipse(0, 0, 2.6, 1.3, 0, 0, 6.3); x.fill(); x.beginPath(); x.arc(2.7, 0, 1, 0, 6.3); x.fill();
    x.fillStyle = 'rgba(60,40,24,0.35)'; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(-1.2, s * 1.7, 2.3, 0.9, s * 0.5, 0, 6.3); x.fill(); } x.restore();
  }
  return clamped(toTexture(c));
}

/** A lamp set back in its can: the bulb, and light thinning up the sides. */
export function downlight() {
  const c = canvas(64, 64), x = c.getContext('2d'), g = x.createRadialGradient(32, 34, 2, 32, 32, 32);
  g.addColorStop(0, '#fff'); g.addColorStop(0.42, '#fff'); g.addColorStop(0.52, '#8a7c6c'); g.addColorStop(0.8, '#c0b09a'); g.addColorStop(1, '#3a3028');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return clamped(toTexture(c));
}

/** The black glass of the button panel: where fingers have missed the buttons, and where they have not. */
export function panelGlass(w, h, buttons, press) {
  const k = 1024 / h, c = canvas(Math.round(w * k), 1024), x = c.getContext('2d'), r = mulberry32(21), mm = k / 1000;
  x.fillStyle = '#000'; x.fillRect(0, 0, c.width, 1024);
  for (const b of buttons) for (let i = 0; i < b.wear; i++) { // thumbs come from below and from the left
    const a = 3.6 + (r() - 0.5) * 3.6, d = (0.036 + r() * 0.022) * k; press(x, (b.x + w / 2) * k + Math.cos(a) * d, (h / 2 - b.y) * k - Math.sin(a) * d, mm, r, 0.35 + r() * 0.5);
  }
  for (let i = 0; i < 16; i++) press(x, r() * c.width, r() * 1024, mm, r, 0.25);
  const im = x.getImageData(0, 0, c.width, 1024), d = im.data, m = canvas(c.width, 1024), mx = m.getContext('2d'), haze = mx.createImageData(c.width, 1024);
  for (let i = 0; i < c.width * 1024; i++) {
    const v = d[i * 4] / 255, px = i % c.width, py = i / c.width | 0, rim = Math.min(px, c.width - px, py, 1024 - py) / k, dust = 0.5 * Math.exp(-rim / 0.0035);
    haze.data[i * 4] = 10 + 34 * v + 34 * dust; haze.data[i * 4 + 1] = 10 + 31 * v + 29 * dust; haze.data[i * 4 + 2] = 11 + 27 * v + 22 * dust; haze.data[i * 4 + 3] = 255;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 26 + 150 * v + 90 * dust;
  }
  x.putImageData(im, 0, 0); mx.putImageData(haze, 0, 0);
  return { map: clamped(toTexture(m)), roughnessMap: clamped(toTexture(c, { srgb: false })) };
}

/** Pale hairlines on clear glass, for the pane over the certificate. */
export function scratchedPane() {
  const c = canvas(256, 320), x = c.getContext('2d'), r = mulberry32(3);
  x.fillStyle = '#141414'; x.fillRect(0, 0, 256, 320);
  for (let i = 0; i < 70; i++) { const a = 0.5 + (r() - 0.5) * 1.3, l = 8 + r() * r() * 120, px = r() * 256, py = r() * 320; x.strokeStyle = `rgba(255,255,255,${0.12 + r() * 0.35})`; x.lineWidth = r() > 0.9 ? 1.4 : 0.6; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + 4, py + Math.sin(a) * l * 0.5, px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); }
  x.globalAlpha = 0.4; x.drawImage(finishTextures.prints, 0, 0, 512, 512, -20, 90, 330, 330); // whoever read it leaned on it
  return clamped(toTexture(c, { srgb: false }));
}
