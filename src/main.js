import * as THREE from 'three';
import { World } from './core/world.js';
import { Portal } from './core/portal.js';
import { PortalRenderer } from './core/renderer.js';
import { PostFX, installDistanceOutput } from './core/post.js';
import { installBend } from './core/bend.js';
import { installLightGrid, LightGrid } from './core/gi.js';
import { loadRoom } from './core/room.js';
import { loadBytes, loadTexture } from './core/assets.js';
import cabLightUrl from './assets/cab/light.bin?url';
import cabRoomUrl from './assets/cab/room.webp?url';
import doorsUrl from './assets/finale/doors.webp?url';
import { Warmer } from './core/warm.js';
import { Player } from './core/player.js';
import { AudioEngine } from './core/audio.js';
import { Voice } from './core/voice.js';
import { buildCab, CAB_LIGHT } from './cab/cab.js';
import { loadShaft } from './cab/shaft.js';
import { loadFinish } from './cab/finish.js';
import { Elevator } from './cab/elevator.js';
import { HUD, showFailure } from './ui/hud.js';
import { settings, setSetting, onSetting } from './core/settings.js';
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
function createRenderer() {
  try {
    return new THREE.WebGLRenderer({ canvas, antialias: false, stencil: true, powerPreference: 'high-performance', preserveDrawingBuffer: DEV.shot || params.has('pdb') });
  } catch (e) {
    showFailure({
      title: "This browser can't show the elevator",
      text: 'It needs WebGL 2 for the 3D view. Turn on hardware acceleration in your browser settings, or open this page in a current version of Chrome, Edge, Firefox or Safari.',
      detail: e.message,
    });
    throw e;
  }
}
const renderer = createRenderer();
canvas.addEventListener('webglcontextlost', () => showFailure({
  title: 'The 3D view stopped',
  text: 'The browser closed its connection to the graphics hardware. This can happen when a device runs low on memory. Reload the page to start again.',
}));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping; // done in post.js
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.info.autoReset = false; // count draw calls for the whole frame (all portal passes)
installDistanceOutput(renderer);
installBend(renderer);
installLightGrid();
const MAX_PIXELS = 3.7e6; // about 2560 x 1440: a larger window is drawn at this size and scaled up

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.03, 6000);
const portals = new PortalRenderer(renderer);
const hud = new HUD();
document.body.classList.toggle('shot', DEV.shot);
const audio = new AudioEngine();
const voice = new Voice(audio, hud);
const player = new Player(camera, canvas);
player.touchUI = hud;

let view = { world: null, camera };
const post = new PostFX(renderer, portals, () => view, DEV.quality === 'low' ? 'low' : DEV.quality === 'medium' || matchMedia('(pointer: coarse)').matches ? 'medium' : 'high');

// what is given up, in order, when the graphics hardware can't keep up
const STEPS = [{ scale: 1 }, { scale: 0.8 }, { scale: 0.7, quality: 'medium' }, { scale: 0.6, quality: 'light', depth: 2 }];
let step = 0;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const most = DEV.quality === 'low' ? 1 : Math.min(window.devicePixelRatio, 1.75, Math.sqrt(MAX_PIXELS / (w * h)));
  renderer.setPixelRatio(step ? Math.max(0.5, most * STEPS[step].scale) : most);
  camera.aspect = w / h;
  camera.fov = w / h < 0.8 ? 82 : 70;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  post.setSize(w, h, renderer.getPixelRatio());
}
window.addEventListener('resize', resize);

function stepDown() {
  const { quality, depth } = STEPS[++step];
  if (quality && post.quality !== 'low') post.setQuality(quality);
  if (depth) portals.maxDepth = depth;
  resize();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(r));

