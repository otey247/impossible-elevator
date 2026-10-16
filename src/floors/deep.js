import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { mulberry32 } from '../core/noise.js';
import { U, SURFACE_Y, SUN_DIR, causticTexture, waterDome } from './deep/env.js';
import { seaSurface, godRays, marineSnow, bubbleStream } from './deep/water.js';
import { DOORWAY, TEMPLE, groundHeight, terrainHeight, keepClear } from './deep/layout.js';
import { buildSeabed, buildRocks, buildPebbles, buildSeagrass } from './deep/seabed.js';
import { buildReef } from './deep/reef.js';
import { buildKelp } from './deep/kelp.js';
import { buildRuins, stoneMaterial } from './deep/ruins.js';
import { buildFish } from './deep/fish.js';
import { buildWhale, buildManta, orientAlong } from './deep/whale.js';
import { bronzeMaterial } from './deep/gate.js';
import { deepSoundscape } from './deep/sound.js';

export const meta = { id: '7', label: '7', level: 7, name: 'The Deep', subtitle: 'Forty fathoms below the lobby', voice: '7' };

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

export function create(ctx) {
  const t0 = performance.now();
  let tl = t0; const LOG = params.has('deeplog');
  const T = (label) => { if (LOG) { const n = performance.now(); console.log(`DEEP ${label} ${(n - tl).toFixed(0)}ms`); tl = n; } };
  const world = new World(meta.id, {
    movement: 'swim',
    exposure: 1.05,
    bounds: 78,
    spill: new THREE.Color(0.25, 0.8, 0.95), spillIntensity: 1.7,
    bloom: { strength: 0.55, radius: 0.7, threshold: 0.9 },
  });
  world.surface = 'sand';
  world.ground = groundHeight;
  world.ceiling = SURFACE_Y - 3.2;
  const scene = world.scene;
  scene.fog = new THREE.FogExp2(U.uWaterMid.value.clone(), 0.032);

  T('world');
  U.uCaustic.value = causticTexture(256);
  if (params.has('deepfog')) U.uFogDensity.value = Number(params.get('deepfog'));

  T('caustic');
  /* ---------------- water volume ---------------- */
  const dome = waterDome();
  const surface = seaSurface();
  world.add(dome, surface);
  const rays = godRays();
  world.add(rays);
  const snow = marineSnow();
  world.add(snow.points);

  T('water');
  /* ---------------- light ---------------- */
  const sun = new THREE.DirectionalLight(new THREE.Color(0.8, 0.97, 1.0), 2.7);
  sun.position.copy(SUN_DIR).multiplyScalar(60).add(v3(0, 0, -12));
  sun.target.position.set(0, 0, -12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 1; sc.far = 130;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04; sun.shadow.radius = 3;
  world.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.3, 0.62, 0.72), new THREE.Color(0.03, 0.07, 0.08), 1.0);
  world.add(hemi);

  // image-based ambient from the water itself is evaluated analytically in every material (see patchUnderwater)

  T('light+env');
  /* ---------------- sea floor ---------------- */
  buildSeabed(world);
  T('seabed');
  const rnd = mulberry32(4711);

  // reef outcrops: [x, z] centres with a main rock and satellites
  const reefCentres = [
    [-3.9, -3.4, 0.75], [4.1, -4.4, 0.85], [-8.8, -10.5, 1.6], [10.4, -9.5, 1.5], [-6.5, 6.5, 1.2], [7.5, 7.0, 1.3],
    [-15.5, -23, 1.9], [16.5, -24, 2.0], [-3.2, -13.5, 0.7], [13.5, 2.0, 1.1], [-13.5, 0.5, 1.4], [-11, -36, 1.4], [12, -38, 1.5],
  ];
  const rockSpots = [];
  for (const [x, z, s] of reefCentres) {
    rockSpots.push([x, z, s, 0.3]);
    const n = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = s * (0.9 + rnd() * 0.8);
      const xx = x + Math.cos(a) * r, zz = z + Math.sin(a) * r;
      if (keepClear(xx, zz, 0.3)) continue;
      rockSpots.push([xx, zz, s * (0.3 + rnd() * 0.35), 0.35]);
    }
  }
  // big boulders framing the basin and scattered stones
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, r = 22 + rnd() * 40;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 8;
    if (keepClear(x, z, 2)) continue;
    rockSpots.push([x, z, 1.2 + rnd() * 2.6, 0.35]);
  }
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2, r = 5 + rnd() * 30;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 8;
    if (keepClear(x, z, 0.6)) continue;
    rockSpots.push([x, z, 0.15 + rnd() * 0.35, 0.3]);
  }
  buildRocks(world, rockSpots, 1);
  T('rocks');
  buildPebbles(world);

  // seagrass meadows (foreground left/right, behind the gate)
  buildSeagrass(world, {
    patches: [[-6.5, -5.5, 4.2, 1.2], [6.8, -2.5, 3.8, 1.1], [-3.2, -9.5, 2.6, 0.9], [9.0, -13.5, 3.2, 1], [-11.5, -16, 3.5, 1], [-5, 3.5, 3, 1], [5.5, 4.5, 3.4, 1], [2.5, -7.5, 1.6, 0.7], [-1.5, 12, 4, 1], [15, -15, 3, 0.8]],
    perPatch: 420,
  });

  T('pebbles+grass');
  /* ---------------- reef life ---------------- */
  const sites = { staghorn: [], brain: [], table: [], barrel: [], tubes: [], fans: [], anemones: [], stars: [], urchins: [] };
  const fanCols = [[0.62, 0.16, 0.45], [0.85, 0.42, 0.12], [0.75, 0.15, 0.18], [0.55, 0.25, 0.7]];
  const anemCols = [[0.85, 0.55, 0.7], [0.55, 0.85, 0.55], [0.95, 0.75, 0.45], [0.7, 0.6, 0.95], [0.9, 0.5, 0.4]];
  const place = (list, x, z, o = {}) => {
    const y = (o.y ?? groundHeight(x, z)) + (o.dy || 0);
    list.push({ p: v3(x, y, z), s: o.s ?? 1, ry: o.ry ?? rnd() * Math.PI * 2, rx: o.rx || 0, rz: o.rz || 0, c: o.c });
  };
  for (const [x, z, s] of reefCentres) {
    const top = groundHeight(x, z) + s * 0.55;
    const k = Math.ceil(s * 3);
    for (let i = 0; i < k; i++) {
      const a = rnd() * Math.PI * 2, r = s * (0.9 + rnd() * 0.9);
      const xx = x + Math.cos(a) * r, zz = z + Math.sin(a) * r;
      if (keepClear(xx, zz, 0.2)) continue;
      const t = rnd();
      if (t < 0.3) place(sites.staghorn, xx, zz, { s: 0.8 + rnd() * 1.2 });
      else if (t < 0.45) place(sites.brain, xx, zz, { s: 0.25 + rnd() * 0.35, dy: -0.05 });
      else if (t < 0.58) place(sites.barrel, xx, zz, { s: 0.45 + rnd() * 0.6 });
      else if (t < 0.7) place(sites.tubes, xx, zz, { s: 0.7 + rnd() * 0.7 });
      else if (t < 0.85) place(sites.fans, xx, zz, { s: 0.8 + rnd() * 1.1, c: fanCols[Math.floor(rnd() * fanCols.length)], ry: Math.atan2(0.52, 0.85) + Math.PI / 2 + (rnd() - 0.5) * 0.5 });
      else place(sites.anemones, xx, zz, { s: 0.8 + rnd() * 0.8, c: anemCols[Math.floor(rnd() * anemCols.length)] });
    }
    // something on top of the main rock
    if (rnd() < 0.7) place(sites.staghorn, x + (rnd() - 0.5) * s * 0.4, z + (rnd() - 0.5) * s * 0.4, { y: top - 0.1, s: 1 + rnd() });
    else place(sites.table, x, z, { y: top - 0.6, s: s * 0.7 });
    if (s > 1.2) place(sites.fans, x + s * 0.3, z, { y: top - 0.25, s: 1.4 + rnd(), c: fanCols[Math.floor(rnd() * fanCols.length)], ry: Math.atan2(0.52, 0.85) + Math.PI / 2 });
  }
  // scattered singles on the sand
  for (let i = 0; i < 50; i++) {
    const a = rnd() * Math.PI * 2, r = 3 + rnd() * 34;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 10;
    if (keepClear(x, z, 0.5)) continue;
    const t = rnd();
    if (t < 0.25) place(sites.anemones, x, z, { s: 0.7 + rnd() * 0.6, c: anemCols[Math.floor(rnd() * anemCols.length)] });
    else if (t < 0.45) place(sites.stars, x, z, { s: 0.07 + rnd() * 0.06, dy: 0.01, rx: (rnd() - 0.5) * 0.1 });
    else if (t < 0.65) place(sites.urchins, x, z, { s: 0.9 + rnd() * 0.6 });
    else if (t < 0.8) place(sites.brain, x, z, { s: 0.2 + rnd() * 0.3, dy: -0.06 });
    else place(sites.tubes, x, z, { s: 0.6 + rnd() * 0.6 });
  }

  T('reef sites');
  /* ---------------- the gate: sea-worn bronze ---------------- */
  const gateMats = { frameMat: bronzeMaterial(0), trimMat: bronzeMaterial(1), doorMat: bronzeMaterial(2) };
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, ...gateMats });
  // creatures that have made the gate their home
  place(sites.stars, -0.82, -0.47, { y: 0.065, s: 0.085, ry: 0.4 });
  place(sites.stars, 1.75, -1.25, { s: 0.1, dy: 0.01, ry: 1.3 });
  sites.stars.push({ p: v3(0.84, 0.95, -0.352), s: 0.075, rx: -Math.PI / 2, ry: 0, rz: 0.7 }); // clinging to the gate face
  sites.stars.push({ p: v3(-0.7, 1.72, -0.352), s: 0.06, rx: -Math.PI / 2, ry: 0, rz: 2.1 });
  place(sites.urchins, 1.32, -0.55, { s: 1.1 }); place(sites.urchins, 1.5, -0.85, { s: 0.8 }); place(sites.urchins, -1.4, -0.7, { s: 1.0 });
  place(sites.urchins, -1.62, -0.42, { s: 0.75 });
  place(sites.anemones, -1.45, -1.15, { s: 1.25, c: [0.95, 0.6, 0.45] });
  place(sites.anemones, 1.42, -1.9, { s: 0.9, c: [0.6, 0.85, 0.75] });
  place(sites.fans, -1.28, -0.2, { s: 1.15, c: [0.75, 0.2, 0.42], ry: 0.15 });
  place(sites.fans, 1.3, -0.25, { s: 0.85, c: [0.88, 0.45, 0.12], ry: -0.2 });
  place(sites.tubes, 1.25, -0.45, { s: 0.6 });
  place(sites.brain, -1.0, -0.65, { s: 0.16, dy: -0.04 });
  // growth on top of the gate and banked at its feet
  place(sites.staghorn, -0.62, -0.17, { y: 2.9, s: 0.55 });
  place(sites.tubes, 0.72, -0.16, { y: 2.9, s: 0.45 });
  place(sites.brain, 0.2, -0.18, { y: 2.87, s: 0.11 });
  place(sites.fans, 0.98, -0.2, { y: 2.88, s: 0.55, c: [0.62, 0.16, 0.45], ry: 0.1 });
  place(sites.brain, 1.22, -0.42, { s: 0.2, dy: -0.06 });
  place(sites.barrel, -1.35, -0.95, { s: 0.33 });
  place(sites.staghorn, 1.65, -0.5, { s: 0.65 });
  buildReef(world, sites, T);

  T('reef build');
  /* ---------------- kelp forest ---------------- */
  const kelpSpots = [];
  const grove = (cx, cz, rx, rz, n) => {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd());
      const x = cx + Math.cos(a) * r * rx, z = cz + Math.sin(a) * r * rz;
      if (keepClear(x, z, 1.5)) continue;
      if (z > -28 && z < 9 && Math.abs(x) > 12) continue; // the whale's lane
      if (Math.hypot(x, z) < 7) continue;
      kelpSpots.push([x, z, 0.85 + rnd() * 0.3]);
    }
  };
  grove(-24, -40, 12, 9, 26); grove(24, -42, 12, 9, 26); grove(0, -52, 22, 7, 30);
  grove(-26, 20, 12, 10, 24); grove(24, 22, 12, 10, 24); grove(0, 26, 14, 8, 20);
  grove(-14, -31, 3, 4, 6); grove(14, -32, 3, 4, 6);
  grove(-46, -2, 6, 20, 14); grove(46, -6, 6, 20, 14);
  buildKelp(world, kelpSpots, { seed: 3 });

  T('kelp');
  /* ---------------- sunken temple ---------------- */
  const ruins = buildRuins(world);

  T('ruins');
  /* ---------------- fish ---------------- */
  const reefHomes = [];
  for (const [x, z, s] of reefCentres) {
    const n = 3 + Math.floor(s * 3);
    for (let i = 0; i < n; i++) reefHomes.push({ x: x + (rnd() - 0.5) * s * 2, y: groundHeight(x, z) + s * 0.6 + 0.3 + rnd() * 1.4, z: z + (rnd() - 0.5) * s * 2 });
  }
  // clownfish at the gate anemone, cardinalfish hovering at the gate
  reefHomes.push({ x: -1.45, y: 0.32, z: -1.15, r: 0.12, s: 0.45, c: [1.0, 0.42, 0.05], v: 0.5 });
  reefHomes.push({ x: -1.4, y: 0.38, z: -1.1, r: 0.16, s: 0.38, c: [1.0, 0.45, 0.06], v: 0.6 });
  for (let i = 0; i < 9; i++) reefHomes.push({ x: (rnd() - 0.5) * 2.6, y: 2.2 + rnd() * 1.4, z: -0.9 - rnd() * 1.5, r: 0.25 + rnd() * 0.3, s: 0.5 + rnd() * 0.2, c: [0.85, 0.35, 0.3], v: 0.18 });
  const fish = buildFish(world, { swirlCenter: v3(-3.2, 5.0, -15), streamCenter: v3(0, 9.2, -11), reefHomes });

  T('fish');
  /* ---------------- manta + whale ---------------- */
  const manta = buildManta();
  world.add(manta.mesh);
  const mantaPath = new THREE.CatmullRomCurve3([v3(-11, 3.4, -7), v3(-4, 2.7, -4.6), v3(5, 3.1, -5.4), v3(10.5, 3.8, -9.2), v3(8, 3.6, -12.5), v3(-1, 2.6, -12.8), v3(-9, 3.0, -11.5)], true, 'centripetal');
  const mantaLen = mantaPath.getLength();

  T('manta');
  const whale = buildWhale();
  world.add(whale.mesh);
  const whalePath = new THREE.CatmullRomCurve3([
    v3(50, 8.2, -10), v3(38, 7.0, -21), v3(17, 5.4, -22.2), v3(0, 5.1, -22), v3(-17, 5.4, -22.2), v3(-37, 7.3, -20),
    v3(-50, 9.5, -6), v3(-39, 12, 4), v3(-19, 13.6, 5), v3(0, 14.2, 3), v3(19, 13.6, 1), v3(39, 10.6, -2),
  ], true, 'centripetal');
  const whaleLen = whalePath.getLength();
  // arc-length position where the whale is straight ahead of the doorway
  let crossU = 0;
  { let best = 1e9; for (let i = 0; i < 2000; i++) { const u = i / 2000; const p = whalePath.getPointAt(u); const d = Math.abs(p.x) + (p.z > -10 ? 100 : 0); if (d < best) { best = d; crossU = u; } } }
  const WHALE_SPEED = 2.5;
  const whaleState = { u: crossU - (WHALE_SPEED * 13) / whaleLen, wt: 0 };
  if (params.has('whale')) whaleState.u = crossU + (Number(params.get('whale')) * WHALE_SPEED) / whaleLen;

  T('whale');
  /* ---------------- bubbles from a vent between the gate and the temple ---------------- */
  const vent = v3(-2.6, groundHeight(-2.6, -17.6), -17.6);
  const bubbles = [bubbleStream(vent, { count: 150 }), bubbleStream(v3(10.8, groundHeight(10.8, -9.6) + 0.9, -9.6), { count: 60, seed: 9 })];
  world.add(...bubbles);

  /* ---------------- doorway to the forest ---------------- */
  const doorAnchor = new THREE.Matrix4().makeRotationY(DOORWAY.rot).setPosition(DOORWAY.x, 0, DOORWAY.z);
  world.links = [{ to: '2', anchor: doorAnchor, style: { frameMat: stoneMaterial({ tone: [0.7, 0.64, 0.54] }), trimMat: gateMats.trimMat } }];

  /* ---------------- animation ---------------- */
  const state = { inWorld: false, whaleSrc: null, lastSeen: -10, lastDoor: 0 };
  const drawSize = new THREE.Vector2();
  world.onUpdate((dt, t, info) => {
    U.uTime.value = t;
    state.inWorld = info.isCurrent;
    // the whale: if the doors just opened onto this floor, time its pass for the view out of the cab
    const el = info.elevator;
    const doorT = el && el.current && el.current.world === world ? el.doorT : 0;
    if (doorT > 0.01 && state.lastDoor <= 0.01 && !info.isCurrent && t - state.lastSeen > 1.0 && !params.has('whale')) {
      const ahead = ((crossU - whaleState.u) % 1 + 1) % 1 * whaleLen / WHALE_SPEED; // seconds until the crossing
      if (ahead < 9 || ahead > 22) whaleState.u = crossU - (WHALE_SPEED * 14) / whaleLen;
    }
    state.lastDoor = doorT;
    state.lastSeen = t;
    whaleState.u += (WHALE_SPEED * dt) / whaleLen;
    whaleState.wt += dt * 0.9;
    whale.uniforms.uWT.value = whaleState.wt;
    orientAlong(whale.mesh, whalePath, whaleState.u, 0.6, 0.01);
    if (state.whaleSrc) state.whaleSrc.setPosition(whale.mesh.position);
    // manta
    manta.uniforms.uMT.value = t * 1.25;
    orientAlong(manta.mesh, mantaPath, (t * 1.5) / mantaLen + 0.3, 1.2, 0.01);
    manta.mesh.position.y += Math.sin(t * 1.25) * 0.08;
    // the bait ball drifts about
    fish.swirl.uCenter.value.set(-3.2 + Math.sin(t * 0.045) * 2.2, 5.0 + Math.sin(t * 0.07) * 0.5, -15 + Math.cos(t * 0.038) * 1.5);
    fish.avoid.value.copy(info.camera.position);
    if (!info.isCurrent) fish.avoid.value.set(0, 1.6, 1.0);
    if (ctx.renderer) { ctx.renderer.getDrawingBufferSize(drawSize); snow.mat.uniforms.uScale.value = drawSize.y; for (const b of bubbles) b.material.uniforms.uScale.value = drawSize.y; }
  });

  /* ---------------- sound ---------------- */
  const reefSpots = reefCentres.slice(0, 9).map(([x, z, s]) => v3(x, groundHeight(x, z) + s * 0.5, z));
  const ruinSpots = [v3(-6, 3, ruins.frontZ), v3(6, 5, ruins.backZ), v3(-12, 1, -27)];
  ctx.audio.registerWorld(world, {
    reverb: { seconds: 4.5, decay: 2.2, wet: 0.38, tone: 1800 },
    setup: deepSoundscape(world, { whale: whale.mesh, vent, reefSpots, ruinSpots, state }),
  });

  if (params.has('deeplog')) console.log(`DEEP build ${(performance.now() - t0).toFixed(0)}ms`);
  return world;
}
