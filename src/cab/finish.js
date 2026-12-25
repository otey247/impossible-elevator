import * as THREE from 'three';
import { canvas, toTexture, heightToNormal } from './textures.js';
import { mulberry32 } from '../core/noise.js';
import { loadTexture } from '../core/assets.js';
import woodUrl from '../assets/cab/wood.webp?url';
import wearUrl from '../assets/cab/wear.webp?url';
import { TRACES } from './traces.glsl.js';

/*
 * What sixty years and a weekly polish have done to the car. Materials get their wear in their own shaders, from where
 * a point lies on its part, so it survives the car being taken apart, merged or copied: texture coordinates are metres
 * (doors and front wall share one plane, x from the middle of the doorway, y from the floor).
 */

/** One leaf of veneer on the sheet, in metres. */
export const LEAF = { w: 0.68, h: 2.2 };
export const METAL = 0.5; // metres of brushed metal in one tile
const shared = { tWear: { value: null } };
const T = {};

/** Load and make what every car is finished with. */
export async function loadFinish() {
  const [wood, marks] = await Promise.all([loadTexture(woodUrl, { repeat: true }), loadTexture(wearUrl, { srgb: false, mips: false })]);
  T.wood = wood;
  // the two halves of the picture side by side in one texture: r finger marks and smears, g hairlines, b dirt
  const S = 512, c = canvas(S * 2, S), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(marks.image, 0, 0);
  const d = x.getImageData(0, 0, S * 2, S).data, out = x.createImageData(S, S), cloud = clouds(S, 71);
  for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) {
    const k = (i * S + j) * 4, a = (i * S * 2 + j) * 4;
    out.data[k] = d[a]; out.data[k + 1] = d[a + S * 4]; out.data[k + 2] = cloud[i * S + j] * 255; out.data[k + 3] = 255;
  }
  const w = canvas(S, S); w.getContext('2d').putImageData(out, 0, 0);
  shared.tWear.value = toTexture(w, { srgb: false });
  // the finger marks alone, as something to stamp on a canvas
  const p = canvas(S, S), px = p.getContext('2d'), pi = px.createImageData(S, S);
  for (let i = 0; i < S * S; i++) { pi.data[i * 4] = pi.data[i * 4 + 1] = pi.data[i * 4 + 2] = 255; pi.data[i * 4 + 3] = out.data[i * 4]; }
  px.putImageData(pi, 0, 0);
  T.prints = p;
  T.metal = brushed(S);
}
export const finishTextures = T;

/** Soft clouds that tile, 0 to 1. */
function clouds(n, seed) {
  const r = mulberry32(seed), a = new Float32Array(n * n); let sum = 0;
  for (let cells = 4, amp = 1; cells <= 64; cells *= 2, amp *= 0.56) {
    const g = Float32Array.from({ length: cells * cells }, () => r()); sum += amp;
    for (let y = 0; y < n; y++) {
      const fy = y / n * cells, y0 = fy | 0, y1 = (y0 + 1) % cells, ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < n; x++) {
        const fx = x / n * cells, x0 = fx | 0, x1 = (x0 + 1) % cells, tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const p = g[y0 * cells + x0] * (1 - sx) + g[y0 * cells + x1] * sx, q = g[y1 * cells + x0] * (1 - sx) + g[y1 * cells + x1] * sx;
        a[y * n + x] += (p * (1 - sy) + q * sy) * amp;
      }
    }
  }
  for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, (a[i] / sum - 0.5) * 1.9 + 0.5));
  return a;
}

/** Brushed metal: every column a scratch of its own that fades in and out. One tile serves for tone and roughness. */
function brushed(n) {
  const r = mulberry32(5), h = new Float32Array(n * n), wide = Array.from({ length: n }, () => r() - 0.5);
  for (let x = 0; x < n; x++) {
    const a = [0, 1, 2, 3].map(() => [r() * 0.5, r() * 6.28]), near = (wide[(x + n - 2) % n] + wide[(x + n - 1) % n] + wide[x] + wide[(x + 1) % n] + wide[(x + 2) % n]) * 0.35;
    for (let y = 0; y < n; y++) { let v = wide[x] * 0.6 + near; for (let k = 0; k < 4; k++) v += Math.sin(y / n * 6.2832 * (k + 1) + a[k][1]) * a[k][0] * 0.28; h[y * n + x] = v; }
  }
  const c = canvas(n, n), x = c.getContext('2d'), im = x.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const v = 226 + h[i] * 26; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
  x.putImageData(im, 0, 0);
  T.fibre = heightToNormal(h, n, n, 0.8);
  return toTexture(c, { srgb: false });
}

