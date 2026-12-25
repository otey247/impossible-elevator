import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { settings } from '../core/settings.js';
import { loadBytes } from '../core/assets.js';
import { mulberry32 } from '../core/noise.js';
import { CAB } from '../cab/cab.js';
import { loadSky, bindSky, flatsSky, skyEnvironment, skyAmbient, dirAzEl, SKY_U, SUN_AZ } from './flats/sky.js';
import { flatsWater, reflected, onlyReflected } from './flats/water.js';
import { tableForTwo, CANDLE, shoes, rowboat, telegraphLine, lostGates, saltHeaps, prop } from './flats/props.js';
import { standingFlamingoGeometry, flyingFlamingoGeometry, flamingoMaterials } from './flats/flamingo.js';
import { nightCity } from './flats/city.js';
import { stageTrade, watcher } from './flats/trade.js';
import { flatsSoundscape } from './flats/sound.js';
import clothUrl from '../assets/flats/cloth.bin?url';

export const meta = { id: '9', label: '9', level: 9, name: 'The Mirror Flats', subtitle: 'Where the sky has a floor', voice: '9' };

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

export async function load(ctx) {
  const [sky, cloth] = await Promise.all([loadSky(ctx), loadBytes(clothUrl)]);
  return { ...sky, cloth: new Int16Array(cloth) };
}

