import * as THREE from 'three';

/*
 * Low Orbit soundscape, heard from inside a pressure suit:
 *  - breathing (inhale / exhale cycles) and the suit's fans, hiss and motor whine
 *  - a low structural hum and coolant pumps conducted through the deck (positional)
 *  - servo whirs from the solar array joints and the robotic arm (driven by the animation)
 *  - rare garbled radio chatter framed by Quindar tones, and suit telemetry beeps
 *  - a vast, slow pad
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
}
