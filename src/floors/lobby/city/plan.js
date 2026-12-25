import * as THREE from 'three';
import { mulberry32 } from '../../../core/noise.js';

/*
 * The city outside the front of Halcyon House, as one mesh. The hotel stands at the head of an avenue that runs
 * straight away from its door; streets cross it every 86 metres. All of it is needed: at rest the avenue is seen
 * down its length, and when the city folds over (see fold.js) its roofs and back streets hang in plain sight.
 *
 * Walls that run along the avenue are cut every few metres, so that they can bend.
 */
export const ROAD = -0.14;
export const CITY = {
  near: -21.3,          // the hotel's front
  front: -36.6,         // the building line across the street
  half: 12, curb: 8.5,  // the avenue, from its middle to the buildings, and to the kerb
  block: 71, street: 15, rows: 10,
  kerbs: [4.0, 12.2],   // a cross street: where its roadway begins and ends, from the building line nearer the hotel
  columns: [[12, 74], [92, 150], [168, 226]], // blocks to the right of the avenue; the left is a mirror image
  lamp: 21.5,           // metres between street lamps
};
CITY.period = CITY.block + CITY.street;
CITY.end = CITY.front - CITY.period * CITY.rows;

/** What a surface is made of, for the shader. */
export const KIND = { wall: 0, roof: 1, trim: 2, dark: 3, glow: 4, ground: 5, blind: 6, flood: 7 };
export const STYLE = { tenement: 0, deco: 1, buff: 2, loft: 3, ashlar: 4, plain: 5 };

const STEP = 7.5; // longest piece of wall or road that may stay straight while the land bends

export class Mesher {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.tag = []; this.index = []; this.count = 0; }

  /** A flat patch: corner o, edges U and V (their cross product faces out), measured u0.. and v0.. in metres. */
  quad(o, U, V, { kind = 0, style = 0, seed = 0, extra = 0, wall = null, u0 = 0, v0 = 0, top = 0, cut = true } = {}) {
    const lu = Math.hypot(...U), lv = Math.hypot(...V), n = [U[1] * V[2] - U[2] * V[1], U[2] * V[0] - U[0] * V[2], U[0] * V[1] - U[1] * V[0]], l = Math.hypot(...n) || 1;
    const nu = cut ? Math.max(1, Math.ceil(Math.abs(U[2]) / STEP)) : 1, nv = cut ? Math.max(1, Math.ceil(Math.abs(V[2]) / STEP)) : 1, base = this.count;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const a = i / nu, b = j / nv;
      this.pos.push(o[0] + U[0] * a + V[0] * b, o[1] + U[1] * a + V[1] * b, o[2] + U[2] * a + V[2] * b);
      this.nor.push(127 * n[0] / l, 127 * n[1] / l, 127 * n[2] / l, 0);
      this.uv.push(u0 + lu * a, v0 + lv * b, wall ?? lu, top || v0 + lv);
      this.tag.push(kind, style, seed, extra);
    }
    this.count += (nu + 1) * (nv + 1);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = base + j * (nu + 1) + i, r = q + nu + 1; this.index.push(q, q + 1, r + 1, q, r + 1, r); }
  }

  /** An upright box between x0..x1, y0..y1 and z0 (nearer the hotel) .. z1, without its underside. `sides`: what each wall is, [+x, -x, +z, -z]. */
  box(x0, x1, y0, y1, z0, z1, opt = {}, sides = [opt, opt, opt, opt], roof = opt) {
    const h = y1 - y0, w = x1 - x0, d = z0 - z1, v0 = opt.v0 ?? y0;
    if (sides[0]) this.quad([x1, y0, z0], [0, 0, -d], [0, h, 0], { ...sides[0], v0 });
    if (sides[1]) this.quad([x0, y0, z1], [0, 0, d], [0, h, 0], { ...sides[1], v0 });
    if (sides[2]) this.quad([x0, y0, z0], [w, 0, 0], [0, h, 0], { ...sides[2], v0 });
    if (sides[3]) this.quad([x1, y0, z1], [-w, 0, 0], [0, h, 0], { ...sides[3], v0 });
    if (roof) this.quad([x0, y1, z0], [w, 0, 0], [0, 0, -d], { ...roof, u0: x0, v0: z0 });
  }

  /** A turned shape: [[radius, height], ...] */
  lathe(x, z, y, profile, n, opt) {
    const base = this.count;
    profile.forEach(([r, h], j) => {
      const [r0, h0] = profile[Math.max(0, j - 1)], [r1, h1] = profile[Math.min(profile.length - 1, j + 1)], l = Math.hypot(h1 - h0, r1 - r0) || 1, ny = (r0 - r1) / l, nr = (h1 - h0) / l;
      for (let i = 0; i <= n; i++) {
        const a = -i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        this.pos.push(x + r * c, y + h, z + r * s); this.nor.push(127 * c * nr, 127 * ny, 127 * s * nr, 0);
        this.uv.push(i / n * 6.28 * r, h, 6.28 * r, profile.at(-1)[1]); this.tag.push(opt.kind ?? 0, opt.style ?? 0, opt.seed ?? 0, opt.extra ?? 0);
      }
    });
    this.count += profile.length * (n + 1);
    for (let j = 0; j < profile.length - 1; j++) for (let i = 0; i < n; i++) { const q = base + j * (n + 1) + i, r = q + n + 1; this.index.push(q, q + 1, r + 1, q, r + 1, r); }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.nor), 4, true));
    g.setAttribute('aWall', new THREE.Float32BufferAttribute(this.uv, 4));
    g.setAttribute('aTag', new THREE.BufferAttribute(new Uint8Array(this.tag), 4));
    g.setIndex(this.index);
    return g;
  }
}

