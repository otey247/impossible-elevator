import * as THREE from 'three';
import { HERO } from './trade.js';

/**
 * Soundscape of the Mirror Flats: an almost silent, hushed wind; faint lapping of the water film
 * against the stranded boat; distant flamingo honks (the flock, positional, and the waders); and
 * a very soft, warm, slowly breathing pad.
 */
export function flatsSoundscape(world, { sound, flock, waders, boat, table }) {
  return (audio, bus) => {
    const ctx = audio.ctx;
    const bed = audio.bed(world, 1), day = ctx.createGain(); day.connect(bed); // what belongs to the evening above the water
    Object.assign(sound, otherPlace(audio, world, bed, day));
    // hushed wind: low rolling pink noise + a breathy high band, both slowly swelling
    audio.noiseLoop(day, { type: 'pink', filter: 'lowpass', freq: 380, Q: 0.4, gain: 0.07, lfoRate: 0.045, lfoDepth: 0.55, freqLfoRate: 0.02, freqLfoDepth: 120 });
    audio.noiseLoop(day, { type: 'pink', filter: 'bandpass', freq: 1900, Q: 0.5, gain: 0.008, lfoRate: 0.07, lfoDepth: 0.7, freqLfoRate: 0.05, freqLfoDepth: 700 });
    audio.noiseLoop(bed, { type: 'brown', filter: 'lowpass', freq: 90, Q: 0.6, gain: 0.05, lfoRate: 0.03, lfoDepth: 0.5 });

    // warm breathing pad: an open D chord, each voice swelling on its own slow breath
    {
      const pad = ctx.createGain(); pad.gain.value = 0.032;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3;
      pad.connect(lp).connect(day);
      audio.lfo(lp.frequency, 0.025, 350);
      const notes = [73.42, 110.0, 146.83, 220.0, 277.18, 329.63, 440.0];
      notes.forEach((f, i) => {
        for (const det of [-3, 3]) {
          const o = ctx.createOscillator(); o.type = i < 2 ? 'sine' : 'triangle';
          o.frequency.value = f; o.detune.value = det + (Math.random() - 0.5) * 4;
          const g = ctx.createGain(); g.gain.value = (i < 2 ? 0.5 : 0.28) / (1 + i * 0.25);
          audio.lfo(g.gain, 0.06 + i * 0.013 + Math.random() * 0.02, g.gain.value * 0.85);
          o.connect(g).connect(pad); o.start();
        }
      });
    }

    // the water film lapping softly against the boat hull
    if (boat) {
      const src = audio.spatial(world, boat, { refDistance: 3, rolloff: 1.1, gain: 1 });
      audio.every(bus, 1.2, 3.8, (t) => {
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) {
          const tt = t + i * (0.18 + Math.random() * 0.25);
          audio.burst(src.node, { time: tt, dur: 0.35 + Math.random() * 0.3, freq: 500 + Math.random() * 500, Q: 1.2, type: 'bandpass', gain: 0.05 + Math.random() * 0.04, attack: 0.06, noise: 'pink' });
          audio.chirp(src.node, { time: tt + 0.05, f0: 900 + Math.random() * 500, f1: 500, dur: 0.06, gain: 0.012, type: 'sine' });
        }
      });
    }
    // the tiniest drip near the table: a candle-lit, still place
    if (table) {
      const src = audio.spatial(world, table, { refDistance: 1.5, rolloff: 1.4, gain: 1 });
      audio.every(bus, 5, 12, (t) => {
        const f = 1400 + Math.random() * 900;
        audio.chirp(src.node, { time: t, f0: f, f1: f * 1.9, dur: 0.05, gain: 0.025, type: 'sine' });
        audio.burst(src.node, { time: t, dur: 0.12, freq: 2400, Q: 2, type: 'bandpass', gain: 0.012, attack: 0.005 });
      });
    }

    // flamingo honk: nasal, goose-like, through a formant
    const honk = (dest, t, base, n, gain) => {
      for (let k = 0; k < n; k++) {
        const t0 = t + k * (0.22 + Math.random() * 0.12);
        const f = base * (1 + (Math.random() - 0.5) * 0.12);
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f * 0.92, t0);
        o.frequency.linearRampToValueAtTime(f * 1.06, t0 + 0.05);
        o.frequency.linearRampToValueAtTime(f * 0.86, t0 + 0.2);
        const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = f * 0.5;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1150 + Math.random() * 300; bp.Q.value = 3.5;
        const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 2600; bp2.Q.value = 5;
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(gain, t0 + 0.025); g.gain.setValueAtTime(gain, t0 + 0.12); g.gain.linearRampToValueAtTime(0, t0 + 0.24);
        const g2 = ctx.createGain(); g2.gain.value = 0.25;
        o.connect(bp); o.connect(bp2); o2.connect(g2).connect(bp);
        bp.connect(g); bp2.connect(g);
        g.connect(dest);
        o.start(t0); o.stop(t0 + 0.3); o2.start(t0); o2.stop(t0 + 0.3);
      }
    };
    const flockSrc = audio.spatial(world, flock.position, { refDistance: 14, rolloff: 0.6, maxDistance: 900, gain: 1 });
    flock.src = flockSrc;
    audio.every(bus, 2.5, 7, (t) => {
      honk(flockSrc.node, t, 430 + Math.random() * 120, 1 + Math.floor(Math.random() * 3), 0.14);
      if (Math.random() < 0.5) honk(flockSrc.node, t + 0.4 + Math.random() * 0.6, 380 + Math.random() * 160, 1 + Math.floor(Math.random() * 2), 0.09);
    });
    for (const w of waders) {
      const src = audio.spatial(world, w, { refDistance: 8, rolloff: 0.8, gain: 1 });
      audio.every(bus, 5, 13, (t) => {
        honk(src.node, t, 300 + Math.random() * 80, 1 + Math.floor(Math.random() * 2), 0.07);
        // the low grumbling chatter of a feeding flock
        for (let i = 0; i < 5; i++) audio.chirp(src.node, { time: t + 0.6 + i * 0.09, f0: 220, f1: 180, dur: 0.06, gain: 0.015, type: 'square' });
      });
    }
  };
}