export function create(ctx) {
  const { assets, quality } = ctx, high = quality === 'high';
  const world = new World(meta.id, {
    movement: 'walk',
    exposure: 0.84,
    bounds: 160,
    spill: new THREE.Color(1.0, 0.56, 0.30), spillIntensity: 1.15,
    bloom: { strength: 0.2, radius: 0.75, threshold: 1.1 },
  });
  world.grade = { contrast: 1.16, saturation: 1.05, shadows: new THREE.Color(0.95, 0.98, 1.08), highlights: new THREE.Color(1.03, 1.0, 0.97), ao: 0.85, aoRadius: 0.5 };
  world.surface = 'water';
  world.ground = () => 0;

  /* ---------------- the sky lights everything ---------------- */
  bindSky(assets);
  world.scene.environment = skyEnvironment(ctx.pmrem);
  const { ambient, side } = skyAmbient(assets.gradient);
  const sunlight = new THREE.DirectionalLight(new THREE.Color(1.0, 0.40, 0.12), 3.6);
  const TABLE = v3(0.62, 0, -7.9), TURN = -0.10;
  sunlight.position.copy(TABLE).addScaledVector(dirAzEl(SUN_AZ, 2.2), 12);
  sunlight.target.position.copy(TABLE).setY(0.6);
  if (high) {
    sunlight.castShadow = true;
    sunlight.shadow.mapSize.set(1024, 1024);
    Object.assign(sunlight.shadow.camera, { left: -1.7, right: 1.7, top: 1.0, bottom: -1.0, near: 6, far: 18 });
    sunlight.shadow.normalBias = 0.012; sunlight.shadow.bias = -0.0008;
  }
  const flame = new THREE.PointLight(new THREE.Color(1.0, 0.50, 0.17), 0.55, 9, 2);
  // by night: the city's sky from above, and from below the day that is left in the water
  const afterglow = new THREE.HemisphereLight(new THREE.Color(0.24, 0.33, 0.72), new THREE.Color(1.0, 0.46, 0.20), 0);
  world.add(sunlight, sunlight.target, flame, afterglow);

  /* ---------------- the gate ---------------- */
  const gateMats = {
    frameMat: prop(new THREE.MeshPhysicalMaterial({ color: 0x121215, roughness: 0.55, specularIntensity: 0.32 })),
    trimMat: prop(new THREE.MeshStandardMaterial({ color: 0xd2a764, roughness: 0.34, metalness: 1 })),
    doorMat: prop(new THREE.MeshStandardMaterial({ color: 0x5a5a60, roughness: 0.62, metalness: 1 })),
  };
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, ...gateMats });
  reflected(world.landing.group);
  // the water cannot see through a portal: it is told what light stands in each opening, from floor to lintel
  const opening = (stops, anchor) => {
    const g = new THREE.PlaneGeometry(CAB.doorW, CAB.doorH, 1, 24).rotateY(Math.PI).translate(0, CAB.doorH / 2, 0.02), p = g.attributes.position, colors = [], c = new THREE.Color();
    for (let i = 0; i < p.count; i++) { const h = p.getY(i) / CAB.doorH * (stops.length - 1), k = Math.min(Math.floor(h), stops.length - 2); colors.push(...c.setRGB(...stops[k]).lerp(new THREE.Color(...stops[k + 1]), h - k).toArray()); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
    if (anchor) m.applyMatrix4(anchor);
    world.add(onlyReflected(m));
    return m;
  };
  const cabGlow = opening([[0.62, 0.50, 0.36], [0.20, 0.10, 0.045], [0.13, 0.062, 0.028], [0.09, 0.055, 0.035], [0.12, 0.10, 0.075], [0.55, 0.42, 0.27]]);

  /* ---------------- things people left ---------------- */
  const timeU = { time: { value: 0 }, flicker: { value: 1 } };
  const table = tableForTwo(assets.cloth, timeU);
  table.position.copy(TABLE); table.rotation.y = TURN;
  table.updateMatrixWorld(true);
  world.add(reflected(table));
  const candle = table.localToWorld(CANDLE.clone());
  flame.position.copy(candle).add(v3(0, 0.05, 0));
  world.addCircle(TABLE.x, TABLE.z, 0.52);
  for (const [x, z] of [[-0.80, 0.03], [0.93, 0.16]]) { const c = table.localToWorld(v3(x, 0, z)); world.addCircle(c.x, c.z, 0.26); }

  const pair = shoes();
  pair.position.set(1.9, 0.004, -8.6); pair.rotation.y = 0.35;
  world.add(reflected(pair));
  world.addCircle(1.9, -8.6, 0.3);

  const BOAT = v3(-7.6, -0.05, -14.2), BOATYAW = 0.62;
  const boat = rowboat();
  boat.position.copy(BOAT); boat.rotation.set(0.01, BOATYAW, 0.13);
  world.add(reflected(boat));
  world.addBox(new THREE.Matrix4().makeRotationY(BOATYAW).setPosition(BOAT.x, 0.4, BOAT.z), v3(1.5, 0.8, 4.4));

  const line = telegraphLine({ from: v3(-10.6, 0, -21), az: THREE.MathUtils.degToRad(-6.4), count: high ? 40 : 24, gap: 27 });
  world.add(reflected(line.group));
  for (const p of line.spots) if (Math.hypot(p.x, p.z) < 170) world.addCircle(p.x, p.z, 0.2);

  const gates = [[-23, -1.5, -1.38, 0.020, 0.10, 0.0], [-27.6, -4.6, -1.30, -0.045, 0.34, 0.22], [-32.6, -7.2, -1.42, 0.07, 0.22, 0], [-38.4, -9.6, -1.26, -0.025, 0.62, 0], [-45, -12.4, -1.35, 0.11, 0.95, 0], [-52.6, -14.6, -1.3, -0.03, 1.5, 0]];
  world.add(reflected(lostGates(gates)));
  for (const [x, z, yaw] of gates) world.addBox(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 1, z), v3(2.2, 2.6, 0.5));

  const rnd = mulberry32(99), heaps = [];
  const row = (x0, z0, dx, dz, n, s = 1) => { for (let i = 0; i < n; i++) if (rnd() > 0.08) heaps.push([x0 + dx * i + (rnd() - 0.5) * 0.7, z0 + dz * i + (rnd() - 0.5) * 0.7, s * (0.8 + rnd() * 0.4)]); };
  for (let r = 0; r < 4; r++) row(24 + r * 2.6, -13 - r * 3.6, 3.4, -1.3, 13);
  for (let r = 0; r < 3; r++) row(-60 + r * 3.0, 24 + r * 2.4, 3.1, 2.2, 11);
  for (let r = 0; r < 2; r++) row(30 + r * 2.6, 34 + r * 3.2, 2.9, -2.2, 10, 0.95);
  world.add(reflected(saltHeaps(heaps, high)));
  for (const [x, z, s] of heaps) world.addCircle(x, z, 0.8 * s);

  /* ---------------- flamingos ---------------- */
  const awake = { value: v3(0, 0, 0) }, birdsMat = flamingoMaterials(timeU.time, awake), waders = [];
  {
    const spots = [], flock = (cx, cz, n, w) => { for (let i = 0; i < n; i++) spots.push([cx + (rnd() - 0.5) * w, cz + (rnd() - 0.5) * w * 0.7, rnd() * Math.PI * 2, 0.92 + rnd() * 0.16]); };
    flock(15, -33, 9, 9); flock(-30, -52, 5, 6); flock(44, -8, 5, 6);
    flock(4.4, -21.5, 4, 3.4); // a few near enough to see from the elevator, beyond the table
    waders.push(v3(15, 1, -33), v3(-30, 1, -52), v3(4.4, 1, -21.5));
    [false, true].forEach((oneLeg) => {
      const list = spots.filter((_, i) => (i % 3 === 0) === oneLeg), m = new THREE.Matrix4(), q = new THREE.Quaternion();
      const im = new THREE.InstancedMesh(standingFlamingoGeometry(oneLeg), birdsMat.standing, list.length);
      list.forEach(([x, z, yaw, s], i) => im.setMatrixAt(i, m.compose(v3(x, -0.02, z), q.setFromAxisAngle(v3(0, 1, 0), yaw), v3(s, s, s))));
      im.computeBoundingSphere(); im.name = 'waders';
      world.add(reflected(im));
    });
    for (const [x, z] of spots) world.addCircle(x, z, 0.3);
  }
  // one stands by itself near the table; its reflection has a will of its own (see trade.js)
  const bird = watcher();
  world.add(bird.above.mesh, bird.below.mesh);
  world.addCircle(bird.at.x, bird.at.z, 0.5);
  // the flying flock: a long undulating skein low over the mirror
  const NF = high ? 34 : 20;
  const flyGeo = flyingFlamingoGeometry();
  flyGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(Float32Array.from({ length: NF }, () => rnd()), 1));
  const flyers = new THREE.InstancedMesh(flyGeo, birdsMat.flying, NF);
  flyers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  flyers.frustumCulled = false;
  flyers.name = 'flock';
  world.add(reflected(flyers));
  const birds = [];
  for (let i = 0; i < NF; i++) birds.push({ back: i * 1.75 + rnd() * 0.8, side: Math.sin(i * 0.55) * 2.2 + (rnd() - 0.5) * 1.2, up: Math.sin(i * 1.3) * 0.45 + (rnd() - 0.5) * 0.4, s: 0.9 + rnd() * 0.2 });
  const FL = { cz: -82, rx: 120, rz: 36, y: 4.4, speed: 8.5 };
  const flockPos = (th, out) => out.set(FL.rx * Math.sin(th), FL.y + 1.1 * Math.sin(th * 2 + 1), FL.cz + FL.rz * Math.cos(th));
  const flockSpeed = (th) => Math.hypot(FL.rx * Math.cos(th), FL.rz * Math.sin(th));
  const flock = { th: -1.0, position: v3(0, 4, -50), src: null };
  if (params.has('flock')) flock.th = (Number(params.get('flock')) * FL.speed) / FL.rx;

  /* ---------------- sky and water ---------------- */
  const water = flatsWater({ salt: assets.salt, ambient, side, quality, lamps: { candle, candleLight: v3(1.0, 0.44, 0.13).multiplyScalar(0.5) } });
  const city = nightCity({ quality });
  world.add(flatsSky(), water.mesh, city.mesh);
  for (const l of [sunlight, flame, afterglow]) reflected(l);
  // night may have fallen here and not in the water, or the other way round
  const lights = { above: 0, below: 0 }, light = (night) => { sunlight.intensity = 3.6 * (1 - night) ** 2; world.scene.environmentIntensity = 1 - 0.93 * night; afterglow.intensity = 0.42 * night; };
  water.reflection.before = () => light(lights.below);
  water.reflection.after = () => light(lights.above);

  /* ---------------- doorway to Low Orbit ---------------- */
  const DX = 10.5, DZ = -22.5; // ~25 m out, just outside the view from the cab
  const doorAnchor = new THREE.Matrix4().makeRotationY(Math.atan2(DX, DZ) - 0.12).setPosition(DX, 0, DZ);
  world.links = [{ to: '12', anchor: doorAnchor, style: { frameMat: gateMats.frameMat, trimMat: gateMats.trimMat } }];
  let doorwaySeen = false;
  const reflectDoorway = () => { // core builds it after the floors
    const g = world.scene.children.find((o) => o.isGroup && !o.name && o.matrixAutoUpdate === false && o.matrix.equals(doorAnchor));
    if (g) { reflected(g); opening([[0.004, 0.006, 0.018], [0.004, 0.006, 0.018]], doorAnchor); }
    doorwaySeen = true;
  };

  /* ---------------- animation ---------------- */
  const rip = water.ripples, OWN = rip.length - 4; // the rest are for birds and drips
  let ripIdx = 0, ambIdx = 0, lastStill = 0, nextAmb = 2, nextFlash = 9 + Math.random() * 10, flashAt = -10;
  const lastRip = v3(1e9, 0, 0), state = { lastDoor: 0, lastSeen: -10 };
  const tmp = v3(0, 0, 0), tmp2 = v3(0, 0, 0), fwd = v3(0, 0, 0), across = v3(0, 0, 0);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = v3(0, 1, 0), scl = v3(1, 1, 1);
  const ring = (i, x, z, t, k) => rip[i].set(x, z, t, k);
  const sound = {};
  stageTrade(world, { bird, awake: awake.value, city, lights, mirror: water.reflection, sound, ring: (x, z, k) => ring(OWN + (ambIdx++ % 4), x, z, SKY_U.uTime.value, k) });
  world.onUpdate((dt, t, info) => {
    light(lights.above);
    if (!doorwaySeen) reflectDoorway();
    SKY_U.uTime.value = timeU.time.value = t;
    SKY_U.uDrift.value = 2.2 * Math.sin(t * (settings.calm ? 0.004 : 0.009));
    timeU.flicker.value = settings.calm ? 0.95 : 0.9 + 0.05 * Math.sin(t * 9.1) + 0.03 * Math.sin(t * 14.3 + 1.3) + 0.04 * Math.sin(t * 3.7);
    flame.intensity = (0.55 + 1.1 * lights.above) * timeU.flicker.value;
    // far lightning: a silent swell of light inside one storm, more than a second long, seldom
    if (t > nextFlash) { flashAt = t; nextFlash = t + 16 + Math.random() * 26; }
    const a = t - flashAt;
    SKY_U.uFlash.value = settings.calm || a > 2.4 ? 0 : 1.5 * Math.sin(Math.PI * Math.min(a / 2.4, 1)) ** 2 * (0.8 + 0.2 * Math.sin(a * 5));

    const open = world.landing.open || 0;
    cabGlow.material.color.setScalar(open);
    water.uniforms.uDoor.value = open;
    const el = info.elevator, doorT = el && el.current && el.current.world === world ? el.doorT : open;
    if (doorT > 0.02 && state.lastDoor <= 0.02) {
      ring(OWN + (ambIdx++ % 4), 0.25, -0.3, t, 0.7);
      ring(OWN + (ambIdx++ % 4), -0.3, -0.25, t + 0.4, 0.5);
      // time the flock to cross the view a few seconds after the doors open
      if (!info.isCurrent && t - state.lastSeen > 1.0 && !params.has('flock')) {
        const thc = Math.round(flock.th / (Math.PI * 2)) * Math.PI * 2; // nearest crossing
        const ahead = (thc - flock.th) * FL.rx / FL.speed;
        if (ahead < 5 || ahead > 16) flock.th = thc - (9 * FL.speed) / FL.rx;
      }
    }
    state.lastDoor = doorT;
    state.lastSeen = t;
    // rings from the visitor's own feet
    if (info.isCurrent) {
      const p = info.player.pos, d = Math.hypot(p.x - lastRip.x, p.z - lastRip.z);
      if (d > 0.68) { // one foot, then the other
        const side = (ripIdx % 2 ? 0.13 : -0.13) / d, far = d > 3;
        ring(ripIdx, p.x + (far ? 0 : (p.z - lastRip.z) * side), p.z - (far ? 0 : (p.x - lastRip.x) * side), t, 1.0); ripIdx = (ripIdx + 1) % OWN; lastRip.copy(p); lastStill = t;
      } else if (t - lastStill > 3.4) { ring(ripIdx, p.x + (Math.random() - 0.5) * 0.2, p.z + (Math.random() - 0.5) * 0.2, t, 0.35); ripIdx = (ripIdx + 1) % OWN; lastStill = t; }
    }
    // a wader takes a step
    if (t > nextAmb) {
      nextAmb = t + 1.5 + Math.random() * 3;
      const wi = Math.floor(Math.random() * waders.length), w = waders[wi], sp = wi === 2 ? 2.6 : 6;
      ring(OWN + (ambIdx++ % 4), w.x + (Math.random() - 0.5) * sp, w.z + (Math.random() - 0.5) * sp * 0.6, t, 0.8);
    }
    // the flock
    flock.th += (FL.speed * dt) / flockSpeed(flock.th);
    for (let i = 0; i < NF; i++) {
      const b = birds[i], th = flock.th - b.back / flockSpeed(flock.th);
      flockPos(th, tmp);
      flockPos(th + 0.002, tmp2);
      fwd.subVectors(tmp2, tmp).normalize();
      across.set(-fwd.z, 0, fwd.x);
      tmp.addScaledVector(across, b.side);
      tmp.y += b.up + Math.sin(t * 0.7 + i) * 0.15;
      mtx.lookAt(tmp, tmp2.copy(tmp).add(fwd), up);
      flyers.setMatrixAt(i, mtx.compose(tmp, q.setFromRotationMatrix(mtx), scl.setScalar(b.s)));
      if (i === 4) flock.position.copy(tmp);
    }
    flyers.instanceMatrix.needsUpdate = true;
    if (flock.src) flock.src.setPosition(flock.position);
  });

  /* ---------------- sound ---------------- */
  ctx.audio.registerWorld(world, {
    reverb: { seconds: 3.2, decay: 4, wet: 0.16, tone: 4200 },
    setup: flatsSoundscape(world, { sound, flock, waders, boat: v3(BOAT.x, 0.4, BOAT.z), table: candle }),
  });
  return world;
}
