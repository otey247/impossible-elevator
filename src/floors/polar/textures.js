import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { makeCanvas, dataTex, valueNoise, fbmTile, fbmTileFast, normalFromHeight, blurField, canvasField, smooth, lerp, clamp01 } from '../forest/util.js';

/* Procedural textures for the polar night. Everything deterministic, canvas / typed arrays. */

/**
 * Wind-packed snow: asymmetric sastrugi ripples (sharp windward crest, long lee slope) warped by
 * noise, plus grain. Returns a tileable tangent-space normal map; A = height.
 */
export function snowNormal(seed = 3, aniso = 8) {
  const S = 512;
  const rnd = mulberry32(seed);
  const warp = fbmTileFast(S, S, 3, 3, 3, rnd);
  const warp2 = fbmTileFast(S, S, 6, 6, 2, rnd);
  const mask = fbmTileFast(S, S, 4, 2, 2, rnd);
  const grain = valueNoise(S, S, 128, 128, rnd);
  const h = new Float32Array(S * S);
  const TAU = 6.2831853;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const u = x / S, v = y / S;
    // wind-carved sastrugi: intermittent, sharp-crested ridges running along u, broken up by a
    // mask so the surface reads as packed snow (not ripples); soft undulations underneath
    const ph = (v * 6 + u + warp[i] * 3.2 + warp2[i] * 0.9) * TAU;
    const r = Math.pow(Math.sin(ph) * 0.5 + 0.5, 3.2);
    const m = smooth(0.42, 0.72, mask[i]);
    h[i] = warp[i] * 0.55 + r * m * 0.42 + warp2[i] * 0.12 + grain[i] * 0.05;
  }
  const n = normalFromHeight(h, S, S, 1.7);
  for (let i = 0; i < S * S; i++) n[i * 4 + 3] = clamp01(h[i]) * 255;
  return dataTex(n, S, S, { aniso });
}

/**
 * Sea ice detail: R = white crack network, G = frost flowers + trapped bubbles, B = milky
 * cloudiness. Tileable, 1024^2.
 */
