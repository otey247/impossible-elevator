import * as THREE from 'three';
import { Portal, linkPortals } from '../core/portal.js';
import { CAB, BUTTON_LAYOUT } from './cab.js';
import { elevatorChime, doorMotion, rideSound, Muzak } from '../core/audio.js';
import { floorLabel, floorInText } from '../ui/hud.js';
import { settings, setSetting } from '../core/settings.js';
import { PICTURES } from './shaft.js';
import { Traces } from './traces.js';

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const DOOR_TIME = 1.7;
/** Where the light of each floor comes from, seen from the car (x, y, z), and how large the source is. */
const VIEW_KEY = { L: [0, 3.9, -6.5, 0.8], 2: [-1.6, 5.2, -5, 0.6], 7: [0.9, 3.8, -3.4, 1.2], 9: [0.3, 1.9, -9, 0.7], 12: [-1.2, 3.6, -7, 0.35], 21: [0, 3.6, -4.2, 1.0], 44: [0.8, 5.0, -5.5, 2.0], '-3': [0.2, 2.6, -2.2, 0.35] };
export const THIRTEEN = { id: '13', label: '13', level: 13, name: 'Does Not Exist', subtitle: 'Not on the building plans', anomaly: true };
const VIEW_SUN = { 2: 2.6, 9: 1.6, 12: 1.5 }; // floors with a low, strong sun
const BEYOND_RIDE = 4.3; // seconds until the ride to 13 stops dead (see Finale._ride)
const REVEAL_AFTER = 3; // floors visited, not counting the lobby

/**
 * Elevator state machine: buttons, doors (car + landing), the ride, announcements and
 * which floor the cab's door portal currently opens onto.
 */
export class Elevator {
  constructor({ cabWorld, cab, floors, audio, voice, hud, player, post, doors }) {
    this.cabWorld = cabWorld;
    this.cab = cab;
    this.floors = floors; // array of floor descriptors with .world and .landing
    this.byId = new Map(floors.map((f) => [f.id, f]));
    this.audio = audio;
    this.voice = voice;
    this.hud = hud;
    this.player = player;
    this.current = this.byId.get('L') || floors[0];
    this.target = null;
    this.state = 'closed'; // closed | opening | open | closing | moving | finale
    this.doorT = 0; // eased 0..1
    this.doorRaw = 0;
    this.doorDir = 0;
    this.moveT = 0;
    this.moveDur = 0;
    this.visited = new Set([this.current.id, ...settings.visited.filter((id) => id === '13' || this.byId.has(id))]);
    this.thirteenRevealed = false;
    this.lightFlicker = 1;
    this.queueOpen = false;
    this.finale = null; // set by main
    this.warmer = null; // set by main: makes floors ready while the car is on its way
    this._pace = 1;
    this.speed = 0;
    this._load = 0; // how hard the motor pulls
    this.post = post;
    this.shaft = cab.shaft; // what goes by outside the windows
    cab.carLight.tView.value = doors;
    this.traces = new Traces({ world: cabWorld, cab, player });

    // cab door portal (faces into the cab, +z)
    const pm = new THREE.Matrix4().makeTranslation(0, CAB.doorH / 2, 0);
    this.cabPortal = new Portal(cabWorld, pm, CAB.doorW, CAB.doorH, { name: 'cab-door', enabled: () => this.doorT > 0.001 && this.cabPortal.link != null });
    // back-wall portal used for the infinite recursion on the floor that does not exist
    const bm = new THREE.Matrix4().makeTranslation(0, CAB.doorH / 2, CAB.D - 0.045).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
    this.selfPortal = new Portal(cabWorld, bm, CAB.doorW, CAB.doorH, { name: 'cab-self', enabled: () => false, maxDepth: 9 });
    this.selfPortal.traversable = false;
    cabWorld.portals.splice(cabWorld.portals.indexOf(this.selfPortal), 1); // never rendered from the cab side directly

    this._setupButtons();
    this._setupColliders();
    this.linkTo(this.current);
    this.cab.display.set({ floor: this.current.label, name: this.current.name.toUpperCase(), dir: 0 });
  }

