import * as THREE from 'three';
import { mulberry32 } from '../core/noise.js';
import { settings } from '../core/settings.js';
import { canvas, toTexture } from './textures.js';
import { CAB } from './cab.js';

/**
 * Whatever floors let loose in the car: leaves and needles blow in from the forest, flakes from the ice, a page sails in
 * from the library, and where nothing weighs anything the dust, a few drops and somebody's screws rise off the floor.
 * One instanced mesh holds all the small flat things; the others are drawn only while there are any.
 */

const LEAF = 0, NEEDLE = 1, FLAKE = 2, DUST = 3;
const OUT = 0, FLYING = 1, LYING = 2, GOING = 3; // what a thing is doing
const HX = CAB.W / 2 - 0.03, Z0 = CAB.front + 0.02, Z1 = CAB.D - 0.06, TOP = CAB.H - 0.06;
const COLORS = {
  [LEAF]: [0xa87a38, 0xb8934a, 0x7f7c3a, 0x945a30, 0x86643a], [NEEDLE]: [0x6b4420, 0x4d5a24, 0x7d5a2c], [FLAKE]: [0xf2f6ff], [DUST]: [0xb9a88c],
};
const FALL = [0.62, 1.15, 0.42, 0.03], GRIP = [2.6, 5, 5, 4]; // how fast each sinks, and how closely it follows the air (per second)

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color(), _f = new THREE.Vector3();
const NONE = new THREE.Matrix4().makeScale(0, 0, 0);

/** A leaf one unit long: folded a little at the midrib, curled at the tip. Very small or very narrow it does for the rest. */
function leafGeometry() {
  const n = 7, at = [], idx = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), w = 0.30 * Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.96) ** 0.8) + 0.008, y = 0.16 * t * t - 0.05 * Math.sin(t * 5);
    at.push(-w, y + w * 0.35, t - 0.5, 0, y, t - 0.5, w, y + w * 0.35, t - 0.5);
    if (i) for (const c of [0, 1]) { const a = (i - 1) * 3 + c, b = i * 3 + c; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** A wood screw, point down, 34 mm. */
function screwGeometry() {
  const pts = [[0, -0.011], [0.0008, -0.009]];
  for (let i = 0; i < 7; i++) { const y = -0.009 + i * 0.0018, r = 0.0011 + i * 0.00006; pts.push([r, y], [r + 0.0007, y + 0.0009]); }
  pts.push([0.0016, 0.0045], [0.0016, 0.007], [0.0042, 0.0098], [0.0042, 0.0106], [0, 0.0112]);
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x * 1.5, y * 1.5)), 12);
}

