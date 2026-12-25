import * as THREE from 'three';
import { SHAFT_GLSL } from './shaft.glsl.js';
import { canvas, FONT_DISPLAY } from './textures.js';
import { loadTexture } from '../core/assets.js';
import { settings } from '../core/settings.js';
import shaftUrl from '../assets/cab/shaft.webp?url';

/** The windows in the car doors, in metres: x from the middle of the doorway (mirrored), y from the floor. */
export const WINDOW = { x0: 0.095, x1: 0.355, y0: 0.62, y1: 1.98 };

const { smoothstep, clamp, lerp } = THREE.MathUtils;
const PERIOD = 48; // metres after which every pattern in the shaft repeats
const GLYPHS = '0123456789-L';
export const PICTURES = { L: 0, 2: 1, 7: 2, 9: 3, 12: 4, 21: 5, 44: 6 }; // columns of assets/finale/doors.webp
// what the building is made of, by height: earth, concrete and brick, timber, water, salt, sky, books, ice, and then...
const BORDERS = [0.45, 1.5, 4.3, 8.1, 9.7, 15.5, 31, 50]; // levels
const BEYOND = 8, WATER = 3, SKY = 5;
const zoneOf = (level) => { const k = BORDERS.findIndex((b) => level < b); return k < 0 ? BEYOND : k; };
/** Per kind of wall: its own glow, the light it throws into the car, its lamps, and the time between them (0: no lamps). */
const LOOK = [
  { glow: [0.110, 0.074, 0.046], pane: [0.040, 0.022, 0.011], lamp: [1.0, 0.50, 0.17], every: 0.8 },
  { glow: [0.030, 0.026, 0.022], pane: [0.050, 0.038, 0.026], lamp: [1.0, 0.72, 0.42], every: 0.85 },
  { glow: [0.060, 0.075, 0.030], pane: [0.17, 0.19, 0.06], lamp: [0.95, 0.90, 0.42], every: 1.1 },
  { glow: [0.10, 0.45, 0.50], pane: [0.02, 0.30, 0.36], lamp: null },
  { glow: [1.75, 1.40, 1.20], pane: [1.10, 0.78, 0.56], lamp: null },
  { glow: [0.25, 0.18, 0.20], pane: [0.36, 0.22, 0.20], lamp: null },
  { glow: [0.060, 0.034, 0.014], pane: [0.38, 0.19, 0.065], lamp: [1.0, 0.56, 0.20], every: 0.95 },
  { glow: [0.18, 0.62, 0.52], pane: [0.06, 0.36, 0.24], lamp: [0.72, 1.0, 0.90], every: 1.2 },
  { glow: [0.05, 0.04, 0.03], pane: [0.34, 0.20, 0.085], lamp: null },
];
const DOOR_LIGHT = [[1, 0.64, 0.34], [1, 0.83, 0.31], [0.3, 0.85, 1], [1, 0.47, 0.41], [0.55, 0.52, 1], [1, 0.7, 0.52], [0.4, 0.95, 0.72]];

/** Travel as a share of the whole, for a car that gathers speed over the first part of the ride and sheds it over the last. */
const UP = 0.22, DOWN = 0.25, ramp = (x) => x * x * x - (x * x * x * x) / 2, WHOLE = 1 - (UP + DOWN) / 2;
export function travelled(p) {
  p = clamp(p, 0, 1);
  return (UP * ramp(Math.min(1, p / UP)) + Math.max(0, Math.min(p, 1 - DOWN) - UP) + DOWN * (0.5 - ramp(Math.min(1, (1 - p) / DOWN)))) / WHOLE;
}
const paceAt = (p) => { const s = (x) => x * x * (3 - 2 * x); return s(clamp(p / UP, 0, 1)) * s(clamp((1 - p) / DOWN, 0, 1)); };
/** The level the indicator shows at p (see Elevator.update). */
const shown = (r, p) => r.from + (r.to - r.from) * smoothstep(p, 0.1, 0.9);
const search = (fn, target, up) => { let a = 0, b = 1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (fn(m) < target === up) a = m; else b = m; } return (a + b) / 2; };