/** A texture of T with a scale of its own. */
export function scaled(t, sx, sy) { const c = t.clone(); c.repeat.set(sx, sy); c.needsUpdate = true; return c; }

/* ---------------- terrazzo ---------------- */

/** Stone chips in dark cement, ground flat: no two overlap, each has its own shape, stone and veins. */
export function terrazzo(n = 1024) {
  const r = mulberry32(31), c = canvas(n, n), x = c.getContext('2d'), im = x.createImageData(n, n), d = im.data, taken = new Uint8Array(n * n);
  const g = canvas(n, n), gx = g.getContext('2d'), gm = gx.createImageData(n, n), rough = gm.data, cloud = clouds(n, 33);
  for (let k = 0; k < n * n; k++) {
    const v = 47 + cloud[k] * 20 + (r() - 0.5) * 12 + (r() > 0.985 ? 38 * r() : 0); // sand in the cement
    d[k * 4] = v * 1.04; d[k * 4 + 1] = v; d[k * 4 + 2] = v * 0.93; d[k * 4 + 3] = 255;
    rough[k * 4] = rough[k * 4 + 1] = rough[k * 4 + 2] = 104 + cloud[k] * 30; rough[k * 4 + 3] = 255;
  }
  const stones = [[[196, 187, 170], 0.27], [[166, 153, 132], 0.25], [[122, 115, 106], 0.20], [[78, 75, 71], 0.12], [[142, 94, 64], 0.10], [[88, 101, 94], 0.06]];
  const pick = () => { let q = r(); for (const [s, p] of stones) if ((q -= p) <= 0) return s; return stones[0][0]; };
  const chip = (size) => {
    const cx = r() * n, cy = r() * n, sides = 4 + (r() * 4 | 0), a0 = r() * 6.28, planes = [];
    for (let i = 0; i < sides; i++) { const a = a0 + (i + (r() - 0.5) * 0.7) / sides * 6.283; planes.push([Math.cos(a), Math.sin(a), size * (0.55 + r() * 0.6)]); }
    const R = Math.ceil(size * 1.7 + 2), dist = (u, v) => { let m = -1e9; for (const [p, q, w] of planes) m = Math.max(m, u * p + v * q - w); return m; };
    const at = (u, v) => (((cy + v | 0) + n) % n) * n + (((cx + u | 0) + n) % n);
    for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) if (taken[at(u, v)] && dist(u, v) < 1.2) return;
    const stone = pick(), tone = 0.80 + r() * 0.34, veins = r() < 0.4 ? 0.22 : 0.06, va = r() * 6.28, vf = 0.35 + r() * 0.5, vx = Math.cos(va) * vf, vy = Math.sin(va) * vf;
    for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) {
      const m = dist(u, v); if (m > 0.8) continue;
      const k = at(u, v), cover = Math.min(1, Math.max(0, 0.5 - m * 0.9)); if (m < 0.6) taken[k] = 1;
      const wave = Math.sin(u * vx + v * vy + cloud[k] * 13), l = tone * (0.93 + cloud[(k * 7 + 13) % (n * n)] * 0.12) * (1 - veins * Math.max(0, wave * wave * wave)) * (1 - 0.16 * Math.exp(m * 0.9));
      for (let j = 0; j < 3; j++) d[k * 4 + j] += (stone[j] * l - d[k * 4 + j]) * cover;
      for (let j = 0; j < 3; j++) rough[k * 4 + j] += (66 - rough[k * 4 + j]) * cover;
    }
  };
  for (let i = 0; i < 420; i++) chip(8 + r() * 8);
  for (let i = 0; i < 2600; i++) chip(3.6 + r() * 4);
  for (let i = 0; i < 9000; i++) chip(1.1 + r() * 2);
  x.putImageData(im, 0, 0); gx.putImageData(gm, 0, 0);
  return { map: toTexture(c), roughnessMap: toTexture(g, { srgb: false }) };
}