export function iceDetail(seed = 9) {
  const S = 1024;
  const rnd = mulberry32(seed);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  x.lineCap = 'round'; x.lineJoin = 'round';
  const wrapPath = (pts, lw, style) => {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      x.beginPath();
      x.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let i = 1; i < pts.length; i++) x.lineTo(pts[i][0] + dx, pts[i][1] + dy);
      x.strokeStyle = style; x.lineWidth = lw; x.stroke();
    }
  };
  // red channel: long cracks that fork, and fine hairline crazing
  const crack = (x0, y0, a, len, w, depth) => {
    const pts = [[x0, y0]];
    let px = x0, py = y0;
    const n = Math.ceil(len / 9);
    for (let i = 0; i < n; i++) {
      a += (rnd() - 0.5) * 0.5;
      px += Math.cos(a) * 9; py += Math.sin(a) * 9;
      pts.push([px, py]);
      if (depth > 0 && rnd() < 0.07) crack(px, py, a + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.8), len * (0.3 + rnd() * 0.4), w * 0.6, depth - 1);
    }
    wrapPath(pts, w * 3, `rgba(255,0,0,${0.12})`);
    wrapPath(pts, w, `rgba(255,0,0,${0.85})`);
  };
  for (let i = 0; i < 9; i++) crack(rnd() * S, rnd() * S, rnd() * 6.28, 300 + rnd() * 600, 1.6 + rnd() * 1.4, 2);
  for (let i = 0; i < 60; i++) crack(rnd() * S, rnd() * S, rnd() * 6.28, 30 + rnd() * 90, 0.7, 0);
  // green channel: frost flowers (feathery rosettes) and bubbles
  x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 70; i++) {
    const cx = rnd() * S, cy = rnd() * S, R = 6 + rnd() * 16, arms = 5 + Math.floor(rnd() * 4);
    for (const dx of (cx < 40 ? [0, S] : cx > S - 40 ? [0, -S] : [0])) for (const dy of (cy < 40 ? [0, S] : cy > S - 40 ? [0, -S] : [0])) {
      x.strokeStyle = 'rgba(0,200,0,0.55)'; x.lineWidth = 1.1;
      x.beginPath();
      for (let k = 0; k < arms; k++) {
        const a = k / arms * 6.28 + rnd() * 0.4, l = R * (0.6 + rnd() * 0.5);
        const ex = cx + dx + Math.cos(a) * l, ey = cy + dy + Math.sin(a) * l;
        x.moveTo(cx + dx, cy + dy); x.lineTo(ex, ey);
        for (let b = 1; b < 4; b++) {
          const t = b / 4, bx = cx + dx + Math.cos(a) * l * t, by = cy + dy + Math.sin(a) * l * t, bl = l * 0.35 * (1 - t);
          x.moveTo(bx, by); x.lineTo(bx + Math.cos(a + 0.7) * bl, by + Math.sin(a + 0.7) * bl);
          x.moveTo(bx, by); x.lineTo(bx + Math.cos(a - 0.7) * bl, by + Math.sin(a - 0.7) * bl);
        }
      }
      x.stroke();
      x.fillStyle = 'rgba(0,255,0,0.5)';
      x.beginPath(); x.arc(cx + dx, cy + dy, 1.6, 0, 6.28); x.fill();
    }
  }
  x.fillStyle = 'rgba(0,120,0,0.6)';
  x.beginPath();
  for (let i = 0; i < 1400; i++) { const bx = rnd() * S, by = rnd() * S, r = 0.6 + Math.pow(rnd(), 3) * 3; x.moveTo(bx + r, by); x.arc(bx, by, r, 0, 6.28); }
  x.fill();
  const img = x.getImageData(0, 0, S, S);
  const cloud = fbmTileFast(S, S, 4, 4, 4, rnd);
  for (let i = 0; i < S * S; i++) img.data[i * 4 + 2] = cloud[i] * 255;
  const out = new Uint8Array(img.data.buffer.slice(0));
  for (let i = 0; i < S * S; i++) out[i * 4 + 3] = 255;
  return dataTex(out, S, S, { aniso: 8 });
}

/** Hoar frost crystals for the gate: R = frost coverage (feathery dendrites on a noise base). */
export function frostTexture(seed = 13) {
  const S = 512;
  const rnd = mulberry32(seed);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  x.lineCap = 'round';
  x.strokeStyle = 'rgba(255,255,255,0.5)';
  const dendrite = (x0, y0, a, len, w, depth) => {
    const ex = x0 + Math.cos(a) * len, ey = y0 + Math.sin(a) * len;
    x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.lineTo(ex, ey); x.stroke();
    if (depth <= 0) return;
    const nb = 3 + Math.floor(rnd() * 3);
    for (let i = 1; i <= nb; i++) {
      const t = i / (nb + 1);
      const bx = x0 + (ex - x0) * t, by = y0 + (ey - y0) * t;
      const l = len * 0.42 * (1 - t * 0.6);
      dendrite(bx, by, a + 1.05, l, w * 0.7, depth - 1);
      dendrite(bx, by, a - 1.05, l, w * 0.7, depth - 1);
    }
  };
  for (let i = 0; i < 46; i++) dendrite(rnd() * S, rnd() * S, rnd() * 6.28, 20 + rnd() * 50, 1.6, 2);
  let f = canvasField(x, S, S, 0);
  const base = fbmTileFast(S, S, 6, 6, 4, rnd);
  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    const v = clamp01(f[i] * 0.9 + smooth(0.45, 0.75, base[i]) * 0.55 + (rnd() < 0.02 ? 0.4 : 0));
    out[i * 4] = v * 255; out[i * 4 + 1] = base[i] * 255; out[i * 4 + 2] = 0; out[i * 4 + 3] = 255;
  }
  return dataTex(out, S, S, { aniso: 8 });
}