/* ---------------- textures, shared by every car ---------------- */

const blank = () => { const t = new THREE.DataArrayTexture(new Uint8Array(4 * 8).fill(20), 1, 1, 8); t.needsUpdate = true; return t; };
const shared = { tShaft: { value: blank() }, tDoors: { value: null }, tGlyphs: { value: null } };

/** Load what the shaft is made of. `doors`: the row of pictures of the floors. */
export async function loadShaft(doors) {
  const img = (await loadTexture(shaftUrl, { mips: false })).image, S = 512, out = new Uint8Array(S * S * 4 * 8);
  const c = canvas(S * 4, S * 2), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  for (let i = 0; i < 8; i++) {
    const d = x.getImageData((i % 4) * S, i < 4 ? 0 : S, S, S).data;
    for (let r = 0; r < S; r++) out.set(d.subarray((S - 1 - r) * S * 4, (S - r) * S * 4), (i * S + r) * S * 4); // bottom row first
  }
  const t = new THREE.DataArrayTexture(out, S, S, 8);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  shared.tShaft.value = t; shared.tDoors.value = doors;
}

/** Digits as a stencil cuts them. */
function glyphs() {
  if (shared.tGlyphs.value) return;
  const S = 128, c = canvas(S * 8, S * 2), x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 ${S * 1.18}px ${FONT_DISPLAY}`;
  [...GLYPHS].forEach((g, i) => {
    const cx = (i % 8 + 0.5) * S, cy = (Math.floor(i / 8) + 0.5) * S;
    x.save(); x.beginPath(); x.rect(cx - S / 2 + 2, cy - S / 2 + 2, S - 4, S - 4); x.clip();
    x.fillStyle = '#fff'; x.translate(cx, cy + S * 0.05); x.scale(1.25, 1); x.fillText(g, 0, 0);
    x.fillStyle = '#000'; if (!'17-L'.includes(g)) x.fillRect(-3.5, -S, 7, S * 2); // the bridges that hold a stencil together
    x.restore();
  });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  shared.tGlyphs.value = t;
}
const NONE = [-1, -1];
/** A level as two glyphs of the sheet. */
const spell = (level) => {
  const s = level === 1 ? 'L' : String(level), g = [...s].slice(0, 2).map((ch) => GLYPHS.indexOf(ch));
  return g.length > 1 ? g : [g[0], -1];
};
const pack = (level) => { const [a, b] = spell(level); return b < 0 ? a + 1 : (a + 1) * 16 + b + 1; };

/* ---------------- the glass ---------------- */

const GLASS_PARS = /* glsl */`
varying vec3 vGlass, vEye; varying vec2 vPane; varying float vTrue;
${SHAFT_GLSL}
/** Distance to the nearest wire of a hexagonal mesh, cells one unit wide. */
float mesh(vec2 p) { const vec2 r = vec2(1.0, 1.7320508); vec2 a = mod(p, r) - r * 0.5, b = mod(p - r * 0.5, r) - r * 0.5, g = dot(a, a) < dot(b, b) ? a : b; g = abs(g); return 0.5 - max(dot(g, r * 0.5), g.x); }`;

const GLASS = /* glsl */`#include <color_fragment>
  vec2 paneM = vPane * vec2(${(WINDOW.x1 - WINDOW.x0).toFixed(3)}, ${(WINDOW.y1 - WINDOW.y0).toFixed(3)}), rimM = min(paneM, vec2(${(WINDOW.x1 - WINDOW.x0).toFixed(3)}, ${(WINDOW.y1 - WINDOW.y0).toFixed(3)}) - paneM);
  float pix = length(vec2(dFdx(vGlass.x), dFdy(vGlass.y))) + 1e-5;
  const float CELL = 0.021;
  float wireD = abs(mesh(paneM / CELL + vec2(0.13 * sin(paneM.y * 9.0), 0.1 * sin(paneM.x * 23.0)))) * CELL;
  float wire = clamp((0.00042 - wireD) / pix + 0.5, 0.0, 1.0) * min(1.0, 0.00084 / pix);
  vec3 marksA = sqrt(texture(tShaft, vec3(paneM * 1.13 + 0.21, 7.0)).rgb), marksB = sqrt(texture(tShaft, vec3(paneM * 2.9 + 0.5, 7.0)).rgb);
  // cast glass is never quite flat: it bends what is behind it a little, in long slow waves
  vec2 bend = vec2(sin(paneM.y * 31.0 + 2.0 * sin(paneM.x * 17.0)) + 0.6 * sin(paneM.y * 71.0 + paneM.x * 40.0), 0.5 * sin(paneM.x * 43.0 + paneM.y * 13.0)) * 0.0007;
  float film = 0.30 * smoothstep(0.025, 0.0, min(rimM.x, rimM.y)) + 0.07 * smoothstep(0.45, 0.8, marksA.g) + 0.10 * marksA.b * smoothstep(0.4, 1.3, vGlass.y);
  diffuseColor.rgb = mix(vec3(0.30, 0.27, 0.22) * film * 0.32, vec3(0.20, 0.185, 0.16), wire);
  vec3 outside = shaftView(vGlass, vEye, bend, pix / max(distance(vGlass, vEye), 0.05)) * (1.0 - wire) * (1.0 - film * 0.45) * vec3(0.90, 0.96, 0.92) * vTrue;`;

/** Clear cast glass with wire in it. What is behind it is worked out in the shader and shown as if it shone through. */
function glassMaterial(uniforms, ride) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.07, metalness: 0, ior: 1.52 });
  m.name = 'window';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGlass, vEye; varying vec2 vPane; varying float vTrue;')
      .replace('#include <project_vertex>', /* glsl */`#include <project_vertex>
        { // the car may stand turned about (floor -3); laid flat or shrunk it has no shaft (floor 13)
          vec3 away = mat3(modelMatrix) * normal; float turn = modelMatrix[2].z < 0.0 ? -1.0 : 1.0; vec3 at = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vTrue = abs(away.z) > 0.98 && abs(away.z) < 1.02 ? 1.0 : 0.0; vPane = uv;
          vGlass = vec3(turn * at.x, at.y, turn * at.z); vEye = vec3(turn * cameraPosition.x, cameraPosition.y, turn * cameraPosition.z); }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler2DArray;\n#define RIDE ${ride}\n${GLASS_PARS}`)
      .replace('#include <color_fragment>', GLASS)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor += film * 0.7 + wire * 0.3 + 0.05 * smoothstep(0.4, 0.8, marksB.g);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += outside;');
  };
  m.customProgramCacheKey = () => `cab-window-${ride}`;
  return m;
}

