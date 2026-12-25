import * as THREE from 'three';
import { canvas, tex, makeValueNoise } from './kit.js';
import { mulberry32 } from '../../core/noise.js';
import { FONT_DISPLAY, FONT_MONO } from '../../cab/textures.js';

/* Canvas textures for the Halcyon House lobby: lettering, inlay and patterns, drawn with vector operations, which
   are quick. Stone and wood are baked (scripts/bake/lobby/stone.py). */

const TAU = Math.PI * 2;

/* ------------------------------------------------------------------ */
/* Floor layout: stone colours for the inlay motifs (brass strips are geometry). */

export const FLOOR = { x0: -9, x1: 9, z0: -21, z1: 0, k: 1024 / 18 };

export function floorLayoutCanvas(L) {
  const { x0, x1, z0, z1, k } = FLOOR;
  const W = Math.round((x1 - x0) * k), H = Math.round((z1 - z0) * k);
  const c = canvas(W, H), ctx = c.getContext('2d');
  // canvas y=0 is the far end (z = z0); see PlaneGeometry uv mapping in interior.js
  ctx.setTransform(k, 0, 0, k, -x0 * k, -z0 * k); // world (x, z) -> canvas px
  const CREAM = '#d8cbb0', CREAM2 = '#c6b494', BLACK = '#0c0c0e', ROSSO = '#5e1c17', AMBER = '#b98a4c', GREEN = '#0f2c25', GOLDISH = '#a8834a';
  ctx.fillStyle = CREAM; ctx.fillRect(x0, z0, x1 - x0, z1 - z0);
  // perimeter band
  ctx.fillStyle = BLACK;
  ctx.fillRect(x0, z0, x1 - x0, 0.6); ctx.fillRect(x0, z1 - 0.6, x1 - x0, 0.6);
  ctx.fillRect(x0, z0, 0.6, z1 - z0); ctx.fillRect(x1 - 0.6, z0, 0.6, z1 - z0);
  // column plinths
  for (const cx of [-L.colX, L.colX]) for (const cz of L.colZ) {
    ctx.fillStyle = BLACK; ctx.fillRect(cx - 0.75, cz - 0.75, 1.5, 1.5);
    ctx.fillStyle = ROSSO; ctx.fillRect(cx - 0.62, cz - 0.62, 1.24, 1.24);
    ctx.fillStyle = BLACK; ctx.fillRect(cx - 0.52, cz - 0.52, 1.04, 1.04);
  }
  // nave runner
  const nw = L.naveW; // half width to outer strip
  ctx.fillStyle = BLACK; ctx.fillRect(-nw, z0 + 0.6, nw * 2, z1 - z0 - 1.2);
  // band with stepped motifs between outer and inner strips
  const bi = nw - 0.32;
  ctx.fillStyle = CREAM2; ctx.fillRect(-nw, z0 + 0.6, 0.32, z1 - z0 - 1.2); ctx.fillRect(bi, z0 + 0.6, 0.32, z1 - z0 - 1.2);
  for (const sx of [-1, 1]) {
    const cx = sx * (nw - 0.16);
    for (let z = z0 + 1.0; z < z1 - 0.8; z += 0.6) {
      ctx.fillStyle = BLACK;
      // stepped diamond (ziggurat both ways)
      ctx.beginPath();
      const s = 0.1;
      ctx.moveTo(cx, z - 0.2); ctx.lineTo(cx + s * 0.5, z - 0.2); ctx.lineTo(cx + s * 0.5, z - 0.1); ctx.lineTo(cx + s, z - 0.1); ctx.lineTo(cx + s, z + 0.1);
      ctx.lineTo(cx + s * 0.5, z + 0.1); ctx.lineTo(cx + s * 0.5, z + 0.2); ctx.lineTo(cx - s * 0.5, z + 0.2); ctx.lineTo(cx - s * 0.5, z + 0.1); ctx.lineTo(cx - s, z + 0.1);
      ctx.lineTo(cx - s, z - 0.1); ctx.lineTo(cx - s * 0.5, z - 0.1); ctx.lineTo(cx - s * 0.5, z - 0.2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = AMBER; ctx.fillRect(cx - 0.025, z - 0.025, 0.05, 0.05);
    }
  }
  // sunburst fan at the elevator
  {
    const cz = L.fanZ, R = L.fanR, n = 18;
    ctx.save();
    ctx.beginPath(); ctx.rect(-nw + 0.32, z0, (nw - 0.32) * 2, z1 - z0); ctx.clip();
    ctx.fillStyle = CREAM2; ctx.beginPath(); ctx.arc(0, cz, R, Math.PI, TAU); ctx.fill();
    for (let i = 0; i < n; i++) {
      const a0 = Math.PI + (i / n) * Math.PI, a1 = Math.PI + ((i + 1) / n) * Math.PI;
      ctx.fillStyle = i % 2 ? AMBER : BLACK;
      ctx.beginPath(); ctx.moveTo(0, cz); ctx.arc(0, cz, R - 0.14, a0, a1); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = BLACK; ctx.beginPath(); ctx.arc(0, cz, R * 0.34, Math.PI, TAU); ctx.fill();
    ctx.fillStyle = ROSSO; ctx.beginPath(); ctx.arc(0, cz, R * 0.26, Math.PI, TAU); ctx.fill();
    ctx.restore();
  }
  // grand medallion under the chandelier
  {
    const cz = L.medZ, R = L.medR;
    ctx.fillStyle = CREAM; ctx.beginPath(); ctx.arc(0, cz, R, 0, TAU); ctx.fill();
    ctx.fillStyle = BLACK; ctx.beginPath(); ctx.arc(0, cz, R - 0.28, 0, TAU); ctx.fill();
    // ring of small diamonds
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU, r = R - 0.14;
      ctx.save(); ctx.translate(Math.cos(a) * r, cz + Math.sin(a) * r); ctx.rotate(a + Math.PI / 4);
      ctx.fillStyle = i % 2 ? ROSSO : BLACK; ctx.fillRect(-0.05, -0.05, 0.1, 0.1); ctx.restore();
    }
    // 16-point compass star: long points cream, short points amber
    const star = (n, r0, r1, rot, col) => {
      ctx.fillStyle = col; ctx.beginPath();
      for (let i = 0; i < n * 2; i++) {
        const a = rot + (i / (n * 2)) * TAU, r = i % 2 ? r0 : r1;
        const x = Math.cos(a) * r, y = cz + Math.sin(a) * r;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.closePath(); ctx.fill();
    };
    star(16, R * 0.32, R * 0.74, Math.PI / 16, AMBER);
    star(8, R * 0.3, R * 0.86, 0, CREAM);
    // split each long point into light/dark halves for a faceted look
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU, a2 = a + TAU / 16;
      ctx.fillStyle = CREAM2; ctx.beginPath(); ctx.moveTo(0, cz);
      ctx.lineTo(Math.cos(a) * R * 0.86, cz + Math.sin(a) * R * 0.86); ctx.lineTo(Math.cos(a2) * R * 0.3, cz + Math.sin(a2) * R * 0.3); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = BLACK; ctx.beginPath(); ctx.arc(0, cz, R * 0.27, 0, TAU); ctx.fill();
    ctx.fillStyle = GREEN; ctx.beginPath(); ctx.arc(0, cz, R * 0.22, 0, TAU); ctx.fill();
    star(12, R * 0.08, R * 0.2, 0, GOLDISH);
    ctx.fillStyle = BLACK; ctx.beginPath(); ctx.arc(0, cz, R * 0.06, 0, TAU); ctx.fill();
  }
  // small rosettes on the runner
  for (const rz of L.rosZ) {
    ctx.fillStyle = CREAM2; ctx.beginPath(); ctx.arc(0, rz, 0.62, 0, TAU); ctx.fill();
    ctx.fillStyle = BLACK; ctx.beginPath(); ctx.arc(0, rz, 0.54, 0, TAU); ctx.fill();
    ctx.fillStyle = AMBER; ctx.beginPath();
    for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, r = i % 2 ? 0.16 : 0.5; ctx.lineTo(Math.cos(a) * r, rz + Math.sin(a) * r); }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = ROSSO; ctx.beginPath(); ctx.arc(0, rz, 0.1, 0, TAU); ctx.fill();
  }
  return c;
}

/* ------------------------------------------------------------------ */
/* Elevator door: etched brass sunburst spanning both leaves (1024 x 1024: left|right). */

export function doorEtchCanvas() {
  const S = 1024, c = canvas(S, S), ctx = c.getContext('2d');
  const N = makeValueNoise(77);
  // brushed polished brass base
  // (the brushing runs down the door, so a few rows, stretched, will do)
  const R = 16, rows = canvas(S, R), rctx = rows.getContext('2d'), img = rctx.createImageData(S, R), d = img.data;
  for (let y = 0; y < R; y++) for (let x = 0; x < S; x++) {
    const n = N.n2(x * 0.9, y * 0.64, 256) * 0.6 + N.n2(x * 0.15, y * 0.26, 256) * 0.4;
    const i = (y * S + x) * 4, l = 0.9 + n * 0.14;
    d[i] = 214 * l; d[i + 1] = 172 * l; d[i + 2] = 102 * l; d[i + 3] = 255;
  }
  rctx.putImageData(img, 0, 0); ctx.drawImage(rows, 0, 0, S, S);
  const etch = 'rgba(40,24,8,0.85)', etchSoft = 'rgba(40,24,8,0.35)';
  const cx = S / 2, cy = S * 0.62;
  // rays (alternating etched / polished wedges)
  for (let i = 0; i < 26; i++) {
    const a0 = Math.PI + (i / 26) * Math.PI, a1 = Math.PI + ((i + 1) / 26) * Math.PI;
    if (i % 2) continue;
    ctx.fillStyle = etchSoft;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a0) * S, cy + Math.sin(a0) * S); ctx.lineTo(cx + Math.cos(a1) * S, cy + Math.sin(a1) * S); ctx.closePath(); ctx.fill();
  }
  // concentric arcs
  ctx.strokeStyle = etch; ctx.lineWidth = 6;
  for (const r of [70, 120, 300]) { ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, TAU); ctx.stroke(); }
  ctx.fillStyle = etch; ctx.beginPath(); ctx.arc(cx, cy, 64, Math.PI, TAU); ctx.fill();
  // lower panel: vertical reeds
  ctx.fillStyle = 'rgba(30,18,6,0.9)'; ctx.fillRect(0, cy, S, 8);
  for (let x = 24; x < S; x += 32) { ctx.fillStyle = etchSoft; ctx.fillRect(x, cy + 30, 12, S - cy - 80); }
  // chevrons at the bottom
  ctx.strokeStyle = etch; ctx.lineWidth = 7;
  for (let k = 0; k < 3; k++) { const y = S - 40 - k * 22; ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(cx, y - 60); ctx.lineTo(S - 40, y); ctx.stroke(); }
  // borders per leaf
  ctx.strokeStyle = etch; ctx.lineWidth = 8;
  ctx.strokeRect(22, 22, S / 2 - 44, S - 44); ctx.strokeRect(S / 2 + 22, 22, S / 2 - 44, S - 44);
  ctx.lineWidth = 3; ctx.strokeRect(38, 38, S / 2 - 76, S - 76); ctx.strokeRect(S / 2 + 38, 38, S / 2 - 76, S - 76);
  // stepped crest at top of each leaf
  return c;
}