/** The city in the water, and what is heard while it changes places with the evening (see trade.js for when). */
function otherPlace(audio, world, bed, day) {
  const ctx = audio.ctx, at = (x, y, z, o) => audio.spatial(world, new THREE.Vector3(x, y, z), { refDistance: 12, rolloff: 0.5, maxDistance: 900, ...o });
  const bird = at(HERO.x, 0.1, HERO.z, { refDistance: 3, rolloff: 1 }), tower = at(20, 40, -120), track = at(-60, 26, -110), behind = at(0, 30, 90);
  // the hum of ten thousand rooms; under water it is dull and far away
  const city = ctx.createGain(), wet = ctx.createBiquadFilter(); city.gain.value = 0; wet.type = 'lowpass'; wet.frequency.value = 300; wet.Q.value = 0.8; city.connect(wet).connect(bed);
  audio.noiseLoop(city, { type: 'brown', filter: 'lowpass', freq: 210, gain: 0.42, lfoRate: 0.05, lfoDepth: 0.25 });
  audio.noiseLoop(city, { type: 'pink', filter: 'bandpass', freq: 640, Q: 0.5, gain: 0.05, lfoRate: 0.08, lfoDepth: 0.4 });
  for (const f of [55, 82.4, 110.3]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.value = 0.02; o.connect(g).connect(city); o.start(); }
  let was = [-1, -1];

  const tone = (dest, { type = 'sine', from, to = from, dur, gain, attack = 0.01, wait = 0, cutoff = 5000 }) => {
    const t = audio.now + wait, o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff;
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0003, t + dur); o.connect(lp).connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
  };
  const chord = (notes, dur, gain, spread = 0.3) => notes.forEach((f, i) => { for (const d of [0.998, 1.003]) tone(bed, { type: i ? 'sine' : 'triangle', from: f * d, dur, gain: gain / notes.length, attack: dur * 0.35, wait: i * spread, cutoff: 1500 }); });
  const drip = (gain) => { audio.chirp(bird.node, { f0: 620, f1: 1500, dur: 0.07, gain }); audio.burst(bird.node, { dur: 0.3, freq: 1700, Q: 1.4, gain: gain * 0.6, attack: 0.01, noise: 'pink' }); };
  const ding = (src, f, gain, wait = 0) => audio.bell(src.node, { time: audio.now + wait, freq: f, dur: 2.6, gain, partials: [[1, 1], [2.01, 0.35], [3.9, 0.12]] });
  const wave = (from, to, dur, gain) => { audio.burst(bed, { dur, freq: from, sweepTo: to, Q: 0.6, type: 'lowpass', gain, attack: dur * 0.12, noise: 'pink' }); audio.burst(bed, { dur: dur * 0.8, freq: from * 0.2, sweepTo: 40, Q: 0.7, type: 'lowpass', gain: gain * 1.6, attack: 0.08, noise: 'brown' }); };
  return {
    /** Night in the water and night above it, 0..1 each. */
    night(below, above) {
      if (Math.abs(below - was[0]) + Math.abs(above - was[1]) < 0.01) return;
      was = [below, above]; const t = audio.now;
      city.gain.setTargetAtTime(Math.max(below * 0.45, above), t, 0.4); wet.frequency.setTargetAtTime(260 + 4200 * above, t, 0.3); day.gain.setTargetAtTime(1 - 0.75 * above - 0.35 * below, t, 0.6);
    },
    cues: {
      drip: () => drip(0.06),
      look: () => { tone(bed, { from: 46, to: 41, dur: 7, gain: 0.16, attack: 2.5, cutoff: 200 }); chord([220, 233.1], 6, 0.035); },
      dusk: () => { chord([146.8, 174.6, 220, 261.6, 329.6], 15, 0.20, 0.7); for (let i = 0; i < 14; i++) tone(bed, { from: 2600 + Math.random() * 2600, dur: 1.4, gain: 0.006, attack: 0.02, wait: 1.5 + Math.random() * 7 }); },
      lights: () => { for (let i = 0; i < 26; i++) audio.burst(tower.node, { time: audio.now + 0.3 + 8 * Math.random() ** 0.8, dur: 0.012, freq: 1800 + Math.random() * 1400, Q: 5, gain: 0.10 }); chord([73.4, 110, 164.8, 246.9, 370], 17, 0.22, 0.6); },
      lift: () => { ding(tower, 880, 0.06); ding(tower, 698.5, 0.05, 0.45); },
      train: () => { audio.burst(track.node, { dur: 6.5, freq: 240, sweepTo: 330, Q: 0.9, gain: 0.5, attack: 2.5, noise: 'brown' }); for (let i = 0; i < 9; i++) audio.burst(track.node, { time: audio.now + 1 + i * 0.42 + (i % 2) * 0.09, dur: 0.05, freq: 900, Q: 2, gain: 0.05 }); },
      ring: () => { drip(0.09); wave(2600, 220, 7.5, 0.30); tone(bed, { from: 70, to: 32, dur: 3.2, gain: 0.34, attack: 0.05, cutoff: 260 }); },
      rise: () => { chord([73.4, 110, 146.8, 220, 277.2, 370, 440], 15, 0.34, 0.22); tone(behind.node, { type: 'triangle', from: 55, to: 73.4, dur: 9, gain: 0.2, attack: 3, cutoff: 400 }); },
      horn: () => { for (const f of [174.6, 220]) tone(behind.node, { type: 'square', from: f, dur: 2.2, gain: 0.03, attack: 0.05, cutoff: 700 }); },
      back: () => { chord([146.8, 185, 220, 293.7, 440], 13, 0.24, 0.3); audio.burst(bed, { dur: 7, freq: 240, sweepTo: 2300, Q: 0.6, type: 'lowpass', gain: 0.24, attack: 5.4, noise: 'pink' }); },
      home: () => { drip(0.10); tone(bed, { from: 32, to: 58, dur: 1.4, gain: 0.22, attack: 0.03, cutoff: 260 }); },
    },
  };
}
