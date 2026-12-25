import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { seenThrough } from '../core/portal.js';
import * as TX from './library/textures.js';
import {
  P, AF, SD, AB, AI, HC, ZC, HW, HH, Z1, HZ0, HZ1, HZM, STAIR, LEVELS, T30, PW, ARCH, GLOBE_PHI,
  sideM, Batch, buildGalleryLevel, buildHallLevel, realBalusters, levelMatrices,
} from './library/build.js';
import { createLampLighting, voidDome, shaftGLSL, swayed, aged, SWAY_GLSL, SHAFT_LIGHT, FOG_COLOR, FOG_DENSITY } from './library/lamps.js';
import { layoutBooks, shelvedBooks, buildFlock, buildDust, buildHalos } from './library/books.js';
import { buildGateWall, buildClock, buildReadingTable, buildLadder, buildRope, buildSlips, doorwayGlow, doorBeam } from './library/props.js';
import { buildWhale } from './library/whale.js';
import { T } from './library/swim.js';
import { Moment, ease } from '../core/moment.js';
import { LightGrid } from '../core/gi.js';
import { loadRoom } from '../core/room.js';
import roomUrl from '../assets/library/room.webp?url';
import { loadBytes } from '../core/assets.js';
import lightUrl from '../assets/library/light.bin?url';
import whaleUrl from '../assets/library/whale.bin?url';
import { setupLibraryAudio } from './library/sound.js';

export const meta = { id: '21', label: '21', level: 21, name: 'The Infinite Library', subtitle: 'Every book. Every floor.', voice: '21' };

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const DEVQ = new URLSearchParams(location.search);
const SHAFT = { radius: AI, z0: ZC, z1: Z1, light: 13 };
// one storey of both galleries and the hallway between them; reflections follow the first gallery
const GRID = {
  min: [-7.1, 0, Z1 - 7.1], max: [7.1, P, -0.6], res: [11, 6, 22], repeat: true, far: 45,
  from: [0, 1.9, ZC], room: [[-7.6, 0, ZC - 7.5], [7.6, HC, ZC + 7.5]],
};

export const load = async () => { const [light, whale, room] = await Promise.all([loadBytes(lightUrl), loadBytes(whaleUrl), loadRoom(roomUrl)]); return { light, whale, room }; };

