import * as THREE from 'three';
import { Bend } from '../../core/bend.js';
import { Moment, ease } from '../../core/moment.js';

/*
 * The city turns over like a page. First the rain slows until it hangs in the air and the chandelier leans toward
 * the street, as if down were no longer quite where it was. Then the far end of the avenue lifts, and the street
 * follows until it climbs straight up in front of the door and runs back overhead, upside down, with its traffic
 * still on it. There it breathes. Then the fold rolls away down the avenue: the street outside lies flat again, but
 * the other half stays above it, and the floodlit tower that closes the avenue slides out over the hotel, spire
 * down, until it all but touches the road. Rain falls both ways between them. Then the page is turned back.
 */
const NEAR = 4.5, FAR = 191;                // metres from the hotel to the hinge, before and after the fold rolls away
const TIGHT = 48, HIGH = 98, LOW = 83;      // radius of the curl: the street in front of the door; while the tower passes over the hotel; when it hangs in front
const TOWER = 540;                          // metres to the tower
const T = { up: 3.6, over: 18, roll: 25, rolled: 37.5, down: 47, flat: 61, end: 67 };
const between = (a, b, c, d, t) => ease(a, b, t) * (1 - ease(c, d, t));

export function stageFold(world, { street, moon, hall }) {
  const bend = world.bend = new Bend({ across: [0, -1], from: [0, 100], flat: 122 + NEAR, keep: 26, top: 60 });
  const { U, pace } = street, city = world.volume.uniforms.uCity;
  const sky = { from: moon.position.clone(), over: new THREE.Vector3(5, 34, -37), light: moon.intensity, cold: moon.color.clone(), warm: new THREE.Color(1.0, 0.70, 0.50) }, sun = world.volume.uniforms.uSunDir.value;
  let last = -1, drawn = 0;

  const play = (t, dt, { player, calm, isCurrent }) => {
    const up = ease(T.up, T.over, t), back = 1 - ease(T.down, T.flat, t), e = up * back, roll = ease(T.roll, T.rolled, t);
    const breath = calm ? 0 : Math.sin((t - T.over) * 0.62) * (0.07 * between(T.over - 3, T.over + 2, T.roll - 1, T.roll + 3, t) + 0.013 * between(T.rolled - 3, T.rolled, T.down, T.down + 3, t));
    bend.ahead = up ** 2.1 * back ** 1.6 * (1 + breath) / (TIGHT + (HIGH - TIGHT) * ease(0, 0.4, roll) - (HIGH - LOW) * ease(0.72, 1, roll));
    bend.flat = 122 + NEAR + (FAR - NEAR) * roll; bend.top = 60 - 34 * ease(0, 0.35, roll); // near the hotel tall houses must duck to fit under each other
    U.uFold.value = 1 - Math.exp(-bend.ahead * TOWER);

    /* rain: it stops in the air, then goes on falling, some of it toward the other street */
    const stop = ease(0.4, 3.2, t);
    pace.rain = 1 - stop + 0.7 * ease(9, 14, t) + 0.3 * ease(T.flat - 3, T.flat + 3, t);
    pace.back = 1 - stop - 0.85 * ease(10, 15, t) + 1.85 * ease(T.flat - 9, T.flat + 1, t);

    /* the hall answers: light from the sky gives way to light from the city, which comes from straight above */
    moon.position.lerpVectors(sky.from, sky.over, e); sun.copy(moon.position).sub(moon.target.position).normalize();
    moon.color.lerpColors(sky.cold, sky.warm, e * 0.85); moon.intensity = sky.light * (1 - 0.25 * e); city.value = 1 - 0.5 * ease(0, 0.35, U.uFold.value);
    if (Math.abs(e - drawn) > 0.006) { drawn = e; moon.shadow.needsUpdate = true; }
    const swing = calm ? 0 : ease(0.6, 3, t) * (1 - ease(T.flat - 4, T.end, t));
    hall.chandelier.hang.rotation.set(0.085 * ease(1, 6, t) * (1 - ease(T.down + 6, T.flat + 3, t)) + swing * 0.022 * Math.sin(t * 1.83), 0, swing * 0.014 * Math.sin(t * 1.69 + 1));
    hall.dim = 0.16 * e; // the lamps sag under it
    hall.stopped = t > 1.8 && t < T.flat + 1;
    if (!calm && isCurrent) player.shake = Math.max(player.shake, 0.22 * between(T.over - 4, T.over - 1.5, T.over - 0.5, T.over + 2, t) + 0.2 * between(31, 34, 35.5, 38, t));

    const snd = hall.sound;
    if (snd.ready) {
      snd.rain(0.12 + 0.88 * Math.min(1, Math.max(pace.rain, 0))); snd.jazz.drag = 1 - 0.16 * ease(1, 5, t) * (1 - ease(T.flat - 3, T.flat + 2, t));
      if (last >= 0 && t > last) for (const [s, name] of CUES) if (last < s && t >= s) snd.fold[name]();
    }
    if (last < DOOR && t >= DOOR) hall.pushDoor();
    last = t;
  };
  world.moment = new Moment(world, { after: 8, length: T.end, again: 70, play, end: () => { last = -1; } });
}

const DOOR = 6.5; // somebody, or nobody, comes in
const CUES = [[0.8, 'bell'], [2.3, 'horn'], [3.1, 'chink'], [4.6, 'lift'], [8.5, 'chink'], [11, 'groan'], [14.5, 'ring'], [16.4, 'over'], [21, 'tram'], [25.2, 'groan'], [29, 'chink'], [32, 'over'], [36.8, 'ring'], [41, 'call'], [46.6, 'lower'], [53, 'groan'], [58.5, 'chink'], [62.5, 'home']];
