import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';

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
  const S = 1024, n = 12, k = S / n, rnd = mulberry32(11); // two metres: twelve cells across, hinged every other row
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
      f.fillStyle = `rgb(${14 + v * 12},${20 + v * 14},${52 + v * 26})`; cell(f, i, j, 1.6, 13);
      f.fillStyle = 'rgba(160,170,195,0.32)'; for (let q = 1; q < 6; q++) f.fillRect(i * k + 3, j * k + q * k / 6, k - 6, 1);
      b.fillStyle = `rgb(${128 + v * 50},${72 + v * 32},${26 + v * 16})`; cell(b, i, j, 5, 15);
      b.fillStyle = 'rgba(255,206,130,0.28)'; b.fillRect(i * k + k * 0.46, j * k + 8, 5, k - 16); // wiring
    }
  }
  for (let j = 0; j < n; j += 2) {
    f.fillStyle = '#b98f52'; f.fillRect(0, j * k - 3, S, 6); f.fillStyle = 'rgba(20,14,8,0.6)'; f.fillRect(0, j * k, S, 2);
    b.fillStyle = '#3a200c'; b.fillRect(0, j * k - 6, S, 12);
  }
  for (const i of [0, 6]) { b.fillStyle = '#6e431c'; b.fillRect(i * k - 5, 0, 10, S); }
  return { front: texture(front), back: texture(back) };
}

/** Stencils and markings on one sheet. `DECAL` gives each one's corner and size in the sheet, and its proportions. */
export const DECAL = {
  number: [0, 0.5, 0.25, 0.5], hazard: [0.25, 0.875, 0.75, 0.125], tether: [0.25, 0.75, 0.375, 0.125], platform: [0.625, 0.75, 0.375, 0.125],
  line: [0.25, 0.70, 0.75, 0.03], name: [0.25, 0.30, 0.75, 0.16], flight: [0.25, 0.16, 0.75, 0.1], arrow: [0.25, 0.5, 0.125, 0.1875], ring: [0.375, 0.5, 0.125, 0.1875], serial: [0.5, 0.5, 0.5, 0.0938], caution: [0.5, 0.6, 0.5, 0.0938],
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
  // paint wears off in specks
  const rnd = mulberry32(5); x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) { x.globalAlpha = rnd() * 0.7; x.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 2); }
  return texture(c, { repeat: false });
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
