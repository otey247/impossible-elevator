import * as THREE from 'three';
import { Moment, ease } from '../../core/moment.js';
import { R, ALT } from './earth.js';
import { BALL, DOOR, LAMP } from './car.js';

/*
 * The sky opens. The stars hold still, a dead straight seam stands in the night from the edge of the Earth to the top of
 * the sky, light comes through it, and the night slides apart: two steel doors, and behind them a car like the visitor's
 * own. Its light sweeps over the Earth and the station. Then the Earth falls away underfoot until it hangs before the
 * threshold like a marble somebody has set down. Up there a button lights; the doors close; the stars are where they were.
 *
 * The visitor never moves in the station's own world. What moves is the point from which the shader looks at the car and
 * the Earth (uHere, and the same place as a direction and height over the ground).
 */
const T = { still: 0.6, seam: 2.4, light: 4.8, part: 6.4, open: 15, leave: 11.5, far: 22.5, press: 26.6, back: 30.5, close: 32.2, near: 38.6, shut: 40.6, end: 45 };
const there = (a, b, c, d, t) => ease(a, b, t) * (1 - ease(c, d, t)); // up between a and b, down again between c and d
const LOW = BALL.radius * ALT / R; // the station's height at this scale
const FAR = { car: new THREE.Vector3(0, 1.02, 3.15), out: new THREE.Vector3(0, 0.95, 2.02) }; // where the visitor ends up: far enough back to see it framed in the car's own doorway, or closer
const WARM = new THREE.Color(1.0, 0.71, 0.42), WHITE = new THREE.Color(1, 1, 1);
const MOTES = [[-0.22, 1.30, -0.55, 0.030], [0.31, 1.58, -1.25, 0.024], [0.13, 0.92, -0.34, 0.013], [-0.36, 0.60, -1.55, 0.036], [0.35, 0.36, -0.75, 0.018], [-0.08, 1.84, -1.0, 0.020], [0.24, 1.13, -1.85, 0.027]];
const CUES = [[0.7, 'hush'], [T.light - 0.5, 'chime'], [T.part - 0.2, 'part'], [T.leave + 0.6, 'fall'], [T.press, 'press'], [T.close - 0.1, 'part'], [T.shut - 0.12, 'shut'], [T.shut + 1.6, 'breathe']];

