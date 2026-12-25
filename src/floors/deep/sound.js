
/**
 * Soundscape of The Deep: pressure drone, distant rumble, the diver's own breath bubbles,
 * whale song that follows the whale, reef clicks, ruin creaks, bubbling vent, high shimmer.
 */
export function deepSoundscape(world, { whale, vent, reefSpots, ruinSpots, state }) {
  return (audio, bus) => {
    const ctx = audio.ctx;
    const bed = audio.bed(world, 1);
    // muffled deep-water drone: low pink/brown noise + sub sine that slowly breathes
    audio.noiseLoop(bed, { type: 'brown', filter: 'lowpass', freq: 180, Q: 0.5, gain: 0.16, lfoRate: 0.05, lfoDepth: 0.35 });
    audio.noiseLoop(bed, { type: 'pink', filter: 'bandpass', freq: 420, Q: 0.6, gain: 0.025, lfoRate: 0.07, lfoDepth: 0.5, freqLfoRate: 0.03, freqLfoDepth: 160 });
    audio.drone(bed, { freq: 41, type: 'sine', voices: 2, detune: 5, cutoff: 140, gain: 0.07, lfoRate: 0.04 });
    audio.drone(bed, { freq: 61.5, type: 'triangle', voices: 2, detune: 9, cutoff: 200, gain: 0.025, lfoRate: 0.06 });
    // soft high shimmer: very quiet, slowly tremoloing sine cluster + airy hiss
    {
      const sh = ctx.createGain(); sh.gain.value = 0.006; sh.connect(bed);
      for (const f of [2637, 3136, 3951, 4699]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.002);
        const g = ctx.createGain(); g.gain.value = 0.25;
        audio.lfo(g.gain, 0.05 + Math.random() * 0.08, 0.25);
        o.connect(g).connect(sh); o.start();
      }
      audio.noiseLoop(bed, { type: 'white', filter: 'highpass', freq: 7000, Q: 0.4, gain: 0.006, lfoRate: 0.1, lfoDepth: 0.6 });
    }
    // distant rumble: deep swells + an occasional far-off boom
    audio.noiseLoop(bed, { type: 'brown', filter: 'lowpass', freq: 70, Q: 0.9, gain: 0.12, lfoRate: 0.025, lfoDepth: 0.8 });
    audio.every(bus, 14, 32, (t) => {
      audio.burst(bed, { time: t, dur: 4.5, freq: 90, Q: 0.7, type: 'lowpass', gain: 0.12, attack: 1.4, noise: 'brown', sweepTo: 40 });
    });

    // the diver's breath: inhale through the regulator, then a bubbly exhale (only when actually swimming here)
    const breath = audio.bed(world, 1);
    const breathe = () => {
      const t0 = audio.now + 0.05;
      if (state.inWorld && !audio.muted) {
        // inhale: hissy demand valve
        audio.burst(breath, { time: t0, dur: 1.5, freq: 2600, Q: 0.8, type: 'bandpass', gain: 0.03, attack: 0.35, noise: 'pink' });
        audio.burst(breath, { time: t0, dur: 1.4, freq: 600, Q: 0.6, type: 'bandpass', gain: 0.02, attack: 0.4, noise: 'pink' });
        // exhale: burbling bubbles
        const te = t0 + 2.1;
        audio.burst(breath, { time: te, dur: 1.6, freq: 260, Q: 0.7, type: 'lowpass', gain: 0.08, attack: 0.08, noise: 'brown' });
        for (let i = 0; i < 26; i++) {
          const tt = te + Math.pow(Math.random(), 1.4) * 1.6;
          const f = 220 + Math.random() * 520;
          audio.chirp(breath, { time: tt, f0: f, f1: f * (1.6 + Math.random()), dur: 0.035 + Math.random() * 0.05, gain: 0.02 + Math.random() * 0.03, type: 'sine' });
        }
        // the bubbles rising away, higher and fainter
        for (let i = 0; i < 12; i++) {
          const tt = te + 1.2 + Math.random() * 1.6;
          const f = 700 + Math.random() * 900;
          audio.chirp(breath, { time: tt, f0: f, f1: f * 1.8, dur: 0.03, gain: 0.008 + Math.random() * 0.01, type: 'sine' });
        }
      }
      setTimeout(breathe, (5.2 + Math.random() * 1.6) * 1000);
    };
    setTimeout(breathe, 1500);

    // whale song: long sweeping moans with formant colour, positional, following the whale
    const whaleSrc = audio.spatial(world, whale.position, { refDistance: 30, rolloff: 0.35, maxDistance: 600, gain: 1 });
    state.whaleSrc = whaleSrc;
    const moan = (t, f0, f1, f2, dur, gain, dest = whaleSrc.node) => {
      const out = ctx.createGain(); out.gain.value = 0;
      const form = ctx.createBiquadFilter(); form.type = 'bandpass'; form.Q.value = 2.2;
      form.frequency.setValueAtTime(f0 * 3, t); form.frequency.linearRampToValueAtTime(f1 * 4, t + dur * 0.5); form.frequency.linearRampToValueAtTime(f2 * 2.5, t + dur);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      out.connect(lp).connect(dest);
      form.connect(out);
      const body = ctx.createGain(); body.gain.value = 0.55; body.connect(out);
      for (const [mult, type, amp] of [[1, 'sawtooth', 0.5], [1.004, 'triangle', 0.6], [2.01, 'sine', 0.25]]) {
        const o = ctx.createOscillator(); o.type = type;
        o.frequency.setValueAtTime(f0 * mult, t);
        o.frequency.exponentialRampToValueAtTime(f1 * mult, t + dur * 0.45);
        o.frequency.exponentialRampToValueAtTime(f2 * mult, t + dur);
        const vib = ctx.createOscillator(); vib.frequency.value = 4.5 + Math.random();
        const vg = ctx.createGain(); vg.gain.value = f0 * 0.012 * mult; vib.connect(vg).connect(o.frequency);
        const g = ctx.createGain(); g.gain.value = amp;
        o.connect(g); g.connect(type === 'sawtooth' ? form : body);
        o.start(t); o.stop(t + dur + 0.2); vib.start(t); vib.stop(t + dur + 0.2);
      }
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(gain, t + dur * 0.3);
      out.gain.setValueAtTime(gain, t + dur * 0.6);
      out.gain.linearRampToValueAtTime(0, t + dur);
    };
    const song = (t) => {
      const base = 70 + Math.random() * 25;
      const k = Math.random();
      if (k < 0.4) {
        moan(t, base, base * 1.9, base * 1.2, 4.5 + Math.random() * 2, 0.22);
        moan(t + 5.5, base * 1.6, base * 0.9, base * 0.7, 5 + Math.random() * 2, 0.16);
      } else if (k < 0.75) {
        moan(t, base * 2.4, base * 3.2, base * 1.6, 3.2, 0.13);
        moan(t + 3.8, base * 1.2, base * 1.1, base * 0.62, 6, 0.2);
      } else {
        moan(t, base * 0.8, base * 1.25, base * 0.55, 7, 0.24);
      }
    };
    state.whaleSong = song;
    audio.every(bus, 16, 28, (t) => song(t));

    // the visit (visit.js): a voice too low to be one, water shoved aside, a heart, a wet lid
    const near = audio.spatial(world, whale.position, { refDistance: 9, rolloff: 0.6, maxDistance: 300, gain: 1 });
    const thump = (t, gain) => { audio.chirp(near.node, { time: t, f0: 74, f1: 31, dur: 0.34, gain }); audio.burst(near.node, { time: t, dur: 0.22, freq: 150, Q: 0.7, type: 'lowpass', gain: gain * 0.8, attack: 0.012, noise: 'brown' }); };
    const cue = (sound) => (at) => { if (audio.muted) return; near.setPosition(at); sound(audio.now + 0.02); };
    state.cues = {
      groan: cue((t) => {
        moan(t, 39, 47, 27, 5.6, 0.42, near.node); moan(t + 0.35, 58.8, 69, 41, 4.8, 0.16, near.node); // a fifth apart, sour by the end
        audio.burst(near.node, { time: t, dur: 5, freq: 60, Q: 0.8, type: 'lowpass', gain: 0.4, attack: 1.3, noise: 'brown', sweepTo: 38 });
        for (let i = 0; i < 14; i++) audio.burst(near.node, { time: t + 0.6 + i * 0.22 + Math.random() * 0.1, dur: 0.09, freq: 170 + Math.random() * 90, Q: 5, gain: 0.05 + Math.random() * 0.05, noise: 'brown' });
      }),
      rush: cue((t) => {
        audio.burst(near.node, { time: t, dur: 6.5, freq: 190, Q: 0.6, type: 'lowpass', gain: 0.5, attack: 2.4, noise: 'brown', sweepTo: 420 });
        audio.burst(near.node, { time: t + 0.6, dur: 5.5, freq: 520, Q: 0.7, gain: 0.07, attack: 2.2, noise: 'pink', sweepTo: 1100 });
      }),
      pulse: cue((t) => { thump(t, 0.5); thump(t + 0.36, 0.34); }),
      lid: cue((t) => {
        audio.burst(near.node, { time: t, dur: 0.5, freq: 340, Q: 1.4, gain: 0.16, attack: 0.12, noise: 'pink', sweepTo: 900 });
        audio.burst(near.node, { time: t + 0.42, dur: 0.16, freq: 780, Q: 2, gain: 0.12, noise: 'pink', sweepTo: 260 });
        for (let i = 0; i < 7; i++) { const f = 260 + Math.random() * 420; audio.chirp(near.node, { time: t + 0.4 + Math.random() * 0.4, f0: f, f1: f * 1.7, dur: 0.05, gain: 0.03 }); }
      }),
    };

    // reef: crackling snapping-shrimp/fish clicks in clusters, positional
    for (const p of reefSpots) {
      const src = audio.spatial(world, p, { refDistance: 2.5, rolloff: 1.3, gain: 1 });
      audio.every(bus, 0.6, 3.2, (t) => {
        const n = 1 + Math.floor(Math.random() * 7);
        for (let i = 0; i < n; i++) {
          const tt = t + Math.random() * 0.35;
          audio.burst(src.node, { time: tt, dur: 0.008 + Math.random() * 0.01, freq: 2500 + Math.random() * 4500, Q: 2.5, gain: 0.05 + Math.random() * 0.06 });
        }
        if (Math.random() < 0.25) {
          // a fish 'grunt/knock'
          const f = 140 + Math.random() * 120;
          for (let i = 0; i < 4; i++) audio.chirp(src.node, { time: t + 0.4 + i * 0.06, f0: f, f1: f * 0.8, dur: 0.05, gain: 0.03, type: 'square' });
        }
      });
    }
    // ruins: deep stone groans and settling creaks
    for (const p of ruinSpots) {
      const src = audio.spatial(world, p, { refDistance: 6, rolloff: 0.8, gain: 1 });
      audio.every(bus, 9, 22, (t) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        const f = 48 + Math.random() * 40;
        o.frequency.setValueAtTime(f, t);
        o.frequency.linearRampToValueAtTime(f * (0.8 + Math.random() * 0.5), t + 1.8);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6;
        bp.frequency.setValueAtTime(220 + Math.random() * 200, t); bp.frequency.linearRampToValueAtTime(140 + Math.random() * 120, t + 1.8);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        // stuttering friction envelope
        for (let i = 0; i < 9; i++) g.gain.linearRampToValueAtTime((i % 2 ? 0.02 : 0.08) * (0.6 + Math.random() * 0.4), t + 0.1 + i * 0.18);
        g.gain.linearRampToValueAtTime(0, t + 1.9);
        o.connect(bp).connect(g).connect(src.node);
        o.start(t); o.stop(t + 2);
        audio.burst(src.node, { time: t + 1.7, dur: 0.6, freq: 120, Q: 1, type: 'lowpass', gain: 0.08, noise: 'brown' });
      });
    }
    // bubbling vent
    if (vent) {
      const src = audio.spatial(world, vent, { refDistance: 2, rolloff: 1.2, gain: 1 });
      audio.noiseLoop(src.node, { type: 'brown', filter: 'lowpass', freq: 300, Q: 0.8, gain: 0.05, lfoRate: 0.6, lfoDepth: 0.6 });
      audio.every(bus, 0.05, 0.25, (t) => {
        const f = 300 + Math.random() * 700;
        audio.chirp(src.node, { time: t, f0: f, f1: f * 1.7, dur: 0.04, gain: 0.03 + Math.random() * 0.03 });
      });
    }
  };
}