/** A page of somebody's book: set in short lines, foxed at the edges. */
function pageTexture() {
  const W = 256, H = 372, c = canvas(W, H), x = c.getContext('2d'), r = mulberry32(2113);
  x.fillStyle = '#efe4c8'; x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(W / 2, H / 2, 90, W / 2, H / 2, 240); g.addColorStop(0, 'rgba(160,110,50,0)'); g.addColorStop(1, 'rgba(140,92,40,0.55)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(130,80,34,${0.05 + r() * 0.12})`; x.beginPath(); x.arc(r() * W, r() * H, 1 + r() * 4, 0, 6.3); x.fill(); }
  x.fillStyle = '#2c241a'; x.textAlign = 'center'; x.font = 'italic 13px Georgia, "Times New Roman", serif'; x.fillText('The Unwritten Floors', W / 2, 32);
  const words = 'The lift had been going up for so long that nobody inside it could remember the ground. It was an old lift, and polite, and it stopped wherever it was asked to stop, even at the floors that had not been built yet. On one of them someone had left a book open. She read a page while the doors held for her, and found that it was about a lift which had been going up for so long that nobody inside it could remember the ground, and she shut the book at once, but by then a page had already come loose and gone in ahead of her.'.split(' ');
  x.textAlign = 'left'; x.font = '12.5px Georgia, "Times New Roman", serif';
  let line = '', y = 60; const left = 30, wide = W - 60;
  for (const w of [...words, '']) { const next = line ? `${line} ${w}` : w; if (w && x.measureText(next).width < wide) { line = next; continue; } x.fillText(line, left, y); y += 17.2; line = w; }
  x.textAlign = 'center'; x.font = '12px Georgia, "Times New Roman", serif'; x.fillText('1313', W / 2, H - 20);
  return toTexture(c);
}

export class Loose {
  /** splash(x, z, r): called where a drop of water hits the floor. */
  constructor({ world, player, splash }) {
    this.player = player; this.splash = splash; this.rand = mulberry32(4407);
    const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide, ...o });
    this.count = 130;
    const small = new THREE.InstancedMesh(leafGeometry(), std({ roughness: 0.62 }), this.count);
    const screws = new THREE.InstancedMesh(screwGeometry(), new THREE.MeshStandardMaterial({ color: 0xc9a86a, metalness: 1, roughness: 0.34 }), 5);
    const drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 3), this._water(), 14);
    const page = new THREE.Mesh(new THREE.PlaneGeometry(0.142, 0.206, 6, 9), std({ map: pageTexture(), color: 0xc4b9a4, roughness: 0.86 }));
    this.meshes = { small, screws, drops, page };
    for (const m of Object.values(this.meshes)) { m.frustumCulled = false; m.visible = false; m.receiveShadow = true; m.matrixAutoUpdate = false; if (m.isInstancedMesh) for (let i = 0; i < m.count; i++) m.setMatrixAt(i, NONE); }
    for (let i = 0; i < this.count; i++) small.setColorAt(i, _c.set(0xffffff));
    drops.renderOrder = 6; // after the mirror's glass
    const shade = this.shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this._soft(), 72);
    shade.frustumCulled = false; shade.visible = false; shade.matrixAutoUpdate = false; shade.renderOrder = 5; shade.count = 0; shade.setColorAt(0, _c.set(0)); // (makes room for the colours)
    world.add(small, screws, drops, page, shade);
    this.materials = [small, screws, page, drops].map((m) => m.material);
    const thing = () => ({ state: OUT, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), size: 1, age: 0, end: 0, seed: 0, kind: 0 });
    this.bits = Array.from({ length: this.count }, thing);
    this.screws = Array.from({ length: 5 }, thing);
    this.drops = Array.from({ length: 14 }, thing);
    this.page = { ...thing(), rest: page.geometry.attributes.position.array.slice() };
    this.none = 0; // 0 weight as usual, 1 none
    this.debt = 0; this.gust = 0; this.wasOpen = false; this.afloat = false;
  }

  get any() { return Object.values(this.meshes).some((m) => m.visible); }

  /** Clear water. A drop is a lens: the bright side of the room shows in it upside down, and its rim is dark. */
  _water() {
    const m = new THREE.MeshStandardMaterial({ color: 0x0a0c0e, roughness: 0.04, transparent: true, depthWrite: false });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', /* glsl */`
        vec3 look = normalize(vViewPosition), wn = transformDirectionByInverseViewMatrix(normal, viewMatrix); float face = abs(dot(normal, look)), rim = 1.0 - face;
        float under = smoothstep(0.15, -0.75, wn.y + 0.25 * rim); // the lamps and the sky, gathered at the bottom
        outgoingLight += (vec3(0.34, 0.24, 0.14) + uViewC * 0.30) * under * smoothstep(0.98, 0.70, rim) + uViewC * 0.10 * face;
        diffuseColor.a = clamp(0.16 + 0.55 * smoothstep(0.35, 0.95, rim) + 0.8 * under + dot(outgoingLight, vec3(0.4)), 0.0, 0.96);
        #include <opaque_fragment>`);
    };
    return m;
  }

  /** Soft dark spots, so that things lie on the floor or hang over it. The colour of an instance is how dark it is. */
  _soft() {
    const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = uv * 2.0 - 1.0;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot;')
        .replace('#include <color_fragment>', 'float d = max(1.0 - dot(vSpot, vSpot), 0.0); diffuseColor = vec4(vec3(0.008, 0.005, 0.003), vColor.r * d * d);');
    };
    return m;
  }

  _shadow(p, w, l, turn, dark) {
    const s = this.shade, high = Math.max(0, p.y - 0.004), k = dark * Math.exp(-high * 3.2), grow = 1 + high * 2.2; if (k < 0.03 || s.count >= 72 || p.z < CAB.front) return;
    s.setMatrixAt(s.count, _m.compose(_p.set(p.x, 0.0046 + s.count * 0.000012, p.z), _q.setFromEuler(_e.set(0, turn, 0)), _s.set(w * grow, 1, l * grow))); s.setColorAt(s.count++, _c.setRGB(k, k, k));
  }

  _shadows() {
    const s = this.shade; s.count = 0;
    for (const b of this.bits) if (b.state !== OUT && b.kind < FLAKE) this._shadow(b.p, b.size * (b.kind === LEAF ? 0.95 : 0.22), b.size * 1.35, b.r.y, b.kind === LEAF ? 0.85 : 0.6);
    for (const b of this.screws) if (b.state !== OUT) this._shadow(b.p, 0.026, 0.048, b.state === LYING ? b.r.z : 0, 0.8);
    for (const b of this.drops) if (b.state !== OUT) this._shadow(b.p, b.size * 3, b.size * 3, 0, 0.5);
    if (this.page.state !== OUT) this._shadow(this.page.p, 0.20, 0.27, this.page.turn, 0.75);
    s.visible = s.count > 0; if (!s.count) return;
    s.instanceMatrix.needsUpdate = true; s.instanceColor.needsUpdate = true;
  }

  clear() {
    this.shade.visible = false;
    for (const list of [this.bits, this.screws, this.drops, [this.page]]) for (const b of list) b.state = OUT;
    for (const m of Object.values(this.meshes)) { m.visible = false; if (m.isInstancedMesh) { for (let i = 0; i < m.count; i++) m.setMatrixAt(i, NONE); m.instanceMatrix.needsUpdate = true; } }
    this.none = 0;
  }

  /** Whether the visitor could see something at p. */
  _seen(p) {
    const cam = this.player.camera; if (this.player.world.scene !== this.meshes.small.parent) return true;
    cam.getWorldDirection(_f); _p.subVectors(p, cam.position); const d = _p.length() || 1;
    return _p.dot(_f) / d > 0.45;
  }

  /** lite: fewer of them, for phones. */
  update(dt, t, { id, open, riding, lite }) {
    const calm = settings.calm, wide = open > 0.3, r = this.rand;
    if (wide && !this.wasOpen) { // the doors have just parted: a breath of the floor beyond comes in
      this.gust = 1; this.debt = 0;
      if (id === '21' && this.page.state === OUT) this._page();
      for (const list of [this.bits, this.screws, [this.page]]) for (const b of list) if (b.state === LYING && b.from !== id) b.end = Math.min(b.end, b.age + 1.5 + r() * 9);
      if (id === '12') this._float();
    }
    this.wasOpen = wide;
    this.gust *= Math.exp(-dt / 1.6);
    const afloat = id === '12' && wide ? 1 : 0; this.afloat = !!afloat;
    this.none += (afloat - this.none) * (1 - Math.exp(-dt * (afloat ? 1.1 : 5)));
    if (wide) this._blow(dt, id, calm, lite ? 0.6 : 1);
    if (!this.any) return;
    const wind = open * ((id === '44' ? 0.75 : id === '2' ? 0.30 : 0.12) * (calm ? 0.4 : 1) + this.gust * (calm ? 0.3 : 0.8));
    this._bits(dt, t, wind);
    this._screws(dt, t); this._drops(dt, t); this._sheet(dt, t, riding); this._shadows();
  }

  /** What comes in through the doorway while it stands open. */
  _blow(dt, id, calm, share) {
    if (id === '2') { this.debt += dt * (this.gust > 0.30 ? 20 : 0.8) * (calm ? 0.4 : share); }
    else if (id === '44') this.debt += dt * (this.gust > 0.35 ? 55 : 30) * (calm ? 0.35 : share);
    else return;
    while (this.debt >= 1) {
      this.debt--;
      const b = this.bits.find((o) => o.state === OUT); if (!b) { this.debt = 0; return; }
      const r = this.rand, kind = id === '44' ? FLAKE : r() < 0.55 ? LEAF : NEEDLE;
      this._put(b, kind, id, (r() - 0.5) * CAB.doorW * 0.9, 0.15 + r() * (kind === FLAKE ? 1.9 : 1.5), Z0);
      b.v.set((r() - 0.5) * 0.5, (r() - 0.4) * 0.4, 0.2 + r() * (kind === FLAKE ? 1.2 : 0.7));
    }
  }

  _put(b, kind, from, x, y, z) {
    const r = this.rand, i = this.bits.indexOf(b), pick = COLORS[kind];
    b.state = FLYING; b.kind = kind; b.from = from; b.age = 0; b.seed = r() * 100; b.over = r() < 0.4; b.p.set(x, y, z);
    b.end = kind === FLAKE ? 14 : 55 + r() * 45;
    b.r.set(r() * 6, r() * 6, r() * 6); b.w.set((r() - 0.5) * 7, (r() - 0.5) * 5, (r() - 0.5) * 7);
    if (kind === LEAF) { b.size = 0.046 + r() * 0.036; b.s.set(0.9 + r() * 0.6, 1.2 + r() * 0.8, 1); }
    else if (kind === NEEDLE) { b.size = 0.030 + r() * 0.038; b.s.set(0.075, 0.5, 1); }
    else { b.size = kind === FLAKE ? 0.0040 + r() * r() * 0.0060 : 0.0014 + r() * 0.0022; b.s.set(1.5, 1, 1); }
    this.meshes.small.setColorAt(i, _c.set(pick[(r() * pick.length) | 0]).multiplyScalar(0.8 + r() * 0.35)); this.meshes.small.instanceColor.needsUpdate = true;
    this.meshes.small.visible = true;
  }

  /** Where nothing weighs anything: what lay in the corners and on the ledges comes up. */
  _float() {
    const r = this.rand;
    let n = 0;
    for (const b of this.bits) { if (b.state !== OUT || n++ > 54) continue; this._put(b, DUST, '12', (r() - 0.5) * 1.7, 0.01 + r() * 0.4 * r(), 0.3 + r() * 1.7); b.v.set((r() - 0.5) * 0.05, 0.05 + r() * 0.16, (r() - 0.5) * 0.05); b.end = 40 + r() * 20; }
    const start = (b, x, y, z, up) => { b.state = FLYING; b.from = '12'; b.age = 0; b.end = 60; b.seed = r() * 50; b.p.set(x, y, z); b.v.set((r() - 0.5) * 0.05, up, (r() - 0.5) * 0.04); b.r.set(r() * 6, r() * 6, r() * 6); b.w.set((r() - 0.5) * 1.6, (r() - 0.5) * 1.2, (r() - 0.5) * 1.6); };
    if (this.screws[0].state === OUT) this.screws.forEach((b, i) => start(b, [-0.30, 0.34, 0.10, -0.08, 0.24][i], 0.05 + i * 0.10, [0.62, 0.72, 0.50, 0.85, 0.42][i], 0.20 + r() * 0.14));
    this.drops.forEach((b, i) => { start(b, (r() - 0.5) * 1.0, 0.30 + r() * 0.9, 0.34 + r() * 0.5, 0.08 + r() * 0.14); b.size = 0.006 + r() * r() * 0.013 + (i === 0 ? 0.013 : 0); b.end = 1e9; });
    this.meshes.screws.visible = this.meshes.drops.visible = true;
  }

  /** Move a floating thing on: it drifts where it was going and turns back softly at the walls. */
  _drift(b, dt, t) {
    const { p, v } = b;
    v.x += (Math.sin(t * 0.31 + b.seed) * 0.018 - Math.sign(p.x) * Math.max(0, Math.abs(p.x) - 0.75) * 0.6) * dt;
    v.z += (Math.cos(t * 0.27 + b.seed * 2) * 0.018 + (p.z < 0.4 ? 0.05 : p.z > 1.85 ? -0.12 : 0)) * dt;
    v.y += (p.y > 1.9 ? -0.10 : p.y < 0.25 ? 0.05 : 0) * dt;
    v.multiplyScalar(Math.exp(-dt * 0.10));
  }

  _bits(dt, t, wind) {
    const mesh = this.meshes.small; if (!mesh.visible) return;
    const r = this.rand, g = 1 - this.none; let live = 0;
    for (let i = 0; i < this.count; i++) {
      const b = this.bits[i]; if (b.state === OUT) continue;
      live++; b.age += dt;
      const { p, v, kind } = b, rest = kind === LEAF ? 0.007 + b.size * b.s.y * (b.over ? 0.17 : 0.05) : 0.0052; // clear of its own shadow
      if (b.state === LYING) {
        if (this.none > 0.25 && r() < dt * 0.9 && kind !== FLAKE) { b.state = FLYING; v.set((r() - 0.5) * 0.06, 0.05 + r() * 0.13, (r() - 0.5) * 0.06); b.w.set(r() - 0.5, r() - 0.5, r() - 0.5); }
        else if (kind !== FLAKE && this.gust > 0.5 && p.z < 1.0 && r() < dt * 1.2) { b.state = FLYING; v.set((r() - 0.5) * 0.5, 0.25 + r() * 0.3, 0.3 + r() * 0.4); b.w.set(r() * 4 - 2, r() * 3, r() * 4 - 2); } // lifted once more by the draught
        else if (b.age > b.end) b.state = kind === FLAKE || !this._seen(p) || b.age > b.end + 30 ? GOING : LYING;
        if (b.state !== FLYING && !b.moved && b.state !== GOING) continue;
        b.moved = false;
      }
      if (b.state === FLYING) {
        const follow = GRIP[kind] * dt * g, sway = kind === LEAF ? 0.55 : kind === FLAKE ? 0.22 : 0.12, in_ = wind * Math.exp(-Math.max(0, p.z - 0.2) / (kind === FLAKE ? 0.85 : 0.45));
        if (g < 0.98) this._drift(b, dt * (1 - g), t);
        v.x += (sway * Math.sin(t * 2.3 + b.seed) + 0.35 * in_ * Math.sin(p.z * 4 + t + b.seed) - v.x) * follow;
        v.z += (in_ + sway * 0.6 * Math.cos(t * 1.9 + b.seed * 1.7) - v.z) * follow;
        v.y += (-FALL[kind] * (kind === LEAF ? 0.7 + 0.5 * Math.sin(t * 4.6 + b.seed) : 1) + in_ * 0.35 * Math.sin(b.seed * 3 + t * 1.7) - v.y) * follow;
        p.addScaledVector(v, dt);
        if (Math.abs(p.x) > HX) { p.x = Math.sign(p.x) * HX; v.x *= -0.3; }
        if (p.z > Z1) { p.z = Z1; v.z *= -0.3; } else if (p.z < Z0 && (Math.abs(p.x) > CAB.doorW / 2 || !this.wasOpen)) { p.z = Z0; v.z = Math.abs(v.z) * 0.3; }
        if (p.z < 0) { b.state = OUT; mesh.setMatrixAt(i, NONE); continue; }
        if (p.y > TOP) { p.y = TOP; v.y *= -0.3; }
        const spin = dt * (kind === DUST ? 0.3 : 1); b.r.x += b.w.x * spin; b.r.y += b.w.y * spin; b.r.z += b.w.z * spin;
        if (kind === DUST && b.age > b.end) b.state = GOING;
        if (p.y <= rest && g > 0.5) {
          p.y = rest; b.state = LYING; b.moved = true; b.r.set((r() - 0.5) * 0.16 + (b.over ? Math.PI : 0), r() * 6.28, (r() - 0.5) * 0.16);
          if (kind === FLAKE) b.end = b.age + 0.6 + r() * 2.2; // it melts where it lands
          if (kind === DUST) b.end = b.age;
        }
      }
      if (b.state === GOING) { b.size *= Math.exp(-dt * (kind === FLAKE ? 2.5 : 1.6)); if (b.size < 0.0006 || (kind < FLAKE && b.size < 0.006)) { b.state = OUT; mesh.setMatrixAt(i, NONE); continue; } }
      mesh.setMatrixAt(i, _m.compose(p, _q.setFromEuler(b.r), _s.copy(b.s).multiplyScalar(b.size)));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (!live) mesh.visible = false;
  }

  _screws(dt, t) {
    const mesh = this.meshes.screws; if (!mesh.visible) return;
    let live = 0;
    this.screws.forEach((b, i) => {
      if (b.state === OUT) { mesh.setMatrixAt(i, NONE); return; }
      live++; b.age += dt;
      const { p, v } = b;
      if (this.afloat) { if (b.state === LYING) { b.state = FLYING; v.set(0, 0.1 + 0.05 * i, 0); b.w.set(0.7, 0.3, -0.5); } this._drift(b, dt, t); }
      else if (b.state === FLYING) {
        v.y -= 9.8 * dt * (1 - this.none);
        if (p.y + v.y * dt < 0.0065) {
          p.y = 0.0065;
          if (v.y < -0.5) { v.y *= -0.28; v.x += (this.rand() - 0.5) * 0.5; v.z += (this.rand() - 0.5) * 0.5; b.w.multiplyScalar(3); }
          else { v.set(0, 0, 0); b.state = LYING; b.r.set(Math.PI / 2 - 0.12, 0, b.r.z); b.end = b.age + 55; }
        }
      } else if (b.age > b.end && !this._seen(p)) { b.state = OUT; mesh.setMatrixAt(i, NONE); }
      if (b.state === FLYING) { p.addScaledVector(v, dt); p.x = THREE.MathUtils.clamp(p.x, -HX, HX); p.z = THREE.MathUtils.clamp(p.z, Z0, Z1); b.r.x += b.w.x * dt; b.r.y += b.w.y * dt; b.r.z += b.w.z * dt; }
      if (b.state !== OUT) mesh.setMatrixAt(i, _m.compose(p, _q.setFromEuler(b.r), _s.setScalar(1)));
    });
    mesh.instanceMatrix.needsUpdate = true; if (!live) mesh.visible = false;
  }

  _drops(dt, t) {
    const mesh = this.meshes.drops; if (!mesh.visible) return;
    let live = 0;
    this.drops.forEach((b, i) => {
      if (b.state === OUT) return;
      live++; b.age += dt;
      const { p, v } = b;
      if (this.afloat) this._drift(b, dt, t); else v.y -= 9.8 * dt;
      p.addScaledVector(v, dt);
      if (p.y < 0.004) { b.state = OUT; mesh.setMatrixAt(i, NONE); this.splash(p.x, p.z, b.size * 1.9); return; }
      const wob = Math.sin(t * (3.4 + b.seed % 2) + b.seed) * 0.10, grow = b.size * Math.min(1, b.age * 0.8);
      mesh.setMatrixAt(i, _m.compose(p, _q.identity(), _s.set(1 + wob, 1 - wob, 1 + wob * 0.4).multiplyScalar(grow)));
    });
    mesh.instanceMatrix.needsUpdate = true; if (!live) mesh.visible = false;
  }

  /* ---------------- the page ---------------- */

  _page() {
    const b = this.page, r = this.rand;
    b.state = FLYING; b.from = '21'; b.age = 0; b.end = 80; b.p.set(-0.10, 1.62, 0.02); b.to = [-0.26 + r() * 0.10, 0.70 + r() * 0.08]; b.turn = 0.35 + r() * 0.3;
    this.meshes.page.visible = true;
  }

  _sheet(dt, t, riding) {
    const mesh = this.meshes.page, b = this.page; if (!mesh.visible) return;
    b.age += dt;
    let tiltX = 0, tiltZ = 0, bend = 0.10, flap = 0;
    if (b.state === FLYING) {
      if (this.none > 0.3) { this._drift(b, dt, t); b.p.addScaledVector(b.v, dt); tiltX = Math.sin(t * 0.5) * 0.7; tiltZ = Math.cos(t * 0.37) * 0.8; bend = 0.35; b.turn += dt * 0.3; b.floated = true; }
      else {
        // it comes down in slides, each swing a little lower, and shoots along the floor at the end
        const T = 5.2, u = Math.min(1, b.age / T), sink = 1.62 * (1 - u) * (1 - 0.18 * u) + 0.055 * Math.abs(Math.sin(u * 14)) * (1 - u), swing = Math.sin(u * 13.5) * 0.30 * (1 - u * u);
        if (b.floated) { b.v.y = Math.max(b.v.y - 1.2 * dt, -0.6); b.p.addScaledVector(b.v, dt); }
        else { b.p.set(b.to[0] + swing + 0.18 * (1 - u), Math.max(0.004, sink), THREE.MathUtils.lerp(0.02, b.to[1], 1 - (1 - u) ** 2.1)); b.turn += dt * 0.5 * (1 - u); }
        tiltZ = -Math.cos(u * 13.5) * 0.55 * (1 - u) * (1 - u * 0.4); tiltX = -0.35 * (1 - u) + 0.1 * Math.sin(u * 17) * (1 - u); bend = 0.10 + 0.55 * (1 - u); flap = Math.sin(t * 9) * 0.10 * (1 - u);
        if ((b.floated ? b.p.y < 0.006 : u >= 1)) { b.p.y = 0.004; b.state = LYING; b.floated = false; }
      }
    } else if (b.state === LYING) {
      if (this.none > 0.3) { b.state = FLYING; b.v.set(0.02, 0.12, -0.02); }
      if (b.age > b.end && (!this._seen(b.p) || b.age > b.end + 60)) { b.state = OUT; mesh.visible = false; return; }
      const stir = settings.calm ? 0 : Math.max(this.gust * 0.8, riding ? 0.12 + 0.10 * Math.sin(t * 1.7) : 0); // a corner lifts in the draught
      b.stir = (b.stir ?? 0) + (stir - (b.stir ?? 0)) * (1 - Math.exp(-dt * 4)); flap = b.stir * (0.6 + 0.4 * Math.sin(t * 13));
      if (b.settled && b.stir < 0.004) return;
      b.settled = b.stir < 0.004;
    }
    const pos = mesh.geometry.attributes.position, a = pos.array, s = b.rest;
    for (let i = 0; i < a.length; i += 3) {
      const x = s[i] / 0.071, y = s[i + 1] / 0.103, corner = Math.max(0, (x + y) * 0.5 - 0.2);
      a[i] = s[i] * (1 - 0.08 * bend); a[i + 1] = s[i + 1];
      a[i + 2] = 0.071 * bend * x * x * (0.7 + 0.3 * y) + (0.026 + 0.12 * flap) * corner * corner + flap * 0.02 * Math.sin(y * 3 + x) + 0.001;
    }
    pos.needsUpdate = true; mesh.geometry.computeVertexNormals();
    _e.set(-Math.PI / 2 + tiltX, tiltZ, b.turn, 'YXZ');
    mesh.matrix.compose(b.p, _q.setFromEuler(_e), _s.setScalar(1)); mesh.matrixWorldNeedsUpdate = true;
  }
}
