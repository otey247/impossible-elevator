import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { World } from './core/world.js';
import { Portal } from './core/portal.js';
import { PortalRenderer, PostFX } from './core/renderer.js';
import { Player } from './core/player.js';
import { AudioEngine } from './core/audio.js';
import { Voice } from './core/voice.js';
import { buildCab, CAB } from './cab/cab.js';
import { Elevator } from './cab/elevator.js';
import { HUD } from './ui/hud.js';
import { FLOOR_MODULES } from './floors/index.js';
import { Finale } from './finale/finale.js';
import { footstep } from './core/footsteps.js';

const params = new URLSearchParams(location.search);
const DEV = {
  floor: params.get('floor'), // start with the cab at this floor, doors open
  at: params.get('at'), // start standing in this floor's world
  pos: params.get('pos'), yaw: params.get('yaw'), pitch: params.get('pitch'),
  shot: params.has('shot'), autostart: params.has('autostart') || params.has('shot'),
  finale: params.has('finale'), quality: params.get('q'), ts: Number(params.get('ts') || 1),
  only: params.get('only'), // build only these floor ids (comma separated), for fast checks
  frozen: params.has('frozen'), // tests drive time with window.__advance()
};

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: true, powerPreference: 'high-performance', preserveDrawingBuffer: DEV.shot || params.has('pdb') });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.info.autoReset = false; // count draw calls for the whole frame (all portal passes)
const maxPR = DEV.quality === 'low' ? 1 : Math.min(window.devicePixelRatio, 1.75);
renderer.setPixelRatio(maxPR);
renderer.setSize(window.innerWidth, window.innerHeight);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.03, 6000);
const portals = new PortalRenderer(renderer);
const hud = new HUD();
if (DEV.shot) hud.hide(true);
const audio = new AudioEngine();
const voice = new Voice(audio, hud);
const player = new Player(camera, canvas);
player.touchUI = hud;

let view = { world: null, camera };
const post = new PostFX(renderer, portals, () => view);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.fov = w / h < 0.8 ? 82 : 70;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  post.setSize(w, h, renderer.getPixelRatio());
}
window.addEventListener('resize', resize);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(r));

async function build() {
  hud.setProgress(0.05, 'Pouring the terrazzo');
  await document.fonts.ready.catch(() => {});
  try { await Promise.all(['800 40px "Inter Tight"', '700 20px "JetBrains Mono"'].map((f) => document.fonts.load(f))); } catch (e) { /* offline: fall back */ }
  await frame();

  // ---- the cab ----
  const cabWorld = new World('cab', { movement: 'walk', exposure: 1.0, bounds: 30 });
  const cab = buildCab({ decay: 0, seed: 1 });
  cabWorld.add(cab.root);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
  cabWorld.scene.environment = env;
  cabWorld.scene.environmentIntensity = 0.22;
  cabWorld.surface = 'stone';
  // the back-wall mirror is a real reflection: a portal that looks back into its own world
  {
    const m = cab.root.getObjectByName('mirror');
    cab.root.updateMatrixWorld(true);
    const [mw, mh] = m.userData.size;
    const pm = m.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.0075)).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
    const mirror = new Portal(cabWorld, pm, mw, mh, { name: 'mirror', mirror: true, traversable: false, maxDepth: 1, enabled: () => cab.unfold < 0.001 && cab.root.visible });
    mirror.link = mirror;
  }
  audio.registerWorld(cabWorld, { reverb: { seconds: 0.45, decay: 4, wet: 0.12, tone: 5000 } });
  hud.setProgress(0.15, 'Polishing the brass');
  await frame();

  // ---- floors ----
  const floors = [];
  const ctx = { renderer, audio, camera, pmrem, hud, cabEnv: env };
  const mods = DEV.only ? FLOOR_MODULES.filter((m) => DEV.only.split(',').includes(m.meta.id)) : FLOOR_MODULES;
  for (let i = 0; i < mods.length; i++) {
    const mod = mods[i];
    hud.setProgress(0.15 + 0.75 * (i / mods.length), `Building ${mod.meta.label === 'L' ? 'the lobby' : 'floor ' + mod.meta.label}`);
    await frame();
    const t0 = performance.now();
    let world;
    try { world = mod.create(ctx); } catch (e) { console.error('floor failed', mod.meta.id, e); continue; }
    world.scene.matrixWorldAutoUpdate = false;
    world.scene.updateMatrixWorld(true);
    const f = { ...mod.meta, world, landing: world.landing };
    world.floor = f;
    floors.push(f);
    console.log(`floor ${mod.meta.id} built in ${(performance.now() - t0).toFixed(0)}ms`);
  }
  cabWorld.scene.matrixWorldAutoUpdate = false;
  cabWorld.scene.updateMatrixWorld(true);
  floors.sort((a, b) => a.level - b.level);
  pmrem.dispose();

  // floor-to-floor doorways declared by floors (world.links = [{ to: floorId, anchor: Matrix4, ... }])
  const { connectDoorways } = await import('./core/doorways.js');
  connectDoorways(floors);

  const elevator = new Elevator({ cabWorld, cab, floors, audio, voice, hud, player, onArrive: (f) => hud.setLocation(f) });
  const finale = new Finale({ cabWorld, cab, elevator, player, audio, voice, hud, post, renderer, camera, floors });
  elevator.finale = finale;

  // landing call buttons
  for (const f of floors) {
    if (!f.landing || !f.landing.callHit) continue;
    f.world.addInteractable(f.landing.callHit, { label: 'Call the elevator', onPress: () => elevator.call(f) });
  }

  return { cabWorld, cab, floors, elevator, finale };
}