const byte = (r) => Math.floor(r() * 256);

/** Things on a roof: a water tank on legs, a stair head with a lamp over its door, ducts, a skylight, a chimney. */
function furnish(m, r, x0, x1, z0, z1, y, rich) {
  const w = x1 - x0, d = z0 - z1, at = (kx, kz) => [x0 + w * kx, z0 - d * kz];
  const trim = { kind: KIND.trim, style: 1, seed: byte(r) }, dark = { kind: KIND.dark, seed: byte(r) };
  if (w > 7 && d > 7) { // stair head
    const [x, z] = at(0.2 + r() * 0.5, 0.2 + r() * 0.5), h = 2.6, side = { kind: KIND.blind, style: STYLE.plain, seed: byte(r) };
    m.box(x, x + 3, y, y + h, z, z - 3.6, side, undefined, { kind: KIND.roof, seed: byte(r) });
    if (r() < 0.6) m.box(x + 1.2, x + 1.75, y + 2.1, y + 2.28, z + 0.12, z, { kind: KIND.glow, extra: 40 });
  }
  if (r() < 0.5 && w > 6) { // water tank
    const [x, z] = at(0.25 + r() * 0.5, 0.25 + r() * 0.5), R = 1.5 + r() * 0.7, leg = 2.4 + r() * 2, H = 3 + r();
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.box(x + a * R * 0.65 - 0.09, x + a * R * 0.65 + 0.09, y, y + leg, z + b * R * 0.65 + 0.09, z + b * R * 0.65 - 0.09, dark, undefined, null);
    m.lathe(x, z, y + leg, [[R * 0.98, 0], [R, H * 0.02], [R * 0.95, H]], rich ? 14 : 8, { kind: KIND.dark, seed: 200 });
    m.lathe(x, z, y + leg + H, [[R * 1.04, 0], [0.05, R * 0.62]], rich ? 14 : 8, { kind: KIND.dark, seed: 120 });
  }
  for (let i = 0, n = rich ? 4 : 2; i < n; i++) { // ducts, vents, chimneys
    const [x, z] = at(0.08 + r() * 0.8, 0.1 + r() * 0.8), a = 0.5 + r() * 1.6, b = 0.5 + r() * 1.8;
    m.box(x, Math.min(x + a, x1), y, y + 0.5 + r() * 1.5, z, Math.max(z - b, z1), r() < 0.5 ? trim : dark);
  }
  if (r() < 0.35 && w > 8) { const [x, z] = at(0.3 + r() * 0.3, 0.3 + r() * 0.3); m.box(x, x + 2.6, y, y + 0.5, z, z - 4.4, trim, undefined, { kind: KIND.glow, extra: 16 + Math.floor(r() * 24), seed: 7 }); }
}

