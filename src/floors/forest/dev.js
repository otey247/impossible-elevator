// Dev-only harness (not part of the build): renders a single floor with the real cab, portal
// renderer and post FX, on demand, so screenshots are fast and unaffected by other floors.
// URL: /src/floors/forest/dev.html?floor=forest|polar
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { World } from '../../core/world.js';
import { PortalRenderer, PostFX } from '../../core/renderer.js';
import { AudioEngine } from '../../core/audio.js';
import { buildCab, CAB } from '../../cab/cab.js';
import { Portal, linkPortals } from '../../core/portal.js';
import { createDoorway } from '../../core/doorways.js';

const params = new URLSearchParams(location.search);
const which = params.get('floor') || 'forest';
// pass-through debug params are read by floor modules from location.search
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.03, 6000);
camera.rotation.order = 'YXZ';
const portals = new PortalRenderer(renderer);
const view = { world: null, camera };
const post = new PostFX(renderer, portals, () => view);
post.setSize(window.innerWidth, window.innerHeight, 1);
const audio = new AudioEngine();

async function main() {
  const t0 = performance.now();
  const cabWorld = new World('cab', { movement: 'walk', exposure: 1.0, bounds: 30 });
  const cab = buildCab({ decay: 0, seed: 1 });
  cabWorld.add(cab.root);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
  cabWorld.scene.environment = env;
  cabWorld.scene.environmentIntensity = 0.22;
  const mod = await import(`../${which}.js`);
  const tb = performance.now();
  const world = mod.create({ renderer, audio, camera, pmrem, hud: null, cabEnv: env });
  const buildMs = performance.now() - tb;
  for (const w of [world, cabWorld]) { w.scene.matrixWorldAutoUpdate = false; w.scene.updateMatrixWorld(true); }
  // cab door portal linked to the landing, doors open
  const cabPortal = new Portal(cabWorld, new THREE.Matrix4().makeTranslation(0, CAB.doorH / 2, 0), CAB.doorW, CAB.doorH, { name: 'cab-door' });
  linkPortals(cabPortal, world.landing.portal);
  cab.setDoors(1); world.landing.setDoors(1);
  cab.display.set({ floor: mod.meta.label, name: mod.meta.name.toUpperCase(), dir: 0 });
  // visual stand-in for floor-to-floor doorways (unlinked)
  for (const l of world.links || []) createDoorway(world, l.anchor, { toLabel: l.to, toName: '', ...(l.style || {}) });
  world.scene.updateMatrixWorld(true);
  const sp = cab.lights.spill; sp.color.copy(world.spill); sp.intensity = 2.2 * world.spillIntensity;

  const state = { mode: params.get('view') || 'cab', pos: new THREE.Vector3(0, 1.62, 1.35), yaw: 0, pitch: 0 };
  const setView = (mode, x, y, z, yaw, pitch) => {
    state.mode = mode; state.pos.set(x, y, z); state.yaw = yaw; state.pitch = pitch;
  };
  const render = (t, frames = 1) => {
    for (let i = 0; i < frames; i++) {
      const tt = t + i / 30;
      camera.position.copy(state.pos);
      camera.rotation.set(state.pitch, state.yaw, 0);
      camera.updateMatrixWorld();
      const vw = state.mode === 'cab' ? cabWorld : world;
      for (const w of [world, cabWorld]) { w.update(1 / 30, tt, { player: null, camera, elevator: null, isCurrent: w === vw, time: tt }); w.scene.updateMatrixWorld(); w.renderedThisFrame = false; }
      renderer.toneMappingExposure = vw.exposure;
      const b = vw.bloom || { strength: 0.38, radius: 0.55, threshold: 1.0 };
      Object.assign(post.bloomTarget, b); Object.assign(post.bloom, { strength: b.strength, radius: b.radius, threshold: b.threshold });
      view.world = vw;
      portals.beginFrame();
      renderer.info.autoReset = false; renderer.info.reset();
      post.render(1 / 30, tt);
    }
    return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  };
  const breakdown = () => {
    const rows = [];
    world.scene.traverse((o) => {
      if (!o.isMesh && !o.isPoints) return;
      const g = o.geometry;
      const n = g.index ? g.index.count : g.attributes.position.count;
      const inst = o.isInstancedMesh ? o.count : (g.isInstancedBufferGeometry ? g.instanceCount : 1);
      rows.push({ name: o.name || o.type, tris: Math.round((o.isPoints ? n : n / 3) * inst), inst, shadow: o.castShadow });
    });
    rows.sort((a, b) => b.tris - a.tris);
    return rows;
  };
  window.__dev = { ready: true, breakdown, buildMs, totalMs: performance.now() - t0, setView, render, world, renderer, snap: () => canvas.toDataURL('image/png') };
}
main().catch((e) => { console.error(e); window.__dev = { error: String(e.stack || e) }; });