const FAR = 1000, CAB_HALF_DOOR = 0.45;
const TWIN = 'twin', HALL = 'hall';

/**
 * The building going by. `at` stands the car at a floor, `depart` sends it on its way; `update` keeps the shader's
 * account of what is near: borders between kinds of wall, landings, lamps, numbers.
 *
 * Now and then a ride goes wrong: the car meets its own twin, or the shaft opens onto a hall of elevators. Set
 * `strange` to 'twin' or 'hall' to have it on the next ride, or to 'none' to have an ordinary one.
 */
export class Shaft {
  constructor(light) {
    glyphs();
    const v4 = (n, w = 0) => Array.from({ length: n }, () => new THREE.Vector4(0, -2, 0, w));
    this.uniforms = {
      ...shared,
      uS: { value: 0 }, uBlur: { value: 0 }, uTime: { value: 0 }, uDoorShift: { value: 0 }, uLost: { value: 0 }, uFrame: { value: 0 }, uTaps: { value: 6 },
      uEdge: { value: new Float32Array(8) }, uLand: { value: v4(4) }, uLamp: { value: v4(4) }, uLampC: { value: Array.from({ length: 4 }, () => new THREE.Vector3()) }, uNum: { value: v4(4) },
      uCarC: { value: new THREE.Vector3(1.0, 0.74, 0.48) }, uAmbient: { value: new THREE.Vector3() }, uLeak: { value: new THREE.Vector3() },
      uSky: { value: new THREE.Vector4(-FAR, 0.05, 50, 0) }, uHall: { value: new THREE.Vector4(FAR, FAR, 1, 0) }, uTwin: { value: new THREE.Vector4(FAR, 0, FAR, FAR) }, uTwinPace: { value: 1 },
    };
    this.glass = []; // a material for each kind of ride, made when it is first wanted
    this.panes = [];
    this.material = this._glass(0);
    this.light = light;
    this.s = 0; // height of the car above the landing it left, in metres
    this.speed = 0; // metres a second, upward
    this.time = 0;
    this.quality = 'high';
    this.strange = null;
    this.rides = 0; this.since = 0; this.turn = 0;
    this.floor = null; this.ride = null;
    this.sweep = new THREE.Vector3(); this._pane = new THREE.Vector3(); this._amb = new THREE.Vector3();
    this.at({ level: 1, id: 'L' });
  }