/** One building on its plot. `fronts`: which walls face a street, [+x, -x, +z, -z]. */
function building(m, r, x0, x1, z0, z1, fronts, { h, style, seed = byte(r), shops, rich }) {
  const walls = fronts.map((f) => (f ? { kind: KIND.wall, style, seed, extra: shops ? 1 + Math.floor(r() * 8) : 0 } : { kind: KIND.blind, style: STYLE.plain, seed }));
  const roof = { kind: KIND.roof, seed: byte(r) }, stone = { kind: KIND.trim, style, seed };
  const crown = (a, b, c, d, y, out) => { // cornice and parapet
    m.box(a - out, b + out, y - 0.55, y, c + out, d - out, stone, undefined, stone); m.box(a, b, y, y + 0.9, c, d, stone, undefined, null);
  };
  const steps = h > 30 && r() < 0.75 ? (h > 44 && r() < 0.6 ? 2 : 1) : 0;
  let a = x0, b = x1, c = z0, d = z1, y = 0;
  for (let s = 0; s <= steps; s++) {
    const y1 = s === steps ? h : h * (steps === 2 ? [0.5, 0.78][s] : 0.66);
    m.box(a, b, y, y1, c, d, { v0: y }, walls.map((w) => ({ ...w, top: h })), roof);
    if (rich || s === steps) crown(a, b, c, d, y1, 0.32 + r() * 0.3);
    if (s === steps) furnish(m, r, a + 0.4, b - 0.4, c - 0.4, d + 0.4, y1, rich);
    const k = 2 + r() * 1.8; a += k; b -= k; c -= k; d += k; y = y1;
    if (b - a < 6 || c - d < 6) break;
  }
}

/** What closes the avenue: a stepped tower astride it, floodlit from its own ledges. At rest it is a glow in the mist; it is the first thing to rise. */
function tower(m) {
  const z = CITY.front - CITY.period * 6 + 3.5, stone = { kind: KIND.flood, style: STYLE.deco, seed: 5 }, fin = { ...stone, extra: 1 }, roof = { kind: KIND.roof, seed: 9 };
  let y = 0;
  for (const [half, y1, back, fins] of [[27, 38, 0, 9], [17, 92, 5, 7], [12, 118, 9, 5], [7.5, 134, 13, 3]]) {
    const d = half * 1.5, side = { ...stone, top: y1 + 1 };
    m.box(-half, half, y, y1, z - back, z - back - d, { v0: 0 }, [side, side, side, side], roof);
    for (let i = 0; i < fins; i++) for (const f of [1, -1]) { const x = -half + (i + 0.5) / fins * 2 * half; m.box(x - 0.55, x + 0.55, y, y1 + 1.6, f > 0 ? z - back + 0.7 : z - back - d, f > 0 ? z - back : z - back - d - 0.7, { ...fin, v0: 0 }); }
    for (const f of [-1, 1]) for (let i = 0; i < 4; i++) { const w = z - back - (i + 0.5) / 4 * d; m.box(f > 0 ? half : -half - 0.7, f > 0 ? half + 0.7 : -half, y, y1 + 1.6, w + 0.55, w - 0.55, { ...fin, v0: 0 }); }
    y = y1;
  }
  m.lathe(0, z - 18.6, y, [[7.2, 0], [5.6, 5], [3.4, 10], [2.2, 13]], 12, { ...fin, seed: 6 });
  m.lathe(0, z - 18.6, y + 13, [[1.7, 0], [1.7, 3.4]], 10, { kind: KIND.glow, extra: 120 }); m.lathe(0, z - 18.6, y + 16.4, [[2.1, 0], [0.6, 2.2], [0.25, 4.5], [0, 10]], 8, { ...fin, seed: 6 });
  for (const x of [-7.4, 0, 7.4]) m.box(x - 2.4, x + 2.4, 0, 8.5, z + 0.75, z + 0.7, { kind: KIND.glow, extra: 26 }); // the arches the traffic goes through
}

