import * as THREE from 'three';

/** Small procedural-texture toolkit for the forest floor. Everything is deterministic. */

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

export function canvasTex(c, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  return t;
}

export function dataTex(arr, w, h, { srgb = false, repeat = true, aniso = 8, mips = true } = {}) {
  const t = new THREE.DataTexture(arr, w, h, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

/** Tileable smooth value noise (period = cells), returns Float32Array in [0,1]. */
export function valueNoise(w, h, cx, cy, rnd) {
  const g = new Float32Array(cx * cy);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const out = new Float32Array(w * h);
  // per-column lattice indices and weights do not depend on the row
  const X0 = new Int32Array(w), X1 = new Int32Array(w), SX = new Float64Array(w);
  for (let x = 0; x < w; x++) {
    const fx = (x / w) * cx, ix = Math.floor(fx), tx = fx - ix;
    SX[x] = tx * tx * (3 - 2 * tx); X0[x] = ix % cx; X1[x] = (ix + 1) % cx;
  }
  for (let y = 0; y < h; y++) {
    const fy = (y / h) * cy, iy = Math.floor(fy), ty = fy - iy;
    const sy = ty * ty * (3 - 2 * ty);
    const r0 = (iy % cy) * cx, r1 = ((iy + 1) % cy) * cx, row = y * w;
    for (let x = 0; x < w; x++) {
      const sx = SX[x], x0 = X0[x], x1 = X1[x];
      const a = g[r0 + x0], b = g[r0 + x1], c = g[r1 + x0], d = g[r1 + x1];
      const ab = a + (b - a) * sx;
      out[row + x] = ab + ((c + (d - c) * sx) - ab) * sy;
    }
  }
  return out;
}

/** Tileable fbm from value noise. */
export function fbmTile(w, h, cx, cy, oct, rnd, gain = 0.5) {
  const out = new Float32Array(w * h);
  let amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    const n = valueNoise(w, h, cx << o, cy << o, rnd);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    norm += amp; amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

/** Height field (Float32, 0..1) -> RGBA normal map bytes (tangent space, +Z out). */
export function normalFromHeight(hf, w, h, strength = 2, wrap = true) {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ym = (y > 0 ? y - 1 : wrap ? h - 1 : 0) * w, yp = (y < h - 1 ? y + 1 : wrap ? 0 : h - 1) * w, row = y * w;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : wrap ? w - 1 : 0, xp = x < w - 1 ? x + 1 : wrap ? 0 : w - 1;
      const dx = (hf[row + xp] - hf[row + xm]) * strength;
      const dy = (hf[yp + x] - hf[ym + x]) * strength;
      // DataTexture (flipY=false): row index increases with v
      const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (row + x) * 4;
      out[i] = (-dx * l * 0.5 + 0.5) * 255; out[i + 1] = (-dy * l * 0.5 + 0.5) * 255; out[i + 2] = (l * 0.5 + 0.5) * 255; out[i + 3] = 255;
    }
  }
  return out;
}

/** Separable box blur on a Float32 field (wrapping). */
export function blurField(f, w, h, r, passes = 2) {
  let a = f, b = new Float32Array(f.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += a[y * w + ((k + w) % w)];
      for (let x = 0; x < w; x++) {
        b[y * w + x] = s / (2 * r + 1);
        s += a[y * w + ((x + r + 1) % w)] - a[y * w + ((x - r + w) % w)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += b[((k + h) % h) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = s / (2 * r + 1);
        s += b[((y + r + 1) % h) * w + x] - b[((y - r + h) % h) * w + x];
      }
    }
  }
  return a;
}

/** Read a canvas channel into a Float32 field in [0,1]. */
export function canvasField(ctx, w, h, ch = 0) {
  const d = ctx.getImageData(0, 0, w, h).data;
  const f = new Float32Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = d[i * 4 + ch] / 255;
  return f;
}

/**
 * Build an RGBA texture for alpha-tested foliage: colour comes from `colorCanvas` (drawn on an
 * opaque matte so mip levels do not bleed black), alpha from `alphaCanvas`.
 */
export function foliageTex(colorCtx, alphaCtx, w, h, aniso = 8) {
  const c = colorCtx.getImageData(0, 0, w, h).data;
  const a = alphaCtx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    // flip rows so v=0 is the canvas bottom (DataTexture has flipY=false)
    const sy = h - 1 - y;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, j = (sy * w + x) * 4;
      out[i] = c[j]; out[i + 1] = c[j + 1]; out[i + 2] = c[j + 2]; out[i + 3] = a[j + 3];
    }
  }
  const t = dataTex(out, w, h, { srgb: true, repeat: false, aniso });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;

/** Low-res tileable fbm, bilinearly upsampled to w x h (cheap for low-frequency masks). */
export function fbmTileFast(w, h, cx, cy, oct, rnd, gain = 0.5, div = 4) {
  const lw = Math.max(8, w / div) | 0, lh = Math.max(8, h / div) | 0;
  const lo = fbmTile(lw, lh, cx, cy, oct, rnd, gain);
  const out = new Float32Array(w * h);
  const X0 = new Int32Array(w), X1 = new Int32Array(w), TX = new Float64Array(w);
  for (let x = 0; x < w; x++) { const fx = (x / w) * lw, x0 = Math.floor(fx); TX[x] = fx - x0; X0[x] = x0; X1[x] = (x0 + 1) % lw; }
  for (let y = 0; y < h; y++) {
    const fy = (y / h) * lh, y0 = Math.floor(fy), ty = fy - y0, r0 = y0 * lw, r1 = ((y0 + 1) % lh) * lw, row = y * w;
    for (let x = 0; x < w; x++) {
      const tx = TX[x], x0 = X0[x], x1 = X1[x];
      const a = lo[r0 + x0], b = lo[r0 + x1], c = lo[r1 + x0], d = lo[r1 + x1];
      out[row + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

/** Soft round sprite (white, radial falloff) for fast blob stamping. */
let _blob = null;
export function blobSprite() {
  if (_blob) return _blob;
  const [c, x] = makeCanvas(64, 64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  _blob = c;
  return c;
}

/**
 * Cheap image-based lighting: a sky built from flat-coloured sphere bands and patches, prefiltered
 * through the shared PMREM generator (ctx.pmrem). The meshes use the same emissive Lambert program
 * the engine's RoomEnvironment already compiled, and the default 256 size keeps PMREM's blur
 * program cached, so no shader compiles happen at build time.
 *   bands:   [{ t0, t1, color, p0?, pl? }]  polar angle from straight up (radians), optional azimuth
 *            range (phi measured as in SphereGeometry after the x flip: -z is 1.5 PI)
 *   patches: [{ dir: Vector3, radius, color }] soft caps around a direction (sun, moon glow)
 */
export function bandedEnvironment(pmrem, { bands = [], patches = [], sigma = 0.04 } = {}) {
  const scene = new THREE.Scene();
  // RoomEnvironment holds one PointLight, so its Lambert program was compiled for exactly one; an
  // (unlit, black-diffuse) light here gives the identical program key and avoids a recompile
  scene.add(new THREE.PointLight(0xffffff, 0));
  const geos = [];
  const add = (geo, color) => {
    geo.scale(-1, 1, 1); // inward-facing so FrontSide renders from the inside
    geos.push(geo);
    scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x000000, emissive: color })));
    return geo;
  };
  const TAU = Math.PI * 2;
  bands.forEach((b, i) => add(new THREE.SphereGeometry(100 - i * 0.5, 32, Math.max(2, Math.ceil((b.t1 - b.t0) * 8)), b.p0 ?? 0, b.pl ?? TAU, b.t0, b.t1 - b.t0), b.color));
  const up = new THREE.Vector3(0, 1, 0);
  patches.forEach((p, i) => {
    const g = add(new THREE.SphereGeometry(80 - i, 20, 3, 0, TAU, 0, p.radius), p.color);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, p.dir.clone().normalize()));
  });
  const rt = pmrem.fromScene(scene, sigma, 0.1, 500);
  for (const g of geos) g.dispose();
  return rt.texture;
}

