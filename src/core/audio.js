import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _f = new THREE.Vector3();
const _u = new THREE.Vector3();

/**
 * Web Audio engine with per-world buses. Sounds that belong to a world keep their
 * world-space position; when the listener is in a different world that is visible
 * through an open portal, the sources are re-projected through the portal and filtered
 * by how open the doorway is, so audio stays spatially continuous across portals.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.worlds = new Map();
    this.noiseCache = {};
    this.muted = false;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = ctx.createGain();
    this.master.gain.value = 0.0;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -10; this.limiter.knee.value = 8; this.limiter.ratio.value = 6;
    this.limiter.attack.value = 0.004; this.limiter.release.value = 0.25;
    this.master.connect(this.limiter).connect(ctx.destination);
    this.ui = ctx.createGain(); // non-spatial UI sounds
    this.ui.gain.value = 0.7;
    this.ui.connect(this.master);
    this.ready = true;
    for (const [world, bus] of this.worlds) if (!bus.built) this._buildBus(world, bus);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 1, ctx.currentTime, 0.6);
  }

  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.1);
  }

  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  /* ---------------- buses ---------------- */
  /**
   * Register a world. reverb: { seconds, decay, wet, tone } ; setup(audio, bus) is called once the
   * context exists (after the user gesture), so floors can lazily create their soundscape.
   */
  registerWorld(world, { reverb = { seconds: 1.2, decay: 3, wet: 0.15, tone: 6000 }, setup = null, gain = 1 } = {}) {
    const bus = { world, reverb, setup, built: false, sources: [], gain, openness: 0, level: 0 };
    this.worlds.set(world, bus);
    world.audio = bus;
    if (this.ready) this._buildBus(world, bus);
    return bus;
  }

  _buildBus(world, bus) {
    const ctx = this.ctx;
    bus.input = ctx.createGain(); // spatial + bed sources connect here
    bus.filter = ctx.createBiquadFilter();
    bus.filter.type = 'lowpass';
    bus.filter.frequency.value = 20000;
    bus.filter.Q.value = 0.5;
    bus.out = ctx.createGain();
    bus.out.gain.value = 0;
    bus.input.connect(bus.filter);
    bus.filter.connect(bus.out);
    // a bus joins the mix only while it can be heard: a disconnected graph is not processed,
    // so the soundscapes of floors you cannot hear cost nothing
    bus.connected = false;
    bus.silentFor = 0;
    if (bus.reverb && bus.reverb.wet > 0) {
      bus.conv = ctx.createConvolver();
      bus.conv.buffer = this.impulse(bus.reverb.seconds, bus.reverb.decay, bus.reverb.tone);
      bus.wet = ctx.createGain();
      bus.wet.gain.value = bus.reverb.wet;
      bus.input.connect(bus.conv);
      bus.conv.connect(bus.wet);
      bus.wet.connect(bus.filter);
    }
    bus.built = true;
    if (bus.setup) {
      try { bus.setup(this, bus); } catch (e) { console.error('audio setup failed for', world.name, e); }
    }
  }

  impulse(seconds = 1.5, decay = 3, tone = 6000) {
    const ctx = this.ctx, rate = ctx.sampleRate, len = Math.floor(seconds * rate);
    const buf = ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      const a = Math.exp(-2 * Math.PI * tone / rate);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const n = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
        lp = lp * a + n * (1 - a);
        d[i] = lp * (i < rate * 0.004 ? i / (rate * 0.004) : 1);
      }
    }
    return buf;
  }

  /** A positional source in `world`. Returns { node (connect your sound into it), panner, setPosition } */
  spatial(world, position, { refDistance = 1.5, rolloff = 1.2, maxDistance = 200, gain = 1, model = 'HRTF', cone = null } = {}) {
    const bus = world.audio;
    const ctx = this.ctx;
    const panner = ctx.createPanner();
    panner.panningModel = model;
    panner.distanceModel = 'inverse';
    panner.refDistance = refDistance;
    panner.rolloffFactor = rolloff;
    panner.maxDistance = maxDistance;
    if (cone) { panner.coneInnerAngle = cone[0]; panner.coneOuterAngle = cone[1]; panner.coneOuterGain = cone[2]; }
    const g = ctx.createGain();
    g.gain.value = gain;
    g.connect(panner);
    panner.connect(bus.input);
    const src = { panner, node: g, pos: position.clone(), world };
    src.setPosition = (p) => src.pos.copy(p);
    bus.sources.push(src);
    return src;
  }

  /** Non-positional bed in a world (still filtered/attenuated by portal openness). */
  bed(world, gain = 1) {
    const g = this.ctx.createGain();
    g.gain.value = gain;
    g.connect(world.audio.input);
    return g;
  }

  /**
   * Per-frame: place the listener and route every world's bus.
   * `listenerWorld` is where the player is; `openPortals` is a list of { portal, openness }
   * for portals in the listener's world that currently lead somewhere.
   */
  update(camera, listenerWorld, openPortals, dt) {
    if (!this.ready) return;
    const ctx = this.ctx, L = ctx.listener, t = ctx.currentTime;
    camera.matrixWorld.decompose(_p, new THREE.Quaternion(), _u);
    _f.set(0, 0, -1).transformDirection(camera.matrixWorld);
    _u.set(0, 1, 0).transformDirection(camera.matrixWorld);
    if (L.positionX) {
      L.positionX.value = _p.x; L.positionY.value = _p.y; L.positionZ.value = _p.z;
      L.forwardX.value = _f.x; L.forwardY.value = _f.y; L.forwardZ.value = _f.z;
      L.upX.value = _u.x; L.upY.value = _u.y; L.upZ.value = _u.z;
    } else {
      L.setPosition(_p.x, _p.y, _p.z);
      L.setOrientation(_f.x, _f.y, _f.z, _u.x, _u.y, _u.z);
    }
    for (const [world, bus] of this.worlds) {
      if (!bus.built) continue;
      let level = 0, cutoff = 20000, xf = null;
      if (world === listenerWorld) { level = 1; }
      else {
        for (const op of openPortals) {
          if (op.portal.link && op.portal.link.world === world && op.openness > 0.001) {
            const o = op.openness;
            if (o * 1 > level) {
              level = o;
              cutoff = 300 + Math.pow(o, 2) * 19000;
              // map linked-world positions into listener space: inverse of transfer
              xf = op.portal.transferMatrix(new THREE.Matrix4()).invert();
            }
          }
        }
      }
      bus.level = level;
      if (level > 0) {
        bus.silentFor = 0;
        if (!bus.connected) { bus.out.connect(this.master); bus.connected = true; }
      } else if (bus.connected && (bus.silentFor += dt) > 1.5) {
        bus.out.disconnect(); bus.connected = false;
      }
      bus.out.gain.setTargetAtTime(level * bus.gain, t, 0.08);
      bus.filter.frequency.setTargetAtTime(cutoff, t, 0.08);
      if (level <= 0) continue;
      for (const s of bus.sources) {
        _p.copy(s.pos);
        if (xf) _p.applyMatrix4(xf);
        const P = s.panner;
        if (P.positionX) { P.positionX.value = _p.x; P.positionY.value = _p.y; P.positionZ.value = _p.z; }
        else P.setPosition(_p.x, _p.y, _p.z);
      }
    }
  }

  /* ---------------- synthesis toolkit ---------------- */
  noise(type = 'white', seconds = 4) {
    const key = type + seconds;
    if (this.noiseCache[key]) return this.noiseCache[key];
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      } else if (type === 'brown') {
        last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5;
      } else d[i] = w;
    }
    // crossfade the loop seam
    const fade = Math.floor(ctx.sampleRate * 0.05);
    for (let i = 0; i < fade; i++) { const a = i / fade; d[i] = d[i] * a + d[len - fade + i] * (1 - a); }
    this.noiseCache[key] = buf;
    return buf;
  }

  /** Looping filtered noise, optionally with a slow LFO on gain and/or cutoff (wind, surf, hiss). */
  noiseLoop(dest, { type = 'pink', filter = 'lowpass', freq = 800, Q = 0.7, gain = 0.3, lfoRate = 0, lfoDepth = 0, freqLfoRate = 0, freqLfoDepth = 0, rate = 1 } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(type, 6);
    src.loop = true;
    src.playbackRate.value = rate;
    src.loopStart = Math.random() * 3;
    const f = ctx.createBiquadFilter();
    f.type = filter; f.frequency.value = freq; f.Q.value = Q;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(dest);
    if (lfoRate > 0) this.lfo(g.gain, lfoRate, lfoDepth * gain);
    if (freqLfoRate > 0) this.lfo(f.frequency, freqLfoRate, freqLfoDepth);
    src.start(ctx.currentTime + Math.random() * 0.1, Math.random() * 5);
    return { src, filter: f, gain: g };
  }

  /** Slow random-ish LFO (sum of two sines) added onto an AudioParam. */
  lfo(param, rate, depth) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = depth;
    for (const [r, a] of [[rate, 0.7], [rate * 1.618, 0.3]]) {
      const o = ctx.createOscillator();
      o.frequency.value = r;
      const g = ctx.createGain(); g.gain.value = a;
      o.connect(g).connect(out);
      o.start(ctx.currentTime, Math.random() * 10);
    }
    out.connect(param);
    return out;
  }

  /** Sustained oscillator drone with detuned voices. */
  drone(dest, { freq = 55, type = 'sawtooth', voices = 3, detune = 8, cutoff = 400, gain = 0.1, lfoRate = 0.05 } = {}) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.value = gain;
    f.connect(g).connect(dest);
    const oscs = [];
    for (let i = 0; i < voices; i++) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = freq;
      o.detune.value = (i - (voices - 1) / 2) * detune;
      o.connect(f); o.start(); oscs.push(o);
    }
    if (lfoRate) this.lfo(f.frequency, lfoRate, cutoff * 0.4);
    return { oscs, filter: f, gain: g };
  }

  /** One-shot decaying sine partials (bells, chimes, glass). */
  bell(dest, { time = this.now, freq = 880, dur = 2.5, gain = 0.2, partials = [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]], attack = 0.004 } = {}) {
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = gain; out.connect(dest);
    for (const [ratio, amp] of partials) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq * ratio;
      const g = ctx.createGain();
      const d = dur / Math.sqrt(ratio);
      g.gain.setValueAtTime(0, time);
      g.gain.linearRampToValueAtTime(amp, time + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, time + d);
      o.connect(g).connect(out);
      o.start(time); o.stop(time + d + 0.05);
    }
    return out;
  }

  /** Short filtered noise burst (footsteps, clicks, splashes, crackle). */
  burst(dest, { time = this.now, dur = 0.08, freq = 2000, Q = 1, type = 'bandpass', gain = 0.3, attack = 0.002, noise = 'white', rate = 1, sweepTo = null } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noise(noise, 2);
    src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, time); f.Q.value = Q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, time + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(gain, time + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(time, Math.random() * 1.5); src.stop(time + dur + 0.05);
  }

  /** Pitched blip with pitch envelope (birds, sonar, UI). */
  chirp(dest, { time = this.now, f0 = 3000, f1 = 4500, dur = 0.12, gain = 0.1, type = 'sine', fmRatio = 0, fmDepth = 0 } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, time);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), time + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(gain, time + Math.min(0.015, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    if (fmRatio) {
      const m = ctx.createOscillator(); m.frequency.value = f0 * fmRatio;
      const mg = ctx.createGain(); mg.gain.value = fmDepth;
      m.connect(mg).connect(o.frequency); m.start(time); m.stop(time + dur + 0.05);
    }
    o.connect(g).connect(dest);
    o.start(time); o.stop(time + dur + 0.05);
  }

  /** Schedule fn repeatedly with random gaps (seconds) while the bus is audible. */
  every(bus, minGap, maxGap, fn) {
    let alive = true;
    const tick = () => {
      if (!alive) return;
      if (bus.level > 0.01 && !this.muted) { try { fn(this.now + 0.05); } catch (e) { console.error(e); } }
      setTimeout(tick, (minGap + Math.random() * (maxGap - minGap)) * 1000);
    };
    setTimeout(tick, Math.random() * maxGap * 1000);
    return () => { alive = false; };
  }

  /* ---------------- UI ---------------- */
  click(dest = this.ui) {
    const t = this.now;
    this.burst(dest, { time: t, dur: 0.025, freq: 4200, Q: 2, gain: 0.35 });
    this.chirp(dest, { time: t, f0: 1800, f1: 900, dur: 0.03, gain: 0.08 });
  }
}