  initAudio() {
    const a = this.audio;
    // ceiling speaker + mechanics are positioned sources in the cab
    this.speaker = a.spatial(this.cabWorld, new THREE.Vector3(0, 2.3, 1.2), { refDistance: 1.2, rolloff: 1.0 });
    this.mech = a.spatial(this.cabWorld, new THREE.Vector3(0, 1.4, 0.1), { refDistance: 1.5, rolloff: 1.0 });
    this.machine = a.spatial(this.cabWorld, new THREE.Vector3(0, 2.6, 1.1), { refDistance: 2, rolloff: 0.6 });
    this.ride = rideSound(a, this.machine.node);
    this.muzak = new Muzak(a, this.speaker.node);
    this.muzak.start();
    // cab room tone
    a.noiseLoop(a.bed(this.cabWorld, 1), { type: 'brown', filter: 'lowpass', freq: 160, gain: 0.05 });
    a.drone(a.bed(this.cabWorld, 1), { freq: 120, type: 'sine', voices: 1, cutoff: 300, gain: 0.006, lfoRate: 0 });
  }

  /* ---------------- portals ---------------- */
  linkTo(floor) {
    this.current = floor;
    if (floor.landing) {
      linkPortals(this.cabPortal, floor.landing.portal);
    } else {
      this.cabPortal.link = null;
    }
  }

  /* ---------------- buttons ---------------- */
  _setupButtons() {
    const panel = this.cab.panel;
    for (const [id, b] of Object.entries(panel.buttons)) {
      const floor = this.byId.get(id);
      const label = { OPEN: 'Open the doors', CLOSE: 'Close the doors', ALARM: 'Ring the alarm', PHONE: 'Call for help', 13: 'Floor 13' }[id]
        || (floor ? (floor.id === 'L' ? floor.name : `${floorLabel(floor)}, ${floor.name}`) : `Floor ${id}`);
      this.cabWorld.addInteractable(b.hit, {
        label,
        enabled: () => !b.hidden && this.state !== 'finale',
        hover: (on) => { b.hover = on; },
        onPress: () => this.press(id),
      });
    }
    // 13 starts hidden: a blank plate
    this._setThirteenVisible(false);
    if (this._floorsSeen() >= REVEAL_AFTER) { this._setThirteenVisible(true); this.thirteenRevealed = true; }
  }

  /** Floors visited that count toward the hidden one. */
  _floorsSeen() { return [...this.visited].filter((id) => id !== 'L' && id !== '13').length; }

  /** Everything the floor list can offer right now. */
  directory() {
    const list = this.floors.map((f) => ({ id: f.id, label: f.label, level: f.level, name: f.name, subtitle: f.subtitle, visited: this.visited.has(f.id) }));
    if (this.thirteenRevealed) list.push({ ...THIRTEEN, visited: this.visited.has('13'), isNew: !this.visited.has('13') });
    return list;
  }

  visit(id) {
    if (this.visited.has(id)) return;
    this.visited.add(id);
    setSetting('visited', [...this.visited]);
    if (!this.thirteenRevealed && this._floorsSeen() >= REVEAL_AFTER) this.after(9, () => { if (this._floorsSeen() >= REVEAL_AFTER) this.revealThirteen(); });
  }

  /** Forget where the visitor has been; floor 13 goes back into hiding. */
  resetProgress() {
    this.visited = new Set(['L', this.current.id]);
    setSetting('visited', [...this.visited]);
    this.thirteenRevealed = false;
    this._setThirteenVisible(false);
  }

  _setThirteenVisible(on, glitchIn = false) {
    const b = this.cab.panel.buttons['13'];
    if (!b) return;
    b.hidden = !on;
    b.cap.visible = on; b.ring.visible = on; b.label.visible = on;
    b.group.children[0].visible = on; // bezel
    if (on && glitchIn) {
      this.thirteenRevealed = true;
      this.hud.flash('glitch', 0.6);
      this._flicker(1.4);
      const a = this.audio;
      if (a.ready) {
        const t = a.now;
        for (let i = 0; i < 6; i++) a.burst(this.speaker.node, { time: t + i * 0.07 + Math.random() * 0.04, dur: 0.05, freq: 1200 + Math.random() * 3000, Q: 4, gain: 0.25 });
        a.chirp(this.speaker.node, { time: t + 0.1, f0: 60, f1: 30, dur: 0.6, gain: 0.3, type: 'sawtooth' });
      }
      this.hud.toast('A button for floor 13 has appeared.', 10000);
    }
  }