/*
 * Tiny anti-aliased rasteriser for procedural textures, drawing straight into Float32 fields
 * (wrapping, so results tile). Far cheaper than stroking thousands of canvas paths and reading
 * them back with getImageData. `bufs` is an array of fields, `vals` the value painted into each;
 * every pixel moves toward its value by coverage * alpha.
 */
export function paintLine(bufs, vals, W, H, x0, y0, x1, y1, w, a = 1, clip = null) {
  const r = w * 0.5 + 1;
  let minx = Math.floor(Math.min(x0, x1) - r), maxx = Math.ceil(Math.max(x0, x1) + r);
  let miny = Math.floor(Math.min(y0, y1) - r), maxy = Math.ceil(Math.max(y0, y1) + r);
  // optional clip rect [x0, y0, x1, y1) instead of wrapping
  if (clip) { minx = Math.max(minx, clip[0]); miny = Math.max(miny, clip[1]); maxx = Math.min(maxx, clip[2] - 1); maxy = Math.min(maxy, clip[3] - 1); }
  const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1e-6;
  const hw = Math.max(0.5, w * 0.5), thin = w < 1 ? w : 1;
  const nb = bufs.length;
  for (let y = miny; y <= maxy; y++) {
    const row = (((y % H) + H) % H) * W;
    const py = y + 0.5 - y0;
    for (let x = minx; x <= maxx; x++) {
      const px = x + 0.5 - x0;
      let t = (px * dx + py * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = px - dx * t, ey = py - dy * t;
      let c = hw + 0.5 - Math.sqrt(ex * ex + ey * ey);
      if (c <= 0) continue;
      if (c > 1) c = 1;
      c *= thin * a;
      const i = row + (((x % W) + W) % W);
      for (let k = 0; k < nb; k++) { const b = bufs[k]; b[i] += (vals[k] - b[i]) * c; }
    }
  }
}
/** Polyline as connected segments ([[x, y], ...]). */
export function paintPolyline(bufs, vals, W, H, pts, w, a = 1) {
  for (let i = 0; i < pts.length - 1; i++) paintLine(bufs, vals, W, H, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, a);
}
/** Filled, rotated, anti-aliased ellipse. */
export function paintEllipse(bufs, vals, W, H, cx, cy, rx, ry, rot = 0, a = 1) {
  const R = Math.max(rx, ry) + 1;
  const co = Math.cos(rot), si = Math.sin(rot), mr = Math.max(0.5, Math.min(rx, ry));
  const nb = bufs.length;
  for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) {
    const row = (((y % H) + H) % H) * W;
    const py = y + 0.5 - cy;
    for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
      const px = x + 0.5 - cx;
      const lx = (px * co + py * si) / rx, ly = (-px * si + py * co) / ry;
      let c = (1 - Math.sqrt(lx * lx + ly * ly)) * mr + 0.5;
      if (c <= 0) continue;
      if (c > 1) c = 1;
      c *= a;
      const i = row + (((x % W) + W) % W);
      for (let k = 0; k < nb; k++) { const b = bufs[k]; b[i] += (vals[k] - b[i]) * c; }
    }
  }
}
/**
 * A polyline stroked like a single canvas path: coverage is the max over its segments (joints and
 * overlaps do not darken twice), then composited once with alpha `a`.
 */