/* ------------------------------------------------------------------ */
/* Elevator mechanics + chime                                          */
/* ------------------------------------------------------------------ */

export function elevatorChime(audio, dest, { time = audio.now, gain = 0.32, glitch = false } = {}) {
  // a soft two-tone vibraphone ding (E6 then C6)
  const p = [[1, 1], [3.98, 0.18], [9.1, 0.05]];
  audio.bell(dest, { time, freq: 1318.5, dur: 2.6, gain, partials: p });
  audio.bell(dest, { time: time + 0.42, freq: glitch ? 1046.5 * 0.94 : 1046.5, dur: 3.2, gain: gain * 0.9, partials: p });
}

export function doorMotion(audio, dest, { time = audio.now, dur = 1.6, gain = 0.25, closing = false } = {}) {
  const ctx = audio.ctx;
  // motor whine
  const o = ctx.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(70, time);
  o.frequency.linearRampToValueAtTime(110, time + dur * 0.4);
  o.frequency.linearRampToValueAtTime(65, time + dur);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, time);
  g.gain.linearRampToValueAtTime(gain * 0.35, time + 0.15);
  g.gain.linearRampToValueAtTime(gain * 0.25, time + dur - 0.2);
  g.gain.linearRampToValueAtTime(0, time + dur);
  o.connect(f).connect(g).connect(dest);
  o.start(time); o.stop(time + dur + 0.1);
  // rolling track rumble
  audio.burst(dest, { time, dur, freq: 260, Q: 0.6, type: 'lowpass', gain: gain * 0.7, attack: 0.25, noise: 'brown' });
  // seal/thud at the end
  if (closing) {
    audio.burst(dest, { time: time + dur - 0.02, dur: 0.22, freq: 140, Q: 0.8, type: 'lowpass', gain: gain * 2.2, noise: 'brown' });
    audio.chirp(dest, { time: time + dur - 0.02, f0: 90, f1: 45, dur: 0.18, gain: gain * 0.8 });
  } else {
    audio.burst(dest, { time: time + dur - 0.05, dur: 0.12, freq: 900, Q: 1.5, gain: gain * 0.25 });
  }
}

