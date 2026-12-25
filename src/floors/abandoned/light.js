import * as THREE from 'three';
import { LightGrid } from '../../core/gi.js';
import { ageAt, U } from './age.js';

export const GRID = { min: [-0.86, 0.08, -2.12], max: [0.86, 2.38, -0.2], res: [6, 7, 7], from: [0, 1.4, -1.25], room: [[-0.95, 0, -2.2], [0.95, 2.45, -0.12]] };
/** The lamps of the old car, each baked on its own (scripts/bake/abandoned/light.mjs), one after another in light.bin. */
export const LAMPS = ['shaft', 'tube', 'door'];

const [NX, NY, NZ] = GRID.res, COUNT = NX * NY * NZ, SIZE = COUNT * 27;
const { fromHalfFloat, toHalfFloat } = THREE.DataUtils;

/**
 * Bounced light that follows the lamps. Light adds up, so the grid of the moment is a mix of the baked ones, worked
 * out probe by probe: where the car is new again it holds the light of the good car, taken from that car's own bake.
 */
export class MixedGrid extends LightGrid {
  constructor(bytes, cab) {
    super(GRID, new ArrayBuffer(SIZE * 2));
    const all = bytes ? new Uint16Array(bytes) : [];
    this.lamps = LAMPS.map((_, l) => Float32Array.from({ length: SIZE }, (_, i) => fromHalfFloat(all[l * SIZE + i] ?? 0)));
    this.good = fromCab(cab);
    this.half = new Uint16Array(SIZE);
    this.last = '';
    this.where = [];
    const p = new THREE.Vector3();
    for (let i = 0; i < COUNT; i++) this.where.push(this.getProbePosition(i % NX, Math.floor(i / NX) % NY, Math.floor(i / (NX * NY)), p).toArray());
    // where each stored number goes in the texture, whose first and last layers are doubled
    const layers = NZ + 2;
    this.slots = [];
    for (let t = 0; t < 7; t++) for (let l = 0; l < layers; l++) for (let i = 0; i < NX * NY; i++) for (let c = 0; c < 4; c++) {
      if (t * 4 + c < 27) this.slots.push(((t * layers + l) * NX * NY + i) * 4 + c, (Math.min(Math.max(l - 1, 0), NZ - 1) * NX * NY + i) * 27 + t * 4 + c);
    }
  }

  /** levels: brightness of each old lamp; power: of the new ones; ember: warm light carried by front A. */
  mix(levels, power, ember) {
    const A = U.uFrontA.value, B = U.uFrontB.value;
    const key = [...levels, power, ember, A.w, B.w].map((v) => v.toFixed(2)).join();
    if (key === this.last) return;
    this.last = key;
    const { half, lamps, good, where } = this, resting = A.w < 0 && B.w < 0;
    for (let i = 0; i < COUNT; i++) {
      const [x, y, z] = where[i], k = resting ? 1 : ageAt(x, y, z), o = i * 27;
      const l0 = levels[0] * k, l1 = levels[1] * k, l2 = levels[2] * k, g = power * (1 - k);
      let warm = 0;
      if (ember > 0) {
        warm = ember * Math.exp(-3.2 * Math.abs(A.w - Math.hypot(x - A.x, y - A.y, z - A.z)));
      }
      for (let j = 0; j < 27; j++) {
        let v = lamps[0][o + j] * l0 + lamps[1][o + j] * l1 + lamps[2][o + j] * l2 + good[o + j] * g;
        if (j < 3) v += warm * (j === 0 ? 1.0 : j === 1 ? 0.48 : 0.15);
        half[o + j] = toHalfFloat(v);
      }
    }
    const out = this.texture.image.data, s = this.slots;
    for (let i = 0; i < s.length; i += 2) out[s[i]] = half[s[i + 1]];
    this.texture.needsUpdate = true;
  }
}

/** The good car's own grid, turned to face it (x and z change sign) and read off at our probes. */
function fromCab({ bytes, spec }) {
  const src = new Uint16Array(bytes), [mx, my, mz] = spec.res, out = new Float32Array(SIZE);
  const FLIP = [1, 1, -1, -1, -1, -1, 1, 1, 1]; // 1, y, z, x, xy, yz, zz, xz, xx-yy
  const at = (v, a, n) => { const f = THREE.MathUtils.clamp((v - spec.min[a]) / (spec.max[a] - spec.min[a]), 0, 1) * (n - 1), i = Math.min(Math.floor(f), n - 2); return [i, f - i]; };
  const step = (a, i) => GRID.min[a] + ((GRID.max[a] - GRID.min[a]) * i) / (GRID.res[a] - 1);
  for (let iz = 0; iz < NZ; iz++) for (let iy = 0; iy < NY; iy++) for (let ix = 0; ix < NX; ix++) {
    const [x, fx] = at(-step(0, ix), 0, mx), [y, fy] = at(step(1, iy), 1, my), [z, fz] = at(-step(2, iz), 2, mz), o = ((iz * NY + iy) * NX + ix) * 27;
    for (let c = 0; c < 8; c++) {
      const cx = c & 1, cy = (c >> 1) & 1, cz = c >> 2;
      const w = (cx ? fx : 1 - fx) * (cy ? fy : 1 - fy) * (cz ? fz : 1 - fz), s = (((z + cz) * my + y + cy) * mx + x + cx) * 27;
      for (let j = 0; j < 27; j++) out[o + j] += w * fromHalfFloat(src[s + j]) * FLIP[Math.floor(j / 3)];
    }
  }
  return out;
}
