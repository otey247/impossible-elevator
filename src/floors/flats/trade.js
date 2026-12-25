import * as THREE from 'three';
import { Moment, ease } from '../../core/moment.js';
import { standingFlamingoGeometry, posedFlamingo } from './flamingo.js';
import { MIRROR_LAYER } from './water.js';
import { SKY_U } from './sky.js';

/*
 * The reflection stops being a reflection. A flamingo feeds beside the table; the one in the water lifts its head and
 * looks at the visitor. Then evening comes down there and not here: the sun in the water goes out, there are stars
 * under the salt, and floor by floor a city lights up that hangs from the horizon to below the visitor's feet. A ring
 * runs out from where they stand and the two change places as it passes: the towers stand up all round the lake, night
 * is drawn up over them, and the water keeps the sunset. The ring comes back, and everything is as it was, only the bird in
 * the water is a moment late.
 */
const T = { lift: 0.8, look: 2.7, dusk: 4.6, dark: 12.5, lights: 9.5, lit: 21, ring: 30.5, horizon: 36.4, night: 39.6, dawn: 52, down: 55, home: 60.6, late: 63.2, end: 68 };
const RUN = T.horizon - T.ring;
/** How far the ring has run, `s` seconds after it began: a step at first, then to the horizon. */
const reach = (s) => 0.9 * (Math.exp(1.5 * s) - 1);
export const HERO = new THREE.Vector3(-1.95, -0.02, -9.7), FACING = -1.05;

export function watcher() {
  const geo = standingFlamingoGeometry(false), birds = [0, MIRROR_LAYER].map((layer) => {
    const pose = { value: new THREE.Vector2(1, 0) }, m = new THREE.Mesh(geo, posedFlamingo(pose));
    m.position.copy(HERO); m.rotation.y = FACING; m.layers.set(layer); m.name = layer ? 'watcher-below' : 'watcher';
    return { mesh: m, pose: pose.value };
  });
  return { above: birds[0], below: birds[1], at: HERO };
}

/** What the bird does when nobody is looking: it feeds, and now and then stands up for a while. */
const habit = (t, out) => out.set(0.5 + 0.5 * Math.tanh(3.2 * Math.sin(t * 0.23 + 0.9) + 1.6) + 0.035 * Math.sin(t * 1.9) + 0.02 * Math.sin(t * 3.1), 0.22 * Math.sin(t * 0.41));

