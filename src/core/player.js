import * as THREE from 'three';

const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _dir = new THREE.Vector3();
const _ray = new THREE.Raycaster();
const _ndc = new THREE.Vector2();

/**
 * First-person controller with drag-look (mouse/touch), WASD + virtual joystick,
 * walk / swim / low-gravity modes, collisions and seamless portal traversal.
 */
export class Player {
  constructor(camera, dom) {
    this.camera = camera;
    camera.rotation.order = 'YXZ';
    this.dom = dom;
    this.world = null;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.eye = 1.62;
    this.radius = 0.24;
    this.onGround = true;
    this.enabled = true;
    this.lookEnabled = true;
    this.moveEnabled = true;
    this.keys = new Set();
    this.lookDelta = new THREE.Vector2();
    this.joy = new THREE.Vector2();
    this.joyVertical = 0;
    this.bob = 0;
    this.shake = 0;
    this.extraOffset = new THREE.Vector3();
    this.pointer = { x: 0, y: 0, inside: false, mode: 'mouse' };
    this.onWorldChange = null;
    this.onInteract = null;
    this.hover = null;
    this.cinematic = null; // when set: { matrixWorld } drives the camera directly
    this.touchUI = null;
    this.sensitivity = 0.0032;
    this.stepTimer = 0;
    this.onStep = null;
    this._bindInput();
  }

  setWorld(world, pos, yaw) {
    this.world = world;
    if (pos) this.pos.copy(pos);
    if (yaw !== undefined) this.yaw = yaw;
    this.vel.set(0, 0, 0);
  }

