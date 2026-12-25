import { settings } from '../core/settings.js';
import * as THREE from 'three';
import { World } from '../core/world.js';
import { Portal } from '../core/portal.js';
import { CAB, CAB_LIGHT } from '../cab/cab.js';
import { distanceOnly } from '../core/post.js';
import { loadRoom } from '../core/room.js';
import roomNewUrl from '../assets/abandoned/room_new.webp?url';
import roomOldUrl from '../assets/abandoned/room_old.webp?url';
import { loadBytes, loadTexture } from '../core/assets.js';
import { Moment, ease } from '../core/moment.js';
import { buildCar } from './abandoned/car.js';
import { buildMirror } from './abandoned/mirror.js';
import { buildSheets } from './abandoned/sheets.js';
import { buildGrowth } from './abandoned/growth.js';
import { buildDressing } from './abandoned/dressing.js';
import { wetFloor, dust, sparks, shaftWalls, drops, DRIP } from './abandoned/fx.js';
import { U, HATCH, REACH, channels } from './abandoned/age.js';
import { GRID, LAMPS, MixedGrid } from './abandoned/light.js';
import { abandonedSound } from './abandoned/sound.js';
import { canvas, tex, concreteCanvas } from './abandoned/textures.js';
import pieces from '../assets/abandoned/mirror.json';
import lightUrl from '../assets/abandoned/light.bin?url';
import cabLightUrl from '../assets/cab/light.bin?url';
import wallsUrl from '../assets/abandoned/walls.webp?url';
import grimeUrl from '../assets/abandoned/grime.webp?url';
import mirrorUrl from '../assets/abandoned/mirror.webp?url';
import leavesUrl from '../assets/abandoned/leaves.webp?url';

export const meta = { id: '-3', label: '-3', level: -3, name: 'Decades Later', subtitle: 'The same elevator. Abandoned.', voice: '-3' };

/*
 * The doors open onto this very car, decades on: veneer curling off the walls, a broken mirror with a question painted
 * on it, one dying tube, and the escape hatch hanging open onto a shaft that goes up much further than any building
 * could. Then time turns round: a warm front crosses the car and everything behind it is new. For a few seconds the
 * visitor looks at the car they came in, and sees who wrote the question. The years come back all at once.
 */

export const load = async () => {
  const picture = async (url) => (await loadTexture(url, { mips: false })).image;
  const [roomNew, roomOld, light, cabLight, walls, grime, mirror, leaves] = await Promise.all([loadRoom(roomNewUrl), loadRoom(roomOldUrl), loadBytes(lightUrl), loadBytes(cabLightUrl), picture(wallsUrl), picture(grimeUrl), picture(mirrorUrl), loadTexture(leavesUrl)]);
  return { roomNew, roomOld, light, cabLight, walls, grime, mirror, leaves };
};

/* ---------------- the timetable of the moment, in seconds ---------------- */
const T = { stir: 3, turned: 10.6, breath: 12.6, write: 15, written: 20.6, tick: [21.6, 22.7], break: 23.6, over: 36 };
const SLOW = 1.75; // front A creeps at first, then rushes
const frontA = (t) => (t < T.stir ? -0.5 + 0.62 * ease(0.4, T.stir, t) : 0.12 + (REACH + 0.1) * Math.pow(Math.min(1, (t - T.stir) / (T.turned - T.stir)), SLOW));
const reachedA = (d) => T.stir + (T.turned - T.stir) * Math.pow(Math.max(0, d) / (REACH + 0.1), 1 / SLOW); // when it gets that far
const heals = (shard) => reachedA(shard.away) + 0.1;
const frontB = (t, calm) => (t < T.break ? -1 : (REACH + 0.2) * Math.pow(Math.min(1, (t - T.break) / (calm ? 5 : 3)), 0.85));

/** Speed of the car's own clock: it slows, stops, runs backward, and is wound forward again when the years return. */
const speed = (t) => 1 - ease(0.2, 1.6, t) - 3.2 * ease(2.2, 6, t) * (1 - ease(8.5, 11, t)) + 0.5 * ease(10, 12, t) * (1 - ease(23, 24, t)) + 4 * ease(23.6, 24.4, t) * (1 - ease(26, 30, t)) + ease(23.6, 30, t);
const CLOCK = [0];
for (let i = 0; i < T.over * 20; i++) CLOCK.push(CLOCK[i] + speed((i + 0.5) / 20) / 20);
const clockAt = (t) => { const f = Math.min(Math.max(t, 0) * 20, CLOCK.length - 1.001), i = Math.floor(f); return CLOCK[i] + (CLOCK[i + 1] - CLOCK[i]) * (f - i); };

