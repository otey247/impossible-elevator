/*
 * Where everything stands on the frozen fjord. Plain data and arithmetic, so the offline bakes
 * (scripts/bake/polar) read exactly the same layout as the floor. x right, -z ahead of the gate.
 */
const rad = Math.PI / 180;
const dir = (az, el) => [Math.sin(az * rad) * Math.cos(el * rad), Math.sin(el * rad), -Math.cos(az * rad) * Math.cos(el * rad)];

/** Direction to the moon. The mountain and ship bakes hold its light, so rerun them if this moves. */
export const MOON = dir(44, 14.5);
export const WIND = [0.82, 0, 0.57];
export const DOOR = { x: 15.5, z: -19.5 };

/** Ship frame: x along the keel (bow +x), y up from the ice, z to starboard. */
export const SHIP = { x: -2, z: -92, y: -0.15, yaw: 0.85, roll: 0.075, pitch: 0.02 };
const c = Math.cos(SHIP.yaw), s = Math.sin(SHIP.yaw);
export const shipW = (lx, lz) => [SHIP.x + lx * c + lz * s, SHIP.z - lx * s + lz * c];
export const shipLocal = (x, z) => { const dx = x - SHIP.x, dz = z - SHIP.z; return [dx * c - dz * s, dx * s + dz * c]; };

/** The surveyed square of snow: centre and size in metres, samples along a side. */
export const FIELD = { x: 0, z: -42, size: 160, n: 512 };

/** Refrozen water: a wandering lead from the gate to the ship, and a few smaller openings. [x, z, half width] */
export const LEADS = [
  [[-1.3, -4.4, 2.2], [-1.1, -7, 4.6], [-1.4, -12, 7.6], [-2.2, -20, 10.5], [-3.5, -30, 11.5], [-4.5, -44, 11], [-6, -58, 13.5], [-9, -70, 12.5], [-22, -80, 7], [-42, -86, 5]],
  [[21, -27, 3.5], [24, -34, 6], [28, -44, 5], [38, -52, 3]],
  [[-26, 6, 3], [-22, 14, 6], [-12, 19, 4]],
];

/** Walked routes: gate to gangway, and a branch to the doorway. */
export const TRAILS = [
  [[0.15, -1.2], [1.1, -3.6], [4.4, -6.8], [8.6, -12], [10.6, -20], [10.4, -30], [9.2, -41], [10.2, -55], [8.6, -68], [4.4, -79.5]],
  [[9.2, -13.2], [11.4, -15.6], [13.9, -17.9]],
];

/** Pressure ridges: slabs of sea ice shoved up along these lines. */
export const RIDGES = [
  { pts: [[-78, -108], [-40, -119], [0, -124], [40, -119], [78, -108]], step: 0.75, width: 9, size: 1.7 },
  { pts: [[46, 30], [43, 0], [50, -28], [43, -60], [50, -92]], step: 0.8, width: 6, size: 1.35 },
  { pts: [[-52, 24], [-43, -6], [-50, -38], [-46, -66], [-62, -96]], step: 0.8, width: 6, size: 1.3 },
  { pts: [[-38, 33], [-4, 36], [34, 32]], step: 0.9, width: 5, size: 1.0 },
  // the hero ridge: tall slabs on the left bank with the moon behind them
  { pts: [[-13.5, -21], [-17, -28], [-16.5, -37], [-21, -46]], step: 0.42, width: 4.2, size: 1.75, hero: true },
  { pts: [[15, -39], [19, -46], [18, -54]], step: 0.6, width: 3.4, size: 1.05 },
  // pack ice crowding the bow
  { pts: [shipW(12, -7), shipW(18.5, -4), shipW(20.5, 1.5), shipW(16, 6.5)], step: 0.5, width: 4.2, size: 1.3, bow: true },
];
