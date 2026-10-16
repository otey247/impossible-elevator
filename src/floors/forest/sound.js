import * as THREE from 'three';

/**
 * The Old Growth soundscape:
 *  canopy wind with gusts (bed + high positional sources), leaf rustle riding the gusts,
 *  hermit thrush phrases, chickadee calls, a Pacific wren's tumbling song, distant woodpecker
 *  drumming, a trickling creek (several positional sources + droplet blips), deep trunk creaks.
 */
export function forestSoundscape(audio, bus, world, { creek, trees }) {
  const ctx = audio.ctx;
  const R = Math.random;

  /* ---------------- wind + rustle bed with gusts ---------------- */
  const bed = audio.bed(world, 1);
  const wind = audio.noiseLoop(bed, { type: 'pink', filter: 'bandpass', freq: 420, Q: 0.45, gain: 0.07, freqLfoRate: 0.03, freqLfoDepth: 120 });
  const air = audio.noiseLoop(bed, { type: 'brown', filter: 'lowpass', freq: 160, Q: 0.6, gain: 0.05 });
  const rustle = audio.noiseLoop(bed, { type: 'white', filter: 'highpass', freq: 3800, Q: 0.5, gain: 0.0 });
  const rustleLo = audio.noiseLoop(bed, { type: 'pink', filter: 'bandpass', freq: 1700, Q: 0.7, gain: 0.0 });
  audio.every(bus, 5, 13, (t) => {
    const peak = 0.4 + R() * 0.6, rise = 1.5 + R() * 2.5, hold = 1 + R() * 3;
    wind.gain.gain.setTargetAtTime(0.07 + peak * 0.11, t, rise * 0.5);
    wind.gain.gain.setTargetAtTime(0.07, t + rise + hold, 2.5);
    wind.filter.frequency.setTargetAtTime(420 + peak * 260, t, rise * 0.5);
    wind.filter.frequency.setTargetAtTime(420, t + rise + hold, 3);
    rustle.gain.gain.setTargetAtTime(0.012 + peak * 0.035, t + 0.3, rise * 0.45);
    rustle.gain.gain.setTargetAtTime(0.004, t + rise + hold, 2.0);
    rustleLo.gain.gain.setTargetAtTime(0.01 + peak * 0.03, t + 0.3, rise * 0.5);
    rustleLo.gain.gain.setTargetAtTime(0.003, t + rise + hold, 2.2);
  });
  rustle.gain.gain.value = 0.004; rustleLo.gain.gain.value = 0.003;

  // high canopy wind, positional (gives height)
  for (const [x, y, z] of [[-30, 55, -30], [35, 60, -20], [0, 65, 40], [-40, 50, 25]]) {
    const s = audio.spatial(world, new THREE.Vector3(x, y, z), { refDistance: 30, rolloff: 0.6, gain: 1 });
    audio.noiseLoop(s.node, { type: 'pink', filter: 'bandpass', freq: 650 + R() * 400, Q: 0.6, gain: 0.05, lfoRate: 0.05 + R() * 0.05, lfoDepth: 0.8 });
  }

  /* ---------------- creek ---------------- */
  const creekSrc = [];
  const near = creek.filter(([x, z]) => Math.hypot(x, z) < 70);
  for (let i = 0; i < near.length; i += Math.max(1, Math.floor(near.length / 5))) {
    const [x, z] = near[i];
    const s = audio.spatial(world, new THREE.Vector3(x, -0.2, z), { refDistance: 3, rolloff: 1.1, gain: 1 });
    audio.noiseLoop(s.node, { type: 'white', filter: 'bandpass', freq: 2400 + R() * 1200, Q: 0.9, gain: 0.05, lfoRate: 1.7 + R(), lfoDepth: 0.5 });
    audio.noiseLoop(s.node, { type: 'pink', filter: 'bandpass', freq: 650 + R() * 300, Q: 1.2, gain: 0.07, lfoRate: 0.8 + R(), lfoDepth: 0.5, freqLfoRate: 0.6, freqLfoDepth: 200 });
    creekSrc.push(s);
  }
  if (creekSrc.length) {
    audio.every(bus, 0.035, 0.22, (t) => {
      const s = creekSrc[Math.floor(R() * creekSrc.length)];
      const f0 = 500 + R() * 1400;
      audio.chirp(s.node, { time: t, f0, f1: f0 * (1.6 + R() * 1.4), dur: 0.018 + R() * 0.04, gain: 0.025 + R() * 0.05, type: 'sine' });
      if (R() < 0.3) audio.chirp(s.node, { time: t + 0.03, f0: f0 * 1.3, f1: f0 * 2.6, dur: 0.02, gain: 0.02, type: 'sine' });
    });
  }

  /* ---------------- birds ---------------- */
  const birdSpot = (minR, maxR, yMin, yMax) => {
    const a = R() * Math.PI * 2, r = minR + R() * (maxR - minR);
    return new THREE.Vector3(Math.cos(a) * r, yMin + R() * (yMax - yMin), Math.sin(a) * r);
  };
  const birds = (n, minR, maxR, yMin, yMax, gain) => Array.from({ length: n }, () => audio.spatial(world, birdSpot(minR, maxR, yMin, yMax), { refDistance: 6, rolloff: 0.9, gain }));

  // hermit thrush: a long clear note then a fluty, fluttering spiral upward
  const thrushes = birds(3, 15, 45, 4, 16, 1);
  const thrushPhrase = (dest, t) => {
    const base = [1650, 1900, 2250, 2600][Math.floor(R() * 4)] * (0.97 + R() * 0.06);
    const o = ctx.createOscillator(), o2 = ctx.createOscillator();
    const fm = ctx.createOscillator(), fmg = ctx.createGain();
    fm.frequency.value = 34 + R() * 12; fmg.gain.value = 0;
    fm.connect(fmg); fmg.connect(o.frequency); fmg.connect(o2.frequency);
    const g = ctx.createGain(), g2 = ctx.createGain();
    g.gain.value = 0; g2.gain.value = 0.18;
    o.connect(g); o2.connect(g2); g2.connect(g);
    g.connect(dest);
    let tt = t;
    o.frequency.setValueAtTime(base, tt); o2.frequency.setValueAtTime(base * 2, tt);
    g.gain.setValueAtTime(0, tt);
    g.gain.linearRampToValueAtTime(0.09, tt + 0.03);
    g.gain.setValueAtTime(0.09, tt + 0.24);
    o.frequency.linearRampToValueAtTime(base * 0.985, tt + 0.27);
    g.gain.linearRampToValueAtTime(0.0, tt + 0.3);
    tt += 0.33;
    const ratios = [1.5, 1.82, 1.6, 2.05, 1.75, 2.3, 2.0, 2.45];
    const n = 4 + Math.floor(R() * 4);
    for (let i = 0; i < n; i++) {
      const f = base * ratios[i] * (0.98 + R() * 0.04);
      const d = 0.055 + R() * 0.03;
      o.frequency.setValueAtTime(f, tt); o2.frequency.setValueAtTime(f * 2, tt);
      o.frequency.exponentialRampToValueAtTime(f * (R() < 0.5 ? 1.06 : 0.94), tt + d);
      fmg.gain.setValueAtTime(f * 0.035, tt);
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(0.065 * (1 - i / (n + 3)), tt + 0.012);
      g.gain.linearRampToValueAtTime(0, tt + d);
      tt += d + 0.012;
    }
    [o, o2, fm].forEach((x) => { x.start(t); x.stop(tt + 0.1); });
  };
  thrushes.forEach((s) => audio.every(bus, 3.5, 9, (t) => { if (R() < 0.8) thrushPhrase(s.node, t); }));

  // chickadees: "fee-bee" whistles and "chick-a-dee-dee-dee"
  const chicks = birds(2, 8, 30, 3, 12, 1);
  chicks.forEach((s) => audio.every(bus, 6, 16, (t) => {
    if (R() < 0.55) {
      const f = 3900 + R() * 300;
      audio.chirp(s.node, { time: t, f0: f, f1: f * 0.97, dur: 0.34, gain: 0.05 });
      audio.chirp(s.node, { time: t + 0.42, f0: f * 0.86, f1: f * 0.83, dur: 0.38, gain: 0.045 });
      if (R() < 0.5) {
        audio.chirp(s.node, { time: t + 1.6, f0: f, f1: f * 0.97, dur: 0.32, gain: 0.04 });
        audio.chirp(s.node, { time: t + 2.0, f0: f * 0.86, f1: f * 0.83, dur: 0.36, gain: 0.037 });
      }
    } else {
      audio.chirp(s.node, { time: t, f0: 7200, f1: 3600, dur: 0.035, gain: 0.04 });
      audio.chirp(s.node, { time: t + 0.06, f0: 5200, f1: 4200, dur: 0.05, gain: 0.035 });
      const k = 3 + Math.floor(R() * 3);
      for (let i = 0; i < k; i++) audio.chirp(s.node, { time: t + 0.16 + i * 0.15, f0: 2500, f1: 2350, dur: 0.12, gain: 0.03, type: 'sawtooth', fmRatio: 0.09, fmDepth: 400 });
    }
  }));

  // Pacific wren: long tinkling cascade of very fast notes
  const wren = birds(1, 18, 30, 0.5, 3, 1)[0];
  audio.every(bus, 14, 30, (t) => {
    const dur = 3 + R() * 3;
    let tt = t;
    let f = 5000 + R() * 2000;
    while (tt < t + dur) {
      f = Math.min(8500, Math.max(3800, f + (R() - 0.5) * 1800));
      const d = 0.03 + R() * 0.03;
      audio.chirp(wren.node, { time: tt, f0: f, f1: f * (0.85 + R() * 0.3), dur: d, gain: 0.018 + R() * 0.012 });
      tt += d + (R() < 0.15 ? 0.06 : 0.008);
    }
  });

  // woodpecker drumming, far away
  const pecks = birds(2, 40, 65, 8, 25, 1.4);
  const knock = (dest, t, g) => {
    audio.burst(dest, { time: t, dur: 0.018, freq: 1200 + R() * 300, Q: 3, gain: g, noise: 'white' });
    audio.chirp(dest, { time: t, f0: 520, f1: 380, dur: 0.03, gain: g * 0.6 });
  };
  pecks.forEach((s) => audio.every(bus, 10, 26, (t) => {
    if (R() < 0.65) {
      const n = 14 + Math.floor(R() * 10);
      let tt = t, gap = 0.065;
      for (let i = 0; i < n; i++) { knock(s.node, tt, 0.07 * (1 - (i / n) * 0.4)); tt += gap; gap *= 0.985; }
    } else {
      for (let i = 0; i < 4 + R() * 4; i++) knock(s.node, t + i * (0.5 + R() * 0.6), 0.06);
    }
  }));

  /* ---------------- trunk creaks ---------------- */
  const big = trees.filter((t) => Math.hypot(t.x, t.z) < 45 && t.R > 1.6);
  const creakSrc = big.slice(0, 5).map((t) => audio.spatial(world, new THREE.Vector3(t.x, 18 + R() * 10, t.z), { refDistance: 8, rolloff: 0.8, gain: 1 }));
  const creak = (dest, t) => {
    const dur = 0.9 + R() * 1.8;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    const f0 = 55 + R() * 50;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.linearRampToValueAtTime(f0 * (0.8 + R() * 0.5), t + dur);
    const am = ctx.createOscillator(); am.type = 'square'; am.frequency.setValueAtTime(14 + R() * 18, t);
    am.frequency.linearRampToValueAtTime(8 + R() * 20, t + dur);
    const amg = ctx.createGain(); amg.gain.value = 0.5;
    const vca = ctx.createGain(); vca.gain.value = 0.5;
    am.connect(amg).connect(vca.gain);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 7; bp.frequency.setValueAtTime(380 + R() * 400, t);
    bp.frequency.linearRampToValueAtTime(300 + R() * 600, t + dur);
    const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.Q.value = 4; bp2.frequency.value = 1100 + R() * 500;
    const env = ctx.createGain(); env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.07, t + dur * 0.3);
    env.gain.linearRampToValueAtTime(0.05, t + dur * 0.7);
    env.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(vca); vca.connect(bp); vca.connect(bp2); bp.connect(env); bp2.connect(env); env.connect(dest);
    o.start(t); am.start(t); o.stop(t + dur + 0.05); am.stop(t + dur + 0.05);
  };
  if (creakSrc.length) audio.every(bus, 11, 28, (t) => creak(creakSrc[Math.floor(R() * creakSrc.length)].node, t));

  /* ---------------- small rustles in the ferns ---------------- */
  const rustleSrc = [[-4, -6], [5, -8], [-7, 3], [6, 4], [-12, -16], [2, -16]].map(([x, z]) => audio.spatial(world, new THREE.Vector3(x, 0.3, z), { refDistance: 2.5, rolloff: 1.2, gain: 1 }));
  audio.every(bus, 7, 18, (t) => {
    const s = rustleSrc[Math.floor(R() * rustleSrc.length)];
    const n = 4 + Math.floor(R() * 10);
    for (let i = 0; i < n; i++) audio.burst(s.node, { time: t + i * (0.04 + R() * 0.09), dur: 0.05 + R() * 0.08, freq: 2500 + R() * 3500, Q: 0.6, gain: 0.03 + R() * 0.03, noise: 'pink' });
  });
}
