import welcome from '../assets/voice/welcome.mp3?inline';
import vL from '../assets/voice/L.mp3?inline';
import v2 from '../assets/voice/2.mp3?inline';
import v7 from '../assets/voice/7.mp3?inline';
import v9 from '../assets/voice/9.mp3?inline';
import v12 from '../assets/voice/12.mp3?inline';
import v21 from '../assets/voice/21.mp3?inline';
import v44 from '../assets/voice/44.mp3?inline';
import vm3 from '../assets/voice/m3.mp3?inline';
import v13a from '../assets/voice/13a.mp3?inline';
import v13b from '../assets/voice/13b.mp3?inline';
import v13c from '../assets/voice/13c.mp3?inline';
import v13d from '../assets/voice/13d.mp3?inline';
import v13e from '../assets/voice/13e.mp3?inline';
import vphone from '../assets/voice/phone.mp3?inline';

// Announcements were generated offline with the Kokoro-82M neural TTS model (voice: af_heart).
const CLIPS = {
  welcome: [welcome, 'Welcome aboard the Halcyon lift. Please select a floor.'],
  L: [vL, 'Lobby.'],
  2: [v2, 'Floor two. The Old Growth.'],
  7: [v7, 'Floor seven. The Deep. Please hold your breath.'],
  9: [v9, 'Floor nine. The Mirror Flats.'],
  12: [v12, 'Floor twelve. Low Orbit. Gravity is not included.'],
  21: [v21, 'Floor twenty-one. The Infinite Library. Quiet, please.'],
  44: [v44, 'Floor forty-four. The Polar Night.'],
  '-3': [vm3, 'Floor minus three. You have been here before.'],
  '13a': [v13a, 'Floor thirteen.'],
  '13b': [v13b, 'This floor does not exist.'],
  '13c': [v13c, 'Please remain calm. The building is larger on the inside.'],
  '13d': [v13d, 'Every floor is the ground floor of another.'],
  '13e': [v13e, 'Returning you to the lobby. Thank you for riding with Halcyon.'],
  phone: [vphone, 'Halcyon Lift Company. All of our operators are on another floor. Please hold.'],
};

function dataUrlToArrayBuffer(url) {
  const b64 = url.split(',')[1];
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

export class Voice {
  constructor(audio, hud) {
    this.audio = audio;
    this.hud = hud;
    this.buffers = {};
    this.current = null;
  }

  async load() {
    const ctx = this.audio.ctx;
    await Promise.all(Object.entries(CLIPS).map(async ([k, [url]]) => {
      try { this.buffers[k] = await ctx.decodeAudioData(dataUrlToArrayBuffer(url)); } catch (e) { console.warn('voice decode failed', k, e); }
    }));
    // PA chain: tinny ceiling speaker
    const c = ctx;
    this.input = c.createGain();
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
    const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 2600; pk.gain.value = 3; pk.Q.value = 0.8;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000;
    this.out = c.createGain(); this.out.gain.value = 1.35;
    this.input.connect(hp).connect(pk).connect(lp).connect(this.out);
  }

  duration(key) { const b = this.buffers[key]; return b ? b.duration : 0; }

  /** Cut the current announcement short. */
  stop() {
    try { this.current?.stop(); } catch { /* already ended */ }
    this.current = null;
  }

  /** Play a clip through the cab speaker. The caption shows even when the audio can't play. Returns the duration (s). */
  announce(key, elevator, { delay = 0, caption = true, rate = 1, gain = 1 } = {}) {
    const a = this.audio;
    const buf = this.buffers[key];
    if (!a.ready || !buf) {
      const read = 1 + CLIPS[key][1].split(' ').length * 0.35; // no recording to time against: allow for reading
      if (caption && this.hud) setTimeout(() => this.hud.caption(CLIPS[key][1], read), delay * 1000);
      return read;
    }
    if (!this._wired && elevator) { this.out.connect(elevator.speaker.node); this._wired = true; }
    const src = a.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = a.ctx.createGain(); g.gain.value = gain;
    src.connect(g).connect(this.input);
    const t = a.now + delay;
    src.start(t);
    this.current = src;
    if (elevator && elevator.muzak) {
      elevator.muzak.setLevel(0.12, 0.2);
      setTimeout(() => { if (elevator.state !== 'finale') elevator.muzak.setLevel(0.42, 1.2); }, (delay + buf.duration / rate) * 1000 + 300);
    }
    if (caption && this.hud) setTimeout(() => this.hud.caption(CLIPS[key][1], buf.duration / rate), delay * 1000);
    return buf.duration / rate;
  }
}