  _glass(ride) { return (this.glass[ride] ??= glassMaterial(this.uniforms, ride)); }
  _dress(ride) { for (const p of this.panes) p.material = this._glass(ride); }

  /** Stand at a floor with the doors shut. */
  at(floor) {
    this.uniforms.uS.value = (((this.uniforms.uS.value) % PERIOD) + PERIOD) % PERIOD;
    this.floor = floor; this.ride = null; this.s = 0; this.speed = 0; this._s0 = this.uniforms.uS.value;
    const k = zoneOf(floor.level ?? 1);
    this.edges = BORDERS.map((_, i) => (i < k ? -FAR : FAR));
    this.landings = [{ s: 0, pic: -1, light: 1, level: floor.level ?? 1 }];
    this.lamps = []; this.numbers = [];
    this.sky = [-3, 1 / 16]; if (k === SKY) this.sky = [-60, 1 / 40];
    this._dress(0);
    this._feed(0);
  }

  /**
   * from, to: { level, id }; dur: seconds; p0: how far into the ride it already is (after a change of course).
   * The path is laid out at once: where each level lies, and what is to be seen on the way.
   */
  depart(from, to, dur, p0 = 0) {
    const was = p0 ? this.ride : null, r = this.ride = { from: from.level ?? 1, to: to.level ?? 1, dur, p0, dir: Math.sign((to.level ?? 1) - (from.level ?? 1)) || 1, beyond: !!to.beyond };
    const span = Math.abs(r.to - r.from);
    if (p0 === 0) this.rides++;
    r.kind = p0 ? was?.kind ?? null : this._strangeness(r);
    this._dress(r.beyond ? 3 : r.kind === HALL ? 1 : r.kind === TWIN ? 2 : 0);
    r.top = (2.9 + Math.min(span, 43) * 0.072) * (settings.calm ? 0.5 : 1) * (r.kind === HALL ? 0.8 : 1);
    r.length = r.top * dur * WHOLE;
    const start = this.s, v0 = this.speed;
    r.s = (p) => start + r.dir * r.length * (travelled(p) - travelled(p0));
    r.kick = p0 ? v0 - r.dir * r.top * paceAt(p0) : 0; // a change of course is felt, not seen as a jump
    r.t = 0;
    if (r.beyond) return this._beyond(r, zoneOf(r.from));
    const end = r.s(1), when = (level) => search((p) => shown(r, p), level, r.dir > 0);
    const lo = Math.min(r.from, r.to), hi = Math.max(r.from, r.to), k0 = zoneOf(r.from);
    // borders between kinds of wall; those the ride does not cross are out of the way
    this.edges = BORDERS.map((b, i) => (b > lo && b < hi ? r.s(when(b)) : b <= lo ? -FAR : FAR));
    const [salt, stars] = [this.edges[4], this.edges[5]];
    // the sky takes as long to turn black as the ride leaves it
    if (salt > -FAR && salt < FAR) { const twelve = 12 === r.from ? start : 12 > lo && 12 < hi ? r.s(when(12)) : end; this.sky = [salt - 0.6, 1 / clamp(Math.abs(twelve - salt) * 1.3, 4, 20)]; } else this.sky = [-60 + Math.min(start, end), 1 / 40];
    if (stars < FAR && stars > -FAR && salt === -FAR) this.sky = [stars - 60, 1 / 40];

    this.landings = [...this.landings.filter((l) => Math.abs(l.s - start) < 5), { s: end, pic: -1, light: 1, level: r.to }];
    this.lamps = []; this.numbers = [];
    const zoneAt = (s) => { let k = 0; this.edges.forEach((e, i) => { if (e < s) k = i + 1; }); return k; };
    const p1 = (a) => a.p, spots = [];
    if (!r.kind) for (const id of Object.keys(PICTURES)) {
      const level = id === 'L' ? 1 : Number(id);
      if (level > lo && level < hi) { const p = when(level); spots.push({ p, s: r.s(p), pic: PICTURES[id], level }); }
    }
    spots.sort((a, b) => p1(a) - p1(b));
    let last = { p: p0, s: start };
    for (const l of spots) {
      if (Math.abs(l.s - last.s) < 4.6 || (l.p - last.p) * dur < 0.8 || Math.abs(end - l.s) < 4.6) continue;
      this.landings.push({ s: l.s, pic: l.pic, light: 1, level: l.level }); last = l;
    }
    // lamps and numbers, clear of the landings and never closer together in time than the eye can take
    let next = p0 + 0.45 / dur, side = this.rides % 2 ? 1 : -1, lastNumber = start;
    for (let p = p0; p < 1; p += 0.02 / dur) {
      const s = r.s(p), k = zoneAt(s + 1.4), look = LOOK[k], clear = (gap) => this.landings.every((l) => s - l.s > 2.1 + gap || s - l.s < -gap - 0.4);
      if (look.lamp && p >= next && clear(0.4) && !r.kind) { this.lamps.push({ s: s + 1.4, x: side * 0.40, z: -1.12, r: 0.05, c: look.lamp, k: k ? 0.15 : 0.24 }); next = p + look.every / dur; side = -side; }
      if (![WATER, SKY, BEYOND].includes(k) && Math.abs(s - lastNumber) > 3.1 && clear(1.0)) { const level = Math.round(shown(r, p)); if (level) { this.numbers.push({ s: s + 1.25, g: spell(level), x: 0.42 * (this.numbers.length % 2 ? -1 : 1) }); lastNumber = s; } }
    }
    // something lives in the water
    const edge3 = this.edges[2], edge4 = this.edges[3], wet = [Math.max(edge3, Math.min(start, end)), Math.min(edge4, Math.max(start, end))];
    if (wet[1] - wet[0] > 1.5) { const mid = r.to > 4.3 && r.to < 8.1 ? end - r.dir * Math.min(5, Math.abs(end - start) * 0.5) : (wet[0] + wet[1]) / 2; r.beast = { p: search((p) => r.s(p) * r.dir, mid * r.dir, true), s: mid + 1.2 }; }
    if (!r.kind) return;
    const [a, b] = r.kind === HALL ? [0.17, settings.calm ? 0.86 : 0.88] : [0.22, 0.84];
    r.open = [r.s(a), r.s(b)].sort((x, y) => x - y); r.open[0] += r.kind === HALL ? 1.9 : 0.4; r.open[1] += r.kind === HALL ? 0.6 : 2;
    r.clock = 40 + this.turn * 13; r.meet = 0.52; r.pass = r.dir;
    if (was?.open) { // a change of course in the middle of it: what has been opened stays open
      const at = r.dir > 0 ? 0 : 1; r.open[at] = was.open[at];
      r.clock = was.clock + was.t * (settings.calm ? 0.5 : 1); r.pass = was.pass; r.meet = p0 - ((was.p ?? 0) - was.meet) * was.dur / dur;
    }
  }

