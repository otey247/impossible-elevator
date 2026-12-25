import * as THREE from 'three';

/**
 * The Polar Night soundscape:
 *  - a deep wind howl (resonant, slowly gliding pitch) with gusts that also hiss over the snow,
 *  - positional sea-ice voices: deep booms rolling away, the dispersive "pew" pings of stressed
 *    ice, and short crackles,
 *  - the frozen ship: groaning timbers and wind keening in the rigging,
 *  - a soft shimmering hum that swells with the aurora (driven by world.userData.aurora),
 *  - the warm doorway: a faint far-away murmur of the library's fire,
 *  - and what she sounds like when she sails (cued by voyage.js through world.userData.cues).
 */
export function polarSoundscape(audio, bus, world, { ship, door, ridges, aurora }) {
  const ctx = audio.ctx;
  const R = Math.random;
  const bed = audio.bed(world, 1);

  /* ---------------- wind ---------------- */
  const low = audio.noiseLoop(bed, { type: 'brown', filter: 'lowpass', freq: 140, Q: 0.7, gain: 0.07 });
  const howlA = audio.noiseLoop(bed, { type: 'pink', filter: 'bandpass', freq: 310, Q: 7, gain: 0.05, freqLfoRate: 0.045, freqLfoDepth: 70 });
  const howlB = audio.noiseLoop(bed, { type: 'pink', filter: 'bandpass', freq: 520, Q: 9, gain: 0.025, freqLfoRate: 0.07, freqLfoDepth: 110 });
  const hiss = audio.noiseLoop(bed, { type: 'white', filter: 'highpass', freq: 5200, Q: 0.4, gain: 0.006 });
  audio.every(bus, 6, 14, (t) => {
    const k = 0.4 + R() * 0.6, rise = 1.8 + R() * 2.5, hold = 1.5 + R() * 3;
    howlA.gain.gain.setTargetAtTime(0.05 + k * 0.07, t, rise * 0.45);
    howlA.gain.gain.setTargetAtTime(0.05, t + rise + hold, 3);
    howlA.filter.frequency.setTargetAtTime(310 + k * 140, t, rise * 0.6);
    howlA.filter.frequency.setTargetAtTime(310, t + rise + hold, 4);
    howlB.gain.gain.setTargetAtTime(0.025 + k * 0.05, t + 0.4, rise * 0.5);
    howlB.gain.gain.setTargetAtTime(0.025, t + rise + hold, 3);
    low.gain.gain.setTargetAtTime(0.07 + k * 0.05, t, rise * 0.5);
    low.gain.gain.setTargetAtTime(0.07, t + rise + hold, 3);
    hiss.gain.gain.setTargetAtTime(0.006 + k * 0.02, t + 0.6, rise * 0.4);
    hiss.gain.gain.setTargetAtTime(0.006, t + rise + hold, 2);
    world.userData.gust = k;
    setTimeout(() => { world.userData.gust = 0; }, (rise + hold) * 1000);
  });

  /* ---------------- sea ice ---------------- */
  const icePts = [];
  for (let i = 0; i < 6; i++) {
    const a = R() * Math.PI * 2, r = 25 + R() * 140;
    icePts.push(audio.spatial(world, new THREE.Vector3(Math.cos(a) * r, -0.5, Math.sin(a) * r), { refDistance: 12, rolloff: 0.7, gain: 1 }));
  }
  for (const p of ridges.slice(0, 3)) icePts.push(audio.spatial(world, new THREE.Vector3(p[0], 0.5, p[1]), { refDistance: 6, rolloff: 0.9, gain: 1 }));
  const pick = () => icePts[Math.floor(R() * icePts.length)];
  // deep boom: a thump with a long, dark rumble that rolls away
  const boom = (dest, t) => {
    audio.burst(dest, { time: t, dur: 2.8 + R() * 2, freq: 90 + R() * 60, Q: 0.8, type: 'lowpass', gain: 0.22, noise: 'brown', attack: 0.01, sweepTo: 40 });
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(70 + R() * 30, t); o.frequency.exponentialRampToValueAtTime(32, t + 1.4);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    o.connect(g).connect(dest); o.start(t); o.stop(t + 1.9);
  };
  // dispersive "pew": high frequencies arrive first, sweeping down, with a ringing tail
  const pew = (dest, t) => {
    const f0 = 2600 + R() * 2600, d = 0.35 + R() * 0.6;
    audio.chirp(dest, { time: t, f0, f1: 180 + R() * 120, dur: d, gain: 0.07 + R() * 0.05, type: 'sine' });
    audio.chirp(dest, { time: t + 0.012, f0: f0 * 0.71, f1: 150, dur: d * 1.25, gain: 0.04, type: 'sine' });
    if (R() < 0.5) audio.chirp(dest, { time: t + d * 0.6, f0: f0 * 0.5, f1: 120, dur: d, gain: 0.025, type: 'triangle' });
  };
  const crackle = (dest, t) => {
    const n = 3 + Math.floor(R() * 8);
    for (let i = 0; i < n; i++) audio.burst(dest, { time: t + i * (0.015 + R() * 0.06), dur: 0.02 + R() * 0.04, freq: 1500 + R() * 4000, Q: 3, gain: 0.05 + R() * 0.06 });
  };
  audio.every(bus, 9, 26, (t) => boom(pick().node, t));
  audio.every(bus, 4, 12, (t) => { const s = pick().node; pew(s, t); if (R() < 0.4) pew(s, t + 0.2 + R() * 0.5); });
  audio.every(bus, 3, 9, (t) => crackle(pick().node, t));

  /* ---------------- the ship ---------------- */
  if (ship) {
    const hullSrc = audio.spatial(world, ship.hull, { refDistance: 8, rolloff: 0.9, gain: 1 });
    const rigSrc = audio.spatial(world, ship.rig, { refDistance: 10, rolloff: 0.8, gain: 1 });
    // rigging keening in the wind: narrow resonances that swell with gusts
    const keen = [740, 1110, 1480].map((f) => audio.noiseLoop(rigSrc.node, { type: 'white', filter: 'bandpass', freq: f * (0.97 + R() * 0.06), Q: 40, gain: 0.0, freqLfoRate: 0.11 + R() * 0.1, freqLfoDepth: f * 0.02 }));
    audio.every(bus, 2.5, 5, (t) => {
      const k = (world.userData.gust || 0) * 0.8 + R() * 0.3;
      for (const kk of keen) kk.gain.gain.setTargetAtTime(0.02 + k * 0.09, t, 0.8);
    });
    // groaning timbers: slow stick-slip (sawtooth with jittered pulse train through hull resonances)
    const timbers = (dest, t, loud = 0.32) => {
      const dur = 0.7 + R() * 1.6;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const f = 38 + R() * 30;
      o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * (0.7 + R() * 0.7), t + dur);
      const am = ctx.createOscillator(); am.type = 'square'; am.frequency.value = 9 + R() * 14;
      const amg = ctx.createGain(); amg.gain.value = 0.5; am.connect(amg);
      const g = ctx.createGain(); g.gain.value = 0; amg.connect(g.gain);
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 280 + R() * 200; f1.Q.value = 5;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 700 + R() * 400; f2.Q.value = 7;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(loud, t + 0.25); out.gain.setTargetAtTime(0, t + dur * 0.7, 0.2);
      o.connect(g); g.connect(f1).connect(out); g.connect(f2).connect(out); out.connect(dest);
      o.start(t); am.start(t); o.stop(t + dur + 1); am.stop(t + dur + 1);
    };
    audio.every(bus, 5, 13, (t) => timbers(hullSrc.node, t));

    /* her voyage: everything on her moves with her */
    const by = audio.spatial(world, ship.hull, { refDistance: 16, rolloff: 0.7, maxDistance: 400, gain: 1 }), foot = audio.spatial(world, ship.hull, { refDistance: 5, rolloff: 0.8, gain: 1 }), at = new THREE.Vector3();
    const rush = audio.noiseLoop(by.node, { type: 'pink', filter: 'bandpass', freq: 420, Q: 0.7, gain: 0, lfoRate: 0.21, lfoDepth: 0.4 }), spill = audio.noiseLoop(by.node, { type: 'white', filter: 'bandpass', freq: 2300, Q: 0.5, gain: 0, lfoRate: 0.7, lfoDepth: 0.3 });
    const thud = (dest, t, gain) => { audio.chirp(dest, { time: t, f0: 82, f1: 28, dur: 0.9, gain }); audio.burst(dest, { time: t, dur: 1.6, freq: 160, Q: 0.7, type: 'lowpass', gain, attack: 0.006, noise: 'brown', sweepTo: 45 }); };
    const cue = (sound) => (aim) => { if (!audio.muted) sound(audio.now + 0.02, aim); };
    world.userData.cues = {
      /** Each frame: where she is, how fast (0..1), how much water still runs off her. */
      follow: (p, way, water) => {
        by.setPosition(p); hullSrc.setPosition(p); rigSrc.setPosition(at.copy(p).setY(p.y + 12));
        const t = ctx.currentTime; rush.gain.gain.setTargetAtTime(0.16 * way, t, 0.4); rush.filter.frequency.setTargetAtTime(260 + 420 * way, t, 0.5); spill.gain.gain.setTargetAtTime(0.09 * water, t, 0.3);
      },
      stir: cue((t) => { timbers(by.node, t, 0.3); timbers(by.node, t + 1.1, 0.4); audio.burst(by.node, { time: t, dur: 2.6, freq: 60, Q: 0.8, type: 'lowpass', gain: 0.3, attack: 1.2, noise: 'brown' }); }),
      crack: cue((t, aim) => { // a rifle shot at her stern, then the split comes ringing down the lead to the visitor's feet
        audio.burst(by.node, { time: t, dur: 0.16, freq: 2600, Q: 0.5, gain: 1.0, attack: 0.001 }); thud(by.node, t, 0.7); pew(by.node, t + 0.02); pew(by.node, t + 0.09);
        foot.setPosition(at.set(aim.x, 0, aim.z - 2)); for (let i = 0; i < 26; i++) { const u = i / 26; audio.burst(foot.node, { time: t + 1.5 * u + R() * 0.04, dur: 0.03 + R() * 0.05, freq: 1400 + R() * 4200, Q: 2.2, gain: 0.03 + 0.30 * u ** 3, attack: 0.001 }); }
        pew(foot.node, t + 1.42); audio.burst(foot.node, { time: t + 1.5, dur: 0.22, freq: 1900, Q: 0.6, gain: 0.55, attack: 0.001 }); thud(foot.node, t + 1.5, 0.35);
      }),
      heave: cue((t) => { thud(by.node, t, 0.8); for (let i = 0; i < 4; i++) timbers(by.node, t + 0.2 + i * 0.75, 0.6); for (let i = 0; i < 5; i++) crackle(by.node, t + 0.3 + i * 0.5); audio.burst(by.node, { time: t, dur: 4.5, freq: 110, Q: 0.7, type: 'lowpass', gain: 0.7, attack: 0.7, noise: 'brown', sweepTo: 55 }); }),
      free: cue((t) => { thud(by.node, t, 1.0); thud(by.node, t + 0.35, 0.6); audio.burst(by.node, { time: t, dur: 6, freq: 700, Q: 0.4, type: 'lowpass', gain: 0.6, attack: 0.25, noise: 'pink', sweepTo: 260 }); for (let i = 0; i < 9; i++) { const d = t + 0.6 + i * 0.9 + R() * 0.5; audio.burst(by.node, { time: d, dur: 0.7, freq: 500 + R() * 500, Q: 0.6, gain: 0.25, noise: 'pink', sweepTo: 160 }); crackle(by.node, d); } timbers(by.node, t + 1.5, 0.5); }),
      sails: cue((t) => { for (const d of [0, 0.55, 1.3]) { audio.burst(by.node, { time: t + d, dur: 0.5, freq: 260, Q: 0.8, type: 'lowpass', gain: 0.65, attack: 0.03, noise: 'brown', sweepTo: 110 }); for (let i = 0; i < 5; i++) audio.burst(by.node, { time: t + d + 0.1 + i * 0.09, dur: 0.07, freq: 900 + R() * 500, Q: 0.8, gain: 0.10, noise: 'pink' }); } }),
      choir: cue((t) => { // the aurora takes her up: open fifths swelling for half a minute
        const out = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(2600, t + 13); lp.frequency.linearRampToValueAtTime(600, t + 30);
        out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.075, t + 12); out.gain.linearRampToValueAtTime(0.05, t + 20); out.gain.linearRampToValueAtTime(0, t + 31); lp.connect(out).connect(bed);
        for (const [f, a, from] of [[98, 0.6, 0], [146.8, 0.5, 0], [196, 0.5, 2], [293.7, 0.4, 5], [440, 0.22, 8], [493.9, 0.16, 11], [587.3, 0.14, 11]]) for (const d of [-7, 5]) {
          const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = d; audio.lfo(o.detune, 4.2 + R(), 5); g.gain.setValueAtTime(0, t + from); g.gain.linearRampToValueAtTime(a * 0.5, t + from + 5); o.connect(g).connect(lp); o.start(t + from); o.stop(t + 31.5);
        }
      }),
      bell: cue((t) => { for (const d of [0, 0.62]) audio.bell(by.node, { time: t + d, freq: 610, dur: 4.5, gain: 0.30, partials: [[0.5, 0.4], [1, 1], [1.19, 0.5], [1.51, 0.35], [2.02, 0.4], [2.74, 0.15]] }); }),
      pass: cue((t) => { timbers(by.node, t, 0.6); timbers(by.node, t + 1.4, 0.7); audio.burst(by.node, { time: t, dur: 6, freq: 95, Q: 0.7, type: 'lowpass', gain: 0.7, attack: 2, noise: 'brown', sweepTo: 60 }); }),
      land: cue((t) => { audio.burst(by.node, { time: t, dur: 3.5, freq: 900, Q: 0.4, type: 'lowpass', gain: 0.5, attack: 0.9, noise: 'pink', sweepTo: 240 }); thud(by.node, t + 1.4, 0.8); timbers(by.node, t + 1.6, 0.5); timbers(by.node, t + 3, 0.35); for (let i = 0; i < 4; i++) crackle(by.node, t + 2 + i * 0.7); }),
    };
  }

  /* ---------------- aurora hum ---------------- */
  {
    const src = audio.spatial(world, new THREE.Vector3(0, 400, -900), { refDistance: 600, rolloff: 0.2, gain: 1 });
    const hum = ctx.createGain(); hum.gain.value = 0.0; hum.connect(src.node);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 0.5; lp.connect(hum);
    // a shimmering cluster of detuned partials, slowly beating
    for (const [f, a] of [[196, 0.5], [293.7, 0.35], [392, 0.3], [587.3, 0.18], [880, 0.1], [1174.7, 0.06]]) {
      for (const dt of [-3, 2.2]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.detune.value = dt + R() * 2;
        const g = ctx.createGain(); g.gain.value = a * 0.5;
        o.connect(g).connect(lp); o.start();
      }
    }
    const air = audio.noiseLoop(hum, { type: 'white', filter: 'bandpass', freq: 6200, Q: 3, gain: 0.04, lfoRate: 0.3, lfoDepth: 0.6 });
    void air;
    const tick = () => {
      if (!ctx || ctx.state === 'closed') return;
      const k = Math.max(0, (world.userData.aurora || 1) - 0.55);
      hum.gain.setTargetAtTime(0.004 + k * 0.03, ctx.currentTime, 1.5);
      lp.frequency.setTargetAtTime(1200 + k * 3000, ctx.currentTime, 2);
      setTimeout(tick, 400);
    };
    tick();
  }

  /* ---------------- the library doorway: a distant warm murmur ---------------- */
  if (door) {
    const s = audio.spatial(world, door, { refDistance: 3, rolloff: 1.4, gain: 1 });
    audio.noiseLoop(s.node, { type: 'brown', filter: 'lowpass', freq: 380, Q: 0.6, gain: 0.03 });
    audio.every(bus, 0.08, 0.5, (t) => audio.burst(s.node, { time: t, dur: 0.01 + R() * 0.02, freq: 2500 + R() * 3000, Q: 1.5, gain: 0.006 + R() * 0.012 }));
  }
}
