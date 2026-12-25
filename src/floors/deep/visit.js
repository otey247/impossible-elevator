import * as THREE from 'three';
import { Moment, ease } from '../../core/moment.js';
import { U } from './env.js';
import { buildLeviathan, pathAt, EYE, MID, LENGTH } from './leviathan.js';
import { buildEye } from './eye.js';
import { dancingSand, silt } from './stir.js';

/*
 * The visit. Fish bolt, the light goes, sand jumps; behind the temple something passes that does not seem to end.
 * It turns in the murk, comes along the reef, and an eye taller than the gate stops in front of the visitor, finds
 * them, blinks, and goes on; the flank takes ten seconds to pass.
 *
 * It keeps to a line chosen when it sets out: past the front of the gate, or, for a visitor out by the temple,
 * between them and the gate. Either way it stays on the far side of nothing the visitor stands next to.
 */
const FAR = -47, TURN = -22; // the far straight, behind the temple; and where the near one begins, before the eye
const T = { pass: 3, brake: 12, stop: 18, sees: 18.7, leave: 27, end: 48 };
const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _i = new THREE.Matrix4(), _half = new THREE.Quaternion(0, 1, 0, 0), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
const there = (a, b, c, d, t) => ease(a, b, t) * (1 - ease(c, d, t)); // up between a and b, down again between c and d

/** How far the eye still has to go (negative) or has gone past its stop. */
function travel(t, arc) {
  const start = TURN * 2 - 46 - arc, near = -30, v = (near - start) / (T.brake - T.pass);
  if (t < T.brake) return start + v * (t - T.pass);
  if (t < T.stop) { const u = (t - T.brake) / (T.stop - T.brake); return near * (1 - 3 * u * u + 2 * u * u * u) + v * (T.stop - T.brake) * (u - 2 * u * u + u * u * u); }
  if (t < T.leave) return 0;
  const u = t - T.leave, w = Math.max(0, u - 10); // gathers way over four seconds, and hurries once the tail is past
  return (u < 4 ? 0.8 * u * u : 12.8 + 6.4 * (u - 4)) + 0.55 * w * w;
}

