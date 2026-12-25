import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { settings } from '../core/settings.js';
import { mulberry32 } from '../core/noise.js';
import { U, SURFACE_Y, SUN_DIR, waterDome } from './deep/env.js';
import { loadDeep } from './deep/assets.js';
import { seaSurface, shafts, godRays, marineSnow, bubbleStream } from './deep/water.js';
import { DOORWAY, TEMPLE, MOUNDS, groundHeight, reefness, keepClear } from './deep/layout.js';
import { buildSeabed, buildRubble, buildSeagrass } from './deep/seabed.js';
import { buildReef, buildReefLife, matrix, slope } from './deep/reef.js';
import { buildKelp } from './deep/kelp.js';
import { buildRuins, stoneMaterial } from './deep/ruins.js';
import { buildFish, jellies } from './deep/fish.js';
import { buildWhale, buildManta, orientAlong } from './deep/whale.js';
import { stageVisit } from './deep/visit.js';
import { bronzeMaterial } from './deep/gate.js';
import { deepSoundscape } from './deep/sound.js';

export const meta = { id: '7', label: '7', level: 7, name: 'The Deep', subtitle: 'Forty fathoms below the lobby', voice: '7' };

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

export const load = () => loadDeep();

export function create(ctx) {
  const { tex, geo, relief } = ctx.assets, quality = ctx.quality || 'high';
  const build = { tex, geo, relief, quality };
  let tl = performance.now(); const LOG = params.has('deeplog');
  const T = (label) => { if (LOG) { const n = performance.now(); console.log(`DEEP ${label} ${(n - tl).toFixed(0)}ms`); tl = n; } };
  const world = new World(meta.id, {
    movement: 'swim',
    exposure: 1.1,
    bounds: 78,
    spill: new THREE.Color(0.2, 0.75, 0.95), spillIntensity: 1.7,
    bloom: { strength: 0.22, radius: 0.6, threshold: 1.1 },
  });
  world.grade = { contrast: 1.12, saturation: 1.06, shadows: new THREE.Color(0.93, 0.98, 1.08), highlights: new THREE.Color(1.04, 1.0, 0.95), ao: 1, aoRadius: 0.8 };
  world.surface = 'sand';
  world.ground = groundHeight;
  world.ceiling = SURFACE_Y - 3.2;
  U.uLight.value = tex.light;

  /* ---------------- water and light ---------------- */
  const rays = godRays(), snow = marineSnow();
  world.add(waterDome(), seaSurface(), rays, snow.points);
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.94, 0.80), 4.4);
  sun.position.copy(SUN_DIR).multiplyScalar(60).add(v3(0, 0, -17));
  sun.target.position.set(0, 0, -17);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024);
  const sc = sun.shadow.camera;
  sc.left = -36; sc.right = 36; sc.top = 36; sc.bottom = -36; sc.near = 1; sc.far = 120;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2.5;
  world.add(sun, sun.target); // ambient light is the water itself, worked out in every material (see patchUnderwater)
  world.volume = shafts(sun);
  T('water');

  /* ---------------- the shelf ---------------- */
  buildSeabed(world, build);
  buildRubble(world, build);
  T('seabed');
  buildSeagrass(world, [[-2.6, -11.6, 1.5, 420], [6.3, -10.8, 1.9, 520], [1.2, -19.4, 1.6, 300], [-7.2, -12.0, 1.8, 420], [12.2, -14.8, 2.0, 420], [-1.6, -5.2, 0.8, 160], [2.6, -8.6, 1.0, 220], [-1.2, 2.4, 1.6, 260], [2.3, 3.6, 1.8, 300], [1.35, -4.5, 0.7, 170], [-1.25, -7.9, 0.7, 150], [-8.8, -23, 2.4, 420]], build);
  T('grass');

  /* ---------------- the gate: sea-worn bronze ---------------- */
  const gateMats = { frameMat: bronzeMaterial(0), trimMat: bronzeMaterial(1), doorMat: bronzeMaterial(2) };
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, ...gateMats });

  /* ---------------- sunken temple ---------------- */
  const ruins = buildRuins(world, build);
  T('ruins');

  /* ---------------- reef ---------------- */
  const rnd = mulberry32(4711);
  buildReef(world, { ...build, heroes: HEROES, perches: ruins.perches });
  T('reef');
  {
    const at = (x, z, s, c, ry = rnd() * 6.28, y = null, tilt = 0.6) => ({ m: matrix(x, (y ?? groundHeight(x, z)) - 0.02, z, s, ry, y === null ? slope(x, z, new THREE.Vector3()) : null, tilt), c });
    const fans = [], feathers = [], anemones = [], stars = [], urchins = [];
    const FAN = [[0.50, 0.05, 0.10], [0.62, 0.20, 0.03], [0.34, 0.07, 0.36], [0.70, 0.42, 0.06]], FEATHER = [[0.85, 0.62, 0.05], [0.65, 0.10, 0.05], [0.06, 0.06, 0.05], [0.75, 0.32, 0.04]];
    const face = 1.02; // fans stand square to the current
    for (const [x, z, s, c] of [[-2.35, -5.7, 0.95, 0], [2.95, -4.7, 1.0, 1], [-5.6, -5.4, 1.7, 2], [6.6, -5.3, 1.6, 0], [-7.0, -9.8, 2.0, 1], [3.4, -7.5, 0.9, 3]]) fans.push(at(x, z, s, FAN[c], face + (rnd() - 0.5) * 0.7, null, 0.35));
    for (let i = 0; i < 260 && fans.length < 44; i++) { const x = (rnd() - 0.5) * 46, z = 14 - rnd() * 56; if (reefness(x, z) > 0.7 && !keepClear(x, z, 0.6)) fans.push(at(x, z, 0.8 + rnd() * 1.5, FAN[Math.floor(rnd() * 4)], face + (rnd() - 0.5) * 0.8, null, 0.35)); }
    for (let i = 0; i < 400 && feathers.length < 34; i++) { const x = (rnd() - 0.5) * 24, z = 5 - rnd() * 25; if (reefness(x, z) > 0.75 && !keepClear(x, z, 0.3)) feathers.push(at(x, z, 0.8 + rnd() * 0.6, FEATHER[Math.floor(rnd() * 4)], undefined, groundHeight(x, z) + 0.22)); }
    for (const [x, z, s, c] of [[-1.75, -3.3, 1.35, [0.62, 0.42, 0.34]], [1.9, -6.0, 1.1, [0.34, 0.5, 0.36]], [-2.5, -9.6, 1.5, [0.66, 0.5, 0.36]], [2.55, -10.2, 1.2, [0.5, 0.36, 0.6]], [-1.5, -1.0, 0.9, [0.6, 0.34, 0.28]], [-6.2, -11.0, 1.4, [0.5, 0.56, 0.4]]]) anemones.push(at(x, z, s, c));
    for (const [x, z, s] of [[-0.9, -1.5, 0.085], [1.25, -2.7, 0.1], [-0.7, -7.3, 0.09], [2.0, -13.4, 0.11]]) stars.push(at(x, z, s, [1, 1, 1]));
    // some have made the gate their home
    for (const [x, y, s, r] of [[0.84, 0.95, 0.075, 0.7], [-0.7, 1.72, 0.06, 2.1]]) stars.push({ m: new THREE.Matrix4().compose(v3(x, y, -0.352), new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, r)), v3(s, s, s)), c: [1, 1, 1] });
    for (const [x, z, s] of [[1.32, -0.55, 1.1], [1.5, -0.9, 0.8], [-1.35, -0.65, 1.0], [-1.4, -2.2, 0.8], [2.1, -8.0, 1.1], [-0.6, -9.6, 1.0]]) urchins.push(at(x, z, s, [1, 1, 1]));
    buildReefLife(world, { tex, fans, feathers, anemones, stars, urchins });
  }
  T('reef life');

  /* ---------------- kelp forest on the slope behind the gate ---------------- */
  const kelpSpots = [];
  const grove = (cx, cz, rx, rz, n) => { for (let i = 0; i < n; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()), x = cx + Math.cos(a) * r * rx, z = cz + Math.sin(a) * r * rz; if (!keepClear(x, z, 1.5)) kelpSpots.push([x, z, 0.85 + rnd() * 0.3]); } };
  grove(-14, 19, 9, 6, 16); grove(12, 20, 9, 6, 16); grove(0, 24, 9, 6, 12); grove(-27, 3, 4, 9, 8); grove(28, 0, 4, 9, 8); grove(-23, -26, 4, 6, 8); grove(24, -28, 4, 6, 7);
  buildKelp(world, quality === 'high' ? kelpSpots : kelpSpots.filter((_, i) => i % 2), { seed: 3 });
  T('kelp');

  /* ---------------- fish ---------------- */
  const homes = [];
  for (const [x, z, rx, , h] of MOUNDS) for (let i = 0; i < 4 + h * 2; i++) { const xx = x + (rnd() - 0.5) * rx * 2, zz = z + (rnd() - 0.5) * rx * 2; homes.push({ x: xx, y: groundHeight(xx, zz) + 0.4 + rnd() * 1.4, z: zz }); }
  // clownfish at the anemones by the path
  for (const [x, z] of [[-1.75, -3.3], [-1.7, -3.2], [-2.5, -9.6], [1.9, -6.0]]) homes.push({ x, y: groundHeight(x, z) + 0.34, z, r: 0.14, s: 0.42, c: [1.0, 0.30, 0.03], v: 0.55, k: 0.11 });
  // clouds of anthias hang over the crowns of the reef
  for (const [x, z, n, r] of [[-3.7, -7.4, 46, 1.2], [4.4, -6.3, 40, 1.1], [-8.4, -7.6, 60, 2.2], [9.4, -8.2, 54, 2.0], [-10.4, -18.2, 44, 2.0], [-2.9, -1.4, 16, 0.7]]) for (let i = 0; i < n; i++) {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r, xx = x + Math.cos(a) * d, zz = z + Math.sin(a) * d;
    homes.push({ x: xx, y: groundHeight(xx, zz) + 0.45 + rnd() ** 1.6 * 1.5, z: zz, r: 0.16 + rnd() * 0.3, s: 0.32 + rnd() * 0.22, c: rnd() < 0.72 ? [1.0, 0.34, 0.06] : [0.95, 0.26, 0.46], v: 0.5 + rnd() * 0.5, k: 0.02 });
  }
  const fish = buildFish(world, { swirlCenter: v3(-3.2, 7.0, -19), streamCenter: v3(0, 9.2, -13), homes, quality });
  // jellyfish drift in the shade of the colonnade and out over the drop
  world.add(jellies([[-3.6, 4.2, -33, 1.1], [1.2, 6.4, -36, 1.5], [5.6, 3.4, -34, 0.9], [-9.5, 6.0, -35, 1.3], [9.8, 7.6, -37, 1.2], [-1.0, 9.0, -40, 1.0], [-14, 5.2, -45, 1.8], [12, 3.5, -47, 1.6], [3, 1.5, -52, 2.0], [-6, -2, -57, 1.7], [17, 9, -31, 1.2], [-16, 8.5, -29, 1.1]]));
  T('fish');

  /* ---------------- manta + whale ---------------- */
  const manta = buildManta();
  world.add(manta.mesh);
  const mantaPath = new THREE.CatmullRomCurve3([v3(-11, 6.4, -9), v3(-4, 4.7, -7.6), v3(5, 4.6, -8.4), v3(11.5, 5.8, -11.2), v3(8, 5.6, -17.5), v3(-1, 4.6, -18.8), v3(-9, 6.0, -15.5)], true, 'centripetal');
  const mantaLen = mantaPath.getLength();
  const whale = buildWhale(build);
  world.add(whale.mesh);
  const whalePath = new THREE.CatmullRomCurve3([
    v3(46, 12, -17), v3(32, 8.6, -20), v3(16, 6.2, -21), v3(0, 5.7, -21), v3(-17, 7.0, -21), v3(-33, 11, -18),
    v3(-48, 15, -30), v3(-40, 17, -58), v3(-14, 16, -68), v3(14, 14, -68), v3(40, 13, -56), v3(54, 13, -34),
  ], true, 'centripetal');
  const whaleLen = whalePath.getLength();
  // arc-length position where the whale is straight ahead of the doorway
  let crossU = 0;
  { let best = 1e9; for (let i = 0; i < 2000; i++) { const u = i / 2000, p = whalePath.getPointAt(u), d = Math.abs(p.x) + (p.z < -30 ? 100 : 0); if (d < best) { best = d; crossU = u; } } }
  const WHALE_SPEED = 2.2, LEAD = 5.5; // seconds from the doors opening to the crossing
  const whaleState = { u: crossU - (WHALE_SPEED * LEAD) / whaleLen, wt: 0 };
  if (params.has('whale')) whaleState.u = crossU + (Number(params.get('whale')) * WHALE_SPEED) / whaleLen;
  T('whale');

  /* ---------------- bubbles from vents in the sand ---------------- */
  const vent = v3(-1.4, groundHeight(-1.4, -21.6), -21.6);
  const bubbles = [bubbleStream(vent, { count: 150 }), bubbleStream(v3(10.8, groundHeight(10.8, -9.6), -9.6), { count: 60, seed: 9 })];
  world.add(...bubbles);
  T('bubbles');

  /* ---------------- doorway to the forest ---------------- */
  const doorAnchor = new THREE.Matrix4().makeRotationY(DOORWAY.rot).setPosition(DOORWAY.x, 0, DOORWAY.z);
  world.links = [{ to: '2', anchor: doorAnchor, style: { frameMat: stoneMaterial(tex, { tone: [0.62, 0.56, 0.45], vertexColors: false }), trimMat: gateMats.trimMat } }];

  /* ---------------- animation ---------------- */
  const state = { inWorld: false, whaleSrc: null, lastSeen: -10, lastDoor: 0, fear: 0, lamp: 0, cues: null };
  const visit = stageVisit(world, { build, sun, fish, state });
  let lamp = 0, lift = 0; // everything that swims clears out upward while something larger is about
  const drawSize = new THREE.Vector2();
  let clock = 0, frame = 0;
  sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true;
  world.onUpdate((dt, t, info) => {
    clock += dt * (settings.calm ? 0.55 : 1); // everything that sways runs on the water's own clock
    U.uTime.value = clock;
    // shadows of slow things keep up at half rate
    if (frame++ % (quality === 'high' ? 2 : 4) === 0) sun.shadow.needsUpdate = true;
    rays.visible = !info.volumetric;
    state.inWorld = info.isCurrent;
    // the whale: if the doors just opened onto this floor, time its pass for the view out of the cab
    const el = info.elevator;
    const doorT = el && el.current && el.current.world === world ? el.doorT : 0;
    if (doorT > 0.01 && state.lastDoor <= 0.01 && !info.isCurrent && t - state.lastSeen > 1.0 && !params.has('whale')) whaleState.u = crossU - (WHALE_SPEED * LEAD) / whaleLen;
    U.uDoorLit.value = doorT;
    lamp += ((info.isCurrent ? 0.30 + 0.70 * state.lamp : 0) - lamp) * (1 - Math.exp(-dt * 2.5)); // outside, a diver's lamp gives the reef its reds back
    U.uTorch.value.set(info.camera.position.x, info.camera.position.y + 0.14, info.camera.position.z, lamp);
    U.uTorchDir.value.set(0, 0, -1).applyQuaternion(info.camera.quaternion);
    state.lastDoor = doorT;
    state.lastSeen = t;
    lift += (state.fear - lift) * (1 - Math.exp(-dt * 0.5));
    whaleState.u += (WHALE_SPEED * (1 + 1.4 * state.fear) * dt) / whaleLen;
    whaleState.wt += dt * 0.9;
    whale.uniforms.uWT.value = whaleState.wt;
    orientAlong(whale.mesh, whalePath, whaleState.u, 0.6, 0.01);
    whale.mesh.position.y += 11 * lift;
    if (state.whaleSrc) state.whaleSrc.setPosition(whale.mesh.position);
    manta.uniforms.uMT.value = clock * 1.25;
    orientAlong(manta.mesh, mantaPath, (clock * 1.3) / mantaLen + 0.3, 1.2, 0.01);
    manta.mesh.position.y += Math.sin(clock * 1.25) * 0.08 + 13 * lift;
    // the bait ball drifts about
    fish.swirl.uCenter.value.set(-3.2 + Math.sin(t * 0.045) * 2.2 - 9 * lift, 7.0 + Math.sin(t * 0.07) * 0.5 - 2.4 * lift, -19 + Math.cos(t * 0.038) * 1.5);
    fish.swirl.uRadius.value = 2.6 - 1.1 * lift; fish.river.uC.value.y = 9.2 + 9 * lift;
    if (info.isCurrent) fish.avoid.value.copy(info.camera.position); else fish.avoid.value.set(0, 1.6, 1.0);
    if (ctx.renderer) { ctx.renderer.getDrawingBufferSize(drawSize); snow.mat.uniforms.uScale.value = drawSize.y; visit.sand.uniforms.uScale.value = drawSize.y; for (const b of bubbles) b.material.uniforms.uScale.value = drawSize.y; }
  });

  /* ---------------- sound ---------------- */
  const reefSpots = MOUNDS.slice(0, 9).map(([x, z, , , h]) => v3(x, groundHeight(x, z) + h * 0.3, z));
  const ruinSpots = [v3(-6, 3, ruins.frontZ), v3(6, 5, ruins.backZ), v3(-12, 1, TEMPLE.front)];
  ctx.audio.registerWorld(world, {
    reverb: { seconds: 4.5, decay: 2.2, wet: 0.38, tone: 1800 },
    setup: deepSoundscape(world, { whale: whale.mesh, vent, reefSpots, ruinSpots, state }),
  });
  T('sound');
  return world;
}

