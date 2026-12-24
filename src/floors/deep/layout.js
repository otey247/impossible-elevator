import { Simplex } from '../../core/noise.js';

/*
 * Shared layout of The Deep. The gate is at the origin and its floor side is -z. A sand channel
 * winds from the gate to the temple between two reef banks; behind the temple the shelf breaks
 * off into the abyss. Behind the gate the reef climbs into a kelp forest.
 */

export const DOORWAY = { x: 8.2, z: -15.6 }; // just outside the view from the cab (az ~26 deg)
// anchor local -z (viewer side) points back toward the gate
DOORWAY.rot = Math.atan2(DOORWAY.x, DOORWAY.z) + 0.25; // yaw so that local -z faces the gate (slightly turned toward the centre)

export const TEMPLE = {
  x: 0.4, z: -34.5, w: 31, d: 17, // stylobate footprint (outer step)
  steps: 3, stepH: 0.46, stepD: 1.0,
};
TEMPLE.front = TEMPLE.z + TEMPLE.d / 2; // -26
TEMPLE.back = TEMPLE.z - TEMPLE.d / 2;
TEMPLE.top = TEMPLE.steps * TEMPLE.stepH;

/** The toppled head of the temple's statue: x, z, yaw, and the radius to keep clear. */
export const HEAD = { x: -3.1, z: -15.4, r: 2.3 };

const S = new Simplex(707);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Middle of the sand channel at depth z. */
export const channelX = (z) => 0.35 * Math.sin(z * 0.42) + 1.5 * smooth(-6, -14, z) - 1.4 * smooth(-17, -25, z);

/* Reef mounds by hand near the path: [x, z, radiusX, radiusZ, height] */
export const MOUNDS = [
  [-3.9, -7.6, 2.3, 2.5, 1.15], [-8.8, -7.2, 4.2, 4.6, 2.7], [-14.5, -12.5, 5.6, 5.4, 4.4], [-10.6, -18.6, 3.4, 3.2, 2.0], [-17, -22, 4.6, 5, 3.6],
  [4.5, -6.4, 2.0, 2.2, 0.95], [9.6, -7.6, 4.0, 3.6, 2.4], [15.5, -11.5, 5.0, 5.0, 4.2], [4.4, -12.2, 1.5, 1.4, 0.6], [16.5, -20, 5.2, 4.4, 3.4], [12.6, -24.6, 2.8, 2.2, 1.5],
  [-1.9, -10.4, 1.3, 1.3, 0.55], [2.4, -5.9, 1.2, 1.4, 0.42], [2.9, -9.7, 1.25, 1.2, 0.5], [-2.05, -4.5, 1.0, 1.1, 0.34], [4.5, -19.6, 1.7, 1.2, 0.75],
  [-3.7, -0.9, 1.5, 1.7, 0.8], [3.9, -0.3, 1.7, 1.9, 0.95], [-7.6, 1.2, 3.2, 3.2, 2.3], [8.0, 2.0, 3.4, 3.4, 2.6], [-1.2, 6.2, 3.6, 2.6, 1.9], [4.2, 8.4, 3.4, 3.0, 2.4], [-6.8, 9.6, 4, 3.4, 3.0],
];

const flatness = (x, z) => {
  const dDoor = Math.hypot(x - DOORWAY.x, z - DOORWAY.z);
  // threshold of the gate, the apron in front of it, and the doorway stay level
  const gate = smooth(1.5, 3.2, Math.hypot(x * 0.95, Math.min(0, z + 2.6), Math.max(0, z)));
  return gate * smooth(2.3, 4.6, dDoor);
};

/** How far beyond the broken edge of the shelf (metres, negative on the shelf). */
export function edgeDistance(x, z) {
  if (z > -34 && Math.abs(x) < 40) return -99; // nowhere near: skip the noise
  const wob = S.noise2(x * 0.06 + 3, z * 0.06) * 3.5 + S.noise2(x * 0.19, z * 0.19 + 7) * 1.4;
  return -z - 46.5 + 0.004 * x * x + wob; // the edge curves back toward the visitor on both sides
}

/** 0 on bare sand .. 1 on living reef, with a ragged rim. */
export function reefness(x, z) {
  let m = 0, near = 2;
  for (const [mx, mz, rx, rz] of MOUNDS) { const a = (x - mx) / rx, b = (z - mz) / rz, d = a * a + b * b; if (d < near) near = d; }
  if (near < 2) m = 1 - smooth(0.72, 1.06, Math.sqrt(near) + S.noise2(x * 0.9, z * 0.9) * 0.16);
  // the flanks of the shelf and the slope behind the gate are all reef
  const out = Math.abs(x - 0.5) - 19.5; // (noise is only looked up where it can matter: this runs for every vertex)
  if (out > -4.5) m = Math.max(m, smooth(0, 3.5, out - S.noise2(x * 0.1, z * 0.1 + 20) * 3 + S.noise2(x * 0.7, z * 0.7) * 1.2));
  if (z > 5) m = Math.max(m, smooth(9.5, 13, z + S.noise2(x * 0.16, 3) * 3 + S.noise2(x * 0.7, z * 0.7)));
  const e = edgeDistance(x, z);
  if (e > -4) m = Math.max(m, smooth(-3.5, -0.8, e + S.noise2(x * 0.8, z * 0.8) * 1.2));
  // the channel itself is swept clean
  if (m === 0) return 0;
  const c = Math.abs(x - channelX(z));
  if (z < 1 && z > -27 && c < 2) m *= smooth(0.95, 1.7, c + S.noise2(x * 1.1, z * 1.1) * 0.25);
  return m * smooth(0.15, 0.6, flatness(x, z));
}

