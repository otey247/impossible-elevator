import * as THREE from 'three';
import { Portal, linkPortals } from '../core/portal.js';
import { CAB, BUTTON_LAYOUT } from './cab.js';
import { elevatorChime, doorMotion, rideSound, Muzak } from '../core/audio.js';

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const DOOR_TIME = 1.7;

/**
 * Elevator state machine: buttons, doors (car + landing), the ride, announcements and
 * which floor the cab's door portal currently opens onto.
 */
export class Elevator {
  constructor({ cabWorld, cab, floors, audio, voice, hud, player, onArrive }) {
    this.cabWorld = cabWorld;
    this.cab = cab;
    this.floors = floors; // array of floor descriptors with .world and .landing
    this.byId = new Map(floors.map((f) => [f.id, f]));
    this.audio = audio;
    this.voice = voice;
    this.hud = hud;
    this.player = player;
    this.onArrive = onArrive;
    this.current = this.byId.get('L') || floors[0];
    this.target = null;
    this.state = 'closed'; // closed | opening | open | closing | moving | finale
    this.doorT = 0; // eased 0..1
    this.doorRaw = 0;
    this.doorDir = 0;
    this.moveT = 0;
    this.moveDur = 0;
    this.visited = new Set();
    this.thirteenRevealed = false;
    this.lightFlicker = 1;
    this.queueOpen = false;
    this.finale = null; // set by main
    this.speed = 0;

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
      let label = id;
      if (floor) label = `${floor.label === 'L' ? 'Lobby' : 'Floor ' + floor.label} · ${floor.name}`;
      if (id === 'OPEN') label = 'Open doors';
      if (id === 'CLOSE') label = 'Close doors';
      if (id === 'ALARM') label = 'Alarm';
      if (id === 'PHONE') label = 'Emergency phone';
      if (id === '13') label = 'Floor 13';
      this.cabWorld.addInteractable(b.hit, {
        label,
        enabled: () => !b.hidden && this.state !== 'finale',
        hover: (on) => { b.hover = on; },
        onPress: () => this.press(id),
      });
    }
    // 13 starts hidden: a blank plate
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
      this.hud.toast('A new button has appeared on the panel.');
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
    if (id === '13') { this.requestFloor({ id: '13', label: '13', level: 13, name: 'Does Not Exist', anomaly: true }); return; }
    const f = this.byId.get(id);
    if (f) this.requestFloor(f);
  }

  requestFloor(f) {
    if (this.state === 'moving' || this.state === 'finale') return;
    if (f === this.current && !f.anomaly) {
      this.openDoors();
      return;
    }
    // only ride if the player is inside the cab
    if (this.player.world !== this.cabWorld) return;
    for (const id of Object.keys(this.cab.panel.buttons)) this.cab.panel.setLit(id, false);
    this.cab.panel.setLit(f.id, true);
    this.target = f;
    if (this.state === 'closed') this._depart();
    else this.closeDoors(() => this._depart());
  }

  /** Called from a landing's call button while the player stands on that floor. */
  call(floor) {
    floor.landing.pressCall();
    if (this.audio.ready) this.audio.click(floor.world.audio.input);
    if (this.state === 'finale' || this.state === 'moving') return;
    if (this.current === floor) { this.openDoors(); return; }
    // the cab travels here unseen
    floor.landing.setLantern(0.4);
    const go = () => {
      this.state = 'moving';
      this.moveT = 0; this.moveDur = 2.4; this.target = floor; this._remoteCall = true;
      this.linkTo(floor);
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
    if (f.anomaly) { this.state = 'finale'; this.finale.begin(); return; }
    const dist = Math.abs((f.level ?? 0) - (this.current.level ?? 0));
    this.moveDur = THREE.MathUtils.clamp(2.6 + dist * 0.11, 3.0, 7.0);
    this.moveT = 0;
    this.state = 'moving';
    this._from = this.current;
    this._remoteCall = false;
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
      this.visited.add(f.id);
      this.after(0.45, () => this.voice.announce(f.voice || f.id, this));
      this.hud.floorCard(f);
    }
    this._remoteCall = false;
    this.after(0.9, () => {
      this.cab.panel.setLit(f.id, false);
      this.openDoors();
      if (this.onArrive) this.onArrive(f);
    });
    this.after(6, () => f.landing && f.landing.setLantern(0));
    // reveal the floor that does not exist
    const distinct = [...this.visited].filter((id) => id !== 'L').length;
    if (!this.thirteenRevealed && distinct >= 3) this.after(9, () => this._setThirteenVisible(true, true));
  }

  revealThirteen() { if (!this.thirteenRevealed) this._setThirteenVisible(true, true); }

  _flicker(dur) { this._flickerT = dur; }

  _alarm() {
    const a = this.audio;
    if (!a.ready) return;
    const t = a.now;
    for (let i = 0; i < 10; i++) a.bell(this.speaker.node, { time: t + i * 0.09, freq: 2200, dur: 0.12, gain: 0.12, partials: [[1, 1], [2.4, 0.4]] });
    this.hud.toast('The alarm rings. Nobody comes.');
  }

  _phone() {
    const a = this.audio;
    if (!a.ready) return;
    const t = a.now;
    for (let r = 0; r < 2; r++) {
      const o = a.ctx.createOscillator(); o.frequency.value = 425;
      const g = a.ctx.createGain(); g.gain.setValueAtTime(0, t + r * 1.5); g.gain.linearRampToValueAtTime(0.06, t + r * 1.5 + 0.02);
      g.gain.setValueAtTime(0.06, t + r * 1.5 + 0.9); g.gain.linearRampToValueAtTime(0, t + r * 1.5 + 0.95);
      o.connect(g).connect(this.speaker.node); o.start(t + r * 1.5); o.stop(t + r * 1.5 + 1);
    }
    this.after(3.1, () => this.voice.announce('phone', this));
  }

  /** Run fn after `sec` seconds of simulation time (pauses, time scale and tests stay in sync). */
  after(sec, fn) { (this._timers ||= []).push({ at: (this._simT || 0) + sec, fn }); }

  /* ---------------- per frame ---------------- */
  update(dt, t) {
    this._simT = (this._simT || 0) + dt;
    if (this._timers && this._timers.length) {
      const due = this._timers.filter((x) => x.at <= this._simT);
      if (due.length) { this._timers = this._timers.filter((x) => x.at > this._simT); due.forEach((x) => x.fn()); }
    }
    // doors
    if (this.state === 'opening' || this.state === 'closing') {
      // never close on the player standing in the doorway
      if (this.state === 'closing' && this.player.world === this.cabWorld && this.player.pos.z < CAB.front + 0.3 && Math.abs(this.player.pos.x) < CAB.doorW / 2 + 0.1) {
        this.state = 'opening'; this.doorDir = 1;
      }
      if (this.state === 'closing' && this.player.world !== this.cabWorld) { this.state = 'opening'; this.doorDir = 1; }
      this.doorRaw = THREE.MathUtils.clamp(this.doorRaw + this.doorDir * dt / DOOR_TIME, 0, 1);
      if (this.doorRaw >= 1 && this.doorDir > 0) this.state = 'open';
      if (this.doorRaw <= 0 && this.doorDir < 0) {
        this.state = 'closed';
        const cb = this._afterClose; this._afterClose = null;
        if (cb) cb();
      }
    }
    this.doorT = ease(this.doorRaw);
    this.cab.setDoors(this.doorT);
    for (const f of this.floors) {
      if (!f.landing) continue;
      f.landing.setDoors(f === this.current ? this.doorT : 0);
      f.landing.update(dt);
    }

    // ride
    if (this.state === 'moving') {
      this.moveT += dt;
      const p = this.moveT / this.moveDur;
      // speed profile: accelerate, cruise, decelerate
      const sp = Math.min(1, p / 0.22, (1 - p) / 0.25);
      this.speed = Math.max(0, sp);
      if (this.audio.ready && !this._remoteCall) this.ride.setSpeed(this.speed);
      if (!this._remoteCall) {
        this.player.extraOffset.y = Math.sin(this.moveT * 31) * 0.0018 * this.speed + (p < 0.22 ? -0.012 * Math.sin(p / 0.22 * Math.PI) : 0) + (p > 0.75 ? 0.01 * Math.sin((p - 0.75) / 0.25 * Math.PI) : 0);
        // tick the indicator through intermediate floors
        const a = this._from.level ?? 0, b = this.target.level ?? 0;
        const lvl = Math.round(a + (b - a) * THREE.MathUtils.smoothstep(p, 0.1, 0.9));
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
      this._flickerT -= dt;
      flick = Math.random() < 0.35 ? 0.15 : 1;
    }
    this.lightFlicker = flick;
    if (this.state !== 'finale') this.cab.setLightLevel(flick);
    this.cab.panel.update(dt, t, 1);
    this.cab.display.update(dt, t);
    // pulse the newly revealed 13
    const b13 = this.cab.panel.buttons['13'];
    if (b13 && !b13.hidden && this.state !== 'finale') b13.ringMat.emissiveIntensity = Math.max(b13.ringMat.emissiveIntensity, (Math.sin(t * 2.5) * 0.5 + 0.5) * 1.6);

    // spill light from the floor beyond
    const f = this.current;
    const sp = this.cab.lights.spill;
    if (f && f.world && this.state !== 'finale') {
      sp.color.copy(f.world.spill);
      sp.intensity = this.doorT * 2.2 * f.world.spillIntensity;
    } else sp.intensity = 0;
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
