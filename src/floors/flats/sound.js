/**
 * Soundscape of the Mirror Flats: an almost silent, hushed wind; faint lapping of the water film
 * against the stranded boat; distant flamingo honks (the flock, positional, and the waders); and
 * a very soft, warm, slowly breathing pad.
 */
export function flatsSoundscape(world, { flock, waders, boat, table }) {
  return (audio, bus) => {
    const ctx = audio.ctx;
    const bed = audio.bed(world, 1);
    // hushed wind: low rolling pink noise + a breathy high band, both slowly swelling
    audio.noiseLoop(bed, { type: 'pink', filter: 'lowpass', freq: 380, Q: 0.4, gain: 0.07, lfoRate: 0.045, lfoDepth: 0.55, freqLfoRate: 0.02, freqLfoDepth: 120 });
    audio.noiseLoop(bed, { type: 'pink', filter: 'bandpass', freq: 1900, Q: 0.5, gain: 0.008, lfoRate: 0.07, lfoDepth: 0.7, freqLfoRate: 0.05, freqLfoDepth: 700 });
    audio.noiseLoop(bed, { type: 'brown', filter: 'lowpass', freq: 90, Q: 0.6, gain: 0.05, lfoRate: 0.03, lfoDepth: 0.5 });

    // warm breathing pad: an open D chord, each voice swelling on its own slow breath
    {
      const pad = ctx.createGain(); pad.gain.value = 0.032;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3;
      pad.connect(lp).connect(bed);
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
