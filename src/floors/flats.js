import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { mulberry32 } from '../core/noise.js';
import { CAB } from '../cab/cab.js';
import { flatsSky, bakeClouds, SKY_U, GLOW } from './flats/sky.js';
import { flatsWater } from './flats/water.js';
import { tableForOne, rowboat, saltMounds, pairOfShoes, patchProp } from './flats/props.js';
import { standingFlamingoGeometry, flyingFlamingoGeometry, flamingoMaterials } from './flats/flamingo.js';
import { flatsSoundscape } from './flats/sound.js';

export const meta = { id: '9', label: '9', level: 9, name: 'The Mirror Flats', subtitle: 'Where the sky has a floor', voice: '9' };

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const MIRROR = new THREE.Matrix4().makeScale(1, -1, 1);

/** A reflection: the same object (shared geometry/materials) flipped about the water plane y = 0. */
function mirrorOf(obj) {
  const clone = obj.clone(true);
  const group = new THREE.Group();
  group.name = 'mirror:' + (obj.name || obj.type);
  group.matrixAutoUpdate = false;
  group.matrix.copy(MIRROR);
  group.add(clone);
  clone.traverse((o) => {
    o.castShadow = false; o.receiveShadow = false;
    if (o.material && o.material.transparent) o.renderOrder = -20; // must draw before the water film
  });
  return { group, clone };
}

