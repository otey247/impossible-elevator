import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { Simplex, mulberry32 } from '../core/noise.js';
import { createForestEnv } from './forest/env.js';
import * as TX from './forest/textures.js';
import { trunkGeometry, crownFor, branchGeometry, sprayClumpGeometry } from './forest/trees.js';
import { fernClumpGeometry, groundCardGeometry, sorrelClumpGeometry, mushroomGeometry, bracketGeometry, logGeometry, rockGeometry, groundGeometry } from './forest/flora.js';
import { forestSky, lightShafts, dustMotes, mistBanks, butterflies, creekWater } from './forest/atmos.js';
import { forestSoundscape } from './forest/sound.js';
import { bandedEnvironment } from './forest/util.js';

export const meta = { id: '2', label: '2', level: 2, name: 'The Old Growth', subtitle: 'A forest older than the building', voice: '2' };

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
  const world = new World(meta.id, {
    movement: 'walk',
    exposure: 1.22,
    bounds: 74,
    spill: new THREE.Color(0.78, 0.88, 0.46),
    spillIntensity: 0.45,
    bloom: { strength: 0.42, radius: 0.6, threshold: 1.0 },
  });
  world.surface = 'leaves';
  const scene = world.scene;
  const aniso = 8; // three clamps to the GPU max; avoid a synchronous GL query here

  /* ---------------------------------------------------------------- */
  /* Layout                                                            */
  /* ---------------------------------------------------------------- */
  const SUN = new THREE.Vector3(-0.52, 0.5, -0.69).normalize();
  const SUN_COL = new THREE.Color(1.0, 0.74, 0.46);
  const SUN_I = 9.0;
  const CANOPY = 50;
  const DOOR = { x: -11.5, z: -23.5 };
  const LOG = { x0: 4.6, z0: -5.6, x1: 27.0, z1: -19.5, R: 1.2 };
  const creek = catmull([[38, 95], [30, 60], [22, 34], [17.5, 14], [18.5, -2], [23, -15], [21, -31], [14.5, -50], [16, -72], [9, -100], [2, -140], [-6, -190]], 8);
  const trail = catmull([[0.2, -2.5], [-1.6, -8], [-5.5, -14], [-9.5, -19.5], [-11.3, -22.3]], 6);
  const trail2 = catmull([[0.5, -2.5], [3.5, -10], [5.5, -14], [9, -18], [16, -26], [22, -36]], 6);
  const sxg = new Simplex(202), sxd = new Simplex(303);
  const creekD = segIndex(creek), trailD = segIndex(trail), trail2D = segIndex(trail2);
  const polyDist = (x, z, pts) => (pts === creek ? creekD(x, z) : pts === trail ? trailD(x, z) : trail2D(x, z));

  const gateFlat = (x, z) => smooth(3.2, 9.0, Math.hypot(x * 1.0, (z + 1.2) * 1.0));
  const doorFlat = (x, z) => smooth(2.8, 7.5, Math.hypot(x - DOOR.x, z - DOOR.z));
  function ground(x, z) {
    let h = sxg.fbm2(x * 0.017, z * 0.017, 2) * 1.0 + sxg.noise2(x * 0.075 + 3.1, z * 0.075) * 0.16;
    h *= gateFlat(x, z) * doorFlat(x, z);
    const dc = polyDist(x, z, creek);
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
  /* Sun pools + shafts (drive the canopy gobo)                        */
  /* ---------------------------------------------------------------- */
  const POOLS = [
    { x: -2.6, z: -12.0, y: 0, r: 2.2, k: 1.4, n: 2 },   // hero foreground beam
    { x: 1.0, z: -3.4, y: 0, r: 1.5, k: 0.85, n: 1 },    // just outside the gate
    { x: -5.5, z: -31, y: 0, r: 2.8, k: 0.9, n: 2 },     // behind, left of the giant
    { x: 4.8, z: -10.0, y: 0, r: 1.6, k: 1.3, n: 1 },    // beam crossing in front of the giant
    { x: -1.9, z: -19.0, y: 9, r: 1.4, k: 1.0, n: 0 },   // lit stripe on the giant's flank
    { x: -1.5, z: -17.2, y: 3.0, r: 1.1, k: 1.0, n: 0 },  // ...and low on the face seen from the cab
    { x: 1.4, z: -8.6, y: 0, r: 1.1, k: 1.5, n: 1 },     // slim beam crossing the cab view
    { x: -11, z: -20.8, y: 0, r: 2.8, k: 1.0, n: 2 },    // doorway clearing
    { x: 8.5, z: -50, y: 0, r: 3.4, k: 0.8, n: 2 },
    { x: 15.5, z: -12.5, y: 1.3, r: 3.4, k: 1.0, n: 2 }, // across the top of the nurse log
    { x: 9.6, z: -9.0, y: 1.5, r: 2.2, k: 0.9, n: 1 },
    { x: -18, z: 12, y: 0, r: 3.0, k: 0.9, n: 2 },
    { x: 7.5, z: 14, y: 0, r: 2.4, k: 0.8, n: 1 },
    { x: -30, z: -31, y: 0, r: 3.4, k: 0.8, n: 2 },
    { x: 28, z: 22, y: 0, r: 3.8, k: 0.8, n: 2 },
    { x: -3, z: 34, y: 0, r: 3.4, k: 0.8, n: 2 },
    { x: 34, z: -44, y: 0, r: 3.8, k: 0.7, n: 1 },
    { x: -40, z: -6, y: 0, r: 3.8, k: 0.7, n: 1 },
    { x: -16, z: -58, y: 0, r: 3.6, k: 0.75, n: 2 },
  ];
  for (const p of POOLS) { if (p.y === 0) { p.y = ground(p.x, p.z); p.r *= 1.35; } }
  const toCanopy = (x, y, z) => { const t = (CANOPY - y) / SUN.y; return [x + SUN.x * t, z + SUN.z * t]; };
  const cps = POOLS.map((p) => toCanopy(p.x, p.y, p.z));
  const goboCenter = new THREE.Vector2(cps.reduce((s, c) => s + c[0], 0) / cps.length, cps.reduce((s, c) => s + c[1], 0) / cps.length);
  const GOBO_SIZE = 460;
  const goboPools = POOLS.map((p, i) => ({ u: (cps[i][0] - goboCenter.x) / GOBO_SIZE + 0.5, v: 1 - ((cps[i][1] - goboCenter.y) / GOBO_SIZE + 0.5), r: (p.r * 1.25) / GOBO_SIZE, k: p.k, sx: 1 }));
  const goboTex = TX.goboTexture(goboPools);
  const shafts = [];
  const srnd = mulberry32(77);
  for (const p of POOLS) {
    for (let i = 0; i < p.n; i++) {
      const ox = (srnd() - 0.5) * p.r * 0.8, oz = (srnd() - 0.5) * p.r * 0.8;
      const y0 = Math.max(ground(p.x + ox, p.z + oz), p.y) - 0.2;
      shafts.push({ x: p.x + ox, y: y0, z: p.z + oz, len: (CANOPY + 6 - y0) / SUN.y, w: p.r * (i === 0 ? 0.42 : 0.24) * (0.9 + srnd() * 0.3), k: p.k * (i === 0 ? 1 : 0.75), ph: srnd() });
    }
  }

  const FOG_COL = new THREE.Color(0.105, 0.15, 0.17);
  const env = createForestEnv({
    sunDir: SUN, sunColor: SUN_COL.clone().multiplyScalar(SUN_I), canopyH: CANOPY, goboTex, goboCenter, goboSize: GOBO_SIZE,
    fogCol: FOG_COL, fogSun: new THREE.Color(0.36, 0.25, 0.12),
    fog: { density: 0.0048, falloff: 0.02, sunPow: 10.0, sunAmt: 1.0 },
  });
  scene.fog = new THREE.FogExp2(FOG_COL.getHex(), 0.005);

  /* ---------------------------------------------------------------- */
  /* Lights + environment                                              */
  /* ---------------------------------------------------------------- */
  const sun = new THREE.DirectionalLight(SUN_COL, SUN_I);
  const sunTarget = new THREE.Object3D();
  sunTarget.position.set(-2, 0, -12);
  sun.target = sunTarget;
  sun.position.copy(sunTarget.position).addScaledVector(SUN, 220);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -72; sc.right = 72; sc.top = 72; sc.bottom = -72; sc.near = 60; sc.far = 420;
  sc.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sunTarget);
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.5, 0.63, 0.72), new THREE.Color(0.17, 0.14, 0.08), 0.8);
  scene.add(hemi);
  {
    // soft daylight IBL: blue zenith fading to green-grey at the horizon, warm brown forest floor
    const PI = Math.PI;
    scene.environment = bandedEnvironment(ctx.pmrem, {
      bands: [
        { t0: 0, t1: PI * 0.18, color: new THREE.Color(0.7, 0.85, 1.0) },
        { t0: PI * 0.18, t1: PI * 0.3, color: new THREE.Color(0.52, 0.64, 0.72) },
        { t0: PI * 0.3, t1: PI * 0.4, color: new THREE.Color(0.36, 0.45, 0.47) },
        { t0: PI * 0.4, t1: PI * 0.5, color: new THREE.Color(0.27, 0.34, 0.31) },
        { t0: PI * 0.5, t1: PI, color: new THREE.Color(0.12, 0.1, 0.07) },
      ],
      sigma: 0.06,
    });
    scene.environmentIntensity = 0.4;
  }
  world.add(forestSky(env));

  /* ---------------------------------------------------------------- */
  /* Textures + materials                                              */
  /* ---------------------------------------------------------------- */
  const bark = TX.barkTextures(7, aniso);
  const groundT = TX.groundTextures(11, aniso);
  const moss = TX.mossTextures(21, aniso);
  const fernTex = TX.fernAtlas(31, aniso);
  const sorrelT = TX.sorrelTex(41, aniso);
  const sprayT = TX.sprayAtlas(51, 4);
  const noiseT = TX.mistNoise(71);

  const mossUniforms = { uMossMap: { value: moss.map }, uMossN: { value: moss.normalMap } };
  const mossExtra = (strength, key, bias = 0) => ({
    key: 'moss' + key,
    uniforms: mossUniforms,
    pars: /* glsl */`uniform sampler2D uMossMap; uniform sampler2D uMossN; float fMoss = 0.0;`,
    color: /* glsl */`{
      vec3 nW = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
      vec4 mt = texture2D(uMossMap, vWPos.xz * 0.6 + vWPos.y * 0.13);
      float mn = texture2D(uMossMap, vWPos.xz * 0.07).a;
      fMoss = smoothstep(0.15, 0.6, nW.y + ${bias.toFixed(2)} + (mn - 0.5) * 0.9 + (mt.a - 0.5) * 0.5) * ${strength.toFixed(2)};
      diffuseColor.rgb = mix(diffuseColor.rgb, mt.rgb * 0.95, fMoss);
    }`,
    main: 'roughnessFactor = mix(roughnessFactor, 1.0, fMoss);',
    normal: 'normal = normalize(mix(normal, nonPerturbedNormal, fMoss * 0.8));',
    post: /* glsl */`{
      vec3 vdir = normalize(vViewPosition);
      float rim = pow(1.0 - abs(dot(normal, vdir)), 3.0);
      outgoingLight += diffuseColor.rgb * rim * fMoss * 0.35 * (0.3 + canopyGobo(vWPos) * 2.0);
    }`,
  });

  const barkMat = env.patch(new THREE.MeshStandardMaterial({
    map: bark.map, normalMap: bark.normalMap, normalScale: new THREE.Vector2(1.3, 1.3), aoMap: bark.ormMap, aoMapIntensity: 1.0,
    roughnessMap: bark.ormMap, roughness: 1.0, vertexColors: true, color: new THREE.Color(1.0, 0.92, 0.88),
  }), {});
  const branchMat = env.patch(new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, roughness: 0.95, vertexColors: true, color: 0x9a8070 }), {});
  const logMat = env.patch(new THREE.MeshStandardMaterial({
    map: bark.map, normalMap: bark.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), aoMap: bark.ormMap, roughnessMap: bark.ormMap, roughness: 1, vertexColors: true, color: 0xd8c4b8,
  }), { extra: mossExtra(1.0, 'log', 0.35) });
  const rockMat = env.patch(new THREE.MeshStandardMaterial({ color: 0x6f6a60, roughness: 0.9, normalMap: moss.normalMap }), { extra: mossExtra(1.0, 'rock') });

  /* ---------------------------------------------------------------- */
  /* Trees                                                             */
  /* ---------------------------------------------------------------- */
  const trnd = mulberry32(1234);
  const trees = [];
  const hero = (x, z, R, H, o = {}) => trees.push({ x, z, R, H, tier: 0, ...o });
  hero(1.6, -19.5, 3.45, 90, { scar: 1, lobes: 7, flare: 1.15, sprouts: 1.5 });
  hero(-9.8, -43, 2.4, 82, { scar: 0.6 });
  hero(12.5, -36, 2.1, 78);
  hero(10.5, 12.0, 2.9, 86, { scar: 1 });
  hero(-12.5, 4.0, 3.1, 88, { sprouts: 1 });
  hero(-21.5, -17.5, 2.3, 80);
  hero(3.5, 17.5, 1.9, 74);
  hero(-3.0, -64, 2.7, 84);
  hero(28, -31, 2.5, 80);
  hero(-6.5, 26, 2.2, 78);
  hero(-31, -8, 2.6, 82);
  // a family circle of young trunks around an old burned stump
  const FC = { x: -27, z: -46 };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    trees.push({ x: FC.x + Math.cos(a) * 5.2, z: FC.z + Math.sin(a) * 5.2, R: 0.9 + trnd() * 0.5, H: 58 + trnd() * 10, tier: 1, family: true });
  }
  // keep the shaft corridors clear
  const corridor = (x, z, R) => {
    for (const s of shafts) {
      const reach = (CANOPY * 0.9 - s.y) / SUN.y;
      const bx = s.x + SUN.x * reach, bz = s.z + SUN.z * reach;
      if (segDist(x, z, s.x, s.z, bx, bz) < R * 1.25 + s.w + 0.6) return true;
    }
    return false;
  };
  const okSpot = (x, z, R, spacing) => {
    if (Math.abs(x) < 7.5 && z > -13 && z < 7) return false;
    if (Math.hypot(x - DOOR.x, z - DOOR.z) < 9 + R) return false;
    if (polyDist(x, z, creek) < 3.5 + R * 1.4) return false;
    if (segDist(x, z, LOG.x0, LOG.z0, LOG.x1, LOG.z1) < LOG.R + R * 1.6 + 1.5) return false;
    if (polyDist(x, z, trail) < 1.5 + R) return false;
    if (Math.hypot(x - FC.x, z - FC.z) < 8) return false;
    for (const t of trees) {
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < (t.R + R) * 1.7 + spacing) return false;
    }
    if (Math.hypot(x, z) < 140 && corridor(x, z, R)) return false;
    return true;
  };
  for (let i = 0; i < 9000 && trees.length < 230; i++) {
    const r = 9 + Math.pow(trnd(), 0.75) * 290;
    const a = trnd() * TAU;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const R = r < 75 ? 0.9 + Math.pow(trnd(), 1.6) * 2.2 : 1.2 + trnd() * 2.4;
    const spacing = r < 75 ? 9 : r < 140 ? 5 : 3;
    if (!okSpot(x, z, R, spacing)) continue;
    trees.push({ x, z, R, H: 58 + R * 9 + trnd() * 10, tier: r < 115 ? 1 : 2 });
  }
  const heroGeos = [], midGeos = [];
  const farTrees = [];
  const branchOut = { pos: [], nrm: [], uv: [], col: [], idx: [] };
  const clumps = [], farClumps = [];
  trees.forEach((t, i) => {
    t.seed = 100 + i * 17;
    t.y = ground(t.x, t.z) - 0.05;
    const crown = 0.42 + trnd() * 0.15;
    if (t.tier === 2) {
      farTrees.push(t);
      t.crown = crown; t.leanX = 0; t.leanZ = 0;
      crownFor({ ...t, R: t.R * 0.85, sparse: 0.9 }, { pos: [], nrm: [], uv: [], col: [], idx: [] }, farClumps);
      return;
    }
    const g = trunkGeometry({
      R: t.R, H: t.H, seed: t.seed, radial: t.tier === 0 ? (t.R > 3 ? 88 : 64) : 24, rings: t.tier === 0 ? 50 : 18, lod: t.tier !== 0,
      flare: t.flare ?? (0.8 + trnd() * 0.5), lobes: t.lobes ?? (5 + Math.floor(trnd() * 3)), scar: t.scar ?? (trnd() < 0.35 ? 0.6 : 0),
      mossDir: -1.2 + trnd() * 0.6, crown, below: 1.4 + t.R * 0.4,
    });
    t.crown = crown; t.leanX = g.userData.leanX; t.leanZ = g.userData.leanZ;
    g.translate(t.x, t.y, t.z);
    (t.tier === 0 ? heroGeos : midGeos).push(g);
    if (t.tier === 0 || Math.hypot(t.x, t.z) < 80) crownFor(t, branchOut, clumps);
    else crownFor(t, { pos: [], nrm: [], uv: [], col: [], idx: [] }, clumps);
    if (Math.hypot(t.x, t.z) < 74 + t.R * 3) {
      // colliders follow the buttressed footprint: heroes get a core circle plus one per flaring
      // lobe, other trunks a single circle of their mean knee-height radius
      const foot = g.userData.foot;
      let rmin = 1e9, rsum = 0;
      for (const [fx, fz] of foot) { const d = Math.hypot(fx, fz); rmin = Math.min(rmin, d); rsum += d; }
      if (t.tier !== 0) world.addCircle(t.x, t.z, rsum / foot.length);
      else {
        world.addCircle(t.x, t.z, rmin * 0.95);
        for (let k = 0; k < foot.length; k += 2) {
          const [fx, fz] = foot[k];
          const d = Math.hypot(fx, fz);
          if (d < rmin * 1.12) continue;
          const rc = Math.min(1.8, Math.max(0.5, (d - rmin) * 0.55 + 0.35));
          const f = (d - rc) / d;
          world.addCircle(t.x + fx * f, t.z + fz * f, rc);
        }
      }
    }
  });
  const heroMesh = new THREE.Mesh(mergeGeometries(heroGeos), barkMat);
  heroMesh.name = 'trunks-hero';
  heroMesh.castShadow = true; heroMesh.receiveShadow = true;
  const midMesh = new THREE.Mesh(mergeGeometries(midGeos), barkMat);
  midMesh.name = 'trunks-mid';
  midMesh.castShadow = true; midMesh.receiveShadow = true;
  world.add(heroMesh, midMesh);
  // far trunks: a few instanced variants
  {
    const variants = [0, 1, 2].map((k) => trunkGeometry({ R: 2, H: 80, seed: 900 + k, radial: 14, rings: 9, flare: 0.9, lobes: 5, scar: 0, furrow: 0.6 }));
    const byV = [[], [], []];
    farTrees.forEach((t, i) => byV[i % 3].push(t));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    variants.forEach((vg, k) => {
      const list = byV[k];
      if (!list.length) return;
      const im = new THREE.InstancedMesh(vg, barkMat, list.length);
      im.name = 'trunks-far';
      list.forEach((t, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), trnd() * TAU);
        s.set(t.R / 2, t.H / 80, t.R / 2);
        p.set(t.x, t.y, t.z);
        im.setMatrixAt(i, m4.compose(p, q, s));
      });
      im.receiveShadow = true;
      world.add(im);
    });
  }
  // branches + canopy foliage
  {
    const bm = new THREE.Mesh(branchGeometry(branchOut), branchMat);
    bm.name = 'branches';
    world.add(bm);
    const foliageMat = env.patch(new THREE.MeshStandardMaterial({ map: sprayT, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, color: 0xb0c0a0 }), { sway: 'foliage', trans: 0.9, transBase: 0.05 });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    for (const [list, cheap, name, sc] of [[clumps, false, 'foliage', 1], [farClumps, true, 'foliage-far', 1.7]]) {
      const im = new THREE.InstancedMesh(sprayClumpGeometry(cheap), foliageMat, list.length);
      im.name = name;
      list.forEach((k, i) => {
        e.set(k.rx, k.ry, k.rz); q.setFromEuler(e);
        s.set(k.s * sc, k.s * 0.8 * sc, k.s * sc);
        p.set(k.x, k.y, k.z);
        im.setMatrixAt(i, m4.compose(p, q, s));
        const v = k.k * (0.9 + trnd() * 0.2);
        im.setColorAt(i, c.setRGB(v * (0.9 + trnd() * 0.2), v, v * (0.85 + trnd() * 0.2)));
      });
      world.add(im);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Ground                                                            */
  /* ---------------------------------------------------------------- */
  const treeNear = trees.filter((t) => Math.hypot(t.x, t.z) < 160);
  const nearTrees = treeGrid(treeNear, 16);
  const groundColor = (x, z) => {
    const n = sxd.fbm2(x * 0.04, z * 0.04, 2);
    let moss = smooth(0.15, 0.55, n) * 0.85;
    let tint = 0.9 + sxd.noise2(x * 0.2, z * 0.2) * 0.12;
    for (const t of nearTrees(x, z)) {
      const d = Math.hypot(t.x - x, t.z - z) - t.R * 1.6;
      if (d < 6) { tint *= 0.78 + 0.22 * smooth(0, 6, d); moss = Math.max(moss, smooth(4, 0.5, d) * 0.6 * (0.5 + 0.5 * n)); }
    }
    const dc = polyDist(x, z, creek);
    if (dc < 5) { moss = Math.max(moss, smooth(4.5, 1.6, dc) * 0.9); tint *= 0.75 + 0.25 * smooth(0.8, 2.5, dc); }
    const dt = Math.min(polyDist(x, z, trail), polyDist(x, z, trail2));
    moss *= smooth(0.4, 1.5, dt);
    tint *= 1.0 + 0.12 * smooth(1.2, 0.2, dt);
    return [tint, tint * 0.98, tint * 0.95, moss];
  };
  const groundMat = env.patch(new THREE.MeshStandardMaterial({
    map: groundT.map, normalMap: groundT.normalMap, normalScale: new THREE.Vector2(1.1, 1.1), aoMap: groundT.ormMap, roughnessMap: groundT.ormMap, roughness: 1, vertexColors: true,
  }), {
    extra: {
      key: 'ground',
      uniforms: mossUniforms,
      pars: /* glsl */`uniform sampler2D uMossMap; uniform sampler2D uMossN; float fMoss = 0.0;`,
      color: /* glsl */`{
        vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * vWPos.xz / 7.7;
        vec3 c2 = texture2D(map, q).rgb;
        float mk = texture2D(uMossMap, vWPos.xz * 0.045).a;
        diffuseColor.rgb = mix(diffuseColor.rgb, c2 * vColor.rgb, 0.35 + 0.3 * mk);
        vec4 mt = texture2D(uMossMap, vWPos.xz * 0.55);
        // cushions: big soft mounds with darker hollows between them, ragged edges where litter shows through
        float cu = smoothstep(0.36, 0.64, texture2D(uMossMap, vWPos.xz * 0.17 + 0.31).a * 0.6 + texture2D(uMossMap, vWPos.xz * 0.41 + 0.7).a * 0.4);
        fMoss = smoothstep(0.05, 0.55, vColor.a * 1.25 + (mt.a - 0.5) * 0.9 + (cu - 0.5) * 0.5 - 0.25);
        vec3 mc = mt.rgb * (0.38 + 0.95 * cu);
        mc = mix(mc, mc * vec3(1.3, 1.18, 0.62), cu * cu * 0.5);
        // a scatter of fallen needles over the moss
        mc = mix(mc, c2 * vColor.rgb, smoothstep(0.55, 0.85, dot(c2, vec3(0.5, 0.4, 0.1)) * 1.6) * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, mc, fMoss);
      }`,
      main: 'roughnessFactor = mix(roughnessFactor, 1.0, fMoss);',
      normal: /* glsl */`{
        vec3 mn = texture2D(uMossN, vWPos.xz * 0.55).xyz * 2.0 - 1.0;
        vec3 mW = normalize(vec3(mn.x * 1.6, mn.z, mn.y * 1.6));
        normal = normalize(mix(normal, normalize((viewMatrix * vec4(mW, 0.0)).xyz), fMoss * 0.85));
      }`,
    },
  });
  const groundMesh = new THREE.Mesh(groundGeometry(ground, groundColor, { radius: 330, rings: 132, seg: 224 }), groundMat);
  groundMesh.receiveShadow = true;
  groundMesh.name = 'ground';
  world.add(groundMesh);

  /* ---------------------------------------------------------------- */
  /* The fallen nurse log (bridging the creek)                         */
  /* ---------------------------------------------------------------- */
  {
    const L = Math.hypot(LOG.x1 - LOG.x0, LOG.z1 - LOG.z0);
    const lg = logGeometry({ L, R: LOG.R, seed: 5 });
    const yaw = Math.atan2(-(LOG.z1 - LOG.z0), LOG.x1 - LOG.x0);
    const lm = new THREE.Mesh(lg, logMat);
    lm.position.set(LOG.x0, ground(LOG.x0, LOG.z0) + LOG.R * 0.3, LOG.z0);
    lm.rotation.set(0, yaw, 0.0);
    // follow the terrain a bit
    const yEnd = Math.max(ground(LOG.x1, LOG.z1), -0.2) + LOG.R * 0.3;
    lm.rotation.z = Math.atan2(yEnd - lm.position.y, L) * 0.6;
    lm.castShadow = true; lm.receiveShadow = true;
    world.add(lm);
    const mid = new THREE.Matrix4().compose(new THREE.Vector3((LOG.x0 + LOG.x1) / 2, 1, (LOG.z0 + LOG.z1) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1));
    world.addBox(mid, new THREE.Vector3(L + 0.6, 3, LOG.R * 2));
    LOG.yaw = yaw; LOG.L = L; LOG.y = lm.position.y; LOG.rise = Math.sin(lm.rotation.z);
  }

  /* ---------------------------------------------------------------- */
  /* Ferns, sorrel, mushrooms, rocks                                   */
  /* ---------------------------------------------------------------- */
  const fernMat = env.patch(new THREE.MeshStandardMaterial({ map: fernTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.62, vertexColors: true }), { sway: 'fern', trans: 1.0 });
  const fernGeos = {
    sword: fernClumpGeometry({ fronds: 14, segs: 4, type: 'sword', seed: 3, fiddleheads: 2 }),
    sword2: fernClumpGeometry({ fronds: 12, segs: 4, type: 'sword', seed: 8 }),
    lady: fernClumpGeometry({ fronds: 10, segs: 4, type: 'lady', seed: 5 }),
    midS: fernClumpGeometry({ fronds: 10, segs: 3, type: 'sword', seed: 13, fold: false }),
    midL: fernClumpGeometry({ fronds: 8, segs: 3, type: 'lady', seed: 15, fold: false }),
    far: fernClumpGeometry({ fronds: 7, segs: 2, type: 'sword', seed: 9, fold: false }),
  };
  const frnd = mulberry32(555);
  const fernDensity = (x, z) => {
    const n = sxd.fbm2(x * 0.045 + 10, z * 0.045, 2);
    let d = smooth(-0.55, 0.25, n);
    d *= smooth(2.4, 5.0, Math.hypot(x, z + 0.5));
    if (z > -0.4 && Math.abs(x) < 2) d = 0;
    d *= smooth(3.3, 6.0, Math.hypot(x - DOOR.x, z - DOOR.z));
    const dc = polyDist(x, z, creek);
    d = d * smooth(1.3, 2.4, dc) + smooth(4.5, 2.4, dc) * smooth(1.6, 2.4, dc) * 0.8;
    const dt = Math.min(polyDist(x, z, trail), polyDist(x, z, trail2));
    d *= smooth(0.35, 1.2, dt);
    if (segDist(x, z, LOG.x0, LOG.z0, LOG.x1, LOG.z1) < LOG.R + 0.3) d = 0;
    if (Math.hypot(x - FC.x, z - FC.z) < 4.5) d *= 0.3;
    for (const t of nearTrees(x, z)) {
      const dd = Math.hypot(t.x - x, t.z - z);
      if (dd < t.R * 2.6) return 0;
      if (dd < t.R * 2.6 + 4) d = Math.min(1, d + 0.25);
    }
    return Math.min(1, d);
  };
  // sectorised instancing for frustum culling
  const SECT = 6;
  const fernLists = {};
  const pushFern = (kind, x, y, z, s, ry, tilt, c) => {
    const a = Math.atan2(z, x);
    const sec = Math.floor(((a + Math.PI) / TAU) * SECT) % SECT;
    const key = kind + (kind === 'far' || kind.startsWith('mid') ? '' : sec);
    (fernLists[key] = fernLists[key] || { kind, items: [] }).items.push({ x, y, z, s, ry, tilt, c });
  };
  for (let gx = -74; gx <= 74; gx += 1.45) for (let gz = -74; gz <= 74; gz += 1.45) {
    const x = gx + (frnd() - 0.5) * 1.3, z = gz + (frnd() - 0.5) * 1.3;
    const r = Math.hypot(x, z);
    if (r > 75) continue;
    const d = fernDensity(x, z);
    if (frnd() > d * 0.95) continue;
    const typ = frnd();
    let kind = typ < 0.5 ? 'sword' : typ < 0.78 ? 'sword2' : 'lady';
    if (r > 24) kind = kind === 'lady' ? 'midL' : 'midS';
    const s = (kind === 'lady' ? 0.8 : 0.85) + frnd() * 0.65;
    pushFern(kind, x, ground(x, z) - 0.03, z, s, frnd() * TAU, (frnd() - 0.5) * 0.2, 0.8 + frnd() * 0.35);
  }
  for (let i = 0; i < 2600; i++) {
    const r = 74 + Math.sqrt(frnd()) * 110, a = frnd() * TAU;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (frnd() > fernDensity(x, z) * 0.9 + 0.1) continue;
    pushFern('far', x, ground(x, z) - 0.05, z, 1.0 + frnd() * 0.7, frnd() * TAU, 0, 0.8 + frnd() * 0.3);
  }
  // nurse log ferns along the top
  for (let i = 0; i < 16; i++) {
    const u = 0.12 + frnd() * 0.8;
    const x = LOG.x0 + (LOG.x1 - LOG.x0) * u, z = LOG.z0 + (LOG.z1 - LOG.z0) * u;
    const off = (frnd() - 0.5) * 0.9;
    const px = x + Math.sin(LOG.yaw) * off, pz = z + Math.cos(LOG.yaw) * off;
    pushFern(frnd() < 0.6 ? 'sword2' : 'lady', px, LOG.y + LOG.rise * u * LOG.L + LOG.R * 0.9 - 0.08, pz, 0.55 + frnd() * 0.35, frnd() * TAU, (frnd() - 0.5) * 0.3, 0.9 + frnd() * 0.3);
  }
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    for (const key of Object.keys(fernLists)) {
      const { kind, items } = fernLists[key];
      const im = new THREE.InstancedMesh(fernGeos[kind], fernMat, items.length);
      im.name = 'ferns-' + key;
      items.forEach((f, i) => {
        e.set(f.tilt, f.ry, f.tilt * 0.7); q.setFromEuler(e);
        s.setScalar(f.s); p.set(f.x, f.y, f.z);
        im.setMatrixAt(i, m4.compose(p, q, s));
        const k = f.c;
        im.setColorAt(i, (kind === 'lady' || kind === 'midL') ? c.setRGB(k * 1.0, k * 1.0, k * 0.85) : c.setRGB(k * 0.95, k, k * 0.9));
      });
      im.receiveShadow = true;
      im.computeBoundingSphere();
      world.add(im);
    }
  }
  // redwood sorrel carpet: dense patches of trefoils (near) thinning outward
  {
    const sorrelMat = env.patch(new THREE.MeshStandardMaterial({ map: sorrelT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, color: 0xd0dcc0 }), { sway: 'fern', trans: 0.8 });
    const items = [];
    const sorrelOk = (x, z) => {
      if (Math.abs(x) < 1.25 && z > -0.8) return 0;
      if (Math.hypot(x, z + 0.17) < 0.7) return 0;
      const dc = polyDist(x, z, creek);
      if (dc < 1.5) return 0;
      const n = sxd.fbm2(x * 0.08 + 40, z * 0.08, 2);
      let ok = smooth(-0.25, 0.2, n) * smooth(0.3, 1.0, Math.min(polyDist(x, z, trail), polyDist(x, z, trail2)));
      if (Math.hypot(x - DOOR.x, z - DOOR.z) < 6.5) ok = Math.max(ok, 0.9 * smooth(1.6, 2.6, Math.hypot(x - DOOR.x, z - DOOR.z)));
      if (dc < 4) ok = Math.max(ok, smooth(1.6, 2.4, dc) * 0.8);
      for (const t of nearTrees(x, z)) {
        const dd = Math.hypot(t.x - x, t.z - z);
        if (dd < t.R * 1.9) return 0;
        if (dd < t.R * 3.2) ok = Math.max(ok, 0.7);
      }
      if (segDist(x, z, LOG.x0, LOG.z0, LOG.x1, LOG.z1) < LOG.R + 0.15) return 0;
      return ok;
    };
    // near: jittered grid for an even carpet; far: random scatter
    for (let gx = -16; gx <= 16; gx += 0.42) for (let gz = -30; gz <= 6; gz += 0.42) {
      const x = gx + (frnd() - 0.5) * 0.4, z = gz + (frnd() - 0.5) * 0.4;
      if (frnd() > sorrelOk(x, z)) continue;
      items.push({ x, z, s: 0.8 + frnd() * 0.5 });
    }
    for (let i = 0; i < 9000 && items.length < 6400; i++) {
      const r = 14 + Math.sqrt(frnd()) * 48, a = frnd() * TAU;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x) <= 16 && z >= -30 && z <= 6) continue;
      if (frnd() > sorrelOk(x, z) * 0.75) continue;
      items.push({ x, z, s: 1.0 + frnd() * 0.6 });
    }
    const im = new THREE.InstancedMesh(sorrelClumpGeometry({ leaves: 12, seed: 4 }), sorrelMat, items.length);
    im.name = 'sorrel';
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    items.forEach((it, i) => {
      e.set(0, frnd() * TAU, 0); q.setFromEuler(e);
      s.set(it.s, it.s * (0.8 + frnd() * 0.5), it.s); p.set(it.x, ground(it.x, it.z) - 0.01, it.z);
      im.setMatrixAt(i, m4.compose(p, q, s));
      const k = 0.7 + frnd() * 0.35, y = frnd() * 0.12;
      im.setColorAt(i, c.setRGB(k * (1 + y), k, k * (0.85 - y)));
    });
    im.receiveShadow = true;
    world.add(im);
  }
  // mushrooms + bracket fungi
  {
    const mg = mergeGeometries(mushroomGeometry(1));
    const mMat = env.patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }), { trans: 0.3 });
    const spots = [];
    const cluster = (x, z, n, y = null, spread = 0.35) => {
      for (let i = 0; i < n; i++) {
        const px = x + (frnd() - 0.5) * spread * 2, pz = z + (frnd() - 0.5) * spread * 2;
        spots.push({ x: px, y: y ?? ground(px, pz), z: pz, s: 0.7 + frnd() * 1.1 });
      }
    };
    cluster(2.1, -5.6, 7, null, 0.4);
    cluster(-2.6, -4.2, 5);
    cluster(-9.2, -21.9, 6);
    cluster(-13.3, -22.0, 5);
    cluster(-2.2, -15.7, 7, null, 0.5);
    cluster(5.2, -14.0, 6);
    cluster(FC.x, FC.z + 1.5, 9, null, 0.8);
    for (let i = 0; i < 18; i++) {
      const t = treeNear[Math.floor(frnd() * treeNear.length)];
      if (Math.hypot(t.x, t.z) > 45) continue;
      const a = frnd() * TAU;
      cluster(t.x + Math.cos(a) * (t.R * 2.0 + 0.4), t.z + Math.sin(a) * (t.R * 2.0 + 0.4), 3 + Math.floor(frnd() * 5));
    }
    const im = new THREE.InstancedMesh(mg, mMat, spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    spots.forEach((sp, i) => {
      e.set((frnd() - 0.5) * 0.4, frnd() * TAU, (frnd() - 0.5) * 0.4); q.setFromEuler(e);
      s.setScalar(sp.s); p.set(sp.x, sp.y - 0.01, sp.z);
      im.setMatrixAt(i, m4.compose(p, q, s));
      const k = 0.65 + frnd() * 0.35;
      im.setColorAt(i, c.setRGB(k, k * (0.85 + frnd() * 0.15), k * 0.8));
    });
    world.add(im);
    // bracket fungi on the log flank
    const bg = bracketGeometry();
    const brs = [];
    for (let i = 0; i < 14; i++) {
      const u = 0.1 + frnd() * 0.5;
      const side = frnd() < 0.5 ? 1 : -1;
      const x = LOG.x0 + (LOG.x1 - LOG.x0) * u, z = LOG.z0 + (LOG.z1 - LOG.z0) * u;
      const nx = Math.sin(LOG.yaw) * side, nz = Math.cos(LOG.yaw) * side;
      const hh = 0.2 + frnd() * 0.7;
      brs.push({ x: x + nx * LOG.R * 0.95, y: LOG.y + LOG.rise * u * LOG.L + (hh - 0.4) * LOG.R * 0.8, z: z + nz * LOG.R * 0.95, ry: Math.atan2(nx, nz) - Math.PI / 2, s: 0.7 + frnd() * 1.3 });
    }
    const bim = new THREE.InstancedMesh(bg, mMat, brs.length);
    brs.forEach((b, i) => {
      e.set(0, b.ry, 0); q.setFromEuler(e);
      s.setScalar(b.s); p.set(b.x, b.y, b.z);
      bim.setMatrixAt(i, m4.compose(p, q, s));
      bim.setColorAt(i, c.setRGB(0.42, 0.36, 0.3));
    });
    world.add(bim);
  }
  // mossy boulders (creek banks, clearing, near the gate)
  {
    const rg = rockGeometry(3, 3);
    const rocks = [];
    const addRock = (x, z, s, sy = 0.7) => rocks.push({ x, z, s, sy });
    addRock(-9.0, -24.6, 0.55); addRock(-14.0, -21.5, 0.75); addRock(-13.2, -25.8, 0.4);
    addRock(3.4, -2.2, 0.35); addRock(-3.6, -1.8, 0.45); addRock(-2.8, -3.6, 0.25);
    addRock(FC.x + 0.5, FC.z - 0.3, 1.4, 0.55);
    for (let i = 0; i < creek.length; i += 2) {
      const [cx, cz] = creek[i];
      if (Math.hypot(cx, cz) > 110) continue;
      if (frnd() < 0.55) addRock(cx + (frnd() - 0.5) * 3.4, cz + (frnd() - 0.5) * 3.4, 0.3 + frnd() * 0.6, 0.6);
    }
    const im = new THREE.InstancedMesh(rg, rockMat, rocks.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    rocks.forEach((r, i) => {
      e.set((frnd() - 0.5) * 0.3, frnd() * TAU, (frnd() - 0.5) * 0.3); q.setFromEuler(e);
      s.set(r.s * (1 + frnd() * 0.4), r.s * r.sy, r.s * (1 + frnd() * 0.3));
      p.set(r.x, ground(r.x, r.z) - r.s * 0.12, r.z);
      im.setMatrixAt(i, m4.compose(p, q, s));
      if (r.s > 0.5 && Math.hypot(r.x, r.z) < 80) world.addCircle(r.x, r.z, r.s * 1.0);
    });
    im.castShadow = true; im.receiveShadow = true;
    world.add(im);
    // the old burned stump at the centre of the family circle
    const st = trunkGeometry({ R: 2.6, H: 4.5, seed: 4242, radial: 56, rings: 14, flare: 0.9, lobes: 6, scar: 3, below: 1.2 });
    const sm = new THREE.Mesh(st, barkMat);
    sm.position.set(FC.x, ground(FC.x, FC.z) - 0.1, FC.z);
    sm.castShadow = true; sm.receiveShadow = true;
    world.add(sm);
    world.addCircle(FC.x, FC.z, 3.2);
  }

  /* ---------------------------------------------------------------- */
  /* Creek water                                                       */
  /* ---------------------------------------------------------------- */
  {
    const pos = [], uv = [], idx = [];
    let along = 0;
    const W = 1.7;
    for (let i = 0; i < creek.length; i++) {
      const [x, z] = creek[i];
      const [nx0, nz0] = creek[Math.min(creek.length - 1, i + 1)], [px0, pz0] = creek[Math.max(0, i - 1)];
      let tx = nx0 - px0, tz = nz0 - pz0; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      if (i > 0) along += Math.hypot(x - creek[i - 1][0], z - creek[i - 1][1]);
      const yc = ground(x, z) + 0.3;
      for (const s of [-1, 1]) {
        pos.push(x - tz * W * s, yc, z + tx * W * s);
        uv.push(s * 0.5 + 0.5, along / 3);
      }
      if (i < creek.length - 1) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const wm = creekWater(env, g, noiseT);
    wm.name = 'creek';
    world.add(wm);
  }

  /* ---------------------------------------------------------------- */
  /* Atmosphere: shafts, mist, motes, butterflies                      */
  /* ---------------------------------------------------------------- */
  const shaftMesh = lightShafts(env, shafts, noiseT);
  shaftMesh.name = 'shafts';
  world.add(shaftMesh);
  {
    const mrnd = mulberry32(88);
    const items = [];
    for (let i = 0; i < 46; i++) {
      const r = 10 + Math.sqrt(mrnd()) * 90, a = mrnd() * TAU;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      items.push({ x, y: ground(x, z) - 0.5, z, w: 14 + mrnd() * 22, h: 3 + mrnd() * 4, ph: mrnd() * 10, a: 0.35 + mrnd() * 0.3 });
    }
    // a couple of banks framing the hero view
    items.push({ x: 0.5, y: -0.3, z: -12.5, w: 14, h: 2.6, ph: 5.2, a: 0.32 }, { x: -4, y: -0.4, z: -27, w: 18, h: 3.5, ph: 3.3, a: 0.45 }, { x: 8, y: -0.4, z: -34, w: 22, h: 4, ph: 1.7, a: 0.45 }, { x: -12, y: -0.5, z: -50, w: 26, h: 5, ph: 6.1, a: 0.5 });
    world.add(mistBanks(env, items, noiseT));
  }
  world.add(dustMotes(env, { count: 2400 }));
  {
    const brnd = mulberry32(99);
    const items = [];
    for (const [x, z] of [[-10.5, -20], [-2.6, -11], [15, -12], [-17, 11], [1, -4.5]]) {
      const n = 1 + Math.floor(brnd() * 2);
      for (let i = 0; i < n; i++) items.push({ x: x + (brnd() - 0.5) * 2, y: ground(x, z) + 0.8 + brnd() * 0.8, z: z + (brnd() - 0.5) * 2, r: 1.2 + brnd() * 1.8, sp: 0.3 + brnd() * 0.3, ph: brnd() * 20, s: 0.045 + brnd() * 0.015 });
    }
    world.add(butterflies(env, items, TX.wingTex()));
  }

  /* ---------------------------------------------------------------- */
  /* Elevator gate (weathered, mossy plinth) + doorway to the Deep     */
  /* ---------------------------------------------------------------- */
  // gate materials share the forest light (canopy dapple + haze) so the gate sits in the scene;
  // the dark bronze body is starting to gather moss
  const gateMats = {
    frameMat: env.patch(new THREE.MeshStandardMaterial({ color: 0x1c1814, roughness: 0.55, metalness: 0.25 }), { extra: mossExtra(0.75, 'gate') }),
    trimMat: env.patch(new THREE.MeshStandardMaterial({ color: 0xa8844f, metalness: 1, roughness: 0.42 }), {}),
    doorMat: env.patch(new THREE.MeshStandardMaterial({ color: 0x8e8a84, metalness: 1, roughness: 0.5 }), {}),
  };
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, ...gateMats });
  {
    // doorway to the Deep: its viewer side (anchor-local -z) faces the gate
    const len = Math.hypot(DOOR.x, DOOR.z);
    const ang = Math.atan2(DOOR.x / len, DOOR.z / len);
    world.links = [{
      to: '7',
      anchor: new THREE.Matrix4().makeRotationY(ang).setPosition(DOOR.x, ground(DOOR.x, DOOR.z), DOOR.z),
      style: { frameMat: gateMats.frameMat, trimMat: gateMats.trimMat },
    }];
  }

  /* ---------------------------------------------------------------- */
  /* Animation                                                         */
  /* ---------------------------------------------------------------- */
  world.onUpdate((dt, t) => {
    env.U.uTime.value = t;
    const gust = Math.max(0, Math.sin(t * 0.11) * Math.sin(t * 0.047 + 1.3));
    env.U.uWind.value = 0.25 + gust * 0.75;
  });

  ctx.audio.registerWorld(world, {
    reverb: { seconds: 2.8, decay: 3.2, wet: 0.22, tone: 4200 },
    setup: (audio, bus) => forestSoundscape(audio, bus, world, { creek, trees: treeNear, env }),
  });
  world.userData = { buildMs: performance.now() - T0 };
  return world;
}
