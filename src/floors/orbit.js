import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { buildEarth, buildStars, buildFlare, buildMoon, EARTH_R, ALT } from './orbit/earth.js';
import { stationMaterials, buildStation } from './orbit/station.js';
import { buildDebris, buildSparkles } from './orbit/props.js';
import { buildAurora } from './orbit/aurora.js';
import { setupOrbitAudio } from './orbit/sound.js';

export const meta = { id: '12', label: '12', level: 12, name: 'Low Orbit', subtitle: 'Four hundred kilometres up', voice: '12' };

const DEG = Math.PI / 180;
const DEVQ = new URLSearchParams(location.search);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function create(ctx) {
  const world = new World(meta.id, {
    movement: 'lowg', exposure: 1.0, bounds: 40,
    spill: new THREE.Color(0.82, 0.9, 1.0), spillIntensity: 0.9,
    bloom: { strength: 0.4, radius: 0.5, threshold: 1.0 },
  });
  world.surface = 'metal';
  world.ground = () => 0;

  /* ---------------- space frame ---------------- */
  const pitch = (+DEVQ.get('opitch') || 24) * DEG;
  const roll = (+DEVQ.get('oroll') || -5) * DEG;
  const U = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), pitch).applyAxisAngle(new THREE.Vector3(0, 0, 1), roll).normalize();
  const C = U.clone().multiplyScalar(-(EARTH_R + ALT));
  const Cn = C.clone().normalize();
  const capAngle = Math.asin(EARTH_R / (EARTH_R + ALT));
  const dirAE = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  const limbEl = (az) => {
    let lo = -Math.PI / 2, hi = Math.PI / 2;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const a = Math.acos(THREE.MathUtils.clamp(dirAE(az, mid).dot(Cn), -1, 1));
      if (a < capAngle) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const surfacePoint = (D) => { const tca = C.dot(D); const d2 = C.lengthSq() - tca * tca; const t = tca - Math.sqrt(Math.max(EARTH_R * EARTH_R - d2, 0)); return D.clone().multiplyScalar(t); };

  const sunAz = (+DEVQ.get('osunaz') || 4) * DEG;
  const sunLimbEl = limbEl(sunAz);

  // Lighting direction used for the planet's day/night split (art-directed: terminator runs
  // diagonally across the visible disc, day on the sun side, city lights on the left).
  const termAz = -9 * DEG;
  const Apt = dirAE(termAz, limbEl(termAz)).multiplyScalar(C.dot(dirAE(termAz, limbEl(termAz))));
  const Bpt = surfacePoint(dirAE(-34 * DEG, -42 * DEG));
  const nA = Apt.clone().sub(C).normalize(), nB = Bpt.clone().sub(C).normalize();
  const Ld = new THREE.Vector3().crossVectors(nA, nB).normalize();
  if (Ld.dot(dirAE(sunAz, sunLimbEl)) < 0) Ld.negate();

  // orbital motion: the ground flows from the horizon ahead toward and under the station
  const F = new THREE.Vector3(0, 0, -1);
  F.sub(U.clone().multiplyScalar(U.dot(F))).normalize();
  const orbitAxis = new THREE.Vector3().crossVectors(F, U).normalize();
  const incl = 51.6 * DEG;
  const nE = new THREE.Vector3(0, Math.cos(incl), Math.sin(incl));
  const align = new THREE.Quaternion().setFromUnitVectors(orbitAxis, nE);
  align.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (DEVQ.has('onode') ? +DEVQ.get('onode') : 246) * DEG));
  const OMEGA = 0.00035;
  const theta0 = (DEVQ.has('otheta') ? +DEVQ.get('otheta') : 276) * DEG;
  const _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _m4 = new THREE.Matrix4();
  const _yAxis = new THREE.Vector3(0, 1, 0);
  const setRot = (target, q) => { _m4.makeRotationFromQuaternion(q); target.setFromMatrix4(_m4); };
  const earthQuat = (T, out) => out.setFromAxisAngle(orbitAxis, -(theta0 + OMEGA * T)).premultiply(align);
  // place storms where they will be seen: one ahead-right on arrival, others further along the track
  const toEarth = (D, T) => surfacePoint(D).sub(C).normalize().applyQuaternion(earthQuat(T, new THREE.Quaternion()));
  const cyclones = [toEarth(dirAE(16 * DEG, sunLimbEl - 9 * DEG), 0), toEarth(dirAE(-6 * DEG, sunLimbEl - 7 * DEG), 900),
    toEarth(dirAE(10 * DEG, sunLimbEl - 12 * DEG), 2200), toEarth(dirAE(-25 * DEG, sunLimbEl - 10 * DEG), 3600)];

  const TM = [performance.now()];
  const earth = buildEarth(ctx.renderer, { cyclones });
  TM.push(performance.now());
  if (DEVQ.has('shot')) window.__orbit = { earth, renderer: ctx.renderer };
  const { planet, sky, uniforms: EU } = earth;
  planet.position.copy(C);
  planet.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), U);
  EU.uC.value.copy(C);
  EU.uLd.value.copy(Ld);
  world.add(sky, planet);
  const stars = buildStars();
  world.add(stars);
  const flare = buildFlare();
  world.add(flare);
  const moon = buildMoon();
  moon.material.uniforms.uDir.value.copy(dirAE(200 * DEG, 24 * DEG));
  world.add(moon);
  // aurora over the night-side limb (left of the sunrise)
  const aurora = buildAurora({ C, R: EARTH_R, U, Ld, dirAE, limbEl, surfacePoint });
  if (aurora) world.add(aurora.mesh);

  /* ---------------- environment (reflections: black sky, blue Earth below, the sun) ---------------- */
  TM.push(performance.now());
  const env = buildEnvironment(C, Ld, dirAE(sunAz, sunLimbEl + 4 * DEG));
  TM.push(performance.now());
  world.scene.environment = env;

  /* ---------------- the station ---------------- */
  const mats = stationMaterials(env);
  TM.push(performance.now());
  const st = buildStation(world, mats);
  TM.push(performance.now());
  if (DEVQ.has('shot')) console.log('orbit timings earth/misc/env/mats/station', TM.slice(1).map((x, i) => (x - TM[i]).toFixed(0)).join(' '));
  const debris = buildDebris(mats);
  world.add(debris.group);
  const sparkles = buildSparkles();
  world.add(sparkles);

  /* ---------------- lights ---------------- */
  const sun = new THREE.DirectionalLight(0xffffff, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -22; sc.right = 22; sc.top = 16; sc.bottom = -16; sc.near = 1; sc.far = 170;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  sun.target.position.set(-5, 0, 2);
  world.add(sun, sun.target);
  const earthshine = new THREE.DirectionalLight(new THREE.Color(0.45, 0.62, 1.0), 0.55);
  earthshine.position.copy(Cn).multiplyScalar(50);
  world.add(earthshine);
  for (const f of st.floods) {
    const sp = new THREE.SpotLight(new THREE.Color(0.86, 0.93, 1.0), f.I, 0, 0.5, 0.6, 2);
    sp.position.copy(f.pos);
    sp.target.position.copy(f.target);
    world.add(sp, sp.target);
  }

  /* ---------------- gate + doorway to floor 9 ---------------- */
  const satin = new THREE.MeshStandardMaterial({ color: 0x8e9298, metalness: 1, roughness: 0.34, envMap: env });
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, doorMat: satin });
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
  let localT = +DEVQ.get('otime') || 0;
  let lastSeen = -1e9;
  const sunDir = new THREE.Vector3();
  const _v = new THREE.Vector3(), _cp = new THREE.Vector3();
  const sunT = new THREE.Color();
  const beta = EU.uBeta.value;
  const white = new THREE.Color(1, 1, 1), warmWhite = new THREE.Color(1, 0.97, 0.92);
  let flareBase = 0;
  const offs = [];

  // flare occlusion is evaluated per rendered camera (direct view and through portals)
  const ray = new THREE.Ray();
  const sampleDirs = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  flare.onBeforeRender = (r, s, cam) => {
    _cp.setFromMatrixPosition(cam.matrixWorld);
    let vis = 0;
    for (const d of sampleDirs) {
      ray.set(_cp, d);
      let hit = false;
      for (const b of occluders) if (ray.intersectsBox(b)) { hit = true; break; }
      if (!hit) vis++;
    }
    flare.material.uniforms.uI.value = flareBase * vis / sampleDirs.length;
    flare.material.uniformsNeedUpdate = true;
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

  // night-side lightning
  const flashes = EU.uFlash.value;
  const flashState = [0, 1, 2].map(() => ({ t: 0, n: 0, next: 2 + Math.random() * 4 }));
  const pickStorm = (out) => {
    for (let k = 0; k < 20; k++) {
      const az = (-70 + Math.random() * 55) * DEG;
      const el = limbEl(az) - (2 + Math.random() * 22) * DEG;
      const n = surfacePoint(dirAE(az, el)).sub(C).normalize();
      if (n.dot(Ld) < -0.06) { out.set(n.x, n.y, n.z, 0); return; }
    }
  };

  // the planet's GPU bakes run right after the build (off the build's critical path), or on first sight
  setTimeout(() => earth.bake(), 0);
  world.onUpdate((dt, t, info) => {
    if (!earth.baked) earth.bake();
    if (info.time - lastSeen > 30) { localT = +DEVQ.get('otime') || 0; } // every new arrival brings a sunrise
    lastSeen = info.time;
    localT += dt;
    const T = localT;
    // sun rising over the limb
    const e = (-0.75 + 7.0 * (1 - Math.exp(-T / 70))) * DEG;
    sunDir.copy(dirAE(sunAz, sunLimbEl + e));
    const rSun = 0.0075;
    const vis = THREE.MathUtils.smoothstep(e, -rSun, rSun);
    const hk = Math.max(0, e) * 2290 + vis * 3;
    const dens = Math.exp(-hk / 11) * 2 / 0.035;
    sunT.setRGB(Math.exp(-beta.x * dens), Math.exp(-beta.y * dens), Math.exp(-beta.z * dens));
    const lum = sunT.r * 0.3 + sunT.g * 0.55 + sunT.b * 0.15;
    EU.uSun.value.copy(sunDir);
    EU.uSunVis.value = vis;
    EU.uSunCol.value.copy(sunT).multiplyScalar(vis * 2.2);
    earth.skyUniforms.uSunT.value.copy(sunT);
    EU.uTime.value = t;
    stars.material.uniforms.uTime.value = t;
    // earth rotation
    earthQuat(T, _q);
    setRot(EU.uEarthRot.value, _q);
    _qa.setFromAxisAngle(_yAxis, 0.02 + T * 0.00002).multiply(_q);
    setRot(EU.uCloudRot.value, _qa);
    _qa.setFromAxisAngle(_yAxis, 1.3 + T * 0.000035).multiply(_q);
    setRot(EU.uCloudRot2.value, _qa);
    // flare (occlusion applied per camera)
    flare.material.uniforms.uDir.value.copy(sunDir);
    flareBase = vis * Math.min(1, lum * 1.6 + 0.15);
    flare.material.uniforms.uCol.value.copy(sunT).lerp(white, 0.35);
    const tg = new THREE.Vector3(1, 0, 0).cross(sunDir).normalize().multiplyScalar(rSun * 1.2), bt = sunDir.clone().cross(tg);
    sampleDirs[0].copy(sunDir);
    sampleDirs[1].copy(sunDir).add(tg).normalize(); sampleDirs[2].copy(sunDir).sub(tg).normalize();
    sampleDirs[3].copy(sunDir).add(bt).normalize(); sampleDirs[4].copy(sunDir).sub(bt).normalize();
    moon.material.uniforms.uSun.value.copy(sunDir);
    // sun light (art-directed elevation so the deck is lit)
    _v.copy(sunDir); _v.y = Math.max(_v.y, 0.22); _v.normalize();
    sun.position.copy(sun.target.position).addScaledVector(_v, 80);
    sun.color.copy(sunT).lerp(warmWhite, 0.25);
    sun.intensity = 4.6 * vis * Math.min(1, lum * 1.3 + 0.08);
    sparkles.material.uniforms.uTime.value = t;
    sparkles.material.uniforms.uSun.value.copy(sunDir);
    sparkles.material.uniforms.uI.value = vis;
    st.navPoints.material.uniforms.uTime.value = t;
    debris.update(t);
    if (aurora) aurora.update(t);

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
    // lightning in night-side storms
    for (let i = 0; i < 3; i++) {
      const f = flashState[i];
      f.next -= dt;
      if (f.next <= 0) {
        if (f.n === 0) { pickStorm(flashes[i]); f.n = 2 + Math.floor(Math.random() * 4); }
        f.t = 0.07 + Math.random() * 0.06;
        f.n--;
        f.next = f.n > 0 ? 0.08 + Math.random() * 0.25 : 1.5 + Math.random() * 6;
        flashes[i].w = 0.5 + Math.random() * 0.9;
      }
      f.t -= dt;
      if (f.t <= 0) flashes[i].w *= Math.exp(-dt * 30);
    }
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
 * Reflection environment, computed on the CPU as a small HDR equirect (black space, the blue day side
 * of the Earth below, its bright limb, the sun). three.js prefilters it on first use, so the build
 * itself issues no GPU work.
 */
function buildEnvironment(C, Ld, sunDir) {
  const R = EARTH_R;
  const W = 256, H = 128;
  const data = new Uint16Array(W * H * 4);
  const d = new THREE.Vector3(), P = new THREE.Vector3(), n = new THREE.Vector3();
  const C2 = C.lengthSq();
  const toH = THREE.DataUtils.toHalfFloat;
  const sunCos = Math.cos(0.035);
  for (let j = 0; j < H; j++) {
    const phi = (j + 0.5) / H * Math.PI; // 0 at the top
    for (let i = 0; i < W; i++) {
      const th = ((i + 0.5) / W) * Math.PI * 2;
      // three's equirect convention: u = atan(dir.z, dir.x) / 2pi + 0.5, v = asin(dir.y) / pi + 0.5
      const y = Math.cos(phi), sr = Math.sin(phi);
      d.set(-Math.cos(th) * sr, y, -Math.sin(th) * sr);
      const tca = C.dot(d);
      const b2 = C2 - tca * tca;
      let r = 0, g = 0, bl = 0;
      if (tca > 0 && b2 < R * R) {
        const t = tca - Math.sqrt(R * R - b2);
        P.copy(d).multiplyScalar(t);
        n.copy(P).sub(C).normalize();
        const ndl = n.dot(Ld);
        const day = smooth(-0.04, 0.3, ndl);
        const mu = Math.max(0, -n.dot(d));
        const haze = Math.pow(1 - mu, 4);
        const warm = smooth(0.25, 0.0, ndl) * day;
        r = 0.003 + day * (0.14 + haze * 0.22) + warm * 0.12;
        g = 0.005 + day * (0.22 + haze * 0.32) + warm * 0.05;
        bl = 0.010 + day * (0.38 + haze * 0.55);
      } else if (tca > 0) {
        const h = (Math.sqrt(b2) - R) / R * 6371; // tangent altitude in km
        n.copy(d).multiplyScalar(tca).sub(C).normalize();
        const day = smooth(-0.1, 0.2, n.dot(Ld));
        const glow = Math.exp(-h / 14) * day;
        r = glow * 0.25; g = glow * 0.5; bl = glow * 1.1;
      }
      const sc = d.dot(sunDir);
      if (sc > sunCos) { r += 14; g += 11; bl += 8; } else { const k = Math.exp((sc - 1) * 400) * 3; r += k; g += k * 0.8; bl += k * 0.6; }
      const o = ((H - 1 - j) * W + i) * 4;
      data[o] = toH(r); data[o + 1] = toH(g); data[o + 2] = toH(bl); data[o + 3] = toH(1);
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