export function create(ctx) {
  const t0 = performance.now();
  const LOG = params.has('flatslog');
  let tl = t0;
  const T = (label) => { if (LOG) { const n = performance.now(); console.log(`FLATS ${label} ${(n - tl).toFixed(0)}ms`); tl = n; } };

  const world = new World(meta.id, {
    movement: 'walk',
    exposure: 1.15,
    bounds: 160,
    spill: new THREE.Color(1.0, 0.6, 0.62), spillIntensity: 1.25,
    bloom: { strength: 0.3, radius: 0.6, threshold: 1.0 },
  });
  world.surface = 'water';
  world.ground = () => 0;
  const scene = world.scene;
  scene.fog = new THREE.FogExp2(new THREE.Color(0.24, 0.17, 0.3), 0.0026);

  /* ---------------- sky + water ---------------- */
  SKY_U.uClouds.value = bakeClouds();
  T('clouds');
  const sky = flatsSky();
  const water = flatsWater();
  world.add(sky, water.mesh);

  /* ---------------- light: blue-hour sky + a warm afterglow from the west ---------------- */
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.22, 0.23, 0.46), new THREE.Color(0.26, 0.2, 0.38), 0.45);
  const glow = new THREE.DirectionalLight(new THREE.Color(1.0, 0.55, 0.36), 0.55);
  glow.position.copy(GLOW).multiplyScalar(60);
  world.add(hemi, glow, glow.target);
  // (the sky's image-based light is evaluated analytically in every material: see patchProp)
  const gateMats = {
    frameMat: patchProp(new THREE.MeshPhysicalMaterial({ color: 0x0d0d0e, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 }), { noise: false, env: 1.4 }),
    trimMat: patchProp(new THREE.MeshStandardMaterial({ color: 0xd2a764, roughness: 0.34, metalness: 1 }), { noise: false, env: 1.6 }),
    doorMat: patchProp(new THREE.MeshStandardMaterial({ color: 0xc4c4ca, roughness: 0.3, metalness: 1 }), { noise: false, env: 1.6 }),
  };
  T('light+env');

  /* ---------------- the gate, and its reflection ---------------- */
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, ...gateMats });
  const landingMirror = mirrorOf(world.landing.group);
  world.add(landingMirror.group);
  const kids = world.landing.group.children;
  const doorPairs = world.landing.doors.map((d) => [d, landingMirror.clone.children[kids.indexOf(d)]]);
  // the warm cab light seen in the reflection of the open doorway
  const cabGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.78, 0.52).multiplyScalar(1.3), transparent: true, opacity: 0, depthWrite: false, fog: false });
  const cabGlow = new THREE.Mesh(new THREE.PlaneGeometry(CAB.doorW, CAB.doorH), cabGlowMat);
  cabGlow.position.set(0, CAB.doorH / 2, 0.03);
  cabGlow.rotation.y = Math.PI;
  cabGlow.renderOrder = -20;
  landingMirror.clone.add(cabGlow);

  /* ---------------- a table set for one, facing the end of the world ---------------- */
  const set = tableForOne();
  const TX = -1.05, TZ = -8.4, TR = -0.95; // seen three-quarter on from the cab, the chair turned to the storm
  set.group.position.set(TX, 0, TZ);
  set.group.rotation.y = TR;
  world.add(set.group);
  world.add(mirrorOf(set.group).group);
  world.addCircle(TX, TZ, 0.5);
  world.addCircle(TX + Math.sin(TR) * 0.62, TZ + Math.cos(TR) * 0.62, 0.3);
  T('table');

  /* ---------------- someone stepped out of their shoes and walked on ---------------- */
  const shoes = pairOfShoes();
  shoes.position.set(-0.5, 0, -3.2);
  shoes.rotation.y = 0.18;
  world.add(shoes);
  world.add(mirrorOf(shoes).group);
  world.addCircle(-0.5, -3.2, 0.16);

  /* ---------------- a stranded rowboat ---------------- */
  const boat = rowboat();
  boat.position.set(-15.5, -0.035, -31);
  boat.rotation.set(0, 0.95, 0.14);
  world.add(boat);
  world.add(mirrorOf(boat).group);
  world.addBox(new THREE.Matrix4().makeRotationY(0.95).setPosition(-15.5, 0.4, -31), v3(1.4, 0.8, 4.3));
  T('boat');

  /* ---------------- salt harvest mounds in rows ---------------- */
  const rnd = mulberry32(99);
  const mounds = [];
  const row = (x0, z0, dx, dz, n, sc = 1) => { for (let i = 0; i < n; i++) if (rnd() > 0.08) mounds.push([x0 + dx * i + (rnd() - 0.5) * 0.6, z0 + dz * i + (rnd() - 0.5) * 0.6, sc * (0.8 + rnd() * 0.35)]); };
  for (let r = 0; r < 4; r++) row(30 + r * 2.5, -56 - r * 3.4, 3.1, -1.25, 13);
  for (let r = 0; r < 3; r++) row(-74 + r * 3.0, 24 + r * 2.2, 2.9, 2.2, 11);
  for (let r = 0; r < 2; r++) row(52 + r * 2.4, 40 + r * 3.0, 2.6, -2.4, 9, 0.9);
  const salt = saltMounds(mounds);
  world.add(salt);
  world.add(mirrorOf(salt).group);
  for (const [x, z, s] of mounds) world.addCircle(x, z, 0.7 * s);
  T('mounds');

  /* ---------------- flamingos ---------------- */
  const timeU = { value: 0 };
  const fmats = flamingoMaterials(timeU);
  const waders = [];
  {
    const spots = [];
    const flock = (cx, cz, n, spread) => { for (let i = 0; i < n; i++) spots.push([cx + (rnd() - 0.5) * spread, cz + (rnd() - 0.5) * spread * 0.7, rnd() * Math.PI * 2, 0.92 + rnd() * 0.16]); };
    flock(18, -41, 8, 7); flock(-27, -60, 4, 4); flock(40, -20, 3, 3);
    flock(3.4, -21.5, 3, 2.6); // a few close enough to see from the cab, right of the table
    waders.push(v3(18, 1, -41), v3(-27, 1, -60), v3(3.4, 1, -21.5));
    const geoA = standingFlamingoGeometry(false), geoB = standingFlamingoGeometry(true);
    const mk = (geo, list) => {
      const im = new THREE.InstancedMesh(geo, fmats.standing, list.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion();
      list.forEach(([x, z, yaw, s], i) => { q.setFromAxisAngle(v3(0, 1, 0), yaw); m.compose(v3(x, -0.02, z), q, v3(s, s, s)); im.setMatrixAt(i, m); });
      im.computeBoundingSphere();
      im.name = 'waders';
      world.add(im);
      world.add(mirrorOf(im).group);
      return im;
    };
    mk(geoA, spots.filter((_, i) => i % 3 !== 0));
    mk(geoB, spots.filter((_, i) => i % 3 === 0));
    for (const [x, z] of spots) world.addCircle(x, z, 0.3);
  }
  // the flying flock: a long undulating skein low over the mirror
  const NF = 34;
  const flyGeo = flyingFlamingoGeometry();
  {
    const ph = new Float32Array(NF);
    for (let i = 0; i < NF; i++) ph[i] = rnd();
    flyGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(ph, 1));
  }
  const flyers = new THREE.InstancedMesh(flyGeo, fmats.flying, NF);
  flyers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flyers.frustumCulled = false;
  flyers.name = 'flock';
  const flyersMirror = new THREE.InstancedMesh(flyGeo, fmats.flying, NF);
  flyersMirror.instanceMatrix = flyers.instanceMatrix;
  flyersMirror.frustumCulled = false;
  const fm = new THREE.Group(); fm.matrixAutoUpdate = false; fm.matrix.copy(MIRROR); fm.add(flyersMirror);
  world.add(flyers, fm);
  const birds = [];
  for (let i = 0; i < NF; i++) birds.push({ back: i * 1.75 + rnd() * 0.8, side: Math.sin(i * 0.55) * 2.2 + (rnd() - 0.5) * 1.2, up: Math.sin(i * 1.3) * 0.45 + (rnd() - 0.5) * 0.4, s: 0.9 + rnd() * 0.2 });
  const FL = { cz: -82, rx: 120, rz: 36, y: 3.4, speed: 8.5 };
  const flockPos = (th, out) => out.set(FL.rx * Math.sin(th), FL.y + 1.1 * Math.sin(th * 2 + 1), FL.cz + FL.rz * Math.cos(th));
  const flockSpeed = (th) => Math.hypot(FL.rx * Math.cos(th), FL.rz * Math.sin(th));
  const flock = { th: -1.0, position: v3(0, 4, -50), src: null };
  if (params.has('flock')) flock.th = (Number(params.get('flock')) * FL.speed) / FL.rx;
  T('flamingos');

  /* ---------------- doorway to Low Orbit ---------------- */
  const DX = 10.5, DZ = -22.5; // ~25 m out, just outside the view from the cab
  const doorAnchor = new THREE.Matrix4().makeRotationY(Math.atan2(DX, DZ) - 0.12).setPosition(DX, 0, DZ);
  world.links = [{ to: '12', anchor: doorAnchor, style: { frameMat: gateMats.frameMat, trimMat: gateMats.trimMat } }];
  let doorwayMirrored = false;
  const mirrorDoorway = () => {
    doorwayMirrored = true;
    const g = scene.children.find((o) => o.isGroup && !o.name && o.matrixAutoUpdate === false && o.matrix.equals(doorAnchor));
    if (!g) return;
    const mo = mirrorOf(g);
    // what you would see through it, reflected: the night of orbit
    const night = new THREE.Mesh(new THREE.PlaneGeometry(CAB.doorW, CAB.doorH), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.004, 0.006, 0.018), fog: false }));
    night.position.set(0, CAB.doorH / 2, 0.02);
    night.rotation.y = Math.PI;
    mo.clone.add(night);
    world.add(mo.group);
    world.invalidate();
  };

  /* ---------------- animation ---------------- */
  const rip = water.ripples;
  let ripIdx = 0, ambIdx = 0, lastStill = 0, nextAmb = 2, nextDrip = 3;
  const lastRip = v3(1e9, 0, 0);
  const state = { lastDoor: 0, lastSeen: -10 };
  const tmp = v3(0, 0, 0), tmp2 = v3(0, 0, 0), fwd = v3(0, 0, 0), side = v3(0, 0, 0);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = v3(0, 1, 0), scl = v3(1, 1, 1);
  set.group.updateMatrixWorld(true);
  const tableWorld = set.group.localToWorld(set.candleLocal.clone());
  const dripWorld = set.group.localToWorld(v3(0.4, 0, 0.12));
  world.onUpdate((dt, t, info) => {
    if (!doorwayMirrored) mirrorDoorway();
    SKY_U.uTime.value = t;
    timeU.value = t;
    set.flameMat.uniforms.uTime.value = t;
    set.uniforms.uFlicker.value = 0.88 + 0.07 * Math.sin(t * 11.3) + 0.05 * Math.sin(t * 23.1 + 1.3) + 0.04 * Math.sin(t * 5.1);
    // doors: keep the reflection in step, spill a ripple at the threshold when they open
    for (const [a, b] of doorPairs) if (b) b.position.x = a.position.x;
    const open = world.landing.open || 0;
    cabGlowMat.opacity = Math.min(1, open * 1.5);
    const el = info.elevator;
    const doorT = el && el.current && el.current.world === world ? el.doorT : open;
    if (doorT > 0.02 && state.lastDoor <= 0.02) {
      rip[8 + (ambIdx++ % 4)].set(0.25, -0.3, t, 0.7);
      rip[8 + (ambIdx++ % 4)].set(-0.3, -0.25, t + 0.4, 0.5);
      // time the flamingo flock to cross the view a few seconds after the doors open
      if (!info.isCurrent && t - state.lastSeen > 1.0 && !params.has('flock')) {
        const thc = Math.round(flock.th / (Math.PI * 2)) * Math.PI * 2; // nearest crossing
        const ahead = (thc - flock.th) * FL.rx / FL.speed;
        if (ahead < 5 || ahead > 16) flock.th = thc - (9 * FL.speed) / FL.rx;
      }
    }
    state.lastDoor = doorT;
    state.lastSeen = t;
    // ripples from the player's own feet
    if (info.isCurrent) {
      const p = info.player.pos;
      const d = Math.hypot(p.x - lastRip.x, p.z - lastRip.z);
      if (d > 0.6) { rip[ripIdx].set(p.x, p.z, t, 1.0); ripIdx = (ripIdx + 1) % 8; lastRip.copy(p); lastStill = t; }
      else if (t - lastStill > 3.4) { rip[ripIdx].set(p.x + (Math.random() - 0.5) * 0.2, p.z + (Math.random() - 0.5) * 0.2, t, 0.35); ripIdx = (ripIdx + 1) % 8; lastStill = t; }
    }
    // a wader takes a step; a drop falls from the tablecloth
    if (t > nextAmb) {
      nextAmb = t + 1.5 + Math.random() * 3;
      const wi = Math.floor(Math.random() * waders.length), w = waders[wi], sp = wi === 2 ? 2.2 : 5;
      rip[8 + (ambIdx++ % 4)].set(w.x + (Math.random() - 0.5) * sp, w.z + (Math.random() - 0.5) * sp * 0.6, t, 0.8);
    }
    if (t > nextDrip) {
      nextDrip = t + 6 + Math.random() * 6;
      rip[8 + (ambIdx++ % 4)].set(dripWorld.x, dripWorld.z, t, 0.6);
    }
    // the flock
    flock.th += (FL.speed * dt) / flockSpeed(flock.th);
    for (let i = 0; i < NF; i++) {
      const b = birds[i];
      const th = flock.th - b.back / flockSpeed(flock.th);
      flockPos(th, tmp);
      flockPos(th + 0.002, tmp2);
      fwd.subVectors(tmp2, tmp).normalize();
      side.set(-fwd.z, 0, fwd.x);
      tmp.addScaledVector(side, b.side);
      tmp.y += b.up + Math.sin(t * 0.7 + i) * 0.15;
      mtx.lookAt(tmp, tmp2.copy(tmp).add(fwd), up);
      q.setFromRotationMatrix(mtx);
      scl.setScalar(b.s);
      mtx.compose(tmp, q, scl);
      flyers.setMatrixAt(i, mtx);
      if (i === 4) flock.position.copy(tmp);
    }
    flyers.instanceMatrix.needsUpdate = true;
    if (flock.src) flock.src.setPosition(flock.position);
  });

  /* ---------------- sound ---------------- */
  ctx.audio.registerWorld(world, {
    reverb: { seconds: 3.2, decay: 4, wet: 0.16, tone: 4200 },
    setup: flatsSoundscape(world, { flock, waders, boat: v3(-15.5, 0.4, -31), table: tableWorld }),
  });

  if (LOG) console.log(`FLATS build ${(performance.now() - t0).toFixed(0)}ms`);
  return world;
}