/* ---------------- wear ---------------- */

const PARS = /* glsl */`
uniform sampler2D tWear;
float finWorn, finDull, finLacq; // bare metal, haze, and what has happened to the lacquer
/** How sharply the surface turns here, per metre: rounded edges are what hands and cloths rub first. */
float edgeOf(vec3 n, vec3 p) { return smoothstep(50.0, 260.0, length(fwidth(n)) / max(length(fwidth(p)), 1e-6)); }`;

/* Where hands go on the front of the car: the edges where the doors meet, round the windows, round the buttons. */
const FRONT = /* glsl */`
  vec2 M = vMapUv * ${METAL.toFixed(2)};
  vec3 a = texture2D(tWear, M / 0.25).rgb, b = texture2D(tWear, M / vec2(0.62, 0.45) + 0.37).rgb, big = texture2D(tWear, M * 0.83 + 0.11).rgb;
  float reach = smoothstep(0.62, 0.95, M.y) * smoothstep(1.85, 1.40, M.y);
  vec2 qw = abs(vec2(abs(M.x) - 0.225, M.y - 1.30)) - vec2(0.142, 0.692), qp = abs(M - vec2(0.7, 1.22)) - vec2(0.15, 0.38);
  float win = length(max(qw, 0.0)), pan = length(max(qp, 0.0));
  float hands = reach * exp(-abs(M.x) * 15.0) + 0.55 * smoothstep(0.16, 0.0, pan) + 0.25 * reach * smoothstep(0.05, 0.0, win);
  float kick = smoothstep(0.42, 0.02, M.y), scuff = kick * smoothstep(0.58, 0.78, texture2D(tWear, M * vec2(0.9, 5.3) + 0.23).b) * smoothstep(0.35, 0.6, big.b);
  float seam = smoothstep(0.0035, 0.0, win) * step(0.0005, win) + smoothstep(0.004, 0.0, pan) * step(0.0001, pan);
  float hair = b.g * (0.30 + 0.9 * kick + 0.4 * hands);
  finWorn = hair; finDull = clamp(a.r * (0.10 + 1.25 * hands) + 0.40 * hands * big.b + 0.35 * scuff + 0.07 * smoothstep(0.45, 0.85, big.b), 0.0, 1.0);
  diffuseColor.rgb *= (1.0 - 0.13 * finDull) * (1.0 + 0.10 * hair) * (0.95 + 0.10 * big.b);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.034, 0.024), 0.72 * clamp(seam, 0.0, 1.0) + 0.42 * scuff);`;