export function stageSky(world, { space, over, EU, stars, aurora }) {
  const up0 = space.up, home = EU.uHome.value.copy(BALL.centre).addScaledVector(up0, BALL.radius + LOW), here = EU.uHere.value.copy(home);
  const up1 = new THREE.Vector3(), aim = new THREE.Vector3(), v = new THREE.Vector3(), spin = new THREE.Quaternion(), still = new THREE.Quaternion(), q = new THREE.Quaternion();
  const lampOnEarth = LAMP.clone().sub(BALL.centre).normalize(), S = { sun: 1, lamp: 0, away: 0, open: 0 };
  let now = -1, last = -1, calm = false, out = 0;

  const moment = new Moment(world, {
    after: 9, length: T.end, again: 80,
    play: (t, dt, ctx) => {
      const { isCurrent, player } = ctx;
      out = last < 0 || Math.abs(t - last) > 5 ? +isCurrent : out + (+isCurrent - out) * (1 - Math.exp(-dt * 0.7));
      now = t; calm = ctx.calm;
      if (!calm) player.shake = Math.max(player.shake, 0.10 * there(T.shut - 0.1, T.shut, T.shut + 0.05, T.shut + 0.9, t));
      const cues = world.userData?.cues; if (cues && last >= 0 && t > last) for (const [s, name] of CUES) if (last < s && t >= s) cues[name]();
      last = t;
    },
    end: () => { now = last = -1; },
  });

  /** Called every frame, after the sun and the clock have been set for the undisturbed sky. */
  const pose = (dt) => {
    const t = now, on = t >= 0, U = EU, quiet = on ? there(T.still, T.still + 2.2, T.shut + 1, T.end - 0.3, t) : 0;
    stars.uShimmer.value.x += dt * (1 - quiet); stars.uShimmer.value.y = 0.22 * (1 - quiet); stars.uI.value = 1 - 0.16 * quiet;
    U.uBeyond.value = on ? 1 : 0; U.uDisc.value = 1; U.uTint.value.copy(WHITE);
    S.sun = 1; S.lamp = S.away = S.open = 0; aurora.uGain.value = 1;
    if (!on) { over.up.value.copy(up0); over.eye.value = R + ALT; here.copy(home); U.uPart.value = U.uSheen.value = U.uPress.value = U.uRoom.value = U.uFar.value = 0; return S; }

    /* the doors */
    const part = 0.0012 * ease(T.light, T.light + 0.5, t) + 0.0065 * ease(T.light + 0.3, T.part + 0.6, t) + (DOOR.half - 0.0077 + 0.004) * ease(T.part, T.open, t);
    U.uPart.value = part * (1 - ease(T.close, T.shut, t)); S.open = Math.min(1, U.uPart.value / DOOR.half);
    U.uSheen.value = there(1.4, T.light - 0.4, T.shut + 0.2, T.end - 0.6, t);
    U.uPress.value = there(T.press, T.press + 0.16, T.shut - 2, T.shut, t);

    /* where the visitor is: the height grows by the same factor every second, as it does when a camera pulls back from a map */
    const k = (calm ? 0.42 : 1) * there(T.leave, T.far, T.back, T.near, t), sway = there(T.far - 6, T.far, T.back, T.near - 3, t) * (calm ? 0.4 : 1);
    aim.lerpVectors(FAR.car, FAR.out, out); aim.x += 0.10 * Math.sin((t - T.far) * 0.32) * sway; aim.y += 0.03 * Math.sin((t - T.far) * 0.23 + 1) * sway; aim.z -= 0.022 * (t - T.far) * sway;
    up1.copy(aim).sub(BALL.centre); const high = up1.length() - BALL.radius; up1.divideScalar(high + BALL.radius);
    const h = LOW * (high / LOW) ** k; spin.setFromUnitVectors(up0, up1); q.copy(still).slerp(spin, k * k * (3 - 2 * k));
    over.up.value.copy(up0).applyQuaternion(q).normalize(); over.eye.value = R * (1 + h / BALL.radius);
    here.copy(BALL.centre).addScaledVector(over.up.value, BALL.radius + h); S.away = k;

    /* the sun is painted on the right-hand door and leaves with it; the lamps of the car take over */
    const sun = U.uSun.value; v.copy(sun).multiplyScalar(-home.z / sun.z).add(home); v.x += U.uPart.value;
    S.sun = 1 - THREE.MathUtils.smoothstep(v.x, DOOR.half - 0.10, DOOR.half + 0.01);
    if (S.sun > 0) sun.copy(v).sub(here).normalize(); else sun.copy(LAMP).sub(here).normalize();
    U.uDisc.value = v.x < DOOR.half ? 1 : 0;
    S.lamp = there(T.part + 1.8, T.open + 0.5, T.close + 1.5, T.shut - 0.8, t);
    const day = U.uDay.value * S.sun, lit = 2.5 * S.lamp, w = lit / Math.max(day * 0.5 + lit, 1e-3);
    U.uLight.value.lerp(lampOnEarth, w).normalize(); U.uGlint.value.lerp(lampOnEarth, w).normalize();
    U.uDay.value = Math.max(day + lit, 0.25); U.uTint.value.lerpColors(WHITE, WARM, w);
    U.uRoom.value = 0.9 * S.lamp * k; U.uFar.value = k * k;
    aurora.uGain.value = 1 - there(T.part, T.leave, T.near, T.shut + 2, t);

    MOTES.forEach(([x, y, z, r], i) => { // slower than anything that size has a right to be
      const a = t * (0.05 + 0.013 * i) + i * 2.1;
      U.uMotes.value[i].set(x + 0.07 * Math.sin(a), y + 0.05 * Math.sin(a * 0.7 + 1) - 0.004 * (t - 20), z + 0.05 * Math.cos(a * 0.8), r);
    });
    return S;
  };
  return { moment, pose, lampAt: (o) => o.copy(LAMP).setY(1.75).sub(here).normalize() };
}