  /* ---------------- input ---------------- */
  _bindInput() {
    const dom = this.dom;
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      this.keys.add(e.code);
      if (e.code === 'KeyE' || e.code === 'Enter') this._interactCenter();
      if (['ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    let drag = null;
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return; // handled by touch handlers
      drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
      dom.setPointerCapture(e.pointerId);
      this.pointer.mode = 'mouse';
    });
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      this.pointer.x = e.clientX; this.pointer.y = e.clientY; this.pointer.inside = true;
      if (document.pointerLockElement === dom) {
        this.lookDelta.x += e.movementX; this.lookDelta.y += e.movementY;
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.moved += Math.abs(dx) + Math.abs(dy);
        drag.x = e.clientX; drag.y = e.clientY;
        if (drag.moved > 4) { this.lookDelta.x += dx; this.lookDelta.y += dy; dom.style.cursor = 'grabbing'; }
      }
    });
    dom.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') return;
      if (drag && drag.moved <= 4) this._interactAt(e.clientX, e.clientY);
      drag = null;
      dom.style.cursor = '';
    });
    dom.addEventListener('pointerleave', () => { this.pointer.inside = false; });

    // touch: left half = joystick, right half = look, tap = interact
    const touches = new Map();
    dom.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.pointer.mode = 'touch';
      for (const t of e.changedTouches) {
        const left = t.clientX < window.innerWidth * 0.42;
        touches.set(t.identifier, { kind: left ? 'joy' : 'look', x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, moved: 0, t0: performance.now() });
        if (left && this.touchUI) this.touchUI.joyStart(t.clientX, t.clientY);
      }
    }, { passive: false });
    dom.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        const s = touches.get(t.identifier);
        if (!s) continue;
        const dx = t.clientX - s.x, dy = t.clientY - s.y;
        s.moved += Math.abs(dx) + Math.abs(dy);
        s.x = t.clientX; s.y = t.clientY;
        if (s.kind === 'look') { this.lookDelta.x += dx * 1.25; this.lookDelta.y += dy * 1.25; }
        else {
          const jx = (s.x - s.x0) / 55, jy = (s.y - s.y0) / 55;
          const l = Math.hypot(jx, jy);
          this.joy.set(jx, jy).multiplyScalar(l > 1 ? 1 / l : 1);
          if (this.touchUI) this.touchUI.joyMove(this.joy.x, this.joy.y);
        }
      }
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        const s = touches.get(t.identifier);
        if (!s) continue;
        if (s.moved < 10 && performance.now() - s.t0 < 350) this._interactAt(t.clientX, t.clientY);
        if (s.kind === 'joy') { this.joy.set(0, 0); if (this.touchUI) this.touchUI.joyEnd(); }
        touches.delete(t.identifier);
      }
    };
    dom.addEventListener('touchend', end);
    dom.addEventListener('touchcancel', end);
  }

  _pick(ndcX, ndcY) {
    if (!this.world) return null;
    _ndc.set(ndcX, ndcY);
    _ray.setFromCamera(_ndc, this.camera);
    _ray.far = 3.2;
    const meshes = [];
    for (const it of this.world.interactables) {
      if (it.enabled && !it.enabled()) continue;
      meshes.push(it.mesh);
    }
    if (!meshes.length) return null;
    const hits = _ray.intersectObjects(meshes, false);
    return hits.length ? hits[0].object.userData.interactable : null;
  }

  _interactAt(x, y) {
    if (!this.enabled) return;
    const it = this._pick((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    if (it && it.onPress) { it.onPress(); if (this.onInteract) this.onInteract(it); }
  }

  _interactCenter() {
    if (!this.enabled) return;
    const it = this._pick(0, 0);
    if (it && it.onPress) { it.onPress(); if (this.onInteract) this.onInteract(it); }
  }

  /** What is currently hovered (mouse pointer on desktop, screen centre otherwise). */
  updateHover() {
    let it = null;
    if (this.enabled) {
      if (this.pointer.mode === 'mouse' && this.pointer.inside && document.pointerLockElement !== this.dom) {
        it = this._pick((this.pointer.x / window.innerWidth) * 2 - 1, -(this.pointer.y / window.innerHeight) * 2 + 1);
      }
      if (!it) it = this._pick(0, 0);
    }
    if (this.hover !== it) {
      if (this.hover && this.hover.hover) this.hover.hover(false);
      this.hover = it;
      if (it && it.hover) it.hover(true);
    }
    return it;
  }

  /* ---------------- simulation ---------------- */
  update(dt, t) {
    const w = this.world;
    if (!w) return;
    // look
    if (this.lookEnabled) {
      this.yaw -= this.lookDelta.x * this.sensitivity;
      this.pitch -= this.lookDelta.y * this.sensitivity;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.45, 1.45);
    }
    this.lookDelta.set(0, 0);

    const k = this.keys;
    let fx = 0, fz = 0, fy = 0;
    if (this.moveEnabled && this.enabled) {
      if (k.has('KeyW') || k.has('ArrowUp')) fz -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) fz += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) fx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) fx += 1;
      fx += this.joy.x; fz += this.joy.y;
      if (k.has('Space')) fy += 1;
      if (k.has('KeyC') || k.has('ControlLeft') || k.has('KeyQ')) fy -= 1;
      fy += this.joyVertical;
    }
    const len = Math.hypot(fx, fz);
    if (len > 1) { fx /= len; fz /= len; }
    const run = k.has('ShiftLeft') || k.has('ShiftRight');
    const mode = w.movement;
    const prevEye = _a.copy(this.pos); prevEye.y += this.eye;

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    if (mode === 'swim') {
      const speed = run ? 3.4 : 1.8;
      // swim along the view direction
      _dir.set(fx, 0, fz);
      const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const fwd = -fz;
      const wish = _v.set(
        (-sin * cp) * fwd + cos * fx,
        sp * fwd + fy,
        (-cos * cp) * fwd - sin * fx,
      );
      if (wish.lengthSq() > 1) wish.normalize();
      wish.multiplyScalar(speed);
      this.vel.lerp(wish, 1 - Math.exp(-dt * 2.2));
      this.vel.y += Math.sin(t * 0.9) * 0.02 * dt; // gentle bob
      this.pos.addScaledVector(this.vel, dt);
      const g = w.groundHeight(this.pos.x, this.pos.z) + 0.15;
      if (this.pos.y < g) { this.pos.y = g; this.vel.y = Math.max(0, this.vel.y); }
      const ceil = w.ceiling ?? 1e9;
      if (this.pos.y > ceil) { this.pos.y = ceil; this.vel.y = Math.min(0, this.vel.y); }
      this.onGround = this.pos.y <= g + 0.05;
    } else {
      const lowg = mode === 'lowg';
      const speed = (run ? 4.4 : 2.3) * (lowg ? 0.85 : 1);
      const wx = (cos * fx + sin * fz) * speed;
      const wz = (-sin * fx + cos * fz) * speed;
      const accel = this.onGround ? 10 : (lowg ? 1.4 : 2.5);
      const kk = 1 - Math.exp(-dt * accel);
      this.vel.x += (wx - this.vel.x) * kk;
      this.vel.z += (wz - this.vel.z) * kk;
      const grav = lowg ? 1.9 : 9.81;
      this.vel.y -= grav * dt;
      if (this.onGround && k.has('Space') && this.moveEnabled) { this.vel.y = lowg ? 2.6 : 3.4; this.onGround = false; }
      if (this.onGround && this.joyVertical > 0.5 && this.moveEnabled) { this.vel.y = lowg ? 2.6 : 3.4; this.onGround = false; }
      this.pos.addScaledVector(this.vel, dt);
      const g = w.groundHeight(this.pos.x, this.pos.z);
      if (this.pos.y <= g + 0.001) {
        // snap down slopes/steps when walking
        this.pos.y = g; if (this.vel.y < 0) this.vel.y = 0; this.onGround = true;
      } else if (this.onGround && this.pos.y - g < 0.35 && this.vel.y <= 0) {
        this.pos.y = g; this.vel.y = 0;
      } else this.onGround = false;
    }

    w.collide(this.pos, this.radius, this.eye);
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > w.bounds) { this.pos.x *= w.bounds / r; this.pos.z *= w.bounds / r; }

    // portal traversal: test the eye path against each active portal
    const eyeNow = _b.copy(this.pos); eyeNow.y += this.eye;
    for (const p of w.portals) {
      if (!p.traversable || !p.isActive()) continue;
      const d0 = p.plane.distanceToPoint(prevEye), d1 = p.plane.distanceToPoint(eyeNow);
      if (d0 >= 0 && d1 < 0) {
        const tt = d0 / (d0 - d1);
        const hit = _v.copy(prevEye).lerp(eyeNow, tt);
        if (p.containsProjected(hit, 0.02)) {
          this._teleport(p);
          break;
        }
      }
    }

    // head bob + footsteps
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && mode !== 'swim' && hs > 0.3) {
      this.bob += dt * hs * 3.2;
      this.stepTimer += dt * hs;
      if (this.stepTimer > 0.72) { this.stepTimer = 0; if (this.onStep) this.onStep(this.world, run); }
    } else this.bob *= 0.9;
    this.shake = Math.max(0, this.shake - dt * 1.5);
    this.applyCamera(t);
  }

  _teleport(p) {
    p.transferMatrix(_m);
    this.pos.applyMatrix4(_m);
    this.vel.transformDirection(_m).multiplyScalar(this.vel.length());
    _dir.set(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).transformDirection(_m);
    this.yaw = Math.atan2(-_dir.x, -_dir.z);
    const from = this.world;
    this.world = p.link.world;
    if (this.onWorldChange) this.onWorldChange(this.world, from, p);
    this.applyCamera(0);
  }

  applyCamera(t) {
    const c = this.camera;
    if (this.cinematic) {
      this.cinematic.decompose(c.position, c.quaternion, c.scale);
      c.updateMatrixWorld(true);
      return;
    }
    const bobY = this.world && this.world.movement === 'swim' ? 0 : Math.sin(this.bob * 2) * 0.022;
    const bobX = Math.cos(this.bob) * 0.012;
    const s = this.shake;
    c.position.set(
      this.pos.x + Math.cos(this.yaw) * bobX + (Math.random() - 0.5) * s * 0.012 + this.extraOffset.x,
      this.pos.y + this.eye + bobY + (Math.random() - 0.5) * s * 0.012 + this.extraOffset.y,
      this.pos.z - Math.sin(this.yaw) * bobX + this.extraOffset.z,
    );
    c.rotation.set(this.pitch + (Math.random() - 0.5) * s * 0.002, this.yaw, (this.world && this.world.movement === 'swim') ? Math.sin(t * 0.6) * 0.02 : 0);
    c.updateMatrixWorld(true);
  }

  get eyePosition() { return _v.copy(this.pos).setY(this.pos.y + this.eye); }
}