/* ------------------------------------------------------------------ */

let app = null;
let started = false;
const clock = new THREE.Timer();
let time = 0;
let lastWorld = null;
let fpsAcc = 0, fpsN = 0, fps = 60, lowFpsTime = 0, qualityStep = 0;

function worldsToTick(root, depth = 2, out = new Set()) {
  out.add(root);
  if (depth <= 0) return out;
  for (const p of root.portals) if (p.isActive()) worldsToTick(p.link.world, depth - 1, out);
  return out;
}

function onWorldChange(world, from) {
  const f = world.floor;
  if (f) {
    hud.setLocation(f);
    if (from !== app.cabWorld && from.floor && from.floor !== f) hud.floorCard(f);
  } else if (world === app.cabWorld) hud.setLocation(app.elevator.current);
  hud.setMode(world.movement);
}

function simulate(dt) {
  time += dt;
  const { elevator, finale } = app;
  player.update(dt, time);
  elevator.update(dt, time);
  finale.update(dt, time);

  // update + matrices for every world that might be seen this frame
  const tick = worldsToTick(player.world, 2);
  for (const w of tick) {
    w.update(dt, time, { player, camera, elevator, isCurrent: w === player.world, time });
    w.scene.updateMatrixWorld();
    w.renderedThisFrame = false;
  }
  if (player.world !== lastWorld) { lastWorld = player.world; hud.setMode(player.world.movement); }

  // exposure + bloom follow where the player is
  const w = player.world;
  const targetExp = finale.exposureOverride ?? w.exposure;
  renderer.toneMappingExposure += (targetExp - renderer.toneMappingExposure) * (1 - Math.exp(-dt * 2.5));
  const b = finale.bloomOverride || w.bloom || { strength: 0.38, radius: 0.55, threshold: 1.0 };
  Object.assign(post.bloomTarget, b);
}

function draw(dt) {
  const hover = started ? player.updateHover() : null;
  hud.setPrompt(hover ? hover.label : null);
  audio.update(camera, player.world, app.elevator.openPortals(player.world), dt);
  portals.beginFrame();
  renderer.info.reset();
  view.world = player.world;
  post.render(dt, time);
}

// dev/test: advance the simulation deterministically (no rendering), then draw one frame
window.__advance = async (seconds, step = 1 / 30) => {
  if (!app) return;
  for (let t = 0; t < seconds; t += step) {
    simulate(step);
    for (let i = 0; i < 6; i++) await null; // let timeline continuations (awaited waits/tweens) run
  }
  draw(step);
};

