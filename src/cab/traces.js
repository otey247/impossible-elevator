import * as THREE from 'three';
import { mulberry32 } from '../core/noise.js';
import { CAB } from './cab.js';
import { receiveCarLight } from './carlight.js';
import { Loose } from './loose.js';
import { driftMaterial } from './traces.glsl.js';

/**
 * What a floor leaves behind in the car. Shoes print the floor of the car with water, sand, salt or snow where the
 * visitor really treads; water collects under them and snow drifts in over the sill for as long as the doors stand open.
 * All of it is one small map and a few numbers in the floor's own shader, so only snow deep enough to have a shape
 * needs a mesh, and it dries, melts and is gone within a minute or so. Leaves, flakes, a page and whatever floats are in loose.js.
 */

const NX = 384, NZ = 448; // the map of prints: about 5 mm a texel
const WET = 0, SAND = 1, SALT = 2, SNOW = 3;
const GONE = 1.16, DRY = [62, 85, 95, 17]; // seconds until each is gone

/** shoes: what sticks to them. sill: what comes in over the sill while the doors are open, and how fast (per second). soak: how much runs off the visitor. */
const FLOORS = {
  7: { shoes: [1, 0.45, 0, 0], sill: [0.75, 0.55, 0, 0], pace: 0.10, soak: 1 },
  44: { shoes: [0.7, 0, 0, 1], sill: [0.2, 0, 0, 1], pace: 0.05, start: 0.35 },
  9: { shoes: [0.9, 0, 1, 0], sill: [0.45, 0, 0.4, 0], pace: 0.12 },
  2: { shoes: [0, 0.55, 0, 0], sill: [0, 0.6, 0, 0], pace: 0.16, start: 0.3, grit: 0x3a2716 },
  '-3': { shoes: [0.9, 0, 0, 0], sill: [0.35, 0, 0, 0], pace: 0.05, soak: 0.25 },
};

/** How much of the sole at (u across, v along, toe forward, metres) touches the ground. side: 1 right, -1 left. */
function sole(u, v, side) {
  u = u * side - 0.010 * Math.cos(v * 13); // turned in a little at the waist
  const ell = (cy, rx, ry) => 1 - Math.hypot(u / rx, (v - cy) / ry), ball = ell(0.062, 0.049, 0.084), heel = ell(-0.098, 0.035, 0.046);
  const waist = Math.min(1 - Math.abs(u - 0.012) / 0.020, 1 - Math.abs(v + 0.03) / 0.05) * 0.5, d = Math.max(ball, heel, waist);
  return d <= 0 ? 0 : Math.min(1, d * 5);
}

export class Traces {
  constructor({ world, cab, player }) {
    this.world = world; this.player = player; this.u = cab.traces;
    this.data = new Uint8Array(NX * NZ * 4);
    this.map = new THREE.DataTexture(this.data, NX, NZ);
    this.map.magFilter = this.map.minFilter = THREE.LinearFilter;
    this.u.tTrace.value = this.map;
    this.rand = mulberry32(771);
    this.shoes = [0, 0, 0, 0]; this.sill = [0, 0, 0, 0]; this.dry = [GONE, GONE, GONE, GONE];
    this.soak = 0; this.pools = [{ x: 0, z: 0, r: 0 }, { x: 0, z: 0, r: 0 }]; this.pool = 0;
    this.at = new THREE.Vector2(); this.side = 1; this.still = 0; this.stood = true; this.drip = 0;
    this.was = player.world; // where the visitor was a frame ago
    this.loose = new Loose({ world, player, splash: (x, z, r) => this._spot(x, z, r) });
    const bed = new THREE.PlaneGeometry(CAB.W - 0.03, 0.80, 72, 34).rotateX(-Math.PI / 2).translate(0, 0, CAB.front + 0.40);
    this.drift = new THREE.Mesh(bed, driftMaterial(this.u));
    this.drift.frustumCulled = false; this.drift.visible = false; this.drift.receiveShadow = true;
    world.add(this.drift);
    for (const m of [...this.loose.materials, this.drift.material]) receiveCarLight(m, cab.carLight);
  }