/** Which picture of the atlas each kind of sign uses, its size in metres, and the colour it throws around. */
const UPRIGHT = [[1, 0.25, 0.5], [1, 0.12, 0.08], [0.15, 0.85, 1], [0.2, 1, 0.35], [1, 0.5, 0.1], [0.25, 0.35, 1]], LYING = [[1, 0.1, 0.05], [1, 0.45, 0.08], [0.1, 1, 0.3], [1, 0.8, 0.55], [1, 0.12, 0.06], [1, 0.15, 0.45], [0.3, 0.8, 0.9]];
function hangSigns(places, rnd = mulberry32(41)) {
  const out = [], upright = (kind, x, z, y, h, side) => {
    const w = h * 128 / 448, cx = x - side * (w / 2 + 0.45);
    out.push({ w, h, y, u: [kind / 8 + 0.002, 0.004, (kind + 1) / 8 - 0.002, 0.996], seed: rnd(), faces: [{ x: cx, z: z + 0.16, ux: 1, uz: 0 }, { x: cx, z: z - 0.16, ux: -1, uz: 0 }], lx: cx, ly: y, lz: z, size: h * 0.9, colour: UPRIGHT[kind], board: [cx - w / 2 - 0.05, cx + w / 2 + 0.05, y - h / 2 - 0.05, y + h / 2 + 0.05, z + 0.14, z - 0.14] });
  };
  const lying = (kind, x, z, y, w, facing) => { // flat on a front that faces `facing` (0: the hotel, else -1 or 1 along x)
    const h = w / 4; out.push({ w, h, y, u: [0.752, 1 - (kind + 1) / 7 + 0.003, 0.998, 1 - kind / 7 - 0.003], seed: rnd(), faces: [facing ? { x: x + facing * 0.2, z, ux: 0, uz: -facing } : { x, z: z + 0.2, ux: 1, uz: 0 }], lx: x + facing * 0.6, ly: y, lz: z + (facing ? 0 : 0.6), size: w * 0.6, colour: LYING[kind] });
  };
  let k = 1;
  for (const p of places) { if (rnd() < 0.72) { const h = 5 + rnd() * 5; upright(k++ % 6, p.x, p.z, 5.2 + h / 2 + rnd() * 3, h, p.side); } else lying(k++ % 7, p.x, p.z, 6 + rnd() * 3, 4.5 + rnd() * 2, -p.side); }
  upright(0, -CITY.half, CITY.front - 1.2, 11.5, 9.5, -1); upright(1, CITY.half, CITY.front - 27, 13.5, 9, 1);
  lying(0, 19.5, CITY.front, 5.7, 5.2, 0); lying(3, -20, CITY.front, 6.1, 4.6, 0); lying(4, 30, CITY.front, 6.6, 5, 0); lying(2, -31, CITY.front, 7, 5, 0);
  return out;
}

