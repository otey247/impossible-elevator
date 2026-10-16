import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { lobbyMaterials, blobMaterial } from './lobby/materials.js';
import { buildInterior, L } from './lobby/interior.js';
import { buildStreet, rainGlassMaterial, STREET } from './lobby/street.js';
import { lobbySound } from './lobby/sound.js';
import { dialAngle } from './lobby/textures.js';
import { M, canvas, tex } from './lobby/kit.js';
import { bakeStatic } from './abandoned/bake.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const meta = { id: 'L', label: 'L', level: 1, name: 'The Lobby', subtitle: 'Halcyon House, est. 1931', voice: 'L' };

/*
 * Halcyon House, 1931: an art-deco hotel lobby at night. Polished nero/cream marble with a
 * faked planar reflection (the whole room mirrored under a semi-transparent floor), black and
 * gold fluted columns, a tiered crystal chandelier, a sunburst window-wall with a clock and a
 * revolving door onto a rainy neon street.
 */
export function create(ctx) {
  const world = new World(meta.id, {
    movement: 'walk',
    exposure: 0.9,
    bounds: 26,
    spill: new THREE.Color(1.0, 0.7, 0.42), spillIntensity: 0.55,
    bloom: { strength: 0.32, radius: 0.6, threshold: 1.0 },
  });
  world.surface = 'stone';
  world.ground = () => 0;
  const scene = world.scene;
  scene.fog = new THREE.FogExp2(0x0d0a09, 0.011);

  const mats = lobbyMaterials(L);
  const blob = blobMaterial();
  const interior = buildInterior(world, mats, { blob });
  const { animated: A } = interior;
  const street = buildStreet(world, {});
  const S = street.anim;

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
  const jambMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.42, 0.29, 0.16), metalness: 1, roughness: 0.38, envMapIntensity: 1.4 });
  const landing = createLanding(world, new THREE.Matrix4(), {
    label: meta.label, frameMat: mats.stoneBlack, trimMat: mats.gold, doorMat: jambMat, backFinish: 'none',
  });
  // etched leaves on the lobby face (group order: px, nx, py, ny, pz, nz; nz faces the lobby)
  landing.doors.forEach((d, i) => {
    const etch = i === 0 ? A.etchRight : A.etchLeft; // doors[0] is anchor -x = the viewer's right
    d.material = [mats.goldSatin, mats.goldSatin, mats.goldSatin, mats.goldSatin, mats.goldSatin, etch];
  });
  world.landing = landing;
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
  scene.add(new THREE.HemisphereLight(0x40342a, 0x0a0806, 0.55));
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

  /* ---------------- environment (for gold, crystal and lacquer) ---------------- */
  {
    const env = new THREE.Scene();
    const box = new THREE.Mesh(new THREE.BoxGeometry(18, 7.6, 21), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.034, 0.024), side: THREE.BackSide }));
    box.position.set(0, 3.8, -10.5); env.add(box);
    const glow = (w, h, x, y, z, ry, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.y = ry; env.add(m); };
    const ch = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.7, 1.5) }));
    ch.position.set(0, 5.0, L.chZ); env.add(ch);
    for (const z of [-2.2, -6.6, -11, -15.4, -19.4]) for (const s of [-1, 1]) glow(1.2, 1.4, s * 8.95, 3.6, z, Math.PI / 2, new THREE.Color(1.6, 1.05, 0.6));
    for (const s of [-1, 1]) glow(17, 0.3, 0, 7.05, s > 0 ? -0.1 : -20.9, 0, new THREE.Color(1.2, 0.8, 0.45));
    for (const s of [-1, 1]) glow(0.3, 0.3, s * 8.9, 7.05, -10.5, Math.PI / 2, new THREE.Color(1.2, 0.8, 0.45));
    glow(7.2, 6.4, 0, 3.2, -20.95, 0, new THREE.Color(0.03, 0.04, 0.07));
    glow(1.4, 0.6, -2.4, 4.0, -20.9, 0, new THREE.Color(2.4, 0.3, 0.25));
    glow(1.2, 0.5, 2.6, 5.6, -20.9, 0, new THREE.Color(1.8, 1.4, 0.4));
    glow(1.6, 2.2, -4.5, 3.4, -20.9, 0, new THREE.Color(1.6, 0.4, 1.0));
    glow(3.4, 1.4, -8.1, 1.8, -0.1, 0, new THREE.Color(1.2, 0.85, 0.5));
    glow(0.3, 1.7, -1.55, 1.75, -0.1, 0, new THREE.Color(2.2, 1.6, 1.0));
    glow(0.3, 1.7, 1.55, 1.75, -0.1, 0, new THREE.Color(2.2, 1.6, 1.0));
    glow(0.3, 2.7, -8.95, 2.75, -11, Math.PI / 2, new THREE.Color(1.6, 1.1, 0.6));
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(18, 21), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.035, 0.026, 0.02) }));
    fl.rotation.x = -Math.PI / 2; fl.position.set(0, 0.01, -10.5); env.add(fl);
    const rt = ctx.pmrem.fromScene(env, 0.02, 0.1, 60, { size: 256, position: new THREE.Vector3(0, 2.4, -9) });
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.3;
    env.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }

  /* ---------------- fake planar reflection: the room, mirrored under the floor ---------------- */
  const mirror = new THREE.Group();
  mirror.name = 'lobby-mirror';
  mirror.scale.y = -1;
  scene.add(mirror);
  const pairs = []; // animated originals -> their mirrored twins
  const skip = new Set([A.floor, interior.decals.blob, A.bell?.hit, ...['paper', 'glassDark', 'greenGlass', 'soil', 'bakelite'].map((k) => interior.built[k])].filter(Boolean));
  const syncSet = new Set([A.hourHand, A.minHand, A.secHand, A.wings, A.record, A.bell?.plunger, ...A.needles.map((n) => n.needle)]);
  interior.room.updateMatrixWorld(true);
  const bb = new THREE.Box3(), bs = new THREE.Vector3();
  // the reflected chandelier should sparkle, not bloom: dim the brightest glows in the mirror
  skip.add(A.chandelier.air);
  const dimmed = new Map();
  const mirrorMaterial = (m) => {
    if (!m || Array.isArray(m) || !(m.isMeshBasicMaterial || m.isPointsMaterial)) return m;
    if (Math.max(m.color.r, m.color.g, m.color.b) < 1.2 && m !== A.chandelier.halo.material) return m;
    if (!dimmed.has(m)) { const d = m.clone(); d.color.multiplyScalar(0.4); dimmed.set(m, d); }
    return dimmed.get(m);
  };
  const cloneForMirror = (o) => {
    if (skip.has(o)) return null;
    if ((o.isMesh && !o.isInstancedMesh && o.matrixAutoUpdate) || o.isGroup) {
      // tiny props and things lying flat on the floor never show in the reflection
      bb.setFromObject(o);
      if (!bb.isEmpty() && (bb.getSize(bs).length() < 0.4 || bb.max.y < 0.05)) return null;
    }
    const mat = o.material;
    const transparent = mat && !Array.isArray(mat) && mat.transparent;
    if (mat && !Array.isArray(mat) && mat.visible === false) return null;
    // faint glass reads as nothing in the reflection; additive glows do get mirrored
    if (transparent && mat.blending !== THREE.AdditiveBlending && !mat.alphaTest) return null;
    let c;
    if (o.isInstancedMesh) {
      c = new THREE.InstancedMesh(o.geometry, o.material, o.count);
      c.instanceMatrix = o.instanceMatrix;
      if (o.boundingSphere) c.boundingSphere = o.boundingSphere.clone();
    } else if (o.isMesh) c = new THREE.Mesh(o.geometry, mirrorMaterial(o.material));
    else if (o.isPoints) c = new THREE.Points(o.geometry, mirrorMaterial(o.material));
    else if (o.isSprite) c = new THREE.Sprite(o.material);
    else if (o.isGroup || o.type === 'Object3D') c = new THREE.Group();
    else return null;
    c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale);
    c.matrixAutoUpdate = o.matrixAutoUpdate;
    if (!o.matrixAutoUpdate) c.matrix.copy(o.matrix);
    c.frustumCulled = o.frustumCulled;
    c.castShadow = false; c.receiveShadow = true;
    c.renderOrder = transparent ? -2 : o.renderOrder;
    if (syncSet.has(o)) pairs.push([o, c]);
    for (const ch of o.children) { const cc = cloneForMirror(ch); if (cc) c.add(cc); }
    return c;
  };
  for (const ch of interior.room.children) { const c = cloneForMirror(ch); if (c) mirror.add(c); }
  // the landing gate and its doors seen in the floor (proxy shell with a glowing doorway)
  for (const m of Object.values(interior.proxies)) { m.castShadow = false; m.receiveShadow = true; mirror.add(m); }
  // through-the-glass glow for the mirrored windows (the street itself is not mirrored)
  {
    const gt = windowGlowTexture();
    const gm = new THREE.MeshBasicMaterial({ map: gt, color: new THREE.Color(1.15, 1.05, 1.0) });
    const add = (w, h, x, y, z, u0, u1) => {
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + uv.getX(i) * (u1 - u0));
      const m = new THREE.Mesh(g, gm); m.position.set(x, y, z); mirror.add(m);
    };
    add(L.win.x1 * 2, L.win.y1, 0, L.win.y1 / 2, L.win.z + 0.08, 0.3, 0.7);
    for (const s of [-1, 1]) {
      const sw = L.side, h = sw.y1 - sw.y0;
      const u = 0.5 + s * 0.38;
      add(sw.w, h, s * sw.xc, sw.y0 + h / 2, L.win.z + 0.08, u - 0.06, u + 0.06);
    }
  }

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
  const car = S.car, LP = S.lights.LP, LC = S.lights.LC, carL = S.lights.carL, NE = S.lights.neon;
  const neonBase = Object.fromEntries(Object.entries(NE).map(([k, i]) => [k, LC[i].clone()]));
  const roxyCol = S.roxy.material.color.clone(), openCol = S.open.material.color.clone(), barCol = S.bar.material.color.clone();
  const CLOCK0 = 23 * 3600 + 58 * 60 + 5; // fictional time: three minutes to midnight
  let lastHour = Math.floor(CLOCK0 / 3600);
  let needleAngle = dialAngle('L');
  let wingSpeed = 0.0, nextPush = 18;
  const ROAD_Y = -0.14;
  const tmp = new THREE.Vector3();
  const H = 0.95 + ROAD_Y;

  world.onUpdate((dt, t, info) => {
    /* chandelier + crystal sparkle */
    A.chandelier.uTime.value = t;
    chLight.intensity = 90 * (1 + Math.sin(t * 2.3) * 0.006 + Math.sin(t * 5.1) * 0.004);

    /* the clock */
    const cs = CLOCK0 + t;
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

    /* glass + street */
    glassMat.uniforms.uTime.value = t;
    S.sky.uniforms.uTime.value = t;
    for (const g of S.ground) g.uniforms.uTime.value = t;
    S.rain.uniforms.uTime.value = t;
    S.chaser.uniforms.uTime.value = t;
    if (info.camera) S.chaser.uniforms.uScale.value = (ctx.renderer.domElement.height / 2) / Math.tan(THREE.MathUtils.degToRad(info.camera.fov / 2));
    for (let i = 0; i < S.beams.length; i++) {
      const b = S.beams[i];
      b.rotation.set(0, 0, 0);
      b.rotateY(t * 0.11 + i * 2.2);
      b.rotateZ(0.38 + Math.sin(t * 0.17 + i) * 0.18);
    }
    S.beacon.visible = (t % 2.4) < 0.5;
    // neon: ROXY hums, OPEN ALL NIGHT stutters, the bar sign breathes
    const roxyK = 0.92 + Math.sin(t * 50) * 0.03;
    const stut = Math.sin(t * 0.9) > 0.86 ? (Math.sin(t * 61) > 0 ? 1 : 0.15) : 1;
    const barK = 0.9 + Math.sin(t * 1.3) * 0.08;
    S.roxy.material.color.copy(roxyCol).multiplyScalar(roxyK);
    S.open.material.color.copy(openCol).multiplyScalar(stut);
    S.bar.material.color.copy(barCol).multiplyScalar(barK);
    LC[NE.roxy].copy(neonBase.roxy).multiplyScalar(roxyK);
    LC[NE.open].copy(neonBase.open).multiplyScalar(stut);
    LC[NE.bar].copy(neonBase.bar).multiplyScalar(barK);

    /* a passing car every so often */
    if (car.t < 0 && t > car.next) {
      car.t = 0; car.dir = Math.random() < 0.5 ? 1 : -1;
      car.lane = car.dir > 0 ? STREET.laneA : STREET.laneB;
      car.speed = 9 + Math.random() * 5;
      car.group.visible = true;
      car.group.rotation.y = car.dir > 0 ? 0 : Math.PI;
      car.group.position.set(-car.dir * 48, ROAD_Y, car.lane);
      if (snd.ready) snd.carPass(96 / car.speed);
    }
    if (car.t >= 0) {
      car.t += dt;
      const g = car.group;
      g.position.x += car.dir * car.speed * dt;
      const x = g.position.x, d = car.dir;
      for (let k = 0; k < 2; k++) {
        const sz = (k ? 0.55 : -0.55) * d;
        LP[carL[k]].set(x + d * 2.3, H + 0.15, car.lane + sz, 1.1); LC[carL[k]].set(3.4, 3.1, 2.6);
        LP[carL[k + 2]].set(x - d * 2.2, H, car.lane + sz, 0.8); LC[carL[k + 2]].set(1.6, 0.08, 0.04);
      }
      carLight.position.set(x + d * 3.5, 1.1, -22.6);
      carLight.intensity = 26 * THREE.MathUtils.smoothstep(14 - Math.abs(x), 0, 10);
      if (snd.ready && snd.car) snd.car.setPosition(tmp.set(x, 0.6, car.lane));
      if (Math.abs(x) > 50) {
        car.t = -1; car.next = t + 9 + Math.random() * 16; g.visible = false; carLight.intensity = 0;
        for (const i of carL) LP[i].y = -50;
      }
    }

    /* mirrored twins of animated objects */
    for (const [o, c] of pairs) { c.position.copy(o.position); c.quaternion.copy(o.quaternion); }
  });

  ctx.audio.registerWorld(world, { reverb: { seconds: 2.6, decay: 2.5, wet: 0.25, tone: 4500 }, setup: snd.setup });
  return world;
}

