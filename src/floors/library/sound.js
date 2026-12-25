import * as THREE from 'three';

/*
 * The Infinite Library soundscape:
 *  - hushed room tone and a slow movement of air up the shaft
 *  - a slow clock ticking above the elevator (sample-accurate scheduling)
 *  - page turns at reading tables and in distant galleries above and below
 *  - creaks of old wood (shelves, ladders, the stair) and the odd book being closed far away
 *  - positional wingbeats and page flutter that follow the flying flock
 *  - faint whispering rising from the depths of the shaft
 *  - a thin cold wind at the doorway to the Polar Night
 */
export function setupLibraryAudio(audio, bus, world, o) {
  const ctx = audio.ctx;
  const now = () => ctx.currentTime;
  const R = (a, b) => a + Math.random() * (b - a);

  /* ---------- room tone + shaft air ---------- */
  const bed = audio.bed(world, 1);
  audio.noiseLoop(bed, { type: 'brown', filter: 'lowpass', freq: 170, Q: 0.6, gain: 0.05, lfoRate: 0.03, lfoDepth: 0.25 });
  audio.noiseLoop(bed, { type: 'pink', filter: 'bandpass', freq: 950, Q: 0.35, gain: 0.0075, lfoRate: 0.05, lfoDepth: 0.3 });
  const shaft = audio.spatial(world, o.shaft, { refDistance: 4, rolloff: 0.5, gain: 1 });
  audio.noiseLoop(shaft.node, { type: 'brown', filter: 'lowpass', freq: 280, Q: 0.9, gain: 0.07, lfoRate: 0.045, lfoDepth: 0.55, freqLfoRate: 0.02, freqLfoDepth: 90 });
  audio.noiseLoop(shaft.node, { type: 'pink', filter: 'bandpass', freq: 420, Q: 1.5, gain: 0.012, lfoRate: 0.07, lfoDepth: 0.6 });

  /* ---------- the clock ---------- */
  const clock = audio.spatial(world, o.clock, { refDistance: 1.6, rolloff: 0.9, gain: 1 });
  const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 650; body.Q.value = 3; body.gain.value = 8;
  body.connect(clock.node);
  const tick = (time, tock) => {
    const src = ctx.createBufferSource(); src.buffer = audio.noise('white', 1);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = tock ? 2300 : 3100; bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(tock ? 0.11 : 0.13, time + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0005, time + 0.05);
    src.connect(bp).connect(g).connect(body);
    src.start(time, Math.random() * 0.8); src.stop(time + 0.08);
    audio.chirp(body, { time, f0: tock ? 1350 : 1650, f1: tock ? 1250 : 1500, dur: 0.035, gain: 0.018, type: 'triangle' });
  };
  let nextTick = 0, tickN = 0, lastChime = now();
  const sched = setInterval(() => {
    if (bus.level < 0.01 || audio.muted) { nextTick = 0; return; }
    const t = now();
    if (nextTick < t) nextTick = Math.ceil(t) + 0.05;
    while (nextTick < t + 0.6) {
      tick(nextTick, (tickN++ & 1) === 1);
      if (nextTick - lastChime > 75) { lastChime = nextTick; chime(nextTick + 0.5); }
      nextTick += 1.0;
    }
  }, 200);
  const chime = (time) => {
    const notes = [392, 329.6, 349.2, 261.6];
    notes.forEach((f, i) => audio.bell(clock.node, { time: time + i * 0.9, freq: f, dur: 3.5, gain: 0.025, partials: [[1, 1], [2.0, 0.35], [3.01, 0.12], [4.2, 0.05]] }));
  };
  void sched;

  /* ---------- page turns ---------- */
  const pageSrcs = o.pageSpots.map((p) => audio.spatial(world, p, { refDistance: 1.4, rolloff: 1.0, gain: 1 }));
  const pageTurn = (dest, time, k = 1) => {
    const dur = R(0.35, 0.7);
    const src = ctx.createBufferSource(); src.buffer = audio.noise('white', 2);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(R(1400, 2000), time);
    bp.frequency.linearRampToValueAtTime(R(3200, 4800), time + dur * 0.6);
    bp.frequency.linearRampToValueAtTime(R(1800, 2400), time + dur);
    const g = ctx.createGain();
    const N = 48, curve = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const x = i / (N - 1);
      const env = Math.sin(Math.PI * Math.pow(x, 0.7));
      curve[i] = 0.06 * k * env * (0.35 + 0.65 * Math.random() * Math.random() * 2);
    }
    g.gain.setValueAtTime(0, time);
    g.gain.setValueCurveAtTime(curve, time, dur);
    src.connect(bp).connect(g).connect(dest);
    src.start(time, Math.random()); src.stop(time + dur + 0.05);
    // the page settles
    audio.burst(dest, { time: time + dur * 0.92, dur: 0.07, freq: 600, Q: 0.6, type: 'lowpass', gain: 0.05 * k, noise: 'pink' });
  };
  audio.every(bus, 3, 9, (time) => {
    const s = pageSrcs[Math.floor(Math.random() * pageSrcs.length)];
    pageTurn(s.node, time, R(0.6, 1.1));
    if (Math.random() < 0.3) pageTurn(s.node, time + R(0.8, 1.6), R(0.5, 0.9));
  });

  /* ---------- creaks and distant books closing ---------- */
  const creakSrcs = o.creakSpots.map((p) => audio.spatial(world, p, { refDistance: 2, rolloff: 0.9, gain: 1 }));
  const creak = (dest, time) => {
    const dur = R(0.35, 1.3);
    const osc = ctx.createOscillator(); osc.type = 'sawtooth';
    const f0 = R(38, 85);
    const N = 24, fc = new Float32Array(N);
    let f = f0;
    for (let i = 0; i < N; i++) { f = Math.max(25, f * (0.94 + Math.random() * 0.13)); fc[i] = f; }
    osc.frequency.setValueCurveAtTime(fc, time, dur);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = R(380, 950); bp.Q.value = R(4, 9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(R(0.03, 0.06), time + dur * 0.25);
    g.gain.linearRampToValueAtTime(R(0.01, 0.04), time + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, time + dur);
    osc.connect(bp).connect(g).connect(dest);
    osc.start(time); osc.stop(time + dur + 0.05);
  };
  audio.every(bus, 6, 16, (time) => creak(creakSrcs[Math.floor(Math.random() * creakSrcs.length)].node, time));
  const far = o.farSpots.map((p) => audio.spatial(world, p, { refDistance: 3, rolloff: 0.7, gain: 1 }));
  audio.every(bus, 14, 34, (time) => {
    const d = far[Math.floor(Math.random() * far.length)].node;
    // a heavy book closed somewhere far away
    audio.burst(d, { time, dur: 0.09, freq: 260, Q: 0.7, type: 'lowpass', gain: 0.22, noise: 'pink' });
    audio.chirp(d, { time, f0: 140, f1: 70, dur: 0.12, gain: 0.08, type: 'sine' });
  });

  /* ---------- the flock ---------- */
  const flock = audio.spatial(world, o.flockAt(0, new THREE.Vector3()), { refDistance: 2.2, rolloff: 1.0, gain: 1 });
  const flutter = audio.noiseLoop(flock.node, { type: 'pink', filter: 'bandpass', freq: 1700, Q: 0.7, gain: 0.03, lfoRate: 3.1, lfoDepth: 0.85 });
  audio.noiseLoop(flock.node, { type: 'pink', filter: 'bandpass', freq: 2600, Q: 0.9, gain: 0.018, lfoRate: 2.3, lfoDepth: 0.9 });
  void flutter;
  audio.every(bus, 0.09, 0.3, (time) => {
    audio.burst(flock.node, { time, dur: R(0.04, 0.08), freq: R(900, 2400), Q: 0.6, gain: R(0.03, 0.07), noise: 'pink' });
  });
  audio.every(bus, 2.5, 6, (time) => pageTurn(flock.node, time, 0.8));
  world.onUpdate((dt, t) => { o.flockAt(t, flock.pos); });

  /* ---------- whispering from the depths ---------- */
  const whisperSrcs = o.whisperSpots.map((p) => audio.spatial(world, p, { refDistance: 3, rolloff: 0.6, gain: 1 }));
  const whisper = (dest, time) => {
    const n = 5 + Math.floor(Math.random() * 10);
    let t = time;
    const lvl = R(0.5, 1);
    for (let i = 0; i < n; i++) {
      const d = R(0.07, 0.2);
      const src = ctx.createBufferSource(); src.buffer = audio.noise('white', 2);
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 7;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 9;
      const a = R(900, 1500), b = R(1900, 2900);
      f1.frequency.setValueAtTime(a, t); f1.frequency.linearRampToValueAtTime(a * R(0.8, 1.25), t + d);
      f2.frequency.setValueAtTime(b, t); f2.frequency.linearRampToValueAtTime(b * R(0.85, 1.2), t + d);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.09 * lvl, t + d * 0.3);
      g.gain.linearRampToValueAtTime(0, t + d);
      src.connect(f1).connect(g); src.connect(f2).connect(g);
      g.connect(dest);
      src.start(t, Math.random()); src.stop(t + d + 0.02);
      if (Math.random() < 0.25) audio.burst(dest, { time: t + d, dur: R(0.06, 0.14), freq: R(5000, 7000), Q: 1.2, gain: 0.012 * lvl });
      t += d + (Math.random() < 0.2 ? R(0.12, 0.3) : R(0.01, 0.05));
    }
  };
  audio.every(bus, 12, 28, (time) => whisper(whisperSrcs[Math.floor(Math.random() * whisperSrcs.length)].node, time));

  /* ---------- cold wind at the doorway to the Polar Night ---------- */
  const cold = audio.spatial(world, o.door, { refDistance: 1.0, rolloff: 1.5, gain: 1 });
  audio.noiseLoop(cold.node, { type: 'white', filter: 'bandpass', freq: 1150, Q: 9, gain: 0.02, lfoRate: 0.13, lfoDepth: 0.6, freqLfoRate: 0.07, freqLfoDepth: 260 });
  audio.noiseLoop(cold.node, { type: 'pink', filter: 'highpass', freq: 2500, Q: 0.5, gain: 0.012, lfoRate: 0.2, lfoDepth: 0.5 });
  audio.noiseLoop(cold.node, { type: 'brown', filter: 'lowpass', freq: 220, Q: 0.7, gain: 0.04, lfoRate: 0.09, lfoDepth: 0.5 });

  /* ---------- the flock becomes a whale ---------- */
  // heard from where its head is, and through a hall that goes on for ever in both directions; both exist only while it is there
  let hall = null, from = null;
  const at = new THREE.Vector3();
  world.onUpdate(() => { if (hall) hall.body.pos.copy(o.whaleAt(at)); });
  const enter = () => {
    if (hall) return;
    from ??= { body: audio.spatial(world, o.whaleAt(at).clone(), { refDistance: 4, rolloff: 0.6, gain: 1 }), deep: audio.spatial(world, o.whisperSpots[0], { refDistance: 9, rolloff: 0.4, gain: 1 }) };
    const { body, deep } = from, room = ctx.createConvolver(), wet = ctx.createGain(), dry = ctx.createGain(), out = audio.bed(world, 1);
    room.buffer = audio.impulse(7, 2.2, 1500); wet.gain.value = 0.8; dry.gain.value = 1; dry.connect(body.node); dry.connect(room); room.connect(wet).connect(out);
    hall = { in: dry, body, deep, room, out };
  };
  /** A great many wings: noise that beats. */
  const wings = (time, dur, gain, freq, attack, rate = 9) => {
    for (const [f, k, r] of [[freq, 1, rate], [freq * 1.9, 0.5, rate * 1.31], [freq * 0.45, 0.8, rate * 0.7]]) {
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain(), beat = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      src.buffer = audio.noise('pink', 5); src.loop = true; bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 0.7; lfo.frequency.value = r; depth.gain.value = 0.42; beat.gain.value = 0.58;
      lfo.connect(depth).connect(beat.gain); g.gain.setValueAtTime(0, time); g.gain.linearRampToValueAtTime(gain * k, time + attack); g.gain.setTargetAtTime(0, time + dur * 0.68, dur * 0.11);
      src.connect(bp).connect(beat).connect(g).connect(hall.in); src.start(time, Math.random() * 3); src.stop(time + dur + 0.3); lfo.start(time); lfo.stop(time + dur + 0.3);
    }
  };
  /** One call: a voice as long as a room, gliding between notes. pitch: [second, hertz] pairs. */
  const call = (dest, time, pitch, gain) => {
    const dur = pitch[pitch.length - 1][0], g = ctx.createGain(), vowel = ctx.createBiquadFilter(), throat = ctx.createBiquadFilter();
    vowel.type = 'bandpass'; vowel.Q.value = 1.6; vowel.frequency.setValueAtTime(260, time); vowel.frequency.linearRampToValueAtTime(720, time + dur * 0.55); vowel.frequency.linearRampToValueAtTime(300, time + dur);
    throat.type = 'lowpass'; throat.frequency.value = 420;
    for (const [k, type, a] of [[1, 'sawtooth', 0.55], [1.004, 'sawtooth', 0.4], [0.5, 'sine', 0.9], [2.01, 'triangle', 0.25]]) {
      const osc = ctx.createOscillator(), v = ctx.createGain(); osc.type = type; v.gain.value = a; osc.frequency.setValueAtTime(pitch[0][1] * k, time);
      for (const [s, f] of pitch.slice(1)) osc.frequency.exponentialRampToValueAtTime(f * k, time + s);
      osc.connect(v); v.connect(vowel); v.connect(throat); osc.start(time); osc.stop(time + dur + 0.2);
    }
    vowel.connect(g); throat.connect(g); g.connect(dest);
    g.gain.setValueAtTime(0, time); g.gain.linearRampToValueAtTime(gain, time + dur * 0.22); g.gain.setValueAtTime(gain, time + dur * 0.6); g.gain.linearRampToValueAtTime(0, time + dur);
  };
  const knock = (time, gain) => { const s = creakSrcs[Math.floor(Math.random() * creakSrcs.length)].node; audio.burst(s, { time, dur: R(0.04, 0.08), freq: R(240, 520), Q: 0.8, type: 'lowpass', gain, noise: 'pink' }); };
  const cues = {
    stir() { // the shelves are not as still as they were
      const t = now();
      for (let i = 0; i < 9; i++) pageTurn(pageSrcs[i % pageSrcs.length].node, t + 0.2 + i * R(0.25, 0.42), 0.5 + i * 0.08);
      for (let i = 0; i < 46; i++) knock(t + 0.5 + 3.4 * Math.sqrt(Math.random()), R(0.03, 0.09));
      creak(creakSrcs[0].node, t + 0.8); creak(creakSrcs[1].node, t + 1.9);
    },
    rise() { const t = now(); wings(t, 9.5, 0.34, 1250, 5, 10); wings(t + 1.5, 8, 0.20, 420, 5, 6); },
    gather() { const t = now(); wings(t, 7, 0.20, 520, 1.4, 5); for (let i = 0; i < 60; i++) knock(t + 0.6 + 5 * Math.random(), R(0.02, 0.06)); audio.chirp(hall.in, { time: t + 4.6, f0: 62, f1: 34, dur: 2.2, gain: 0.30 }); },
    song() { const t = now(); call(hall.in, t, [[0, 74], [1.1, 116], [2.6, 98], [3.6, 65]], 0.34); call(hall.in, t + 4.0, [[0, 131], [0.9, 196], [1.5, 185], [2.5, 98]], 0.20); },
    pass() { const t = now(); wings(t, 7, 0.13, 330, 2.5, 1.3); call(hall.in, t + 1.6, [[0, 49], [2.2, 58], [4.2, 41]], 0.42); },
    answer() { const t = now(); call(hall.deep.node, t, [[0, 98], [1.6, 147], [3.4, 87]], 0.5); call(hall.room, t, [[0, 98], [1.6, 147], [3.4, 87]], 0.05); },
    blow() {
      const t = now(); audio.burst(hall.in, { time: t, dur: 1.5, freq: 620, Q: 0.5, gain: 0.75, attack: 0.05, noise: 'pink', sweepTo: 1500 }); audio.burst(hall.in, { time: t, dur: 0.9, freq: 160, Q: 0.7, type: 'lowpass', gain: 0.5, attack: 0.03, noise: 'brown' });
      for (let i = 0; i < 16; i++) pageTurn(shaft.node, t + 0.5 + i * R(0.3, 0.6), R(0.5, 1));
    },
    fluke() { const t = now(); wings(t, 4.6, 0.20, 240, 1.6, 0.9); audio.chirp(hall.in, { time: t + 1.4, f0: 70, f1: 28, dur: 3.2, gain: 0.34 }); },
    rivers() { const t = now(); wings(t, 8, 0.36, 1100, 2.6, 11); wings(t, 7, 0.18, 380, 2.6, 6); },
    home() { // every book in its place, the last ones singly
      const t = now(); for (let i = 0; i < 120; i++) knock(t + 3.6 * Math.random() ** 1.2, R(0.04, 0.12)); for (const s of [3.9, 4.25, 5.1]) knock(t + s, 0.14);
      const gone = hall; hall = null; setTimeout(() => { gone.out.disconnect(); gone.in.disconnect(); }, 14000);
    },
  };
  // the moment can be joined at any second, so whichever cue comes first opens the hall
  world.userData = { ...world.userData, cues: Object.fromEntries(Object.entries(cues).map(([k, play]) => [k, () => { if (!audio.muted) { enter(); play(); } }])) };
}
