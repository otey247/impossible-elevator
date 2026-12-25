import * as THREE from 'three';
import { Muzak } from '../../core/audio.js';

/**
 * Decades Later: the tube's buzz (driven by the flicker), drips into the puddle, the shaft
 * breathing, cables groaning far above, and a warped memory of the lift music drifting down. During the moment the
 * memory comes into tune and into the room, and every sound of decay is heard backward.
 */
export function abandonedSound(world, { tube, hatch, puddle, panel, mirror, times }) {
  const snd = { ready: false };
  let youth = 0;

  snd.setup = (audio, bus) => {
    const ctx = audio.ctx;
    snd.audio = audio; snd.bus = bus;
    const audible = () => bus.level > 0.001 && !audio.muted;

    /* room tone: a dead, close, damp box */
    const bed = audio.bed(world, 1);
    audio.noiseLoop(bed, { type: 'brown', filter: 'lowpass', freq: 90, gain: 0.05, lfoRate: 0.03, lfoDepth: 0.3 });

    /* the fluorescent tube: mains buzz + harmonics, gain follows the flicker every frame */
    const tubeSrc = audio.spatial(world, tube.clone(), { refDistance: 0.9, rolloff: 1.3 });
    const buzz = ctx.createGain(); buzz.gain.value = 0; buzz.connect(tubeSrc.node);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1200; bp.Q.value = 0.6; bp.connect(buzz);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 100;
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 200.6;
    const g1 = ctx.createGain(); g1.gain.value = 0.5; const g2 = ctx.createGain(); g2.gain.value = 0.12;
    o1.connect(g1).connect(bp); o2.connect(g2).connect(bp);
    o1.start(); o2.start();
    const hiss = audio.noiseLoop(buzz, { type: 'white', filter: 'highpass', freq: 5000, gain: 0.25 });
    snd.buzz = buzz;
    snd.tubeSrc = tubeSrc;
    snd.tick = (k) => { // ballast click on a stutter / re-strike
      if (!audible()) return;
      const t = audio.now;
      audio.burst(tubeSrc.node, { time: t, dur: 0.03, freq: 2400 + Math.random() * 1500, Q: 3, gain: 0.05 + k * 0.08 });
      audio.burst(tubeSrc.node, { time: t, dur: 0.06, freq: 160, Q: 2, gain: 0.05 * k, type: 'lowpass' });
    };

    /* drips: a bright plink with a hollow body, synced by the visual drop */
    const dripSrc = audio.spatial(world, puddle.clone(), { refDistance: 1.2, rolloff: 1.1 });
    snd.drip = () => {
      if (!audible()) return;
      const t = audio.now, f = 900 + Math.random() * 500;
      audio.chirp(dripSrc.node, { time: t, f0: f, f1: f * 2.1, dur: 0.07, gain: 0.07 });
      audio.chirp(dripSrc.node, { time: t + 0.005, f0: f * 0.5, f1: f * 0.9, dur: 0.12, gain: 0.025 });
      audio.burst(dripSrc.node, { time: t, dur: 0.02, freq: 3000, Q: 1.5, gain: 0.03 });
    };

    /* the shaft: wind breathing down through the hatch, groans of cables far above */
    const shaft = audio.spatial(world, new THREE.Vector3(hatch.x, 3.2, hatch.z), { refDistance: 0.8, rolloff: 1.0 });
    audio.noiseLoop(shaft.node, { type: 'pink', filter: 'bandpass', freq: 380, Q: 0.9, gain: 0.06, lfoRate: 0.06, lfoDepth: 0.7, freqLfoRate: 0.04, freqLfoDepth: 160 });
    audio.noiseLoop(shaft.node, { type: 'brown', filter: 'lowpass', freq: 140, gain: 0.07, lfoRate: 0.025, lfoDepth: 0.5 });
    // a long whistle when a gust comes down the hoistway
    audio.every(bus, 9, 22, (t) => {
      const n = ctx.createBufferSource(); n.buffer = audio.noise('pink', 6); n.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 12; const f0 = 500 + Math.random() * 500;
      f.frequency.setValueAtTime(f0, t); f.frequency.linearRampToValueAtTime(f0 * (0.8 + Math.random() * 0.5), t + 4);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + 1.6); g.gain.linearRampToValueAtTime(0, t + 4.5);
      n.connect(f).connect(g).connect(shaft.node); n.start(t, Math.random() * 3); n.stop(t + 4.6);
    });
    const high = audio.spatial(world, new THREE.Vector3(hatch.x, 14, hatch.z), { refDistance: 6, rolloff: 0.5 });
    audio.every(bus, 7, 18, (t) => {
      // steel rope groan: slow FM'd saw through a resonant lowpass, pitch sagging
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const f0 = 50 + Math.random() * 40, dur = 1.8 + Math.random() * 2.2;
      o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * (0.82 + Math.random() * 0.1), t + dur);
      const m = ctx.createOscillator(); m.frequency.value = 5 + Math.random() * 7; const mg = ctx.createGain(); mg.gain.value = f0 * 0.25;
      m.connect(mg).connect(o.frequency);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 9; lp.frequency.setValueAtTime(300, t); lp.frequency.linearRampToValueAtTime(700 + Math.random() * 400, t + dur * 0.5); lp.frequency.linearRampToValueAtTime(250, t + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + dur * 0.3); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(lp).connect(g).connect(high.node);
      o.start(t); m.start(t); o.stop(t + dur + 0.1); m.stop(t + dur + 0.1);
      // and a distant metallic tick as the rope settles
      if (Math.random() < 0.6) audio.bell(high.node, { time: t + dur * 0.8, freq: 600 + Math.random() * 500, dur: 1.2, gain: 0.015, partials: [[1, 1], [2.7, 0.5], [5.1, 0.3]] });
    });

    /* the memory of the Muzak: slow, detuned, wobbling, lowpassed, far up the shaft */
    const ghostSrc = audio.spatial(world, new THREE.Vector3(hatch.x, 9, hatch.z), { refDistance: 3, rolloff: 0.6 });
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 820; lp.Q.value = 0.4;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
    // tape wow: a modulated delay line
    const wow = ctx.createDelay(0.2); wow.delayTime.value = 0.05;
    const wl = ctx.createOscillator(); wl.frequency.value = 0.31; const wg = ctx.createGain(); wg.gain.value = 0.012; wl.connect(wg).connect(wow.delayTime); wl.start();
    const fl = ctx.createOscillator(); fl.frequency.value = 3.7; const fg = ctx.createGain(); fg.gain.value = 0.0014; fl.connect(fg).connect(wow.delayTime); fl.start();
    // a long, smeared echo
    const echo = ctx.createDelay(1.5); echo.delayTime.value = 0.9;
    const fb = ctx.createGain(); fb.gain.value = 0.42; const eLp = ctx.createBiquadFilter(); eLp.type = 'lowpass'; eLp.frequency.value = 600;
    const vol = ctx.createGain(); vol.gain.value = 0;
    const input = ctx.createGain(); input.gain.value = 1;
    input.connect(wow).connect(hp).connect(lp).connect(vol).connect(ghostSrc.node);
    lp.connect(echo); echo.connect(eLp).connect(fb).connect(echo); eLp.connect(vol);
    const ghost = new Muzak(audio, input);
    ghost.bpm = 56;
    ghost.tone.frequency.value = 1800;
    snd.ghost = ghost;
    // as new, the music plays from the ceiling of the car
    const near = audio.spatial(world, new THREE.Vector3(0, 2.4, -1.1), { refDistance: 1.0, rolloff: 0.8 });
    const nearVol = ctx.createGain(); nearVol.gain.value = 0; input.connect(nearVol).connect(near.node);
    // only run the synth while this floor can actually be heard
    let running = false, t0 = 0;
    setInterval(() => {
      const on = audible();
      if (on && !running) { ghost.start(); ghost.setLevel(0.42, 0.1); running = true; }
      else if (!on && running) { clearInterval(ghost.timer); ghost.playing = false; running = false; }
      if (running) {
        t0 += 0.25;
        // drifting pitch: sagging, then catching itself, like a tired tape
        ghost.setDetune((-38 + Math.sin(t0 * 0.21) * 22 + Math.sin(t0 * 0.057) * 30) * (1 - youth));
        ghost.bpm = 56 + 40 * youth; ghost.tone.frequency.setTargetAtTime(1800 + 3400 * youth, audio.now, 0.3);
        nearVol.gain.setTargetAtTime(0.5 * youth, audio.now, youth > 0.9 ? 0.8 : 0.12);
        // swells in and out of hearing, sometimes gone altogether
        const swell = Math.max(0, Math.sin(t0 * 0.045) * 0.6 + 0.45 + Math.sin(t0 * 0.13) * 0.15);
        vol.gain.setTargetAtTime(0.11 * swell, audio.now, 1.2);
      }
    }, 250);

    /* dead buttons: a pop and a crackle of arcing */
    const panelSrc = audio.spatial(world, panel.clone(), { refDistance: 0.6, rolloff: 1.2 });
    snd.zap = () => {
      if (!audible()) return;
      const t = audio.now;
      audio.burst(panelSrc.node, { time: t, dur: 0.05, freq: 1800, Q: 0.7, gain: 0.22 });
      for (let i = 0; i < 9; i++) audio.burst(panelSrc.node, { time: t + 0.02 + Math.random() * 0.3, dur: 0.008 + Math.random() * 0.02, freq: 2500 + Math.random() * 5000, Q: 2, gain: 0.05 + Math.random() * 0.08 });
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 120;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(0.04, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.5;
      o.connect(f).connect(g).connect(panelSrc.node); o.start(t); o.stop(t + 0.4);
    };
    snd.press = () => { if (audible()) audio.click(panelSrc.node); };

    /* ---------------- the moment ---------------- */
    const glass = audio.spatial(world, mirror.clone(), { refDistance: 1.2, rolloff: 0.9 }), all = audio.spatial(world, new THREE.Vector3(0, 1.2, -1.2), { refDistance: 1.4, rolloff: 0.8 });
    const rand = (a, b) => a + Math.random() * (b - a);
    /** Noise played backward: it grows out of nothing and is cut off. */
    const swell = (dest, dur, f0, f1, gain, type = 'pink', Q = 0.8) => {
      const t = audio.now, n = ctx.createBufferSource(); n.buffer = audio.noise(type, 6); n.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = Q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0004, t); g.gain.exponentialRampToValueAtTime(gain, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.05);
      n.connect(f).connect(g).connect(dest); n.start(t, Math.random() * 4); n.stop(t + dur + 0.1);
    };
    const plink = (dest, f, dur, gain) => { // the same, with a pitch: a drip or a chime running backward
      const t = audio.now, o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(f * 2, t); o.frequency.exponentialRampToValueAtTime(f, t + dur);
      g.gain.setValueAtTime(0.0002, t); g.gain.exponentialRampToValueAtTime(gain, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
      o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
    };
    const chime = (dest, gain, f = rand(2200, 5000)) => audio.bell(dest, { freq: f, dur: rand(0.25, 0.9), gain, partials: [[1, 1], [2.32, 0.5], [4.25, 0.25]], attack: 0.001 });
    const creak = (dest, f, dur, gain) => {
      const t = audio.now, o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * rand(1.3, 2.2), t + dur);
      const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = rand(500, 1100); b.Q.value = 7;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + dur * 0.4); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(b).connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
    };
    const cues = [];
    const at = (t, fn) => cues.push([t, fn]);
    const { stir, turned, write, written, tick, over, heals } = times, gone = times.break;
    at(1.0, () => swell(shaft.node, 2.2, 220, 700, 0.12));
    at(stir, () => { swell(all.node, turned - stir, 120, 1800, 0.34); swell(all.node, turned - stir, 60, 95, 0.5, 'brown', 0.5); });
    for (let i = 0; i < 22; i++) at(2.5 + 6.6 * Math.pow(i / 22, 0.8), () => plink(dripSrc.node, rand(700, 1500), rand(0.08, 0.22), 0.05));
    for (let i = 0; i < 9; i++) at(3.6 + i * 0.62, () => { creak(all.node, rand(28, 60), rand(0.3, 0.8), 0.07); swell(all.node, 0.45, 5200, 2600, 0.035, 'white'); });
    for (const t of heals) at(t, () => { plink(glass.node, rand(2600, 5200), 0.10, 0.022); chime(glass.node, 0.018); });
    for (const [i, t] of [8.5, 9.2, 9.9].entries()) at(t, () => {
      audio.burst(all.node, { dur: 0.05, freq: 240, Q: 1.2, gain: 0.3, type: 'lowpass' });
      audio.bell(all.node, { freq: [523, 659, 784][i], dur: 2.4, gain: 0.05, partials: [[1, 1], [2, 0.3], [3, 0.1]], attack: 0.02 });
    });
    at(8.8, () => audio.burst(all.node, { dur: 1.7, freq: 300, Q: 0.6, gain: 0.16, attack: 0.5, noise: 'brown', sweepTo: 160 }));
    at(turned, () => audio.bell(all.node, { freq: 1046, dur: 3, gain: 0.1, partials: [[1, 1], [2.01, 0.35], [3.02, 0.12]] }));
    at(times.breath, () => audio.burst(glass.node, { dur: 1.3, freq: 900, Q: 0.5, gain: 0.05, attack: 0.5, noise: 'pink' }));
    for (let t = write; t < written; t += 0.23) at(t, () => { // a brush, dragged and lifted
      audio.burst(glass.node, { dur: rand(0.14, 0.26), freq: rand(1500, 2600), Q: 1.4, gain: 0.07, attack: 0.05, noise: 'pink', sweepTo: rand(1000, 3200) });
      if (Math.random() < 0.3) audio.chirp(glass.node, { f0: rand(700, 1100), f1: rand(900, 1500), dur: 0.09, gain: 0.012 });
    });
    for (const [i, t] of tick.entries()) at(t, () => {
      audio.burst(glass.node, { dur: 0.03, freq: 5200, Q: 0.8, gain: 0.3 + i * 0.12 }); chime(glass.node, 0.05, 3900);
      creak(all.node, 34, 0.9, 0.09); swell(all.node, i ? 0.85 : 0.9, 90, 260, 0.12 + i * 0.12, 'brown');
    });
    at(gone, () => {
      const t = audio.now;
      audio.burst(glass.node, { dur: 0.5, freq: 3200, Q: 0.4, gain: 0.7, sweepTo: 1200 });
      audio.burst(all.node, { dur: 1.8, freq: 160, Q: 0.7, type: 'lowpass', gain: 0.9, noise: 'brown', sweepTo: 45 });
      for (let i = 0; i < 34; i++) audio.bell(glass.node, { time: t + 0.03 + Math.pow(Math.random(), 1.7) * 1.7, freq: rand(1900, 5000), dur: rand(0.12, 0.6), gain: rand(0.012, 0.05), partials: [[1, 1], [2.32, 0.5], [4.25, 0.25]], attack: 0.001 });
      audio.burst(all.node, { time: t + 0.1, dur: 4.4, freq: 1500, Q: 0.6, gain: 0.32, attack: 0.5, noise: 'pink', sweepTo: 130 });
    });
    for (let i = 0; i < 12; i++) at(gone + 0.5 + i * 0.34, () => { creak(all.node, rand(26, 70), rand(0.25, 0.7), 0.10 * (1 - i / 16)); audio.burst(all.node, { dur: 0.05, freq: rand(300, 1400), Q: 2, gain: 0.12 * (1 - i / 14) }); });
    at(gone + 1.0, () => audio.burst(all.node, { dur: 0.35, freq: 180, Q: 1, gain: 0.5, type: 'lowpass' })); // the doors jam
    for (const t of [27.2, 27.5, 28.4, 28.8, 29.2]) at(t, () => snd.tick(0.8));
    at(over - 3.5, () => swell(shaft.node, 2.4, 500, 300, 0.05));
    cues.sort((a, b) => a[0] - b[0]);
    let last = null;
    /** Plays what falls between the last call and second t of the moment; -1 starts over. */
    snd.cue = (t) => {
      if (t < 0) { last = null; return; }
      if (last !== null && t > last && t - last < 0.5 && audible()) for (const [c, fn] of cues) if (c > last && c <= t) fn();
      last = t;
    };
    snd.ready = true;
  };

  /** How new the car is, 0..1: brings the music into tune. */
  snd.setYouth = (k) => { youth = k; };
  /** Called every frame with the tube brightness 0..1. */
  snd.setTube = (k) => {
    if (!snd.ready) return;
    snd.buzz.gain.setTargetAtTime(0.012 + k * 0.05, snd.audio.now, 0.012);
  };
  return snd;
}