  _setupColliders() {
    const w = this.cabWorld;
    const { halfW, D, front, doorW } = CAB;
    const M = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    w.addBox(M(-halfW - 0.05, 1.2, D / 2), new THREE.Vector3(0.1, 2.4, D + 0.4));
    w.addBox(M(halfW + 0.05, 1.2, D / 2), new THREE.Vector3(0.1, 2.4, D + 0.4));
    w.addBox(M(0, 1.2, D + 0.05), new THREE.Vector3(CAB.W + 0.4, 2.4, 0.1));
    const secW = (CAB.W - doorW) / 2;
    w.addBox(M(-(doorW / 2 + secW / 2), 1.2, front / 2), new THREE.Vector3(secW, 2.4, front));
    w.addBox(M(doorW / 2 + secW / 2, 1.2, front / 2), new THREE.Vector3(secW, 2.4, front));
    // doors (when not fully open) - and the threshold beyond when no portal leads anywhere
    w.addBox(M(0, 1.2, front / 2), new THREE.Vector3(doorW, 2.4, front), { enabled: () => this.doorT < 0.8 || !this.cabPortal.link });
    w.ground = (x, z) => 0;
    w.bounds = 30;
  }

  press(id) {
    const a = this.audio;
    if (a.ready) a.click(this.mech.node);
    this.cab.panel.press(id);
    if (id === 'OPEN') { this.openDoors(); return; }
    if (id === 'CLOSE') { if (this.state === 'open') this.closeDoors(); return; }
    if (id === 'ALARM') { this._alarm(); return; }
    if (id === 'PHONE') { this._phone(); return; }
    const f = id === '13' ? THIRTEEN : this.byId.get(id);
    if (f) this.requestFloor(f);
    else this.hud.toast(`Floor ${id} did not load. Reload the page to try again.`);
  }

  requestFloor(f) {
    if (this.state === 'finale') return;
    if (this.state === 'moving') { this._redirect(f); return; }
    // only ride if the player is inside the cab
    if (this.player.world !== this.cabWorld) return;
    this._stopWaiting();
    if (f === this.current) {
      this._lightOnly(null);
      this._afterClose = null;
      if (this.state === 'closing') { this.state = 'opening'; this.doorDir = 1; }
      else this.openDoors();
      return;
    }
    this._lightOnly(f.id);
    this.target = f;
    this.hud.coachDone('choose');
    this._riding = true;
    if (this.state === 'closed') this._depart();
    else this.closeDoors(() => this._depart());
  }

  _lightOnly(id) { for (const k of Object.keys(this.cab.panel.buttons)) this.cab.panel.setLit(k, k === id); }

  /** A different button pressed mid-ride: change course instead of ignoring it. */
  _redirect(f) {
    if (f === this.target || this._remoteCall) return;
    this._lightOnly(f.id);
    this.target = f;
    if (f.anomaly) { this.player.extraOffset.y = 0; this._depart(); return; }
    const from = { level: this._shownLevel ?? this._from.level };
    this._from = from;
    this.moveDur = this._rideTime(from, f);
    this.moveT = 0.22 * this.moveDur; // already at speed
    this._prepare(f);
    this.cab.display.set({ dir: Math.sign(f.level - from.level) || 1 });
    this.shaft.depart(from, f, this.moveDur, 0.22);
  }

  _prepare(f) { this.warmer?.want(f.world); this._held = 0; this._pace = 1; }

  /** The car idles along, for a few seconds at most, when the floor it is going to is not ready to be seen yet. */
  _keepPace(dt) {
    const hold = this.warmer && this.moveT > this.moveDur * 0.45 && this._held < 8 && !this.warmer.ready(this.target.world);
    if (hold) this._held += dt;
    this._pace += ((hold ? 0.12 : 1) - this._pace) * (1 - Math.exp(-dt * 2.5));
    return this._pace;
  }

  _rideTime(from, to) { return THREE.MathUtils.clamp(2.6 + Math.abs((to.level ?? 0) - (from.level ?? 0)) * 0.11, 3.0, 7.0); }

  /** Stand the player in the cab facing the doors, far enough back on narrow screens to see the button panel. */
  seat() {
    const narrow = this.player.camera.aspect < 0.8;
    this.player.setWorld(this.cabWorld, new THREE.Vector3(0, 0, narrow ? 1.9 : 1.35), 0);
    this.player.pitch = narrow ? -0.12 : 0;
  }