function loop() {
  requestAnimationFrame(loop);
  clock.update();
  const dt = Math.min(clock.getDelta(), 1 / 20) * DEV.ts;
  if (!app) return;
  if (DEV.frozen) return; // tests drive time and drawing with window.__advance()
  simulate(dt);
  draw(dt);

  // adaptive resolution: keep the frame rate smooth on weaker GPUs
  const nowMs = performance.now();
  fpsAcc += (nowMs - (loop._last || nowMs)) / 1000; loop._last = nowMs; fpsN++;
  if (fpsAcc > 1) {
    fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    if (!DEV.shot && started) {
      if (fps < 40) lowFpsTime++; else lowFpsTime = Math.max(0, lowFpsTime - 1);
      if (lowFpsTime >= 3 && qualityStep < 3) {
        qualityStep++; lowFpsTime = 0;
        const pr = Math.max(0.6, maxPR * [1, 0.8, 0.66, 0.55][qualityStep]);
        renderer.setPixelRatio(pr); resize();
        if (qualityStep >= 2) portals.maxDepth = 2;
      }
    }
  }
}

async function main() {
  resize();
  requestAnimationFrame(loop);
  app = await build();
  const { cabWorld, elevator, floors } = app;

  player.onWorldChange = onWorldChange;
  player.onStep = (world, run) => footstep(audio, world, player, run);
  player.setWorld(cabWorld, new THREE.Vector3(0, 0, 1.35), 0);
  hud.setLocation(elevator.current);
  hud.setMode('walk');

  // dev entry points
  if (DEV.floor) {
    const f = floors.find((x) => x.id === DEV.floor);
    if (f) { elevator.linkTo(f); elevator.doorRaw = 1; elevator.state = 'open'; hud.setLocation(f); elevator.cab.display.set({ floor: f.label, name: f.name.toUpperCase() }); }
  }
  if (DEV.at) {
    const f = floors.find((x) => x.id === DEV.at);
    if (f) {
      elevator.linkTo(f); elevator.doorRaw = 1; elevator.state = 'open';
      const p = new THREE.Vector3(0, 0, -2.5).applyMatrix4(f.landing.anchor);
      player.setWorld(f.world, p, 0);
      hud.setLocation(f);
    }
  }
  if (DEV.pos) { const [x, y, z] = DEV.pos.split(',').map(Number); player.pos.set(x, y, z); }
  if (DEV.yaw) player.yaw = Number(DEV.yaw);
  if (DEV.pitch) player.pitch = Number(DEV.pitch);

  hud.setProgress(1, 'Ready');
  const start = async () => {
    started = true;
    audio.init();
    audio.resume();
    await voice.load();
    elevator.initAudio();
    app.finale.initAudio();
    if (!DEV.floor && !DEV.at) setTimeout(() => voice.announce('welcome', elevator), 1200);
    if (DEV.finale) { elevator.revealThirteen(); setTimeout(() => elevator.press('13'), 500); }
  };
  if (DEV.autostart) {
    document.getElementById('start')?.remove();
    document.getElementById('hud').classList.add('on');
    started = true;
    if (DEV.finale) { elevator.revealThirteen(); elevator.after(0.3, () => elevator.press('13')); }
  } else hud.ready(start);

  // sound toggle
  const toggleMute = () => { audio.setMuted(!audio.muted); document.body.classList.toggle('muted', audio.muted); };
  document.getElementById('btn-sound').addEventListener('click', toggleMute);
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyM') toggleMute(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) audio.resume(); });
  // touch vertical buttons
  const vb = (id, v) => {
    const el = document.getElementById(id);
    el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); player.joyVertical = v; }, { passive: false });
    el.addEventListener('touchend', (e) => { e.preventDefault(); player.joyVertical = 0; });
  };
  vb('vb-up', 1); vb('vb-down', -1);

  // expose for automated checks
  window.__app = { app, player, renderer, portals, camera, audio, hud, post, get fps() { return fps; } };
}

main().catch((e) => {
  console.error(e);
  const l = document.getElementById('load-label');
  if (l) l.textContent = 'Something went wrong: ' + e.message;
});