let _cov = null;
export function paintStroke(bufs, vals, W, H, pts, w, a = 1) {
  if (!_cov || _cov.length < W * H) _cov = new Float32Array(W * H);
  const cov = _cov;
  const r = w * 0.5 + 1, hw = Math.max(0.5, w * 0.5), thin = w < 1 ? w : 1;
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
  for (let s = 0; s < pts.length - 1; s++) {
    const x0 = pts[s][0], y0 = pts[s][1], x1 = pts[s + 1][0], y1 = pts[s + 1][1];
    const minx = Math.floor(Math.min(x0, x1) - r), maxx = Math.ceil(Math.max(x0, x1) + r);
    const miny = Math.floor(Math.min(y0, y1) - r), maxy = Math.ceil(Math.max(y0, y1) + r);
    if (minx < bx0) bx0 = minx; if (maxx > bx1) bx1 = maxx; if (miny < by0) by0 = miny; if (maxy > by1) by1 = maxy;
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1e-6;
    for (let y = miny; y <= maxy; y++) {
      const row = (((y % H) + H) % H) * W;
      const py = y + 0.5 - y0;
      for (let x = minx; x <= maxx; x++) {
        const px = x + 0.5 - x0;
        let t = (px * dx + py * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - dx * t, ey = py - dy * t;
        let c = hw + 0.5 - Math.sqrt(ex * ex + ey * ey);
        if (c <= 0) continue;
        if (c > 1) c = 1;
        const i = row + (((x % W) + W) % W);
        if (c > cov[i]) cov[i] = c;
      }
    }
  }
  const nb = bufs.length, k = thin * a;
  const xs = Math.min(W, bx1 - bx0 + 1), ys = Math.min(H, by1 - by0 + 1);
  for (let y = by0; y < by0 + ys; y++) {
    const row = (((y % H) + H) % H) * W;
    for (let x = bx0; x < bx0 + xs; x++) {
      const i = row + (((x % W) + W) % W);
      const c = cov[i];
      if (c === 0) continue;
      cov[i] = 0;
      const ck = c * k;
      for (let j = 0; j < nb; j++) { const b = bufs[j]; b[i] += (vals[j] - b[i]) * ck; }
    }
  }
}

/** RGBA DataTexture for alpha-tested foliage from Float32 fields (rgb 0..255, alpha 0..1). */
export function fieldsToFoliageTex(R, G, B, A, w, h, aniso = 8) {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = h - 1 - y; // v = 0 at the bottom, matching the canvas-based atlases
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, j = sy * w + x;
      out[i] = R[j]; out[i + 1] = G[j]; out[i + 2] = B[j]; out[i + 3] = Math.min(255, A[j] * 255);
    }
  }
  const t = dataTex(out, w, h, { srgb: true, repeat: false, aniso });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}