  /** On the way, or about to be: a floor was chosen and the player is along for the ride. */
  get riding() { return (this.state === 'moving' && !this._remoteCall) || (this._riding && !!(this._afterClose || this._waiting)); }

  /** Go to a floor from anywhere: step back into the cab first if needed. */
  goTo(id) {
    const p = this.player;
    if (this.state === 'finale') return;
    if (p.world === this.cabWorld) {
      if (this.state !== 'moving' && this._doorwayBlocked()) this.seat();
      this.press(id);
    } else if (p.world.floor?.id !== id) this.hud.cut(() => { this.recall(); this.press(id); });
  }

  /** Put the player back in the cab at the floor they are on, facing the open doors. */
  recall() {
    const f = this.player.world.floor;
    if (!f || this.state === 'finale') return;
    this._stopWaiting();
    this._afterClose = null;
    this._remoteCall = false;
    this.linkTo(f);
    this.state = 'open'; this.doorDir = 1; this.doorRaw = 1;
    this._lightOnly(null);
    this.cab.display.set({ floor: f.label, name: f.name.toUpperCase(), dir: 0 });
    const from = this.player.world;
    this.seat();
    this.player.onWorldChange?.(this.cabWorld, from);
  }

  /** Called from a landing's call button while the player stands on that floor. */
  call(floor) {
    floor.landing.pressCall();
    if (this.audio.ready) this.audio.click(floor.world.audio.input);
    if (this.state === 'finale' || this.state === 'moving') return;
    if (this.current === floor) { this.openDoors(); return; }
    // the cab travels here unseen
    this._riding = false;
    this._stopWaiting();
    floor.landing.setLantern(0.4);
    const go = () => {
      this.state = 'moving';
      this.moveT = 0; this.moveDur = 2.4; this.target = floor; this._remoteCall = true;
      this.linkTo(floor);
      this._prepare(floor);
    };
    if (this.state === 'closed') go();
    else this.closeDoors(go);
  }

  openDoors() {
    if (this.state === 'open' || this.state === 'opening' || this.state === 'moving' || this.state === 'finale') return;
    if (!this.cabPortal.link) return;
    this.state = 'opening';
    this.doorDir = 1;
    if (this.audio.ready) {
      doorMotion(this.audio, this.mech.node, { dur: DOOR_TIME });
      if (this.current.world && this.current.world.audio && this.current.world.audio.input) doorMotion(this.audio, this.current.world.audio.input, { dur: DOOR_TIME, gain: 0.08 });
    }
  }

  closeDoors(then) {
    if (this.state === 'closed') { if (then) then(); return; }
    if (this.state === 'closing') { this._afterClose = then; return; }
    this.state = 'closing';
    this.doorDir = -1;
    this._afterClose = then;
    if (this.audio.ready) doorMotion(this.audio, this.mech.node, { dur: DOOR_TIME, closing: true });
  }

  _depart() {
    const f = this.target;
    if (f.anomaly) { this.state = 'finale'; this.shaft.depart(this.current, { level: f.level, beyond: true }, BEYOND_RIDE); this.finale.begin(); return; }
    this.moveDur = this._rideTime(this.current, f);
    this.moveT = 0;
    this._prepare(f);
    this.state = 'moving';
    this._from = this.current;
    this._remoteCall = false;
    this.shaft.depart(this._from, f, this.moveDur);
    this.cab.display.set({ dir: Math.sign((f.level ?? 0) - (this.current.level ?? 0)) || 1 });
    this.player.shake = 0.6;
    if (this.audio.ready) this.muzak.setLevel(0.42);
  }

  _arrive() {
    const f = this.target;
    this.linkTo(f);
    this.state = 'closed';
    this.cab.display.set({ floor: f.label, name: f.name.toUpperCase(), dir: 0 });
    const a = this.audio;
    if (a.ready) {
      elevatorChime(a, this.speaker.node, { glitch: f.id === '-3' });
      if (f.world && f.world.audio && f.world.audio.input) elevatorChime(a, f.world.audio.input, { gain: 0.12 });
    }
    f.landing && f.landing.setLantern(1);
    if (!this._remoteCall) {
      this.visit(f.id);
      this.after(0.45, () => this.voice.announce(f.voice || f.id, this));
      this.hud.floorCard(f);
    }
    this._remoteCall = false;
    this.after(0.9, () => {
      this.cab.panel.setLit(f.id, false);
      this.openDoors();
    });
    this.after(6, () => f.landing && f.landing.setLantern(0));
  }