async function build() {
  hud.setProgress(0.05);
  await document.fonts.ready.catch(() => {});
  try { await Promise.all(['800 40px "Inter Tight"', '700 20px "JetBrains Mono"'].map((f) => document.fonts.load(f))); } catch (e) { /* offline: fall back */ }
  await frame();

  // ---- the cab ----
  const doors = await loadTexture(doorsUrl); // a picture of every floor, seen through its door
  const [cabRoom] = await Promise.all([loadRoom(cabRoomUrl), loadShaft(doors), loadFinish()]);
  const cabWorld = new World('cab', { movement: 'walk', exposure: 1.0, bounds: 30 });
  const cab = buildCab({ seed: 1 });
  cabWorld.add(cab.root);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const spec = CAB_LIGHT;
  cab.grid = new LightGrid(spec, await loadBytes(cabLightUrl));
  cabWorld.scene.add(cab.grid);
  cab.setLightLevel(1);
  cabWorld.gi = { spec, pictures: { 'cab/room': () => ({ from: spec.from }) } };
  cabWorld.scene.environment = cabRoom(pmrem);
  cabWorld.surface = 'stone';
  cabWorld.bloom = { strength: 0.14, radius: 0.35, threshold: 1.0 }; // the ceiling light is large: more than this fogs the view from the back of the car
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
  hud.setProgress(0.15);
  await frame();

  // ---- floors ----
  const floors = [];
  const ctx = { renderer, audio, camera, pmrem, hud, quality: post.quality };
  const mods = DEV.only ? FLOOR_MODULES.filter((m) => DEV.only.split(',').includes(m.meta.id)) : FLOOR_MODULES;
  const loading = mods.map((m) => m.load?.(ctx)); // all at once: they mostly wait for images to decode
  for (const l of loading) l?.catch(() => {}); // reported below, when the floor is built
  for (let i = 0; i < mods.length; i++) {
    const mod = mods[i];
    hud.setProgress(0.15 + 0.75 * (i / mods.length), `Loading floor ${i + 1} of ${mods.length}`);
    await frame();
    const t0 = performance.now();
    let world;
    try { world = mod.create({ ...ctx, assets: await loading[i] }); } catch (e) { console.error('floor failed', mod.meta.id, e); continue; }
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

  const elevator = new Elevator({ cabWorld, cab, floors, audio, voice, hud, player, post, doors });
  const finale = new Finale({ cabWorld, cab, elevator, player, audio, voice, hud, post, renderer, camera, floors, doors });
  elevator.finale = finale;

  // landing call buttons
  for (const f of floors) {
    if (!f.landing || !f.landing.callHit) continue;
    f.world.addInteractable(f.landing.callHit, { label: 'Call the elevator', onPress: () => elevator.call(f) });
  }

  // checks drive time by hand and look at one floor: they do without
  const warmer = DEV.frozen || DEV.shot ? null : new Warmer({ renderer, post, camera, worlds: floors.map((f) => f.world), car: cabWorld });
  elevator.warmer = warmer;

  return { cabWorld, cab, floors, elevator, finale, warmer };
}

/* ------------------------------------------------------------------ */

let app = null;
let started = false;
const clock = new THREE.Timer();
let time = 0;
let lastWorld = null;
let fpsAcc = 0, fpsN = 0, fps = 60, lowFpsTime = 0;

function worldsToTick(root, depth = 2, out = new Set()) {
  out.add(root);
  if (depth <= 0) return out;
  for (const p of root.portals) if (p.isActive()) worldsToTick(p.link.world, depth - 1, out);
  return out;
}

function onWorldChange(world, from) {
  const f = world.floor;
  if (f) {
    app.elevator.visit(f.id);
    hud.coachDone('walk');
    if (from !== app.cabWorld && from.floor && from.floor !== f) hud.floorCard(f);
  } else if (world === app.cabWorld) hud.coachDone('explore');
  hud.setMode(world.movement);
}

/** Tell the interface where the visitor is and what they can do from here. */
function syncHud() {
  const e = app.elevator;
  const away = player.world !== app.cabWorld;
  const floors = e.directory();
  hud.setState({
    floors,
    seen: floors.filter((f) => f.visited).length,
    current: (away ? player.world.floor : e.current).id,
    away,
    cinema: e.state === 'finale',
    ridingTo: !away && e.riding ? e.target : null,
  });
  hud.coachReady(!away && e.state === 'open');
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
    w.update(dt, time, { player, camera, elevator, isCurrent: w === player.world, time, volumetric: post.q.volume > 0 });
    w.scene.updateMatrixWorld();
    w.renderedThisFrame = false;
  }
  if (player.world !== lastWorld) { lastWorld = player.world; hud.setMode(player.world.movement); }

  // every world keeps its own exposure and grade (see PostFX); bloom belongs to the lens, so it follows the visitor
  const w = player.world;
  Object.assign(post.bloomTarget, finale.bloomOverride || w.bloom || { strength: 0.3, radius: 0.55, threshold: 1.0 });
}