/** Continuous ride sound: returns controller with setSpeed(0..1). */
export function rideSound(audio, dest) {
  const ctx = audio.ctx;
  const out = ctx.createGain(); out.gain.value = 0; out.connect(dest);
  const hum = audio.drone(out, { freq: 48, type: 'sawtooth', voices: 2, detune: 6, cutoff: 220, gain: 0.35 });
  const wind = audio.noiseLoop(out, { type: 'pink', filter: 'bandpass', freq: 420, Q: 0.6, gain: 0.5 });
  const rumble = audio.noiseLoop(out, { type: 'brown', filter: 'lowpass', freq: 120, Q: 0.7, gain: 0.8 });
  return {
    setSpeed(s, t = audio.now) {
      out.gain.setTargetAtTime(Math.min(1, s * 1.2) * 0.45, t, 0.15);
      hum.oscs.forEach((o) => o.frequency.setTargetAtTime(40 + s * 28, t, 0.3));
      wind.filter.frequency.setTargetAtTime(300 + s * 900, t, 0.3);
    },
    out,
  };
}

/* ------------------------------------------------------------------ */
/* Procedural elevator music (gentle bossa nova)                       */
/* ------------------------------------------------------------------ */

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class Muzak {
  constructor(audio, dest) {
    this.audio = audio;
    const ctx = audio.ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.0;
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 5200;
    this.hp = ctx.createBiquadFilter(); this.hp.type = 'highpass'; this.hp.frequency.value = 110;
    this.out.connect(this.hp).connect(this.tone).connect(dest);
    this.bpm = 96;
    this.step = 0;
    this.nextTime = 0;
    this.playing = false;
    this.detune = 0;
    // chord progression: [root midi, chord tones (semitones from root)]
    this.prog = [
      [53, [0, 4, 7, 11, 14]],   // Fmaj9
      [52, [0, 3, 6, 10]],       // Em7b5
      [57, [0, 4, 7, 10, 13]],   // A7b9
      [50, [0, 3, 7, 10, 14]],   // Dm9
      [55, [0, 4, 10, 14, 21]],  // G13
      [55, [0, 3, 7, 10, 14]],   // Gm9
      [48, [0, 4, 10, 14, 21]],  // C13
      [53, [0, 4, 7, 11, 14]],   // Fmaj9
    ];
    this.melodyNote = 77;
  }

  start() {
    if (this.playing) return;
    this.playing = true;
    this.nextTime = this.audio.now + 0.1;
    this.out.gain.setTargetAtTime(0.42, this.audio.now, 1.5);
    this.timer = setInterval(() => this._schedule(), 40);
  }

  setLevel(v, tc = 0.6) { this.out.gain.setTargetAtTime(v, this.audio.now, tc); }

  /** pitch drift for the uncanny moments (cents) */
  setDetune(c) { this.detune = c; }

  _schedule() {
    const a = this.audio, ctx = a.ctx;
    const spb = 60 / this.bpm / 2; // eighth notes
    while (this.nextTime < ctx.currentTime + 0.15) {
      this._playStep(this.step, this.nextTime, spb);
      this.nextTime += spb;
      this.step++;
    }
  }

  _ep(time, midi, vel, dur) {
    // FM electric piano voice
    const ctx = this.audio.ctx;
    const f = NOTE(midi) * Math.pow(2, this.detune / 1200);
    const car = ctx.createOscillator(); car.frequency.value = f;
    const mod = ctx.createOscillator(); mod.frequency.value = f;
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 1.6 * vel, time);
    mg.gain.exponentialRampToValueAtTime(f * 0.08, time + 0.6);
    mod.connect(mg).connect(car.frequency);
    const tine = ctx.createOscillator(); tine.frequency.value = f * 7.0;
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.05 * vel, time);
    tg.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(0.09 * vel, time + 0.006);
    g.gain.exponentialRampToValueAtTime(0.03 * vel, time + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur + 0.6);
    car.connect(g); tine.connect(tg).connect(g); g.connect(this.out);
    [car, mod, tine].forEach((o) => { o.start(time); o.stop(time + dur + 0.7); });
  }

  _bass(time, midi, dur) {
    const ctx = this.audio.ctx;
    const f = NOTE(midi) * Math.pow(2, this.detune / 1200);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(0.22, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.08, time + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(lp); o2.connect(lp); lp.connect(g).connect(this.out);
    [o, o2].forEach((x) => { x.start(time); x.stop(time + dur + 0.05); });
  }

  _vibe(time, midi, dur) {
    const a = this.audio;
    const f = NOTE(midi) * Math.pow(2, this.detune / 1200);
    a.bell(this.out, { time, freq: f, dur: dur * 2.2, gain: 0.07, partials: [[1, 1], [4, 0.12], [10, 0.03]], attack: 0.003 });
  }

  _playStep(step, time, spb) {
    const a = this.audio;
    const bar = Math.floor(step / 8) % this.prog.length;
    const s = step % 8;
    const [root, tones] = this.prog[bar];
    // bossa comping pattern (eighths): x . . x . . x . | . . x . . x . .
    const comp = (Math.floor(step / 8) % 2 === 0) ? [0, 3, 6] : [2, 5];
    if (comp.includes(s)) {
      const voicing = tones.slice(1).map((iv) => root + 12 + iv);
      voicing.forEach((n, i) => this._ep(time + i * 0.008, n, 0.55 + Math.random() * 0.15, spb * 1.6));
    }
    // bass: root on 1, fifth on 3 (dotted feel)
    if (s === 0) this._bass(time, root - 12, spb * 2.8);
    if (s === 3) this._bass(time, root - 12 + 7, spb * 1.2);
    if (s === 4) this._bass(time, root - 12 + 7, spb * 2.6);
    // brushes / shaker
    a.burst(this.out, { time, dur: s % 2 ? 0.05 : 0.08, freq: 7000, Q: 0.7, type: 'highpass', gain: s % 2 ? 0.018 : 0.03, noise: 'white' });
    if (s === 2 || s === 6) a.burst(this.out, { time, dur: 0.18, freq: 2400, Q: 0.4, type: 'bandpass', gain: 0.02, noise: 'pink' });
    // sparse vibraphone melody from chord tones
    if ((s === 0 || s === 3 || s === 5) && Math.random() < 0.55) {
      const cand = tones.map((iv) => root + 24 + iv).filter((n) => Math.abs(n - this.melodyNote) <= 5);
      const pick = cand.length ? cand[Math.floor(Math.random() * cand.length)] : root + 24 + tones[0];
      this.melodyNote = pick;
      this._vibe(time, pick, spb * 2);
    }
  }
}
