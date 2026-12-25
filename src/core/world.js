import * as THREE from 'three';

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();

/**
 * A World is an independent scene that can be viewed through portals.
 * Worlds never use scene.background (it would clear outside the stencil);
 * each provides its own sky geometry instead.
 */
export class World {
  constructor(name, opts = {}) {
    this.name = name;
    this.scene = new THREE.Scene();
    this.scene.name = name;
    this.portals = [];
    this.colliders = [];
    this.interactables = [];
    this.movement = opts.movement || 'walk'; // walk | swim | lowg
    this.exposure = opts.exposure ?? 1.0;
    this.bounds = opts.bounds ?? 400; // radius the player may roam
    this.ground = opts.ground || null; // (x,z) => height
    this.lift = 0; // metres the visitor is held above the ground
    this.spill = opts.spill || new THREE.Color(1, 1, 1); // light colour that spills into the cab
    this.spillIntensity = opts.spillIntensity ?? 1;
    this.bloom = opts.bloom || null; // { strength, radius, threshold }
    this.bend = null; // a Bend curls the whole world up while it is drawn (see bend.js)
    this._materials = null;
    this._culled = null;
    this._stencilLevel = -1;
    this.audio = null; // set by AudioEngine
    this.updaters = [];
    this.renderedThisFrame = false;
    this.visible = false;
  }

  add(...objs) {
    this.scene.add(...objs);
    this.invalidate();
    return objs[0];
  }

  invalidate() { this._materials = null; this._stencilLevel = -1; }

  get materials() {
    if (!this._materials) {
      const set = new Set();
      this.scene.traverse((o) => {
        const m = o.material;
        if (!m) return;
        if (Array.isArray(m)) m.forEach((x) => set.add(x));
        else set.add(m);
      });
      this._materials = [...set];
    }
    return this._materials;
  }

  /** Restrict all of this world's materials to pixels whose stencil equals `level`. */
  setStencilLevel(level) {
    if (this._stencilLevel === level) return;
    this._stencilLevel = level;
    const on = level > 0;
    for (const m of this.materials) {
      m.stencilWrite = on;
      m.stencilFunc = THREE.EqualStencilFunc;
      m.stencilRef = level;
      m.stencilFuncMask = 0xff;
      m.stencilWriteMask = 0x00;
      m.stencilFail = THREE.KeepStencilOp;
      m.stencilZFail = THREE.KeepStencilOp;
      m.stencilZPass = THREE.KeepStencilOp;
    }
  }

  /** Things out of view can only be told apart (and skipped) while the world is not bent. */
  cullable(yes) {
    if (yes === !this._culled) return;
    if (yes) { for (const o of this._culled) o.frustumCulled = true; this._culled = null; return; }
    this._culled = [];
    this.scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; this._culled.push(o); } });
  }

  onUpdate(fn) { this.updaters.push(fn); return fn; }

  update(dt, t, ctx) { for (const fn of this.updaters) fn(dt, t, ctx); }

  groundHeight(x, z) { return (this.ground ? this.ground(x, z) : 0) + this.lift; }

  /* ---------------- collision ---------------- */
  /** Circle obstacle on the XZ plane. */
  addCircle(x, z, r, opts = {}) {
    const c = { type: 'circle', x, z, r, yMin: opts.yMin ?? -1e9, yMax: opts.yMax ?? 1e9, enabled: opts.enabled || null };
    this.colliders.push(c);
    return c;
  }

  /** Oriented box collider: `matrix` places a unit-centred box of `size`. */
  addBox(matrix, size, opts = {}) {
    const inv = new THREE.Matrix4().copy(matrix).invert();
    const c = { type: 'box', matrix: matrix.clone(), inv, half: size.clone().multiplyScalar(0.5), enabled: opts.enabled || null, solidTop: opts.solidTop ?? false };
    this.colliders.push(c);
    return c;
  }

  /** Resolve a player capsule (feet position, radius) against colliders. Mutates pos. */
  collide(pos, radius, height = 1.7) {
    for (let iter = 0; iter < 3; iter++) {
      for (const c of this.colliders) {
        if (c.enabled && !c.enabled()) continue;
        if (c.type === 'circle') {
          if (pos.y + height < c.yMin || pos.y > c.yMax) continue;
          const dx = pos.x - c.x, dz = pos.z - c.z;
          const d2 = dx * dx + dz * dz, rr = c.r + radius;
          if (d2 < rr * rr) {
            const d = Math.sqrt(d2) || 1e-4;
            pos.x = c.x + (dx / d) * rr;
            pos.z = c.z + (dz / d) * rr;
          }
        } else {
          // box: test the player's mid-body point in box space (XZ circle vs box)
          _p.set(pos.x, pos.y + Math.min(0.9, height * 0.5), pos.z).applyMatrix4(c.inv);
          const h = c.half;
          if (_p.y < -h.y - height * 0.5 || _p.y > h.y + height * 0.5) continue;
          const cx = THREE.MathUtils.clamp(_p.x, -h.x, h.x);
          const cz = THREE.MathUtils.clamp(_p.z, -h.z, h.z);
          let dx = _p.x - cx, dz = _p.z - cz;
          const d2 = dx * dx + dz * dz;
          // radius expressed in box space (assumes uniform scale in matrix)
          if (d2 < radius * radius) {
            if (d2 > 1e-8) {
              const d = Math.sqrt(d2);
              _p.x = cx + (dx / d) * radius;
              _p.z = cz + (dz / d) * radius;
            } else {
              // centre inside box: push out along the shallowest axis
              const px = h.x - Math.abs(_p.x), pz = h.z - Math.abs(_p.z);
              if (px < pz) _p.x = Math.sign(_p.x || 1) * (h.x + radius);
              else _p.z = Math.sign(_p.z || 1) * (h.z + radius);
            }
            _q.copy(_p).applyMatrix4(c.matrix);
            pos.x = _q.x; pos.z = _q.z;
          }
        }
      }
    }
    return pos;
  }

  /* ---------------- interaction ---------------- */
  /** Register a mesh the player can press. */
  addInteractable(mesh, { label, onPress, enabled = null, hover = null }) {
    const it = { mesh, label, onPress, enabled, hover };
    mesh.userData.interactable = it;
    this.interactables.push(it);
    return it;
  }
}
