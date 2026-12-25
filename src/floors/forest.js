import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { loadTextures } from '../core/assets.js';
import { settings } from '../core/settings.js';
import { Simplex, mulberry32 } from '../core/noise.js';
import { createForestEnv } from './forest/env.js';
import { createMaterials } from './forest/materials.js';
import { surfaceMap } from './forest/surface.js';
import * as TX from './forest/textures.js';
import { Build, Field, scatter } from './forest/build.js';
import { trunkGeometry, crownFor, limbGeometry, saplingGeometry, vineMaple } from './forest/trees.js';
import { fernGeometry, sorrelGeometry, huckleberryGeometry, litterGeometry, stickGeometry, mushroomGeometry, bracketGeometry, logGeometry, rockGeometry, groundGeometry } from './forest/flora.js';
import { forestSky, lightShafts, dustMotes, mistBanks, butterflies, creekWater } from './forest/atmos.js';
import { TREES } from './forest/atlas.js';
import { forestSoundscape } from './forest/sound.js';
import { stageRoll } from './forest/roll.js';
import { bandedEnvironment } from './forest/util.js';
import barkC from '../assets/forest/bark_c.webp?url';
import barkH from '../assets/forest/bark_h.webp?url';
import duffC from '../assets/forest/duff_c.webp?url';
import duffH from '../assets/forest/duff_h.webp?url';
import mossC from '../assets/forest/moss_c.webp?url';
import mossH from '../assets/forest/moss_h.webp?url';
import underC from '../assets/forest/understory_c.webp?url';
import underD from '../assets/forest/understory_n.webp?url';
import coniferC from '../assets/forest/conifer_c.webp?url';
import coniferD from '../assets/forest/conifer_n.webp?url';
import treesC from '../assets/forest/trees_c.webp?url';
import treesD from '../assets/forest/trees_n.webp?url';

export const meta = { id: '2', label: '2', level: 2, name: 'The Old Growth', subtitle: 'A forest older than the building', voice: '2' };