/** Sea floor height (without the temple). */
export function terrainHeight(x, z) {
  const flat = flatness(x, z);
  let h = S.fbm2(x * 0.035, z * 0.035, 2) * 0.5 + Math.sin(x * 0.11 + z * 0.05 + S.noise2(x * 0.02, z * 0.02) * 2.0) * 0.14;
  // reef mounds: steep shoulders, rounded crowns, lumpy
  let m = 0;
  for (const [mx, mz, rx, rz, mh] of MOUNDS) {
    const a = (x - mx) / rx, b = (z - mz) / rz;
    if (a * a + b * b < 1.2544) { const d = Math.sqrt(a * a + b * b), k = 1 - smooth(0.42, 1.12, d + S.noise2(x * 0.55 + mx, z * 0.55) * 0.13); const t = mh * k * (0.86 + 0.14 * (1 - d * d)); m = Math.max(m, t) + Math.min(m, t) * 0.12; }
  }
  // banks along both flanks, falling away toward the abyss
  const out = Math.abs(x - 0.5) - 18.5, side = out > -3 ? out - S.noise2(x * 0.1, z * 0.1 + 20) * 3 : -1;
  if (side > 0) m = Math.max(m, (smooth(0, 9, side) * 5.2 + Math.max(0, side - 9) * 0.22) * (0.45 + 0.55 * smooth(-46, -16, z)) * (0.8 + 0.3 * S.noise2(x * 0.07, z * 0.07)));
  const back = z > 6 ? z - 9.5 + S.noise2(x * 0.16, 3) * 3 : -1;
  if (back > 0) m = Math.max(m, smooth(0, 9, back) * 4.0 + Math.max(0, back - 6) * 0.34);
  if (m > 0.02) {
    const k = Math.min(1, m);
    m += k * (S.noise2(x * 0.8, z * 0.8) * 0.2 + S.noise2(x * 2.1 + 5, z * 2.1) * 0.1);
  }
  h = (h + Math.max(0, m)) * flat;
  // sand drifts banked against the temple
  const tx = Math.abs(x - TEMPLE.x) - TEMPLE.w / 2, tz = Math.abs(z - TEMPLE.z) - TEMPLE.d / 2, td = Math.max(tx, tz);
  if (td > -1 && td < 4) h += (1 - smooth(-1, 4, td)) * 0.4 * (0.5 + 0.5 * S.noise2(x * 0.3, z * 0.3)) * flat;
  // the shelf breaks off
  const e = edgeDistance(x, z);
  if (e > -3) {
    const t = e + 3;
    h -= 0.045 * t * t * smooth(0, 6, t) + (e > 4 ? (e - 4) * 1.35 : 0) + (e > 0 ? Math.abs(S.noise2(x * 0.13, z * 0.09 + 40)) * Math.min(6, e * 0.8) : 0);
  }
  return Math.max(h, -85);
}

/** Height of the stylobate (stepped platform) at x,z (0 outside). */
export function templeHeight(x, z) {
  const inset = -Math.max(Math.abs(x - TEMPLE.x) - TEMPLE.w / 2, Math.abs(z - TEMPLE.z) - TEMPLE.d / 2);
  return inset < 0 ? -1e3 : Math.min(TEMPLE.steps, Math.floor(inset / TEMPLE.stepD) + 1) * TEMPLE.stepH;
}

export const groundHeight = (x, z) => Math.max(terrainHeight(x, z), templeHeight(x, z));

/** true when (x,z) should stay free of props (gate front, doorway, path, temple). */
export function keepClear(x, z, margin = 0) {
  if (Math.abs(x) < 1.5 + margin && z < 0.6 && z > -4.5 - margin) return true; // gate threshold
  if (Math.hypot(x - DOORWAY.x, z - DOORWAY.z) < 2.0 + margin) return true;
  if (z < 0 && z > TEMPLE.front && Math.abs(x - channelX(z)) < 0.95 + margin) return true;
  // the way across to the doorway
  if (z < -11.5 - margin && z > -17 && x > 0 && x < DOORWAY.x) return true;
  if (Math.hypot(x - HEAD.x, z - HEAD.z) < HEAD.r + margin) return true;
  return Math.abs(x - TEMPLE.x) < TEMPLE.w / 2 + 0.4 + margin && Math.abs(z - TEMPLE.z) < TEMPLE.d / 2 + 0.4 + margin;
}
