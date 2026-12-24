import * as THREE from 'three';
import { LightGrid } from '../core/gi.js';

/**
 * Bakes a floor's LightGrid in the page (development only, driven by scripts/bake/gi.mjs).
 *
 * Each probe looks around the room in all directions; the first pass sees surfaces lit directly by the
 * lamps, every further pass sees them lit by the pass before as well, adding a bounce. A world says what
 * to change while it is baked with `world.gi = { spec, prepare }`: `prepare` switches lamp shadows on,
 * hides what moves, and returns a function that puts everything back.
 */
const FACE = 24, N = THREE.DataUtils;
const dirs = [], weights = [];
{
  let total = 0;
  for (let f = 0; f < 6; f++) for (let y = 0; y < FACE; y++) for (let x = 0; x < FACE; x++) {
    const c = ((x + 0.5) / FACE) * 2 - 1, r = 1 - ((y + 0.5) / FACE) * 2; // three's cube faces are left-handed
    const v = [[1, r, -c], [-1, r, c], [c, 1, -r], [c, -1, r], [c, r, 1], [-c, r, -1]][f];
    const l = Math.hypot(...v), w = 1 / (l * l * l);
    dirs.push(v.map((k) => k / l)); weights.push(w); total += w;
  }
  weights.forEach((w, i) => { weights[i] = (w * 4 * Math.PI) / total; });
}
const basis = dirs.map(([x, y, z]) => [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)]);

export function startBake(renderer, world) {
  const { spec, prepare } = world.gi, scene = world.scene, [nx, ny, nz] = spec.res;
  const existing = scene.children.filter((o) => o.isLightProbeGrid);
  existing.forEach((o) => scene.remove(o));
  const grid = new LightGrid({ ...spec, from: null });
  grid.setData(new Uint16Array(nx * ny * nz * 27));
  scene.add(grid);
  prepare?.();
  scene.environmentIntensity = 0;
  world.setStencilLevel(0);
  scene.updateMatrixWorld(true);
  renderer.clippingPlanes[0].set(new THREE.Vector3(0, 1, 0), 1e7);
  const rt = new THREE.WebGLCubeRenderTarget(FACE, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cam = new THREE.CubeCamera(0.03, spec.far ?? 80, rt), px = new Uint16Array(FACE * FACE * 4);
  const repeats = !!spec.repeat;
  let next = new Float32Array(nx * ny * nz * 27);
  renderer.shadowMap.needsUpdate = true;
  const clampTo = spec.clamp ?? 12;
  return {
    count: nx * ny * nz,
    async run(from, to) {
      for (let i = from; i < to; i++) {
        const ix = i % nx, iy = Math.floor(i / nx) % ny, iz = Math.floor(i / (nx * ny));
        if (repeats && iy === ny - 1) continue; // the top row is the bottom row of the storey above
        grid.getProbePosition(ix, iy, iz, cam.position);
        renderer.autoClear = true;
        cam.update(renderer, scene);
        const o = i * 27;
        next.fill(0, o, o + 27);
        for (let f = 0; f < 6; f++) {
          renderer.readRenderTargetPixels(rt, 0, 0, FACE, FACE, px, f);
          for (let k = 0; k < FACE * FACE; k++) {
            const s = f * FACE * FACE + k, w = weights[s], b = basis[s];
            for (let c = 0; c < 3; c++) {
              const v = Math.min(N.fromHalfFloat(px[k * 4 + c]), clampTo) * w;
              if (v > 0) for (let q = 0; q < 9; q++) next[o + q * 3 + c] += v * b[q];
            }
          }
        }
      }
    },
    /** This page's part of the pass, and the whole pass once the parts are put together. */
    take(from, to) { return Array.from(next.subarray(from * 27, to * 27)); },
    finishPass(all) {
      next = Float32Array.from(all);
      if (repeats) for (let iz = 0; iz < nz; iz++) next.copyWithin((iz * ny + ny - 1) * nx * 27, iz * ny * nx * 27, (iz * ny + 1) * nx * 27);
      const half = Uint16Array.from(next, (v) => N.toHalfFloat(v));
      grid.setData(half);
      return Array.from(half);
    },
  };
}
