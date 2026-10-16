import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';

/* Procedural canvas textures for the orbital station (all generated at build time). */

// CPU-backed canvases: reading pixels back never waits on queued GPU work
function cv(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d', { willReadFrequently: true }); return c; }
function tex(c, { srgb = true, rx = 1, ry = 1, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** Smooth tileable value-noise blotches composited over a canvas (computed in JS: canvas upscaling is slow). */
function blotches(ctx, w, h, cells, rnd, alpha, light = true, tint = null) {
  const grid = new Float32Array(cells * cells);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const s = cv(w, h), x = s.getContext('2d');
  const img = x.createImageData(w, h), d = img.data;
  const c = light ? 255 : 0;
  const tr = tint ? tint[0] : c, tg = tint ? tint[1] : c, tb = tint ? tint[2] : c;
  const tx = new Float32Array(w), x0s = new Int32Array(w), x1s = new Int32Array(w);
  for (let px = 0; px < w; px++) {
    const fx = (px + 0.5) / w * cells; const ix = Math.floor(fx); const t = fx - ix;
    tx[px] = t * t * (3 - 2 * t); x0s[px] = ix % cells; x1s[px] = (ix + 1) % cells;
  }
  for (let py = 0; py < h; py++) {
    const fy = (py + 0.5) / h * cells; const iy = Math.floor(fy); let ty = fy - iy; ty = ty * ty * (3 - 2 * ty);
    const r0 = (iy % cells) * cells, r1 = ((iy + 1) % cells) * cells;
    let k = py * w * 4;
    for (let px = 0; px < w; px++, k += 4) {
      const a0 = grid[r0 + x0s[px]], a1 = grid[r0 + x1s[px]], b0 = grid[r1 + x0s[px]], b1 = grid[r1 + x1s[px]];
      const a = a0 + (a1 - a0) * tx[px], b = b0 + (b1 - b0) * tx[px];
      d[k] = tr; d[k + 1] = tg; d[k + 2] = tb; d[k + 3] = (a + (b - a) * ty) * 255;
    }
  }
  x.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(s, 0, 0, w, h);
  ctx.restore();
}

/** Height canvas (grey) -> tangent-space normal map canvas. */
function normalFromHeight(hc0, strength = 2.0, size = 512) {
  let hc = hc0;
  if (hc0.width > size) { hc = cv(size, size); const x = hc.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(hc0, 0, 0, size, size); strength *= size / hc0.width; }
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = cv(w, h);
  const ox = out.getContext('2d');
  const img = ox.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x - 1, y) - H(x + 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = (dx / l * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ox.putImageData(img, 0, 0);
  return out;
}

/** White beta-cloth / MMOD shield panels for pressurised modules. Tile = 2.4 m x 2.4 m. */
export function hullTextures(seed = 3) {
  const rnd = mulberry32(seed);
  const S = 1024;
  const c = cv(S), x = c.getContext('2d');
  const hc = cv(S / 2), hx = hc.getContext('2d'); hx.scale(0.5, 0.5); // height at half resolution
  x.fillStyle = '#d9d6cf'; x.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080'; hx.fillRect(0, 0, S, S);
  // panel layout: rows of panels with staggered seams
  const rows = [0, 300, 560, 790, 1024];
  for (let r = 0; r < rows.length - 1; r++) {
    const y0 = rows[r], y1 = rows[r + 1];
    let xx = -Math.floor(rnd() * 200);
    while (xx < S) {
      const pw = 180 + Math.floor(rnd() * 220);
      const tone = 205 + Math.floor(rnd() * 26);
      const warm = rnd() * 8;
      x.fillStyle = `rgb(${tone + warm},${tone + warm * 0.6},${tone - 4})`;
      for (const off of [-S, 0, S]) x.fillRect(xx + off, y0, pw, y1 - y0);
      // pillowing in the height map
      const g = hx.createRadialGradient(xx + pw / 2, (y0 + y1) / 2, 10, xx + pw / 2, (y0 + y1) / 2, Math.max(pw, y1 - y0) * 0.7);
      g.addColorStop(0, '#9a9a9a'); g.addColorStop(1, '#7a7a7a');
      hx.fillStyle = g;
      for (const off of [-S, 0, S]) hx.fillRect(xx + off + 4, y0 + 4, pw - 8, y1 - y0 - 8);
      // seams
      x.fillStyle = 'rgba(70,68,64,0.85)';
      hx.fillStyle = '#303030';
      for (const off of [-S, 0, S]) { x.fillRect(xx + off, y0, 3, y1 - y0); hx.fillRect(xx + off, y0, 4, y1 - y0); }
      // fastener rows along the seams
      for (let yy = y0 + 18; yy < y1 - 10; yy += 34) {
        for (const off of [-S, 0, S]) {
          x.fillStyle = 'rgba(90,88,84,0.9)'; x.beginPath(); x.arc(xx + off + 10, yy, 3.2, 0, 7); x.fill();
          hx.fillStyle = '#d0d0d0'; hx.beginPath(); hx.arc(xx + off + 10, yy, 3.5, 0, 7); hx.fill();
        }
      }
      // occasional label / patch
      if (rnd() < 0.35) {
        const lx = xx + 30 + rnd() * (pw - 110), ly = y0 + 30 + rnd() * (y1 - y0 - 80);
        x.fillStyle = rnd() < 0.5 ? 'rgba(235,232,225,0.9)' : 'rgba(190,186,176,0.9)';
        x.fillRect(lx, ly, 60, 26);
        x.fillStyle = 'rgba(60,60,60,0.7)';
        for (let k = 0; k < 3; k++) x.fillRect(lx + 5, ly + 5 + k * 7, 20 + rnd() * 30, 2);
      }
      xx += pw;
    }
    x.fillStyle = 'rgba(70,68,64,0.9)'; x.fillRect(0, y0, S, 3);
    hx.fillStyle = '#303030'; hx.fillRect(0, y0, S, 4);
  }
  // discolouration, scuffs, thermal staining
  blotches(x, S, S, 12, rnd, 0.10, false);
  blotches(x, S, S, 40, rnd, 0.06, false);
  blotches(x, S, S, 9, rnd, 0.08, true, [196, 170, 120]);
  for (let i = 0; i < 70; i++) {
    x.strokeStyle = `rgba(80,76,70,${0.05 + rnd() * 0.1})`; x.lineWidth = 1 + rnd() * 2;
    const sx = rnd() * S, sy = rnd() * S; x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + (rnd() - 0.5) * 60, sy + (rnd() - 0.5) * 20); x.stroke();
  }
  // fine weave
  hx.setTransform(1, 0, 0, 1, 0, 0);
  blotches(hx, S / 2, S / 2, 256, rnd, 0.12, true);
  return { map: tex(c), normalMap: tex(normalFromHeight(hc, 3.5 / 2), { srgb: false }) };
}

/** Crinkled multi-layer insulation foil (normal map + slight albedo variation). */
let _foilN = null;
export function foilTextures(seed = 5, tone = [232, 178, 92]) {
  const rnd = mulberry32(seed);
  const S = 512;
  if (!_foilN) _foilN = foilNormal();
  const c = cv(S), x = c.getContext('2d');
  x.fillStyle = `rgb(${tone[0]},${tone[1]},${tone[2]})`; x.fillRect(0, 0, S, S);
  blotches(x, S, S, 24, rnd, 0.18, false);
  blotches(x, S, S, 10, rnd, 0.12, true);
  return { map: tex(c), normalMap: _foilN };
}
function foilNormal() {
  const rnd = mulberry32(5);
  const S = 512;
  const hc = cv(S), hx = hc.getContext('2d');
  hx.fillStyle = '#808080'; hx.fillRect(0, 0, S, S);
  blotches(hx, S, S, 16, rnd, 0.5, true);
  blotches(hx, S, S, 16, rnd, 0.5, false);
  for (let i = 0; i < 420; i++) {
    const v = Math.floor(rnd() * 255);
    hx.strokeStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.35})`;
    hx.lineWidth = 0.6 + rnd() * 2.5;
    const sx = rnd() * S, sy = rnd() * S, a = rnd() * Math.PI, l = 10 + rnd() * 60;
    hx.beginPath(); hx.moveTo(sx, sy);
    hx.lineTo(sx + Math.cos(a) * l * 0.5 + (rnd() - 0.5) * 10, sy + Math.sin(a) * l * 0.5 + (rnd() - 0.5) * 10);
    hx.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l); hx.stroke();
  }
  // quilting stitches
  hx.fillStyle = '#202020';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { hx.beginPath(); hx.arc(64 + i * 128, 64 + j * 128, 4, 0, 7); hx.fill(); }
  return tex(normalFromHeight(hc, 5), { srgb: false });
}

/** Solar array blanket: front cells (u = blanket width, 1 tile ~ 4.6 m x 4.6 m) and kapton back. */
export function solarTextures() {
  const rnd = mulberry32(11);
  const S = 1024;
  const c = cv(S), x = c.getContext('2d');
  x.fillStyle = '#c9a25a'; x.fillRect(0, 0, S, S);
  const cols = 8, rowsPer = 4, panels = 2;
  const pad = 6;
  const ph = S / panels;
  for (let p = 0; p < panels; p++) {
    const y0 = p * ph + 10, y1 = (p + 1) * ph - 10;
    const ch = (y1 - y0) / rowsPer, cw = (S - 16) / cols;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rowsPer; j++) {
      const cx = 8 + i * cw, cy = y0 + j * ch;
      const v = rnd();
      const g = x.createLinearGradient(cx, cy, cx + cw, cy + ch);
      g.addColorStop(0, `rgb(${18 + v * 10},${26 + v * 12},${66 + v * 22})`);
      g.addColorStop(1, `rgb(${12 + v * 8},${16 + v * 10},${44 + v * 18})`);
      x.fillStyle = g; x.fillRect(cx + pad / 2, cy + pad / 2, cw - pad, ch - pad);
      // fingers and bus bars
      x.fillStyle = 'rgba(170,175,190,0.35)';
      for (let k = 1; k < 6; k++) x.fillRect(cx + pad / 2, cy + pad / 2 + k * (ch - pad) / 6, cw - pad, 1);
      x.fillStyle = 'rgba(200,205,215,0.6)';
      x.fillRect(cx + cw / 2 - 1, cy + pad / 2, 2, ch - pad);
    }
  }
  const back = cv(512), bx = back.getContext('2d');
  bx.fillStyle = '#b4782c'; bx.fillRect(0, 0, 512, 512);
  blotches(bx, 512, 512, 16, rnd, 0.2, false);
  bx.fillStyle = 'rgba(240,230,210,0.55)';
  for (let i = 0; i <= 8; i++) bx.fillRect(i * 64 - 1, 0, 2, 512);
  for (let j = 0; j <= 4; j++) bx.fillRect(0, j * 128 - 1, 512, 3);
  return { front: tex(c), back: tex(back) };
}

/** Aluminium tread plate with panel seams and bolts. Tile = 2.4 m. */
export function deckTextures() {
  const rnd = mulberry32(21);
  const S = 1024;
  const c = cv(S), x = c.getContext('2d');
  const hc = cv(S / 2), hx = hc.getContext('2d'); hx.scale(0.5, 0.5); // height at half resolution
  x.fillStyle = '#8e9196'; x.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080'; hx.fillRect(0, 0, S, S);
  // diamond tread
  {
    // one 48 px tile of the tread pattern, then filled as a pattern
    const tile = (style, hh) => {
      const t = cv(48), tx = t.getContext('2d');
      tx.fillStyle = style;
      for (let yy = -24; yy < 72; yy += 24) for (let xx = ((yy / 24) & 1) ? -12 : -24; xx < 72; xx += 24) {
        const a = (((xx + yy) / 24) % 2 !== 0) ? 0.6 : -0.6;
        tx.save(); tx.translate(xx, yy); tx.rotate(a); tx.fillRect(-7, -hh / 2, 14, hh); tx.restore();
      }
      return t;
    };
    hx.fillStyle = hx.createPattern(tile('#b8b8b8', 3.6), 'repeat'); hx.fillRect(0, 0, S, S);
    x.fillStyle = x.createPattern(tile('rgba(190,194,200,0.35)', 3), 'repeat'); x.fillRect(0, 0, S, S);
  }
  // panels 1.2 m
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const px = i * 512, py = j * 512;
    x.fillStyle = `rgba(${rnd() < 0.5 ? 255 : 0},${rnd() < 0.5 ? 255 : 0},255,0.03)`; x.fillRect(px, py, 512, 512);
    x.strokeStyle = 'rgba(40,42,46,0.9)'; x.lineWidth = 4; x.strokeRect(px + 2, py + 2, 508, 508);
    hx.strokeStyle = '#202020'; hx.lineWidth = 6; hx.strokeRect(px + 2, py + 2, 508, 508);
    for (const [bx, by] of [[18, 18], [494, 18], [18, 494], [494, 494], [256, 18], [256, 494], [18, 256], [494, 256]]) {
      x.fillStyle = '#5d6066'; x.beginPath(); x.arc(px + bx, py + by, 6, 0, 7); x.fill();
      x.fillStyle = '#b5b8bd'; x.beginPath(); x.arc(px + bx - 1, py + by - 1, 3, 0, 7); x.fill();
      hx.fillStyle = '#e0e0e0'; hx.beginPath(); hx.arc(px + bx, py + by, 6, 0, 7); hx.fill();
    }
  }
  blotches(x, S, S, 10, rnd, 0.16, false);
  blotches(x, S, S, 48, rnd, 0.08, false);
  for (let i = 0; i < 160; i++) {
    x.strokeStyle = `rgba(${rnd() < 0.5 ? 40 : 220},${rnd() < 0.5 ? 40 : 220},${rnd() < 0.5 ? 45 : 225},${0.05 + rnd() * 0.1})`; x.lineWidth = 0.5 + rnd() * 1.5;
    const sx = rnd() * S, sy = rnd() * S; x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + (rnd() - 0.5) * 90, sy + (rnd() - 0.5) * 90); x.stroke();
  }
  const rc = cv(256), rx = rc.getContext('2d');
  rx.fillStyle = '#707070'; rx.fillRect(0, 0, 256, 256);
  blotches(rx, 256, 256, 12, rnd, 0.35, true);
  blotches(rx, 256, 256, 30, rnd, 0.25, false);
  return { map: tex(c), normalMap: tex(normalFromHeight(hc, 2.2 / 2), { srgb: false }), roughnessMap: tex(rc, { srgb: false }) };
}

/** Bar grating (alpha) for the see-through balcony floor. Tile = 0.4 m. */
export function gratingTextures() {
  const S = 256;
  const a = cv(S), x = a.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  x.fillStyle = '#fff';
  for (let i = 0; i < 8; i++) x.fillRect(i * 32, 0, 5, S); // bearing bars every 5 cm
  for (let j = 0; j < 4; j++) x.fillRect(0, j * 64, S, 4); // cross bars every 10 cm
  const c = cv(S), cx = c.getContext('2d');
  cx.fillStyle = '#a9adb2'; cx.fillRect(0, 0, S, S);
  cx.fillStyle = '#d4d7db';
  for (let i = 0; i < 8; i++) cx.fillRect(i * 32 + 1, 0, 2, S);
  const alpha = tex(a, { srgb: false });
  alpha.minFilter = THREE.LinearMipmapLinearFilter;
  return { map: tex(c), alphaMap: alpha };
}

/** Radiator panel: white with fluid-line ribs. */
export function radiatorTexture() {
  const rnd = mulberry32(31);
  const c = cv(512), x = c.getContext('2d');
  x.fillStyle = '#e7e8ea'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16; i++) { x.fillStyle = 'rgba(150,154,160,0.55)'; x.fillRect(i * 32 + 14, 0, 4, 512); }
  x.fillStyle = 'rgba(120,124,130,0.8)'; x.fillRect(0, 0, 512, 8); x.fillRect(0, 504, 512, 8);
  blotches(x, 512, 512, 10, rnd, 0.1, false);
  return tex(c);
}

/** Painted deck decals: walkway lines, deck number, cautions (transparent). */
export function decalTexture() {
  const c = cv(1024, 512), x = c.getContext('2d');
  x.clearRect(0, 0, 1024, 512);
  // [0..512] x [0..256]: big "12"
  x.fillStyle = 'rgba(232,190,40,0.9)';
  x.font = '900 230px "Inter Tight", Arial, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('12', 256, 138);
  // [512..1024] x [0..256]: hazard stripes
  x.save(); x.beginPath(); x.rect(512, 0, 512, 128); x.clip();
  for (let i = -8; i < 24; i++) { x.fillStyle = i % 2 ? 'rgba(20,20,20,0.92)' : 'rgba(232,190,40,0.92)'; x.beginPath(); x.moveTo(512 + i * 32, 0); x.lineTo(512 + i * 32 + 32, 0); x.lineTo(512 + i * 32 - 32, 128); x.lineTo(512 + i * 32 - 64, 128); x.fill(); }
  x.restore();
  // [512..1024] x [128..256]: caution text
  x.fillStyle = 'rgba(232,190,40,0.92)';
  x.fillRect(512, 140, 512, 104);
  x.fillStyle = 'rgba(20,20,20,0.95)';
  x.font = '800 44px "Inter Tight", Arial, sans-serif';
  x.fillText('TETHER AT ALL TIMES', 768, 194);
  // [0..1024] x [256..384]: walkway line (solid yellow)
  x.fillStyle = 'rgba(232,190,40,0.85)'; x.fillRect(0, 300, 1024, 40);
  // [0..512] x [384..512]: stencil "EXT PLATFORM 12-A"
  x.fillStyle = 'rgba(30,32,36,0.75)';
  x.font = '700 50px "JetBrains Mono", monospace';
  x.fillText('EXT PLATFORM 12-A', 256, 450);
  // [512..1024] x [384..512]: tether point ring
  x.strokeStyle = 'rgba(232,190,40,0.95)'; x.lineWidth = 12; x.beginPath(); x.arc(640, 448, 46, 0, 7); x.stroke();
  x.fillStyle = 'rgba(232,190,40,0.95)'; x.font = '800 34px "Inter Tight", Arial'; x.textAlign = 'left'; x.fillText('TETHER', 710, 448);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Small glowing window texture (warm interior). */
export function windowTexture() {
  const c = cv(128), x = c.getContext('2d');
  const g = x.createRadialGradient(64, 56, 4, 64, 64, 64);
  g.addColorStop(0, '#fff2d0'); g.addColorStop(0.5, '#e9b56c'); g.addColorStop(1, '#5a3a1c');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  x.fillStyle = 'rgba(40,30,20,0.5)'; x.fillRect(20, 80, 30, 48); x.fillRect(70, 20, 40, 8);
  return tex(c);
}
