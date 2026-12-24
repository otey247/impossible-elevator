import * as THREE from 'three';
import { CAB } from '../cab/cab.js';
import { buildLattice, bakeGroup, K } from './lattice.js';
import { skyDome, starField } from '../floors/common.js';
import { Portal } from '../core/portal.js';
import { distanceOnly } from '../core/post.js';
import { elevatorChime, doorMotion, rideSound } from '../core/audio.js';
import { settings } from '../core/settings.js';

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (t) => t * t * (3 - 2 * t);
const _size = new THREE.Vector2();
const C = new THREE.Vector3(0, 0, CAB.D / 2); // centre of the cab floor = centre of self-similarity
const LEVEL_Y = -0.0008; // per-level vertical offset (in that level's units) so floors don't z-fight
// the other elevator: arrives in its own shaft just beyond the unfolded front wall (cab space)
const HERO = { x: -3.3, z: -7.6 };
HERO.rot = Math.atan2(-(0 - HERO.x), -(1.35 - HERO.z)); // its doors face the rider
// The ceiling lamp of the car this building stands in lies flat on the horizon, and shines along the floor like a low sun.
const SUN = new THREE.Vector3(-0.3, 0.2, -1).normalize();
const SUN_COLOR = new THREE.Color(1.0, 0.58, 0.3);
const HAZE = new THREE.Color(0.036, 0.046, 0.085), FOG = 0.0012;

/**
 * Floor 13, the floor that does not exist.
 * 1. glitching ride, blackout, the announcement
 * 2. the doors open onto an infinite recursion of this same cab (recursive stencil portals)
 * 3. the walls unfold flat and reveal the impossible building: a lattice of shafts and cabs
 *    standing on the floor of a cab K times larger, which stands on the floor of another...
 * 4. a Droste zoom out through the self-similar levels, and back
 */
export class Finale {
  constructor({ cabWorld, cab, elevator, player, audio, voice, hud, post, renderer, camera, floors, doors }) {
    Object.assign(this, { cabWorld, cab, elevator, player, audio, voice, hud, post, renderer, camera, floors, doors });
    this.bloomOverride = null;
    this.active = false;
    this.unfold = 0;
    this.zoom = 0; // droste zoom (levels); wraps for rendering
    this.cinematic = false;
    this.shade = new THREE.Color();
    this.waits = [];
    this.time = 0;
    this.shepard = null;
    const dz = new URLSearchParams(location.search).get('zoomAt');
    this._debugZoom = dz != null ? Number(dz) : null;
    this._build();
  }