export function stageTrade(world, { bird, awake, city, lights, mirror, ring, sound }) {
  const { uRing, uBelow, uHem, uGlow } = SKY_U, rest = { exposure: world.exposure, spill: world.spill.clone(), force: world.spillIntensity, bloom: world.bloom.strength }, NIGHT = new THREE.Color(0.62, 0.50, 0.72);
  const pose = new THREE.Vector2(), to = new THREE.Vector3(); let last = -1, gaze = 0, placed = false;

  /** Turn of the neck that brings the eyes to the visitor. */
  const toward = ({ player, isCurrent }) => {
    to.copy(isCurrent ? player.pos : to.set(0, 0, 1.6)).sub(HERO);
    const a = Math.atan2(-to.x, -to.z) - FACING;
    return THREE.MathUtils.clamp(Math.atan2(Math.sin(a), Math.cos(a)), -2.3, 2.3);
  };

  const play = (t, dt, info) => {
    const { player, isCurrent, calm } = info;
    /* the two birds */
    const up = ease(T.lift, T.lift + 1.5, t) * (1 - ease(T.late, T.late + 0.55, t)), stare = ease(T.look, T.look + 1.0, t) * (1 - ease(T.late - 0.1, T.late + 0.35, t));
    gaze = last < 0 ? toward(info) : gaze + (toward(info) - gaze) * (1 - Math.exp(-dt * 2.5));
    const real = bird.above.pose; // the one above goes on feeding through it all, and looks up when it is over
    real.x = THREE.MathUtils.lerp(pose.x, 0.98 + 0.03 * Math.sin(t * 1.9), ease(0, 0.8, t) * (1 - ease(T.end - 2, T.end, t))); real.y = pose.y;
    bird.below.pose.set(real.x * (1 - up) + 0.02 * up, real.y * (1 - stare) + (gaze + 0.04 * Math.sin(t * 0.7)) * stare);

    /* and then the others in the water, one after another */
    awake.x = ease(T.look + 0.9, T.look + 3.2, t) * (1 - ease(T.home - 1, T.home + 0.6, t));
    awake.y = isCurrent ? player.pos.x : 0; awake.z = isCurrent ? player.pos.z : 1.6;

    /* night in the water */
    uBelow.value = t < T.night ? ease(T.dusk, T.dark, t) : 0;
    uGlow.value = t < T.lights ? 0 : t < T.down ? ease(T.lights, T.lit, t) * 0.999 + 0.001 : 1;

    /* the ring: out from the visitor, and home again */
    if (t >= T.ring && !placed) { uRing.value.x = isCurrent ? player.pos.x : 0; uRing.value.y = isCurrent ? player.pos.z : -1.1; placed = true; }
    const s = t < T.dawn ? Math.min(t - T.ring, RUN) : (T.home - t) / (T.home - T.down) * RUN, R = s > 0 ? reach(Math.min(s, RUN)) : -100;
    uRing.value.z = R; uRing.value.w = R > 0 ? 0.10 + R * 0.055 : 1;
    uHem.value = -0.12 + 1.26 * ease(T.horizon - 0.7, T.night, t) * (1 - ease(T.dawn, T.down + 0.5, t));
    mirror.detail = uBelow.value > 0 ? 1.4 : 1; // there is a city to see in it
    city.show(t < T.lights ? null : t < T.ring ? 'water' : t < T.horizon ? 'both' : t < T.home ? 'above' : null);

    /* the light here, once the ring has gone by the things that stand near */
    const n = R > 0 ? THREE.MathUtils.smoothstep(Math.log(R), Math.log(4), Math.log(60)) : 0;
    lights.above = n; lights.below = uBelow.value * (1 - n);
    world.exposure = rest.exposure * (1 + 0.22 * n);
    world.bloom.strength = rest.bloom + 0.10 * Math.max(n, uBelow.value);
    world.spill.lerpColors(rest.spill, NIGHT, n * 0.8); world.spillIntensity = rest.force * (1 - 0.35 * n);
    if (!calm && isCurrent && s > 0 && s < 1.6 && t < T.dawn) player.shake = Math.max(player.shake, 0.25 * Math.sin(Math.PI * s / 1.6));

    if (last >= 0 && t > last) {
      if (last < T.lift + 0.5 && t >= T.lift + 0.5) ring(HERO.x + 0.3, HERO.z - 0.2, 0.9);
      if (last < T.late + 0.4 && t >= T.late + 0.4) ring(HERO.x + 0.3, HERO.z - 0.2, 1.2);
      if (sound.cues) for (const [s, name] of CUES) if (last < s && t >= s) sound.cues[name]();
    }
    sound.night?.(uBelow.value * (1 - n), n);
    last = t;
  };

  world.onUpdate((dt, t) => { habit(t, pose); if (!world.moment.running) { bird.above.pose.copy(pose); bird.below.pose.copy(pose); } });
  world.moment = new Moment(world, { after: 9, length: T.end, again: 75, play, end: () => { last = -1; placed = false; awake.x = 0; } });
}

const CUES = [[T.lift + 0.5, 'drip'], [T.look, 'look'], [T.dusk + 0.4, 'dusk'], [T.lights + 0.4, 'lights'], [16, 'lift'], [19, 'train'], [25, 'lift'], [T.ring, 'ring'], [T.horizon - 2, 'rise'], [41, 'horn'], [43.5, 'train'], [46.5, 'lift'], [T.dawn, 'back'], [T.home - 0.2, 'home'], [T.late + 0.4, 'drip']];
