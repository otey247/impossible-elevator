import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { lobbyMaterials, loadStones, blobMaterial, std, likePlain } from './lobby/materials.js';
import { buildInterior, L } from './lobby/interior.js';
import { buildStreet, loadStreet, rainGlassMaterial } from './lobby/street.js';
import { stageFold } from './lobby/fold.js';
import { lobbySound } from './lobby/sound.js';
import { dialAngle } from './lobby/textures.js';
import { M } from './lobby/kit.js';
import { Portal } from '../core/portal.js';
import { distanceOnly } from '../core/post.js';
import { bakeStatic } from './abandoned/bake.js';
import { LightGrid, captureEnvironment } from '../core/gi.js';
import { loadBytes } from '../core/assets.js';
import lightUrl from '../assets/lobby/light.bin?url';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const meta = { id: 'L', label: 'L', level: 1, name: 'The Lobby', subtitle: 'Halcyon House, est. 1931', voice: 'L' };

/*
 * Halcyon House, 1931: an art-deco hotel lobby at night. Polished nero/cream marble that
 * mirrors the whole room (a portal onto itself, seen through the stone), black and
 * gold fluted columns, a tiered crystal chandelier, a sunburst window-wall with a clock and a
 * revolving door onto a rainy neon street.
 */
const GRID = { min: [-8.6, 0.3, -20.6], max: [8.6, 7.2, -0.4], res: [14, 7, 16], from: [0, 2.6, -8.6], far: 70 };

export async function load() {
  const [light, street, stones] = await Promise.all([loadBytes(lightUrl), loadStreet(), loadStones()]);
  return { light, street, stones };
}

