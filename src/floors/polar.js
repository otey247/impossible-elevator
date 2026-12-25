import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { Simplex, mulberry32 } from '../core/noise.js';
import { settings } from '../core/settings.js';
import { DOOR, RIDGES, SHIP, shipW } from './polar/layout.js';
import { loadPolar } from './polar/data.js';
import { createEnv } from './polar/env.js';
import { AuroraSky } from './polar/aurora.js';
import { polarSky, polarStars, mountains, icebergs } from './polar/sky.js';
import { groundLight, snowField, blackIce, pressureRidges, mergeGeometries } from './polar/terrain.js';
import { buildShip } from './polar/ship.js';
import { spindrift, diamondDust, breath, polarHaze } from './polar/fx.js';
import { polarSoundscape } from './polar/sound.js';
import { stageVoyage } from './polar/voyage.js';

export const meta = { id: '44', label: '44', level: 44, name: 'The Polar Night', subtitle: 'Aurora over the frozen sea', voice: '44' };

/*
 * The Polar Night: a frozen fjord at forty below and dead calm. A barque has been locked in the ice
 * for a century with her stern lanterns still burning; behind her the aurora comes down over
 * mountains, bright enough to colour the snow. A warm doorway to the Infinite Library stands on
 * the ice.
 *
 * Mountains, icebergs, snow survey, ship and lantern light are simulated and path-traced offline
 * (scripts/bake/polar). Reflections: whatever can be seen in the ice has a mirrored twin below
 * y = 0 and the snow simply opens where the ice is bare, so they cost no extra render pass.
 *
 * Once a visitor has taken her for part of the landscape, she breaks out and sails over their head (polar/voyage.js).
 */
export const load = (ctx) => loadPolar(ctx);

const SHIP_LIGHT = [-32.094, -117.93, 60.117]; // square covered by shiplight.webp: x, z, size

