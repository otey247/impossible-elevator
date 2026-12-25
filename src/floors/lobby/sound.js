import * as THREE from 'three';

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

/**
 * Lobby soundscape. Returns a controller; the actual nodes are created in setup() once the
 * AudioContext exists (after the user's click).
 */
export function lobbySound(world, L) {
  const snd = { ready: false, audio: null, bus: null };

  snd.setup = (audio, bus) => {
    const ctx = audio.ctx;
    snd.audio = audio; snd.bus = bus;
    const audible = () => bus.level > 0.001 && !audio.muted;

    /* room tone: low marble-hall rumble + soft air */
    const bed = audio.bed(world, 1);
    audio.noiseLoop(bed, { type: 'brown', filter: 'lowpass', freq: 130, gain: 0.045, lfoRate: 0.05, lfoDepth: 0.2 });
    audio.noiseLoop(bed, { type: 'pink', filter: 'bandpass', freq: 420, Q: 0.5, gain: 0.008 });

    /* rain on the glass (three positional sources across the entrance) */
    let rainLevel = 1; const wet = [];
    snd.rain = (v) => { if (Math.abs(v - rainLevel) < 0.01) return; rainLevel = v; for (const g of wet) g.gain.setTargetAtTime(v, audio.now, 0.15); };
    const rainSrcs = [
      audio.spatial(world, new THREE.Vector3(0, 3.0, -21.2), { refDistance: 4, rolloff: 0.9 }),
      audio.spatial(world, new THREE.Vector3(-6.6, 3.0, -21.2), { refDistance: 2.5, rolloff: 1 }),
      audio.spatial(world, new THREE.Vector3(6.6, 3.0, -21.2), { refDistance: 2.5, rolloff: 1 }),
    ];
    rainSrcs.forEach((src, i) => {
      const s = { node: ctx.createGain() }; s.node.connect(src.node); wet.push(s.node);
      audio.noiseLoop(s.node, { type: 'pink', filter: 'highpass', freq: 2600, gain: i ? 0.035 : 0.05, lfoRate: 0.11 + i * 0.03, lfoDepth: 0.25 });
      audio.noiseLoop(s.node, { type: 'pink', filter: 'bandpass', freq: 1100, Q: 0.7, gain: i ? 0.03 : 0.045, lfoRate: 0.07, lfoDepth: 0.3 });
    });
    audio.every(bus, 0.03, 0.08, (t) => {
      if (Math.random() > rainLevel) return;
      const s = rainSrcs[Math.floor(Math.random() * 3)];
      audio.burst(s.node, { time: t, dur: 0.008 + Math.random() * 0.012, freq: 2500 + Math.random() * 5000, Q: 3, gain: 0.012 + Math.random() * 0.03 });
    });
    // gutter drip outside
    audio.every(bus, 0.5, 1.4, (t) => audio.chirp(rainSrcs[1].node, { time: t, f0: 1700 + Math.random() * 300, f1: 900, dur: 0.05, gain: 0.025 }));

    /* distant city: rumble, wet tyres, occasional horn and tram bell */
    const city = audio.spatial(world, new THREE.Vector3(0, 2, -32), { refDistance: 6, rolloff: 0.6 });
    audio.noiseLoop(city.node, { type: 'brown', filter: 'lowpass', freq: 240, gain: 0.07, lfoRate: 0.04, lfoDepth: 0.35 });
    audio.noiseLoop(city.node, { type: 'pink', filter: 'bandpass', freq: 700, Q: 0.4, gain: 0.012, lfoRate: 0.09, lfoDepth: 0.5 });
    const farLeft = audio.spatial(world, new THREE.Vector3(-30, 3, -40), { refDistance: 8, rolloff: 0.5 });
    const farRight = audio.spatial(world, new THREE.Vector3(30, 3, -45), { refDistance: 8, rolloff: 0.5 });
    audio.every(bus, 14, 34, (t) => {
      // a distant klaxon: two detuned squares through a lowpass
      const dest = Math.random() < 0.5 ? farLeft.node : farRight.node;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const g = ctx.createGain(); g.gain.value = 0;
      lp.connect(g).connect(dest);
      const f0 = 300 + Math.random() * 80, n = Math.random() < 0.5 ? 1 : 2;
      for (let k = 0; k < n; k++) {
        const t0 = t + k * 0.42;
        for (const f of [f0, f0 * 1.26]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(f, t0); o.frequency.linearRampToValueAtTime(f * 0.97, t0 + 0.3); o.connect(lp); o.start(t0); o.stop(t0 + 0.34); }
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.012, t0 + 0.03); g.gain.setValueAtTime(0.012, t0 + 0.26); g.gain.linearRampToValueAtTime(0, t0 + 0.33);
      }
    });
    audio.every(bus, 40, 90, (t) => {
      // streetcar bell, two clangs
      for (let k = 0; k < 2; k++) audio.bell(farRight.node, { time: t + k * 0.28, freq: 1180, dur: 1.4, gain: 0.03, partials: [[1, 1], [2.6, 0.4], [4.1, 0.2]] });
    });

    /* passing car: positional source that follows the car */
    snd.car = audio.spatial(world, new THREE.Vector3(0, 0.6, -28), { refDistance: 3, rolloff: 1.0 });
    snd.carPass = (dur) => {
      if (!audible()) return;
      const t = audio.now;
      const g = ctx.createGain(); g.gain.value = 0; g.connect(snd.car.node);
      const n = ctx.createBufferSource(); n.buffer = audio.noise('pink', 6); n.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 0.6;
      n.connect(bp).connect(g);
      const eng = ctx.createOscillator(); eng.type = 'sawtooth'; eng.frequency.value = 38;
      const elp = ctx.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 160;
      const eg = ctx.createGain(); eg.gain.value = 0.5;
      eng.connect(elp).connect(eg).connect(g);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + dur * 0.5); g.gain.linearRampToValueAtTime(0, t + dur);
      bp.frequency.setValueAtTime(1600, t); bp.frequency.linearRampToValueAtTime(900, t + dur);
      n.start(t, Math.random() * 3); n.stop(t + dur + 0.1); eng.start(t); eng.stop(t + dur + 0.1);
    };

    /* the clock: tick-tock every second, midnight strike */
    const clockSrc = audio.spatial(world, new THREE.Vector3(L.clock.x, L.clock.y, L.clock.z), { refDistance: 5, rolloff: 0.7 });
    snd.clockSrc = clockSrc;
    let nextTick = Math.ceil(audio.now) + 0.0, tock = 0;
    setInterval(() => {
      while (nextTick < audio.now + 0.2) {
        if (audible() && nextTick > audio.now && !snd.stopped) {
          const f = tock ? 2300 : 2950;
          audio.burst(clockSrc.node, { time: nextTick, dur: 0.018, freq: f, Q: 9, gain: 0.12 });
          audio.burst(clockSrc.node, { time: nextTick, dur: 0.05, freq: 600, Q: 4, gain: 0.04 });
        }
        tock ^= 1; nextTick += 1;
      }
    }, 60);
    snd.strike = (count = 12) => {
      if (!audible()) return;
      const t0 = audio.now + 0.2;
      for (let i = 0; i < count; i++) {
        const t = t0 + i * 2.1;
        audio.bell(clockSrc.node, { time: t, freq: 196, dur: 5.5, gain: 0.08, partials: [[0.5, 0.6], [1, 1], [1.19, 0.4], [1.5, 0.35], [2, 0.3], [2.5, 0.15], [3.0, 0.12], [4.2, 0.06]] });
      }
    };

    /* the gramophone: a little swing combo through a worn 78 */
    const gram = audio.spatial(world, L.gramophone.clone().add(new THREE.Vector3(-0.3, 0.2, 0)), { refDistance: 2.2, rolloff: 1.1 });
    const jazz = new Gramophone(audio, gram.node, audible);
    jazz.start();
    snd.jazz = jazz;

    snd.fold = foldSound(audio, { bed, city, farRight, above: audio.spatial(world, new THREE.Vector3(2, 26, -46), { refDistance: 12, rolloff: 0.6 }) });

    /* desk bell */
    snd.bellSrc = audio.spatial(world, L.bell.clone(), { refDistance: 1.6, rolloff: 1 });
    snd.ready = true;
  };

  snd.ringBell = () => {
    if (!snd.ready) return;
    const a = snd.audio, t = a.now, d = snd.bellSrc.node;
    a.burst(d, { time: t, dur: 0.012, freq: 5200, Q: 2, gain: 0.25 });
    a.bell(d, { time: t + 0.004, freq: 2410, dur: 2.6, gain: 0.2, partials: [[1, 1], [2.32, 0.5], [3.61, 0.32], [5.07, 0.16], [6.9, 0.08]] });
    a.bell(d, { time: t + 0.004, freq: 2423, dur: 2.2, gain: 0.08, partials: [[1, 1]] }); // slight beating
  };

  return snd;
}