export function create(ctx) {
  const world = new World(meta.id, {
    movement: 'walk',
    exposure: 0.74,
    bounds: 26,
    spill: new THREE.Color(1.0, 0.7, 0.42), spillIntensity: 0.55,
    bloom: { strength: 0.32, radius: 0.6, threshold: 1.0 },
  });
  world.surface = 'stone';
  world.ground = () => 0;
  const scene = world.scene;
  scene.fog = new THREE.FogExp2(0x0d0a09, 0.011);

  const mats = lobbyMaterials(L, ctx.assets.stones);
  const blob = blobMaterial();
  const interior = buildInterior(world, mats, { blob });
  const { animated: A } = interior;
  const street = buildStreet(world, { renderer: ctx.renderer, assets: ctx.assets.street, quality: ctx.quality });

  /* ---------------- rain-streaked glass in the window openings ---------------- */
  const glassMat = rainGlassMaterial();
  const paneGeos = [];
  const pane = (w, h, x, y, z) => { const g = new THREE.PlaneGeometry(w, h); g.translate(x, y, z); paneGeos.push(g); };
  for (const p of interior.glassPanes) {
    if (p.x === 0) {
      // the central window-wall: leave the revolving door's drum open below the transom
      const r = L.drum.r + 0.17, ty = 3.1, wx = p.w / 2;
      pane(p.w, p.h - ty, 0, ty + (p.h - ty) / 2, p.z);
      for (const s of [-1, 1]) pane(wx - r, ty, s * (r + wx) / 2, ty / 2, p.z);
      pane(r * 2, 0.4, 0, ty - 0.2, p.z);
    } else pane(p.w, p.h, p.x, p.y, p.z);
  }
  {
    const m = new THREE.Mesh(mergeGeometries(paneGeos), glassMat);
    m.renderOrder = 1; m.name = 'rain-glass';
    scene.add(m);
  }

  /* ---------------- the live elevator gate, dressed in deco ---------------- */
  const jambMat = std({ color: new THREE.Color(0.42, 0.29, 0.16), metalness: 1, roughness: 0.38 });
  const landing = createLanding(world, new THREE.Matrix4(), {
    label: meta.label, frameMat: mats.stoneBlack, trimMat: mats.gold, doorMat: jambMat, backFinish: 'none',
  });
  // etched leaves on the lobby face (group order: px, nx, py, ny, pz, nz; nz faces the lobby)
  landing.doors.forEach((d, i) => {
    const etch = i === 0 ? A.etchRight : A.etchLeft; // doors[0] is anchor -x = the viewer's right
    d.material = [mats.goldSatin, mats.goldSatin, mats.goldSatin, mats.goldSatin, mats.goldSatin, etch];
  });
  world.landing = landing;
  landing.group.traverse((o) => { for (const m of [o.material ?? []].flat()) likePlain(m); });
  // bake the gate's static parts (columns, jambs, trim, sill) to a few draw calls
  bakeStatic(landing.group, { keep: new Set([...landing.doors, landing.cap, landing.callHit]) });

  /* ---------------- lights ---------------- */
  const warm = new THREE.Color(1.0, 0.72, 0.45);
  const point = (x, y, z, intensity, color = warm, distance = 0) => {
    const l = new THREE.PointLight(color, intensity, distance, 2);
    l.position.set(x, y, z); scene.add(l); return l;
  };
  const chLight = point(0, 4.95, L.chZ, 90, new THREE.Color(1.0, 0.76, 0.5));
  const bankLight = point(0, 3.4, -2.8, 10, new THREE.Color(1.0, 0.74, 0.5));
  const onyxLight = point(A.onyxLightPos.x, A.onyxLightPos.y, A.onyxLightPos.z, 11, new THREE.Color(1.0, 0.7, 0.42), 10);
  const loungeLight = point(A.loungeLampPos.x, A.loungeLampPos.y, A.loungeLampPos.z, 5, new THREE.Color(1.0, 0.68, 0.4), 8);
  const entryLight = point(0, 3.6, -18.4, 14, new THREE.Color(1.0, 0.73, 0.48));
  const deskLamp = point(A.deskLampPos.x, A.deskLampPos.y, A.deskLampPos.z, 0.9, new THREE.Color(0.85, 1.0, 0.7), 3);
  // a passing car's headlights sweep across the polished floor by the windows
  const carLight = point(0, 1.0, -24, 0, new THREE.Color(1.0, 0.95, 0.85), 16);
  // cool city glow through the window-wall: throws the sunburst mullions across the marble
  const moon = new THREE.DirectionalLight(new THREE.Color(0.56, 0.69, 1.0), 1.15);
  moon.position.set(-8, 16, -44);
  moon.target.position.set(0, 0, -12);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  sc.left = -21; sc.right = 21; sc.top = 21; sc.bottom = -21; sc.near = 5; sc.far = 80;
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.02;
  // the room is static: re-render this shadow map only now and then (the revolving door turns)
  moon.shadow.autoUpdate = false; moon.shadow.needsUpdate = true;
  let shadowClock = 0;
  scene.add(moon, moon.target);

  /* ---------------- the polished floor is a mirror: a doorway onto the room itself, seen through the marble ---------------- */
  {
    const w = L.x1 - L.x0, d = L.z1 - L.z0;
    const under = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition((L.x0 + L.x1) / 2, -0.004, (L.z0 + L.z1) / 2);
    const mirror = new Portal(world, under, w, d, { name: 'lobby-floor', mirror: true, traversable: false, maxDepth: ctx.quality === 'low' ? 1 : 2 });
    mirror.link = mirror;
    const surface = distanceOnly(A.floor.geometry); // haze and contact shading should stop at the floor, not go on into the reflection
    surface.position.copy(A.floor.position); surface.renderOrder = A.floor.renderOrder + 0.5;
    scene.add(surface);
  }

  /* ---------------- bounced light and reflections ---------------- */
  chLight.castShadow = true;
  chLight.shadow.mapSize.set(1024, 1024);
  chLight.shadow.camera.near = 1.5; // the chandelier hangs around its own light
  chLight.shadow.bias = -0.004; chLight.shadow.normalBias = 0.03; chLight.shadow.radius = 5;
  chLight.shadow.autoUpdate = false; chLight.shadow.needsUpdate = true;
  scene.add(new LightGrid(GRID, ctx.assets.light));
  world.gi = {
    spec: GRID,
    prepare() {
      for (const o of [interior.decals.wash, interior.decals.blob, A.chandelier.air, A.chandelier.halo]) if (o) o.visible = false;
      for (const l of [bankLight, onyxLight, loungeLight, entryLight]) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.004; l.shadow.normalBias = 0.03; l.shadow.camera.near = 0.35; }
    },
  };
  street.mirrorFronts();
  // the materials will be lit by the environment, so let them compile that way from the start, against black
  const black = ctx.pmrem.fromScene(new THREE.Scene()).texture;
  scene.environment = black; scene.environmentIntensity = 0;
  scene.environment = captureEnvironment(ctx.renderer, ctx.pmrem, scene, GRID.from, { hide: [A.chandelier.air, A.chandelier.halo] });
  black.dispose();
  scene.environmentIntensity = 1;

  /* ---------------- the air: smoke and polish, lit by the chandelier and by the city through the sunburst window ---------------- */
  world.volume = {
    light: moon, far: 34, steps: 26,
    uniforms: { uLamp: { value: chLight.position }, uSunDir: { value: moon.position.clone().sub(moon.target.position).normalize() }, uTime: { value: 0 }, uCity: { value: 1 } }, // uCity: how much of the city's glow gets in
    glsl: /* glsl */`
      uniform vec3 uLamp, uSunDir; uniform float uTime, uCity;
      float smoke(vec3 p) {
        p += vec3(uTime * 0.05, -uTime * 0.02, uTime * 0.03);
        return 0.75 + 0.35 * sin(p.x * 0.9 + 1.7 * sin(p.z * 0.6 + p.y * 0.5)) * sin(p.y * 1.3 - p.z * 0.4 + 1.3 * sin(p.x * 0.5));
      }
      vec4 volumeAt(vec3 p, vec3 dir) {
        if (p.z < -21.0 || p.y > 7.6) return vec4(0.0);
        float d = 0.016 * smoke(p);
        vec3 toLamp = uLamp - p; float r2 = dot(toLamp, toLamp);
        vec3 lamp = vec3(1.0, 0.66, 0.36) * 2.6 / (r2 + 0.9);
        float c = dot(dir, uSunDir), phase = 0.35 + 2.4 * pow(max(c, 0.0), 6.0);
        vec3 city = mix(vec3(0.42, 0.62, 1.2), vec3(1.0, 0.42, 0.75), smoothstep(0.0, 3.2, abs(p.x + 1.2)) * 0.45) * 1.9 * uCity * phase * sunVisible(p);
        return vec4((lamp + city) * d, d * 0.35);
      }`,
  };
  world.grade = { contrast: 1.08, saturation: 1.02, shadows: new THREE.Color(0.93, 0.98, 1.1), highlights: new THREE.Color(1.02, 1.0, 0.95) };

  /* ---------------- colliders (room shell) ---------------- */
  const wallBox = (x, z, sx, sz) => world.addBox(M(x, 2, z), new THREE.Vector3(sx, 4, sz));
  for (const s of [-1, 1]) wallBox(s * 9.05, -10.5, 0.5, 22);
  wallBox(-5.05, 0.05, 7.9, 0.5); wallBox(5.05, 0.05, 7.9, 0.5);
  wallBox(0, -21.05, 18, 0.5);

  /* ---------------- the service bell ---------------- */
  const snd = lobbySound(world, L);
  world.addInteractable(A.bell.hit, {
    label: 'Ring the bell',
    onPress: () => { A.bell.press = 1; snd.ringBell(); },
  });

  /* ---------------- animation ---------------- */
  const hall = { chandelier: A.chandelier, sound: snd, dim: 0, stopped: false, pushDoor: () => { wingSpeed = 1.3; } }; // what the turning city can reach in here
  const CLOCK0 = 23 * 3600 + 58 * 60 + 5; // fictional time: three minutes to midnight
  let lastHour = Math.floor(CLOCK0 / 3600);
  let needleAngle = dialAngle('L');
  let wingSpeed = 0.0, nextPush = 18, clock = CLOCK0;
  const tmp = new THREE.Vector3();
  let lastX = 0; // where the passing car was

  world.onUpdate((dt, t, info) => {
    /* chandelier + crystal sparkle */
    A.chandelier.uTime.value = t;
    A.steam.value = t;
    world.volume.uniforms.uTime.value = t;
    chLight.intensity = 90 * (1 - hall.dim) * (1 + Math.sin(t * 2.3) * 0.006 + Math.sin(t * 5.1) * 0.004);

    /* the clock */
    snd.stopped = hall.stopped;
    if (!hall.stopped) clock += dt;
    const cs = clock;
    const sec = cs % 60, f = sec - Math.floor(sec);
    const e = f < 0.14 ? 1 - Math.pow(1 - f / 0.14, 3) + Math.sin((f / 0.14) * Math.PI) * 0.06 : 1;
    A.secHand.rotation.z = -((Math.floor(sec) - 1 + e) / 60) * Math.PI * 2;
    A.minHand.rotation.z = -(((cs / 60) % 60) / 60) * Math.PI * 2;
    A.hourHand.rotation.z = -(((cs / 3600) % 12) / 12) * Math.PI * 2;
    const hour = Math.floor(cs / 3600);
    if (hour !== lastHour) { lastHour = hour; if (snd.ready) snd.strike(hour % 12 || 12); }

    /* floor indicator dials: the live one follows the car */
    const el = info.elevator;
    let target = needleAngle;
    if (el) {
      if (el.state === 'moving' && el._from && el.target) {
        const p = THREE.MathUtils.smoothstep(el.moveT / el.moveDur, 0, 1);
        target = THREE.MathUtils.lerp(dialAngle(el._from.label), dialAngle(el.target.label), p);
      } else if (el.current) target = dialAngle(el.current.label);
    }
    needleAngle += (target - needleAngle) * (1 - Math.exp(-dt * 4));
    for (const n of A.needles) n.needle.rotation.z = n.real ? needleAngle + Math.sin(t * 7.3) * 0.003 : n.angle + Math.sin(t * 0.7 + n.angle) * 0.004;

    /* gramophone, revolving door, bell plunger */
    A.record.rotation.y -= dt * 8.17;
    if (t > nextPush) { wingSpeed = 0.9 + Math.random() * 0.5; nextPush = t + 35 + Math.random() * 40; }
    wingSpeed *= Math.exp(-dt * 0.35);
    A.wings.rotation.y += dt * (0.02 + wingSpeed);
    shadowClock += dt * (wingSpeed > 0.05 ? 8 : 0.5);
    if (shadowClock > 1) { shadowClock = 0; moon.shadow.needsUpdate = true; }
    A.bell.press = Math.max(0, A.bell.press - dt * 6);
    A.bell.plunger.position.y = 0.072 - Math.sin(Math.min(1, A.bell.press) * Math.PI) * 0.007;

    /* rain, traffic, and headlights that sweep the hall */
    street.update(dt, t);
    glassMat.uniforms.uTime.value = street.U.uRain.value; // the drops on the glass keep pace with the rain
    const x = street.passing(), a = street.turning();
    if (snd.ready && x > -50 && lastX <= -50) snd.carPass(100 / 9.5);
    if (snd.ready && snd.car) snd.car.setPosition(tmp.set(x, 0.6, -28));
    lastX = x;
    // one lamp stands in for all of them: the car that passes, or the one coming down the avenue until it has turned away
    const pass = 26 * THREE.MathUtils.smoothstep(14 - Math.abs(x + 3.5), 0, 10), turn = a < 0 ? 15 * Math.exp(a / 16) : 15 * THREE.MathUtils.smoothstep(-a, -9, 0);
    carLight.intensity = Math.max(pass, turn);
    carLight.position.set(pass > turn ? x + 3.5 : -4.6 - Math.max(0, a) * 1.2, 1.1, -22.6);
  });

  stageFold(world, { street, moon, hall });

  ctx.audio.registerWorld(world, { reverb: { seconds: 2.6, decay: 2.5, wet: 0.25, tone: 4500 }, setup: snd.setup });
  return world;
}