/** Weathered ship planking: strakes running along u, frost in the seams. map + normal. */
export function woodTextures(seed = 17) {
  const W = 512, H = 512;
  const rnd = mulberry32(seed);
  const grain = fbmTileFast(W, H, 2, 24, 4, rnd, 0.55, 2);
  const patch = fbmTileFast(W, H, 4, 4, 3, rnd);
  const strakes = 8;
  const h = new Float32Array(W * H), col = new Uint8Array(W * H * 4);
  const tone = [];
  for (let s = 0; s < strakes; s++) tone.push(0.75 + rnd() * 0.4);
  const butt = [];
  for (let s = 0; s < strakes; s++) butt.push([rnd(), rnd() * 0.5 + 0.5]);
  for (let y = 0; y < H; y++) {
    const fy = (y / H) * strakes, s = Math.floor(fy), t = fy - s;
    const seam = smooth(0.0, 0.06, t) * smooth(1.0, 0.94, t);
    for (let x = 0; x < W; x++) {
      const i = y * W + x, u = x / W;
      // butt joints between planks
      let bj = 1;
      for (const b of [butt[s][0], (butt[s][0] + butt[s][1]) % 1]) { const d = Math.abs(((u - b + 1.5) % 1) - 0.5); bj = Math.min(bj, smooth(0.0, 0.006, d)); }
      const g = grain[i];
      h[i] = seam * bj * (0.7 + 0.3 * g);
      const k = tone[s] * (0.75 + 0.5 * g) * (0.85 + 0.3 * patch[i]);
      // silver-grey weathered timber with darker tarry seams
      let r = 92 * k, gg = 84 * k, b = 76 * k;
      const sea = 1 - seam * bj;
      r = lerp(r, 30, sea * 0.8); gg = lerp(gg, 28, sea * 0.8); b = lerp(b, 28, sea * 0.8);
      col[i * 4] = r; col[i * 4 + 1] = gg; col[i * 4 + 2] = b; col[i * 4 + 3] = 255;
    }
  }
  const nrm = normalFromHeight(h, W, H, 3.0);
  return { map: dataTex(col, W, H, { srgb: true, aniso: 8 }), normalMap: dataTex(nrm, W, H, { aniso: 8 }) };
}

/**
 * Black-ice layout as a field over a square of `size` metres centred at the origin: > 0.5 is ice.
 * Returns { tex (R channel), sample(x, z) } so geometry and shaders agree.
 */