/** What is heard while the city turns over (see fold.js for when). */
function foldSound(audio, { bed, city, farRight, above }) {
  const ctx = audio.ctx, room = [[0, 5, -9.5], [6.2, 0.8, -11], [-7, 1.2, -11]].map((p) => audio.spatial(city.world, new THREE.Vector3(...p), { refDistance: 3, rolloff: 0.9 }));
  /** Tones that slide from one pitch to another while they sound. */
  const slide = (dest, { type = 'sine', partials = [[1, 1]], from, to, dur, gain, attack = 0.005, hold = 0, cutoff = 6000, at = 0 }) => {
    const t = audio.now + at, g = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff; lp.connect(g).connect(dest);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.setValueAtTime(gain, t + attack + hold); g.gain.exponentialRampToValueAtTime(0.0004, t + dur);
    for (const [r, a] of partials) { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = type; og.gain.value = a; o.frequency.setValueAtTime(from * r, t); o.frequency.exponentialRampToValueAtTime(to * r, t + dur); o.connect(og).connect(lp); o.start(t); o.stop(t + dur + 0.05); }
  };
  const BELL = [[1, 1], [2.6, 0.4], [4.1, 0.2]], groan = (dest, f, dur) => {
    for (let i = 0; i < 8; i++) audio.burst(dest, { time: audio.now + Math.random() * dur, dur: 0.3 + Math.random() * 0.6, freq: f * (0.8 + Math.random() * 0.8), sweepTo: f * (0.55 + Math.random() * 0.3), Q: 9, type: 'bandpass', gain: 0.5, noise: 'brown', attack: 0.08 });
    audio.burst(bed, { dur: dur * 1.4, freq: 74, sweepTo: 36, Q: 0.9, type: 'lowpass', gain: 0.6, attack: dur * 0.5, noise: 'brown' });
  };
  const chord = (notes, dur, gain) => notes.forEach((n, i) => slide(bed, { type: i ? 'sine' : 'triangle', from: n, to: n * 1.004, dur, gain: gain / notes.length, attack: dur * 0.4, hold: dur * 0.15, at: i * 0.35, cutoff: 1800 }));
  const chink = (n, gain) => { for (let i = 0; i < n; i++) audio.bell(room[i % 3].node, { time: audio.now + Math.random() * 1.6, freq: 2300 + Math.random() * 3400, dur: 0.25 + Math.random() * 0.7, gain: gain * (0.4 + Math.random() * 0.6), partials: [[1, 1], [2.7, 0.35]] }); };
  const horn = (dest, from, to, gain) => { for (const k of [1, 1.26]) slide(dest, { type: 'square', from: from * k, to: to * k, dur: 2.6, gain, attack: 0.04, hold: 1.1, cutoff: 900 }); };
  return {
    bell: () => { for (let k = 0; k < 2; k++) slide(farRight.node, { partials: BELL, from: 1180, to: 1180 * (k ? 0.62 : 0.86), dur: 2.4, gain: 0.05, at: k * 0.34 }); },
    horn: () => horn(farRight.node, 330, 205, 0.016),
    chink: () => chink(9, 0.05), ring: () => chink(16, 0.05),
    lift: () => { groan(city.node, 95, 5); chord([65.4, 98, 130.8, 196], 13, 0.26); },
    groan: () => groan(above.node, 120, 4),
    over: () => { groan(above.node, 70, 3); audio.bell(above.node, { freq: 98, dur: 7, gain: 0.18 }); chord([98, 146.8, 220, 293.7, 440], 15, 0.24); },
    tram: () => { for (let k = 0; k < 2; k++) slide(above.node, { partials: BELL, from: 1180 * 0.8, to: 1180, dur: 1.8, gain: 0.07, at: k * 0.3 }); audio.burst(above.node, { dur: 5, freq: 260, sweepTo: 420, Q: 1.2, gain: 0.22, attack: 2, noise: 'brown' }); },
    call: () => horn(above.node, 240, 330, 0.02),
    lower: () => { groan(city.node, 90, 5); chord([87.3, 130.8, 196, 261.6], 14, 0.24); },
    home: () => { for (let k = 0; k < 2; k++) audio.bell(farRight.node, { time: audio.now + k * 0.28, freq: 1180, dur: 1.4, gain: 0.05, partials: BELL }); },
  };
}