  /** Up past the last floor. It stops dead with one enormous button outside: the thirteenth. */
  _beyond(r, k) {
    r.length = 14.5; r.dir = 1;
    const button = 2.5 * 2.4; // its middle, in the shaft's own height (see beyond() in the shader)
    this._s0 = (((button - 1.42 - r.length) % PERIOD) + PERIOD) % PERIOD;
    this.edges = BORDERS.map((_, i) => (i < k ? -FAR : 3.6 + i * 0.01));
    this.landings = this.landings.slice(0, 1); this.lamps = []; this.numbers = [];
  }

  /** Not on the first ride, and never on a short one; then every third or fourth. */
  _strangeness(r) {
    const forced = this.strange;
    this.strange = null;
    if (r.beyond) return null;
    if (forced) return forced === 'none' ? null : forced;
    this.since++;
    if (this.rides < 3 || this.since < 3 || r.dur < 3.4 || r.to > 44) return null;
    this.since = 0;
    return this.turn++ % 2 ? TWIN : HALL;
  }

  /**
   * p: progress of the ride, or null at rest. open: how far the doors are (0 to 1). leak: the world behind the doors.
   * beyond: on the way to the floor that does not exist, until `stopped`; `gone`: there is no shaft any more.
   */
  update(dt, { p = null, open = 0, leak = null, beyond = false, stopped = false, gone = false } = {}) {
    const u = this.uniforms, r = this.ride;
    this.time += dt;
    u.uTime.value = this.time % 960; u.uFrame.value = (u.uFrame.value + 1) % 64;
    u.uDoorShift.value = open * CAB_HALF_DOOR; this.open = open;
    if (leak) u.uLeak.value.set(leak.spill.r, leak.spill.g, leak.spill.b).multiplyScalar(leak.spillIntensity * 0.5);
    u.uLost.value = clamp(u.uLost.value + (gone ? dt : -dt) * 1.5, 0, 1);
    if (r?.beyond && beyond && !stopped) {
      r.t += dt; const s = r.length * Math.min(1, r.t / r.dur) ** 1.6;
      this.speed = dt > 0 ? (s - this.s) / dt : 0; this.s = s;
    } else if (r && p !== null) {
      r.t += dt; r.p = p;
      const s = r.s(p) + r.kick * r.t * Math.exp(-r.t / 0.3);
      this.speed = dt > 0 ? (s - this.s) / dt : 0; this.s = s;
    } else this.speed = 0;
    this._feed(dt);
  }

