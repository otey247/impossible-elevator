import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { loadTextures } from '../core/assets.js';
import { settings } from '../core/settings.js';
import { buildEarth, sunThroughAir, LIMB, R, ALT } from './orbit/earth.js';
import { buildStars, buildGlare, buildMoon, buildAurora, GALAXY } from './orbit/sky.js';
import { stationMaterials, worn } from './orbit/kit.js';
import { buildStation } from './orbit/station.js';
import { buildDebris, buildSparkles } from './orbit/props.js';
import { setupOrbitAudio } from './orbit/sound.js';
import { packStrip } from './orbit/maps.js';
import { stageSky } from './orbit/stage.js';
import groundUrl from '../assets/orbit/ground.webp?url';
import reliefUrl from '../assets/orbit/relief.webp?url';
import lightsUrl from '../assets/orbit/lights.webp?url';
import cloudsUrl from '../assets/orbit/clouds.webp?url';
import tintUrl from '../assets/orbit/tint.webp?url';
import globeUrl from '../assets/orbit/globe.webp?url';
import carUrl from '../assets/orbit/car.webp?url';
import milkyUrl from '../assets/orbit/milky.webp?url';
import moonUrl from '../assets/orbit/moon.webp?url';
import quiltUrl from '../assets/orbit/quilt.webp?url';
import hullUrl from '../assets/orbit/hull.webp?url';
import foilUrl from '../assets/orbit/foil.webp?url';
import deckUrl from '../assets/orbit/deck.webp?url';

export const meta = { id: '12', label: '12', level: 12, name: 'Low Orbit', subtitle: 'Four hundred kilometers up', voice: '12' };

const DEG = Math.PI / 180;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export async function load({ renderer, quality }) {
  const map = { srgb: false, flipY: false, mips: false }, tile = { srgb: false, repeat: true, aniso: 8 };
  const t = await loadTextures({
    ground: [groundUrl, map], relief: [reliefUrl, map], lights: [lightsUrl, map], clouds: [cloudsUrl, map],
    tint: [tintUrl, { ...map, mips: true, aniso: 16 }], globe: [globeUrl, { ...map, mips: true, repeat: true, aniso: 16 }], car: [carUrl, { flipY: false }],
    milky: [milkyUrl, { mips: false, repeat: true }], moon: [moonUrl, {}],
    quilt: [quiltUrl, tile], hull: [hullUrl, tile], foil: [foilUrl, tile], deck: [deckUrl, tile],
  });
  for (const k of ['ground', 'relief', 'lights', 'clouds']) t[k].format = THREE.RedFormat;
  t.strip = packStrip(renderer, t, quality);
  for (const k of quality === 'high' ? ['hull', 'tint', 'milky'] : ['quilt', 'hull', 'deck', 'tint', 'milky']) t[k].image = halved(t[k].image);
  return t;
}

