import { settings } from '../core/settings.js';
import * as THREE from 'three';
import { World } from '../core/world.js';
import { Portal } from '../core/portal.js';
import { buildCab, CAB } from '../cab/cab.js';
import { bakeStatic } from './abandoned/bake.js';
import { buildDressing, HATCH } from './abandoned/dressing.js';
import { wetFloor, dust, sparks, shaftWalls } from './abandoned/fx.js';
import { distanceOnly } from '../core/post.js';
import { LightGrid, captureEnvironment } from '../core/gi.js';
import { loadBytes } from '../core/assets.js';
import lightUrl from '../assets/abandoned/light.bin?url';
import { abandonedSound } from './abandoned/sound.js';
import { canvas, tex, concreteCanvas } from './abandoned/textures.js';

export const meta = { id: '-3', label: '-3', level: -3, name: 'Decades Later', subtitle: 'The same elevator. Abandoned.', voice: '-3' };

/*
 * The doors open onto this very car, decades on: rotted veneer, a jammed door, a dead display,
 * one dying fluorescent tube, and the emergency hatch hanging open onto a shaft that goes up
 * much further than any building could.
 */
const GRID = { min: [-0.86, 0.08, -2.1], max: [0.86, 2.36, -0.2], res: [7, 8, 8], from: [-0.1, 1.3, -1.1], room: [[-0.95, 0, -2.2], [0.95, 2.45, -0.1]] };

export const load = async () => ({ light: await loadBytes(lightUrl) });