const KINDS = {
  front: { map: FRONT, rough: 'roughnessFactor = mix(roughnessFactor, 0.66, finDull * 0.75) + 0.10 * finWorn;' },
  /* lacquered brass: brown where the lacquer has yellowed, bright where it has been rubbed through */
  brass: {
    map: /* glsl */`
      vec2 M = vMapUv * ${METAL.toFixed(2)}; vec3 a = texture2D(tWear, M / 0.25 + 0.4).rgb, big = texture2D(tWear, M * vec2(1.3, 1.9) + 0.07).rgb;
      finWorn = clamp(edgeOf(vNormal, vViewPosition) + 0.55 * smoothstep(0.62, 0.86, big.b), 0.0, 1.0); finDull = a.r;
      diffuseColor.rgb *= mix(vec3(0.70, 0.70, 0.62) * (0.80 + 0.35 * big.b), vec3(1.06, 1.10, 1.12), finWorn) * (1.0 - 0.14 * a.r);`,
    rough: 'roughnessFactor = mix(roughnessFactor * 1.35, roughnessFactor * 0.72, finWorn) + 0.24 * finDull;',
  },
  rail: {
    map: /* glsl */`
      vec2 M = vMapUv * ${METAL.toFixed(2)}; vec3 a = texture2D(tWear, M / 0.22).rgb, b = texture2D(tWear, M / 0.36 + 0.5).rgb;
      finWorn = b.g; finDull = a.r * 0.8 + 0.25 * smoothstep(0.4, 0.8, b.b); diffuseColor.rgb *= 1.0 - 0.10 * finDull;`,
    rough: 'roughnessFactor += 0.26 * finDull + 0.08 * finWorn;',
  },
  /* the plates at foot height, which every shoe, pram and trolley has met */
  kick: {
    map: /* glsl */`
      vec2 M = vMapUv * ${METAL.toFixed(2)}; vec3 big = texture2D(tWear, M * vec2(1.1, 1.7) + 0.31).rgb; float low = smoothstep(0.15, 0.03, M.y);
      vec2 along = texture2D(tWear, M * vec2(0.8, 6.0) + 0.13).bg; float rubber = smoothstep(0.60, 0.80, along.x) * smoothstep(0.4, 0.6, big.b);
      finWorn = clamp(edgeOf(vNormal, vViewPosition) + texture2D(tWear, M * vec2(1.2, 3.1)).g + 0.8 * along.y * low, 0.0, 1.0); finDull = clamp(rubber + 0.5 * low * big.b, 0.0, 1.0);
      diffuseColor.rgb *= mix(vec3(0.80, 0.74, 0.66) * (0.75 + 0.4 * big.b), vec3(1.5, 1.4, 1.25), finWorn * 0.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.020, 0.017, 0.014), 0.72 * rubber);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.115, 0.095), 0.55 * smoothstep(0.022, 0.0, M.y) * big.b); // lint along the floor`,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.7, finDull * 0.8) - 0.10 * finWorn;',
    late: 'material.diffuseContribution = diffuseColor.rgb * 0.32;', // the film of dirt and polish on it
  },
  /* veneer under old french polish: hairlines in the lacquer, a little more colour at the rubbed edges */
  wood: {
    map: /* glsl */`
      vec2 M = vMapUv * vec2(${(LEAF.w * 2).toFixed(2)}, ${LEAF.h.toFixed(1)}); vec3 a = texture2D(tWear, M / 0.40).rgb, b = texture2D(tWear, M.yx * 1.1 + 0.2).rgb;
      finWorn = edgeOf(vNormal, vViewPosition); finLacq = 0.55 * a.g + 0.30 * b.g + 0.35 * smoothstep(0.35, 0.8, b.b) * 0.5 + 0.5 * b.r * smoothstep(0.45, 0.7, a.b);
      float gleam = 1.0 + 0.22 * (texture2D(tWear, vec2(M.x * 0.31, M.y * 1.7)).b - 0.5) * dot(normalize(vViewPosition), vec3(0.6, 0.0, 0.8)); // the figure shifts as you move
      diffuseColor.rgb *= gleam * mix(1.0, 0.55, finWorn);`,
    rough: 'roughnessFactor += 0.12 * finLacq;', late: 'material.clearcoatRoughness = clamp(material.clearcoatRoughness + 0.22 * finLacq, 0.0, 1.0); material.clearcoat *= 1.0 - 0.35 * finWorn;',
    coat: /* glsl */`{ // polish laid on by hand is never flat
      float h = texture2D(tWear, vMapUv * vec2(1.36, 2.2) * 0.9 + 0.6).b * 0.0011; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, clearcoatNormal), r2 = cross(clearcoatNormal, sx); float det = dot(sx, r1);
      clearcoatNormal = normalize(abs(det) * clearcoatNormal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2)); }`,
  },
};

KINDS.ceiling = {
  map: /* glsl */`
    vec2 M = vMapUv * ${METAL.toFixed(2)}; vec3 big = texture2D(tWear, M * 0.9 + 0.2).rgb, near = texture2D(tWear, M * 2.7).rgb;
    finDull = 0.6 * smoothstep(0.35, 0.8, big.b) + 0.2 * near.b; finWorn = near.g; // sixty years of breath and, for the first thirty, smoke
    diffuseColor.rgb *= mix(vec3(1.02, 1.0, 0.98), vec3(0.66, 0.54, 0.40), finDull);`,
  rough: 'roughnessFactor += 0.16 * finDull;',
};