function halved(img) {
  const c = document.createElement('canvas');
  c.width = img.width >> 1; c.height = img.height >> 1;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

export function create(ctx) {
  const world = new World(meta.id, {
    movement: 'lowg', exposure: 1.0, bounds: 40,
    spill: new THREE.Color(0.95, 0.88, 0.86), spillIntensity: 0.8,
    bloom: { strength: 0.22, radius: 0.6, threshold: 1.4 },
  });
  world.grade = { contrast: 1.08, saturation: 1.06, shadows: new THREE.Color(0.95, 0.99, 1.09), highlights: new THREE.Color(1.04, 1.0, 0.96) };
  world.surface = 'metal';
  world.ground = () => 0;

  /* ---------------- where we are: over the Western Desert, heading north-east into the sunrise ---------------- */
  // the deck is pitched back a little, so the edge of the Earth stands above eye level
  const up = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), 27 * DEG).applyAxisAngle(new THREE.Vector3(0, 0, 1), -6 * DEG);
  const fwd = new THREE.Vector3(0, 0, -1); fwd.addScaledVector(up, -up.dot(fwd)).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, up);
  const space = { up, fwd, right };
  /** World direction from degrees right of the heading and degrees above level flight. */
  const heading = (az, el, out = new THREE.Vector3()) => out.copy(fwd).multiplyScalar(Math.cos(az * DEG)).addScaledVector(right, Math.sin(az * DEG)).multiplyScalar(Math.cos(el * DEG)).addScaledVector(up, Math.sin(el * DEG));
  const limb = -LIMB / DEG;

  const over = { up: { value: up.clone() }, eye: { value: R + ALT } }; // the eye, from the centre of the Earth: it leaves the station's place only while the sky is open
  const earth = buildEarth(space, over, ctx.assets, ctx.quality);
  const EU = earth.uniforms;
  heading(168, 34, EU.uMoon.value);
  EU.uCore.value.copy(GALAXY.centre); EU.uPole.value.copy(GALAXY.pole).addScaledVector(GALAXY.centre, -GALAXY.pole.dot(GALAXY.centre)).normalize();
  const SUN_AZ = 8;
  /**
   * The Sun has just cleared the edge. The light on the ground is given a few degrees more height than
   * that (and comes from further right): a true orbital sunrise lights only a sliver along the horizon.
   */
  const place = (T) => {
    const e = 2.2 + 9 * (1 - Math.exp(-T / 170));
    heading(SUN_AZ, limb + e, EU.uSun.value);
    heading(30, -3.5 + (e - 2.2) * 1.1, EU.uLight.value);
    heading(5, 9 + (e - 2.2) * 0.5, EU.uGlint.value);
    EU.uTravel.value = 12 * DEG * (1 - Math.exp(-T / 620));
    EU.uDay.value = 11 - 5 * smooth(2.2, 10, e); // as day comes up, the eye and the camera stop down
    return e;
  };
  place(0);
  const stars = buildStars(over, EU, ctx.quality === 'high' ? 11000 : 6000);
  const glare = buildGlare();
  const moon = buildMoon(ctx.assets.moon, EU.uMoon.value, EU.uSun.value);
  const aurora = buildAurora(space, over, EU.uLight.value);
  world.add(earth.sky, stars, moon, aurora.mesh, glare);
  const stage = stageSky(world, { space, over, EU, stars: stars.material.uniforms, aurora: aurora.uniforms });
  world.moment = stage.moment;

  const env = buildEnvironment(space, EU.uLight.value, EU.uSun.value);
  world.scene.environment = env;

  /* ---------------- the station ---------------- */
  const mats = stationMaterials(env, ctx.assets);
  const st = buildStation(world, mats, ctx.quality !== 'high');
  const debris = buildDebris(mats);
  world.add(debris.group);
  const sparkles = buildSparkles();
  world.add(sparkles);

  /* ---------------- lights ---------------- */
  const sun = new THREE.DirectionalLight(0xffffff, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -24; sc.right = 24; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 170;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  sun.target.position.set(-5, 0, 2);
  world.add(sun, sun.target);
  const earthshine = new THREE.DirectionalLight(new THREE.Color(0.45, 0.62, 1.0), 1.25);
  earthshine.position.copy(up).multiplyScalar(-50);
  world.add(earthshine);
  for (const f of st.floods) {
    const sp = new THREE.SpotLight(new THREE.Color(0.86, 0.93, 1.0), f.I, 0, 0.5, 0.6, 2);
    sp.position.copy(f.pos);
    sp.target.position.copy(f.target);
    world.add(sp, sp.target);
  }

  /* ---------------- gate + doorway to floor 9 ---------------- */
  // low, hard sunlight turns polished stone and steel into mirrors, so this gate has a satin finish
  const satin = worn(new THREE.MeshStandardMaterial({ color: 0x4a4d52, metalness: 0.4, roughness: 0.85, envMap: env })), ceramic = worn(new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.56, envMap: env }), { grime: 0.26, scratch: 0.3, touch: 0.42, tiles: 0.8 }), brass = worn(new THREE.MeshStandardMaterial({ color: 0x9a6f34, metalness: 0.85, roughness: 0.58, envMap: env }), { grime: 0.65, scratch: 0.6 });
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, doorMat: satin, frameMat: ceramic, trimMat: brass });
  const doorAnchor = new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(-17.2, 0, 3.1);
  world.links = [{ to: '9', anchor: doorAnchor, style: { frameMat: mats.white } }];

  // boxes that can hide the sun (flare occlusion): gate columns + lintel, doorway columns + lintel
  const occluders = [];
  const ob = (x0, y0, z0, x1, y1, z1, m) => {
    const b = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    if (m) b.applyMatrix4(m);
    occluders.push(b);
  };
  ob(-1.13, 0, -0.38, -0.45, 2.92, 0.02); ob(0.45, 0, -0.38, 1.13, 2.92, 0.02); ob(-0.45, 2.1, -0.38, 0.45, 2.92, 0.02);
  ob(-0.85, 0, -0.26, -0.45, 2.6, 0, doorAnchor); ob(0.45, 0, -0.26, 0.85, 2.6, 0, doorAnchor); ob(-0.45, 2.1, -0.26, 0.45, 2.6, 0, doorAnchor);
  for (const [x, z] of [[5.6, 2.6], [5.4, 4.9]]) ob(x - 1.15, 0, z - 0.8, x + 1.15, 1.25, z + 0.8);
  ob(-5.9, 0, 5.4, -4.4, 0.7, 6.1);

  /* ---------------- animation ---------------- */
  let localT = 0;
  let lastSeen = -1e9;
  const _v = new THREE.Vector3(), _cp = new THREE.Vector3(), sunDir = EU.uSun.value;
  const sunT = new THREE.Color(), dawn = new THREE.Color(), air = [0, 0, 0], white = new THREE.Color(1, 1, 1);
  let flareBase = 0;
  const lampDir = new THREE.Vector3(), LAMPLIGHT = new THREE.Color(1.0, 0.66, 0.36), spill = world.spill.clone(), spillK = world.spillIntensity;
  const metals = [...Object.values(mats), satin, ceramic, brass].filter((m) => m.envMap); let reflect = 1;

  // flare occlusion is evaluated per rendered camera (direct view and through portals)
  const ray = new THREE.Ray();
  const sampleDirs = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  glare.onBeforeRender = (r, s, cam) => {
    _cp.setFromMatrixPosition(cam.matrixWorld);
    let vis = 0;
    for (const d of sampleDirs) {
      ray.set(_cp, d);
      let hit = false;
      for (const b of occluders) if (ray.intersectsBox(b)) { hit = true; break; }
      if (!hit) vis++;
    }
    glare.material.uniforms.uI.value = flareBase * vis / sampleDirs.length;
    glare.material.uniformsNeedUpdate = true;
  };

  // solar arrays: track the sun in small servo steps
  const arrayState = st.arrays.map((g, i) => ({ g, cur: -0.32 - i * 0.05, from: 0, to: 0, t0: -1, dur: 1.4, next: 3 + i * 2.2 }));
  // robotic arm: one joint at a time between poses
  const ARM_POSES = [
    [Math.PI / 2, 0.62, -1.95, 0.45],
    [Math.PI / 2 + 0.42, 0.74, -2.15, 0.85],
    [Math.PI / 2 - 0.38, 0.52, -1.62, 0.15],
    [Math.PI / 2 + 0.1, 0.9, -2.45, 1.1],
  ];
  const armJ = [st.arm.base.rotation, st.arm.shoulder.rotation, st.arm.elbow.rotation, st.arm.wrist.rotation];
  const armAxis = ['y', 'z', 'z', 'z'];
  const armCur = ARM_POSES[0].slice();
  armJ.forEach((r, i) => { r[armAxis[i]] = armCur[i]; });
  const armQ = { pose: 0, joint: 0, t0: -1, from: 0, to: 0, dur: 5, wait: 4 };
  const servoEvents = [];
  const servo = (pos, dur, pitch) => servoEvents.push({ pos, dur, pitch });

  world.onUpdate((dt, t, info) => {
    if (info.time - lastSeen > 30) localT = 0; // every new arrival brings a sunrise
    lastSeen = info.time;
    localT += dt;
    const T = localT;
    const e = place(T), sky = stage.pose(dt), swap = sky.lamp / (sky.lamp + sky.sun * 0.6 + 1e-4);
    EU.uDrift.value = T * 0.02;
    sunThroughAir(ALT, Math.sin((limb + e) * DEG), air);
    sunT.setRGB(air[0], air[1], air[2]);
    const day = 1 - Math.exp(-T / 90);
    const lum = sunT.r * 0.3 + sunT.g * 0.55 + sunT.b * 0.15;
    EU.uSunColor.value.copy(sunT);
    aurora.update(settings.calm ? t * 0.4 : t);
    glare.material.uniforms.uDir.value.copy(sunDir);
    flareBase = Math.min(1, lum * 1.3 + 0.1) * sky.sun;
    glare.material.uniforms.uCol.value.copy(sunT).lerp(white, 0.3);
    const tg = _v.set(1, 0, 0).cross(sunDir).normalize().multiplyScalar(0.006);
    sampleDirs[0].copy(sunDir);
    sampleDirs[1].copy(sunDir).add(tg); sampleDirs[2].copy(sunDir).sub(tg);
    tg.cross(sunDir);
    sampleDirs[3].copy(sunDir).add(tg); sampleDirs[4].copy(sunDir).sub(tg);
    lampDir.copy(sunDir); if (swap > 0) lampDir.lerp(stage.lampAt(_v), swap).normalize(); // one light does for both: the sun, and the lamps of the car behind the sky
    sun.position.copy(sun.target.position).addScaledVector(lampDir, 80);
    sun.color.copy(sunT).lerp(white, 0.15).multiply(dawn.setRGB(1, 0.80 + 0.15 * day, 0.56 + 0.32 * day)).lerp(LAMPLIGHT, swap); // gold at first, then nearly white
    sun.intensity = 4.2 * Math.min(1, lum * 1.3 + 0.08) * sky.sun + 3.4 * sky.lamp;
    earthshine.intensity = 1.25 * (1 - 0.7 * sky.away) * (0.45 + 0.55 * Math.max(sky.sun, sky.lamp));
    world.spill.copy(spill).lerp(LAMPLIGHT, sky.open); world.spillIntensity = spillK * (0.35 + 0.65 * sky.sun) + 1.3 * sky.lamp;
    const shine = 0.35 + 0.65 * sky.sun; // what metal mirrors has the sun in it
    if (Math.abs(shine - reflect) > 0.01 || (shine === 1) !== (reflect === 1)) { reflect = shine; for (const m of metals) m.envMapIntensity = shine; }
    sparkles.material.uniforms.uTime.value = t;
    sparkles.material.uniforms.uSun.value.copy(sunDir);
    st.navPoints.material.uniforms.uTime.value = settings.calm ? t * 0.35 : t;
    debris.update(t);
    st.walker.position.set(5.7 + Math.sin(t * 0.23) * 0.07, 1.0 + Math.sin(t * 0.17 + 1) * 0.06, -4.1 + Math.sin(t * 0.13 + 2) * 0.06);
    st.walker.rotation.set(-0.10 + Math.sin(t * 0.19) * 0.03, 0.92 + Math.sin(t * 0.11) * 0.05, 0.16 + Math.sin(t * 0.15 + 0.6) * 0.03);

    // solar arrays
    const sunEl = Math.asin(sunDir.y);
    for (const a of arrayState) {
      if (a.t0 < 0 && T > a.next) {
        const err = sunEl - a.cur;
        if (Math.abs(err) > 0.004) {
          a.from = a.cur; a.to = a.cur + THREE.MathUtils.clamp(err, -0.06, 0.06); a.t0 = T; a.dur = 1.2 + Math.abs(a.to - a.from) * 25;
          servo(new THREE.Vector3(a.g === st.arrays[0] ? -21.5 : 21.5, 9.9, 9), a.dur, 0.8 + 0.1 * arrayState.indexOf(a));
        } else a.next = T + 4;
      }
      if (a.t0 >= 0) {
        const k = Math.min(1, (T - a.t0) / a.dur);
        a.cur = a.from + (a.to - a.from) * smooth(0, 1, k);
        if (k >= 1) { a.t0 = -1; a.next = T + 3.5 + Math.random() * 4; }
      }
      a.g.rotation.x = a.cur;
    }
    // robotic arm
    if (armQ.t0 < 0) {
      armQ.wait -= dt;
      if (armQ.wait <= 0) {
        const target = ARM_POSES[(armQ.pose + 1) % ARM_POSES.length];
        let j = armQ.joint;
        while (j < 4 && Math.abs(target[j] - armCur[j]) < 0.01) j++;
        if (j >= 4) { armQ.pose = (armQ.pose + 1) % ARM_POSES.length; armQ.joint = 0; armQ.wait = 6 + Math.random() * 8; }
        else {
          armQ.joint = j; armQ.from = armCur[j]; armQ.to = target[j]; armQ.t0 = T; armQ.dur = 2.5 + Math.abs(armQ.to - armQ.from) * 9;
          servo(new THREE.Vector3(-3.6, 5.8, 8.0), armQ.dur, 1.25 + j * 0.12);
        }
      }
    } else {
      const k = Math.min(1, (T - armQ.t0) / armQ.dur);
      const j = armQ.joint;
      armCur[j] = armQ.from + (armQ.to - armQ.from) * smooth(0, 1, k);
      armJ[j][armAxis[j]] = armCur[j];
      if (k >= 1) { armQ.t0 = -1; armQ.joint = j + 1; armQ.wait = 0.8; }
    }
    // high-gain antenna slowly tracking a relay satellite
    const head = st.dish.userData.head;
    st.dish.rotation.y = -0.9 + Math.sin(t * 0.011) * 0.6;
    head.rotation.x = -0.45 + Math.sin(t * 0.017 + 1) * 0.2;
    // hand servo events to the soundscape
    if (servoEvents.length) { if (world.__servo) for (const s of servoEvents) world.__servo(s.pos, s.dur, s.pitch); servoEvents.length = 0; }
  });

  ctx.audio.registerWorld(world, {
    reverb: { seconds: 0.5, decay: 3.5, wet: 0.1, tone: 3500 },
    setup: (audio, bus) => setupOrbitAudio(audio, bus, world),
  });
  return world;
}