  revealThirteen() { if (!this.thirteenRevealed) this._setThirteenVisible(true, true); }

  _flicker(dur) { this._flickerT = dur; }

  _alarm() {
    this.hud.toast('The alarm rings. Nobody answers.');
    const a = this.audio;
    if (!a.ready) return;
    const t = a.now;
    for (let i = 0; i < 10; i++) a.bell(this.speaker.node, { time: t + i * 0.09, freq: 2200, dur: 0.12, gain: 0.12, partials: [[1, 1], [2.4, 0.4]] });
  }

  _phone() {
    this.after(3.1, () => this.voice.announce('phone', this));
    const a = this.audio;
    if (!a.ready) return;
    const t = a.now;
    for (let r = 0; r < 2; r++) {
      const o = a.ctx.createOscillator(); o.frequency.value = 425;
      const g = a.ctx.createGain(); g.gain.setValueAtTime(0, t + r * 1.5); g.gain.linearRampToValueAtTime(0.06, t + r * 1.5 + 0.02);
      g.gain.setValueAtTime(0.06, t + r * 1.5 + 0.9); g.gain.linearRampToValueAtTime(0, t + r * 1.5 + 0.95);
      o.connect(g).connect(this.speaker.node); o.start(t + r * 1.5); o.stop(t + r * 1.5 + 1);
    }
  }

  /** Run fn after `sec` seconds of simulation time (pauses, time scale and tests stay in sync). */
  after(sec, fn) { (this._timers ||= []).push({ at: (this._simT || 0) + sec, fn }); }

  _stopWaiting() {
    if (!this._waiting) return;
    this._waiting = null;
    this.hud.toast('');
  }

  _doorwayBlocked() {
    const p = this.player;
    if (p.world !== this.cabWorld) return this._riding; // leaving cancels nothing, but the cab never rides off empty
    return (p.pos.z < CAB.front + 0.3 && Math.abs(p.pos.x) < CAB.doorW / 2 + 0.1);
  }