export function create(ctx) {
  const world = new World(meta.id, {
    movement: 'walk', exposure: 1.2, bounds: 3,
    spill: new THREE.Color(0.55, 0.72, 1.0), spillIntensity: 0.4,
    bloom: { strength: 0.4, radius: 0.5, threshold: 0.95 },
  });
  world.surface = 'stone';
  world.ground = () => 0;
  const { scene } = world, { assets, quality } = ctx, few = quality !== 'high';
  scene.fog = new THREE.FogExp2(0x46566e, 0.03); // only the shaft is deep enough to show it: a cold haze lit from far above

  U.tWalls.value = channels(assets.walls, [[0, 0, 1024, 1024], [0, 1024, 1024, 1024]], 1024, 1024, { repeat: 'x' });
  U.tGrime.value = channels(assets.grime, [[0, 0, 512, 512], [512, 0, 512, 512], [0, 512, 512, 512], [512, 512, 512, 512]], 512, 512, { repeat: true });

  /* ---------------- the car, what became of it, and the shaft ---------------- */
  const car = buildCar(world), { cab, lamp, fill, bright } = car;
  cab.display.set({ mode: 'off' });
  cab.display.update(0, 0);
  const JAM = 0.9;
  cab.setDoors(JAM);
  buildSheets(world, car.woodMesh);
  // the mirror is not drawn again inside the puddles: the renderer goes through a world's portals in order
  // (mirror, puddles, landing), so whatever the puddles draw is drawn between their turn and the landing's
  let inPuddle = false;
  const mirror = buildMirror(world, { glass: car.glass, sheet: assets.mirror, pieces, portalDepth: quality === 'low' ? 1 : 2, enabled: () => !inPuddle });
  const dress = buildDressing(world);
  const plants = buildGrowth(world, { leaves: assets.leaves, few });
  const shaft = shaftWalls({ x0: -1.3, x1: 1.3, z0: -2.6, z1: 0.35, y0: 2.52, y1: 170, map: tex(concreteCanvas(), { repeat: [1, 1] }) });
  world.add(shaft.mesh);
  // the impossibly distant lamp at the top of the hoistway
  const farLamp = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex(), color: new THREE.Color(1.0, 1.15, 1.45), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  farLamp.position.set(0.25, 168, -1.25); farLamp.rotation.x = Math.PI / 2; farLamp.scale.setScalar(16);
  world.add(farLamp);

  /* ---------------- water, dust, sparks ---------------- */
  const drip = new THREE.Vector3(HATCH.x0 + 0.035, 2.428, HATCH.cz + 0.05);
  const floor = wetFloor({ geometry: car.floor, material: car.floorMat, drip });
  world.add(floor.mesh);
  let eye = null; // the visitor's own camera
  if (quality !== 'low') {
    // the water shows the car upside down: a doorway onto itself, seen where the floor is wet
    const under = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, -0.002, -1.16);
    const pool = new Portal(world, under, 1.9, 2.08, { name: 'puddles', mirror: true, traversable: false, maxDepth: 1, enabled: () => (inPuddle = floor.uniforms.uWet.value > 0.04) });
    pool.link = pool;
    const surface = distanceOnly(floor.mesh.geometry);
    surface.renderOrder = floor.mesh.renderOrder + 0.5;
    world.add(surface);
    // seen in the mirror or from the other car, the water makes do with the environment map
    floor.mesh.onBeforeRender = (r, sc, camera) => { floor.uniforms.uMirror.value = camera === eye ? 1 : 0; };
  }
  const motes = dust({ count: few ? 420 : 700, box: new THREE.Box3(new THREE.Vector3(-0.9, 0.05, -2.15), new THREE.Vector3(0.9, 2.4, -0.2)), beam: new THREE.Vector3(HATCH.cx, 0, HATCH.cz) });
  motes.uniforms.uTube.value.copy(dress.tubeCentre);
  const spk = sparks(48), beads = drops({ count: few ? 150 : 260, from: drip, to: HATCH });
  const dropMesh = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), new THREE.MeshStandardMaterial({ color: 0x9fb8c8, roughness: 0.05, metalness: 0.2, emissive: new THREE.Color(0.25, 0.32, 0.4), envMapIntensity: 2 }));
  dropMesh.position.copy(drip);
  world.add(motes.points, spk.points, beads.points, dropMesh);

  /* ---------------- lights: four, always; only their strength changes ---------------- */
  const tubeAt = dress.tubeCentre.clone().add(new THREE.Vector3(0.02, -0.06, 0)), lampAt = new THREE.Vector3(-bright.at.x, bright.at.y, -bright.at.z);
  scene.add(lamp, fill); // out of the car's turned frame
  fill.position.set(-fill.position.x, fill.position.y, -fill.position.z);
  const TUBE = new THREE.Color(0.62, 0.80, 1.0), tubeMat = dress.tubeMat;
  // cold light falling down the shaft (a narrow cone through the hatch, matching the beam's slant of (0.05, -1, 0.12))
  const shaftLight = new THREE.SpotLight(new THREE.Color(0.66, 0.80, 1.0), 0, 0, 0.045, 0.7, 2);
  shaftLight.position.set(HATCH.cx - 0.05 * 7.55, 10, HATCH.cz - 0.12 * 7.55);
  shaftLight.target.position.set(HATCH.cx + 0.05 * 2.45, 0, HATCH.cz + 0.12 * 2.45);
  shaftLight.castShadow = true; // the vines and the hatch cut it up
  shaftLight.shadow.mapSize.set(1024, 1024);
  shaftLight.shadow.camera.near = 4; shaftLight.shadow.camera.far = 11;
  shaftLight.shadow.bias = -0.0008; shaftLight.shadow.radius = 3;
  shaftLight.shadow.autoUpdate = false; shaftLight.shadow.needsUpdate = true;
  // warm light from the good car, through the jammed doors, while they are open
  const doorSpill = new THREE.SpotLight(new THREE.Color(1.0, 0.74, 0.46), 0, 7, 0.52, 0.85, 1.5);
  doorSpill.position.set(0, 1.95, 0.9);
  doorSpill.target.position.set(0, 0.55, -2.0);
  scene.add(shaftLight, shaftLight.target, doorSpill, doorSpill.target);
  const FULL = { shaft: 260, tube: 2.6, door: 7 };

  /* ---------------- the air ---------------- */
  world.volume = {
    far: 12, steps: 26, light: shaftLight,
    uniforms: {
      uFrontA: U.uFrontA, uGlow: U.uGlow, uTau: U.uTau,
      uTubeK: { value: 1 }, uDoorK: { value: 0 }, uShaftK: { value: 1 }, uThick: { value: 1 }, uTubeA: { value: dress.tubeA }, uTubeB: { value: dress.tubeB },
      uBeam: { value: new THREE.Vector4(HATCH.cx, HATCH.cz, (HATCH.x1 - HATCH.x0) / 2, (HATCH.z1 - HATCH.z0) / 2) },
    },
    glsl: /* glsl */`
      uniform float uTau, uTubeK, uDoorK, uShaftK, uThick, uGlow; uniform vec3 uTubeA, uTubeB; uniform vec4 uBeam, uFrontA;
      float curl(vec3 p) { return 0.6 + 0.4 * sin(p.x * 7.0 + 2.1 * sin(p.y * 2.3 + uTau * 0.21)) * sin(p.z * 6.0 - uTau * 0.13 + 1.7 * sin(p.y * 3.1 - p.x * 2.0)); }
      vec4 volumeAt(vec3 p, vec3 dir) {
        float c = curl(p), d = 0.026 * c * uThick, drop = 2.45 - p.y;
        vec2 q = abs(p.xz - uBeam.xy - vec2(0.05, 0.12) * drop) / (uBeam.zw * (1.0 + 0.10 * max(drop, 0.0)));
        float beam = smoothstep(1.14, 0.78, max(q.x, q.y)) * uShaftK;
        vec3 l = vec3(0.56, 0.72, 0.98) * beam * (drop > 0.0 ? 4.6 * (0.12 + 0.88 * sunVisible(p)) * (0.55 + 0.45 * smoothstep(0.0, 2.2, p.y)) : 1.4);
        vec3 ab = uTubeB - uTubeA, v = p - uTubeA - ab * clamp(dot(p - uTubeA, ab) / dot(ab, ab), 0.0, 1.0);
        if (drop > 0.0) l += vec3(0.70, 0.88, 1.0) * uTubeK * 0.22 / (dot(v, v) + 0.03);
        l += vec3(1.0, 0.62, 0.30) * uDoorK * 1.1 * smoothstep(0.62, 0.2, abs(p.x) - p.z * -0.12) * smoothstep(-2.1, 0.0, p.z) * smoothstep(2.15, 1.6, p.y);
        // front A lights the dust it passes through
        float a = uFrontA.w - distance(p, uFrontA.xyz) + c * 0.25;
        vec3 ember = vec3(1.0, 0.46, 0.14) * uGlow * exp(-abs(a) * 9.0) * (drop > 0.0 ? 0.13 : 0.0);
        return vec4(l * d + ember, d * 0.5 + 1e-5);
      }`,
  };
  const OLD = { exposure: 1.2, contrast: 1.06, saturation: 1.05, shadows: new THREE.Color(0.93, 1.0, 1.08), aoRadius: 0.5, bloom: 0.42, bloomRadius: 0.5 };
  world.grade = { contrast: 1, saturation: 1, shadows: new THREE.Color(), highlights: new THREE.Color(1, 1, 1), aoRadius: 0.5 };
  const WARM = new THREE.Color(1.0, 0.80, 0.55), COLD = world.spill.clone(), WHITE = new THREE.Color(1, 1, 1);

  /* ---------------- setting the light ---------------- */
  const grid = new MixedGrid(assets.light, { bytes: assets.cabLight, spec: CAB_LIGHT });
  scene.add(grid);
  /** old: strength of the dying tube; shaft: of the hatch; door: of the good car; good: of the lamps as new. */
  function light(old, shaftK, door, good, air = 0) {
    const m = good / (good + old + 1e-4);
    lamp.intensity = old * FULL.tube + good * bright.lamp;
    lamp.position.lerpVectors(tubeAt, lampAt, m); lamp.color.lerpColors(TUBE, bright.color, m);
    fill.intensity = good * bright.fill;
    shaftLight.intensity = shaftK * FULL.shaft; doorSpill.intensity = door * FULL.door * (1 - good);
    tubeMat.emissiveIntensity = 0.05 + old * 4.2;
    tubeMat.emissive.setRGB(1.0, 0.55, 0.30).lerp(TUBE, Math.min(1, old * 3)); // the electrodes glow orange when it dies
    grid.mix([shaftK, old, door], good, U.uGlow.value * 0.9);
    const v = world.volume.uniforms;
    v.uTubeK.value = old; v.uShaftK.value = shaftK; v.uDoorK.value = door; v.uThick.value = 1 - 0.97 * good + 0.7 * air;
    motes.uniforms.uK.value = old; motes.uniforms.uBeamK.value = shaftK; motes.uniforms.uDoorK.value = door * 0.8;
    shaft.uniforms.uK.value = old;
    plants.uniforms.uBeam.value = beads.uniforms.uBeam.value = shaftK; plants.uniforms.uDoor.value = door;
    dropMesh.material.emissive.setRGB(0.25, 0.32, 0.4).multiplyScalar(shaftK);
    const g = world.grade, k = THREE.MathUtils.smoothstep(good, 0, 1), mix = THREE.MathUtils.lerp;
    world.exposure = mix(OLD.exposure, 1, k);
    g.contrast = mix(OLD.contrast, 1, k); g.saturation = mix(OLD.saturation, 1, k); g.shadows.lerpColors(OLD.shadows, WHITE, k); g.aoRadius = mix(OLD.aoRadius, 0.9, k);
    world.bloom.strength = mix(OLD.bloom, 0.14, k); world.bloom.radius = mix(OLD.bloomRadius, 0.35, k); world.bloom.threshold = mix(0.95, 1, k);
    world.spill.lerpColors(COLD, WARM, m); world.spillIntensity = 0.12 + old * 0.35 + good * 0.55 + U.uGlow.value * 0.25;
  }
  /** Everything as new, or as old as it gets, without a front in sight. */
  function wholly(young) {
    U.uFrontA.value.w = young ? REACH + 1 : -1; U.uFrontB.value.w = -1; U.uGlow.value = 0; U.uPower.value = 1;
    light(young ? 0 : 1, young ? 0 : 1, 0, young ? 1 : 0);
  }
  const unseen = [motes.points, spk.points, beads.points, dropMesh, plants.leaves];
  world.gi = {
    spec: GRID, lamps: LAMPS,
    /** Before baking: leave one lamp on (see scripts/bake/abandoned/light.mjs). */
    prepare() {
      const only = world.gi.only ?? 'shaft';
      wholly(false);
      light(only === 'tube' ? 1 : 0, only === 'shaft' ? 1 : 0, only === 'door' ? 1 : 0, 0);
      if (only !== 'tube') tubeMat.emissiveIntensity = 0;
      for (const o of [motes.points, spk.points, beads.points, dropMesh, farLamp]) o.visible = false;
      shaft.mesh.visible = only === 'shaft';
      lamp.castShadow = doorSpill.castShadow = true; lamp.shadow.bias = doorSpill.shadow.bias = -0.002; lamp.shadow.camera.near = 0.09;
      Object.assign(car.slab.material, { metalness: 0, roughness: 1 }); car.slab.material.color.setScalar(0.4);
    },
  };
  /* What metal and glass reflect, in both ages. */
  const pose = (young) => () => { cab.setDoors(young ? 0 : JAM); wholly(young); plants.uniforms.uGrow.value = young ? -1 : plants.full; mirror.pose(young ? 12 : -1, () => 0, 99); return { from: GRID.from, hide: unseen, width: young ? 1024 : 512 }; };
  world.gi.pictures = { 'abandoned/room_new': pose(true), 'abandoned/room_old': pose(false) };
  const env = { young: ctx.assets.roomNew(ctx.pmrem), old: ctx.assets.roomOld(ctx.pmrem) };
  scene.environment = env.old;

  /* ---------------- the landing (no gate here: the doorway is the car's own) ---------------- */
  const lgroup = new THREE.Group(); lgroup.name = 'landing';
  world.add(lgroup);
  const landing = {
    group: lgroup, doors: [], label: meta.label, anchor: new THREE.Matrix4(), open: 0, portal: null, callHit: null,
    setDoors(t) { landing.open = t; }, setLantern() {}, update() {}, pressCall() {},
  };
  landing.portal = new Portal(world, new THREE.Matrix4().makeTranslation(0, CAB.doorH / 2, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI)), CAB.doorW, CAB.doorH, { name: 'landing--3', enabled: () => { inPuddle = false; return landing.open > 0.001; } });
  world.landing = landing;

  /* ---------------- colliders: the car's walls, the jammed leaves ---------------- */
  const box = (x, y, z, sx, sy, sz) => world.addBox(new THREE.Matrix4().makeTranslation(x, y, z), new THREE.Vector3(sx, sy, sz));
  for (const s of [-1, 1]) {
    box(s * 1.2, 1.2, -1.1, 0.5, 2.4, 2.8);                 // side walls (inner face at |x| = 0.95)
    box(s * 0.7, 1.2, -0.06, 0.5, 2.4, 0.14);               // front wall sections beside the opening
    box(s * 0.636, 1.05, -0.06, 0.462, 2.1, 0.06);          // jammed door leaves (gap |x| < 0.405)
  }
  box(0, 1.2, -2.7, 2.4, 2.4, 1.0);                         // back wall (deep, so a spawn behind it is pushed inside)
  box(-0.86, 0.25, -1.72, 0.16, 0.5, 0.5);                  // the pane of the ceiling light, propped on the left wall

  /* ---------------- buttons: dead, except for a few seconds ---------------- */
  const snd = abandonedSound(world, {
    tube: dress.tubeCentre, hatch: new THREE.Vector3(HATCH.cx, 0, HATCH.cz), puddle: new THREE.Vector3(drip.x, 0.02, drip.z), panel: new THREE.Vector3(-0.7, 1.22, -0.14), mirror: mirror.hit,
    times: { ...T, heals: mirror.shards.filter((s) => s.fell).map(heals) },
  });
  const tmp = new THREE.Vector3(), DEAD = 'This button no longer works', NEW = 'This button works again';
  let zapT = 0, forceStutter = 0, youth = 0;
  const presses = Object.values(cab.panel.buttons).map((b) => world.addInteractable(b.hit, {
    label: DEAD,
    onPress: () => {
      zapT = 0.45;
      if (youth > 0.6) { snd.press?.(); return; }
      b.hit.getWorldPosition(tmp);
      spk.emit(tmp, new THREE.Vector3(0, 0.2, -1), 16 + Math.floor(Math.random() * 10));
      if (snd.ready) snd.zap();
      forceStutter = 1;
    },
  }));

  /* ---------------- the moment ---------------- */
  const NOW = new Date().getFullYear(), YEARS = 72;
  const S = { tube: 1, shaft: 1, good: 0, air: 0 }; // what the moment makes of each light
  let tau = 0, tau0 = 0;
  world.moment = new Moment(world, {
    after: 9, length: T.over, again: 55,
    begin() { tau0 = tau; snd.cue?.(-1); },
    play(t, dt, { calm, player, isCurrent }) {
      const E = (a, b) => ease(a, b, t), done = t >= T.over;
      tau = tau0 + clockAt(t);
      U.uFrontA.value.w = done ? -1 : frontA(t); U.uFrontB.value.w = done ? -1 : frontB(t, calm);
      U.uGlow.value = E(0.5, 2.8) * (1 - E(9.8, 11.2));
      // the lamps sag twice before the end
      const sag = calm ? 0 : 0.45 * (E(T.tick[0], T.tick[0] + 0.12) * (1 - E(T.tick[0] + 0.25, T.tick[0] + 0.7)) + E(T.tick[1], T.tick[1] + 0.12) * (1 - E(T.tick[1] + 0.35, T.tick[1] + 0.9)));
      const fail = 1 - 0.35 * E(T.break, T.break + 0.15) - 0.53 * E(T.break + 1.1, T.break + 2.3) - 0.12 * E(28, 29.8); // the lamps outlive the glass, and glow on
      U.uPower.value = done ? 1 : (1 - sag) * fail;
      S.good = E(8.0, 10.4) * (1 - sag) * fail;
      S.tube = 1 - E(6.4, 8.4) + 0.4 * E(27.2, 27.35) * (1 - E(27.5, 27.8)) + 0.6 * E(28.4, 28.55) * (1 - E(28.8, 29.1)) + E(29.2, 30.3);
      S.shaft = 1 - E(8.2, 9.4) * (1 - E(T.break + 0.5, T.break + 1.0)) + 0.6 * E(T.break + 0.5, T.break + 1.0) * (1 - E(28, 32)); // the hatch is flung open
      S.air = calm ? 0 : E(T.break + 0.2, T.break + 1.4) * (1 - E(27, 34)); // sixty years of dust at once
      cab.setDoors(JAM + (1 - JAM) * E(8.8, 10.6) * (1 - E(24.4, 25.1)));

      plants.uniforms.uGrow.value = plants.full * (1 - E(3.8, 9.0) * (1 - THREE.MathUtils.clamp((t - 24.1) / 5.2, 0, 1) ** 0.7));
      plants.uniforms.uLift.value = E(3.0, 9.4) * (1 - E(24.6, 31.5));
      floor.uniforms.uWet.value = 1 - E(3.2, 9.2) * (1 - E(25.2, 32.5));
      beads.points.visible = t > 2.4 && t < 9.6; beads.uniforms.uRise.value = THREE.MathUtils.clamp((t - 2.4) / 7.2, 0, 1);

      mirror.pose(done ? -1 : t, heals, T.break);
      const m = mirror.uniforms;
      m.uWrite.value = t < T.write ? 1.1 - 1.2 * E(6.4, 8.2) : t < T.written ? (0.82 * (t - T.write)) / (T.written - T.write) : 0.82 + 0.28 * E(T.written, T.break);
      m.uBreath.value = Math.max(E(T.breath, T.breath + 1.1) * (1 - 0.45 * E(T.breath + 1.1, T.breath + 2.0)), E(T.write - 0.6, T.write + 0.5)) * (1 - 0.55 * E(17, 22)) * (1 - E(T.break, T.break + 0.7));
      m.uWet.value = E(T.write, T.write + 0.5) * (1 - E(24, 27));
      m.uNick.value = 0.17 * E(T.tick[0], T.tick[0] + 0.1) + 0.30 * E(T.tick[1], T.tick[1] + 0.12);

      // the display counts the years back to this one, and then on again
      const count = E(7.8, 11.4) * (1 - THREE.MathUtils.clamp((t - T.break) / 1.8, 0, 1));
      const lit = t > 7 && t < T.break + 2.2;
      cab.display.set(lit ? { mode: 'normal', dir: 0, name: '', floor: String(NOW + Math.round(YEARS * (1 - count))) } : { mode: 'off' });
      cab.display.update(dt, t);
      shaftLight.shadow.needsUpdate = S.shaft > 0.01 || !shaftLight.shadow.map; // the vines are moving
      if (!calm && isCurrent && t - dt < T.break && t >= T.break) player.shake = 0.7;
      snd.cue?.(t);
    },
  });

  /* ---------------- the dying tube: on (with micro flutter), stutter, blackout, strike ---------------- */
  const F = { mode: 'on', t: 0, dur: 4, k: 1, last: 1, slot: 0 };
  const nextMode = () => {
    const r = Math.random();
    if (F.mode === 'on') { F.mode = r < 0.55 ? 'stutter' : r < 0.85 ? 'dip' : 'off'; F.dur = F.mode === 'off' ? 1.2 + Math.random() * 1.6 : F.mode === 'stutter' ? 0.4 + Math.random() * 1.6 : 0.15 + Math.random() * 0.3; } else if (F.mode === 'off') { F.mode = 'strike'; F.dur = 0.5 + Math.random() * 0.9; } else { F.mode = 'on'; F.dur = 2.5 + Math.random() * 7; }
    F.t = 0;
  };
  world.flicker = F; // tests pin the tube on or off

  let landed = 0;
  world.onUpdate((dt, t, info) => {
    const away = world.moment.running;
    if (!away) tau += dt;
    U.uTau.value = tau;

    /* flicker: each level is held for a moment, which keeps it under three flashes a second */
    const slot = Math.floor(t / 0.18), step = slot !== F.slot;
    F.slot = slot;
    if (forceStutter) { F.mode = 'stutter'; F.t = 0; F.dur = 0.6 + Math.random() * 0.6; forceStutter = 0; }
    if (away) { F.mode = 'on'; F.t = 0; }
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
    const tube = Math.max(0, F.k) * S.tube;
    light(tube, S.shaft, landing.open, S.good, S.air);
    youth = S.good;
    const young = S.good > S.tube;
    scene.environment = young ? env.young : env.old;
    scene.environmentIntensity = 1 - 0.7 * Math.exp(-(((S.good - S.tube) / 0.25) ** 2)) * (away ? 1 : 0); // the exchange happens in the dark
    snd.setTube(tube); snd.setYouth(S.good);
    for (const p of presses) p.label = youth > 0.6 ? NEW : DEAD;

    if (info.camera) {
      eye = info.camera;
      const s = (ctx.renderer.domElement.height / 2) / Math.tan(THREE.MathUtils.degToRad(info.camera.fov / 2));
      for (const u of [motes.uniforms, spk.uniforms, beads.uniforms]) u.uScale.value = s;
    }
    farLamp.material.opacity = 0.85 + Math.sin(tau * 0.4) * 0.1;

    /* a drop swells at the rim of the hatch, lets go, and lands in the puddle; or the other way round */
    const n = Math.floor(tau / DRIP.every), phase = tau - n * DRIP.every, falling = phase > DRIP.falls, g = phase - DRIP.falls;
    dropMesh.visible = S.shaft > 0.5;
    if (falling) { dropMesh.position.set(drip.x, Math.max(0, drip.y - 4.9 * g * g), drip.z); dropMesh.scale.set(0.8, 1.3 + g * 2.4, 0.8); } else { const s = phase / DRIP.falls; dropMesh.position.set(drip.x, drip.y - s * 0.006, drip.z); dropMesh.scale.set(0.4 + s * 0.8, 0.4 + s * 1.3, 0.4 + s * 0.8); }
    if (n > landed && snd.ready && floor.uniforms.uWet.value > 0.3) snd.drip();
    landed = n;

    spk.update(dt);
    if (zapT > 0) zapT -= dt;
    car.ring.emissiveIntensity = zapT <= 0 ? 0 : youth > 0.6 ? 5 * Math.min(1, zapT * 6) : Math.random() < 0.5 ? Math.random() * 1.6 * (zapT / 0.45) : 0;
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
