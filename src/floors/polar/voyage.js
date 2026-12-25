import * as THREE from 'three';
import { Moment, ease } from '../../core/moment.js';
import { SHIP } from './layout.js';
import { Course, T } from './course.js';
import { buildWake } from './wake.js';
import { buildBreakup } from './breakup.js';

/*
 * The ship sails into the aurora. Her lanterns come up; the ice cracks from her stern to the visitor's feet; she
 * heaves, breaks out with floes hanging on her, and rises streaming. Sails of green light drop from the yards. She
 * comes about, passes over the visitor's head with the aurora folding round her like water, goes round behind the
 * gate, and settles into her berth again as if she had never been away.
 */
const there = (a, b, c, d, t) => ease(a, b, t) * (1 - ease(c, d, t)); // up between a and b, down again between c and d

export function stageVoyage(world, env, assets, light, ship) {
  const { U } = env, wake = buildWake(env), broken = buildBreakup(env, assets, light), M = new THREE.Matrix4(), v = new THREE.Vector3(), aim = { x: 0, z: 0, car: true };
  world.add(...wake.objects, ...broken.objects);
  let course = null, last = -1;

  const play = (t, dt, { player, camera, isCurrent, calm }) => {
    if (!course || t < last || t > last + 5) { // her course is laid when she sets out, over whoever is there to see it
      aim.car = !isCurrent; aim.x = isCurrent ? THREE.MathUtils.clamp(player.pos.x, -25, 30) : 0; aim.z = isCurrent ? THREE.MathUtils.clamp(player.pos.z, -60, 20) : 0;
      aim.near = isCurrent ? Math.hypot(player.pos.x - SHIP.x, player.pos.z - SHIP.z) : 99; course = new Course(aim, calm); broken.begin(course, aim);
    }
    course.frame(t, M);
    // the gangway drops when she pulls away, bounces once, and is hauled up again
    const f = t - T.heave - 1.4, fell = f < 0 ? 0 : f < 0.7 ? (f / 0.7) ** 2 : 1 - 0.13 * Math.abs(Math.sin((f - 0.7) * 6.0)) * Math.exp(-(f - 0.7) * 3.2);
    ship.move(M, fell * (1 - ease(T.home + 1.2, T.end - 1, t)));
    const set = there(T.set, T.set + 6.5, T.home - 6.5, T.home - 1, t), fill = there(T.set + 2.5, T.set + 9, T.home - 8, T.home - 4, t), glow = there(T.set + 1.5, T.set + 9.5, T.home - 8, T.home - 2, t);
    ship.dress(t, { set, fill, flap: calm ? 0.35 : 1, glow: glow * (0.9 + 0.1 * Math.sin(t * 0.8)) });

    const flicker = calm ? 0 : 0.12 * Math.sin(t * 9.0) * Math.sin(t * 5.3) * there(T.crack, T.heave, T.free + 1, T.free + 4, t); // the oil slops in the lamps
    U.uLampK.value = 1 + (1.3 + flicker) * there(0.1, 2.2, T.home, T.end - 0.5, t);
    U.uAway.value = there(T.free - 1, T.free + 2.6, T.home - 2.5, T.home + 1.5, t);
    U.uBreak.value = 0.35 * ease(T.heave, T.heave + 1, t) + 0.65 * ease(T.free - 1.4, T.free + 1.6, t) - ease(T.home - 0.5, T.end - 1.2, t);
    U.uShine.value = 1.0 * glow;
    v.setFromMatrixPosition(M); v.y += 9; v.sub(camera.position); const d = v.length(); v.divideScalar(d);
    U.uBow.value.set(v.x, Math.max(v.y, 0.02), v.z, there(T.away + 2, 23, 43, 51, t) * (1 - THREE.MathUtils.smoothstep(d, 80, 130) * 0.4));
    wake.update(t, course, M, there(T.away + 0.5, 21, 45.5, T.home - 1, t));
    broken.play(t, course, M);

    const cues = world.userData.cues; if (cues && last >= 0 && t > last) for (const [s, name] of CUES) if (last < s && t >= s) cues[name](aim);
    if (cues) { const moving = there(T.away, 20, T.home - 5, T.home, t); cues.follow(v.setFromMatrixPosition(M), moving, there(T.free - 0.5, T.free + 1, 15, 24, t) + 0.12 * moving); }
    last = t;
  };
  const rest = () => {
    course = null; last = -1; world.userData.cues?.follow(v.set(SHIP.x, 1.5, SHIP.z), 0, 0);
    ship.move(ship.rest); ship.dress(-1); broken.rest(); for (const m of wake.objects) m.visible = false;
    U.uLampK.value = 1; U.uAway.value = U.uBreak.value = U.uShine.value = U.uBow.value.w = 0;
  };
  return new Moment(world, { after: 9, length: T.end, again: 80, play, begin: () => { course = null; last = -1; }, end: rest });
}

/** What is heard, and when. */
const CUES = [[0.4, 'stir'], [T.crack, 'crack'], [T.heave, 'heave'], [T.free - 0.4, 'free'], [T.set + 0.6, 'sails'], [T.set + 3.2, 'sails'], [15.5, 'choir'], [25.5, 'bell'], [27.2, 'bell'], [28.4, 'pass'], [40.5, 'bell'], [T.home - 1.4, 'land'], [T.home + 3, 'stir']];