function draw(dt) {
  const hover = started ? player.updateHover() : null;
  hud.setPrompt(hover ? (player.hoverAt ? hover.label : `${hover.label} (E)`) : null, player.hoverAt);
  syncHud();
  app.warmer?.update([player.world, app.elevator.current.world, app.elevator.target?.world].filter(Boolean));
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
  if (!hud.paused) simulate(dt); // the world waits while a dialog is open
  draw(dt);

  // keep the frame rate smooth on weaker graphics hardware
  const nowMs = performance.now();
  fpsAcc += (nowMs - (loop._last || nowMs)) / 1000; loop._last = nowMs; fpsN++;
  if (fpsAcc > 1) {
    fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    if (DEV.shot || DEV.quality || document.hidden) return;
    lowFpsTime = fps < 40 ? lowFpsTime + (fps < 22 ? 2 : 1) : Math.max(0, lowFpsTime - 1);
    if (lowFpsTime >= 4 && step < STEPS.length - 1) { stepDown(); lowFpsTime = 0; }
  }
}

async function main() {
  resize();
  requestAnimationFrame(loop);
  app = await build();
  const { cabWorld, elevator, floors } = app;

  player.onWorldChange = onWorldChange;
  player.onStep = (world, run) => footstep(audio, world, player, run);
  elevator.seat();
  hud.setMode('walk');

  // dev entry points
  if (DEV.floor) {
    const f = floors.find((x) => x.id === DEV.floor);
    if (f) { elevator.linkTo(f); elevator.doorRaw = 1; elevator.state = 'open'; elevator.cab.display.set({ floor: f.label, name: f.name.toUpperCase() }); }
  }
  if (DEV.at) {
    const f = floors.find((x) => x.id === DEV.at);
    if (f) {
      elevator.linkTo(f); elevator.doorRaw = 1; elevator.state = 'open';
      const p = new THREE.Vector3(0, 0, -2.5).applyMatrix4(f.landing.anchor);
      player.setWorld(f.world, p, 0);
    }
  }
  if (DEV.pos) { const [x, y, z] = DEV.pos.split(',').map(Number); player.pos.set(x, y, z); }
  if (DEV.yaw) player.yaw = Number(DEV.yaw);
  if (DEV.pitch) player.pitch = Number(DEV.pitch);

  hud.actions = {
    goTo: (id) => elevator.goTo(id),
    recall: () => hud.cut(() => elevator.recall()),
    skip: () => hud.cut(() => app.finale.skip()),
    reset: () => elevator.resetProgress(),
  };
  onSetting((key) => { if (key === 'sound') audio.setMuted(!settings.sound); });

  hud.setProgress(1);
  const start = async () => {
    started = true;
    player.enabled = true;
    try {
      audio.setMuted(!settings.sound);
      audio.init();
      audio.resume();
      elevator.initAudio();
      app.finale.initAudio();
      await voice.load();
    } catch (e) {
      console.error('audio', e);
      setSetting('captions', true);
      hud.toast('Sound is not available here. Announcements appear as captions.');
    }
    if (!DEV.floor && !DEV.at) setTimeout(() => voice.announce('welcome', elevator), 1200);
    if (DEV.finale) { elevator.revealThirteen(); setTimeout(() => elevator.press('13'), 500); }
  };
  if (DEV.autostart) {
    document.getElementById('start')?.remove();
    hud.begin();
    started = true;
    if (DEV.finale) { elevator.revealThirteen(); elevator.after(0.3, () => elevator.press('13')); }
  } else {
    player.enabled = false; // the world is visible behind the start screen, but not yet in use
    hud.ready(start);
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) audio.resume(); });
  // touch vertical buttons
  const vb = (id, v) => {
    const el = document.getElementById(id);
    el.addEventListener('pointerdown', () => { player.joyVertical = v; });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(type, () => { player.joyVertical = 0; });
  };
  vb('vb-up', 1); vb('vb-down', -1);

  // expose for automated checks
  window.__app = { app, player, renderer, portals, camera, audio, hud, post, get fps() { return fps; } };
}

main().catch((e) => {
  console.error(e);
  showFailure({
    title: 'The elevator did not load',
    text: 'Something stopped while the floors were loading. Reload the page to try again.',
    detail: e.message,
  });
});
