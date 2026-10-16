/** Synthesised footsteps that match the surface of the world the player walks in. */
const SURF = {
  stone: { freq: 1800, Q: 1.2, dur: 0.07, gain: 0.16, low: 160, lowGain: 0.12 },
  wood: { freq: 900, Q: 1.4, dur: 0.09, gain: 0.14, low: 120, lowGain: 0.18 },
  metal: { freq: 2600, Q: 3, dur: 0.12, gain: 0.12, low: 220, lowGain: 0.1, ring: 1 },
  grass: { freq: 3200, Q: 0.5, dur: 0.16, gain: 0.08, low: 0, lowGain: 0, noise: 'pink', crunch: 1 },
  leaves: { freq: 2600, Q: 0.6, dur: 0.2, gain: 0.12, low: 90, lowGain: 0.08, noise: 'pink', crunch: 1 },
  snow: { freq: 1400, Q: 0.6, dur: 0.22, gain: 0.14, low: 0, lowGain: 0, noise: 'pink', crunch: 2 },
  sand: { freq: 2200, Q: 0.4, dur: 0.18, gain: 0.07, low: 0, lowGain: 0, noise: 'pink' },
  water: { freq: 1100, Q: 0.8, dur: 0.25, gain: 0.12, low: 300, lowGain: 0.06, splash: 1 },
  carpet: { freq: 600, Q: 0.6, dur: 0.07, gain: 0.05, low: 100, lowGain: 0.08 },
  ice: { freq: 3000, Q: 2, dur: 0.06, gain: 0.1, low: 200, lowGain: 0.08 },
};

export function footstep(audio, world, player, run) {
  if (!audio.ready || !world.audio || !world.audio.input) return;
  if (world.movement === 'swim') return;
  const s = SURF[world.surface || 'stone'] || SURF.stone;
  const dest = world.audio.input;
  const t = audio.now;
  const g = s.gain * (run ? 1.35 : 1) * (0.8 + Math.random() * 0.4);
  const f = s.freq * (0.85 + Math.random() * 0.3);
  if (s.crunch) {
    for (let i = 0; i < 3 + s.crunch * 2; i++) audio.burst(dest, { time: t + i * 0.025 + Math.random() * 0.02, dur: s.dur * 0.4, freq: f * (0.7 + Math.random() * 0.8), Q: s.Q, gain: g * 0.6, noise: s.noise || 'white' });
  } else audio.burst(dest, { time: t, dur: s.dur, freq: f, Q: s.Q, gain: g, noise: s.noise || 'white' });
  if (s.low) audio.burst(dest, { time: t, dur: 0.09, freq: s.low, Q: 0.8, type: 'lowpass', gain: s.lowGain * (run ? 1.3 : 1), noise: 'brown' });
  if (s.ring) audio.bell(dest, { time: t, freq: 1400 + Math.random() * 300, dur: 0.25, gain: 0.015 });
  if (s.splash) audio.burst(dest, { time: t + 0.03, dur: 0.3, freq: 2500, Q: 0.5, gain: g * 0.6, sweepTo: 600, noise: 'pink' });
}
