import * as THREE from 'three';
import { Simplex } from '../../core/noise.js';

/* Shared layout of The Deep (gate at the origin, floor side is -z). */

export const DOORWAY = { x: 8.2, z: -15.6 }; // just outside the view from the cab (az ~26 deg)
// anchor local -z (viewer side) points back toward the gate
DOORWAY.rot = Math.atan2(DOORWAY.x, DOORWAY.z) + 0.25; // yaw so that local -z faces the gate (slightly turned toward the centre)

export const TEMPLE = {
  x: 0, z: -32, w: 21, d: 16, // stylobate footprint (outer step)
  steps: 3, stepH: 0.38, stepD: 0.85,
};
TEMPLE.front = TEMPLE.z + TEMPLE.d / 2; // -24
TEMPLE.back = TEMPLE.z - TEMPLE.d / 2;
TEMPLE.top = TEMPLE.steps * TEMPLE.stepH;

const S = new Simplex(707);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Height of the stylobate (stepped platform) at x,z (0 outside). */
export function templeHeight(x, z) {
  const dx = Math.abs(x - TEMPLE.x) - TEMPLE.w / 2, dz = Math.abs(z - TEMPLE.z) - TEMPLE.d / 2;
  const inset = -Math.max(dx, dz); // distance inside the outer edge
  if (inset < 0) return 0;
  const k = Math.min(TEMPLE.steps, Math.floor(inset / TEMPLE.stepD) + 1);
  return k * TEMPLE.stepH;
}

/** Sea floor height (without the temple). */
export function terrainHeight(x, z) {
  const r = Math.hypot(x, z);
  // keep the gate threshold and the doorway level
  const dDoor = Math.hypot(x - DOORWAY.x, z - DOORWAY.z);
  const flat = smooth(3.5, 9, r) * smooth(2.6, 6, dDoor);
  if (flat <= 0) return 0;
  let h = S.fbm2(x * 0.035, z * 0.035, 3) * 0.55 + S.noise2(x * 0.13 + 4, z * 0.13) * 0.12;
  // low dune ridges running across the current
  h += Math.sin(x * 0.11 + z * 0.05 + S.noise2(x * 0.02, z * 0.02) * 2.0) * 0.18;
  h *= flat;
  // sand drifts banked against the temple
  const tx = Math.abs(x - TEMPLE.x) - TEMPLE.w / 2, tz = Math.abs(z - TEMPLE.z) - TEMPLE.d / 2;
  const td = Math.max(tx, tz);
  if (td > -1 && td < 4) h += (1 - smooth(-1, 4, td)) * 0.35 * (0.5 + 0.5 * S.noise2(x * 0.3, z * 0.3)) * flat;
  // the basin walls rise into the murk
  const e = r - 52;
  if (e > 0) h += Math.pow(e, 1.55) * 0.07 * (0.75 + 0.5 * (S.noise2(x * 0.03 + 9, z * 0.03) * 0.5 + 0.5));
  return h;
}

export function groundHeight(x, z) {
  return Math.max(terrainHeight(x, z), templeHeight(x, z));
}

/** true when (x,z) should stay free of props (gate front, doorway, paths, temple). */
export function keepClear(x, z, margin = 0) {
  if (Math.abs(x) < 1.8 + margin && z < 0.6 && z > -4.5 - margin) return true; // gate threshold
  if (Math.hypot(x - DOORWAY.x, z - DOORWAY.z) < 2.6 + margin) return true;
  // the sight line from the doorway approach
  if (Math.abs(x - TEMPLE.x) < TEMPLE.w / 2 + 0.5 + margin && Math.abs(z - TEMPLE.z) < TEMPLE.d / 2 + 0.5 + margin) return true;
  return false;
}

export const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