/** Colonies placed by hand where they frame the view: [kind, x, z, size, colour, yaw]. */
const HEROES = [
  // just past the sill
  ['soft', -1.02, -3.05, 0.55, 'orange', 0.4], ['brain', 1.18, -3.35, 0.36, 'gold', 1.0], ['bush', 1.42, -3.75, 0.55, 'rose', 0.4], ['fingers', -1.3, -3.4, 0.6, 'jade', 0.9], ['clutter', 1.75, -3.2, 0.5, 'gold', 0.3], ['clutter', -1.7, -2.9, 0.5, 'coral', 1.3],
  // the slot of view from the cab: colour on both sides of the path, with the head behind
  ['table', -1.95, -4.7, 0.85, 'gold', 0.9], ['soft', -1.45, -4.2, 0.95, 'magenta', 0.2], ['bush', -1.5, -5.1, 0.8, 'coral', 1.1], ['tubes', -2.45, -4.0, 0.8, 'yellow', 2.0], ['brain', -1.35, -4.75, 0.42, 'jade', 0.5],
  ['staghornA', 2.05, -5.2, 1.0, 'gold', 0.8], ['soft', 1.55, -5.55, 0.85, 'orange', 1.4], ['foliose', 2.3, -6.3, 0.9, 'mauve', 0.4], ['bush', 1.45, -6.2, 0.7, 'rose', 2.2], ['fingers', 1.7, -4.8, 0.8, 'cream', 0.1],
  ['staghornB', -1.75, -10.4, 1.35, 'gold', 0.6], ['table', -2.6, -10.7, 1.15, 'tan', 1.8], ['soft', -1.05, -9.9, 1.0, 'red', 0.7], ['bush', -1.35, -11.1, 0.95, 'mauve', 0.2], ['lobes', -2.3, -9.7, 0.7, 'gold', 1.0],
  ['staghornA', 2.35, -9.3, 1.0, 'cream', 0.6], ['table', 3.1, -9.9, 1.0, 'gold', 1.2], ['soft', 2.05, -9.0, 0.8, 'magenta', 0.3], ['brain', 2.5, -10.3, 0.55, 'gold', 0.4],
  // left of the path
  ['staghornA', -2.55, -7.1, 1.5, 'gold', 0.4], ['soft', -1.85, -6.5, 1.2, 'white', 1], ['table', -4.3, -8.6, 1.9, 'tan', 0.6], ['bush', -1.75, -8.1, 1.25, 'coral', 2], ['brain', -2.9, -5.7, 1.0, 'jade', 1.2], ['tubes', -3.4, -6.3, 1.3, 'yellow', 0.2],
  ['table', -8.6, -6.6, 2.4, 'gold', 2.2], ['staghornB', -6.5, -7.5, 1.9, 'blue', 0.3],
  // right of the path
  ['bush', 2.6, -5.0, 1.4, 'mauve', 0.2], ['staghornB', 3.6, -6.0, 1.6, 'cream', 1.4], ['soft', 2.45, -6.9, 1.35, 'orange', 0.6], ['brain', 3.3, -4.7, 1.2, 'gold', 0.2], ['barrel', 5.2, -7.3, 1.5, 'plum', 0.4], ['foliose', 2.7, -8.0, 1.1, 'olive', 2.5], ['table', 9.4, -7.0, 2.3, 'tan', 0.9], ['tubes', 4.2, -5.2, 1.2, 'mauve', 1.1], ['lobes', 6.9, -6.0, 1.9, 'olive', 2],
  // at the feet of the gate and on its lintel
  ['bush', 1.45, -0.42, 0.85, 'rose', 0.7], ['staghornA', -1.55, -0.3, 0.9, 'cream', 2.0], ['fingers', 1.75, -1.2, 1.0, 'jade', 0.3], ['soft', -1.5, -1.6, 0.9, 'orange', 0.3], ['brain', -1.9, -2.3, 0.7, 'gold', 0.4], ['staghornA', -0.66, -0.17, 0.6, 'mauve', 0.2, 2.89], ['tubes', 0.72, -0.17, 0.5, 'yellow', 1.2, 2.89], ['bush', 0.14, -0.18, 0.42, 'coral', 0.8, 2.88], ['foliose', 1.0, -0.17, 0.4, 'plum', 0.3, 2.88],
];