  _feed(dt) {
    const u = this.uniforms, r = this.ride, s = this.s;
    u.uS.value = this._s0 + s;
    u.uBlur.value = Math.min(Math.abs(this.speed) / 42, 0.3);
    u.uTaps.value = { high: 6, medium: 4, light: 3, low: 2 }[this.quality];
    this.edges.forEach((e, i) => { u.uEdge.value[i] = Math.abs(e) >= FAR ? e : e - s; });
    const near = (list, n) => (list.length <= n ? list : [...list].sort((a, b) => Math.abs(a.s - s - 0.8) - Math.abs(b.s - s - 0.8)).slice(0, n));
    const lands = near(this.landings, 4);
    u.uLand.value.forEach((v, i) => { const l = lands[i]; if (l) v.set(l.s - s, l.pic, l.light, pack(l.level)); else v.set(FAR, -2, 0, 0); });
    const nums = near(this.numbers, 3);
    u.uNum.value.forEach((v, i) => { const n = nums[i]; if (n) v.set(n.s - s, n.g[0], n.g[1], n.x); else v.set(FAR, ...NONE, 0); });
    u.uSky.value.set(this.sky[0] - s, this.sky[1], 50, 0);

    // light: wall lamps, open landings and the twin all shine into the car
    const glow = [];
    for (const l of near(this.lamps, 4)) glow.push({ y: l.s - s, x: l.x, z: l.z, r: l.r, c: l.c, k: l.k, in: 1 });
    for (const l of lands) if (l.pic >= 0) glow.push({ y: l.s - s + 1.25, x: 0, z: -0.62, r: 0.42, c: DOOR_LIGHT[l.pic], k: 0.05, in: 7 });
    u.uHall.value.set(FAR, FAR, 1, 0); u.uTwin.value.set(FAR, 0, FAR, FAR);
    if (r?.beast) { const t = (r.p ?? 0) - r.beast.p; u.uSky.value.z = -t * r.dur * 2.6 + 0.4; u.uSky.value.w = r.beast.s - s; }
    let hush = 0;
    if (r?.kind === HALL) {
      u.uHall.value.set(r.open[0] - s, r.open[1] - s, 1, r.clock + r.t * (settings.calm ? 0.5 : 1));
      hush = smoothstep(1.2 - Math.max(r.open[0] - s, s + 0.2 - r.open[1]), 0, 1.2);
    }
    if (r?.kind === TWIN) {
      // it comes the other way, keeps pace for the space of a breath, and goes
      const t = ((r.p ?? 0) - r.meet) * r.dur, hang = 0.75, y = -r.pass * (Math.sign(t) * Math.pow(Math.max(0, Math.abs(t) - hang), 1.7) * 8.5 + t * 0.22);
      u.uTwinPace.value = clamp(Math.abs(y - (this._twinY ?? y)) / Math.max(1e-3, Math.abs(this.speed) * dt), 0, 1); this._twinY = y;
      u.uTwin.value.set(y, 1, r.open[0] - s, r.open[1] - s);
      const n = spell(r.to); u.uNum.value[3].set(0, n[0], n[1], 0);
      glow.push({ y: y + 1.75, x: 0, z: -1.7, r: 0.34, c: [1.0, 0.70, 0.42], k: 0.55, in: 1.6 });
      hush = 1 - smoothstep(Math.abs(y), 1, 6);
    }
    this.hush = hush; // how far the walls that throw back the noise of the ride have gone
    glow.sort((a, b) => Math.abs(a.y - 1.2) - Math.abs(b.y - 1.2));
    u.uLamp.value.forEach((v, i) => { const g = glow[i], c = u.uLampC.value[i]; if (!g) { v.set(0, FAR, 0, 0.05); c.set(0, 0, 0); return; } v.set(g.x, g.y, g.z, g.r); c.set(...g.c).multiplyScalar(g.k * smoothstep(7 - Math.abs(g.y - 1.2), 0, 2.5)); });

    // the average of what is outside the windows, for the walls of the shaft and for the car
    let k = 0; const eyeAt = s + 1.4; this.edges.forEach((e, i) => { if (e < eyeAt) k = i + 1; });
    const look = LOOK[k], up = k === SKY ? clamp((eyeAt - this.sky[0]) * this.sky[1], 0, 1) : 0, fade = 1 - 0.93 * smoothstep(up, 0.3, 1);
    const soft = dt ? 1 - Math.exp(-dt * 7) : 1;
    this._amb.lerp(_v.set(...look.glow).multiplyScalar(fade), soft); u.uAmbient.value.copy(this._amb);
    const lifted = r?.kind ? 0.5 : 1, riding = r ? (1 - (this.open ?? 0)) * (1 - u.uLost.value) : 0;
    this._pane.lerp(_v.set(...look.pane).multiplyScalar(fade * lifted * riding), soft);
    if (this._pane.lengthSq() < 1e-6) this._pane.set(0, 0, 0);
    this._shine(glow);
  }

  /** Hand the brightest of it to the car (see carlight.js). */
  _shine(glow) {
    const L = this.light;
    if (!L) return;
    const calm = settings.calm;
    L.uPaneC.value.copy(this._pane).multiplyScalar(calm ? 10 : 24);
    L.uRay.value.forEach((v, i) => {
      const g = glow[i], c = L.uRayC.value[i];
      if (!g || calm || !this.ride) { c.set(0, 0, 0); return; }
      v.set(g.x * 2.1, g.y, Math.max(g.z, -0.9), Math.max(g.r, 0.09)); // farther out than it looks, so that it rakes along the walls
      c.set(...g.c).multiplyScalar((1 - (this.open ?? 0)) * g.k * g.in * 110 * smoothstep(4.2 - Math.abs(g.y - 1.3), 0, 2.2));
    });
    if (L.uPaneC.value.lengthSq() === 0 && L.uRayC.value.some((c) => c.lengthSq() > 0)) L.uPaneC.value.setScalar(1e-4);
  }
}
const _v = new THREE.Vector3();