/** Everything here was modelled and baked by scripts/bake/forest_*.py. */
export const load = () => loadTextures({
  barkC: [barkC, { repeat: true }], duffC: [duffC, { repeat: true }], mossC: [mossC, { repeat: true }],
  barkH: [barkH, { srgb: false, repeat: true }], duffH: [duffH, { srgb: false, repeat: true }], mossH: [mossH, { srgb: false, repeat: true }],
  underC: [underC, { aniso: 4 }], underD: [underD, { srgb: false, aniso: 2 }],
  coniferC: [coniferC, { aniso: 4 }], coniferD: [coniferD, { srgb: false, aniso: 2 }],
  treesC: [treesC, { aniso: 4 }], treesD: [treesD, { srgb: false, aniso: 1 }],
});

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1e-6;
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + dx * t - px, ez = az + dz * t - pz;
  return Math.sqrt(ex * ex + ez * ez);
}
/** Polyline distance with a uniform-grid index; exact below maxD, returns >= maxD beyond. */
function segIndex(pts, cell = 8, maxD = 10) {
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  x0 -= maxD; z0 -= maxD; x1 += maxD; z1 += maxD;
  const nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell);
  const grid = Array.from({ length: nx * nz }, () => []);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const cx0 = Math.floor((Math.min(a[0], b[0]) - maxD - x0) / cell), cx1 = Math.floor((Math.max(a[0], b[0]) + maxD - x0) / cell);
    const cz0 = Math.floor((Math.min(a[1], b[1]) - maxD - z0) / cell), cz1 = Math.floor((Math.max(a[1], b[1]) + maxD - z0) / cell);
    for (let cz = Math.max(0, cz0); cz <= Math.min(nz - 1, cz1); cz++) for (let cx = Math.max(0, cx0); cx <= Math.min(nx - 1, cx1); cx++) grid[cz * nx + cx].push(i);
  }
  return (px, pz) => {
    if (px < x0 || px > x1 || pz < z0 || pz > z1) return maxD * 4;
    const list = grid[Math.floor((pz - z0) / cell) * nx + Math.floor((px - x0) / cell)];
    let d = maxD * 4;
    for (const i of list) { const a = pts[i], b = pts[i + 1]; const v = segDist(px, pz, a[0], a[1], b[0], b[1]); if (v < d) d = v; }
    return d;
  };
}
/** Spatial hash of trees for neighbourhood queries. */
function treeGrid(trees, cell = 16) {
  // integer-keyed buckets (string keys allocated per lookup were a measurable build cost)
  const map = new Map();
  const key = (cx, cz) => (cx + 512) * 1024 + (cz + 512);
  for (const t of trees) {
    const k = key(Math.floor(t.x / cell), Math.floor(t.z / cell));
    let l = map.get(k);
    if (!l) map.set(k, (l = []));
    l.push(t);
  }
  const out = [];
  return (x, z) => {
    out.length = 0;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const l = map.get(key(cx + dx, cz + dz)); if (l) for (let i = 0; i < l.length; i++) out.push(l[i]); }
    return out;
  };
}
function catmull(ctrl, sub) {
  const out = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    for (let s = 0; s < sub; s++) {
      const t = s / sub, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}

export function create(ctx) {
  const T0 = performance.now();
  const Q = { high: 1, medium: 0.4, low: 0.25 }[ctx.quality] ?? 1, high = Q === 1;
  const world = new World(meta.id, {
    movement: 'walk',
    exposure: 1.0,
    bounds: 74,
    spill: new THREE.Color(0.95, 0.86, 0.52),
    spillIntensity: 0.5,
    bloom: { strength: 0.22, radius: 0.65, threshold: 1.1 },
  });
  world.surface = 'leaves';
  world.grade = { contrast: 1.12, saturation: 1.06, shadows: new THREE.Color(0.90, 1.0, 1.07), highlights: new THREE.Color(1.06, 1.0, 0.92), ao: 1, aoRadius: 0.7 };
  const scene = world.scene;

  /* ---------------------------------------------------------------- */
  /* Layout                                                            */
  /* ---------------------------------------------------------------- */
  // first light: the sun stands low, just off the left shoulder of the giant as seen from the gate
  const sunYaw = 0.10, sunUp = 0.385;
  const SUN = new THREE.Vector3(-Math.sin(sunYaw) * Math.cos(sunUp), Math.sin(sunUp), -Math.cos(sunYaw) * Math.cos(sunUp));
  const SUN_COL = new THREE.Color(1.0, 0.68, 0.35);
  const SUN_I = 12.0;
  const CANOPY = 50;
  const DOOR = { x: -11.5, z: -23.5 };
  const LOG = { x0: 4.6, z0: -5.6, x1: 27.0, z1: -19.5, R: 1.2 };
  const GIANT = { x: 3.1, z: -20.5, R: 3.5 };
  const creek = catmull([[38, 95], [30, 60], [22, 34], [17.5, 14], [18.5, -2], [23, -15], [21, -31], [14.5, -50], [16, -72], [9, -100], [2, -140], [-6, -190]], 8);
  const trail = catmull([[0.2, -2.5], [-1.6, -8], [-5.5, -14], [-9.5, -19.5], [-11.3, -22.3]], 6);
  const trail2 = catmull([[0.5, -2.5], [3.0, -9.3], [7.3, -13.4], [10.9, -18.6], [16, -26], [22, -36]], 6);
  const sxg = new Simplex(202), sxd = new Simplex(303);
  const creekD = segIndex(creek), trailD = segIndex(trail), trail2D = segIndex(trail2);
  const pathD = (x, z) => Math.min(trailD(x, z), trail2D(x, z));
  const logD = (x, z) => segDist(x, z, LOG.x0, LOG.z0, LOG.x1, LOG.z1);

  const gateFlat = (x, z) => smooth(3.2, 9.0, Math.hypot(x, z + 1.2));
  const doorFlat = (x, z) => smooth(2.8, 7.5, Math.hypot(x - DOOR.x, z - DOOR.z));
  function ground(x, z) {
    let h = sxg.fbm2(x * 0.017, z * 0.017, 2) * 1.0 + sxg.noise2(x * 0.075 + 3.1, z * 0.075) * 0.16;
    h *= gateFlat(x, z) * doorFlat(x, z);
    const dc = creekD(x, z);
    if (dc < 6) {
      h -= 0.55 * smooth(2.8, 0.4, dc);
      h += 0.1 * smooth(5.0, 3.0, dc) * smooth(2.0, 3.0, dc);
    }
    const r = Math.hypot(x, z);
    if (r > 60) h += smooth(70, 230, r) * (3.5 + 7 * (sxg.noise2(x * 0.008, z * 0.008) * 0.5 + 0.5));
    return h;
  }
  world.ground = ground;

  /* ---------------------------------------------------------------- */
  /* Holes in the canopy: each lets one shaft down onto a chosen spot   */
  /* ---------------------------------------------------------------- */
  const POOLS = [
    { x: -2.4, z: -8.6, y: 0, r: 2.0, k: 1.3, n: 2 },    // the path, a few steps out
    { x: -0.7, z: -4.9, y: 0, r: 1.3, k: 1.0, n: 1 },    // first ferns by the gate
    { x: -0.5, z: -2.9, y: 0, r: 0.9, k: 0.85, n: 1 },    // and dapples at the very threshold
    { x: -1.8, z: -7.0, y: 3.4, r: 1.7, k: 1.1, n: 1 },  // the maple over the path, so its leaves light up
    { x: -4.6, z: -15.5, y: 0, r: 2.6, k: 1.3, n: 2 },   // in the gap beside the giant
    { x: -3.4, z: -19.5, y: 6, r: 2.0, k: 1.2, n: 1 },   // along the giant's left flank
    { x: -2.6, z: -27, y: 0, r: 3.2, k: 1.2, n: 2 },     // behind it, for the silhouette
    { x: 9.5, z: -13.0, y: 0, r: 2.2, k: 1.1, n: 1 },    // right of the giant's shadow
    { x: -11, z: -20.4, y: 0, r: 2.8, k: 1.1, n: 2 },    // doorway clearing
    { x: 15.5, z: -12.5, y: 1.3, r: 3.2, k: 1.1, n: 2 }, // across the top of the nurse log
    { x: 10.4, z: -8.6, y: 1.5, r: 1.8, k: 1.0, n: 1 },
    { x: 8.5, z: -50, y: 0, r: 3.4, k: 0.9, n: 2 },
    { x: -8, z: -44, y: 0, r: 4.0, k: 1.0, n: 2 },
    { x: -18, z: 12, y: 0, r: 3.0, k: 1.0, n: 2 },
    { x: 7.5, z: 14, y: 0, r: 2.4, k: 1.0, n: 1 },
    { x: -30, z: -31, y: 0, r: 3.4, k: 0.9, n: 2 },
    { x: 28, z: 22, y: 0, r: 3.8, k: 0.9, n: 2 },
    { x: -3, z: 34, y: 0, r: 3.4, k: 0.9, n: 2 },
    { x: 34, z: -44, y: 0, r: 3.8, k: 0.8, n: 1 },
    { x: -40, z: -6, y: 0, r: 3.8, k: 0.8, n: 1 },
    { x: 21.5, z: -26, y: 0, r: 3.0, k: 1.0, n: 1 },     // the creek
  ];
  for (const p of POOLS) if (p.y === 0) p.y = ground(p.x, p.z);
  const toCanopy = (x, y, z) => { const t = (CANOPY - y) / SUN.y; return [x + SUN.x * t, z + SUN.z * t]; };
  const cps = POOLS.map((p) => toCanopy(p.x, p.y, p.z));
  const goboCenter = new THREE.Vector2(cps.reduce((s, c) => s + c[0], 0) / cps.length, cps.reduce((s, c) => s + c[1], 0) / cps.length);
  const GOBO_SIZE = 300;
  const goboTex = TX.goboTexture(POOLS.map((p, i) => ({ u: (cps[i][0] - goboCenter.x) / GOBO_SIZE + 0.5, v: 1 - ((cps[i][1] - goboCenter.y) / GOBO_SIZE + 0.5), r: p.r / GOBO_SIZE, k: p.k, sy: 1 / SUN.y })));
  const shafts = [];
  const srnd = mulberry32(77);
  for (const p of POOLS) {
    for (let i = 0; i < p.n; i++) {
      const ox = (srnd() - 0.5) * p.r * 0.8, oz = (srnd() - 0.5) * p.r * 0.8, y0 = Math.max(ground(p.x + ox, p.z + oz), p.y) - 0.2;
      shafts.push({ x: p.x + ox, y: y0, z: p.z + oz, len: (CANOPY + 6 - y0) / SUN.y, w: p.r * (i === 0 ? 0.42 : 0.24) * (0.9 + srnd() * 0.3), k: p.k * (i === 0 ? 1 : 0.75), ph: srnd() });
    }
  }

  const FOG_COL = new THREE.Color(0.115, 0.17, 0.18);
  const noiseT = TX.mistNoise(71);
  const env = createForestEnv({
    sunDir: SUN, sunColor: SUN_COL.clone().multiplyScalar(SUN_I), canopyH: CANOPY, goboTex, goboCenter, goboSize: GOBO_SIZE, noiseTex: noiseT, trunks: [GIANT, { x: -9.8, z: -43, R: 2.4 }],
    fogCol: FOG_COL, fogSun: new THREE.Color(0.66, 0.38, 0.13),
    fog: { density: 0.0075, falloff: 0.018, sunPow: 8.0, sunAmt: 1.0 },
  });
  scene.fog = new THREE.FogExp2(FOG_COL.getHex(), 0.005);

  /* ---------------------------------------------------------------- */
  /* Lights + environment                                              */
  /* ---------------------------------------------------------------- */
  const sun = new THREE.DirectionalLight(SUN_COL, SUN_I);
  const sunTarget = new THREE.Object3D();
  sunTarget.position.set(-2, 0, -8);
  sun.target = sunTarget;
  sun.position.copy(sunTarget.position).addScaledVector(SUN, 240);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(high ? 3072 : 2048);
  Object.assign(sun.shadow.camera, { left: -62, right: 62, top: 62, bottom: -32, near: 50, far: 330 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.05;
  // nothing that casts a shadow ever moves far, so the map is drawn once, in much finer detail than
  // could be afforded every frame
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  scene.add(sun, sunTarget);
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.42, 0.62, 0.72), new THREE.Color(0.16, 0.15, 0.07), 0.75));
  {
    // skylight through a closed canopy: a cool ceiling, a warm quarter where the sun is, dark duff below
    const PI = Math.PI;
    scene.environment = bandedEnvironment(ctx.pmrem, {
      bands: [
        { t0: 0, t1: PI * 0.18, color: new THREE.Color(0.55, 0.78, 0.95) },
        { t0: PI * 0.18, t1: PI * 0.32, color: new THREE.Color(0.34, 0.50, 0.56) },
        { t0: PI * 0.32, t1: PI * 0.5, color: new THREE.Color(0.26, 0.36, 0.36) },
        { t0: PI * 0.5, t1: PI, color: new THREE.Color(0.09, 0.08, 0.05) },
      ],
      patches: [{ dir: SUN.clone().setY(0.30), radius: 0.55, color: new THREE.Color(2.6, 1.8, 0.95) }],
      sigma: 0.06,
    });
    scene.environmentIntensity = 0.68;
  }
  world.add(forestSky(env));

  /* ---------------------------------------------------------------- */
  /* Materials                                                         */
  /* ---------------------------------------------------------------- */
  const A = ctx.assets;
  const PUDDLES = [[-1.5, -6.9, 0.85], [-3.4, -10.9, 1.1], [-0.2, -4.3, 0.5], [-8.6, -19.0, 0.9], [6.2, -14.6, 1.1]];
  const M = createMaterials(env, {
    ...A,
    barkD: surfaceMap(ctx.renderer, A.barkH, { metres: [2, 4], depth: 0.055, open: 0.75 }),
    duffD: surfaceMap(ctx.renderer, A.duffH, { metres: [2.4, 2.4], depth: 0.05, open: 0.8 }),
    mossD: surfaceMap(ctx.renderer, A.mossH, { metres: [1, 1], depth: 0.05, open: 0.8 }),
  }, { relief: high, puddles: high ? PUDDLES : [] });
  const wood = new Build({ alpha: true }), leaves = new Build({ sway: true }), moss = new Build({ sway: true }); // one-off limbs and foliage, merged

  /* ---------------------------------------------------------------- */
  /* Trees                                                             */
  /* ---------------------------------------------------------------- */
  const trnd = mulberry32(1234);
  const trees = [];
  const hero = (x, z, R, H, o = {}) => trees.push({ x, z, R, H, tier: 0, ...o });
  hero(GIANT.x, GIANT.z, GIANT.R, 90, { scar: 0.7, lobes: 8, flare: 1.05, sprouts: 1.5, giant: true, mossDir: 2.2, mossH: 5 });
  hero(-9.8, -43, 2.4, 82, { scar: 0.6 });
  hero(12.5, -36, 2.1, 78);
  hero(10.5, 12.0, 2.9, 86, { scar: 1 });
  hero(-12.5, 4.0, 3.1, 88, { sprouts: 1 });
  hero(-21.5, -17.5, 2.3, 80);
  hero(3.5, 17.5, 1.9, 74);
  hero(4.5, -66, 2.7, 84);
  hero(28, -31, 2.5, 80);
  hero(-6.5, 26, 2.2, 78);
  hero(-31, -8, 2.6, 82);
  // a family circle of young trunks around an old burned stump
  const FC = { x: -27, z: -46 };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    trees.push({ x: FC.x + Math.cos(a) * 5.2, z: FC.z + Math.sin(a) * 5.2, R: 0.9 + trnd() * 0.5, H: 58 + trnd() * 10, tier: 1 });
  }
  // keep the shafts' way down clear of trunks
  const corridor = (x, z, R) => shafts.some((s) => {
    const reach = (CANOPY * 0.9 - s.y) / SUN.y;
    return segDist(x, z, s.x, s.z, s.x + SUN.x * reach, s.z + SUN.z * reach) < R * 1.1 + s.w + 0.3;
  });
  const okSpot = (x, z, R, spacing) => {
    if (Math.abs(x) < 7.5 && z > -13 && z < 7) return false;
    if (Math.hypot(x - DOOR.x, z - DOOR.z) < 9 + R) return false;
    if (creekD(x, z) < 3.5 + R * 1.4) return false;
    if (logD(x, z) < LOG.R + R * 1.6 + 1.5) return false;
    if (trailD(x, z) < 1.5 + R) return false;
    if (Math.hypot(x - FC.x, z - FC.z) < 8) return false;
    for (const t of trees) if (Math.hypot(t.x - x, t.z - z) < (t.R + R) * 1.7 + spacing) return false;
    return !corridor(x, z, R);
  };
  const upSun = (x, z) => z < -40 && Math.abs(Math.atan2(-x, -z) - sunYaw) < 0.42;
  for (let i = 0; i < 5000 && trees.length < 96; i++) {
    const r = 9 + Math.pow(trnd(), 0.72) * 125, a = trnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (r > 84 && !upSun(x, z)) continue; // beyond the walk, only trunks that throw beams are solid
    const R = 0.7 + Math.pow(trnd(), 1.7) * 2.3;
    if (okSpot(x, z, R, 6.5)) trees.push({ x, z, R, H: 56 + R * 10 + trnd() * 10, tier: 1 });
  }
  const trunks = [], limbs = [];
  trees.forEach((t, i) => {
    t.seed = 100 + i * 17;
    t.y = ground(t.x, t.z) - 0.05;
    t.crown = 0.36 + trnd() * 0.16;
    const hero0 = t.tier === 0, dist = Math.hypot(t.x, t.z);
    const g = trunkGeometry({
      R: t.R, H: t.H, seed: t.seed, radial: t.giant ? (high ? 176 : 96) : hero0 ? (high ? 72 : 48) : dist < 45 && high ? 36 : 20, rings: t.giant ? (high ? 96 : 60) : hero0 ? (high ? 46 : 34) : dist < 45 && high ? 26 : 14, lod: !hero0,
      flare: t.flare ?? (0.75 + trnd() * 0.45), lobes: t.lobes ?? (5 + Math.floor(trnd() * 4)), scar: t.scar ?? (trnd() < 0.35 ? 0.6 : 0),
      mossDir: t.mossDir ?? 1.2 + trnd() * 1.6, mossH: t.mossH ?? 2 + trnd() * 2.5, crown: t.crown, below: 1.4 + t.R * 0.4,
    });
    t.leanX = g.userData.leanX; t.leanZ = g.userData.leanZ;
    g.translate(t.x, t.y, t.z);
    trunks.push(g);
    crownFor(t, limbs, { thin: (hero0 ? 1.15 : 0.8) * (high ? 1 : 0.5) });
    if (dist < 74 + t.R * 3) {
      // colliders follow the buttressed footprint: a core circle, and one per flaring lobe on the big trees
      const foot = g.userData.foot;
      let rmin = 1e9, rsum = 0;
      for (const [fx, fz] of foot) { const d = Math.hypot(fx, fz); rmin = Math.min(rmin, d); rsum += d; }
      if (!hero0) world.addCircle(t.x, t.z, rsum / foot.length);
      else {
        world.addCircle(t.x, t.z, rmin * 0.95);
        for (const [fx, fz] of foot) {
          const d = Math.hypot(fx, fz);
          if (d < rmin * 1.12) continue;
          const rc = Math.min(1.8, Math.max(0.4, (d - rmin) * 0.5 + 0.3)), f = (d - rc) / d;
          world.addCircle(t.x + fx * f, t.z + fz * f, rc);
        }
      }
    }
  });
  {
    const near = new THREE.Mesh(mergeGeometries(trunks.slice(0, 11)), M.bark), rest = new THREE.Mesh(mergeGeometries(trunks.slice(11)), M.bark);
    near.name = 'trunks-hero'; rest.name = 'trunks';
    for (const m of [near, rest]) { m.castShadow = m.receiveShadow = true; world.add(m); }
    // crowns in four quarters, so the ones behind the eye are skipped
    const g = limbGeometry();
    for (let k = 0; k < 4; k++) world.add(scatter(g, M.spray, limbs.filter((l) => (l.x > 0 ? 1 : 0) + (l.z > -10 ? 2 : 0) === k), `crowns-${k}`, { receive: false, cull: true }));
  }
  // the forest beyond: row after row of whole trees on cards, each paler than the last
  {
    const frnd = mulberry32(31), rows = [[], [], [], []], base = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    base.setAttribute('color', new THREE.Float32BufferAttribute(new Array(12).fill(1), 3));
    for (let i = 0, n = 0; i < 4000 && n < 430 * (high ? 1 : 0.6); i++) {
      const r = 74 + Math.pow(frnd(), 0.8) * 230, a = frnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (creekD(x, z) < 5 || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 6)) continue;
      if (r < 190 && Math.abs(Math.atan2(-x, -z) - sunYaw) < 0.10 && frnd() < 0.8) continue; // leave a window for the sun
      const k = Math.floor(frnd() * TREES.cells), s = (k < 2 ? 1.25 : 0.95) * (0.8 + frnd() * 0.5);
      const w = TREES.width * s * (frnd() < 0.5 ? -1 : 1); // the card turns to the eye, so both sides scale alike; negative mirrors it
      rows[k].push({ x, y: ground(x, z) - 0.6, z, sx: w, sy: TREES.height * s * (0.95 + frnd() * 0.2), sz: w });
      n++;
    }
    rows.forEach((list, k) => {
      const g = base.clone(), uv = g.attributes.uv;
      for (let i = 0; i < 4; i++) uv.setX(i, (k + 0.004 + uv.getX(i) * 0.992) / TREES.cells);
      const im = scatter(g, M.trees, list, `trees-far-${k}`, { receive: false }); world.add(im);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Ground                                                            */
  /* ---------------------------------------------------------------- */
  const treeNear = trees.filter((t) => Math.hypot(t.x, t.z) < 130);
  const nearTrees = treeGrid(treeNear, 16);
  const mossAt = (x, z) => {
    let m = 0.30 + sxd.fbm2(x * 0.05, z * 0.05, 2) * 0.55;
    for (const t of nearTrees(x, z)) { const d = Math.hypot(t.x - x, t.z - z) - t.R * 1.7; if (d < 5) m = Math.max(m, smooth(4.5, 0.2, d) * 0.85); }
    const dc = creekD(x, z);
    if (dc < 6) m = Math.max(m, smooth(5.5, 1.8, dc) * 0.95);
    const dl = logD(x, z);
    if (dl < 4) m = Math.max(m, smooth(3.6, 1.2, dl) * 0.9);
    return Math.min(0.95, m) * smooth(0.3, 1.7, pathD(x, z)) * smooth(0.8, 2.6, Math.hypot(x, z * 0.9));
  };
  const groundColor = (x, z) => {
    let tint = 0.95 + sxd.noise2(x * 0.2, z * 0.2) * 0.12;
    for (const t of nearTrees(x, z)) { const d = Math.hypot(t.x - x, t.z - z) - t.R * 1.6; if (d < 5) tint *= 0.72 + 0.28 * smooth(0, 5, d); }
    tint *= 0.72 + 0.28 * smooth(0.8, 2.8, creekD(x, z));
    const worn = smooth(1.0, 0.1, pathD(x, z)); // the path is trodden pale and bare
    return [tint * (1 + 0.16 * worn), tint * (1 + 0.12 * worn), tint * (1 + 0.10 * worn), mossAt(x, z)];
  };
  const groundMesh = new THREE.Mesh(groundGeometry(ground, groundColor, { radius: 330, rings: high ? 130 : 80, seg: high ? 200 : 130, near: 0.22 }), M.ground);
  groundMesh.receiveShadow = true;
  groundMesh.name = 'ground';
  world.add(groundMesh);

  /* ---------------------------------------------------------------- */
  /* The fallen nurse log (bridging the creek)                         */
  /* ---------------------------------------------------------------- */
  const frnd = mulberry32(555);
  const log = { L: Math.hypot(LOG.x1 - LOG.x0, LOG.z1 - LOG.z0), yaw: Math.atan2(-(LOG.z1 - LOG.z0), LOG.x1 - LOG.x0) };
  {
    const lm = new THREE.Mesh(logGeometry({ L: log.L, R: LOG.R, seed: 5 }), M.bark);
    lm.name = 'log';
    lm.position.set(LOG.x0, ground(LOG.x0, LOG.z0) + LOG.R * 0.72, LOG.z0);
    lm.rotation.set(0, log.yaw, 0);
    lm.rotation.z = Math.atan2(Math.max(ground(LOG.x1, LOG.z1), -0.2) + LOG.R * 0.3 - lm.position.y, log.L) * 0.6;
    lm.castShadow = lm.receiveShadow = true;
    lm.updateMatrix();
    world.add(lm);
    log.matrix = lm.matrix;
    /** A spot on the log: u along it, `a` round it (0 = the flank facing the gate side, PI/2 = top), lifted by `out`. */
    log.at = (u, a, out = 0) => { const r = LOG.R * (1 - 0.18 * u) + out; return new THREE.Vector3(u * log.L, Math.sin(a) * r, Math.cos(a) * r).applyMatrix4(lm.matrix); };
    const mid = new THREE.Matrix4().compose(new THREE.Vector3((LOG.x0 + LOG.x1) / 2, 1, (LOG.z0 + LOG.z1) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, log.yaw, 0)), new THREE.Vector3(1, 1, 1));
    world.addBox(mid, new THREE.Vector3(log.L + 0.6, 3.4, LOG.R * 2));
  }

  /* ---------------------------------------------------------------- */
  /* Understory: ferns, sorrel, huckleberry, saplings, vine maples      */
  /* ---------------------------------------------------------------- */
  const clear = (x, z, gate, door) => (z > -0.5 && Math.abs(x) < 1.7 ? 0 : smooth(gate, gate + 1.6, Math.hypot(x, z + 0.4)) * smooth(door, door + 1.4, Math.hypot(x - DOOR.x, z - DOOR.z)));
  const roomAt = (x, z, reach) => { for (const t of nearTrees(x, z)) if (Math.hypot(t.x - x, t.z - z) < t.R * reach) return 0; return 1; };
  const tint = (k, warm = 0) => [k * (1 + warm), k, k * (0.92 - warm)];
  const fields = [];
  {
    const sword = [], lady = [], step = high ? 1.2 : 1.7;
    for (let gx = -92; gx <= 92; gx += step) for (let gz = -92; gz <= 92; gz += step) {
      const x = gx + (frnd() - 0.5) * step, z = gz + (frnd() - 0.5) * step, r = Math.hypot(x, z);
      if (r > 92) continue;
      const dp = pathD(x, z), dc = creekD(x, z);
      let d = smooth(-0.6, 0.35, sxd.fbm2(x * 0.045 + 10, z * 0.045, 2)) * 0.8 + 0.42 * smooth(3.2, 1.3, dp); // thickest along the edge of the path
      if (dc < 5) d = Math.max(d, 0.75);
      d *= smooth(0.75, 1.35, dp) * smooth(1.5, 2.2, dc) * clear(x, z, 1.7, 2.0);
      if (logD(x, z) < LOG.R + 0.35 || frnd() > d || !roomAt(x, z, 1.9)) continue;
      const wet = smooth(6, 2, dc) * 0.5 + 0.16, big = 0.45 + Math.pow(frnd(), 1.5) * 1.15;
      (frnd() < wet ? lady : sword).push({ x, y: ground(x, z) - 0.04, z, s: big, sy: big * (0.85 + frnd() * 0.4), ry: frnd() * TAU, rx: (frnd() - 0.5) * 0.3, rz: (frnd() - 0.5) * 0.3, c: tint(0.78 + frnd() * 0.42, (frnd() - 0.4) * 0.14) });
    }
    // chosen ones frame the way out of the elevator, and a row grows from the nurse log
    for (const [x, z, s] of [[-2.1, -3.0, 0.95], [-3.0, -4.6, 1.35], [2.3, -3.7, 1.15], [3.3, -5.3, 1.4], [-3.4, -7.7, 1.2], [1.4, -7.6, 0.9], [0.2, -9.6, 1.25], [2.6, -10.6, 1.5], [-0.8, -13.4, 1.4], [-6.4, -11.2, 1.5]]) sword.push({ x, y: ground(x, z) - 0.04, z, s, ry: frnd() * TAU, rx: (frnd() - 0.5) * 0.2, rz: (frnd() - 0.5) * 0.2, c: tint(1.0 + frnd() * 0.15) });
    for (let i = 0; i < 26; i++) { const p = log.at(0.07 + frnd() * 0.85, Math.PI / 2 + (frnd() - 0.5) * 1.1, -0.05), s = 0.35 + frnd() * 0.55; (frnd() < 0.7 ? sword : lady).push({ x: p.x, y: p.y, z: p.z, s, ry: frnd() * TAU, rx: (frnd() - 0.5) * 0.5, rz: (frnd() - 0.5) * 0.5, c: tint(0.95 + frnd() * 0.3) }); }
    // and a skirt of them hides where the log meets the ground
    for (let i = 0; i < 34; i++) {
      const u = Math.pow(frnd(), 1.3) * 0.8, side = frnd() < 0.62 ? 1 : -1, p = log.at(u, side > 0 ? 0 : Math.PI, 0.1 + frnd() * 0.5), s = 0.5 + frnd() * 0.75;
      if (creekD(p.x, p.z) > 2.2) (frnd() < 0.75 ? sword : lady).push({ x: p.x, y: ground(p.x, p.z) - 0.04, z: p.z, s, ry: frnd() * TAU, rx: (frnd() - 0.5) * 0.3, rz: (frnd() - 0.5) * 0.3, c: tint(0.85 + frnd() * 0.35, (frnd() - 0.4) * 0.12) });
    }
    const lods = (kind, seed) => [
      { to: high ? 11 : 6, geo: fernGeometry({ kind, seed, fronds: kind === 'sword' ? 22 : 13, segs: 6 }) },
      { to: high ? 28 : 18, geo: fernGeometry({ kind, seed, fronds: kind === 'sword' ? 15 : 10, segs: 3 }) },
      { to: high ? 130 : 70, geo: fernGeometry({ kind, seed: seed + 1, fronds: kind === 'sword' ? 8 : 7, segs: 2, fold: 0 }) },
    ];
    fields.push(new Field('ferns', M.under, sword, lods('sword', 3)), new Field('lady-ferns', M.under, lady, lods('lady', 5)));

    const sorrel = [], ss = high ? 0.58 : 0.85, SR = high ? 60 : 34;
    for (let gx = -SR; gx <= SR; gx += ss) for (let gz = -SR; gz <= SR; gz += ss) {
      const x = gx + (frnd() - 0.5) * ss, z = gz + (frnd() - 0.5) * ss;
      if (x * x + z * z > SR * SR) continue;
      const n = sxd.noise2(x * 0.09 + 40, z * 0.09) + 0.35 * sxd.noise2(x * 0.4, z * 0.4), dp = pathD(x, z);
      let d = smooth(-0.35, 0.25, n) * smooth(0.45, 1.1, dp) + 0.12;
      if (frnd() > d || creekD(x, z) < 1.7 || logD(x, z) < LOG.R + 0.1 || dp < 0.4) continue;
      if (frnd() > clear(x, z, 0.9, 1.4) || !roomAt(x, z, 1.7)) continue;
      const s = 0.75 + frnd() * 0.65; d = 0.72 + frnd() * 0.45;
      sorrel.push({ x, y: ground(x, z) - 0.015, z, s, sy: s * (0.7 + frnd() * 0.8), ry: frnd() * TAU, c: tint(d, (frnd() - 0.5) * 0.12) });
    }
    fields.push(new Field('sorrel', M.under, sorrel, [
      { to: high ? 9 : 6, geo: sorrelGeometry({ leaves: 13, seed: 4 }) },
      { to: high ? 30 : 16, geo: sorrelGeometry({ leaves: 6, size: 0.125, seed: 8 }) },
    ]));

    const shrubs = [], litter = [];
    for (let i = 0; i < 2600 && shrubs.length < 330; i++) {
      const r = 5 + Math.sqrt(frnd()) * 78, a = frnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (sxd.noise2(x * 0.06 - 20, z * 0.06) < 0.05 || pathD(x, z) < 1.9 || creekD(x, z) < 2.6 || logD(x, z) < 1.9 || clear(x, z, 3.4, 3.0) < 1 || !roomAt(x, z, 2.0)) continue;
      const s = 0.8 + Math.pow(frnd(), 1.6) * 1.9;
      shrubs.push({ x, y: ground(x, z) - 0.05, z, s, sy: s * (0.9 + frnd() * 0.4), ry: frnd() * TAU, c: tint(0.8 + frnd() * 0.35, (frnd() - 0.5) * 0.1) });
    }
    for (const [x, z, s] of [[-5.4, -8.6, 1.5], [-6.6, -7.4, 2.1], [6.3, -4.2, 1.7], [-3.4, -23.4, 1.6], [7.4, -16.6, 1.8], [-14.6, -25.8, 2.0]]) shrubs.push({ x, y: ground(x, z) - 0.05, z, s, ry: frnd() * TAU, c: tint(1) });
    fields.push(new Field('huckleberry', M.under, shrubs, [
      { to: high ? 16 : 9, geo: huckleberryGeometry({ twigs: 40, seed: 6, segs: 3 }) },
      { to: high ? 120 : 60, geo: huckleberryGeometry({ twigs: 15, seed: 7, segs: 1 }) },
    ]));
    for (let i = 0; i < 1500 * Q; i++) { const r = 1 + frnd() * 44, a = frnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r; if (creekD(x, z) > 1.8 && logD(x, z) > 1.3 && roomAt(x, z, 1.6)) litter.push({ x, y: ground(x, z), z, s: 0.8 + frnd() * 0.5, sy: 1, ry: frnd() * TAU, c: tint(0.8 + frnd() * 0.5) }); }
    fields.push(new Field('litter', M.under, litter, [{ to: high ? 14 : 8, geo: litterGeometry(2) }]));
  }
  for (const f of fields) world.add(...f.meshes);

  // young trees: everything between the ferns and the crowns
  {
    const kinds = [saplingGeometry({ seed: 3, limbs: high ? 64 : 34, wide: 0.30 }), saplingGeometry({ seed: 7, limbs: high ? 54 : 30, wide: 0.22 }), saplingGeometry({ seed: 11, limbs: high ? 44 : 26, wide: 0.38 })];
    const lists = [[], [], []];
    const plant = (x, z, h, k = Math.floor(frnd() * 3)) => {
      lists[k].push({ x, y: ground(x, z) - 0.1, z, s: h * (0.9 + frnd() * 0.25), sy: h, ry: frnd() * TAU, rx: (frnd() - 0.5) * 0.08, rz: (frnd() - 0.5) * 0.08, c: tint(0.85 + frnd() * 0.3, (frnd() - 0.5) * 0.1) });
      if (h > 2.5 && Math.hypot(x, z) < 76) world.addCircle(x, z, 0.12 + h * 0.012);
    };
    for (const [x, z, h, k] of [[-6.9, -12.6, 6.5, 0], [-7.6, -10.2, 3.2, 2], [-4.4, -29, 9, 1], [-7.4, -33, 13, 0], [8.2, -11.8, 5.2, 0], [9.4, -14.8, 8.5, 1], [-15.6, -22.4, 7, 2], [-9.2, -29.5, 6, 0], [6.4, -1.4, 3.0, 2], [-5.8, -2.6, 2.4, 0], [14.9, -19.9, 10, 1], [-13.4, -12, 9.5, 1]]) plant(x, z, h, k);
    for (let i = 0, n = 0; i < 1500 && n < 86 * (high ? 1 : 0.5); i++) {
      const r = 10 + Math.pow(frnd(), 0.7) * 84, a = frnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (pathD(x, z) < 2.4 || creekD(x, z) < 3 || logD(x, z) < 2.4 || Math.hypot(x - DOOR.x, z - DOOR.z) < 4.5 || !roomAt(x, z, 1.9)) continue;
      if (Math.abs(x + 2) < 4 && z < -10 && z > -60) continue; // the view into the light stays open
      plant(x, z, 1.4 + Math.pow(frnd(), 1.8) * 14); n++;
    }
    lists.forEach((list, k) => {
      world.add(scatter(kinds[k].wood, M.bark, list, `sapling-wood-${k}`, { cast: true }));
      world.add(scatter(kinds[k].leaf, M.spray, list, `saplings-${k}`, { cast: true }));
    });
  }
  {
    const maple = (x, z, o) => { vineMaple(wood, leaves, moss, { foot: new THREE.Vector3(x, ground(x, z), z), leaves: high ? 1 : 0.6, drapes: high ? 1 : 0.5, ...o }); world.addCircle(x, z, 0.25); };
    maple(-4.7, -6.2, { reach: [5.4, -1.0], height: 3.7, stems: 3, seed: 4, r: 0.085 });
    maple(-8.4, -13.6, { reach: [4.4, -4.4], height: 5.2, stems: 3, seed: 9, r: 0.09 });
    maple(-14.6, -21.2, { reach: [4.6, 1.2], height: 4.6, stems: 3, seed: 15, r: 0.09 });
    maple(8.9, -3.4, { reach: [-3.4, -2.4], height: 4.4, stems: 3, seed: 21, r: 0.08 });
    maple(16.2, -9.2, { reach: [3.0, -3.8], height: 5.0, stems: 2, seed: 27, r: 0.1 });
  }

  /* ---------------------------------------------------------------- */
  /* Storm litter, fungi, boulders                                     */
  /* ---------------------------------------------------------------- */
  {
    const sticks = [[], [], []];
    const drop = (x, z, s, ry = frnd() * TAU) => { const e = 0.3 * s, y0 = ground(x, z), slope = Math.atan2(ground(x + Math.cos(ry) * s, z - Math.sin(ry) * s) - y0, s); sticks[Math.floor(frnd() * 3)].push({ x, y: y0 - 0.008 * s, z, s, sy: s * 0.9, ry, rz: slope, c: tint(0.7 + frnd() * 0.5) }); return e; };
    for (const [x, z, s, ry] of [[-3.3, -5.6, 2.6, 0.5], [1.7, -6.3, 2.0, 2.6], [3.4, -8.6, 3.4, 1.2], [-5.2, -17.4, 3.8, 0.9], [-0.7, -3.6, 0.8, 0.2]]) drop(x, z, s, ry);
    for (let i = 0; i < 420 * Q; i++) {
      const r = 2 + Math.sqrt(frnd()) * 62, a = frnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r, s = 0.35 + Math.pow(frnd(), 2.2) * 3.4;
      if (pathD(x, z) < 0.4 + s * 0.4 || !roomAt(x, z, 1.7) || logD(x, z) < 1.6 || Math.hypot(x - DOOR.x, z - DOOR.z) < 2.5) continue;
      drop(x, z, s);
    }
    sticks.forEach((list, k) => world.add(scatter(stickGeometry(k + 2), M.bark, list, `sticks-${k}`, { cast: true })));
  }
  {
    const mg = mergeGeometries(mushroomGeometry(1));
    const mMat = env.patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, side: THREE.DoubleSide }), {});
    const spots = [];
    const put = (p, k = 1) => spots.push({ x: p.x, y: p.y - 0.012, z: p.z, s: (0.35 + frnd() * 0.75) * k, rx: (frnd() - 0.5) * 0.5, ry: frnd() * TAU, rz: (frnd() - 0.5) * 0.5, c: [0.75 + frnd() * 0.25, 0.68 + frnd() * 0.2, 0.55 + frnd() * 0.15] });
    const cluster = (x, z, n, spread = 0.22) => { for (let i = 0; i < n; i++) { const px = x + (frnd() - 0.5) * spread * 2, pz = z + (frnd() - 0.5) * spread * 2; put({ x: px, y: ground(px, pz), z: pz }); } };
    cluster(2.0, -5.2, 9); cluster(-2.5, -4.0, 7, 0.16); cluster(-9.2, -21.9, 8); cluster(-13.3, -22.0, 6); cluster(-2.2, -13.7, 8, 0.3); cluster(FC.x, FC.z + 3.6, 12, 0.6);
    for (let i = 0; i < 5; i++) { const u = 0.05 + frnd() * 0.6, a = 0.5 + frnd() * 0.9; for (let k = 0; k < 8; k++) put(log.at(u + (frnd() - 0.5) * 0.02, a + (frnd() - 0.5) * 0.3, -0.02), 0.8); }
    for (let i = 0; i < 14; i++) {
      const t = treeNear[Math.floor(frnd() * treeNear.length)], a = frnd() * TAU;
      if (Math.hypot(t.x, t.z) < 45) cluster(t.x + Math.cos(a) * (t.R * 2.0 + 0.4), t.z + Math.sin(a) * (t.R * 2.0 + 0.4), 4 + Math.floor(frnd() * 6));
    }
    world.add(scatter(mg, mMat, spots, 'mushrooms'));
    // shelves of bracket fungus, set into the log's flanks in short tiers
    const shelves = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < 9; i++) {
      const u = 0.03 + frnd() * 0.5, side = frnd() < 0.6 ? 0 : Math.PI;
      for (let k = 0, n = 2 + Math.floor(frnd() * 4); k < n; k++) {
        const a = side === 0 ? 0.1 + k * 0.17 + frnd() * 0.08 : Math.PI - 0.1 - k * 0.17, p = log.at(u + (frnd() - 0.5) * 0.012, a, -0.05);
        q.setFromEuler(e.set(0, log.yaw + (side ? Math.PI : 0) + (frnd() - 0.5) * 0.3, 0));
        shelves.push(m4.compose(p, q, new THREE.Vector3().setScalar((0.35 + frnd() * 0.75) * (1 - k * 0.1))).clone());
      }
    }
    const bim = new THREE.InstancedMesh(bracketGeometry(), mMat, shelves.length), c = new THREE.Color();
    shelves.forEach((m, i) => { bim.setMatrixAt(i, m); bim.setColorAt(i, c.setRGB(0.5 + frnd() * 0.2, 0.46, 0.38)); });
    bim.receiveShadow = true;
    world.add(bim);
  }
  {
    const rocks = [];
    const addRock = (x, z, s, sy = 0.7) => rocks.push({ x, y: ground(x, z) - s * 0.14, z, sx: s * (1 + frnd() * 0.4), sy: s * sy, sz: s * (1 + frnd() * 0.3), s, rx: (frnd() - 0.5) * 0.3, ry: frnd() * TAU, rz: (frnd() - 0.5) * 0.3 });
    addRock(-9.0, -24.6, 0.55); addRock(-14.0, -21.5, 0.75); addRock(-13.2, -25.8, 0.4);
    addRock(3.4, -2.2, 0.35); addRock(-3.6, -1.8, 0.45); addRock(-2.9, -3.7, 0.22); addRock(-4.9, -9.8, 0.6); addRock(1.9, -8.9, 0.3);
    addRock(FC.x + 0.5, FC.z - 0.3, 1.4, 0.55);
    for (let i = 0; i < creek.length; i++) {
      const [cx, cz] = creek[i];
      if (Math.hypot(cx, cz) < 110) for (let k = 0; k < 2; k++) if (frnd() < 0.6) addRock(cx + (frnd() - 0.5) * 4.0, cz + (frnd() - 0.5) * 4.0, 0.12 + Math.pow(frnd(), 2) * 0.85, 0.6);
    }
    for (const r of rocks) if (r.s > 0.5 && Math.hypot(r.x, r.z) < 80) world.addCircle(r.x, r.z, r.s);
    for (const big of [true, false]) world.add(scatter(rockGeometry(3, (big ? 3 : 2) + (high ? 1 : 0)), M.rock, rocks.filter((r) => r.s > 0.45 === big), big ? 'boulders' : 'stones', { cast: big }));
    // the old burned stump at the centre of the family circle
    const st = trunkGeometry({ R: 2.6, H: 4.5, seed: 4242, radial: 56, rings: 14, flare: 0.9, lobes: 6, scar: 3, below: 1.2 });
    const sm = new THREE.Mesh(st, M.bark);
    sm.position.set(FC.x, ground(FC.x, FC.z) - 0.1, FC.z);
    sm.castShadow = sm.receiveShadow = true;
    world.add(sm);
    world.addCircle(FC.x, FC.z, 3.2);
  }
  {
    // the maple leaves cast nothing: in a map this coarse they would shade themselves out of the light they are here for
    for (const [name, b, mat, cast] of [['maple-wood', wood, M.bark, true], ['maple-leaves', leaves, M.maple, false], ['maple-moss', moss, M.under, false]]) {
      const m = new THREE.Mesh(b.geometry(), mat); m.name = name; m.castShadow = cast; m.receiveShadow = true; world.add(m);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Creek water                                                       */
  /* ---------------------------------------------------------------- */
  {
    const pos = [], uv = [], idx = [], W = 1.75;
    let along = 0;
    for (let i = 0; i < creek.length; i++) {
      const [x, z] = creek[i], [nx0, nz0] = creek[Math.min(creek.length - 1, i + 1)], [px0, pz0] = creek[Math.max(0, i - 1)];
      const tl = Math.hypot(nx0 - px0, nz0 - pz0) || 1, tx = (nx0 - px0) / tl, tz = (nz0 - pz0) / tl;
      if (i > 0) along += Math.hypot(x - creek[i - 1][0], z - creek[i - 1][1]);
      const yc = ground(x, z) + 0.3;
      for (const s of [-1, 1]) { pos.push(x - tz * W * s, yc, z + tx * W * s); uv.push(s * 0.5 + 0.5, along / 3); }
      if (i < creek.length - 1) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    world.add(creekWater(env, g));
  }

  /* ---------------------------------------------------------------- */
  /* Air: volumetric sunlight, its stand-ins, pollen, butterflies       */
  /* ---------------------------------------------------------------- */
  world.volume = {
    far: 75, steps: 30, light: sun, uniforms: env.U,
    glsl: /* glsl */`${env.GLSL.replaceAll('cameraPosition', 'uView[3].xyz')}
      vec4 volumeAt(vec3 p, vec3 rd) {
        float mist = texture(uNoiseT, p.xz * 0.018 + uTime * vec2(0.004, 0.002) + p.y * 0.01).r;
        float low = exp(-max(p.y, 0.0) * 0.085);
        float density = 0.0035 + 0.015 * low * smoothstep(0.15, 0.95, mist);
        density *= 1.0 - uRoll * mix(0.45, 0.86, smoothstep(8.0, 40.0, p.y)); // the air is clear up in the middle of the roll
        float c = dot(rd, uSunDir);
        // two lobes: a tight glow round the sun and a faint wash everywhere else
        float phase = 0.055 + 0.30 * 0.36 / pow(1.64 - 1.6 * c * 0.8 + 1e-3, 1.5);
        float sun = canopyGobo(p) * sunVisible(p);
        // rolled up, the far end of the tube is the only way in for the morning, and it glares
        vec3 glare = uRoll * vec3(1.7, 0.95, 0.40) * (pow(max(dot(rd, ROLL_END), 0.0), 24.0) * 1.6 + 0.05);
        return vec4(density * (uSunCol * sun * phase * vec3(1.15, 0.98, 0.72) + vec3(0.050, 0.088, 0.094) + glare), density);
      }`,
  };
  const beams = lightShafts(env, shafts);
  beams.name = 'shafts';
  const mrnd = mulberry32(88), banks = [{ x: 0.5, y: -0.3, z: -12.5, w: 14, h: 2.6, ph: 5.2, a: 0.32 }, { x: -4, y: -0.4, z: -27, w: 18, h: 3.5, ph: 3.3, a: 0.45 }, { x: 8, y: -0.4, z: -34, w: 22, h: 4, ph: 1.7, a: 0.45 }, { x: -12, y: -0.5, z: -50, w: 26, h: 5, ph: 6.1, a: 0.5 }];
  for (let i = 0; i < 34; i++) {
    const r = 10 + Math.sqrt(mrnd()) * 90, a = mrnd() * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r;
    banks.push({ x, y: ground(x, z) - 0.5, z, w: 14 + mrnd() * 22, h: 3 + mrnd() * 4, ph: mrnd() * 10, a: 0.35 + mrnd() * 0.3 });
  }
  const mist = mistBanks(env, banks);
  world.add(beams, mist, dustMotes(env, { count: Math.round(2200 * Q) }));
  {
    const brnd = mulberry32(99), items = [];
    for (const [x, z] of [[-10.5, -20], [-2.4, -9], [15, -12], [-17, 11]]) for (let i = 0; i < 2; i++) items.push({ x: x + (brnd() - 0.5) * 2, y: ground(x, z) + 0.8 + brnd() * 0.8, z: z + (brnd() - 0.5) * 2, r: 1.2 + brnd() * 1.8, sp: 0.3 + brnd() * 0.3, ph: brnd() * 20, s: 0.040 + brnd() * 0.012 });
    world.add(butterflies(env, items, TX.wingTex()));
  }

  /* ---------------------------------------------------------------- */
  /* Elevator gate (weathered, mossy plinth) + doorway to the Deep     */
  /* ---------------------------------------------------------------- */
  const gateMats = {
    frameMat: M.gate,
    trimMat: env.patch(new THREE.MeshStandardMaterial({ color: 0xa8844f, metalness: 1, roughness: 0.42 }), {}),
    doorMat: env.patch(new THREE.MeshStandardMaterial({ color: 0x8e8a84, metalness: 1, roughness: 0.5 }), {}),
  };
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, ...gateMats });
  {
    // doorway to the Deep: its viewer side (anchor-local -z) faces the gate
    const len = Math.hypot(DOOR.x, DOOR.z), ang = Math.atan2(DOOR.x / len, DOOR.z / len);
    world.links = [{
      to: '7',
      anchor: new THREE.Matrix4().makeRotationY(ang).setPosition(DOOR.x, ground(DOOR.x, DOOR.z), DOOR.z),
      style: { frameMat: gateMats.frameMat, trimMat: gateMats.trimMat },
    }];
  }

  /* ---------------------------------------------------------------- */
  /* Animation                                                         */
  /* ---------------------------------------------------------------- */
  const at = new THREE.Vector2(1e6, 0);
  world.onUpdate((dt, t, info) => {
    beams.visible = mist.visible = !info?.volumetric; // drawn beams and banks stand in where volumetric light is off
    env.U.uTime.value = t;
    const gust = Math.max(0, Math.sin(t * 0.11) * Math.sin(t * 0.047 + 1.3));
    env.U.uWind.value = (0.25 + gust * 0.75) * (settings.calm ? 0.4 : 1);
    // where the forest is being looked at from: the visitor, the elevator, or the doorway from the Deep
    const p = info?.player, here = p?.world === world, x = here ? p.pos.x : p?.world?.name === '7' ? DOOR.x : 0, z = here ? p.pos.z : p?.world?.name === '7' ? DOOR.z : 0;
    if ((x - at.x) ** 2 + (z - at.y) ** 2 > 4) { at.set(x, z); for (const f of fields) f.split(x, z); }
  });

  const rollSounds = stageRoll(world, {
    env, materials: { bark: M.bark, spray: M.spray },
    layout: { ground, high, clear: (x, z) => creekD(x, z) > 6 },
  });

  ctx.audio.registerWorld(world, {
    reverb: { seconds: 2.8, decay: 3.2, wet: 0.22, tone: 4200 },
    setup: (audio, bus) => { rollSounds(audio, bus); return forestSoundscape(audio, bus, world, { creek, trees: treeNear, env }); },
  });
  world.userData = { buildMs: performance.now() - T0 };
  return world;
}