export function create(ctx) {
  const T0 = performance.now(), { assets, quality } = ctx, high = quality === 'high';
  const world = new World(meta.id, {
    movement: 'walk', exposure: 1.0, bounds: 104,
    spill: new THREE.Color(0.35, 0.95, 0.78), spillIntensity: 0.55,
    bloom: { strength: 0.22, radius: 0.6, threshold: 1.0 },
  });
  world.surface = 'snow';
  world.userData = world.userData || {};
  world.grade = { contrast: 1.08, saturation: 1.06, ao: 0.9, aoRadius: 0.7 };
  world.ground = (x, z) => Math.max(0, assets.field.depth(x, z));

  const env = createEnv(ctx, assets), { U } = env, light = groundLight(env, assets.shipLight, SHIP_LIGHT);
  world.add(env.lights);
  world.scene.environment = env.environment;

  /* ---------- sky and horizon ---------- */
  const aurora = new AuroraSky(ctx.renderer, U, quality);
  world.add(polarSky(env), polarStars(env, { count: high ? 7000 : 3500 }), mountains(env, assets.mountains, assets.layers), icebergs(env, assets.bergs));

  /* ---------- ice, snow, ridges, ship ---------- */
  world.add(...snowField(env, assets, light), blackIce(env, light), ...pressureRidges(env, assets, light));
  const ship = buildShip(env, assets, light);
  world.add(...ship.objects);
  const turned = (x, z, yaw, y = 1.5) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  for (const rd of RIDGES) for (let i = 0; i < rd.pts.length - 1; i++) { // keep walkers on this side of the rubble
    const [x0, z0] = rd.pts[i], [x1, z1] = rd.pts[i + 1];
    world.addBox(turned((x0 + x1) / 2, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0)), new THREE.Vector3(Math.hypot(x1 - x0, z1 - z0), 5, rd.width * 0.62));
  }
  world.addBox(turned(SHIP.x, SHIP.z, SHIP.yaw), new THREE.Vector3(34, 8, 8.4));
  { // gangway, stores and sledge on the ice beside her
    const [gx, gz] = shipW(-4.6, 7.4); world.addBox(turned(gx, gz, SHIP.yaw), new THREE.Vector3(1.6, 5, 6.6));
    for (const [lx, lz, r] of [[-3.7, 11.2, 0.25], [-1.6, 9.9, 0.95], [-2.7, 8.9, 0.4], [-7.6, 11.5, 0.85]]) { const [x, z] = shipW(lx, lz); world.addCircle(x, z, r); }
  }

  /* ---------- the gate, frosted and iced ---------- */
  const frosted = (mat, key, k) => env.patch(mat, {
    key, pars: `${light}\nfloat gFrost;`, surface: /* glsl */`{
      vec3 n = toWorld(normalize(vNormal)); vec2 u = abs(n.x) > abs(n.z) ? vWPos.zy : vWPos.xy; if (abs(n.y) > 0.7) u = vWPos.xz;
      float a = pN2(u * 2.3 + 4.0) * 0.6 + pN2(u * 9.0) * 0.4, fern = texture2D(uSnowT, u * 0.55).b;
      gFrost = clamp((0.16 * a + 0.84 * smoothstep(0.55, 1.05, a * 0.45 + fern * 0.30 + 0.55 * smoothstep(1.3, 0.0, vWPos.y) + 0.35 * smoothstep(2.0, 2.9, vWPos.y))) * ${k.toFixed(2)} + smoothstep(0.55, 0.85, n.y + (a - 0.5) * 0.6), 0.0, 1.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.74, 0.82), gFrost); roughnessFactor = mix(roughnessFactor, 0.88, gFrost); metalnessFactor *= 1.0 - gFrost; }`,
    light: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * (1.0 - metalnessFactor) * auroraOn(toWorld(normal));',
  });
  const frameMat = frosted(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.055, 0.075, 0.095), roughness: 0.36, metalness: 0.35 }), 'gateF', 0.62);
  const trimMat = frosted(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.78, 0.60, 0.36), roughness: 0.3, metalness: 1 }), 'gateT', 0.5);
  const doorMat = frosted(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.17, 0.20, 0.24), roughness: 0.6, metalness: 0.5 }), 'gateD', 0.5);
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, frameMat, trimMat, doorMat });
  world.add(...gateSnow(env, light, ship.icicles));

  /* ---------- doorway to the Infinite Library ---------- */
  const ang = Math.atan2(DOOR.x, DOOR.z);
  world.links = [{ to: '21', anchor: new THREE.Matrix4().makeRotationY(ang).setPosition(DOOR.x, 0, DOOR.z), style: { frameMat, trimMat } }];

  /* ---------- air ---------- */
  world.add(spindrift(env, { count: high ? 5200 : 2200 }), diamondDust(env, { count: high ? 1800 : 800 }));
  const mist = breath(env); world.add(mist.mesh);
  world.volume = polarHaze(env, ship.lamps[ship.lamps.length - 1]);

  /* ---------- the impossible: she sails ---------- */
  world.moment = stageVoyage(world, env, assets, light, ship);

  /* ---------- time ---------- */
  world.userData.aurora = 1;
  world.onUpdate((dt, t, ctx) => {
    const slow = settings.calm ? 0.5 : 1;
    U.uTime.value = t; mist.update(dt, t, ctx);
    // the aurora breathes, and now and then surges
    const surge = Math.pow(Math.max(0, Math.sin(t * 0.021 + 1.1) * Math.sin(t * 0.0137 + 0.4)), 2) * 0.5 * slow;
    const a = 0.92 + 0.10 * Math.sin(t * 0.07) + 0.05 * Math.sin(t * 0.23 + 1.7) * slow + surge;
    U.uAur.value = world.userData.aurora = a;
    world.scene.environmentIntensity = 0.72 + 0.28 * a;
    U.uWind.value += ((0.3 + (world.userData.gust || 0) * 0.9) * (settings.calm ? 0.6 : 1) - U.uWind.value) * Math.min(1, dt * 0.8);
    aurora.update(dt);
  });

  ctx.audio.registerWorld(world, {
    reverb: { seconds: 3.6, decay: 2.6, wet: 0.2, tone: 5200 },
    setup: (audio, bus) => polarSoundscape(audio, bus, world, {
      ship: { hull: ship.hull, rig: ship.rig }, door: new THREE.Vector3(DOOR.x, 1.2, DOOR.z),
      ridges: RIDGES.map((r) => r.pts[Math.floor(r.pts.length / 2)]), aurora: U.uAur,
    }),
  });
  world.userData.buildMs = performance.now() - T0;
  return world;
}