  _build() {
    const scene = this.cabWorld.scene;
    // fog compiled in from the start (density animated) so no shader recompiles mid-sequence
    scene.fog = new THREE.FogExp2(0x07080b, 0);

    this.root = new THREE.Group();
    this.root.name = 'finale';
    this.root.visible = false;
    scene.add(this.root);

    // night, with the glow of that giant lamp low in the haze
    this.sky = skyDome({
      radius: 5800, top: new THREE.Color(0.005, 0.008, 0.022), horizon: new THREE.Color(0.055, 0.058, 0.105), bottom: new THREE.Color(0.03, 0.03, 0.045), exponent: 0.42,
      sunDir: SUN.clone().setY(0.03).normalize(), sunColor: new THREE.Color(0, 0, 0), haloColor: SUN_COLOR, haloPower: 16, haloStrength: 0.55,
    });
    this.root.add(this.sky);
    const stars = starField({ count: 1800, radius: 5600, size: 1.6, minY: -0.2, twinkle: true });
    this.stars = stars;
    this.root.add(stars);

    // the lattice + baked unfolded cab used for every level beyond our own
    this.lattice = buildLattice({ doors: this.doors, camAzimuth: 0, wedge: 0.42, hero: { x: HERO.x - C.x, z: HERO.z - C.z, rot: HERO.rot } }); // camera pulls back toward +z
    this.cab.setUnfold(1);
    this.proxy = bakeGroup(this.cab.root, { skip: (o) => o.name === 'cctv-led' });
    this.cab.setUnfold(0);
    // giant floors: same terrazzo but finer and darker so the scale reads without visual noise
    const fm = this.cab.mats.floorMat;
    // low-contrast copy: its chips are seen anywhere from sub-pixel to metres wide during the zoom
    const src = fm.map.image, lc = document.createElement('canvas');
    lc.width = src.width; lc.height = src.height;
    const lx = lc.getContext('2d');
    lx.fillStyle = '#1b1b1e'; lx.fillRect(0, 0, lc.width, lc.height);
    lx.globalAlpha = 0.32; lx.drawImage(src, 0, 0);
    const bigMap = fm.map.clone(); bigMap.image = lc; bigMap.repeat.set(44, 50); bigMap.needsUpdate = true;
    const bigFloor = new THREE.MeshPhysicalMaterial({ map: bigMap, color: 0xc8c4c0, roughness: 0.62, specularIntensity: 0.3, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    // polished: how much of the city below shows through depends on how flat you look at it
    this.polish = { value: 0 };
    bigFloor.onBeforeCompile = (sh) => {
      sh.uniforms.uPolish = this.polish;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uPolish;')
        .replace('#include <opaque_fragment>', `diffuseColor.a = 1.0 - uPolish * mix(0.12, 0.8, pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.5));
        #include <opaque_fragment>`);
    };
    let floorGeo = null;
    this.proxy.traverse((o) => { if (o.isMesh && o.material === fm) { o.material = bigFloor; floorGeo = o.geometry; } });

    this.droste = new THREE.Group();
    this.droste.position.copy(C);
    this.root.add(this.droste);
    this.levels = [];
    for (let i = -1; i <= 2; i++) {
      const lvl = new THREE.Group();
      lvl.userData.i = i;
      const content = new THREE.Group();
      content.position.set(-C.x, LEVEL_Y, -C.z);
      lvl.add(content);
      const lat = this.lattice.instance();
      lat.position.copy(C);
      content.add(lat);
      let proxy = null;
      if (i !== 0) { proxy = this.proxy.clone(); content.add(proxy); }
      lvl.userData.content = content;
      lvl.userData.proxy = proxy;
      lvl.userData.casters = lat.userData.casters;
      this.droste.add(lvl);
      this.levels.push(lvl);
    }

    // ---- the building's floor mirrors the building: a doorway onto the same place, just under the terrazzo ----
    {
      const y = LEVEL_Y * K, under = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(C.x, y - 0.012, C.z);
      const shown = () => this.root.visible && !this.cinematic && this.polish.value > 0 && this.post.quality !== 'low' && this.post.quality !== 'light';
      const mirror = new Portal(this.cabWorld, under, CAB.W * K, CAB.D * K, { name: 'city-floor', mirror: true, traversable: false, maxDepth: 1, enabled: shown });
      mirror.link = mirror;
      this.polished = distanceOnly(floorGeo); // haze and contact shading stop at the floor
      this.polished.frustumCulled = false; this.polished.renderOrder = 1;
      this.levels[2].userData.content.add(this.polished);
      this.polishShown = shown;
    }

    // ---- the other elevator: a copy of this very cab that arrives beside you during the reveal ----
    {
      const cab = this.cab;
      cab.setUnfold(0);
      cab.doors.left.visible = cab.doors.right.visible = false;
      const body = bakeGroup(cab.root, { skip: (o) => o.name === 'cctv-led' });
      cab.doors.left.visible = cab.doors.right.visible = true;
      this.hero = new THREE.Group();
      this.hero.name = 'hero-cab';
      this.hero.position.set(HERO.x, 0, HERO.z);
      this.hero.rotation.y = HERO.rot;
      this.heroCab = new THREE.Group();
      this.hero.add(this.heroCab);
      const off = new THREE.Group(); // centre the cab in its shaft, doors toward the rider
      off.position.z = -(CAB.D + 0.1) / 2;
      off.add(body);
      this.heroDoors = [cab.doors.left, cab.doors.right].map((dg) => {
        const d = bakeGroup(dg);
        d.position.copy(dg.position);
        d.userData = { closedX: dg.userData.closedX, openX: dg.userData.openX };
        off.add(d);
        return d;
      });
      // hall indicator on the outside of its door: it mirrors your own display
      const [bezel, screen] = cab.display.group.children;
      const hall = new THREE.Group();
      hall.add(bezel.clone(), screen.clone());
      hall.position.set(0, CAB.doorH + (CAB.H - CAB.doorH) / 2 - 0.02, -0.002);
      hall.rotation.y = Math.PI;
      off.add(hall);
      this.heroCab.add(off);
      this.heroCab.position.y = 40;
      this.heroOff = off;
      this.levels[1].userData.content.add(this.hero);
      this.hero.visible = false;
      this.heroOpen = 0;
    }
    // its interior light lives at the scene root so the light count never changes
    this.heroLight = new THREE.PointLight(0xffd8a8, 0, 5.5, 2);
    scene.add(this.heroLight);

    // lights for the reveal (always present, intensity animated: constant light count = no recompiles)
    this.hemi = new THREE.HemisphereLight(0x8c9ab8, 0x2a2018, 0);
    this.moon = new THREE.DirectionalLight(0xa8b8ff, 0);
    this.moon.position.set(-40, 120, -60);
    this.sun = new THREE.DirectionalLight(SUN_COLOR, 0);
    this.sun.position.copy(C).addScaledVector(SUN, 130);
    this.sun.target.position.copy(C);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(this.post.quality === 'high' ? 2048 : 1024);
    Object.assign(this.sun.shadow.camera, { left: -62, right: 62, top: 42, bottom: -20, near: 20, far: 240 });
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.autoUpdate = false; this.sun.shadow.needsUpdate = true;
    scene.add(this.hemi, this.moon, this.sun, this.sun.target);
    this.cabWorld.invalidate();

    // ---- haze that hangs over the floor: the low sun rakes through the girders ----
    this.haze = {
      far: 95, steps: 26, light: this.sun,
      uniforms: { uTime: { value: 0 }, uLit: { value: 0 }, uSun: { value: SUN }, uSunC: { value: SUN_COLOR.clone().multiplyScalar(2.6) }, uHaze: { value: HAZE.clone().multiplyScalar(1.6) } },
      glsl: /* glsl */`
        uniform float uTime, uLit; uniform vec3 uSun, uSunC, uHaze;
        vec4 volumeAt(vec3 p, vec3 dir) {
          float drift = 0.75 + 0.25 * sin(p.x * 0.21 + uTime * 0.11 + 1.7 * sin(p.z * 0.13 - uTime * 0.07)) * sin(p.z * 0.17 + p.y * 0.3);
          float d = (0.0012 + 0.0075 * exp(-max(p.y, 0.0) / 4.5)) * drift * uLit;
          float ahead = max(dot(dir, uSun), 0.0);
          return vec4((uSunC * sunVisible(p) * (0.07 + 1.9 * pow(ahead, 12.0)) + uHaze) * d, d);
        }`,
    };
  }

  initAudio() {
    const a = this.audio;
    if (!a.ready) return;
    this.bus = a.bed(this.cabWorld, 1);
    this.fx = a.ctx.createGain(); this.fx.gain.value = 1;
    this.rev = a.ctx.createConvolver(); this.rev.buffer = a.impulse(5.5, 2.2, 3000);
    const wet = a.ctx.createGain(); wet.gain.value = 0.55;
    this.fx.connect(this.bus); this.fx.connect(this.rev); this.rev.connect(wet).connect(this.bus);
    this.heroSrc = a.spatial(this.cabWorld, new THREE.Vector3(HERO.x, 40, HERO.z), { refDistance: 3, rolloff: 0.9, gain: 1.3 });
    this.heroRide = rideSound(a, this.heroSrc.node);
  }

  _glitch(v) { this.post.uniforms.uGlitch.value = settings.calm ? 0 : v; }

  /* ---------------- timeline helpers ---------------- */
  wait(s) { return new Promise((r) => this.waits.push({ at: this.time + s, r })); }
  tween(dur, fn) {
    return new Promise((r) => {
      const t0 = this.time;
      this.tweens = this.tweens || [];
      this.tweens.push({ t0, dur, fn, r });
    });
  }

  begin(startAt = null) {
    if (this.active) return;
    this.active = true;
    this.startAt = startAt || new URLSearchParams(location.search).get('finale') || 'ride';
    this.run().catch((e) => { console.error('finale', e); this.skip(); });
  }

  async run() {
    const E = this.elevator, P = this.player;
    const pr = this._portals = window.__app ? window.__app.portals : null;
    E.state = 'finale';
    P.enabled = false; // no button presses during the sequence
    const order = ['ride', 'tunnel', 'unfold', 'zoom'];
    const from = Math.max(0, order.indexOf(this.startAt));
    if (from <= 0) await this._ride();
    if (from <= 1) await this._tunnel(pr);
    if (from <= 2) await this._unfold(); else this._unfoldInstant();
    await this._zoomAndReturn();
  }

  async _ride() {
    const E = this.elevator, a = this.audio, cab = this.cab, P = this.player;

    // ---- 1. the ride goes wrong ----
    cab.display.set({ dir: 1, name: '', glitch: 0 });
    if (a.ready) { E.ride.setSpeed(0.7); E.muzak.setLevel(0.42); }
    this._detune(0, -320, 4.5);
    P.shake = 0.8;
    await this.wait(1.4);
    this.voice.announce('13a', E);
    cab.display.set({ floor: '13' });
    await this.wait(1.6);
    cab.display.set({ glitch: 1 });
    this._glitch(0.25);
    E._flicker(1.2);
    await this.wait(1.3);
    // hard stop + blackout
    if (a.ready) {
      E.ride.setSpeed(0);
      this._boom(0.9);
      this._tapeStop();
    }
    P.shake = 3;
    this._glitch(0.0);
    cab.setLightLevel(0);
    cab.display.set({ mode: 'off' });
    this._lightsOff = true;
    await this.wait(1.3);
    // emergency light + the voice
    this._emergency = 1;
    this.voice.announce('13b', E);
    this._glitch(0.7);
    await this.wait(0.35);
    this._glitch(0.15);
    await this.wait(2.2);
    this._glitch(0);
  }

  async _tunnel(pr) {
    const E = this.elevator, a = this.audio, cab = this.cab;
    // ---- 2. the doors open onto the same cab, forever ----
    this._emergency = 0; this._lightsOff = false;
    cab.setLightLevel(0.85);
    cab.display.set({ mode: 'normal', floor: '13', name: 'THIS FLOOR DOES NOT EXIST', glitch: 0, dir: 0 });
    E.selfPortal.enabled = () => true;
    E.cabPortal.link = E.selfPortal;
    E.cabPortal.maxDepth = 8;
    if (pr) { this._savedDepth = pr.maxDepth; pr.maxDepth = 7; }
    this.cabWorld.scene.fog.density = 0.075;
    this._pad(true);
    await this.tween(3.2, (k) => { E.doorRaw = smooth(k); });
    await this.wait(6.5);
    // slam shut
    if (a.ready) this._boom(0.5);
    await this.tween(0.7, (k) => { E.doorRaw = 1 - k * k; });
    E.doorRaw = 0;
    E.cabPortal.link = null;
    E.cabPortal.maxDepth = 3;
    E.selfPortal.enabled = () => false;
    if (pr) pr.maxDepth = this._savedDepth;
    this.cabWorld.scene.fog.density = 0;
    this._pad(false);
    await this.wait(1.6);
  }

  _unfoldInstant() {
    this.root.visible = true;
    this.levels[0].visible = false; this.levels[1].visible = true; this.levels[2].visible = true; this.levels[3].visible = true;
    this.cabWorld.scene.fog.density = FOG;
    this.cabWorld.scene.fog.color.copy(HAZE);
    this.cab.setUnfold(1);
    this._light(1);
    this.bloomOverride = { strength: 0.6, radius: 0.65, threshold: 1.0 };
    this.hero.visible = true; this.heroCab.position.y = 0; this._setHeroDoors(1); this.heroLit = 1;
  }

  _setHeroDoors(t) {
    this.heroOpen = t;
    for (const d of this.heroDoors) d.position.x = THREE.MathUtils.lerp(d.userData.closedX, d.userData.openX, t);
  }

  /** Another cab, identical to yours, comes down its shaft, stops level with you and opens. */
  async _heroArrive() {
    const a = this.audio;
    this.hero.visible = true;
    this._setHeroDoors(0);
    this.heroLit = 1;
    const y0 = 40;
    this.heroCab.position.y = y0;
    await this.wait(4.0);
    if (a.ready) this.heroRide.setSpeed(1.0);
    await this.tween(8.5, (k) => {
      const e = 1 - Math.pow(1 - k, 2.4);
      this.heroCab.position.y = y0 * (1 - e);
      if (a.ready) this.heroRide.setSpeed(Math.min(1, 2.4 * Math.pow(1 - k, 1.4)));
    });
    this.heroCab.position.y = 0;
    if (a.ready) { this.heroRide.setSpeed(0); this._clang(0.25); }
    await this.wait(0.5);
    if (a.ready) elevatorChime(a, this.heroSrc.node, { gain: 0.4 });
    await this.wait(1.0);
    if (a.ready) doorMotion(a, this.heroSrc.node, { dur: 1.8, gain: 0.5 });
    await this.tween(1.8, (k) => this._setHeroDoors(smooth(k)));
  }

  /** 0: a closed car. 1: the car lies open under the sky of the building. */
  _light(k) {
    this.cab.setBounce(THREE.MathUtils.lerp(1, 0.1, k)); // no walls left to throw light back
    this.hemi.intensity = k * 0.5;
    this.moon.intensity = k * 0.55;
    this.sun.intensity = k * 2.6;
    this.haze.uniforms.uLit.value = k;
    this.cabWorld.grade = { contrast: 1 + k * 0.1, saturation: 1 + k * 0.12, shadows: this.shade.setRGB(1 - k * 0.1, 1 - k * 0.03, 1 + k * 0.12) };
    this.cabWorld.volume = k > 0 ? this.haze : null;
    this.polish.value = k;
  }

  async _unfold() {
    const E = this.elevator, a = this.audio, cab = this.cab, P = this.player;
    // ---- 3. the walls unfold ----
    this.root.visible = true;
    // levels[] holds i = -1, 0, 1, 2. The miniature level -1 only appears in the zoom.
    this.levels[0].visible = false; this.levels[1].visible = true; this.levels[2].visible = true; this.levels[3].visible = true;
    this.cabWorld.scene.fog.density = FOG;
    this.cabWorld.scene.fog.color.copy(HAZE);
    if (a.ready) this._groan();
    P.shake = 0.6;
    const unfoldDur = 11;
    let slammedLids = false, slammedWalls = false;
    this.tween(unfoldDur, (k) => {
      this.unfold = k;
      cab.setUnfold(k);
      if (!slammedLids && k > 0.36) { slammedLids = true; if (a.ready) this._clang(0.5); }
      if (!slammedWalls && k > 0.985) { slammedWalls = true; if (a.ready) { this._boom(1.0); this._swell(); } P.shake = 1.5; }
      this._light(smooth(THREE.MathUtils.clamp((k - 0.1) / 0.6, 0, 1)));
    });
    this._heroArrive();
    await this.wait(4.2);
    this.voice.announce('13c', E);
    await this.wait(unfoldDur - 4.2 + 0.2);
    this.bloomOverride = { strength: 0.6, radius: 0.65, threshold: 1.0 };
    // let the player take it in
    await this.wait(6);
    if (!settings.calm) this.tween(1.4, (k) => { this.polish.value = 1 - k; }); // the camera is about to leave the ground
    await this.wait(1.5);
  }

  async _zoomAndReturn() {
    const E = this.elevator, a = this.audio, cab = this.cab, P = this.player;
    // ---- 4. the Droste zoom ----
    if (settings.calm) return this._stillView();
    const eye = this.camera.matrixWorld.clone();
    P.cinematic = eye.clone();
    this.cinematic = true;
    // move our cab into level 0 so it scales with the structure
    this.levels[1].userData.content.add(cab.root);
    cab.root.position.set(0, 0, 0);
    this.levels[0].visible = true;
    P.lookEnabled = false;
    const top = new THREE.Matrix4();
    const camAt = (z, spin) => {
      // elevated three-quarter view from behind the cab, inside the lattice's clear wedge
      const el = 0.62 + spin * 0.12, dist = 9.5;
      const pos = new THREE.Vector3(Math.sin(spin * 0.25) * dist * Math.cos(el), dist * Math.sin(el), CAB.D / 2 + Math.cos(spin * 0.25) * dist * Math.cos(el));
      const look = C.clone().add(new THREE.Vector3(0, 0.4, -0.6));
      const m = new THREE.Matrix4().lookAt(pos, look, new THREE.Vector3(0, 1, 0));
      m.setPosition(pos);
      return m;
    };
    // a. rise from the eye into the chimney above the cab
    const q0 = new THREE.Quaternion(), p0 = new THREE.Vector3(), s0 = new THREE.Vector3();
    eye.decompose(p0, q0, s0);
    const q1 = new THREE.Quaternion(), p1 = new THREE.Vector3();
    camAt(0, 0).decompose(p1, q1, s0);
    await this.tween(4.0, (k) => {
      const e = ease(k);
      const p = p0.clone().lerp(p1, e);
      p.y += Math.sin(e * Math.PI) * 0.8;
      P.cinematic.compose(p, q0.clone().slerp(q1, e), new THREE.Vector3(1, 1, 1));
    });
    // b. zoom out through the levels
    if (a.ready) this._shepardStart(1);
    this.wait(3.2).then(() => this.voice.announce('13d', E));
    const zoomDur = 22, zoomLevels = 2.0;
    let spin = 0;
    await this.tween(zoomDur, (k) => {
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; // ease in-out
      this.zoom = e * zoomLevels;
      spin = e * 1.6;
      if (this._debugZoom != null) { this.zoom = this._debugZoom; spin = this._debugZoom * 0.8; }
      P.cinematic.copy(camAt(this.zoom, spin));
    });
    await this.wait(1.2);
    // c. dive back in
    if (a.ready) { this._shepardStart(-1); this._whoosh(); }
    await this.tween(6.0, (k) => {
      const e = ease(k);
      this.zoom = zoomLevels * (1 - e);
      P.cinematic.copy(camAt(this.zoom, spin * (1 - e)));
    });
    this.zoom = 0;
    if (a.ready) this._shepardStop();
    // d. back to the eye
    camAt(0, 0).decompose(p1, q1, s0);
    await this.tween(3.2, (k) => {
      const e = ease(k);
      P.cinematic.compose(p1.clone().lerp(p0, e), q1.clone().slerp(q0, e), new THREE.Vector3(1, 1, 1));
    });
    this._leaveZoom();

    // ---- 5. fold back up and return to the lobby ----
    if (a.ready) this._groan(0.6);
    await this.tween(4.5, (k) => {
      const u = 1 - ease(k);
      cab.setUnfold(u);
      this._light(u);
    });
    if (a.ready) this._clang(0.7);
    this._restore();
    await this.wait(1.2);
    this._land();
    if (a.ready) elevatorChime(a, E.speaker.node);
    await this.wait(0.6);
    this.voice.announce('13e', E);
    await this.wait(2.2);
    this._open();
  }

  /** Reduced motion: the same view of the building from outside, without the camera travelling through it. */
  async _stillView() {
    const { elevator: E, cab, player: P, hud } = this;
    const eye = this.camera.matrixWorld.clone();
    const cut = async (fn) => { hud.curtain.classList.add('on'); await this.wait(0.5); fn(); hud.curtain.classList.remove('on'); };
    await cut(() => {
      this.cinematic = true;
      this.levels[1].userData.content.add(cab.root);
      this.levels[0].visible = true;
      P.lookEnabled = false;
      this.zoom = 0.5;
      const pos = new THREE.Vector3(0, 9.5 * Math.sin(0.62), CAB.D / 2 + 9.5 * Math.cos(0.62));
      P.cinematic = new THREE.Matrix4().lookAt(pos, C.clone().add(new THREE.Vector3(0, 0.4, -0.6)), new THREE.Vector3(0, 1, 0)).setPosition(pos);
    });
    await this.wait(1.5);
    this.voice.announce('13d', E);
    await this.wait(8);
    await cut(() => { P.cinematic = eye; this._restore(); });
    await this.wait(1.2);
    this._land();
    if (this.audio.ready) elevatorChime(this.audio, E.speaker.node);
    this.voice.announce('13e', E);
    await this.wait(2.8);
    this._open();
  }

  /** Put the cab back at the scene root after the zoom. */
  _leaveZoom() {
    const { cab, player: P } = this;
    this.cabWorld.scene.add(cab.root);
    cab.root.position.set(0, 0, 0);
    cab.root.scale.set(1, 1, 1);
    this.zoom = 0;
    this.cinematic = false;
    P.cinematic = null;
    P.lookEnabled = true;
    cab.setLightLevel(0.85);
    this.levels[0].visible = false;
    this._showCab(true);
    cab.lights.key.distance = 6; cab.lights.fill.distance = 5;
  }

  /** Undo everything the sequence changed. Safe to call from any point in it. */
  _restore() {
    const { elevator: E, cab, cabWorld, post } = this;
    this._leaveZoom();
    this.unfold = 0;
    cab.setUnfold(0);
    this.root.visible = false;
    if (this.hero) { this.hero.visible = false; this.heroLight.intensity = 0; }
    this._light(0);
    cabWorld.scene.fog.density = 0;
    this.bloomOverride = null;
    E.selfPortal.enabled = () => false;
    E.cabPortal.maxDepth = 3;
    if (this._portals && this._savedDepth) this._portals.maxDepth = this._savedDepth;
    this._emergency = 0; this._lightsOff = false;
    cab.lights.fill.color.set(0xffe2c0);
    cab.setLightLevel(1);
    post.uniforms.uGlitch.value = 0;
    post.uniforms.uTint.value.setRGB(1, 1, 1);
    this.player.shake = 0;
    if (this.audio.ready) {
      E.ride.setSpeed(0);
      this.heroRide.setSpeed(0);
      this._pad(false);
      this._shepardStop();
    }
  }

  /** Back at the lobby, doors still closed. */
  _land() {
    const { elevator: E, player: P } = this;
    const lobby = E.byId.get('L') || this.floors[0];
    E.doorRaw = 0;
    E.linkTo(lobby);
    E.target = lobby;
    E.cab.display.set({ floor: lobby.label, name: lobby.name.toUpperCase(), dir: 0, glitch: 0, mode: 'normal' });
    E.cab.panel.setLit('13', false);
    this.active = false;
    P.enabled = true; P.moveEnabled = true; P.extraOffset.y = 0;
    this._detune(this._det || 0, 0, 1.5);
    if (this.audio.ready) E.muzak.setLevel(0.42, 2);
  }

  _open() {
    const E = this.elevator;
    E.state = 'closed';
    E.openDoors();
    E.visit('13');
    const left = E.directory().filter((f) => !f.visited).length;
    this.hud.toast(left ? `You found floor 13. ${left} ${left === 1 ? 'floor' : 'floors'} left to visit.` : 'You found floor 13. You have now visited every floor.', 9000);
  }

  /** Leave the sequence early. Pending waits and tweens are dropped, so the timeline never resumes. */
  skip() {
    if (!this.active) return;
    this.waits.length = 0;
    this.tweens = [];
    this.voice.stop();
    this._restore();
    this._land();
    this._open();
  }

  /** Hide or show our cab's geometry; its lights stay in the scene so no shader ever recompiles. */
  _showCab(on) {
    const lightsGroup = this.cab.lights.key.parent;
    for (const c of this.cab.root.children) if (c !== lightsGroup) c.visible = on;
  }

  /* ---------------- per frame ---------------- */
  update(dt, t) {
    this.time += dt;
    for (let i = this.waits.length - 1; i >= 0; i--) if (this.time >= this.waits[i].at) { const w = this.waits[i]; this.waits.splice(i, 1); w.r(); }
    if (this.tweens) {
      for (let i = this.tweens.length - 1; i >= 0; i--) {
        const tw = this.tweens[i];
        const k = Math.min(1, (this.time - tw.t0) / tw.dur);
        tw.fn(k);
        if (k >= 1) { this.tweens.splice(i, 1); tw.r(); }
      }
    }
    if (!this.active) return;
    const cab = this.cab;
    // emergency strobe
    if (this._emergency) {
      const pulse = settings.calm ? 0.5 : 0.5 + 0.5 * Math.sin(t * 5);
      cab.lights.fill.color.setRGB(1, 0.08, 0.04);
      cab.lights.fill.intensity = 0.25 + pulse * 0.5;
      this.post.uniforms.uTint.value.setRGB(1, 0.75, 0.72);
    } else if (cab.lights.fill.color.g < 0.5) {
      cab.lights.fill.color.set(0xffe2c0);
      this.post.uniforms.uTint.value.setRGB(1, 1, 1);
    }
    if (this._lightsOff && !this._emergency) cab.setLightLevel(0);

    if (this.root.visible) {
      this.lattice.update(t);
      this.haze.uniforms.uTime.value = t;
      this.lattice.glow.uHeight.value = this.renderer.getDrawingBufferSize(_size).y;
      this.lattice.glow.uFog.value = this.cabWorld.scene.fog.density;
      this.polished.visible = this.polishShown();
      this.sun.shadow.needsUpdate = true;
      // droste: level i drawn at scale K^(i - frac(zoom)), level index shifts by floor(zoom)
      const f = this.zoom - Math.floor(this.zoom);
      for (const lvl of this.levels) {
        const i = lvl.userData.i;
        const s = Math.pow(K, i - f);
        lvl.scale.setScalar(s);
        for (const o of lvl.userData.casters) o.castShadow = s > 0.05 && s < 20;
      }
      // our real cab lives in level 0: after a wrap it must reappear one level down
      const wraps = Math.floor(this.zoom);
      const lv0 = this.levels[1];
      if (this.cinematic) {
        // when zoomed past a whole level, level 0 now represents the next level up: show a proxy there
        const real = wraps === 0;
        this._showCab(real);
        if (!lv0.userData.proxy) { lv0.userData.proxy = this.proxy.clone(); lv0.userData.content.add(lv0.userData.proxy); }
        lv0.userData.proxy.visible = !real;
      } else {
        this._showCab(true);
        if (lv0.userData.proxy) lv0.userData.proxy.visible = false;
      }
      // the other elevator lives in level 0 too; its light follows it and scales with the level
      const s0 = lv0.scale.x;
      const heroShown = this.hero.visible && (!this.cinematic || wraps === 0);
      this.heroCab.visible = heroShown;
      this.heroOff.updateMatrixWorld(true);
      this.heroLight.position.set(0, CAB.H - 0.3, CAB.D * 0.55).applyMatrix4(this.heroOff.matrixWorld);
      this.heroLight.distance = 5.5 * s0;
      this.heroLight.intensity = heroShown ? 4.0 * this.heroLit * s0 * s0 : 0;
      // our own cab's lights shrink with it, so they never flood the giant floor
      const L = cab.lights, lvl = 0.85;
      if (this.cinematic) {
        L.key.distance = 6 * s0; L.fill.distance = 5 * s0;
        L.key.intensity = 2.2 * lvl * s0 * s0 * (wraps === 0 ? 1 : 0); L.fill.intensity = 1.1 * lvl * s0 * s0 * (wraps === 0 ? 1 : 0);
      }
      if (this.heroSrc) {
        const hp = new THREE.Vector3(0, 1.2, 0).applyMatrix4(this.heroOff.matrixWorld);
        this.heroSrc.setPosition(hp);
      }
    } else if (this.heroLight.intensity) this.heroLight.intensity = 0;
    if (this.shepard) this._shepardTick(dt);
  }

  /* ---------------- sound design ---------------- */
  _detune(from, to, dur) {
    this._det = to;
    const E = this.elevator;
    if (!E.muzak) return;
    const t0 = this.time;
    this.tweens = this.tweens || [];
    this.tweens.push({ t0, dur, fn: (k) => E.muzak.setDetune(from + (to - from) * k), r: () => {} });
  }

  _tapeStop() {
    const E = this.elevator;
    this._detune(-320, -2400, 1.3);
    E.muzak.setLevel(0, 0.5);
  }

  _boom(g = 1) {
    const a = this.audio, d = this.fx, t = a.now;
    a.chirp(d, { time: t, f0: 70, f1: 28, dur: 1.6, gain: 0.9 * g, type: 'sine' });
    a.burst(d, { time: t, dur: 1.2, freq: 180, Q: 0.7, type: 'lowpass', gain: 1.2 * g, noise: 'brown' });
    a.burst(d, { time: t, dur: 0.25, freq: 1800, Q: 0.8, gain: 0.25 * g });
    for (let i = 0; i < 4; i++) a.bell(d, { time: t + 0.05 + i * 0.07, freq: 300 + Math.random() * 900, dur: 1.4, gain: 0.04 * g, partials: [[1, 1], [2.3, 0.6], [4.1, 0.3]] });
  }

  _clang(g = 1) {
    const a = this.audio, d = this.fx, t = a.now;
    a.burst(d, { time: t, dur: 0.6, freq: 260, Q: 0.8, type: 'lowpass', gain: 0.9 * g, noise: 'brown' });
    a.bell(d, { time: t, freq: 180, dur: 3.5, gain: 0.12 * g, partials: [[1, 1], [2.76, 0.5], [5.4, 0.3], [8.9, 0.15], [11.3, 0.1]] });
  }

  _groan(g = 1) {
    const a = this.audio, ctx = a.ctx, d = this.fx, t = a.now;
    // stressed metal: detuned saws through a sweeping resonant band
    const out = ctx.createGain(); out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.16 * g, t + 1.5);
    out.gain.linearRampToValueAtTime(0.1 * g, t + 8);
    out.gain.linearRampToValueAtTime(0, t + 11);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 9;
    bp.frequency.setValueAtTime(140, t);
    bp.frequency.exponentialRampToValueAtTime(620, t + 5);
    bp.frequency.exponentialRampToValueAtTime(220, t + 11);
    bp.connect(out).connect(d);
    for (const f of [41, 43.3, 61.7]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.3 + Math.random() * 0.5;
      const lg = ctx.createGain(); lg.gain.value = f * 0.04;
      lfo.connect(lg).connect(o.frequency);
      o.connect(bp); o.start(t); o.stop(t + 11.5); lfo.start(t); lfo.stop(t + 11.5);
    }
    // bolts popping
    for (let i = 0; i < 14; i++) {
      const tt = t + 0.4 + Math.random() * 9;
      a.bell(d, { time: tt, freq: 1800 + Math.random() * 2600, dur: 0.6, gain: 0.05 * g, partials: [[1, 1], [2.4, 0.5]] });
      a.burst(d, { time: tt, dur: 0.05, freq: 3000, Q: 2, gain: 0.12 * g });
    }
  }

  _pad(on) {
    const a = this.audio;
    if (!a.ready) return;
    if (on) {
      const ctx = a.ctx, t = a.now;
      const out = ctx.createGain(); out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.09, t + 3);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
      lp.connect(out).connect(this.fx);
      const oscs = [];
      for (const n of [57, 64, 69, 71, 76, 83]) { // shimmering A add9 cluster
        for (const det of [-6, 6]) {
          const o = ctx.createOscillator(); o.type = 'triangle';
          o.frequency.value = 440 * Math.pow(2, (n - 69) / 12); o.detune.value = det;
          o.connect(lp); o.start(t); oscs.push(o);
        }
      }
      this._padNodes = { out, oscs };
    } else if (this._padNodes) {
      const { out, oscs } = this._padNodes, t = a.now;
      out.gain.setTargetAtTime(0, t, 0.08);
      oscs.forEach((o) => o.stop(t + 1));
      this._padNodes = null;
    }
  }