export function stageVisit(world, { build, sun, fish, state }) {
  const beast = buildLeviathan(build), eye = buildEye({ tex: build.tex, uniforms: beast.uniforms }), sand = dancingSand({ count: build.quality === 'high' ? 1100 : 600 }), cloud = silt({ count: build.quality === 'high' ? 54 : 34 });
  const parts = [beast.mesh, eye.group];
  world.add(...parts, sand.points, cloud.mesh);
  for (const p of parts) p.visible = false;
  const day = sun.intensity, path = beast.uniforms.uPath.value, eU = eye.uniforms, gaze = eU.uGaze.value;
  let berth = null, last = -1;

  /* walls that travel with it, so nobody swims into it */
  const walls = [[LENGTH, 13, 7.2, 0.3], [5.2, 5.4, 6, 1.15]].map(([l, h, d, front]) => ({ l, h, d, front, box: world.addBox(new THREE.Matrix4(), new THREE.Vector3(l, h, d), { enabled: () => beast.mesh.visible && world.moment.t > T.brake }) }));

  const settle = ({ player, isCurrent }, dt) => { // the line it takes: fixed while it is out of sight, then only eased
    const p = player.pos, out = isCurrent, x = out ? THREE.MathUtils.clamp(p.x, -14, 14) : 0, y = out ? THREE.MathUtils.clamp(p.y + 1.6 - EYE.y - 0.3, -0.3, 9) : -0.35; // it lies on the sand, or hangs level with a swimmer
    const turned = berth ? berth.turned : out && p.z < -14, z = turned ? THREE.MathUtils.clamp(p.z + 5.2, -22.5, -9.5) : Math.max(-26, out ? Math.min(-5.6, p.z - 4.9) : -4.7);
    if (!berth) berth = { turned, x, y, z }; else { const k = 1 - Math.exp(-dt * 1.4); berth.x += (x - berth.x) * k; berth.y += (y - berth.y) * k; berth.z += (z - berth.z) * k; }
  };

  const play = (t, dt, ctx) => {
    const { player, camera, isCurrent, calm } = ctx;
    if (t < last - 1 || t > last + 5) berth = null; // entered at another second
    const first = !berth;
    if (first || t < T.stop - 4) settle(ctx, dt);
    const { turned, x, y, z } = berth, away = t > 2.2 && t < T.end - 0.6;
    for (const p of parts) p.visible = away;

    /* where it is */
    path.y = TURN; path.z = turned ? z - FAR : FAR - z; path.w = 4.5;
    const arc = Math.PI * Math.abs(path.z) / 2, gone = travel(t, arc); path.x = gone - TURN + EYE.back;
    const bob = Math.sin(t * 0.55) * 0.10 * ease(T.stop - 2, T.stop + 1, t), stroke = beast.uniforms.uSwim.value;
    stroke.x = gone * 0.115 * 1.6 + t * 0.35; stroke.y = 3.4 - 1.8 * there(T.brake, T.stop, T.leave, T.leave + 5, t);
    beast.mesh.position.set(x, y + bob, z); beast.mesh.rotation.y = turned ? Math.PI : 0;
    beast.uniforms.uVeil.value = 1 - there(2.2, 4.4, T.end - 5.5, T.end - 1, t);
    const at = pathAt(path, EYE.back); eye.group.visible = away && at.yaw === 0 && gone > -14 && gone < 40;
    _q.setFromAxisAngle(_up, beast.mesh.rotation.y); _m.compose(beast.mesh.position, _q, ONE);
    // it has two eyes, but nobody can see both: this is the one on the visitor's side
    const beyond = _v.copy(camera.position).applyMatrix4(_i.copy(_m).invert()).z < MID;
    eye.group.position.set(at.x, EYE.y + at.y, beyond ? 2 * MID - EYE.z : EYE.z).applyMatrix4(_m); if (beyond) _q.multiply(_half); eye.group.quaternion.copy(_q);
    for (const w of walls) { const mid = w.l === LENGTH ? gone + EYE.back - LENGTH / 2 : gone; w.box.matrix.makeTranslation(mid, w.l === LENGTH ? 6.5 : EYE.y, w.front - w.d / 2).premultiply(_m); w.box.inv.copy(w.box.matrix).invert(); }

    /* what it sees */
    const lit = U.uDoorLit.value;
    eU.uVisitor.value.copy(camera.position);
    const watching = there(T.sees, T.sees + (calm ? 0.9 : 0.16), T.leave + 3.6, T.leave + 5.2, t), flick = calm ? 0 : 0.018 * Math.sin(Math.floor(t * 1.7) * 91.7) * watching;
    _v.copy(camera.position).sub(eye.group.position).applyQuaternion(_q.clone().invert());
    const yaw = THREE.MathUtils.clamp(Math.atan2(_v.x, _v.z), -0.62, 0.62), pitch = THREE.MathUtils.clamp(Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), -0.30, 0.38);
    const wy = 0.46 + (yaw - 0.46) * watching + flick, wp = 0.02 + (pitch - 0.02) * watching + flick * 0.5, k = first ? 1 : 1 - Math.exp(-dt * 14);
    _v.set(Math.sin(wy) * Math.cos(wp), Math.sin(wp), Math.cos(wy) * Math.cos(wp)); gaze.lerp(_v, k).normalize();
    // wide in the dark; it shuts down hard when it meets the light, overshoots, and opens a little again out of interest
    eU.uPupil.value = 0.64 - 0.37 * ease(T.sees + 0.15, T.sees + 1.1, t) + 0.05 * ease(T.sees + 1.1, T.sees + 2.3, t) + 0.09 * there(22.6, 23.4, 23.8, 24.6, t) + 0.10 * ease(24.9, 26.6, t) + 0.008 * Math.sin(t * 2.3) * watching;
    eU.uShine.value = Math.max(lit * 0.8, isCurrent ? 0.6 : 0) * (0.9 * there(T.stop - 2.5, T.stop, T.sees + 0.2, T.sees + 1.4, t) + 0.05);
    const blink = Math.max(there(22.3, 22.75, 22.85, 23.8, t), there(28.6, 29.0, 29.1, 30.0, t)), open = 0.80 + 0.22 * ease(T.sees - 0.1, T.sees + 0.5, t) - 0.12 * ease(24.6, 25.6, t);
    eU.uLids.value.set(open * (1 - blink), (0.86 + 0.14 * open) * (1 - blink), 1.05 * Math.max(there(20.5, 20.95, 21.05, 21.7, t), there(26.4, 26.8, 26.9, 27.5, t)));

    state.lamp = there(1.5, 6, T.end - 9, T.end - 2, t); // the visitor's lamp comes up as the light goes
    U.uPress.value.set(x + (turned ? -1 : 1) * (gone + EYE.back), x + (turned ? -1 : 1) * (gone + EYE.back - LENGTH), z, away ? (turned ? -1 : 1) : 0);

    /* what it does to the place */
    const fear = there(0.2, 1.8, T.end - 10, T.end - 3, t), hush = 0.42 * ease(0.8, 4, t) + 0.50 * ease(11, 17, t) - 0.92 * ease(34, T.end - 3, t);
    state.fear = fear; fish.fear.value = fear; U.uGloom.value = hush; sun.intensity = day * (1 - 0.72 * hush);
    const tremble = there(1.3, 2.4, 5.5, 8, t) + 0.55 * there(13.5, 16.5, 18, 20, t) + 0.4 * there(27.5, 30, 36, 41, t);
    sand.points.visible = tremble > 0.01; sand.uniforms.uTremble.value = tremble; if (!calm && tremble > 0.02) player.shake = Math.max(player.shake, tremble * 0.4);
    cloud.mesh.visible = t > T.brake && t < T.end; if (t < T.stop) cloud.lay(_m); cloud.uniforms.uWake.value.set(gone + EYE.back, gone + EYE.back - LENGTH, 1 - ease(T.end - 6, T.end - 0.5, t));

    const cues = state.cues; if (cues && last >= 0 && t > last) for (const [s, name] of CUES) if (last < s && t >= s) cues[name](t < T.brake ? _v.set(gone * 0.5, 5, FAR) : eye.group.position);
    last = t;
  };
  world.moment = new Moment(world, {
    after: 9, length: T.end, again: 75, play,
    end: () => { berth = null; last = -1; state.fear = state.lamp = 0; },
  });
  return { beast, eye, sand };
}

const CUES = [[0.9, 'groan'], [7.5, 'groan'], [13.2, 'rush'], [18.3, 'pulse'], [20.5, 'lid'], [20.9, 'pulse'], [22.4, 'lid'], [23.6, 'pulse'], [26.2, 'pulse'], [27.4, 'groan'], [28.7, 'lid'], [29.5, 'rush'], [35, 'rush']];
