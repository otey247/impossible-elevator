import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { makeCanvas, dataTex, fbmTileFast, blobSprite, foliageTex } from './util.js';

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
    // drawn long in the direction of the sun, so the shaft that comes through is round
    const px = p.u * S, py = p.v * S, R = p.r * S, n = Math.ceil(9 + R * 2.4);
    for (let i = 0; i < n; i++) {
      const rr = Math.sqrt(rnd()) * R, a = rnd() * 6.283;
      blob(px + Math.cos(a) * rr, py + Math.sin(a) * rr * p.sy, R * (0.13 + rnd() * 0.24), (0.45 + rnd() * 0.55) * p.k);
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
/* Tileable fbm noise for mist (R: large, G: detail, B: another large)   */
/* ------------------------------------------------------------------ */
export function mistNoise(seed = 71) {
  const S = 256;
  const rnd = mulberry32(seed);
  const a = fbmTileFast(S, S, 4, 4, 5, rnd, 0.55, 2);
  const b = fbmTileFast(S, S, 8, 8, 4, rnd, 0.5, 2);
  const c = fbmTileFast(S, S, 5, 5, 4, rnd, 0.5, 2);
  const out = new Uint8Array(S * S * 4);
  // stretched to use the whole range: fbm alone sits in a narrow grey band
  const wide = (v) => Math.min(1, Math.max(0, (v - 0.5) * 1.9 + 0.5)) * 255;
  for (let i = 0; i < S * S; i++) { out[i * 4] = wide(a[i]); out[i * 4 + 1] = wide(b[i]); out[i * 4 + 2] = wide(c[i]); out[i * 4 + 3] = 255; }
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