  /** floor: the one the doors open on; open: how far; riding: under way; away: the car is somewhere it cannot be (the finale). */
  update(dt, t, { floor, open, riding, away, lite }) {
    const { player, u } = this, inside = player.world === this.world;
    if (away) { if (u.uTrace.value || this.loose.any) this.clear(); this.was = player.world; return; }
    if (player.world !== this.was) {
      if (inside && this.was?.floor) this._enter(this.was.floor.id);
      this.was = player.world;
    }
    if (inside) this._walk(dt);
    this._sill(dt, floor, open);
    // drying, faster in the draught of a ride
    let left = 0;
    for (let c = 0; c < 4; c++) {
      this.dry[c] = Math.min(GONE, this.dry[c] + dt * GONE / DRY[c] * (riding ? 1.8 : 1));
      if (this.dry[c] < GONE || this.sill[c] > 0.002) left = 1;
    }
    for (const [i, p] of this.pools.entries()) {
      if (i !== this.pool || this.soak < 0.05 || !inside) p.r = Math.max(0, p.r - dt * (riding ? 0.008 : 0.004));
      if (p.r > 0) left = 1;
      u.uPool.value[i].set(p.x, p.z, p.r);
    }
    u.uTrace.value = left; u.uDry.value.fromArray(this.dry); u.uSill.value.fromArray(this.sill);
    this.drift.visible = this.sill[SNOW] > 0.02;
    if (this.dirty) { this.dirty = false; this.map.needsUpdate = true; }
    this.loose.update(dt, t, { id: floor?.id, open, riding, lite });
  }

  clear() {
    this.dry.fill(GONE); this.sill.fill(0); this.shoes.fill(0); this.soak = 0;
    this.pools.forEach((p, i) => { p.r = 0; this.u.uPool.value[i].set(0, 0, 0); });
    this.u.uTrace.value = 0; this.drift.visible = false; this.loose.clear();
  }

  /** The visitor has come in from a floor, on foot through the doorway or by a cut straight to their place. */
  _enter(id) {
    const f = FLOORS[id], p = this.player.pos;
    this.shoes = f ? [...f.shoes] : [0, 0, 0, 0]; this.soak = f?.soak ?? 0;
    this.at.set(p.x, p.z); this.stood = false; this.still = 0;
    if (!f) return;
    this._fresh();
    if (p.z > 0.6) { // by a cut: they still have to have walked here
      const n = Math.max(2, Math.round((p.z - 0.3) / 0.36));
      for (let i = 0; i < n; i++) this._step(p.x * (i / n) + 0.02 * (this.rand() - 0.5), 0.26 + (p.z - 0.26) * i / n, Math.PI);
    }
  }

  /** New marks start wet: what is left of older ones is worked into the map as it looks now. */
  _fresh() {
    const { data, dry } = this;
    for (let c = 0; c < 4; c++) {
      if (!this.shoes[c]) continue;
      const cut = dry[c] * 255; dry[c] = 0;
      for (let i = c; i < data.length; i += 4) data[i] = data[i] > cut ? data[i] - cut : 0;
    }
  }

  _walk(dt) {
    const p = this.player.pos, dx = p.x - this.at.x, dz = p.z - this.at.y, gone = Math.hypot(dx, dz);
    if (gone > 0.36) { this._step(p.x, p.z, Math.atan2(dx, dz)); this.at.set(p.x, p.z); this.stood = false; this.still = 0; }
    else if (!this.stood && (this.still += dt) > 0.35) { // both feet where they came to rest, turned the way they look
      this.stood = true; const a = this.player.yaw + Math.PI; this.at.set(p.x, p.z);
      this._step(p.x, p.z, a, 1); this._step(p.x, p.z, a, 1);
    }
    if (this.soak < 0.02) return;
    this.soak *= Math.exp(-dt / 16);
    let pool = this.pools[this.pool];
    if (Math.hypot(p.x - pool.x, p.z - pool.z) > 0.30 && this.stood) { this.pool ^= 1; pool = this.pools[this.pool]; pool.x = p.x; pool.z = p.z; pool.r = Math.min(pool.r, 0.02); }
    if (this.stood) pool.r = Math.min(0.30, pool.r + dt * 0.022 * this.soak);
    if ((this.drip -= dt) < 0) { this.drip = 0.35 + this.rand() * 0.9 / this.soak ** 0.5; const a = this.rand() * 6.28, r = 0.08 + this.rand() * 0.24; this._spot(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 0.006 + this.rand() * 0.010); }
  }