export function iceMask(patches, size = 240, seed = 23) {
  const S = 512;
  const rnd = mulberry32(seed);
  const n1 = fbmTileFast(S, S, 6, 6, 4, rnd, 0.5, 2);
  const n2 = valueNoise(S, S, 40, 40, rnd);
  const f = new Float32Array(S * S).fill(-1);
  const half = size / 2, px = size / (S - 1);
  for (const p of patches) {
    const c = Math.cos(p.a || 0), s = Math.sin(p.a || 0);
    // only touch the texels inside this patch's bounding box
    const ext = Math.max(p.rx, p.rz) * (p.lead ? 1.3 : 1.0) + 1;
    const x0 = Math.max(0, Math.floor((p.x - ext + half) / px)), x1 = Math.min(S - 1, Math.ceil((p.x + ext + half) / px));
    const y0 = Math.max(0, Math.floor((p.z - ext + half) / px)), y1 = Math.min(S - 1, Math.ceil((p.z + ext + half) / px));
    for (let y = y0; y <= y1; y++) {
      const dz = y * px - half - p.z;
      for (let x = x0; x <= x1; x++) {
        const dx = x * px - half - p.x;
        const lx = (dx * c - dz * s) / p.rx, lz = (dx * s + dz * c) / p.rz;
        let m;
        if (p.lead) {
          // a long refrozen lead: distance to a gently curving line
          const across = lz - Math.sin(lx * 2.2 + (p.ph || 0)) * 0.6;
          m = (1 - Math.abs(across)) * smooth(1.25, 0.85, Math.abs(lx));
        } else m = 1 - Math.sqrt(lx * lx + lz * lz);
        const i = y * S + x;
        if (m > f[i]) f[i] = m;
      }
    }
  }
  for (let i = 0; i < S * S; i++) f[i] += (n1[i] - 0.5) * 0.55 + (n2[i] - 0.5) * 0.12;
  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { const v = clamp01(0.5 + f[i] * 0.5); out[i * 4] = v * 255; out[i * 4 + 3] = 255; }
  const tex = dataTex(out, S, S, { repeat: false, mips: false, aniso: 1 });
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const sample = (x, z) => {
    const fx = (x / size + 0.5) * (S - 1), fz = (z / size + 0.5) * (S - 1);
    if (fx < 0 || fz < 0 || fx >= S - 1 || fz >= S - 1) return 0;
    const x0 = Math.floor(fx), z0 = Math.floor(fz), tx = fx - x0, tz = fz - z0;
    const a = out[(z0 * S + x0) * 4], b = out[(z0 * S + x0 + 1) * 4], c = out[((z0 + 1) * S + x0) * 4], d = out[((z0 + 1) * S + x0 + 1) * 4];
    return ((a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz) / 255;
  };
  return { tex, sample, size };
}

/** Soft radial sprite for flakes / glints. */
export function flakeSprite() {
  const [c, x] = makeCanvas(64, 64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/** The torn topsail: weathered canvas with a ragged foot, splits and holes (alpha-tested). */
export function tornSailTex(seed = 5) {
  const W = 128, H = 128;
  const rnd = mulberry32(seed);
  const [c, x] = makeCanvas(W, H);
  // weathered canvas: seams (vertical cloths), stains, frost toward the foot
  x.fillStyle = '#b8b2a6'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 9; i++) { x.fillStyle = `rgba(${90 + rnd() * 40},${85 + rnd() * 35},${70 + rnd() * 30},${0.08 + rnd() * 0.12})`; x.fillRect(i * W / 9, 0, 1, H); }
  for (let i = 0; i < 26; i++) {
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(70,62,50,${0.12 + rnd() * 0.18})`); g.addColorStop(1, 'rgba(70,62,50,0)');
    x.save(); x.translate(rnd() * W, rnd() * H); x.scale(6 + rnd() * 20, 4 + rnd() * 14); x.fillStyle = g; x.fillRect(-1, -1, 2, 2); x.restore();
  }
  // cut away: ragged foot, splits running up from it, a few holes
  x.globalCompositeOperation = 'destination-out';
  x.fillStyle = '#000';
  x.beginPath(); x.moveTo(0, H);
  let y = H * 0.78;
  for (let px = 0; px <= W; px += 3) { y += (rnd() - 0.5) * 9; y = Math.min(H * 0.97, Math.max(H * 0.55, y)); x.lineTo(px, y + (rnd() < 0.15 ? rnd() * 12 : 0)); }
  x.lineTo(W, H); x.closePath(); x.fill();
  for (let i = 0; i < 5; i++) {
    let px = 10 + rnd() * (W - 20), py = H;
    x.beginPath(); x.moveTo(px - 2.5, py);
    const top = H * (0.3 + rnd() * 0.35);
    const pts = [];
    while (py > top) { py -= 6; px += (rnd() - 0.5) * 4; pts.push([px, py]); }
    for (const [ax, ay] of pts) x.lineTo(ax - 0.4 - (ay - top) / H * 3, ay);
    for (let k = pts.length - 1; k >= 0; k--) x.lineTo(pts[k][0] + 0.4 + (pts[k][1] - top) / H * 3, pts[k][1]);
    x.lineTo(px + 2.5, H); x.closePath(); x.fill();
  }
  for (let i = 0; i < 6; i++) {
    x.beginPath();
    const cx = rnd() * W, cy = H * (0.15 + rnd() * 0.6), r = 2 + rnd() * 7;
    for (let k = 0; k <= 10; k++) { const a = k / 10 * 6.283, rr = r * (0.6 + rnd() * 0.6); x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.8); }
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