/* ------------------------------------------------------------------ */
/* Procedural lo-fi swing: walking bass, brushes, piano comping, clarinet. */

class Gramophone {
  constructor(audio, dest, audible) {
    this.audio = audio;
    this.audible = audible;
    const ctx = audio.ctx;
    // record chain: mix -> soft clip -> band limit -> wow/flutter delay -> out
    this.mix = ctx.createGain(); this.mix.gain.value = 1;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8); }
    shaper.curve = curve;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 320; hp.Q.value = 0.7;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000; lp.Q.value = 1.1;
    const peak = ctx.createBiquadFilter(); peak.type = 'peaking'; peak.frequency.value = 1500; peak.gain.value = 5; peak.Q.value = 0.8;
    const delay = ctx.createDelay(0.05); delay.delayTime.value = 0.012;
    audio.lfo(delay.delayTime, 0.55, 0.0012);
    const fl = ctx.createOscillator(); fl.frequency.value = 7.5; const fg = ctx.createGain(); fg.gain.value = 0.00012; fl.connect(fg).connect(delay.delayTime); fl.start();
    this.out = ctx.createGain(); this.out.gain.value = 0.55;
    this.mix.connect(shaper).connect(hp).connect(lp).connect(peak).connect(delay).connect(this.out).connect(dest);
    // surface noise: hiss + crackle (bypasses the wow)
    const hiss = audio.noiseLoop(dest, { type: 'white', filter: 'bandpass', freq: 4200, Q: 0.6, gain: 0.006 });
    this.hiss = hiss;
    this.dest = dest;
    this.bpm = 112;
    this.drag = 1; // below 1 the turntable is losing speed
    this.step = 0; this.nextTime = 0;
    // F major: Fmaj7 D7 Gm7 C7 | Am7 D7 Gm7 C7 | Fmaj7 F7 Bbmaj7 Bbm6 | Am7 D7 Gm7 C7
    this.prog = [
      [53, [0, 4, 7, 11]], [50, [0, 4, 7, 10]], [55, [0, 3, 7, 10]], [48, [0, 4, 7, 10]],
      [57, [0, 3, 7, 10]], [50, [0, 4, 7, 10]], [55, [0, 3, 7, 10]], [48, [0, 4, 7, 10]],
      [53, [0, 4, 7, 11]], [53, [0, 4, 7, 10]], [58, [0, 4, 7, 11]], [58, [0, 3, 7, 9]],
      [57, [0, 3, 7, 10]], [50, [0, 4, 7, 10]], [55, [0, 3, 7, 10]], [48, [0, 4, 7, 10]],
    ];
    this.mel = 72;
    this.phrase = 0;
  }

  start() {
    this.nextTime = this.audio.now + 0.2;
    setInterval(() => this._schedule(), 50);
  }

  _schedule() {
    const ctx = this.audio.ctx;
    const beat = 60 / (this.bpm * this.drag);
    while (this.nextTime < ctx.currentTime + 0.25) {
      if (this.audible()) this._beat(this.step, this.nextTime, beat);
      this.nextTime += beat;
      this.step++;
    }
  }

  _beat(step, t, beat) {
    const a = this.audio, ctx = a.ctx;
    const bar = Math.floor(step / 4) % this.prog.length, b = step % 4;
    const [root, tones] = this.prog[bar];
    const [nroot] = this.prog[(bar + 1) % this.prog.length];
    const swing = beat * 0.66; // swung "and"
    // crackle
    if (Math.random() < 0.8) a.burst(this.dest, { time: t + Math.random() * beat, dur: 0.004, freq: 3000 + Math.random() * 4000, Q: 1, gain: 0.02 + Math.random() * 0.03 });
    if (Math.random() < 0.06) a.burst(this.dest, { time: t + Math.random() * beat, dur: 0.01, freq: 1500, Q: 0.7, gain: 0.08 });
    // walking bass
    let bn;
    if (b === 0) bn = root - 24;
    else if (b === 3) bn = nroot - 24 + (Math.random() < 0.5 ? -1 : 1);
    else bn = root - 24 + [tones[1], tones[2], 12 - 3][b - 1] + (Math.random() < 0.25 ? -12 : 0) * 0;
    this._bass(t, bn, beat * 0.92);
    // brushes: swish on 2 & 4, taps on swung eighths
    if (b % 2 === 1) a.burst(this.mix, { time: t, dur: 0.28, freq: 3800, Q: 0.5, type: 'bandpass', gain: 0.05, noise: 'pink', attack: 0.03 });
    a.burst(this.mix, { time: t, dur: 0.05, freq: 7500, Q: 0.6, type: 'highpass', gain: 0.025 });
    a.burst(this.mix, { time: t + swing, dur: 0.035, freq: 7500, Q: 0.6, type: 'highpass', gain: 0.018 });
    if (b === 0) a.burst(this.mix, { time: t, dur: 0.12, freq: 90, Q: 0.7, type: 'lowpass', gain: 0.12, noise: 'brown' });
    // piano comping (Charleston-ish: 1, "and of 2", sometimes 4)
    const comp = (when, vel) => {
      const voicing = [tones[1], tones[3], tones[2] + 12, 14].map((iv) => root + iv);
      voicing.forEach((n, i) => this._piano(when + i * 0.006, n, vel, beat * 1.2));
    };
    if (b === 1 && Math.random() < 0.85) comp(t, 0.5);
    if (b === 3 && Math.random() < 0.6) comp(t + swing, 0.42);
    if (b === 0 && Math.random() < 0.25) comp(t + swing, 0.38);
    // clarinet melody: phrases of a few bars, then rest
    if (b === 0) this.phrase = (bar % 4 === 0) ? (Math.random() < 0.7 ? 4 : 0) : this.phrase - 1;
    if (this.phrase > 0) {
      const scale = [0, 2, 4, 5, 7, 9, 10, 11];
      const pick = () => {
        const cand = [];
        for (let o = -12; o <= 12; o++) {
          const n = this.mel + o, rel = ((n - root) % 12 + 12) % 12;
          if (tones.includes(rel) || (Math.random() < 0.3 && scale.includes(((n - 53) % 12 + 12) % 12))) if (Math.abs(o) <= 5 && o !== 0) cand.push(n);
        }
        const n = cand.length ? cand[Math.floor(Math.random() * cand.length)] : this.mel;
        this.mel = THREE.MathUtils.clamp(n, 65, 84);
        return this.mel;
      };
      if (Math.random() < 0.75) this._clarinet(t, pick(), Math.random() < 0.4 ? beat * 1.6 : swing * 0.95);
      if (Math.random() < 0.45) this._clarinet(t + swing, pick(), beat * 0.32);
    }
  }

  _bass(t, n, dur) {
    const ctx = this.audio.ctx, f = NOTE(n) * this.drag;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2;
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(260, t + 0.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.012); g.gain.exponentialRampToValueAtTime(0.12, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(lp); o2.connect(g2).connect(lp); lp.connect(g).connect(this.mix);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }

  _piano(t, n, vel, dur) {
    const ctx = this.audio.ctx, f = NOTE(n) * this.drag;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09 * vel, t + 0.004); g.gain.exponentialRampToValueAtTime(0.02 * vel, t + 0.4); g.gain.exponentialRampToValueAtTime(0.0005, t + dur + 0.4);
    g.connect(this.mix);
    for (const [r, amp] of [[1, 1], [2.003, 0.45], [3.01, 0.2], [4.02, 0.1]]) {
      const o = ctx.createOscillator(); o.frequency.value = f * r;
      const og = ctx.createGain(); og.gain.value = amp;
      o.connect(og).connect(g); o.start(t); o.stop(t + dur + 0.5);
    }
  }

  _clarinet(t, n, dur) {
    const ctx = this.audio.ctx, f = NOTE(n) * this.drag;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
    const vib = ctx.createOscillator(); vib.frequency.value = 5.2; const vg = ctx.createGain(); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.006, t + 0.25);
    vib.connect(vg).connect(o.frequency);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = f * 3.2; lp.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.04); g.gain.setValueAtTime(0.045, t + dur * 0.8); g.gain.linearRampToValueAtTime(0, t + dur + 0.06);
    o.connect(lp).connect(g).connect(this.mix);
    o.start(t); vib.start(t); o.stop(t + dur + 0.1); vib.stop(t + dur + 0.1);
  }
}