  /* ---------------- per frame ---------------- */
  update(dt, t) {
    this._simT = (this._simT || 0) + dt;
    if (this._timers && this._timers.length) {
      const due = this._timers.filter((x) => x.at <= this._simT);
      if (due.length) { this._timers = this._timers.filter((x) => x.at > this._simT); due.forEach((x) => x.fn()); }
    }
    // doors
    if (this.state === 'opening' || this.state === 'closing') {
      // never close on the player: reopen, and remember the floor they asked for
      if (this.state === 'closing' && this._doorwayBlocked()) {
        this.state = 'opening'; this.doorDir = 1;
        this._waiting = this._afterClose; this._afterClose = null;
        if (this._waiting) this.hud.toast(this.player.world === this.cabWorld ? 'Step back from the doorway so the doors can close.' : `Step inside to ride to ${floorInText(this.target)}.`, Infinity);
      }
      this.doorRaw = THREE.MathUtils.clamp(this.doorRaw + this.doorDir * dt / DOOR_TIME, 0, 1);
      if (this.doorRaw >= 1 && this.doorDir > 0) this.state = 'open';
      if (this.doorRaw <= 0 && this.doorDir < 0) {
        this.state = 'closed';
        const cb = this._afterClose; this._afterClose = null;
        if (cb) cb();
      }
    }
    if (this._waiting && this.state === 'open' && !this._doorwayBlocked()) { const go = this._waiting; this._stopWaiting(); this.closeDoors(go); }
    this.doorT = ease(this.doorRaw);
    this.cab.setDoors(this.doorT);
    for (const f of this.floors) {
      if (!f.landing) continue;
      f.landing.setDoors(f === this.current ? this.doorT : 0);
      f.landing.update(dt);
    }

    // ride
    if (this.state === 'moving') {
      this.moveT += dt * this._keepPace(dt);
      const p = this.moveT / this.moveDur;
      // speed profile: accelerate, cruise, decelerate
      const sp = Math.min(1, p / 0.22, (1 - p) / 0.25);
      this.speed = Math.max(0, sp) * this._pace;
      if (this.audio.ready && !this._remoteCall) this.ride.setSpeed(this.speed * (1 - 0.6 * this.shaft.hush));
      if (!this._remoteCall) {
        this.player.extraOffset.y = Math.sin(this.moveT * 31) * 0.0018 * this.speed + (p < 0.22 ? -0.012 * Math.sin(p / 0.22 * Math.PI) : 0) + (p > 0.75 ? 0.01 * Math.sin((p - 0.75) / 0.25 * Math.PI) : 0);
        // tick the indicator through intermediate floors
        const a = this._from.level ?? 0, b = this.target.level ?? 0;
        const lvl = Math.round(a + (b - a) * THREE.MathUtils.smoothstep(p, 0.1, 0.9));
        this._shownLevel = lvl;
        const lab = lvl === 1 ? 'L' : String(lvl === 0 ? (b > a ? 1 : -1) : lvl);
        this.cab.display.set({ floor: lab, name: '' });
      }
      if (this.moveT >= this.moveDur) {
        this.player.extraOffset.y = 0;
        if (this.audio.ready) this.ride.setSpeed(0);
        this._arrive();
      }
    }

    // lights & panel
    let flick = 1;
    if (this._flickerT > 0) {
      // hold each state long enough to stay under three flashes a second
      this._flickerT -= dt;
      const slot = Math.floor(t / 0.18);
      if (slot !== this._flickSlot) { this._flickSlot = slot; this._flick = this._flick === 1 && Math.random() < 0.7 ? 0.15 : 1; }
      flick = settings.calm ? 1 : this._flick;
    }
    this.lightFlicker = flick;
    // the motor draws on the same old wiring as the lamps: they sag a little while it pulls, and the shaft shows
    this._load += ((this.state === 'moving' && !this._remoteCall ? 1 : 0) - this._load) * (1 - Math.exp(-dt * 2.4));
    if (this.state !== 'finale') this.cab.setLightLevel(flick * (1 - 0.34 * this._load));
    this.cab.panel.update(dt, t, 1);
    this.cab.display.update(dt, t);
    // pulse the newly revealed 13
    const b13 = this.cab.panel.buttons['13'];
    if (b13 && !b13.hidden && this.state !== 'finale') b13.ringMat.emissiveIntensity = Math.max(b13.ringMat.emissiveIntensity, (Math.sin(t * 2.5) * 0.5 + 0.5) * 1.6);

    this._outside(dt, t);
  }

  /** What comes in from outside the car: the shaft in the windows during a ride, the light of a floor through the open doors. */
  _outside(dt, t) {
    const f = this.current, L = this.cab.carLight, { shaft } = this, moving = this.state === 'moving' && !this._remoteCall, away = this.state === 'finale';
    if (!moving && !away && (shaft.floor !== f || shaft.ride)) shaft.at(f);
    shaft.quality = this.post?.quality ?? 'high';
    shaft.update(dt, { p: moving ? Math.min(1, this.moveT / this.moveDur) : null, beyond: away, stopped: this.finale?._lightsOff, gone: this.finale?.root.visible, open: this.doorT, leak: f?.world });
    this.traces.update(dt, t, { floor: f, open: moving ? 0 : this.doorT, riding: moving, away, lite: shaft.quality !== 'high' });
    const lit = f?.world && !away ? f.world.spillIntensity * 0.9 : 0;
    L.uOpen.value = lit ? this.doorT * CAB.doorW / 2 : 0;
    L.uSlide.value = this.doorT * (CAB.doorW / 2);
    if (!lit) return;
    L.uViewC.value.set(f.world.spill.r, f.world.spill.g, f.world.spill.b).multiplyScalar(lit);
    L.uViewKey.value.set(...(VIEW_KEY[f.id] ?? VIEW_KEY.L));
    L.uViewPic.value = PICTURES[f.id] ?? -1;
    L.uViewStir.value.set(f.id === '7' ? 1 : 0, f.id === '2' ? 1 : 0, (t * (settings.calm ? 0.35 : 1)) % 1200, VIEW_SUN[f.id] ?? 1);
  }

  /** Portals in `world` that are open, with how open they are (for audio routing). */
  openPortals(world) {
    const list = [];
    for (const p of world.portals) {
      if (!p.isActive()) continue;
      let o = 1;
      if (p === this.cabPortal || (this.current && this.current.landing && p === this.current.landing.portal)) o = this.doorT;
      list.push({ portal: p, openness: o });
    }
    return list;
  }
}
