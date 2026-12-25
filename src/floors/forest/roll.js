import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Bend } from '../../core/bend.js';
import { Moment, ease } from '../../core/moment.js';
import { mulberry32 } from '../../core/noise.js';
import { scatter } from './build.js';
import { crownFor, limbGeometry } from './trees.js';

/*
 * The land rolls up. To the left and right the forest floor lifts, stands, leans over and meets itself high
 * overhead, so that the visitor is at the bottom of a hollow tube of woodland with the sun shining in at its
 * end. Then the ground lets go of them, and they hang in the middle with treetops pointing at them from every
 * side. It sets them down where they stood and lies flat again.
 */
const RADIUS = 54, LIFT = 33;
const T = { closed: 15, up: [15.5, 26], down: [36, 46], open: [45, 60], end: 60 };

const there = (a, b, c, d, t) => ease(a, b, t) * (1 - ease(c, d, t)); // up between a and b, down again between c and d

/** Trees for the part of the land that comes to lie overhead. On level ground they are too far off to be seen. */
function farTrees({ bark, spray }, { ground, clear, high }) {
  const rnd = mulberry32(2024), trees = [], limbs = [], cones = [], reach = Math.PI * RADIUS;
  for (let i = 0; i < 4000 && trees.length < (high ? 230 : 130); i++) {
    const x = (rnd() < 0.5 ? -1 : 1) * (62 + rnd() * (reach - 62)), z = -150 + rnd() * 235;
    if (Math.hypot(x, z) < 88 || !clear(x, z) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 8.5)) continue;
    const R = 0.8 + rnd() ** 1.7 * 1.9, H = 56 + R * 10 + rnd() * 10;
    const t = { x, z, y: ground(x, z) - 0.3, R, H, seed: 9000 + i, crown: 0.34 + rnd() * 0.14, leanX: 0, leanZ: 0, sprouts: 0 };
    trees.push(t);
    crownFor(t, limbs, { thin: high ? 0.62 : 0.4 });
    const g = new THREE.CylinderGeometry(0.05, R * 1.05, H, 7, 3, true).translate(0, H / 2, 0), n = g.attributes.position.count, uv = g.attributes.uv;
    for (let k = 0; k < n; k++) uv.setXY(k, uv.getX(k) * Math.round(R * 3), uv.getY(k) * H / 4);
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, k) => (k % 4 === 3 ? 0 : 0.85)), 4));
    cones.push(g.translate(x, t.y, z));
  }
  const wood = new THREE.Mesh(mergeGeometries(cones), bark), crowns = scatter(limbGeometry(), spray, limbs, 'far-crowns', { receive: false });
  wood.name = 'far-trunks'; wood.frustumCulled = false;
  return [wood, crowns];
}

export function stageRoll(world, { env, materials, layout }) {
  world.bend = new Bend({ across: [1, 0], keep: 4, top: 92 });
  const far = farTrees(materials, layout), U = env.U, still = { density: U.uFogP.value.x, glow: U.uFogP.value.w };
  world.add(...far);
  const show = (k) => { for (const m of far) { m.visible = k > 0.001; m.scale.y = Math.max(k, 0.001); } };
  show(0);
  let last = 0, cues = null;

  const play = (t, dt, { player, isCurrent, calm }) => {
    // with reduced motion the land is seen already rolled, after a pause in the light, and nobody is lifted
    const roll = there(0, T.closed, ...T.open, t);
    world.bend.ahead = world.bend.behind = roll / RADIUS;
    show(there(0, 5, T.end - 5, T.end, t));
    const lift = calm || !isCurrent ? 0 : LIFT * there(...T.up, ...T.down, t);
    world.lift = isCurrent ? world.lift + (lift - world.lift) * (1 - Math.exp(-dt * 3)) : 0;
    const high = world.lift / LIFT;
    // the far side is only a hundred metres off now, however long the way round
    U.uFogP.value.x = still.density * (1 - 0.72 * roll - 0.12 * high);
    U.uFogP.value.w = still.glow * (1 - 0.55 * roll);
    U.uRoll.value = roll;
    if (cues && t > last && t - last < 1) for (const [at, name] of CUES) if (last < at && t >= at) cues[name](player);
    last = t;
  };
  world.moment = new Moment(world, {
    after: 10, length: T.end, again: 70, outside: true, play,
    end: () => { world.lift = 0; last = 0; },
  });

  /** Sounds: the ground groans as it lifts, a chord opens as the visitor does, and birdsong comes from above. */
  return (audio, bus) => {
    const sky = (x, y, z, gain = 1) => audio.spatial(world, new THREE.Vector3(x, y, z), { refDistance: 14, rolloff: 0.7, gain }).node;
    const left = sky(-26, 8, -10), right = sky(26, 8, -10), above = sky(0, 46, -16), bed = audio.bed(world, 0.9);
    const groan = (dest, f, dur) => {
      const now = audio.now;
      for (let i = 0; i < 9; i++) audio.burst(dest, { time: now + Math.random() * dur, dur: 0.25 + Math.random() * 0.5, freq: f * (0.8 + Math.random() * 0.8), sweepTo: f * (0.6 + Math.random() * 0.3), Q: 9, type: 'bandpass', gain: 0.5, noise: 'brown', attack: 0.06 });
      audio.burst(bed, { dur: dur * 1.3, freq: 70, sweepTo: 38, Q: 0.9, type: 'lowpass', gain: 0.55, attack: dur * 0.5, noise: 'brown' });
    };
    const chord = (notes, dur, gain, dest = bed) => notes.forEach((f, i) => {
      const o = audio.ctx.createOscillator(), g = audio.ctx.createGain(), now = audio.now + i * 0.35;
      o.type = i ? 'sine' : 'triangle'; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 9;
      g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(gain / notes.length, now + dur * 0.35); g.gain.linearRampToValueAtTime(0, now + dur);
      o.connect(g); g.connect(dest); o.start(now); o.stop(now + dur + 0.1);
    });
    cues = {
      start: () => { groan(left, 190, 6); groan(right, 160, 6); },
      stand: () => { groan(left, 240, 5); groan(right, 210, 5); },
      close: () => { groan(above, 130, 3); audio.bell(above, { freq: 196, dur: 6, gain: 0.16 }); chord([98, 146.8, 196, 293.7, 440], 13, 0.22); },
      rise: () => chord([130.8, 196, 293.7, 392, 587.3], 14, 0.24),
      hang: () => chord([146.8, 220, 329.6, 440, 659.3], 13, 0.2, above),
      lower: () => chord([98, 146.8, 246.9, 293.7], 12, 0.2),
      open: () => { groan(left, 170, 7); groan(right, 190, 7); },
    };
  };
}

const CUES = [[0.4, 'start'], [6.5, 'stand'], [13.6, 'close'], [17, 'rise'], [27, 'hang'], [36, 'lower'], [46, 'open']];
