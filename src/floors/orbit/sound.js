import * as THREE from 'three';

/*
 * Low Orbit soundscape, heard from inside a pressure suit:
 *  - breathing (inhale / exhale cycles) and the suit's fans, hiss and motor whine
 *  - a low structural hum and coolant pumps conducted through the deck (positional)
 *  - servo whirs from the solar array joints and the robotic arm (driven by the animation)
 *  - rare garbled radio chatter framed by Quindar tones, and suit telemetry beeps
 *  - a vast, slow pad
 *  - when the sky opens (cued by stage.js): the elevator's own chime, doors and music, octaves lower and many times slower
 */
export function setupOrbitAudio(audio, bus, world) {
  const ctx = audio.ctx;
  const now = () => ctx.currentTime;

  /* ---------- suit: breathing ---------- */
  const suit = audio.bed(world, 1);
  const helmet = ctx.createBiquadFilter(); helmet.type = 'peaking'; helmet.frequency.value = 900; helmet.Q.value = 1.2; helmet.gain.value = 5;
  const breathOut = ctx.createGain(); breathOut.gain.value = 1;
  breathOut.connect(helmet).connect(suit);
  const breath = (time, inhale, depth) => {
    const src = ctx.createBufferSource(); src.buffer = audio.noise('pink', 6);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = inhale ? 1.1 : 0.8;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = inhale ? 3200 : 2200;
    const g = ctx.createGain();
    const dur = (inhale ? 1.45 : 2.0) * (0.9 + depth * 0.2);
    bp.frequency.setValueAtTime(inhale ? 700 : 1300, time);
    bp.frequency.linearRampToValueAtTime(inhale ? 1700 : 520, time + dur);
    const peak = (inhale ? 0.085 : 0.07) * depth;
    const curve = new Float32Array(32);
    for (let i = 0; i < 32; i++) { const x = i / 31; curve[i] = peak * Math.pow(Math.sin(Math.PI * Math.pow(x, inhale ? 0.8 : 0.6)), 1.6); }
    g.gain.setValueAtTime(0, time);
    g.gain.setValueCurveAtTime(curve, time, dur);
    src.connect(bp).connect(lp).connect(g).connect(breathOut);
    src.start(time, Math.random() * 4); src.stop(time + dur + 0.05);
  };
  let effort = 1.0;
  audio.every(bus, 4.3, 5.4, (time) => {
    const depth = 0.85 + Math.random() * 0.3;
    breath(time, true, depth * effort);
    breath(time + 1.75 + Math.random() * 0.25, false, depth * effort);
  });

  /* ---------- suit: fans, hiss, motor whine ---------- */
  audio.noiseLoop(suit, { type: 'pink', filter: 'bandpass', freq: 2300, Q: 0.5, gain: 0.03, lfoRate: 0.07, lfoDepth: 0.15 });
  audio.noiseLoop(suit, { type: 'white', filter: 'highpass', freq: 7000, Q: 0.5, gain: 0.006 });
  audio.noiseLoop(suit, { type: 'brown', filter: 'lowpass', freq: 160, Q: 0.7, gain: 0.05 });
  const fan = audio.drone(suit, { freq: 211, type: 'triangle', voices: 2, detune: 5, cutoff: 900, gain: 0.0045, lfoRate: 0.11 });
  fan.oscs.forEach((o, i) => { o.frequency.value = 211 * (i ? 2.0 : 1.0); });

  /* ---------- station: structural hum and pumps (positional, conducted through the deck) ---------- */
  const hum = audio.spatial(world, new THREE.Vector3(0, 1.5, 7.2), { refDistance: 5, rolloff: 0.6, gain: 1 });
  audio.drone(hum.node, { freq: 50, type: 'sine', voices: 2, detune: 3, cutoff: 300, gain: 0.05, lfoRate: 0.03 });
  audio.drone(hum.node, { freq: 100, type: 'sine', voices: 1, cutoff: 300, gain: 0.018 });
  audio.noiseLoop(hum.node, { type: 'brown', filter: 'lowpass', freq: 110, Q: 0.8, gain: 0.09, lfoRate: 0.05, lfoDepth: 0.3 });
  const pump = audio.spatial(world, new THREE.Vector3(5.6, 0.6, 3.8), { refDistance: 1.6, rolloff: 1.3, gain: 1 });
  audio.drone(pump.node, { freq: 118, type: 'sawtooth', voices: 2, detune: 7, cutoff: 420, gain: 0.012, lfoRate: 0.4 });
  audio.noiseLoop(pump.node, { type: 'pink', filter: 'bandpass', freq: 600, Q: 2.5, gain: 0.02, lfoRate: 1.7, lfoDepth: 0.4 });

  /* ---------- servo whirs (triggered by the animation) ---------- */
  const servoSrcs = [
    { p: new THREE.Vector3(-3.6, 5.8, 8.0) },
    { p: new THREE.Vector3(-21.5, 9.9, 9.0) },
    { p: new THREE.Vector3(21.5, 9.9, 9.0) },
  ].map((s) => ({ ...s, src: audio.spatial(world, s.p, { refDistance: 4, rolloff: 0.9, gain: 1 }) }));
  const servo = (pos, dur, pitch) => {
    if (bus.level < 0.01) return;
    let best = servoSrcs[0];
    for (const s of servoSrcs) if (s.p.distanceToSquared(pos) < best.p.distanceToSquared(pos)) best = s;
    const dest = best.src.node;
    const t0 = now() + 0.02, t1 = t0 + dur;
    const f0 = 150 * pitch;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.05, t0 + 0.18);
    g.gain.setValueAtTime(0.05, Math.max(t0 + 0.2, t1 - 0.3));
    g.gain.linearRampToValueAtTime(0, t1);
    // gear-train flutter
    const trem = ctx.createOscillator(); trem.frequency.value = 23 * pitch;
    const tg = ctx.createGain(); tg.gain.value = 0.015;
    trem.connect(tg).connect(g.gain);
    lp.connect(g).connect(dest);
    for (const [type, mul, amp] of [['sawtooth', 1, 0.6], ['square', 2.01, 0.25], ['sine', 3.98, 0.35]]) {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0 * mul * 0.7, t0);
      o.frequency.linearRampToValueAtTime(f0 * mul, t0 + 0.3);
      o.frequency.setValueAtTime(f0 * mul, Math.max(t0 + 0.31, t1 - 0.35));
      o.frequency.linearRampToValueAtTime(f0 * mul * 0.62, t1);
      const og = ctx.createGain(); og.gain.value = amp;
      o.connect(og).connect(lp);
      o.start(t0); o.stop(t1 + 0.05);
    }
    trem.start(t0); trem.stop(t1 + 0.05);
    // brake clunk at the end
    audio.burst(dest, { time: t1, dur: 0.16, freq: 260, Q: 1.5, type: 'lowpass', gain: 0.12, noise: 'brown' });
    audio.burst(dest, { time: t0, dur: 0.05, freq: 1800, Q: 2, gain: 0.03 });
  };
  world.__servo = servo;

  /* ---------- radio: Quindar tones and garbled chatter ---------- */
  const radio = audio.bed(world, 1);
  const rHP = ctx.createBiquadFilter(); rHP.type = 'highpass'; rHP.frequency.value = 380;
  const rLP = ctx.createBiquadFilter(); rLP.type = 'lowpass'; rLP.frequency.value = 2900;
  const crunch = ctx.createWaveShaper();
  const k = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; k[i] = Math.tanh(x * 3.2) / Math.tanh(3.2); }
  crunch.curve = k;
  const rIn = ctx.createGain(); rIn.gain.value = 1.0;
  rIn.connect(crunch).connect(rHP).connect(rLP).connect(radio);
  const VOWELS = [[800, 1200], [400, 2000], [300, 2300], [520, 920], [350, 800], [650, 1700]];
  const syllable = (time, dur, pitch) => {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(pitch, time);
    o.frequency.linearRampToValueAtTime(pitch * (0.85 + Math.random() * 0.3), time + dur);
    const v0 = VOWELS[Math.floor(Math.random() * VOWELS.length)], v1 = VOWELS[Math.floor(Math.random() * VOWELS.length)];
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(0.09, time + 0.02);
    g.gain.setValueAtTime(0.09, time + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0005, time + dur);
    for (let f = 0; f < 2; f++) {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6;
      bp.frequency.setValueAtTime(v0[f], time);
      bp.frequency.linearRampToValueAtTime(v1[f], time + dur);
      o.connect(bp).connect(g);
    }
    g.connect(rIn);
    o.start(time); o.stop(time + dur + 0.02);
    if (Math.random() < 0.45) audio.burst(rIn, { time, dur: 0.035, freq: 3500 + Math.random() * 1500, Q: 1.2, gain: 0.05 });
  };
  const transmission = (time) => {
    audio.chirp(rIn, { time, f0: 2525, f1: 2525, dur: 0.25, gain: 0.05 });
    let t = time + 0.4;
    const end = t + 1.4 + Math.random() * 2.6;
    const pitch = 105 + Math.random() * 40;
    while (t < end) {
      const d = 0.07 + Math.random() * 0.2;
      syllable(t, d, pitch * (0.9 + Math.random() * 0.25));
      t += d + (Math.random() < 0.18 ? 0.18 + Math.random() * 0.35 : 0.015);
    }
    audio.burst(rIn, { time: time + 0.3, dur: t - time, freq: 1800, Q: 0.4, gain: 0.02, attack: 0.06 });
    audio.chirp(rIn, { time: t + 0.12, f0: 2475, f1: 2475, dur: 0.25, gain: 0.05 });
    audio.burst(rIn, { time: t + 0.4, dur: 0.2, freq: 2600, Q: 0.6, gain: 0.05 });
  };
  audio.every(bus, 22, 48, (time) => {
    transmission(time);
    if (Math.random() < 0.45) transmission(time + 5 + Math.random() * 3); // a reply
  });
  // suit telemetry beeps
  audio.every(bus, 16, 38, (time) => {
    audio.chirp(suit, { time, f0: 1568, f1: 1568, dur: 0.09, gain: 0.025 });
    audio.chirp(suit, { time: time + 0.14, f0: 1175, f1: 1175, dur: 0.11, gain: 0.022 });
  });

  /* ---------- the vast slow pad ---------- */
  const pad = audio.bed(world, 1);
  const padLP = ctx.createBiquadFilter(); padLP.type = 'lowpass'; padLP.frequency.value = 1500;
  const padG = ctx.createGain(); padG.gain.value = 0.9;
  padLP.connect(padG).connect(pad);
  audio.lfo(padG.gain, 0.013, 0.35);
  for (const [f, gain, type] of [[73.42, 0.02, 'sine'], [110, 0.016, 'triangle'], [164.81, 0.011, 'triangle'], [185, 0.008, 'sine'], [277.18, 0.004, 'sine'], [440, 0.0025, 'sine']]) {
    const d = audio.drone(padLP, { freq: f, type, voices: 2, detune: 6, cutoff: 1200, gain, lfoRate: 0.02 + Math.random() * 0.03 });
    audio.lfo(d.gain.gain, 0.01 + Math.random() * 0.02, gain * 0.6);
  }
  // occasional distant shimmer swells
  audio.every(bus, 14, 30, (time) => {
    const f = [587.33, 659.25, 739.99, 880][Math.floor(Math.random() * 4)];
    audio.bell(pad, { time, freq: f, dur: 7, gain: 0.012, attack: 1.6, partials: [[1, 1], [2, 0.3], [3.01, 0.12]] });
  });

  /* ---------- the car behind the sky ---------- */
  let hall = null; // everything it says goes through a room the size of a planet, which exists only while it is heard
  const enter = () => {
    if (hall) return;
    const dry = ctx.createGain(), far = ctx.createBiquadFilter(), room = ctx.createConvolver(), wet = ctx.createGain(), out = audio.bed(world, 1);
    far.type = 'lowpass'; far.frequency.value = 1500; room.buffer = audio.impulse(6.5, 2.4, 1100); wet.gain.value = 0.9;
    dry.connect(far).connect(out); far.connect(room).connect(wet).connect(out);
    hall = { in: dry, out };
  };
  const hold = (param, to, tc) => param.setTargetAtTime(to, now(), tc);
  const slide = (time, f0, f1, dur, gain, attack = 0.4) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f0, time); o.frequency.exponentialRampToValueAtTime(f1, time + dur);
    g.gain.setValueAtTime(0, time); g.gain.linearRampToValueAtTime(gain, time + attack); g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(g).connect(hall.in); o.start(time); o.stop(time + dur + 0.1);
  };
  const roar = (time, dur, { noise = 'brown', type = 'lowpass', freq, to = freq, Q = 0.7, gain, attack }) => {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = audio.noise(noise, 6); src.loop = true; f.type = type; f.Q.value = Q;
    f.frequency.setValueAtTime(freq, time); f.frequency.exponentialRampToValueAtTime(to, time + dur);
    g.gain.setValueAtTime(0, time); g.gain.linearRampToValueAtTime(gain, time + attack); g.gain.setTargetAtTime(0, time + dur * 0.7, dur * 0.09);
    src.connect(f).connect(g).connect(hall.in); src.start(time, Math.random() * 4); src.stop(time + dur + 0.2);
  };
  const BELL = [[1, 1], [3.98, 0.42], [9.1, 0.16]]; // the partials of the bell in the visitor's car, the high ones louder so that small speakers have something to say
  /** A chord of the elevator's music, one that lasts as long as a breath. */
  const chord = (time, root, tones, dur) => tones.forEach((n, i) => {
    const f = 440 * 2 ** ((root + n - 69) / 12);
    for (const [k, a, d] of [[1, 0.030, -4], [1, 0.030, 5], [2, 0.010, 2], [7, 0.0012, 0]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f * k; o.detune.value = d;
      g.gain.setValueAtTime(0, time); g.gain.linearRampToValueAtTime(a, time + 1.2 + i * 0.15); g.gain.setTargetAtTime(0, time + dur * 0.55, dur * 0.22);
      o.connect(g).connect(hall.in); o.start(time); o.stop(time + dur * 1.8);
    }
  });
  const cues = {
    hush() { hold(radio.gain, 0, 0.5); hold(pad.gain, 0.15, 2); hold(breathOut.gain, 0.5, 2); },
    chime() { const t = now(); audio.bell(hall.in, { time: t, freq: 41.2, dur: 11, gain: 0.42, partials: BELL, attack: 0.05 }); audio.bell(hall.in, { time: t + 2.6, freq: 32.7, dur: 14, gain: 0.42, partials: BELL, attack: 0.05 }); },
    part() { // rollers in a track as long as a continent
      const t = now(); hold(breathOut.gain, 0.06, 0.6);
      roar(t, 9.5, { freq: 95, gain: 0.7, attack: 1.8 });
      roar(t + 0.3, 8.5, { noise: 'pink', type: 'bandpass', freq: 250, to: 130, Q: 1.4, gain: 0.09, attack: 2.2 });
      slide(t, 23, 41, 8.5, 0.20, 2.5);
      for (let i = 0; i < 6; i++) audio.burst(hall.in, { time: t + 0.9 + i * 1.18, dur: 0.7, freq: 62, Q: 1.2, type: 'lowpass', gain: 0.35, attack: 0.03, noise: 'brown' });
    },
    fall() {
      const t = now(); slide(t, 96, 27, 9, 0.16, 2.5); roar(t, 10, { noise: 'pink', type: 'bandpass', freq: 800, to: 150, Q: 0.6, gain: 0.06, attack: 4 });
      chord(t + 5.5, 41, [0, 7, 16, 23, 26], 5.2); chord(t + 10.6, 40, [0, 10, 15, 18], 4.6); chord(t + 15.2, 38, [0, 10, 15, 21, 28], 6.5); // the first bars of what plays in the elevator
      hold(breathOut.gain, 0.4, 3);
    },
    press() { const t = now(); audio.burst(hall.in, { time: t, dur: 0.5, freq: 210, Q: 1.6, gain: 0.55, attack: 0.012, noise: 'brown' }); slide(t, 112, 52, 0.7, 0.22, 0.012); audio.bell(hall.in, { time: t + 0.12, freq: 164.8, dur: 5, gain: 0.05, partials: BELL, attack: 0.03 }); },
    shut() { // the seal closes: a pressure more than a sound
      const t = now(); slide(t, 58, 21, 3.4, 0.62, 0.02); roar(t, 2.8, { freq: 130, to: 60, Q: 0.8, gain: 0.9, attack: 0.015 });
      audio.burst(hall.in, { time: t + 0.02, dur: 0.5, freq: 420, Q: 0.9, gain: 0.14, noise: 'pink' });
    },
    breathe() {
      const t = now(); breathOut.gain.setTargetAtTime(1, t, 0.3); breath(t + 0.4, false, 1.5); breath(t + 3.2, true, 1.2);
      hold(radio.gain, 1, 4); hold(pad.gain, 1, 4);
      const gone = hall; hall = null; setTimeout(() => gone.out.disconnect(), 12000);
    },
  };
  // the moment can be joined at any second, so whichever cue comes first opens the room
  world.userData = { ...world.userData, cues: Object.fromEntries(Object.entries(cues).map(([k, play]) => [k, () => { if (!audio.muted) { enter(); play(); } }])) };
}