export function create(ctx) {
  const TM = [performance.now()];
  const world = new World(meta.id, {
    movement: 'walk', exposure: 1.05, bounds: 40,
    spill: new THREE.Color(1.0, 0.64, 0.32), spillIntensity: 0.85,
    bloom: { strength: 0.3, radius: 0.6, threshold: 1.0 },
  });
  world.surface = 'wood';
  world.ground = () => 0;

  /* ---------------- lamps (analytic, repeated on every level) ---------------- */
  const lampC = new THREE.Color(1.0, 0.63, 0.32);
  const gl = GLOBE_PHI.map((phi) => V3(Math.sin(phi) * 4.2, 2.72, Math.cos(phi) * 4.2)); // gallery-local globe positions
  const G0L = gl.map((v) => V3(v.x, v.y, v.z + ZC));
  const G1L = gl.map((v) => V3(-v.x, v.y, -v.z + Z1));
  const stairLamp = V3(STAIR.x - 0.3, 2.7, STAIR.z);
  const hallLamp = V3(0, 2.64, HZM);
  const rG0 = new THREE.Vector4(HZ0, 20, 1.3, 13), rG1 = new THREE.Vector4(-80, HZ1, 1.3, 13);
  const levelLamps = [
    ...G0L.map((pos) => ({ pos, color: lampC.clone().multiplyScalar(24), region: rG0, up: 0.3 })),
    ...G1L.map((pos) => ({ pos, color: lampC.clone().multiplyScalar(24), region: rG1, up: 0.3 })),
    { pos: hallLamp, color: lampC.clone().multiplyScalar(7), region: new THREE.Vector4(HZ1, HZ0, 2.2, 8), up: 0.35 },
    { pos: stairLamp, color: lampC.clone().multiplyScalar(6), region: new THREE.Vector4(HZM - 1.7, HZM + 1.7, 0.6, 6) },
  ];
  const sconces = [V3(-1.26, 2.4, -0.98), V3(1.26, 2.4, -0.98)];
  const tables = [{ x: -2.65, z: -13.55, ls: 1 }, { x: 2.65, z: -13.55, ls: -1 }];
  const tableLamps = tables.map((t) => V3(t.x + 0.36 * t.ls, 1.13, t.z + 0.12));
  const rS = new THREE.Vector4(HZ0, 20, 1.0, 6.5);
  const staticLamps = [
    { pos: sconces[0], color: lampC.clone().multiplyScalar(3.0), region: rS },
    { pos: sconces[1], color: lampC.clone().multiplyScalar(3.0), region: rS },
    { pos: tableLamps[0], color: new THREE.Color(1.0, 0.8, 0.52).multiplyScalar(3.2), region: rS, up: 0.05 },
    { pos: tableLamps[1], color: new THREE.Color(1.0, 0.8, 0.52).multiplyScalar(3.2), region: rS, up: 0.05 },
  ];
  const lamp = createLampLighting({ pitch: P, levelLamps, staticLamps, shaft: SHAFT });

  /* ---------------- textures + materials ---------------- */
  const wal = TX.walnutTextures({ size: 512, seed: 3 });
  TM.push(performance.now());
  const pq = TX.parquetTextures(5);
  TM.push(performance.now());
  const atlas = TX.spineAtlas();
  TM.push(performance.now());
  const bw = TX.bookWallTextures();
  TM.push(performance.now());
  const std = (o, key, age) => lamp.patch(new THREE.MeshStandardMaterial(o), age ? aged(age) : null, age ?? key);
  const M = {};
  M.walnut = std({ map: wal.map, normalMap: wal.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.42 }, null, 'wood');
  M.dark = std({ color: new THREE.Color(0.035, 0.018, 0.01), roughness: 0.55 });
  M.parquet = std({ map: pq.map, normalMap: pq.normalMap, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.3 }, null, 'floor');
  M.rug = std({ map: TX.rugTexture(), roughness: 0.95 }, null, 'rug');
  M.frieze = std({ map: TX.friezeTexture(wal.canvas), roughness: 0.42 });
  M.coffer = std({ map: TX.cofferTexture(wal.canvas), roughness: 0.6 });
  M.wall = std({ map: TX.wallTexture(), roughness: 0.9 });
  const panelTex = TX.panelTexture(wal.canvas);
  M.panel = std({ map: panelTex, roughness: 0.5 });
  M.well = std({ map: bw.map, normalMap: bw.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.62, side: THREE.BackSide }, 'b');
  M.bookwall = std({ map: bw.map, normalMap: bw.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.62 });
  M.baluster = std({ color: new THREE.Color(0.12, 0.062, 0.032), alphaMap: TX.balusterTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5 }, 'd');
  M.brass = std({ color: new THREE.Color(0.8, 0.55, 0.24), metalness: 1, roughness: 0.3 });
  M.rod = std({ color: new THREE.Color(0.8, 0.55, 0.24), metalness: 1, roughness: 0.3 }, 's');
  M.globe = std({ color: 0x000000, emissive: new THREE.Color(1.0, 0.6, 0.28), emissiveIntensity: 2.6, roughness: 0.35 }, 'g');
  M.shade = std({ color: new THREE.Color(0.6, 0.45, 0.3), emissive: new THREE.Color(1.0, 0.62, 0.3), emissiveIntensity: 0.9, roughness: 0.4, side: THREE.DoubleSide }, 'd');
  M.bulb = lamp.patchFogOnly(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.7, 0.85) }));
  M.strip = lamp.patchFogOnly(new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.2, 1.15) }));
  M.greenGlass = std({ color: new THREE.Color(0.01, 0.1, 0.04), emissive: new THREE.Color(0.03, 0.42, 0.13), emissiveIntensity: 1.3, roughness: 0.12, side: THREE.DoubleSide }, 'd');
  M.leather = std({ map: TX.leatherTexture(), roughness: 0.55 });
  M.page = std({ map: TX.pageTexture(), roughness: 0.85, side: THREE.DoubleSide }, 'd');
  M.oxblood = std({ color: new THREE.Color(0.24, 0.03, 0.022), roughness: 0.55 });
  M.greenBook = std({ color: new THREE.Color(0.03, 0.1, 0.055), roughness: 0.55 });
  M.navy = std({ color: new THREE.Color(0.035, 0.045, 0.1), roughness: 0.55 });
  M.iron = std({ color: new THREE.Color(0.02, 0.02, 0.02), metalness: 0.7, roughness: 0.35 });
  M.velvet = std({ color: new THREE.Color(0.2, 0.015, 0.015), roughness: 0.85 });
  M.clockFace = std({ map: TX.clockTexture(), roughness: 0.55 });
  // frosted globes: brighter in the middle, softer toward the rim
  {
    const prev = M.globe.onBeforeCompile;
    M.globe.onBeforeCompile = (s, r) => {
      prev(s, r);
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance *= mix(0.45, 1.25, pow(saturate(dot(normalize(normal), normalize(vViewPosition))), 0.8));`);
    };
  }
  for (const m of [M.globe, M.rod]) { // they hang, so they can swing
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => { prev(s, r); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SWAY_GLSL}`).replace('#include <begin_vertex>', '#include <begin_vertex>\n\ttransformed += sway(transformed);'); };
  }
  TM.push(performance.now());

  /* ---------------- architecture, instanced through every level ---------------- */
  const root = new THREE.Group();
  root.name = 'library';
  const LM = levelMatrices();
  {
    const A = new Batch(), S0 = new Batch(), PB = new Batch(), BAL = new Batch();
    buildGalleryLevel(M, { A, S0, PB, BAL });
    buildLadder(M, A, sideM(1), 1.1);
    A.instanced(root, LM.G, { name: 'gallery' });
    S0.instanced(root, LM.GS0, { name: 'gallery-s0' });
    PB.instanced(root, LM.GB, { name: 'bookwalls' });
    BAL.instanced(root, LM.GB, { name: 'balusters-far' });
    const RB = new Batch();
    realBalusters(M, RB);
    RB.instanced(root, [LM.g0, LM.g1], { name: 'balusters' });
    const H = new Batch(), HB = new Batch();
    buildHallLevel(M, { H, HB });
    H.instanced(root, LM.HA, { name: 'hall' });
    HB.instanced(root, LM.HB, { name: 'hall-doors' });
  }
  TM.push(performance.now());

  /* ---------------- the player's level: gate wall, books, furniture ---------------- */
  const L0 = new Batch();
  const gate = buildGateWall(M, L0);
  const tableCols = tables.map((t) => buildReadingTable(M, L0, t.x, t.z, 0, t.ls));
  buildLadder(M, L0, new THREE.Matrix4().makeTranslation(0, 0, ZC).multiply(sideM(5)), -1.4);
  buildRope(M, L0);
  L0.meshes(root, { name: 'level0' });
  const clock = buildClock(M, root);

  // real books on every shelf of both galleries at the player's level
  const runs = [...gate.runs];
  const xa = -(AF * T30 - PW), xb = AF * T30 - PW;
  const g0m = new THREE.Matrix4().makeTranslation(0, 0, ZC), g1m = LM.g1;
  for (const [gm, sides] of [[g0m, [1, 2, 3, 4, 5]], [g1m, [0, 1, 2, 3, 4, 5]]]) {
    for (const i of sides) {
      const segs = i === 3 ? [[xa, -HW / 2 - 0.14], [HW / 2 + 0.14, xb]] : [[xa, xb]];
      for (const [s0, s1] of segs) {
        const L = s1 - s0, nb = Math.max(1, Math.round(L / 1.1));
        runs.push({ m: gm.clone().multiply(sideM(i)), s0, s1, nb, bw: L / nb });
      }
    }
  }
  const layout = layoutBooks(runs, atlas, 11);
  const { mesh: books, uniforms: shelf } = shelvedBooks(layout, atlas, lamp);
  root.add(books);
  const whale = buildWhale({
    bytes: ctx.assets.whale, layout, books, atlas, lamp, quality: ctx.quality,
    eyeMats: { // the lamps on the reading tables, borrowed
      glass: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.008, 0.045, 0.022), emissive: new THREE.Color(0.03, 0.30, 0.12), emissiveIntensity: 0.03, roughness: 0.12, side: THREE.DoubleSide }),
      brass: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.55, 0.24), metalness: 1, roughness: 0.3 }),
      globe: new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.35, 0.2), emissive: new THREE.Color(1.0, 0.6, 0.28), emissiveIntensity: 1.7, roughness: 0.12 }),
    },
  });
  root.add(...whale.meshes, buildSlips(runs, layout, whale.stays, lamp));
  TM.push(performance.now());

  /* ---------------- the flock, dust and lamp haze ---------------- */
  const fog = { color: FOG_COLOR, density: FOG_DENSITY };
  const flock = buildFlock({ center: V3(0, 0, ZC), count: 170, lampsLocal: G0L, lampColor: lampC.clone().multiplyScalar(18), skyColor: SHAFT_LIGHT.clone().multiplyScalar(4.2), pitch: P, fog });
  root.add(flock.mesh);
  const dust = buildDust({ box: new THREE.Box3(V3(-6.5, -0.5, ZC - 6.8), V3(6.5, 8.0, ZC + 6.6)), lamps: [...G0L, ...sconces], lampColor: lampC.clone().multiplyScalar(30), skyColor: SHAFT_LIGHT.clone().multiplyScalar(4), shaft: V3(0, SHAFT.radius, ZC), pitch: P, fog });
  root.add(dust.points);
  const haloPts = [];
  for (let k = -LEVELS; k <= LEVELS; k++) {
    for (const p of [...G0L, ...G1L]) haloPts.push(new THREE.Vector4(p.x, p.y + k * P, p.z, 1));
    haloPts.push(new THREE.Vector4(hallLamp.x, hallLamp.y + k * P, hallLamp.z, 0.45));
  }
  for (const p of sconces) haloPts.push(new THREE.Vector4(p.x, p.y, p.z, 0.32));
  const halos = buildHalos(haloPts, { size: 0.85, color: new THREE.Color(0.15, 0.09, 0.04), fog, sway: lamp.uniforms.uSway });
  root.add(halos);
  root.add(voidDome());
  TM.push(performance.now());
  world.scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

  /* ---------------- the elevator gate, set into the shelving ---------------- */
  const gateWal = TX.walnutVariant(wal.canvas, { size: 512, shade: 0.45 });
  const frameMat = lamp.patch(new THREE.MeshPhysicalMaterial({ map: gateWal.map, color: 0xffffff, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 }), null, 'p');
  const doorMat = lamp.patch(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.33, 0.15), metalness: 1, roughness: 0.32 }));
  world.add(root);
  TM.push(performance.now());
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, frameMat, doorMat, backFinish: 'none' });
  TM.push(performance.now());

  /* ---------------- doorway to the Polar Night (cold light into the warm hall) ---------------- */
  const doorX = -HW / 2 - 0.24;
  // The doorway sits in the hallway's side wall, so from the galleries it can only be seen
  // through one of the hallway's two mouths. Skipping the Polar Night when it is walled off
  // saves ~300k triangles in most library views.
  const mx = HW / 2 + 0.005, my = HH + 0.02; // hallway walls stand exactly at ±HW/2; a hair generous so no sliver in sight is lost
  const mouth = (z) => [V3(-mx, -0.1, z), V3(mx, -0.1, z), V3(mx, my, z), V3(-mx, my, z)];
  const mouths = { near: mouth(HZ0), far: mouth(HZ1) };
  const sees = (c, portal) => {
    if (c.z > HZ0 + 0.05) return seenThrough(c, portal, mouths.near);
    if (c.z < HZ1 - 0.05) return seenThrough(c, portal, mouths.far);
    return true;
  };
  world.links = [{ to: '44', anchor: new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(doorX, 0, HZM), style: { frameMat }, sees }];
  const coldC = new THREE.Color(0.45, 0.68, 1.0);
  const cold = new THREE.SpotLight(coldC, 30, 7, 0.95, 0.85, 2);
  cold.position.set(-1.12, 2.05, HZM);
  cold.target.position.set(1.3, 0.2, HZM);
  world.add(cold, cold.target);
  const glow = doorwayGlow(-HW / 2, HZM, coldC.clone().multiplyScalar(0.5));
  const beam = doorBeam(-HW / 2, HZM, coldC.clone().multiplyScalar(0.05));
  world.add(glow, beam);

  /* ---------------- bounced light, reflections and the air ---------------- */
  world.scene.add(new LightGrid(GRID, ctx.assets.light));
  const restless = [halos, dust.points, flock.mesh, glow, beam, ...whale.meshes];
  world.gi = {
    spec: GRID,
    pictures: { 'library/room': () => ({ from: GRID.from, hide: restless }) },
    prepare() {
      for (const o of restless) o.visible = false;
      // five storeys are as many as a probe can see
      const m = new THREE.Matrix4(), at = new THREE.Vector3();
      root.traverse((o) => {
        if (!o.isInstancedMesh || o === books) return;
        let n = 0;
        for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); if (Math.abs(at.setFromMatrixPosition(m).y) < 2.5 * P) o.setMatrixAt(n++, m); }
        o.count = n; o.instanceMatrix.needsUpdate = true;
      });
    },
  };
  world.scene.environment = ctx.assets.room(ctx.pmrem);
  world.volume = {
    far: 42, steps: 28,
    uniforms: {
      uTime: { value: 0 }, uShaft: { value: SHAFT_LIGHT.clone().multiplyScalar(1.5) }, uLampC: { value: lampC.clone().multiplyScalar(0.7) },
      uGlobes: { value: [...G0L, ...G1L] },
    },
    glsl: /* glsl */`
      uniform float uTime; uniform vec3 uShaft, uLampC, uGlobes[8];
      ${shaftGLSL(SHAFT)}
      float streaks(vec2 p) { // slow beams within the shaft
        return 0.35 + 1.1 * smoothstep(-0.1, 0.9, sin(p.x * 2.3 + 1.6 * sin(p.y * 1.4 + uTime * 0.05) + uTime * 0.03) * sin(p.y * 2.0 - 1.3 * sin(p.x * 1.1 - uTime * 0.04)));
      }
      vec4 volumeAt(vec3 p, vec3 dir) {
        if (p.z > -0.36) return vec4(0.0);
        float d = 0.014;
        vec2 slant = p.xz - vec2(0.12, 0.08) * mod(p.y, ${P.toFixed(2)});
        vec3 l = uShaft * libShaft(p, 0.35) * streaks(slant) * (0.4 + 0.6 * abs(dir.y) + 0.5 * smoothstep(-4.0, 20.0, p.y));
        vec3 q = vec3(p.x, mod(p.y + 0.25, ${P.toFixed(2)}) - 0.25, p.z);
        int first = p.z > ${HZM.toFixed(3)} ? 0 : 4;
        for (int i = first; i < first + 4; i++) { vec3 v = uGlobes[i] - q; l += uLampC / (dot(v, v) + 0.12); }
        return vec4(l * d, d * 0.3);
      }`,
  };
  world.grade = { contrast: 1.1, saturation: 1.1, shadows: new THREE.Color(0.94, 0.99, 1.08), highlights: new THREE.Color(1.02, 1.0, 0.95), aoRadius: 0.7 };

  /* ---------------- colliders ---------------- */
  const sideBox = (gm, i, x, z, w, d, h = 2) => world.addBox(gm.clone().multiply(sideM(i)).multiply(new THREE.Matrix4().makeTranslation(x, h / 2, z)), V3(w, h, d));
  for (const gm of [g0m, g1m]) {
    for (let i = 0; i < 6; i++) {
      sideBox(gm, i, 0, AB, 2 * AB * T30 + 0.25, 0.3, 1.1); // balustrade
      const half = AF * T30 + 0.3;
      if (i === 3) {
        sideBox(gm, i, -(half + HW / 2) / 2, AF + SD / 2, half - HW / 2, SD + 0.05);
        sideBox(gm, i, (half + HW / 2) / 2, AF + SD / 2, half - HW / 2, SD + 0.05);
      } else if (i === 0 && gm === g0m) {
        sideBox(gm, i, -(half + 1.1) / 2, AF + 0.03, half - 1.1, 0.5);
        sideBox(gm, i, (half + 1.1) / 2, AF + 0.03, half - 1.1, 0.5);
      } else sideBox(gm, i, 0, AF + SD / 2, 2 * half, SD + 0.05);
    }
  }
  const wallBox = (x, z0, z1) => world.addBox(new THREE.Matrix4().makeTranslation(x, 1.5, (z0 + z1) / 2), V3(0.2, 3, Math.abs(z1 - z0)));
  wallBox(-HW / 2 - 0.1, HZ0 + 0.4, HZM + 0.85); wallBox(-HW / 2 - 0.1, HZM - 0.85, HZ1 - 0.4);
  wallBox(HW / 2 + 0.1, HZ0 + 0.4, STAIR.z + ARCH.w / 2); wallBox(HW / 2 + 0.1, STAIR.z - ARCH.w / 2, HZ1 - 0.4);
  world.addBox(new THREE.Matrix4().makeTranslation(HW / 2 - 0.15, 0.5, STAIR.z), V3(0.3, 1, ARCH.w + 0.3)); // rope
  for (const t of tableCols) world.addBox(t.collider.m.clone().multiply(new THREE.Matrix4().makeTranslation(t.collider.off.x, t.collider.off.y, t.collider.off.z)), t.collider.size);
  {
    const lp = V3(-1.4, 0, AF - 0.95).applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, ZC).multiply(sideM(5)));
    world.addCircle(lp.x, lp.z, 0.35);
  }

  /* ---------------- the moment: the flock becomes a whale ---------------- */
  const stage = { t: -1, calm: false }, cues = [[0.3, 'stir'], [3.4, 'rise'], [10.6, 'gather'], [16.5, 'song'], [22.5, 'pass'], [29.5, 'answer'], [T.blow - 0.1, 'blow'], [42.0, 'fluke'], [46.2, 'rivers'], [50.5, 'home']];
  let cue = 0;
  world.moment = new Moment(world, {
    after: 8, length: T.end, again: 90,
    begin() { cue = -1; },
    play(t, _, { calm }) {
      if (cue < 0) { cue = 0; while (cue < cues.length && cues[cue][0] < t - 0.5) cue++; }
      if (cue < cues.length && t >= cues[cue][0]) world.userData?.cues?.[cues[cue++][1]]?.();
      stage.t = t; stage.calm = calm;
    },
    end() { stage.t = -1; },
  });
  const hung = [...G0L, ...G1L].map((v) => v.clone()), side = V3(0, 0, 0);
  const disturb = (t) => {
    // the globes swing when the books begin to stir, and again when something large goes past them
    const amp = t < 0 ? 0 : (0.13 * ease(0.6, 3, t) * (1 - ease(4, 14, t)) + 0.17 * ease(17, 21, t) * (1 - ease(27, 44, t))) * (stage.calm ? 0.4 : 1);
    lamp.uniforms.uSway.value.set(amp, Math.max(0, t));
    hung.forEach((p, i) => {
      const far = i > 3, s = far ? -1 : 1, z = far ? Z1 : ZC, g = far ? G1L[i - 4] : G0L[i];
      swayed(side.set(p.x * s, p.y, (p.z - z) * s), amp, Math.max(0, t), g); g.set(g.x * s, g.y, g.z * s + z); lamp.uniforms.uLP.value[i].copy(g);
    });
    shelf.uT.value = t; shelf.uStir.value = t < 0 ? 0 : (ease(0.4, 3, t) * (1 - ease(9, 13, t)) + 0.5 * ease(22, 24, t) * (1 - ease(26, 29, t))) * (stage.calm ? 0.5 : 1);
    flock.uniforms.uAway.value = 17 * ease(2.5, 10.5, t) * (1 - ease(45, 54.5, t));
    whale.pose(t, stage.calm);
  };

  /* ---------------- animation ---------------- */
  world.onUpdate((dt, t) => {
    disturb(stage.t);
    flock.uniforms.uTime.value = t;
    world.volume.uniforms.uTime.value = t;
    dust.uniforms.uTime.value = t;
    dust.uniforms.uPR.value = ctx.renderer.getPixelRatio();
    glow.material.uniforms.uTime.value = t;
    beam.material.uniforms.uTime.value = t;
    const s = 10 * 3600 + 8 * 60 + 20 + t;
    clock.second.rotation.z = Math.floor(s) / 60 * Math.PI * 2;
    clock.minute.rotation.z = s / 3600 * Math.PI * 2;
    clock.hour.rotation.z = s / 43200 * Math.PI * 2;
  });

  /* ---------------- sound ---------------- */
  ctx.audio.registerWorld(world, {
    reverb: { seconds: 3.6, decay: 2.6, wet: 0.32, tone: 3200 },
    setup: (audio, bus) => setupLibraryAudio(audio, bus, world, {
      shaft: V3(0, 1.5, ZC),
      clock: clock.centre,
      pageSpots: [...tableLamps.map((p) => V3(p.x, 0.9, p.z)), V3(3, 4.6, ZC - 4), V3(-2, -3.5, ZC - 3), V3(0, 1, Z1), V3(-3, 8.7, ZC + 2)],
      creakSpots: [V3(-5, 1.5, ZC + 2), V3(5, 2.5, ZC - 3), V3(STAIR.x, 1.0, STAIR.z), V3(0, 6, ZC - 5), V3(4, -3, ZC + 3)],
      farSpots: [V3(0, -14, ZC), V3(2, 16, ZC - 3), V3(0, 1, Z1 - 6)],
      whisperSpots: [V3(0, -18, ZC), V3(0, -9, ZC + 2), V3(0, 20, ZC - 2), V3(0, 1.5, Z1)],
      door: V3(doorX, 1.3, HZM),
      flockAt: flock.centreAt,
      whaleAt: (out) => whale.along(0.12, out),
    }),
  });

  TM.push(performance.now());
  if (DEVQ.has('shot')) console.log('library timings wal/pq/atlas/bw/mats/arch/books/fx/gatemat/landing/rest', TM.slice(1).map((x, i) => (x - TM[i]).toFixed(0)).join(' '));
  return world;
}
