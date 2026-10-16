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
}