/* ------------------------------------------------------------------ */
/* Text plates */

export function directoryCanvas() {
  const W = 900, H = 1240, c = canvas(W, H), ctx = c.getContext('2d');
  // black felt with grooves
  ctx.fillStyle = '#0d0c0c'; ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 10) { ctx.fillStyle = y % 20 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.5)'; ctx.fillRect(0, y, W, 3); }
  const gold = '#d8b46a';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = gold;
  ctx.font = `800 64px ${FONT_DISPLAY}`; ctx.letterSpacing = '14px';
  ctx.fillText('HALCYON HOUSE', W / 2 + 7, 92);
  ctx.font = `600 30px ${FONT_DISPLAY}`; ctx.letterSpacing = '18px';
  ctx.fillText('DIRECTORY OF FLOORS', W / 2 + 9, 158);
  ctx.letterSpacing = '0px';
  ctx.fillRect(110, 200, W - 220, 3); ctx.fillRect(170, 212, W - 340, 1.5);
  const rows = [
    ['44', 'THE POLAR NIGHT'],
    ['21', 'THE INFINITE LIBRARY'],
    ['13', null],
    ['12', 'LOW ORBIT'],
    ['9', 'THE MIRROR FLATS'],
    ['7', 'THE DEEP'],
    ['2', 'THE OLD GROWTH'],
    ['L', 'LOBBY · RECEPTION'],
    ['-3', 'SERVICE LEVEL'],
  ];
  const rnd = mulberry32(13);
  const y0 = 290, dy = 98;
  rows.forEach(([num, name], i) => {
    const y = y0 + i * dy;
    ctx.font = `700 50px ${FONT_DISPLAY}`;
    ctx.fillStyle = '#efe9dd';
    ctx.textAlign = 'right';
    if (num === '13') {
      // the letters have been pried off; scratches and two stray letters remain
      ctx.globalAlpha = 0.25; ctx.fillText('13', 190, y); ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(230,225,215,0.55)'; ctx.lineWidth = 2;
      for (let k = 0; k < 14; k++) {
        const x = 120 + rnd() * 640, yy = y - 26 + rnd() * 52;
        ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + 40 + rnd() * 160, yy + (rnd() - 0.5) * 30); ctx.stroke();
      }
      ctx.textAlign = 'left'; ctx.fillStyle = '#efe9dd';
      ctx.save(); ctx.translate(318, y + 4); ctx.rotate(0.18); ctx.fillText('T', 0, 0); ctx.restore();
      ctx.save(); ctx.translate(612, y - 2); ctx.rotate(-0.32); ctx.globalAlpha = 0.85; ctx.fillText('E', 0, 0); ctx.restore();
      ctx.globalAlpha = 1;
      return;
    }
    ctx.fillText(num, 190, y);
    ctx.textAlign = 'left';
    ctx.font = `600 44px ${FONT_DISPLAY}`; ctx.letterSpacing = '5px';
    // slightly uneven letter placement like a real letter board
    let x = 250;
    for (const ch of name) {
      ctx.save(); ctx.translate(x, y + (rnd() - 0.5) * 2.5); ctx.rotate((rnd() - 0.5) * 0.03);
      ctx.fillText(ch, 0, 0); ctx.restore();
      x += ctx.measureText(ch).width + 5;
    }
    ctx.letterSpacing = '0px';
  });
  ctx.fillStyle = gold; ctx.fillRect(110, H - 120, W - 220, 2);
  ctx.textAlign = 'center'; ctx.font = `600 24px ${FONT_DISPLAY}`; ctx.letterSpacing = '8px';
  ctx.fillText('HALCYON LIFT CO. · CAR Nº ∞', W / 2 + 4, H - 80);
  ctx.letterSpacing = '0px';
  return c;
}