/** What the mirrored windows show: wet night street glow with neon smudges. */
function windowGlowTexture() {
  const W = 512, H = 256, c = canvas(W, H), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#07080d'); g.addColorStop(0.45, '#0e0c10'); g.addColorStop(0.8, '#1d130f'); g.addColorStop(1, '#2a1a12');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const blob = (bx, by, r, col, a) => {
    const rg = x.createRadialGradient(bx, by, 0, bx, by, r);
    rg.addColorStop(0, col.replace('A', a)); rg.addColorStop(1, col.replace('A', 0));
    x.fillStyle = rg; x.fillRect(bx - r, by - r, r * 2, r * 2);
  };
  blob(W * 0.08, H * 0.42, 60, 'rgba(255,80,170,A)', 0.55);
  blob(W * 0.2, H * 0.5, 40, 'rgba(255,190,110,A)', 0.6);
  blob(W * 0.43, H * 0.43, 34, 'rgba(255,60,40,A)', 0.6);
  blob(W * 0.52, H * 0.66, 70, 'rgba(255,170,90,A)', 0.45);
  blob(W * 0.6, H * 0.18, 30, 'rgba(255,210,80,A)', 0.5);
  blob(W * 0.8, H * 0.5, 40, 'rgba(255,190,110,A)', 0.6);
  blob(W * 0.93, H * 0.35, 60, 'rgba(70,230,230,A)', 0.45);
  // the near kerb and wet pavement
  x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, H * 0.86, W, H * 0.14);
  return tex(c, { clamp: true });
}