/** Snow lying on the gate and banked at its feet, icicles along the header. */
function gateSnow(env, light, icicles) {
  const sx = new Simplex(4403), parts = [], TAU = Math.PI * 2;
  const heap = (x, y, z, w, h, d, ry = 0) => { // a wind-packed bank: steep to leeward, long tail to windward
    const g = new THREE.SphereGeometry(1, 40, 16, 0, TAU, 0, Math.PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const X = p.getX(i), Z = p.getZ(i), r = Math.min(1, Math.hypot(X, Z)), a = sx.noise2(X * 1.3 + x * 7, Z * 1.3) * 0.28 + sx.noise2(X * 3.1, Z * 3.1 + x * 3) * 0.10, k = 1 - r * r;
      p.setXYZ(i, X * (1 + a * 0.35), k * k * (1 + a) * (1 + 0.25 * X), Z * (1 + a * 0.35));
    }
    g.scale(w, h, d); g.rotateY(ry); g.translate(x, y, z); parts.push(g);
  };
  heap(0, 2.88, -0.17, 1.26, 0.17, 0.26);
  heap(-1.35, -0.02, -0.15, 1.0, 0.42, 0.75, 0.3); heap(1.4, -0.02, -0.1, 1.25, 0.55, 0.85, -0.2); heap(1.0, -0.02, 0.6, 1.6, 0.6, 0.9, 0.4); heap(-1.1, -0.02, 0.6, 1.4, 0.45, 0.8);
  const g = mergeGeometries(parts); g.deleteAttribute('uv'); g.computeVertexNormals();
  const mat = env.patch(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.86, 0.90, 0.95), roughness: 0.65 }), {
    key: 'heap', glint: true, pars: light,
    normal: '{ vec3 n = toWorld(normalize(vNormal)); vec2 s = (texture2D(uSnowT, vWPos.xz * vec2(0.5, 0.7) + vWPos.y * 0.4).xy - 0.5) * 0.9; normal = toView(normalize(n + vec3(s.x, 0.0, s.y))); }',
    light: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * auroraOn(toWorld(normal));',
    final: 'outgoingLight += glitter(vWPos, clamp(dot(reflectedLight.directDiffuse, vec3(4.0)), 0.0, 1.0));',
  });
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.name = 'gate-snow';
  const rnd = mulberry32(31), ic = [];
  for (let x = -1.12; x <= 1.12; x += 0.06) {
    const mid = Math.abs(x) < 0.5 ? 0.4 : 1;
    if (rnd() > 0.3) ic.push([x, 2.86, -0.36, (0.06 + Math.pow(rnd(), 2) * 0.36) * mid, 0.012 + rnd() * 0.013]);
    if (rnd() > 0.45) ic.push([x, 2.86, 0.02, 0.05 + Math.pow(rnd(), 2) * 0.25, 0.012 + rnd() * 0.01]);
    if (Math.abs(x) < 0.5 && rnd() > 0.35) ic.push([x, 2.1, -0.36, 0.04 + Math.pow(rnd(), 2.5) * 0.22, 0.008 + rnd() * 0.01]);
  }
  return [m, icicles(ic, 'gate-icicles')];
}