export function clockCanvas() {
  const S = 1024, c = canvas(S, S), ctx = c.getContext('2d');
  const cx = S / 2, cy = S / 2;
  // opal glass with warm radial falloff
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, S / 2);
  g.addColorStop(0, '#fff6e2'); g.addColorStop(0.75, '#f6e4c0'); g.addColorStop(1, '#d9b98a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  // subtle sunburst in the glass
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    ctx.fillStyle = i % 2 ? 'rgba(200,150,80,0.07)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, S / 2, a, a + TAU / 48); ctx.closePath(); ctx.fill();
  }
  // minute ring
  ctx.strokeStyle = '#1c140c';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TAU - Math.PI / 2, big = i % 5 === 0;
    const r0 = big ? 400 : 430, r1 = 460;
    ctx.lineWidth = big ? 10 : 4;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke();
  }
  ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, 470, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 392, 0, TAU); ctx.stroke();
  // deco numerals
  ctx.fillStyle = '#1c140c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 92px ${FONT_DISPLAY}`;
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * TAU - Math.PI / 2, r = 320;
    ctx.save(); ctx.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.scale(0.8, 1.15);
    ctx.fillText(String(i), 0, 4); ctx.restore();
  }
  ctx.font = `700 34px ${FONT_DISPLAY}`; ctx.letterSpacing = '10px';
  ctx.fillText('HALCYON', cx + 5, cy - 150);
  ctx.font = `500 22px ${FONT_DISPLAY}`; ctx.letterSpacing = '6px';
  ctx.fillText('EST. 1931', cx + 3, cy + 165);
  ctx.letterSpacing = '0px';
  const t = tex(c, { clamp: true });
  return t;
}