  _swell() {
    const a = this.audio, ctx = a.ctx, t = a.now;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.16, t + 4);
    out.gain.setValueAtTime(0.16, t + 26);
    out.gain.linearRampToValueAtTime(0, t + 40);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(3800, t + 9);
    lp.connect(out).connect(this.fx);
    // F lydian: F C E G A (+ low F)
    for (const n of [29, 41, 48, 52, 55, 57, 60, 64, 67, 72]) {
      for (const det of [-9, 0, 9]) {
        const o = ctx.createOscillator(); o.type = n < 45 ? 'sine' : 'sawtooth';
        o.frequency.value = 440 * Math.pow(2, (n - 69) / 12); o.detune.value = det;
        const g = ctx.createGain(); g.gain.value = n < 45 ? 0.5 : 0.06;
        o.connect(g).connect(lp); o.start(t); o.stop(t + 41);
      }
    }
  }

  _whoosh() {
    const a = this.audio, t = a.now;
    a.burst(this.fx, { time: t, dur: 5.5, freq: 300, Q: 1.5, type: 'bandpass', gain: 0.35, attack: 4.2, noise: 'pink', sweepTo: 3500 });
  }

  /* Shepard-Risset glissando: an endlessly rising (or falling) tone for the endless zoom. */
  _shepardStart(dir) {
    const a = this.audio, ctx = a.ctx;
    this._shepardStop();
    const out = ctx.createGain(); out.gain.value = 0; out.connect(this.fx);
    out.gain.setTargetAtTime(0.12, a.now, 1.0);
    const N = 8, base = 32;
    const voices = [];
    for (let i = 0; i < N; i++) {
      const o = ctx.createOscillator(); o.type = 'sine';
      const g = ctx.createGain(); g.gain.value = 0;
      o.connect(g).connect(out); o.start();
      voices.push({ o, g });
    }
    this.shepard = { out, voices, N, base, phase: 0, dir, rate: 0.16 };
  }

  _shepardTick(dt) {
    const s = this.shepard, t = this.audio.now;
    s.phase = (s.phase + s.dir * s.rate * dt + s.N) % 1;
    for (let i = 0; i < s.N; i++) {
      const pos = (i + s.phase) / s.N; // 0..1 across the octaves
      const f = s.base * Math.pow(2, pos * s.N);
      const amp = Math.exp(-Math.pow((pos - 0.5) * 4.2, 2));
      s.voices[i].o.frequency.setTargetAtTime(f, t, 0.02);
      s.voices[i].g.gain.setTargetAtTime(amp * 0.25, t, 0.02);
    }
  }

  _shepardStop() {
    if (!this.shepard) return;
    const s = this.shepard, t = this.audio.now;
    s.out.gain.setTargetAtTime(0, t, 0.6);
    s.voices.forEach((v) => v.o.stop(t + 3));
    this.shepard = null;
  }
}