  _sill(dt, floor, open) {
    const f = open > 0.35 ? FLOORS[floor?.id] : null, { sill } = this;
    if (f?.sill[SAND] && sill[SAND] < 0.05) this.u.uGrit.value.set(f.grit ?? 0xbca888); // sand, or the forest's earth
    for (let c = 0; c < 4; c++) {
      const want = f?.sill[c] ?? 0;
      if (want > sill[c]) sill[c] = Math.min(want, Math.max(sill[c], (f.start ?? 0) * want * open) + dt * f.pace * want);
      else if (!f || !want) sill[c] = Math.max(0, sill[c] - dt / (c === SNOW ? 13 : 40));
    }
    if (!f && sill[SNOW] > 0.01) sill[WET] = Math.max(sill[WET], sill[SNOW] + 0.10); // it melts from the edge, into water
  }

  _step(x, z, dir, k = 1) {
    if (this.shoes.every((s) => s < 0.04)) return;
    const s = this.side = -this.side, fx = Math.sin(dir), fz = Math.cos(dir), cx = x - fz * 0.092 * s, cz = z + fx * 0.092 * s, turn = 0.12 * s;
    const ax = Math.sin(dir - turn), az = Math.cos(dir - turn), { shoes } = this, r = this.rand;
    this._stamp(cx, cz, 0.17, (dx, dz, put) => {
      const v = dx * ax + dz * az, w = -dx * az + dz * ax, on = sole(w, v, s); if (!on) return;
      const tread = Math.min(1, 0.55 + 1.1 * Math.abs(Math.sin(v * 160 + Math.abs(w) * 60))), lost = r(), clod = 0.5 + 0.5 * Math.sin(v * 71 + 3 * Math.sin(w * 97 + cx * 40) + cz * 60); // snow comes off the sole in clods
      put(WET, on * shoes[WET] * (0.62 + 0.38 * on) * k); put(SAND, on * shoes[SAND] * tread * (0.4 + 0.8 * lost) * k);
      put(SALT, on * shoes[SALT] * tread * (0.7 + 0.3 * lost) * k); put(SNOW, on * shoes[SNOW] * (0.25 + 0.75 * clod * tread) * (0.92 + 0.08 * lost) * k);
    });
    for (let c = 0; c < 4; c++) shoes[c] *= c === SNOW ? 0.72 : 0.86;
  }

  /** A drop that has fallen. */
  _spot(x, z, r) {
    if (this.dry[WET] >= GONE) { this.data.forEach((_, i, d) => { if (i % 4 === WET) d[i] = 0; }); this.dry[WET] = 0; }
    this._stamp(x, z, r + 0.01, (dx, dz, put) => put(WET, Math.min(1, Math.max(0, (r - Math.hypot(dx, dz)) / 0.004 + 0.5)) * 0.9 + this.dry[WET] * (Math.hypot(dx, dz) < r ? 1 : 0)));
  }

  _stamp(x, z, reach, ink) {
    const { data } = this, sx = CAB.W / NX, sz = CAB.D / NZ, i0 = Math.max(0, Math.floor((x - reach + CAB.W / 2) / sx)), i1 = Math.min(NX - 1, Math.ceil((x + reach + CAB.W / 2) / sx));
    const j0 = Math.max(0, Math.floor((z - reach) / sz)), j1 = Math.min(NZ - 1, Math.ceil((z + reach) / sz));
    let k = 0; const put = (c, v) => { const o = k + c; if (v * 255 > data[o]) data[o] = Math.min(255, v * 255); };
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { k = (j * NX + i) * 4; ink((i + 0.5) * sx - CAB.W / 2 - x, (j + 0.5) * sz - z, put); }
    this.dirty = true;
  }
}