/** The floor: wax thick along the walls, worn through where people come in, turn round and wait. uniforms: see traces.glsl.js. */
export function floorFinish(uniforms) {
  return {
    key: 'floor', uniforms, pars: TRACES.pars, coat: TRACES.coat,
    map: /* glsl */`
      vec2 P = vec2((vMapUv.x / 1.2 - 0.5) * 1.9, 2.2 - vMapUv.y / 1.4 * 2.08); // metres in the car
      vec3 big = texture2D(tWear, P * 0.9 + 0.4).rgb, a = texture2D(tWear, P * 2.3).rgb, b = texture2D(tWear, P.yx * 1.7 + 0.3).rgb;
      float round = length((P - vec2(0.0, 1.24)) * vec2(1.0, 0.86)), path = smoothstep(0.50, 0.12, abs(P.x) + 0.10 * P.y - 0.05) * smoothstep(1.25, 0.6, P.y);
      finWorn = clamp(max(smoothstep(0.66, 0.30, round + 0.22 * (big.b - 0.5)), path) + 0.35 * exp(-pow((round - 0.52) * 9.0, 2.0)), 0.0, 1.0); // in from the door, and round to face it
      float rim = min(0.95 - abs(P.x), min(P.y - 0.12, 2.2 - P.y)), nook = exp(-rim / 0.035), corner = exp(-length(vec2(0.95 - abs(P.x), min(P.y - 0.12, 2.2 - P.y))) / 0.10);
      finDull = clamp(finWorn * (0.45 + 0.55 * a.b) + 0.8 * nook, 0.0, 1.0); finLacq = finWorn;
      float hair = (a.g + b.g) * (0.3 + 0.9 * finWorn);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.56, 0.36), (1.0 - finWorn) * 0.75); // yellowed wax
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.150, 0.136, 0.116), 0.30 * finWorn * (0.6 + 0.8 * big.b) + 0.10 * hair);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.098, 0.078), clamp(0.62 * nook * (0.4 + big.b) + 0.75 * corner * smoothstep(0.25, 0.6, a.b), 0.0, 0.85));${TRACES.map}`,
    rough: `roughnessFactor = mix(roughnessFactor, 0.62, finDull * 0.7); ${TRACES.rough}`,
    late: `material.clearcoat *= 1.0 - 0.72 * finDull; material.clearcoatRoughness = clamp(material.clearcoatRoughness + 0.35 * finDull, 0.0, 1.0); ${TRACES.late}`,
  };
}

/** Give a material sixty years. kind: one of KINDS, or { map, rough, late, coat, pars, uniforms, key } of the caller's own. */
export function finish(mat, kind) {
  const k = typeof kind === 'string' ? KINDS[kind] : kind, name = typeof kind === 'string' ? kind : kind.key;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, k.uniforms);
    let f = sh.fragmentShader.replace('#include <common>', `#include <common>\n${PARS}\n${k.pars ?? ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\nfinWorn = finDull = finLacq = 0.0;\n{ ${k.map}\n}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${k.rough}\nroughnessFactor = clamp(roughnessFactor, 0.05, 1.0);`);
    if (k.late) f = f.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${k.late}`);
    if (k.coat) f = f.replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>\n${k.coat}`);
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `finish-${name}`;
  return mat;
}

/* ---------------- prints on glass ---------------- */

/** Press a few fingers onto a canvas. at: middle in pixels; mm: pixels per millimetre. */
export function pressFingers(ctx, x, y, mm, rand, alpha = 1) {
  const S = 512, cut = 64 + rand() * 64, sx = rand() * (S - cut), sy = rand() * (S - cut), size = cut * (250 / S) * mm;
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(rand() * 6.28); ctx.beginPath(); ctx.arc(0, 0, size / 2, 0, 6.3); ctx.clip();
  ctx.drawImage(T.prints, sx, sy, cut, cut, -size / 2, -size / 2, size, size); ctx.restore();
}