/**
 * What polished metal sees: black sky, the dawn side of the Earth below and its bright edge, the Sun.
 * Worked out here as a small image, which three.js filters on first use.
 */
function buildEnvironment({ up, fwd }, light, sun) {
  const W = 256, H = 128, data = new Uint16Array(W * H * 4), half = THREE.DataUtils.toHalfFloat, eye = R + ALT;
  const d = new THREE.Vector3(), n = new THREE.Vector3(), c = [0, 0, 0];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const phi = (j + 0.5) / H * Math.PI, th = (i + 0.5) / W * Math.PI * 2, s = Math.sin(phi);
    d.set(-Math.cos(th) * s, Math.cos(phi), -Math.sin(th) * s);
    const down = -d.dot(up), pass = down > 0 ? eye * Math.sqrt(1 - down * down) : 1e9;
    let r = 0, g = 0, b = 0;
    if (pass < R + 60) {
      const t = eye * down - Math.sqrt(Math.max(R * R - pass * pass, 0));
      n.copy(up).multiplyScalar(eye).addScaledVector(d, t).normalize();
      const day = smooth(-0.06, 0.3, n.dot(light)), haze = Math.max(0, 1 + n.dot(d)) ** 4, edge = pass > R ? Math.exp((R - pass) / 14) : 1;
      sunThroughAir(1, n.dot(light), c);
      r = 0.008 + day * edge * (0.30 * c[0] + 0.25 * haze + 0.04); g = 0.012 + day * edge * (0.24 * c[1] + 0.42 * haze + 0.06); b = 0.024 + day * edge * (0.20 * c[2] + 0.80 * haze + 0.10);
    }
    const k = Math.exp((d.dot(sun) - 1) * 900) * 26;
    const o = ((H - 1 - j) * W + i) * 4;
    data[o] = half(r + k); data[o + 1] = half(g + k * 0.88); data[o + 2] = half(b + k * 0.74); data[o + 3] = half(1);
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