/** Semicircular floor indicator dial (opal glass) with labels. */
export const DIAL_FLOORS = ['-3', 'L', '2', '7', '9', '12', '21', '44'];
export function dialCanvas() {
  const W = 512, H = 300, c = canvas(W, H), ctx = c.getContext('2d');
  const cx = W / 2, cy = H - 24;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, W / 2);
  g.addColorStop(0, '#fff3da'); g.addColorStop(1, '#e8c890');
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, W / 2 - 6, Math.PI, TAU); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1b130b'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  DIAL_FLOORS.forEach((f, i) => {
    const a = Math.PI + (0.12 + (i / (DIAL_FLOORS.length - 1)) * 0.76) * Math.PI, r = 190;
    ctx.font = `800 ${f.length > 1 ? 34 : 40}px ${FONT_DISPLAY}`;
    ctx.fillText(f, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.fillRect(cx + Math.cos(a) * 226 - 3, cy + Math.sin(a) * 226 - 3, 6, 6);
  });
  ctx.strokeStyle = '#1b130b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy, 236, Math.PI, TAU); ctx.stroke();
  const t = tex(c, { clamp: true });
  return t;
}
export function dialAngle(label) {
  let i = DIAL_FLOORS.indexOf(String(label));
  if (i < 0) i = label === '13' ? 5.5 : 0;
  return Math.PI - (0.12 + (i / (DIAL_FLOORS.length - 1)) * 0.76) * Math.PI; // angle from +x, CCW (0 = right)
}