export function create(ctx) {
  const world = new World(meta.id, {
    movement: 'walk',
    exposure: 1.2,
    bounds: 3,
    spill: new THREE.Color(0.55, 0.72, 1.0), spillIntensity: 0.4,
    bloom: { strength: 0.5, radius: 0.5, threshold: 0.95 },
  });
  world.surface = 'stone';
  world.ground = () => 0;
  const scene = world.scene;
  scene.fog = new THREE.FogExp2(0x46566e, 0.03); // only the shaft is deep enough to show it: a cold haze lit from far above

  /* ---------------- the car itself, decayed, facing back at the one you came in ---------------- */
  const cab = buildCab({ decay: 1, seed: 7 });
  cab.root.rotation.y = Math.PI; // door plane at z = 0, interior toward -z
  world.add(cab.root);
  cab.setDoors(0.82);
  cab.display.set({ mode: 'off' });
  cab.display.update(0, 0);
  // lights the decayed car does not use (zero intensity, but they still cost shading)
  for (const l of [cab.lights.key, cab.lights.fill, cab.lights.spill]) { l.parent.remove(l); if (l.target) l.target.parent?.remove(l.target); }
  // the left ceiling flap is replaced by our own, with the escape hatch cut into it
  const flap = cab.ceiling.left.children[0];
  for (const c of [...flap.children]) flap.remove(c);
  // decades of grime on what the decayed builder left bright: the terrazzo and the litter
  cab.mats.floorMat.color.setRGB(0.3, 0.29, 0.27);
  const paperRef = new THREE.Color(0xb8ad94);
  cab.root.traverse((o) => {
    const c = o.isMesh && !o.material.map && o.material.color;
    if (c && Math.abs(c.r - paperRef.r) + Math.abs(c.g - paperRef.g) + Math.abs(c.b - paperRef.b) < 0.003) c.setRGB(0.2, 0.18, 0.14);
  });
  // the graffiti on the cracked mirror is paint, not a sign: light it (so the blackouts swallow it)
  cab.root.traverse((o) => {
    const m = o.isMesh && o.material;
    if (m && m.isMeshBasicMaterial && m.map && m.transparent && o.geometry.parameters && Math.abs(o.geometry.parameters.width - (CAB.W - 0.16)) < 1e-6) {
      o.material = new THREE.MeshStandardMaterial({ map: m.map, transparent: true, depthWrite: false, roughness: 0.55, metalness: 0, color: new THREE.Color(1.6, 1.6, 1.6) });
    }
  });
  // move the fallen tile off the spot where the drips land (lean it on the wall)
  cab.root.traverse((o) => {
    const p = o.geometry && o.geometry.parameters;
    if (o.isMesh && p && p.width === 0.6 && p.height === 0.02 && p.depth === 0.5) { o.position.set(-0.78, 0.27, 0.62); o.rotation.set(0.1, 0.15, -1.18); }
  });

  // panel: one shared ring and cap material (so they bake together), labels on one atlas
  const panel = cab.panel;
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.55, 0.25), emissiveIntensity: 0, roughness: 1 });
  const capMat = new THREE.MeshPhysicalMaterial({ color: 0x6b665d, metalness: 1, roughness: 0.7 });
  {
    const ids = Object.keys(panel.buttons);
    const N = 4, S = 256, atlas = canvas(N * S, N * S), actx = atlas.getContext('2d');
    ids.forEach((id, i) => {
      const b = panel.buttons[id];
      b.ring.material = ringMat; b.cap.material = capMat;
      const img = b.label.material.map && b.label.material.map.image;
      const col = i % N, row = Math.floor(i / N);
      if (img) actx.drawImage(img, col * S, row * S, S, S);
      const g = b.label.geometry.clone();
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (col + uv.getX(k)) / N, (N - 1 - row + uv.getY(k)) / N);
      b.label.geometry = g;
    });
    const at = tex(atlas);
    const labelMat = new THREE.MeshStandardMaterial({ map: at, transparent: true, depthWrite: false, color: 0x2a2723, emissive: new THREE.Color(1.0, 0.82, 0.6), emissiveMap: at, emissiveIntensity: 0, roughness: 0.6 });
    for (const id of ids) panel.buttons[id].label.material = labelMat;
  }

  /* ---------------- extra decay, the hatch, the shaft ---------------- */
  const dress = buildDressing(world, cab);
  const conc = tex(concreteCanvas(), { repeat: [1, 1] });
  const shaft = shaftWalls({ x0: -1.3, x1: 1.3, z0: -2.6, z1: 0.35, y0: 2.52, y1: 170, map: conc });
  world.add(shaft.mesh);
  // the impossibly distant lamp at the top of the hoistway
  const farLamp = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex(), color: new THREE.Color(1.0, 1.15, 1.45), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  farLamp.position.set(0.25, 168, -1.25); farLamp.rotation.x = Math.PI / 2; farLamp.scale.setScalar(16);
  world.add(farLamp);

  // the terrazzo gives way to a drowned floor
  cab.root.traverse((o) => { if (o.material === cab.mats.floorMat) o.visible = false; });

  // bake the whole car (and its leftover dressing) down to a few draw calls
  const keep = new Set([cab.tube]);
  bakeStatic(cab.root, { keep });

  /* ---------------- lights ---------------- */
  const tubeLight = cab.lights.tubeLight;
  tubeLight.color.set(0xbfdcff); tubeLight.distance = 6; tubeLight.decay = 2;
  const tubeMat = cab.tube.material;
  // cold light falling down the shaft through the hatch
  // (a narrow cone through the hatch, matching the god-ray's slant of (0.05, -1, 0.12))
  const shaftLight = new THREE.SpotLight(new THREE.Color(0.62, 0.76, 1.0), 160, 0, 0.045, 0.7, 2);
  shaftLight.position.set(HATCH.cx - 0.05 * 7.55, 10, HATCH.cz - 0.12 * 7.55);
  shaftLight.target.position.set(HATCH.cx + 0.05 * 2.45, 0, HATCH.cz + 0.12 * 2.45);
  scene.add(shaftLight, shaftLight.target);
  // warm spill from the other car, through the jammed doors, only while the landing is open
  const doorSpill = new THREE.SpotLight(new THREE.Color(1.0, 0.76, 0.5), 0, 6, 0.46, 0.9, 1.6);
  doorSpill.position.set(0, 1.95, 0.9);
  doorSpill.target.position.set(0, 0.2, -1.8);
  scene.add(doorSpill, doorSpill.target);
  shaftLight.castShadow = true; // the vines and the hatch cut it up
  shaftLight.shadow.mapSize.set(1024, 1024);
  shaftLight.shadow.camera.near = 4; shaftLight.shadow.camera.far = 11;
  shaftLight.shadow.bias = -0.0008; shaftLight.shadow.radius = 3;
  shaftLight.shadow.autoUpdate = false; shaftLight.shadow.needsUpdate = true;

  /* ---------------- fx ---------------- */
  const drop = { pos: new THREE.Vector3(HATCH.x0 + 0.035, 2.428, HATCH.cz + 0.05) };
  const floor = wetFloor({ map: cab.mats.floorMat.map, drip: drop.pos, x: [-0.95, 0.95], z: [-2.2, -0.12] });
  world.add(floor.mesh);
  {
    // the water shows the car upside down: a doorway onto itself, seen where the floor is wet
    const under = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, -0.002, -1.16);
    const mirror = new Portal(world, under, 1.9, 2.08, { name: 'puddles', mirror: true, traversable: false, maxDepth: ctx.quality === 'low' ? 1 : 2 });
    mirror.link = mirror;
    const surface = distanceOnly(floor.mesh.geometry);
    surface.renderOrder = floor.mesh.renderOrder + 0.5;
    world.add(surface);
  }
  const motes = dust({ count: 650, box: new THREE.Box3(new THREE.Vector3(-0.9, 0.05, -2.15), new THREE.Vector3(0.9, 2.4, -0.2)), beam: new THREE.Vector3(HATCH.cx, 0, HATCH.cz) });
  motes.uniforms.uTube.value.copy(dress.tubeCenter);
  world.add(motes.points);
  const spk = sparks(48);
  world.add(spk.points);
  // the water drop itself
  const dropMesh = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), new THREE.MeshStandardMaterial({ color: 0x9fb8c8, roughness: 0.05, metalness: 0.2, emissive: new THREE.Color(0.25, 0.32, 0.4), envMapIntensity: 2 }));
  dropMesh.position.copy(drop.pos);
  world.add(dropMesh);

  /* ---------------- bounced light and the air ---------------- */
  const grid = new LightGrid(GRID, ctx.assets.light);
  scene.add(grid);
  world.gi = { spec: GRID, prepare() { for (const o of [motes.points, spk.points, farLamp]) o.visible = false; tubeLight.castShadow = true; tubeLight.shadow.bias = -0.002; tubeLight.shadow.camera.near = 0.08; tubeLight.intensity = 2.4; tubeMat.emissiveIntensity = 3.4; } };
  tubeLight.intensity = 2.4;
  scene.environment = captureEnvironment(ctx.renderer, ctx.pmrem, scene, GRID.from, { hide: [motes.points, spk.points] });
  world.volume = {
    far: 12, steps: 26,
    uniforms: {
      uTime: { value: 0 }, uTubeK: { value: 1 }, uDoorK: { value: 0 }, uTubeA: { value: dress.tubeA }, uTubeB: { value: dress.tubeB },
      uHatch: { value: new THREE.Vector4(HATCH.cx, HATCH.cz, (HATCH.x1 - HATCH.x0) / 2, (HATCH.z1 - HATCH.z0) / 2) },
    },
    glsl: /* glsl */`
      uniform float uTime, uTubeK, uDoorK; uniform vec3 uTubeA, uTubeB; uniform vec4 uHatch;
      float curl(vec3 p) { return 0.6 + 0.4 * sin(p.x * 7.0 + 2.1 * sin(p.y * 2.3 + uTime * 0.21)) * sin(p.z * 6.0 - uTime * 0.13 + 1.7 * sin(p.y * 3.1 - p.x * 2.0)); }
      vec4 volumeAt(vec3 p, vec3 dir) {
        float d = 0.026 * curl(p), drop = 2.45 - p.y;
        vec2 q = abs(p.xz - uHatch.xy - vec2(0.05, 0.12) * drop) / (uHatch.zw * (1.0 + 0.10 * max(drop, 0.0)));
        vec3 l = vec3(0.50, 0.70, 1.05) * smoothstep(1.14, 0.78, max(q.x, q.y)) * (drop > 0.0 ? 4.2 : 1.6);
        vec3 ab = uTubeB - uTubeA, v = p - uTubeA - ab * clamp(dot(p - uTubeA, ab) / dot(ab, ab), 0.0, 1.0);
        if (drop > 0.0) l += vec3(0.70, 0.88, 1.0) * uTubeK * 0.22 / (dot(v, v) + 0.03);
        l += vec3(1.0, 0.66, 0.36) * uDoorK * 0.7 * smoothstep(0.62, 0.2, abs(p.x) - p.z * -0.12) * smoothstep(-2.1, 0.0, p.z) * smoothstep(2.15, 1.6, p.y);
        return vec4(l * d, d * 0.5);
      }`,
  };
  world.grade = { contrast: 1.06, saturation: 1.08, shadows: new THREE.Color(0.92, 1.0, 1.1), highlights: new THREE.Color(1.0, 1.0, 1.0), aoRadius: 0.5 };

  /* ---------------- the landing (no gate here: the doorway is the car's own) ---------------- */
  const pm = new THREE.Matrix4().makeTranslation(0, CAB.doorH / 2, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
  const lgroup = new THREE.Group(); lgroup.name = 'landing';
  world.add(lgroup);
  const landing = {
    group: lgroup, doors: [], label: meta.label, anchor: new THREE.Matrix4(), open: 0, portal: null, callHit: null,
    setDoors(t) { landing.open = t; },
    setLantern() {},
    update() {},
    pressCall() {},
  };
  landing.portal = new Portal(world, pm, CAB.doorW, CAB.doorH, { name: 'landing--3', enabled: () => landing.open > 0.001 });
  world.landing = landing;

  /* ---------------- colliders: the car's walls, the jammed leaves ---------------- */
  const box = (x, y, z, sx, sy, sz) => world.addBox(new THREE.Matrix4().makeTranslation(x, y, z), new THREE.Vector3(sx, sy, sz));
  for (const s of [-1, 1]) {
    box(s * 1.2, 1.2, -1.1, 0.5, 2.4, 2.8);                 // side walls (inner face at |x| = 0.95)
    box(s * 0.7, 1.2, -0.06, 0.5, 2.4, 0.14);               // front wall sections beside the opening
    box(s * 0.591, 1.05, -0.06, 0.462, 2.1, 0.06);          // jammed door leaves (gap |x| < 0.36)
  }
  box(0, 1.2, -2.7, 2.4, 2.4, 1.0);                         // back wall (deep, so a spawn behind it is pushed inside)
  // the fallen panel propped against the left wall and the rubble heap
  box(-0.75, 0.3, -1.85, 0.3, 0.6, 0.62);

  /* ---------------- dead buttons ---------------- */
  const snd = abandonedSound(world, {
    tube: dress.tubeCenter, hatch: new THREE.Vector3(HATCH.cx, 0, HATCH.cz), puddle: new THREE.Vector3(drop.pos.x, 0.02, drop.pos.z), panel: new THREE.Vector3(-0.7, 1.22, -0.14),
  });
  const tmp = new THREE.Vector3();
  let zapT = 0, forceStutter = 0;
  for (const id of Object.keys(panel.buttons)) {
    const b = panel.buttons[id];
    world.addInteractable(b.hit, {
      label: 'This button no longer works',
      onPress: () => {
        b.hit.getWorldPosition(tmp);
        spk.emit(tmp, new THREE.Vector3(0, 0.2, -1), 16 + Math.floor(Math.random() * 10));
        snd.zap && snd.ready && snd.zap();
        zapT = 0.45;
        forceStutter = 1;
      },
    });
  }

  /* ---------------- animation: the dying tube drives everything ---------------- */
  // flicker state machine: on (with micro flutter) -> stutter -> blackout -> re-strike -> on
  const F = { mode: 'on', t: 0, dur: 4, k: 1, last: 1 };
  const nextMode = () => {
    const r = Math.random();
    if (F.mode === 'on') { F.mode = r < 0.55 ? 'stutter' : r < 0.85 ? 'dip' : 'off'; F.dur = F.mode === 'off' ? 1.2 + Math.random() * 3.5 : F.mode === 'stutter' ? 0.4 + Math.random() * 1.6 : 0.15 + Math.random() * 0.3; }
    else if (F.mode === 'off') { F.mode = 'strike'; F.dur = 0.5 + Math.random() * 0.9; }
    else { F.mode = 'on'; F.dur = 2.5 + Math.random() * 7; }
    F.t = 0;
  };
  world.flicker = F; // (dev hook: lets a screenshot pin the tube on or off)
  let dropT = 0, dropPhase = 'grow', dropNext = 1.5, dropV = 0;
  const glowBase = new THREE.Color(0.8, 0.92, 1.0);

  world.onUpdate((dt, t, info) => {
    /* flicker: each level is held for a moment, which keeps it under three flashes a second */
    const slot = Math.floor(t / 0.18);
    const step = slot !== F.slot;
    F.slot = slot;
    if (forceStutter) { F.mode = 'stutter'; F.t = 0; F.dur = 0.6 + Math.random() * 0.6; forceStutter = 0; }
    F.t += dt;
    if (F.t > F.dur) nextMode();
    let k;
    switch (F.mode) {
      case 'on': k = 0.92 + 0.08 * Math.sin(t * 31) * Math.sin(t * 7.3); break;
      case 'dip': k = 0.35; break;
      case 'stutter': k = !step ? F.last : F.last > 0.5 ? (Math.random() < 0.7 ? 0.05 : 0.9) : 0.7 + Math.random() * 0.3; break;
      case 'off': k = 0.0; break;
      default: { const p = F.t / F.dur; k = !step ? F.last : F.last > 0.5 && Math.random() > p ? 0.02 : 0.6 + p * 0.4; }
    }
    if (settings.calm) k = 0.9;
    if (Math.abs(k - F.last) > 0.5 && snd.ready) snd.tick(Math.abs(k - F.last));
    F.last = k;
    F.k += (k - F.k) * Math.min(1, dt * 40);
    const kk = Math.max(0, F.k);
    tubeMat.emissiveIntensity = 0.08 + kk * 3.4;
    tubeMat.emissive.copy(glowBase).lerp(new THREE.Color(1.0, 0.55, 0.3), 1 - Math.min(1, kk * 4)); // the electrodes glow orange when it dies
    tubeLight.intensity = kk * 2.4;
    grid.level = 0.42 + kk * 0.58; // the shaft light never fails
    world.volume.uniforms.uTubeK.value = kk;
    world.volume.uniforms.uTime.value = t;
    world.spillIntensity = 0.12 + kk * 0.38;
    snd.setTube(kk);

    /* the other car's warm light, through the jammed doors */
    doorSpill.intensity = landing.open * 2.6;
    motes.uniforms.uDoorK.value = landing.open;
    world.volume.uniforms.uDoorK.value = landing.open;

    /* shaders */
    floor.uniforms.uTime.value = t;
    motes.uniforms.uTime.value = t; motes.uniforms.uK.value = kk;
    shaft.uniforms.uK.value = kk;
    if (info.camera) {
      const s = (ctx.renderer.domElement.height / 2) / Math.tan(THREE.MathUtils.degToRad(info.camera.fov / 2));
      motes.uniforms.uScale.value = s; spk.uniforms.uScale.value = s;
    }
    farLamp.material.opacity = 0.85 + Math.sin(t * 0.4) * 0.1;

    /* a drop swells at the hatch rim, lets go, and lands in the puddle */
    dropT += dt;
    if (dropPhase === 'grow') {
      const s = Math.min(1, dropT / dropNext);
      dropMesh.scale.set(0.4 + s * 0.8, 0.4 + s * 1.3, 0.4 + s * 0.8);
      dropMesh.position.copy(drop.pos).y -= s * 0.006;
      if (dropT > dropNext) { dropPhase = 'fall'; dropT = 0; dropV = 0; }
    } else if (dropPhase === 'fall') {
      dropV += 9.8 * dt;
      dropMesh.position.y -= dropV * dt;
      dropMesh.scale.set(0.8, 2.6, 0.8);
      if (dropMesh.position.y < 0.01) {
        dropPhase = 'grow'; dropT = 0; dropNext = 1.2 + Math.random() * 2.6;
        dropMesh.position.copy(drop.pos);
        floor.drip(t);
        if (snd.ready) snd.drip();
      }
    }

    /* sparks + the panel's death rattle */
    spk.update(dt);
    if (zapT > 0) { zapT -= dt; ringMat.emissiveIntensity = Math.random() < 0.5 ? Math.random() * 1.6 * (zapT / 0.45) : 0; }
    else ringMat.emissiveIntensity = 0;
  });

  ctx.audio.registerWorld(world, { reverb: { seconds: 0.9, decay: 3.5, wet: 0.22, tone: 3000 }, setup: snd.setup });
  return world;
}

function glowTex() {
  const s = 128, c = canvas(s, s), x = c.getContext('2d');
  const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.04, 'rgba(255,255,255,0.7)'); g.addColorStop(0.14, 'rgba(255,255,255,0.16)'); g.addColorStop(0.45, 'rgba(255,255,255,0.03)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
  return tex(c);
}