/** Buildings, pavements, lamp posts and the road. Returns the geometry and where its lamps, signs and shops are. */
export function buildCity({ rows = CITY.rows, seed = 1931 } = {}) {
  const m = new Mesher(), r = mulberry32(seed), lamps = [], places = [];
  const { front, period, block, street, columns, half, curb, near } = CITY, W = columns.at(-1)[1] + 14, end = front - period * rows;

  // roadway and pavements
  m.quad([-W, ROAD, near], [W * 2, 0, 0], [0, 0, end - near], { kind: KIND.ground, v0: near, u0: -W });
  const pave = (x0, x1, z0, z1) => { const g = { kind: KIND.ground, extra: 1 }; m.box(x0, x1, ROAD, 0, z0, z1, { ...g, extra: 2 }, undefined, g); };
  pave(-W, W, near + 0.3, near - CITY.kerbs[0]);
  for (let n = 0; n < rows; n++) {
    const z0 = front - period * n, z1 = z0 - block;
    for (const s of [-1, 1]) columns.forEach(([a, b], c) => {
      const inner = c ? a - 3.5 : curb, outer = b + 3.5, lo = s > 0 ? inner : -outer, hi = s > 0 ? outer : -inner;
      pave(lo, hi, z0 + street - CITY.kerbs[1], z1 - CITY.kerbs[0]);
      // two rows of plots back to back, one facing each avenue
      const mid = (a + b) / 2, rich = c === 0 && n < 4;
      for (const [u0, u1, face] of [[a, mid - 2.5, 0], [mid + 2.5, b, 1]]) {
        if (c === 2 && face) continue; // nobody ever sees that far
        let z = z0;
        while (z > z1 + 1) {
          let d = 11 + r() * 11; if (z - d - 9 < z1) d = z - z1;
          const first = z === z0, last = z - d <= z1 + 0.01, x0 = s > 0 ? u0 : -u1, x1 = s > 0 ? u1 : -u0, toward = (s > 0) === (face === 0); // facing -x?
          const main = c === 0 && face === 0, tall = main ? 21 + r() ** 1.5 * 27 : 15 + r() ** 2 * (c ? 46 : 30), corner = main && first && n === 0;
          const h = corner ? (s > 0 ? 31 : 24) : tall, style = corner ? (s > 0 ? STYLE.deco : STYLE.ashlar) : Math.floor(r() * 5);
          building(m, r, x0, x1, z, z - d, [!toward, toward, first, last], { h, style, shops: c === 0 || r() < 0.4, rich });
          if (main && n < 7 && r() < (n < 3 ? 0.75 : 0.5) && !corner) places.push({ x: s * half, z: z - d * (0.25 + r() * 0.5), h, side: s });
          z -= d;
        }
      }
    });
  }

  tower(m);

  // street lamps along the avenue and along the street in front of the hotel
  const post = { kind: KIND.dark, seed: 40 };
  const lamp = (x, z, fine) => {
    lamps.push([x, 4.3, z]);
    m.lathe(x, z, 0, [[0.24, 0], [0.2, 0.42], [0.1, 0.55], [0.075, 0.7], [0.06, 3.75], [0.12, 3.85], [0.07, 3.95], [0.17, 4.06]], fine ? 12 : 6, post);
    m.lathe(x, z, 4.06, [[0.15, 0], [0.22, 0.2], [0.17, 0.42], [0.05, 0.5]], fine ? 14 : 6, { kind: KIND.glow, extra: 255 });
    m.lathe(x, z, 4.54, [[0.1, 0], [0.06, 0.1], [0, 0.26]], fine ? 12 : 5, post);
  };
  for (let k = 0; k < rows * 4; k++) for (const s of [-1, 1]) lamp(s * (curb + 0.75), front - CITY.lamp * (k + 0.5), k < 6);
  for (const x of [-60, -38.5, -17, 17, 38.5, 60]) { lamp(x, near - CITY.kerbs[0] + 0.55, Math.abs(x) < 20); lamp(x + 4, front + street - CITY.kerbs[1] - 0.55, Math.abs(x) < 20); }
  const signs = hangSigns(places);
  for (const { board: b } of signs) if (b) m.box(b[0], b[1], b[2], b[3], b[4], b[5], post);
  return { geometry: m.geometry(), lamps, signs, width: W, end };
}