export function outOfOrderCanvas() {
  const W = 512, H = 300, c = canvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#efe6d2'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#8c1d18'; ctx.lineWidth = 14; ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.lineWidth = 3; ctx.strokeRect(32, 32, W - 64, H - 64);
  ctx.fillStyle = '#8c1d18'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `900 70px ${FONT_DISPLAY}`; ctx.letterSpacing = '4px';
  ctx.fillText('OUT OF', W / 2, 100); ctx.fillText('ORDER', W / 2, 172);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#3a2a20'; ctx.font = `500 22px ${FONT_DISPLAY}`;
  ctx.fillText('We regret any inconvenience.', W / 2, 228);
  ctx.font = `600 italic 20px ${FONT_DISPLAY}`;
  ctx.fillText('— The Management', W / 2, 256);
  // chipped enamel
  const rnd = mulberry32(3);
  for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(40,30,25,${0.2 + rnd() * 0.4})`; ctx.beginPath(); ctx.arc(rnd() < 0.5 ? rnd() * 30 : W - rnd() * 30, rnd() * H, 1 + rnd() * 4, 0, TAU); ctx.fill(); }
  return tex(c, { clamp: true });
}

export function signCanvas(lines, { w = 1024, h = 256, bg = '#0b0a09', fg = '#d8b46a' } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const l of lines) {
    ctx.font = `${l.weight || 700} ${l.size}px ${l.mono ? FONT_MONO : FONT_DISPLAY}`;
    ctx.letterSpacing = `${l.tracking || 0}px`;
    ctx.globalAlpha = l.alpha ?? 1;
    ctx.fillText(l.text, w / 2 + (l.tracking || 0) / 2, l.y * h);
  }
  ctx.letterSpacing = '0px'; ctx.globalAlpha = 1;
  return tex(c, { clamp: true });
}

/** Gold relief letters on transparent background. */
export function lettersCanvas(text, { w = 2048, h = 256, size = 170, tracking = 40, color = '#e2bd72', weight = 800 } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `${weight} ${size}px ${FONT_DISPLAY}`; ctx.letterSpacing = `${tracking}px`;
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2 + tracking / 2, h / 2 + 8);
  ctx.letterSpacing = '0px';
  return tex(c, { clamp: true });
}

/* ------------------------------------------------------------------ */
/* Rug: burgundy field, gold geometric deco medallion, black borders. */

export function rugCanvas(seed = 41) {
  const W = 768, H = 1024, c = canvas(W, H), ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.fillStyle = '#121012'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#c59a4e'; ctx.fillRect(26, 26, W - 52, H - 52);
  ctx.fillStyle = '#121012'; ctx.fillRect(34, 34, W - 68, H - 68);
  // zigzag border
  ctx.strokeStyle = '#c59a4e'; ctx.lineWidth = 5;
  const zig = (x0, y0, x1, y1, n) => {
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      const o = (i % 2 ? 1 : -1) * 10, nx = (y1 - y0) ? 1 : 0, ny = (x1 - x0) ? 1 : 0;
      ctx.lineTo(x + nx * o, y + ny * o);
    }
    ctx.stroke();
  };
  zig(70, 60, W - 70, 60, 40); zig(70, H - 60, W - 70, H - 60, 40); zig(60, 70, 60, H - 70, 54); zig(W - 60, 70, W - 60, H - 70, 54);
  ctx.fillStyle = '#c59a4e'; ctx.fillRect(86, 86, W - 172, H - 172);
  ctx.fillStyle = '#4c1114'; ctx.fillRect(92, 92, W - 184, H - 184);
  // central stepped diamond medallion
  const cx = W / 2, cy = H / 2;
  const diamond = (r, col, lw) => {
    ctx.beginPath();
    const s = r / 4;
    const pts = [[0, -r], [s, -r + s], [s, -r + 2 * s], [2 * s, -r + 2 * s], [2 * s, -s], [r - s, -s], [r - s, 0]];
    const all = [];
    for (const [x, y] of pts) all.push([x, y]);
    for (const [x, y] of pts.slice().reverse()) all.push([x, -y]);
    for (const [x, y] of pts) all.push([-x, -y]);
    for (const [x, y] of pts.slice().reverse()) all.push([-x, y]);
    all.forEach(([x, y], i) => (i ? ctx.lineTo(cx + x, cy + y * 1.3) : ctx.moveTo(cx + x, cy + y * 1.3)));
    ctx.closePath();
    if (lw) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke(); } else { ctx.fillStyle = col; ctx.fill(); }
  };
  diamond(250, '#121012'); diamond(250, '#c59a4e', 6); diamond(200, '#c59a4e', 3); diamond(150, '#6d1a1c'); diamond(110, '#c59a4e', 4); diamond(60, '#e4d3b2');
  // corner fans
  for (const [fx, fy, a0] of [[92, 92, 0], [W - 92, 92, Math.PI / 2], [W - 92, H - 92, Math.PI], [92, H - 92, -Math.PI / 2]]) {
    for (let i = 0; i < 7; i++) {
      const a = a0 + (i / 7) * (Math.PI / 2), b = a0 + ((i + 0.5) / 7) * (Math.PI / 2);
      ctx.fillStyle = i % 2 ? '#c59a4e' : '#121012';
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.arc(fx, fy, 120, a, b + 0.06); ctx.closePath(); ctx.fill();
    }
  }
  // wool texture: a small grey noise tile laid over everything in overlay mode (no readback)
  const N = 128, nc = canvas(N, N), nctx = nc.getContext('2d'), id = nctx.createImageData(N, N), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 128 + (rnd() - 0.5) * 60 + Math.sin(i * 0.37) * 8;
    d[i] = v; d[i + 1] = v * 0.97; d[i + 2] = v * 0.94; d[i + 3] = 255;
  }
  nctx.putImageData(id, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.55;
  ctx.fillStyle = ctx.createPattern(nc, 'repeat'); ctx.fillRect(0, 0, W, H);
  ctx.restore();
  return tex(c, { clamp: true });
}

/** Kentia palm frond leaflets on transparent canvas (frond runs along +y). */
export function frondCanvas(seed = 51) {
  const W = 256, H = 512, c = canvas(W, H), ctx = c.getContext('2d');
  const rnd = mulberry32(seed);
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#3c4a22'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(W / 2, H); ctx.lineTo(W / 2, 8); ctx.stroke();
  for (let i = 0; i < 34; i++) {
    const t = i / 34, y = H - 20 - t * (H - 40);
    const len = (W / 2 - 6) * Math.sin(Math.PI * (0.15 + t * 0.85)) * (0.85 + rnd() * 0.15);
    for (const s of [-1, 1]) {
      const g = 40 + rnd() * 30;
      ctx.fillStyle = `rgb(${g * 0.6 + 20},${g + 50},${g * 0.35 + 18})`;
      ctx.beginPath();
      ctx.moveTo(W / 2, y);
      ctx.quadraticCurveTo(W / 2 + s * len * 0.5, y - 18 - len * 0.18, W / 2 + s * len, y - 30 - len * 0.35);
      ctx.quadraticCurveTo(W / 2 + s * len * 0.5, y - 6 - len * 0.12, W / 2, y + 7);
      ctx.fill();
    }
  }
  const t = tex(c, { clamp: true });
  return t;
}

/** Key pigeonhole cabinet front (dark wood cubbies with brass number tags and keys). */
export function keyRackCanvas() {
  const W = 512, H = 640, c = canvas(W, H), ctx = c.getContext('2d');
  const rnd = mulberry32(61);
  ctx.fillStyle = '#2a170c'; ctx.fillRect(0, 0, W, H);
  const cols = 5, rows = 8, cw = W / cols, rh = H / rows;
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const x = k * cw, y = r * rh;
    ctx.fillStyle = '#0c0705'; ctx.fillRect(x + 7, y + 7, cw - 14, rh - 14);
    const g = ctx.createLinearGradient(0, y + 7, 0, y + rh - 7);
    g.addColorStop(0, 'rgba(0,0,0,0.6)'); g.addColorStop(1, 'rgba(60,35,20,0.4)');
    ctx.fillStyle = g; ctx.fillRect(x + 7, y + 7, cw - 14, rh - 14);
    // letters / envelopes in some cubbies
    if (rnd() < 0.35) { ctx.fillStyle = `rgb(${200 + rnd() * 30},${190 + rnd() * 25},${165 + rnd() * 20})`; ctx.fillRect(x + 14 + rnd() * 10, y + rh - 34, cw - 40, 22); }
    // brass tag
    ctx.fillStyle = '#c99f55'; ctx.fillRect(x + cw / 2 - 16, y + rh - 12, 32, 9);
    ctx.fillStyle = '#2a1a0a'; ctx.font = `700 8px ${FONT_DISPLAY}`; ctx.textAlign = 'center';
    ctx.fillText(String(100 + r * 10 + k + 1), x + cw / 2, y + rh - 5);
    // hanging key with fob
    if (rnd() < 0.7) {
      const kx = x + cw / 2 + (rnd() - 0.5) * 10;
      ctx.strokeStyle = '#d4ad62'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(kx, y + 12); ctx.lineTo(kx, y + 30); ctx.stroke();
      ctx.fillStyle = '#b8873e'; ctx.beginPath(); ctx.ellipse(kx, y + 40, 6, 11, 0, 0, TAU); ctx.fill();
    }
  }
  return tex(c);
}

/* ------------------------------------------------------------------ */

export function glowCanvas(size = 128, stops = [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  return tex(c, { clamp: true });
}

/** Wall wash: upward fan of light for sconces (bright at the bottom centre). */
export function washCanvas() {
  const W = 256, H = 256, c = canvas(W, H), ctx = c.getContext('2d');
  ctx.save(); ctx.translate(W / 2, H * 0.9); ctx.scale(1, 1.8);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, W / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.22, 'rgba(255,255,255,0.42)'); g.addColorStop(0.55, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(-W / 2, -H, W, H * 2);
  ctx.restore();
  // fade the bottom edge (the lamp sits there)
  ctx.globalCompositeOperation = 'destination-out';
  const f = ctx.createLinearGradient(0, H * 0.86, 0, H);
  f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = f; ctx.fillRect(0, H * 0.86, W, H * 0.14);
  ctx.globalCompositeOperation = 'source-over';
  return tex(c, { clamp: true });
}
