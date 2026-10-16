import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Batch, M, flutedShaft, steppedShape, rays, tex, canvas } from './kit.js';
import { mulberry32 } from '../../core/noise.js';
import {
  doorEtchCanvas, directoryCanvas, clockCanvas, dialCanvas, dialAngle, outOfOrderCanvas, lettersCanvas, rugCanvas,
  frondCanvas, keyRackCanvas, glowCanvas, washCanvas, signCanvas,
} from './textures.js';
import { muralCanvas } from './mural.js';

const TAU = Math.PI * 2;

/** Lobby layout (metres). Gate at the origin, door plane z = 0, lobby toward -z. */
export const L = {
  x0: -9, x1: 9, z0: -21, z1: 0, H: 7.6,
  colX: 4.2, colZ: [-4.4, -8.8, -13.2, -17.6], colR: 0.34,
  naveW: 3.0, fanZ: -0.36, fanR: 2.0, medZ: -11, medR: 2.5, rosZ: [-6.6, -15.4],
  chZ: -11,
  win: { x0: -3.6, x1: 3.6, y1: 6.4, z: -21.2 },
  side: { xc: 6.6, w: 2.2, y0: 0.7, y1: 6.0 },
  drum: { r: 1.15, h: 2.62, z: -21.2 },
  gates: [-3.1, 0, 3.1],
  clock: { x: 0, y: 4.25, z: -21.1, r: 0.7 },
  desk: { x: -7.05, z: -11, len: 5.2 },
  bell: new THREE.Vector3(-6.84, 1.105, -10.55),
  gramophone: new THREE.Vector3(8.45, 1.25, -11),
};

const UVS = {
  travertine: { uv: 'world', uvScale: 0.42 },
  stoneBlack: { uv: 'world', uvScale: 0.3 },
  ebony: { uv: 'world', uvScale: 0.55 },
};

export function buildInterior(world, mats, { blob }) {
  const B = new Batch();           // real, mirrored
  const BM = new Batch();          // mirror-only proxies (opaque)
  const BT = new Batch();          // real, transparent / unlit decals (not shadow casters)
  _blobBatch = BT;
  const scene = world.scene;
  const room = new THREE.Group(); room.name = 'lobby-room';
  scene.add(room);
  const animated = {};
  const rnd = mulberry32(1931);

  const add = (key, geo, m, b = B) => b.add(key, geo, m, UVS[key] || {});
  const box = (key, w, h, d, x, y, z, ry = 0, b = B) => add(key, new THREE.BoxGeometry(w, h, d), M(x, y, z, 0, ry, 0), b);
  const cyl = (key, r0, r1, h, x, y, z, seg = 24, b = B) => add(key, new THREE.CylinderGeometry(r0, r1, h, seg), M(x, y, z), b);

  const { x0, x1, z0, z1, H } = L;

  /* ================================================================ */
  /* Floor + brass inlay strips                                        */
  /* ================================================================ */
  {
    const fw = x1 - x0, fd = z1 - z0;
    const g = new THREE.PlaneGeometry(fw, fd, 1, 1);
    g.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(g, mats.floor);
    floor.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    floor.receiveShadow = true;
    floor.castShadow = true;     // keeps the window light off the mirrored world below
    floor.renderOrder = -1;
    floor.name = 'lobby-floor';
    room.add(floor);
    animated.floor = floor;

    const y = 0.0025, w = 0.022;
    const strip = (xa, za, xb, zb, ww = w) => {
      const len = Math.hypot(xb - xa, zb - za);
      const p = new THREE.PlaneGeometry(len, ww); p.rotateX(-Math.PI / 2);
      B.add('inlay', p, M((xa + xb) / 2, y, (za + zb) / 2, 0, -Math.atan2(zb - za, xb - xa), 0));
    };
    const ring = (cx, cz, r, ww = w, a0 = 0, a1 = TAU) => {
      const p = new THREE.RingGeometry(r - ww / 2, r + ww / 2, Math.max(24, Math.round(r * 64)), 1, a0, a1 - a0);
      p.rotateX(-Math.PI / 2);
      B.add('inlay', p, M(cx, y, cz));
    };
    const e = 0.6;
    strip(x0 + e, z0 + e, x1 - e, z0 + e); strip(x0 + e, z1 - e, -1.13, z1 - e); strip(1.13, z1 - e, x1 - e, z1 - e);
    strip(x0 + e, z0 + e, x0 + e, z1 - e); strip(x1 - e, z0 + e, x1 - e, z1 - e);
    for (const s of [-1, 1]) {
      strip(s * L.naveW, z0 + e, s * L.naveW, z1 - e);
      strip(s * (L.naveW - 0.32), z0 + e, s * (L.naveW - 0.32), z1 - e);
    }
    // sunburst fan (rays point into the lobby: -z, i.e. angles PI..2PI in the xz plane)
    // (RingGeometry angles 0..PI map to -z after rotateX(-PI/2))
    ring(0, L.fanZ, L.fanR, w, 0, Math.PI);
    ring(0, L.fanZ, L.fanR - 0.14, 0.016, 0, Math.PI);
    ring(0, L.fanZ, L.fanR * 0.34, 0.016, 0, Math.PI);
    for (let i = 0; i <= 18; i++) {
      const a = Math.PI + (i / 18) * Math.PI;
      const r0 = L.fanR * 0.34, r1 = L.fanR - 0.14;
      strip(Math.cos(a) * r0, L.fanZ + Math.sin(a) * r0, Math.cos(a) * r1, L.fanZ + Math.sin(a) * r1, 0.012);
    }
    // medallion
    for (const r of [L.medR, L.medR - 0.28, L.medR * 0.27, L.medR * 0.22]) ring(0, L.medZ, r, r > 1 ? w : 0.016);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      strip(Math.cos(a) * L.medR * 0.27, L.medZ + Math.sin(a) * L.medR * 0.27, Math.cos(a) * L.medR * 0.86, L.medZ + Math.sin(a) * L.medR * 0.86, 0.012);
    }
    for (const rz of L.rosZ) { ring(0, rz, 0.62, 0.018); ring(0, rz, 0.54, 0.012); }
    // column plinth frames
    for (const sx of [-1, 1]) for (const cz of L.colZ) {
      const cx = sx * L.colX, h = 0.75;
      strip(cx - h, cz - h, cx + h, cz - h); strip(cx - h, cz + h, cx + h, cz + h);
      strip(cx - h, cz - h, cx - h, cz + h); strip(cx + h, cz - h, cx + h, cz + h);
    }
  }

  /* ================================================================ */
  /* Walls                                                             */
  /* ================================================================ */
  const T = 0.3; // wall thickness
  const wallSeg = (xa, xb, za, zb, ya, yb, key = 'travertine') => {
    // axis-aligned wall chunk between (xa,za) and (xb,zb) (one of them has zero extent -> thickness T outward)
    if (za === zb) {
      const out = za === z1 ? T / 2 : -T / 2;
      box(key, xb - xa, yb - ya, T, (xa + xb) / 2, (ya + yb) / 2, za + out);
    } else {
      const out = xa === x1 ? T / 2 : -T / 2;
      box(key, T, yb - ya, zb - za, xa + out, (ya + yb) / 2, (za + zb) / 2);
    }
  };
  // side walls
  wallSeg(x0, x0, z0 - T, z1 + T, 0, H); wallSeg(x1, x1, z0 - T, z1 + T, 0, H);
  // elevator wall (hole behind the central gate)
  wallSeg(x0, -1.1, z1, z1, 0, H); wallSeg(1.1, x1, z1, z1, 0, H); wallSeg(-1.1, 1.1, z1, z1, 2.9, H);
  // entrance wall with openings
  {
    const { x1: wx, y1: wy } = L.win, sw = L.side;
    const a = sw.xc - sw.w / 2, b = sw.xc + sw.w / 2;
    for (const s of [-1, 1]) {
      const X = (v) => s * v;
      const seg = (u0, u1, ya, yb) => wallSeg(Math.min(X(u0), X(u1)), Math.max(X(u0), X(u1)), z0, z0, ya, yb);
      seg(b, 9, 0, H); seg(a, b, 0, sw.y0); seg(a, b, sw.y1, H); seg(wx, a, 0, H);
    }
    wallSeg(-wx, wx, z0, z0, wy, H);
  }

  // wainscot (black marble dado), cap rail, frieze, cornice - along all four walls
  const runs = [
    // [xa, za, xb, zb, inward normal x, inward normal z]
    [x0, z1, x0, z0, 1, 0], [x1, z0, x1, z1, -1, 0],
    [x1, z1, 1.1, z1, 0, -1], [-1.1, z1, x0, z1, 0, -1],
    [x0, z0, x1, z0, 0, 1],
  ];
  const along = (xa, za, xb, zb, nx, nz, off, ya, yb, depth, key) => {
    const len = Math.hypot(xb - xa, zb - za);
    const cx = (xa + xb) / 2 + nx * (off + depth / 2), cz = (za + zb) / 2 + nz * (off + depth / 2);
    if (nx !== 0) box(key, depth, yb - ya, len, cx, (ya + yb) / 2, cz);
    else box(key, len, yb - ya, depth, cx, (ya + yb) / 2, cz);
  };
  for (const [xa, za, xb, zb, nx, nz] of runs) {
    const isEntrance = za === z0 && zb === z0;
    if (!isEntrance) {
      along(xa, za, xb, zb, nx, nz, 0, 0, 1.0, 0.04, 'stoneBlack');
      along(xa, za, xb, zb, nx, nz, 0, 0.99, 1.06, 0.07, 'gold');
    }
    along(xa, za, xb, zb, nx, nz, 0, 5.5, 6.1, 0.035, 'ebony');
    along(xa, za, xb, zb, nx, nz, 0.035, 5.5, 5.52, 0.012, 'gold');
    along(xa, za, xb, zb, nx, nz, 0.035, 6.08, 6.1, 0.012, 'gold');
    // cornice ledge + gold lip (cove light sits behind)
    along(xa, za, xb, zb, nx, nz, 0, 6.88, 7.0, 0.42, 'plaster');
    along(xa, za, xb, zb, nx, nz, 0.42, 6.86, 7.08, 0.03, 'gold');
    along(xa, za, xb, zb, nx, nz, 0, 7.0, 7.02, 0.36, 'opal');
    // frieze reeds
    const len = Math.hypot(xb - xa, zb - za), n = Math.floor(len / 0.32);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, px = xa + (xb - xa) * t + nx * 0.04, pz = za + (zb - za) * t + nz * 0.04;
      if (isEntrance && Math.abs(px) < 3.6) continue;
      box('gold', nx ? 0.012 : 0.03, 0.4, nx ? 0.03 : 0.012, px, 5.8, pz);
    }
  }
  // entrance dado only beside the openings
  for (const s of [-1, 1]) {
    for (const [u0, u1] of [[3.6, 5.5], [7.7, 9]]) {
      const xa = s * u0, xb = s * u1;
      box('stoneBlack', Math.abs(xb - xa), 1.0, 0.04, (xa + xb) / 2, 0.5, z0 + 0.02);
      box('gold', Math.abs(xb - xa), 0.07, 0.07, (xa + xb) / 2, 1.025, z0 + 0.035);
    }
  }

  // pilasters: black marble with gold reeds and stepped capitals
  const pilaster = (x, z, nx, nz) => {
    const w = 0.72, d = 0.14;
    const px = x + nx * d / 2, pz = z + nz * d / 2;
    const sx = nx ? d : w, sz = nx ? w : d;
    box('stoneBlack', sx, 5.5, sz, px, 2.75, pz);
    box('stoneBlack', nx ? d + 0.06 : w + 0.1, 0.34, nx ? w + 0.1 : d + 0.06, x + nx * (d + 0.06) / 2, 0.17, z + nz * (d + 0.06) / 2);
    box('gold', nx ? d + 0.07 : w + 0.12, 0.04, nx ? w + 0.12 : d + 0.07, x + nx * (d + 0.07) / 2, 0.36, z + nz * (d + 0.07) / 2);
    for (const o of [-0.2, 0, 0.2]) {
      const rx = x + nx * (d + 0.008) + (nx ? 0 : o), rz = z + nz * (d + 0.008) + (nx ? o : 0);
      box('gold', nx ? 0.016 : 0.035, 3.9, nx ? 0.035 : 0.016, rx, 0.5 + 1.2 + 1.95, rz);
    }
    // stepped capital
    for (let k = 0; k < 3; k++) {
      const ww = w + 0.06 + k * 0.08, dd = d + 0.03 + k * 0.04;
      box(k % 2 ? 'stoneBlack' : 'gold', nx ? dd : ww, 0.1, nx ? ww : dd, x + nx * dd / 2, 5.55 + k * 0.1, z + nz * dd / 2);
    }
    box('stoneBlack', nx ? d : w, 0.7, nx ? w : d, px, 6.2, pz);
  };
  for (const z of [...L.colZ, -0.75, -20.25]) { pilaster(x0, z, 1, 0); pilaster(x1, z, -1, 0); }
  for (const x of [-4.85, 4.85, -8.25, 8.25]) pilaster(x, z1, 0, -1);
  for (const x of [-L.colX, L.colX]) pilaster(x, z0, 0, 1);

  /* ================================================================ */
  /* Ceiling: coffers, beams, gold sunburst over the chandelier         */
  /* ================================================================ */
  {
    const cg = new THREE.PlaneGeometry(x1 - x0, z1 - z0); cg.rotateX(Math.PI / 2);
    add('plaster', cg, M(0, H, (z0 + z1) / 2));
    const bd = 0.42, bw = 0.6;
    for (const x of [-L.colX, L.colX]) { box('plaster', bw, bd, z1 - z0, x, H - bd / 2, (z0 + z1) / 2); box('gold', 0.03, 0.02, z1 - z0, x - bw / 2 + 0.04, H - bd - 0.005, (z0 + z1) / 2); box('gold', 0.03, 0.02, z1 - z0, x + bw / 2 - 0.04, H - bd - 0.005, (z0 + z1) / 2); }
    for (const z of L.colZ) { box('plaster', x1 - x0, bd, bw, 0, H - bd / 2, z); box('gold', x1 - x0, 0.02, 0.03, 0, H - bd - 0.005, z - bw / 2 + 0.04); box('gold', x1 - x0, 0.02, 0.03, 0, H - bd - 0.005, z + bw / 2 - 0.04); }
    // coffer frames in each bay (stepped dark recess with a gold rim)
    const xs = [x0 + 0.42, -L.colX, L.colX, x1 - 0.42];
    const zs = [z1 - 0.42, ...L.colZ, z0 + 0.42];
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
      const xa = xs[i] + 0.35, xb = xs[i + 1] - 0.35, za = zs[j] - 0.35, zb = zs[j + 1] + 0.35;
      const cx = (xa + xb) / 2, cz = (za + zb) / 2, w = xb - xa, d = za - zb;
      if (w < 0.5 || d < 0.5) continue;
      const centre = i === 1 && Math.abs(cz - L.chZ) < 1;
      if (centre) continue;
      for (const [ww, dd, yy, key] of [[w, d, H - 0.004, 'plasterDark'], [w - 0.3, d - 0.3, H - 0.008, 'plaster']]) {
        const p = new THREE.PlaneGeometry(ww, dd); p.rotateX(Math.PI / 2);
        add(key, p, M(cx, yy, cz));
      }
      for (const [ww, dd] of [[w, d], [w - 0.3, d - 0.3]]) {
        box('gold', ww, 0.02, 0.025, cx, H - 0.02, cz - dd / 2); box('gold', ww, 0.02, 0.025, cx, H - 0.02, cz + dd / 2);
        box('gold', 0.025, 0.02, dd, cx - ww / 2, H - 0.02, cz); box('gold', 0.025, 0.02, dd, cx + ww / 2, H - 0.02, cz);
      }
      // small rosette
      cyl('gold', 0.12, 0.16, 0.05, cx, H - 0.03, cz, 16);
    }
    // the chandelier bay: big sunburst medallion
    const sm = M(0, H - 0.012, L.chZ, Math.PI / 2, 0, 0);
    rays(B, 'gold', sm, { n: 48, r0: 0.5, r1: 1.75, w: 0.035, d: 0.012, a0: 0, a1: TAU * (47 / 48), taper: true });
    for (const r of [0.48, 1.85, 1.95]) {
      const t = new THREE.TorusGeometry(r, 0.022, 6, 96); t.rotateX(Math.PI / 2);
      add('gold', t, M(0, H - 0.02, L.chZ));
    }
    const dm = new THREE.CircleGeometry(2.1, 64); dm.rotateX(Math.PI / 2);
    add('plasterDark', dm, M(0, H - 0.003, L.chZ));
  }

  /* ================================================================ */
  /* Columns                                                           */
  /* ================================================================ */
  const shaftG = flutedShaft(L.colR, 5.0, 20, 0.024, 1, 4);
  const sleeveG = flutedShaft(L.colR + 0.025, 1.1, 20, 0.02, 1, 4);
  for (const sx of [-1, 1]) for (const z of L.colZ) {
    const x = sx * L.colX;
    box('stoneBlack', 0.98, 0.3, 0.98, x, 0.15, z);
    box('gold', 0.92, 0.04, 0.92, x, 0.32, z);
    box('stoneBlack', 0.86, 0.22, 0.86, x, 0.45, z);
    add('gold', sleeveG, M(x, 0.56, z));
    cyl('gold', L.colR + 0.05, L.colR + 0.05, 0.06, x, 1.69, z, 32);
    add('stoneBlack', shaftG, M(x, 1.72, z));
    cyl('gold', L.colR + 0.03, L.colR + 0.03, 0.05, x, 5.4, z, 32);
    cyl('gold', L.colR + 0.07, L.colR + 0.02, 0.12, x, 6.78, z, 32);
    cyl('stoneBlack', L.colR + 0.12, L.colR + 0.12, 0.08, x, 6.88, z, 32);
    box('gold', 0.92, 0.05, 0.92, x, 6.95, z);
    box('stoneBlack', 0.86, 0.22, 0.86, x, 7.08, z);
    // sunburst fan bracket on the capital (nave side)
    rays(B, 'gold', M(x - sx * 0.44, 6.6, z, 0, -sx * Math.PI / 2, 0), { n: 7, r0: 0.04, r1: 0.32, w: 0.02, d: 0.01, a0: 0.25, a1: Math.PI - 0.25, taper: true });
    world.addCircle(x, z, 0.55);
    addBlob(room, blob, x, z, 2.2, 2.2, 0.75);
  }

  /* ================================================================ */
  /* Entrance: sunburst window-wall, clock, revolving door, side windows */
  /* ================================================================ */
  const glassPanes = [];
  {
    const zf = z0 + 0.06; // mullions sit just inside the wall face
    const { x1: wx, y1: wy } = L.win;
    // frame
    box('stoneBlack', 0.22, wy + 0.2, 0.36, -wx - 0.11, wy / 2, z0 - 0.12);
    box('stoneBlack', 0.22, wy + 0.2, 0.36, wx + 0.11, wy / 2, z0 - 0.12);
    box('stoneBlack', wx * 2 + 0.44, 0.24, 0.36, 0, wy + 0.12, z0 - 0.12);
    for (const s of [-1, 1]) box('gold', 0.04, wy, 0.05, s * (wx + 0.005), wy / 2, zf);
    box('gold', wx * 2, 0.04, 0.05, 0, wy - 0.005, zf);
    // transom + verticals below it
    const ty = 3.1;
    box('gold', wx * 2, 0.12, 0.12, 0, ty, z0 - 0.1);
    for (const s of [-1, 1]) {
      box('gold', 0.08, ty, 0.12, s * 1.32, ty / 2, z0 - 0.1);
      box('gold', 0.06, ty, 0.1, s * 2.46, ty / 2, z0 - 0.1);
      box('gold', wx - 1.32, 0.05, 0.08, s * (1.32 + wx) / 2, 0.95, z0 - 0.1);
      box('stoneBlack', wx - 1.32, 0.24, 0.16, s * (1.32 + wx) / 2, 0.12, z0 - 0.1);
    }
    // sunburst mullions radiating from the clock
    const cx = L.clock.x, cy = L.clock.y, cr = L.clock.r;
    const rayCount = 13;
    for (let i = 0; i < rayCount; i++) {
      const a = (i / (rayCount - 1)) * Math.PI;
      const ca = Math.cos(a), sa = Math.sin(a);
      let t = 99;
      if (Math.abs(ca) > 1e-4) t = Math.min(t, wx / Math.abs(ca));
      if (sa > 1e-4) t = Math.min(t, (wy - cy) / sa);
      const r0 = cr + 0.12, len = t - r0;
      if (len <= 0.05) continue;
      const bx = new THREE.BoxGeometry(len, 0.05, 0.08);
      add('gold', bx, M(cx + ca * (r0 + len / 2), cy + sa * (r0 + len / 2), z0 - 0.1, 0, 0, a));
    }
    // lower half rays down to the transom
    for (const a of [-0.35, -Math.PI + 0.35]) {
      const ca = Math.cos(a), sa = Math.sin(a), r0 = cr + 0.12, len = (cy - ty) / -sa - r0;
      if (len > 0.05) add('gold', new THREE.BoxGeometry(len, 0.05, 0.08), M(cx + ca * (r0 + len / 2), cy + sa * (r0 + len / 2), z0 - 0.1, 0, 0, a));
    }
    // concentric arcs, clipped to the window rectangle
    for (const R of [1.55, 2.35, 3.2]) {
      const n = 64;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI, am = (a0 + a1) / 2;
        const px = cx + Math.cos(am) * R, py = cy + Math.sin(am) * R;
        if (Math.abs(px) > wx - 0.03 || py > wy - 0.03) continue;
        const seg = 2 * R * Math.sin((a1 - a0) / 2) + 0.004;
        add('gold', new THREE.BoxGeometry(seg, 0.035, 0.06), M(px, py, z0 - 0.08, 0, 0, am + Math.PI / 2));
      }
    }
    // clock: bezel, opal face, hands
    {
      const bez = new THREE.TorusGeometry(cr + 0.06, 0.06, 12, 64);
      add('gold', bez, M(cx, cy, z0 + 0.02));
      add('stoneBlack', new THREE.CylinderGeometry(cr + 0.02, cr + 0.02, 0.1, 64), M(cx, cy, z0 - 0.02, Math.PI / 2, 0, 0));
      rays(B, 'gold', M(cx, cy, z0 + 0.035), { n: 60, r0: cr + 0.13, r1: cr + 0.3, w: 0.018, d: 0.01, a0: 0, a1: TAU * 59 / 60, taper: true });
      const faceMat = new THREE.MeshStandardMaterial({ map: clockCanvas(), emissiveMap: null, color: 0xffffff, emissive: new THREE.Color(1, 0.9, 0.72), emissiveIntensity: 0.42, roughness: 0.3 });
      faceMat.emissiveMap = faceMat.map;
      const face = new THREE.Mesh(new THREE.CircleGeometry(cr, 64), faceMat);
      face.position.set(cx, cy, z0 + 0.035);
      room.add(face);
      animated.clockFace = face;
      const handMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0c, metalness: 0.6, roughness: 0.35 });
      const mkHand = (len, w, tail = 0.08) => {
        const s = new THREE.Shape();
        s.moveTo(-w / 2, -tail); s.lineTo(w / 2, -tail); s.lineTo(w * 0.35, len * 0.8); s.lineTo(0, len); s.lineTo(-w * 0.35, len * 0.8); s.closePath();
        const g = new THREE.ShapeGeometry(s);
        const m = new THREE.Mesh(g, handMat);
        m.position.set(cx, cy, z0 + 0.04);
        room.add(m);
        return m;
      };
      animated.hourHand = mkHand(cr * 0.55, 0.06);
      animated.minHand = mkHand(cr * 0.82, 0.04);
      animated.minHand.position.z += 0.004;
      const sec = mkHand(cr * 0.88, 0.012, 0.15);
      sec.material = new THREE.MeshStandardMaterial({ color: 0x7a1010, roughness: 0.5 });
      sec.position.z += 0.008;
      animated.secHand = sec;
      add('gold', new THREE.CylinderGeometry(0.03, 0.03, 0.02, 16), M(cx, cy, z0 + 0.056, Math.PI / 2, 0, 0));
    }
    glassPanes.push({ w: wx * 2, h: wy, x: 0, y: wy / 2, z: z0 - 0.16 });

    // side windows with stepped gold mullions, drapes
    const sw = L.side;
    for (const s of [-1, 1]) {
      const xc = s * sw.xc, hh = sw.y1 - sw.y0, yc = (sw.y0 + sw.y1) / 2;
      box('stoneBlack', sw.w + 0.3, 0.16, 0.42, xc, sw.y0 - 0.02, z0 + 0.0);
      box('gold', sw.w + 0.34, 0.03, 0.44, xc, sw.y0 + 0.07, z0 + 0.0);
      for (const o of [-1, 1]) box('gold', 0.05, hh, 0.06, xc + o * sw.w / 2, yc, zf);
      box('gold', sw.w, 0.05, 0.06, xc, sw.y1, zf);
      for (const o of [-0.37, 0.37]) box('gold', 0.04, hh, 0.08, xc + o, yc, z0 - 0.1);
      for (const yy of [2.0, 3.35, 4.6]) box('gold', sw.w, 0.04, 0.08, xc, yy, z0 - 0.1);
      rays(B, 'gold', M(xc, 4.62, z0 - 0.09), { n: 7, r0: 0.15, r1: 1.05, w: 0.03, d: 0.06, a0: 0.12, a1: Math.PI - 0.12 });
      const arc = new THREE.TorusGeometry(0.62, 0.02, 6, 48, Math.PI); add('gold', arc, M(xc, 4.62, z0 - 0.09));
      glassPanes.push({ w: sw.w, h: hh, x: xc, y: yc, z: z0 - 0.16 });
      // curtain rod + drapes
      const rod = new THREE.CylinderGeometry(0.025, 0.025, sw.w + 1.6, 12); rod.rotateZ(Math.PI / 2);
      add('gold', rod, M(xc, 6.35, z0 + 0.25));
      for (const o of [-1, 1]) {
        add('drape', drapeGeometry(1.15, 6.25, o), M(xc + o * (sw.w / 2 + 0.15), 0, z0 + 0.22));
        add('gold', new THREE.SphereGeometry(0.06, 10, 8), M(xc + o * (sw.w / 2 + 0.6), 2.45, z0 + 0.25));
      }
    }
    // window light catchers: dark reveal behind glass so nothing leaks
    // revolving door
    buildRevolvingDoor(B, add, box, cyl, mats, room, animated, world);
  }

  /* ================================================================ */
  /* Elevator bank: deco crests, dials, inert gates, ropes, directory  */
  /* ================================================================ */
  {
    const etch = doorEtchCanvas();
    const leftT = tex(etch, { clamp: true }); leftT.repeat.set(0.5, 1); leftT.offset.set(0, 0);
    const rightT = tex(etch, { clamp: true }); rightT.repeat.set(0.5, 1); rightT.offset.set(0.5, 0);
    const etchMat = (t) => new THREE.MeshStandardMaterial({ map: t, metalness: 1, roughness: 0.3, color: 0xffffff, envMapIntensity: 1.2 });
    animated.etchLeft = etchMat(leftT); animated.etchRight = etchMat(rightT);
    const dialT = dialCanvas();
    const dialMat = new THREE.MeshStandardMaterial({ map: dialT, emissiveMap: dialT, emissive: new THREE.Color(1, 0.88, 0.7), emissiveIntensity: 0.9, alphaTest: 0.5, roughness: 0.4 });
    const needleMat = new THREE.MeshStandardMaterial({ color: 0x120c08, roughness: 0.4, metalness: 0.4 });
    animated.needles = [];
    const leafL = [], leafR = [], dialFaces = [], oooGeos = [];
    const GW = 2.2, GH = 2.9, GD = 0.34, colW = (GW - 0.9) / 2;
    const crestShape = steppedShape(GW + 0.24, 1.2, 3, 0.26);
    const crestG = new THREE.ExtrudeGeometry(crestShape, { depth: 0.3, bevelEnabled: false });
    const crestEdge = new THREE.ExtrudeGeometry(steppedShape(GW + 0.36, 1.26, 3, 0.26), { depth: 0.04, bevelEnabled: false });
    for (const gx of L.gates) {
      const real = gx === 0;
      // crest above the gate
      add('stoneBlack', crestG, M(gx, GH - 0.02, -0.3));
      add('gold', crestEdge, M(gx, GH - 0.06, -0.06));
      // gold bands framing the gate
      for (const s of [-1, 1]) box('gold', 0.06, GH, 0.04, gx + s * (GW / 2 + 0.06), GH / 2, -0.02);
      // dial
      const dial = new THREE.Group();
      dial.position.set(gx, GH + 0.2, -0.31);
      dial.rotation.y = Math.PI;
      room.add(dial);
      const dw = 0.76, dh = dw * 300 / 512;
      dial.updateMatrix();
      const fg = new THREE.PlaneGeometry(dw, dh); fg.translate(0, dh / 2 - dh * (24 / 300), 0); fg.applyMatrix4(dial.matrix);
      dialFaces.push(fg);
      add('gold', new THREE.TorusGeometry(0.385, 0.025, 8, 48, Math.PI), new THREE.Matrix4().multiplyMatrices(dial.matrix.compose(dial.position, dial.quaternion, dial.scale), M(0, 0, -0.005)));
      add('gold', new THREE.BoxGeometry(0.82, 0.035, 0.04), new THREE.Matrix4().multiplyMatrices(dial.matrix, M(0, -0.01, -0.005)));
      rays(B, 'gold', new THREE.Matrix4().multiplyMatrices(dial.matrix, M(0, 0, -0.012)), { n: 11, r0: 0.44, r1: 0.92, w: 0.025, d: 0.012, a0: 0.12, a1: Math.PI - 0.12, taper: true });
      const ng = new THREE.BoxGeometry(0.3, 0.012, 0.006).toNonIndexed(); ng.translate(0.15, 0, 0);
      const hg = new THREE.CylinderGeometry(0.03, 0.03, 0.012, 16).toNonIndexed(); hg.rotateX(Math.PI / 2);
      const needle = new THREE.Mesh(mergeGeometries([ng, hg]), needleMat);
      needle.position.set(0, 0, 0.012);
      dial.add(needle);
      const stuck = gx < 0 ? dialAngle('44') - 0.25 : -0.08;
      needle.rotation.z = real ? dialAngle('L') : stuck;
      animated.needles.push({ needle, real, angle: needle.rotation.z });

      if (real) {
        // proxy of the real gate for the mirrored world
        gateShell(BM, (key, geo, m) => BM.add(key, geo, m, UVS[key] || {}), gx, { doors: false });
        continue;
      }
      // inert gate: same build as the live landing, closed doors
      gateShell(B, add, gx, { doors: true });
      for (const side of [-1, 1]) {
        // seen from the lobby: anchor -x is the viewer's right
        const lg = new THREE.PlaneGeometry(0.462, 2.095); lg.rotateY(Math.PI); lg.translate(gx + side * 0.225, 2.1 / 2, -0.34 * 0.55 - 0.014);
        (side < 0 ? leafR : leafL).push(lg);
      }
      // velvet rope + stanchions
      const posts = [gx - 0.85, gx + 0.85];
      for (const px of posts) {
        cyl('gold', 0.13, 0.15, 0.04, px, 0.02, -1.15, 24);
        cyl('gold', 0.022, 0.022, 0.92, px, 0.5, -1.15, 12);
        add('gold', new THREE.SphereGeometry(0.045, 16, 10), M(px, 0.98, -1.15));
      }
      const pts = [];
      for (let k = 0; k <= 16; k++) { const t = k / 16; pts.push(new THREE.Vector3(posts[0] + (posts[1] - posts[0]) * t, 0.92 - Math.sin(t * Math.PI) * 0.22, -1.15)); }
      add('velvet', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.022, 8), null);
      world.addBox(M(gx, 0.5, -1.15), new THREE.Vector3(1.9, 1, 0.3));
      world.addBox(M(gx, 1.45, -0.17), new THREE.Vector3(2.2, 2.9, 0.34));
      // OUT OF ORDER sign hanging from the rope
      const og = new THREE.PlaneGeometry(0.42, 0.25);
      og.applyMatrix4(M(gx, 0.58, -1.17, -0.06, Math.PI + (gx < 0 ? 0.05 : -0.04), gx < 0 ? 0.03 : -0.05));
      oooGeos.push(og);
      addBlob(room, blob, gx, -1.15, 2.2, 0.6, 0.35);
    }
    {
      const leafMesh = (geos, mat) => { const m = new THREE.Mesh(mergeGeometries(geos), mat); m.name = 'inert-leaves'; room.add(m); };
      leafMesh(leafL, animated.etchLeft); leafMesh(leafR, animated.etchRight);
      room.add(new THREE.Mesh(mergeGeometries(dialFaces), dialMat));
      room.add(new THREE.Mesh(mergeGeometries(oooGeos), new THREE.MeshStandardMaterial({ map: outOfOrderCanvas(), roughness: 0.35, metalness: 0.1 })));
    }
    // a gilded sunburst rising over the live gate, reeded panels over the inert ones
    {
      const cy = 4.1;
      rays(B, 'gold', M(0, cy, -0.035), { n: 25, r0: 0.62, r1: 1.34, w: 0.035, d: 0.02, a0: 0.1, a1: Math.PI - 0.1, taper: true });
      for (const [r, t] of [[0.56, 0.025], [1.42, 0.03], [1.5, 0.015]]) add('gold', new THREE.TorusGeometry(r, t, 6, 64, Math.PI), M(0, cy, -0.03));
      for (const gx of [-3.1, 3.1]) {
        box('stoneBlack', 1.3, 1.22, 0.04, gx, 4.78, -0.02);
        for (let k = -4; k <= 4; k++) box('gold', 0.035, 1.08 - Math.abs(k) * 0.07, 0.02, gx + k * 0.13, 4.78 - Math.abs(k) * 0.035, -0.045);
        box('gold', 1.38, 0.035, 0.05, gx, 5.405, -0.03); box('gold', 1.38, 0.035, 0.05, gx, 4.155, -0.03);
      }
    }
    // torchere light panels between the gates
    for (const px of [-1.55, 1.55]) {
      box('opal', 0.22, 1.7, 0.03, px, 1.75, -0.03);
      box('gold', 0.3, 0.05, 0.08, px, 0.88, -0.04); box('gold', 0.3, 0.05, 0.08, px, 2.62, -0.04);
      for (const o of [-0.13, 0.13]) box('gold', 0.025, 1.78, 0.06, px + o, 1.75, -0.04);
      for (let k = 0; k < 5; k++) box('gold', 0.22, 0.012, 0.045, px, 1.05 + k * 0.38, -0.05);
      BT.add('wash', new THREE.PlaneGeometry(1.2, 2.6), M(px, 3.3, -0.01));
    }
    // directory board
    {
      const dx = 6.65, dy = 1.72;
      const dirMat = new THREE.MeshStandardMaterial({ map: tex(directoryCanvas(), { clamp: true }), roughness: 0.85 });
      const felt = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.4), dirMat);
      felt.position.set(dx, dy, -0.052); felt.rotation.y = Math.PI;
      room.add(felt);
      animated.directory = felt;
      box('gold', 1.16, 0.07, 0.07, dx, dy + 0.735, -0.04); box('gold', 1.16, 0.07, 0.07, dx, dy - 0.735, -0.04);
      box('gold', 0.07, 1.54, 0.07, dx - 0.545, dy, -0.04); box('gold', 0.07, 1.54, 0.07, dx + 0.545, dy, -0.04);
      box('stoneBlack', 1.1, 1.48, 0.04, dx, dy, -0.02);
      const crest = new THREE.ExtrudeGeometry(steppedShape(1.0, 0.3, 3, 0.14), { depth: 0.05, bevelEnabled: false });
      add('gold', crest, M(dx, dy + 0.77, -0.08));
      rays(B, 'gold', M(dx, dy + 0.78, -0.085), { n: 9, r0: 0.06, r1: 0.26, w: 0.014, d: 0.01, a0: 0.2, a1: Math.PI - 0.2 });
    }
    // mural (the halcyon, a kingfisher over the city) on the other side
    {
      const mx = -6.65, my = 2.55;
      const mm = new THREE.MeshStandardMaterial({ map: tex(muralCanvas(), { clamp: true }), roughness: 0.55, metalness: 0.15 });
      const mural = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 3.1), mm);
      mural.position.set(mx, my, -0.05); mural.rotation.y = Math.PI;
      room.add(mural);
      box('gold', 2.26, 0.08, 0.08, mx, my + 1.59, -0.04); box('gold', 2.26, 0.08, 0.08, mx, my - 1.59, -0.04);
      box('gold', 0.08, 3.26, 0.08, mx - 1.09, my, -0.04); box('gold', 0.08, 3.26, 0.08, mx + 1.09, my, -0.04);
      box('stoneBlack', 2.18, 3.2, 0.04, mx, my, -0.02);
    }
  }

  /* ================================================================ */
  /* Sconces (sunburst uplighters) with wall washes                     */
  /* ================================================================ */
  const sconce = (x, y, z, ry) => {
    const m = M(x, y, z, 0, ry, 0);
    const bowl = new THREE.SphereGeometry(0.17, 20, 8, 0, Math.PI, Math.PI / 2, Math.PI / 2);
    B.add('opal', bowl, new THREE.Matrix4().multiplyMatrices(m, M(0, 0, 0.02, 0, 0, 0, 1, 0.9, 1)));
    B.add('gold', new THREE.TorusGeometry(0.17, 0.012, 6, 24, Math.PI), new THREE.Matrix4().multiplyMatrices(m, M(0, 0, 0.02, Math.PI / 2, 0, 0)));
    rays(B, 'gold', new THREE.Matrix4().multiplyMatrices(m, M(0, 0.02, 0.012)), { n: 11, r0: 0.19, r1: 0.48, w: 0.016, d: 0.01, a0: 0.1, a1: Math.PI - 0.1, taper: true });
    B.add('gold', new THREE.CylinderGeometry(0.03, 0.06, 0.22, 12), new THREE.Matrix4().multiplyMatrices(m, M(0, -0.22, 0.03)));
    BT.add('wash', new THREE.PlaneGeometry(1.5, 1.7), new THREE.Matrix4().multiplyMatrices(m, M(0, 0.82, 0.01)));
  };
  for (const z of [-2.2, -6.6, -15.4, -19.4]) sconce(x0 + 0.01, 3.0, z, Math.PI / 2);
  for (const z of [-2.2, -6.6, -11, -15.4, -19.4]) sconce(x1 - 0.01, 3.0, z, -Math.PI / 2);
  for (const x of [-8.1, 8.1]) sconce(x, 3.0, z0 + 0.01, 0);

  /* ================================================================ */
  /* Reception desk                                                    */
  /* ================================================================ */
  buildReception(B, BT, add, box, cyl, mats, room, animated, world, blob);

  /* ================================================================ */
  /* Lounge: rug, club chairs, table, gramophone, palms                 */
  /* ================================================================ */
  buildLounge(B, add, box, cyl, mats, room, animated, world, blob, rnd);

  /* ================================================================ */
  /* Chandelier                                                        */
  /* ================================================================ */
  buildChandelier(B, add, cyl, mats, room, animated);

  /* ---------------- build batches ---------------- */
  const realMats = {
    stoneBlack: mats.stoneBlack, gold: mats.gold, goldSatin: mats.goldSatin, inlay: mats.inlay, travertine: mats.travertine, ebony: mats.ebony,
    plaster: mats.plaster, plasterDark: mats.plasterDark, onyx: mats.onyx, bulb: mats.bulb, opal: mats.opal, leather: mats.leather,
    lacquer: mats.lacquer, velvet: mats.velvet, drape: mats.drape, paper: mats.paper, glassDark: mats.glassDark, greenGlass: mats.greenGlass,
    bakelite: mats.bakelite, soil: mats.soil, trunk: mats.trunk, suitcase: mats.suitcase, suitcase2: mats.suitcase2, palm: mats.palm,
  };
  const built = B.build(realMats, room);
  for (const k of ['bulb', 'opal', 'palm']) if (built[k]) built[k].castShadow = k === 'palm';
  const washMat = new THREE.MeshBasicMaterial({ map: washCanvas(), color: new THREE.Color(0.55, 0.36, 0.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const decals = BT.build({ wash: washMat, blob, ...realMats }, room, { cast: false, receive: false });
  if (decals.blob) decals.blob.renderOrder = 2;
  const proxies = BM.build(realMats, null, { cast: false, receive: false });

  return { built, decals, proxies, glassPanes, animated, room };
}

/* ------------------------------------------------------------------ */

let _blobBatch = null;
/** Contact shadow under furniture (batched into one transparent mesh). */
export function addBlob(parent, mat, x, z, sx, sz, opacity = 0.7, ry = 0) {
  const g = new THREE.PlaneGeometry(sx, sz); g.rotateX(-Math.PI / 2);
  _blobBatch.add('blob', g, M(x, 0.004, z, 0, ry, 0));
}

/** Reverse winding + normals (to see the inside of a lathe). */
function flipGeometry(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i += 3) {
    for (const a of [p, n, uv]) { if (!a) continue; for (let c = 0; c < a.itemSize; c++) { const t = a.array[(i + 1) * a.itemSize + c]; a.array[(i + 1) * a.itemSize + c] = a.array[(i + 2) * a.itemSize + c]; a.array[(i + 2) * a.itemSize + c] = t; } }
  }
  for (let i = 0; i < n.array.length; i++) n.array[i] *= -1;
  return g;
}

/** Drape with folds, gathered by a tie-back at ~2.4 m. side = -1 left / +1 right of the window. */
function drapeGeometry(w, h, side) {
  const g = new THREE.PlaneGeometry(w, h, 28, 40);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) + h / 2; // 0..h
    const u = x / w + 0.5;
    // gather towards the tie-back
    const tie = 2.45, k = Math.exp(-Math.pow((y - tie) / 1.6, 2));
    const gx = side < 0 ? (x - w / 2) * (1 - 0.55 * k) + w / 2 : (x + w / 2) * (1 - 0.55 * k) - w / 2;
    const fold = Math.sin(u * Math.PI * 7) * (0.05 + 0.04 * k) + Math.sin(u * Math.PI * 17 + y) * 0.01;
    p.setXYZ(i, gx, y, fold + 0.06);
  }
  g.computeVertexNormals();
  return g;
}

/** Gate shell geometry matching createLanding's freestanding gate (for inert gates / mirror proxies). */
function gateShell(b, add, gx, { doors }) {
  const doorW = 0.9, doorH = 2.1, GW = 2.2, GH = 2.9, GD = 0.34, colW = (GW - doorW) / 2;
  for (const s of [-1, 1]) {
    add('stoneBlack', new RoundedBoxGeometry(colW, GH, GD, 2, 0.012), M(gx + s * (doorW / 2 + colW / 2), GH / 2, -GD / 2));
    add('gold', new THREE.BoxGeometry(0.03, doorH, GD + 0.002), M(gx + s * (doorW / 2 + 0.015), doorH / 2, -GD / 2));
    add('gold', new THREE.BoxGeometry(0.035, doorH + 0.035, 0.02), M(gx + s * (doorW / 2 + 0.05), (doorH + 0.035) / 2, -GD - 0.008));
  }
  add('stoneBlack', new RoundedBoxGeometry(doorW + 0.02, GH - doorH, GD, 2, 0.012), M(gx, doorH + (GH - doorH) / 2, -GD / 2));
  add('gold', new THREE.BoxGeometry(doorW + 0.135, 0.035, 0.02), M(gx, doorH + 0.035 / 2 + 0.018, -GD - 0.008));
  add('gold', new THREE.BoxGeometry(doorW + 0.06, 0.03, GD + 0.12), M(gx, 0, -GD / 2 - 0.04));
  add('stoneBlack', new THREE.BoxGeometry(GW + 0.06, 0.06, GD + 0.06), M(gx, 0.03, -GD / 2));
  if (doors) add('gold', new THREE.BoxGeometry(doorW + 0.02, doorH, 0.02), M(gx, doorH / 2, -GD * 0.55));
  else add('opal', new THREE.BoxGeometry(doorW, doorH, 0.02), M(gx, doorH / 2, 0.05));
}

/* ------------------------------------------------------------------ */

function buildRevolvingDoor(B, add, box, cyl, mats, room, animated, world) {
  const { r, h, z } = L.drum;
  // canopy & floor disc
  cyl('stoneBlack', r + 0.16, r + 0.16, 0.3, 0, h + 0.15, z, 48);
  for (const y of [h + 0.01, h + 0.29]) { const t = new THREE.TorusGeometry(r + 0.17, 0.025, 8, 64); t.rotateX(Math.PI / 2); add('gold', t, M(0, y, z)); }
  const disc = new THREE.CircleGeometry(r + 0.02, 48); disc.rotateX(-Math.PI / 2);
  add('stoneBlack', disc, M(0, 0.006, z));
  const rim = new THREE.RingGeometry(r + 0.02, r + 0.07, 64); rim.rotateX(-Math.PI / 2); add('gold', rim, M(0, 0.007, z));
  // enclosure posts
  for (const a of [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4]) cyl('gold', 0.035, 0.035, h, Math.sin(a) * r, h / 2, z + Math.cos(a) * r, 12);
  // enclosure rails
  for (const th0 of [Math.PI / 4, 5 * Math.PI / 4]) for (const y of [0.08, h - 0.04, 1.05]) {
    const t = new THREE.TorusGeometry(r, 0.018, 6, 24, Math.PI / 2);
    t.rotateX(Math.PI / 2); // in xz plane, starting at +x going toward... we rotate by th0 below
    add('gold', t, M(0, y, z, 0, th0, 0));
  }
  // wings (rotating): one gold mesh for all frames, one glass mesh for the panes
  const wings = new THREE.Group();
  wings.position.set(0, 0, z);
  room.add(wings);
  const wingGlass = new THREE.MeshPhysicalMaterial({ color: 0xaab8c0, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
  const frameGeos = [], paneGeos = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    const rot = new THREE.Matrix4().makeRotationY(a);
    const pg = new THREE.PlaneGeometry(r - 0.08, h - 0.12); pg.translate((r - 0.08) / 2 + 0.04, h / 2, 0); pg.applyMatrix4(rot); paneGeos.push(pg);
    for (const [w, hh, x, y] of [[r - 0.06, 0.05, (r - 0.06) / 2 + 0.03, 0.06], [r - 0.06, 0.05, (r - 0.06) / 2 + 0.03, h - 0.06], [0.05, h - 0.1, r - 0.06, h / 2], [r * 0.6, 0.035, r * 0.55, 1.05]]) {
      const bg = new THREE.BoxGeometry(w, hh, 0.04); bg.translate(x, y, 0); bg.applyMatrix4(rot); frameGeos.push(bg);
    }
  }
  const pc = new THREE.CylinderGeometry(0.06, 0.06, h, 16); pc.translate(0, h / 2, 0); frameGeos.push(pc.toNonIndexed());
  const frames = new THREE.Mesh(mergeGeometries(frameGeos.map((g) => (g.index ? g.toNonIndexed() : g))), mats.gold);
  frames.castShadow = true; wings.add(frames);
  const panesM = new THREE.Mesh(mergeGeometries(paneGeos), wingGlass); wings.add(panesM);
  animated.wings = wings;
  // enclosure glass (curved)
  const encl = new THREE.MeshPhysicalMaterial({ color: 0x9fb0b8, roughness: 0.05, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
  {
    const eg = [Math.PI / 4, 5 * Math.PI / 4].map((th0) => { const g = new THREE.CylinderGeometry(r, r, h - 0.1, 24, 1, true, th0, Math.PI / 2); g.translate(0, h / 2, z); return g; });
    room.add(new THREE.Mesh(mergeGeometries(eg), encl));
  }
  world.addCircle(0, z, r + 0.15);
}

/* ------------------------------------------------------------------ */

function buildReception(B, BT, add, box, cyl, mats, room, animated, world, blob) {
  const { x: dx, z: dz, len } = L.desk;
  const fx = dx + 0.42; // front face x
  const zA = dz - len / 2, zB = dz + len / 2;
  // body
  box('stoneBlack', 0.06, 0.98, len, fx, 0.59, dz);
  box('lacquer', 0.06, 0.1, len, fx - 0.04, 0.05, dz);
  for (const y of [0.36, 0.44, 0.52]) box('gold', 0.014, 0.014, len, fx + 0.034, y, dz);
  box('gold', 0.02, 0.03, len, fx + 0.035, 1.03, dz);
  // fluted onyx panels on the front (backlit)
  for (let i = 0; i < 4; i++) {
    const z = zA + 0.55 + i * ((len - 1.1) / 3);
    box('onyx', 0.02, 0.5, 0.44, fx + 0.035, 0.75, z);
    box('gold', 0.03, 0.54, 0.03, fx + 0.04, 0.75, z - 0.235); box('gold', 0.03, 0.54, 0.03, fx + 0.04, 0.75, z + 0.235);
  }
  // rounded ends
  for (const [zz, th] of [[zA, Math.PI / 2], [zB, -Math.PI / 2]]) {
    const g = new THREE.CylinderGeometry(0.42, 0.42, 0.98, 32, 1, false, th, Math.PI);
    add('stoneBlack', g, M(dx, 0.59, zz));
    for (const y of [0.36, 0.44, 0.52]) { const t = new THREE.TorusGeometry(0.427, 0.007, 6, 32, Math.PI); t.rotateX(Math.PI / 2); add('gold', t, M(dx, y, zz, 0, th + Math.PI / 2, 0)); }
    const top = new THREE.CylinderGeometry(0.47, 0.47, 0.06, 32, 1, false, th, Math.PI);
    add('ebony', top, M(dx, 1.1, zz));
  }
  box('stoneBlack', 0.84, 0.98, len, dx, 0.59, dz);
  box('ebony', 0.94, 0.06, len, dx, 1.1, dz);
  box('gold', 0.02, 0.025, len, dx + 0.47, 1.1, dz);
  box('ebony', 0.5, 0.04, len - 0.2, dx - 0.6, 0.8, dz);
  world.addBox(M(dx, 0.6, dz), new THREE.Vector3(0.95, 1.2, len + 0.85));
  addBlob(room, blob, dx + 0.3, dz, 1.6, len + 1.4, 0.7);

  // service bell (interactable) - sits on the counter
  {
    const b = L.bell;
    const bell = new THREE.Group();
    bell.position.copy(b);
    room.add(bell);
    // static parts go into the room batches; only the plunger moves
    add('ebony', new THREE.CylinderGeometry(0.058, 0.062, 0.018, 32), M(b.x, b.y + 0.009, b.z));
    add('gold', new THREE.TorusGeometry(0.058, 0.004, 6, 32), M(b.x, b.y + 0.018, b.z, Math.PI / 2, 0, 0));
    add('gold', new THREE.SphereGeometry(0.052, 32, 16, 0, TAU, 0, Math.PI / 2), M(b.x, b.y + 0.02, b.z));
    const sg = new THREE.CylinderGeometry(0.005, 0.005, 0.02, 8).toNonIndexed();
    const kg = new THREE.SphereGeometry(0.011, 12, 8).toNonIndexed(); kg.translate(0, 0.012, 0);
    const plunger = new THREE.Mesh(mergeGeometries([sg, kg]), mats.gold); plunger.position.y = 0.072; bell.add(plunger);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.05; bell.add(hit);
    animated.bell = { group: bell, plunger, hit, press: 0 };
    // card
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.065), new THREE.MeshStandardMaterial({ map: signCanvas([
      { text: 'PLEASE RING', size: 46, y: 0.4, tracking: 6, weight: 800 }, { text: 'for service', size: 34, y: 0.72, weight: 500 },
    ], { w: 512, h: 300, bg: '#efe6d2', fg: '#3a2410' }), roughness: 0.8 }));
    card.position.set(b.x + 0.02, b.y + 0.04, b.z + 0.17); card.rotation.set(-0.25, Math.PI / 2 - 0.35, 0, 'YXZ');
    room.add(card);
  }
  // ledger
  {
    const p = new THREE.Vector3(-6.98, 1.135, -11.55);
    box('suitcase', 0.34, 0.012, 0.46, p.x, p.y - 0.003, p.z);
    const pg = new THREE.PlaneGeometry(0.16, 0.42);
    pg.rotateX(-Math.PI / 2);
    add('paper', pg, M(p.x - 0.008, p.y + 0.006, p.z - 0.085 + 0.0, 0, 0.0, 0.06));
    add('paper', pg, M(p.x - 0.008, p.y + 0.006, p.z + 0.085, 0, 0, -0.06));
    // fountain pen
    add('bakelite', new THREE.CylinderGeometry(0.005, 0.005, 0.13, 8), M(p.x + 0.05, p.y + 0.012, p.z + 0.12, Math.PI / 2, 0.6, 0));
  }
  // candlestick telephone
  {
    const p = new THREE.Vector3(-7.02, 1.13, -9.45);
    add('bakelite', new THREE.CylinderGeometry(0.035, 0.06, 0.05, 24), M(p.x, p.y + 0.025, p.z));
    add('bakelite', new THREE.CylinderGeometry(0.011, 0.013, 0.24, 12), M(p.x, p.y + 0.17, p.z));
    add('bakelite', new THREE.CylinderGeometry(0.03, 0.018, 0.05, 16), M(p.x + 0.025, p.y + 0.3, p.z, 0, 0, -1.1));
    add('gold', new THREE.CylinderGeometry(0.004, 0.004, 0.07, 6), M(p.x - 0.025, p.y + 0.26, p.z, 0, 0, 0.6));
    add('bakelite', new THREE.CylinderGeometry(0.016, 0.02, 0.11, 12), M(p.x - 0.05, p.y + 0.24, p.z));
    add('bakelite', new THREE.TorusGeometry(0.18, 0.004, 4, 24, 1.4), M(p.x - 0.12, p.y + 0.03, p.z + 0.05, Math.PI / 2, 0, 2.5));
  }
  // banker's lamp
  {
    const p = new THREE.Vector3(-7.15, 1.13, -12.75);
    add('gold', new THREE.CylinderGeometry(0.06, 0.07, 0.025, 24), M(p.x, p.y + 0.012, p.z));
    add('gold', new THREE.CylinderGeometry(0.008, 0.008, 0.3, 8), M(p.x, p.y + 0.16, p.z));
    const shade = new THREE.CylinderGeometry(0.075, 0.075, 0.26, 20, 1, true, 0, Math.PI);
    add('greenGlass', shade, M(p.x + 0.02, p.y + 0.33, p.z, 0, 0, Math.PI / 2 + 0.25));
    add('bulb', new THREE.CylinderGeometry(0.018, 0.018, 0.16, 8), M(p.x + 0.03, p.y + 0.31, p.z, Math.PI / 2, 0, 0));
    animated.deskLampPos = new THREE.Vector3(p.x + 0.12, p.y + 0.26, p.z);
  }
  // inkwell, pen stand, a small brass desk sign
  add('gold', new THREE.BoxGeometry(0.1, 0.04, 0.06), M(-6.95, 1.15, -10.0));
  add('glassDark', new THREE.CylinderGeometry(0.02, 0.025, 0.04, 12), M(-6.95, 1.19, -10.0));

  // back wall: onyx panel, letters, key racks
  const wx = L.x0 + 0.03;
  box('onyx', 0.03, 2.7, 3.4, wx, 2.75, dz);
  box('gold', 0.06, 0.07, 3.56, wx + 0.02, 4.13, dz); box('gold', 0.06, 0.07, 3.56, wx + 0.02, 1.37, dz);
  box('gold', 0.06, 2.83, 0.07, wx + 0.02, 2.75, dz - 1.75); box('gold', 0.06, 2.83, 0.07, wx + 0.02, 2.75, dz + 1.75);
  for (let i = 1; i < 4; i++) box('gold', 0.04, 2.7, 0.025, wx + 0.02, 2.75, dz - 1.7 + i * 0.85);
  const letters = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.52), new THREE.MeshStandardMaterial({ map: lettersCanvas('HALCYON HOUSE', { w: 2048, h: 256, size: 168, tracking: 46 }), transparent: true, metalness: 1, roughness: 0.25, color: 0xffd28a, alphaTest: 0.4 }));
  letters.position.set(wx + 0.02, 4.72, dz); letters.rotation.y = Math.PI / 2;
  room.add(letters);
  const keyMat = new THREE.MeshStandardMaterial({ map: keyRackCanvas(), roughness: 0.6 });
  const keyGeos = [];
  for (const kz of [dz - 2.75, dz + 2.75]) {
    box('ebony', 0.3, 2.1, 1.5, wx + 0.15, 2.15, kz);
    const kf = new THREE.PlaneGeometry(1.36, 1.8); kf.rotateY(Math.PI / 2); kf.translate(wx + 0.305, 2.15, kz);
    keyGeos.push(kf);
    box('gold', 0.34, 0.05, 1.56, wx + 0.16, 3.22, kz); box('gold', 0.34, 0.05, 1.56, wx + 0.16, 1.08, kz);
  }
  room.add(new THREE.Mesh(mergeGeometries(keyGeos), keyMat));
  animated.onyxLightPos = new THREE.Vector3(wx + 2.3, 2.9, dz);

  // luggage cart
  {
    const cx = -5.55, cz = -15.6;
    box('ebony', 1.05, 0.06, 0.58, cx, 0.2, cz);
    box('gold', 1.09, 0.03, 0.62, cx, 0.235, cz);
    for (const [ox, oz] of [[-0.45, -0.24], [0.45, -0.24], [-0.45, 0.24], [0.45, 0.24]]) {
      const wgeo = new THREE.TorusGeometry(0.055, 0.02, 8, 16); add('bakelite', wgeo, M(cx + ox, 0.075, cz + oz));
    }
    for (const ox of [-0.5, 0.5]) for (const oz of [-0.26, 0.26]) cyl('gold', 0.014, 0.014, 1.5, cx + ox, 0.98, cz + oz, 10);
    for (const oz of [-0.26, 0.26]) {
      const arc = new THREE.TorusGeometry(0.5, 0.016, 8, 32, Math.PI); add('gold', arc, M(cx, 1.73, cz + oz));
    }
    cyl('gold', 0.016, 0.016, 0.52, cx, 2.23, cz, 8);
    const bar = new THREE.CylinderGeometry(0.016, 0.016, 0.52, 8); bar.rotateX(Math.PI / 2); add('gold', bar, M(cx, 2.23, cz));
    add('suitcase', new RoundedBoxGeometry(0.78, 0.24, 0.46, 2, 0.03), M(cx - 0.05, 0.36, cz, 0, 0.05, 0));
    add('suitcase2', new RoundedBoxGeometry(0.62, 0.2, 0.4, 2, 0.03), M(cx + 0.04, 0.58, cz, 0, -0.1, 0));
    add('suitcase', new RoundedBoxGeometry(0.42, 0.16, 0.3, 2, 0.03), M(cx - 0.02, 0.76, cz, 0, 0.25, 0));
    add('suitcase2', new THREE.CylinderGeometry(0.17, 0.17, 0.24, 24), M(cx + 0.28, 0.98, cz, 0, 0, 0));
    for (const [ox, y, w] of [[-0.05, 0.36, 0.78], [0.04, 0.58, 0.62]]) add('gold', new THREE.BoxGeometry(0.04, 0.03, 0.01), M(cx + ox, y + 0.05, cz + 0.205 + (w > 0.7 ? 0.03 : 0)));
    world.addBox(M(cx, 0.6, cz), new THREE.Vector3(1.15, 1.2, 0.7));
    addBlob(room, blob, cx, cz, 1.7, 1.1, 0.7);
  }
}

/* ------------------------------------------------------------------ */

function buildLounge(B, add, box, cyl, mats, room, animated, world, blob, rnd) {
  const cx = 6.2, cz = -11;
  // rug
  const rugMat = new THREE.MeshStandardMaterial({ map: rugCanvas(), roughness: 1 });
  const rug = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.012, 4.8), rugMat);
  rug.position.set(cx, 0.006, cz); rug.receiveShadow = true;
  room.add(rug);
  animated.rug = rug;
  // coffee table
  cyl('lacquer', 0.52, 0.52, 0.03, cx, 0.45, cz, 48);
  { const t = new THREE.TorusGeometry(0.52, 0.012, 8, 64); t.rotateX(Math.PI / 2); add('gold', t, M(cx, 0.45, cz)); }
  cyl('gold', 0.06, 0.06, 0.4, cx, 0.24, cz, 16);
  cyl('lacquer', 0.3, 0.34, 0.05, cx, 0.03, cz, 32);
  cyl('gold', 0.2, 0.22, 0.04, cx, 0.07, cz, 32);
  // ashtray + newspaper + matchbox
  cyl('gold', 0.07, 0.06, 0.025, cx + 0.18, 0.478, cz - 0.12, 20);
  add('paper', new THREE.BoxGeometry(0.3, 0.008, 0.4), M(cx - 0.12, 0.47, cz + 0.08, 0, 0.4, 0));
  world.addCircle(cx, cz, 0.6);
  // club chairs
  const chair = (x, z, ry) => {
    const m = M(x, 0, z, 0, ry, 0);
    const P = (geo, mm, key = 'leather') => B.add(key, geo, new THREE.Matrix4().multiplyMatrices(m, mm));
    P(new RoundedBoxGeometry(0.82, 0.3, 0.82, 3, 0.06), M(0, 0.25, 0));
    P(new RoundedBoxGeometry(0.6, 0.16, 0.64, 3, 0.06), M(0, 0.46, 0.05));
    P(new RoundedBoxGeometry(0.82, 0.62, 0.22, 3, 0.08), M(0, 0.68, -0.32, -0.12, 0, 0));
    for (const s of [-1, 1]) P(new RoundedBoxGeometry(0.17, 0.5, 0.82, 3, 0.075), M(s * 0.33, 0.55, 0.0));
    for (const [ox, oz] of [[-0.33, -0.33], [0.33, -0.33], [-0.33, 0.33], [0.33, 0.33]]) P(new THREE.CylinderGeometry(0.03, 0.022, 0.1, 10), M(ox, 0.05, oz), 'gold');
    // brass nailhead line along the arms fronts
    for (const s of [-1, 1]) P(new THREE.BoxGeometry(0.17, 0.012, 0.012), M(s * 0.33, 0.3, 0.41), 'gold');
    world.addCircle(x, z, 0.5);
    addBlob(room, blob, x, z, 1.2, 1.2, 0.75, ry);
  };
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    const x = cx + Math.cos(a) * 1.25, z = cz + Math.sin(a) * 1.25;
    chair(x, z, Math.atan2(cx - x, cz - z) + (rnd() - 0.5) * 0.25);
  }
  // gramophone on a cabinet against the right wall
  {
    const g = L.gramophone, kx = 8.62, kz = cz;
    box('ebony', 0.6, 0.9, 1.1, kx, 0.45, kz);
    box('gold', 0.62, 0.03, 1.12, kx, 0.9, kz);
    box('lacquer', 0.62, 0.08, 1.12, kx, 0.04, kz);
    for (const o of [-0.25, 0.25]) box('gold', 0.02, 0.12, 0.02, kx - 0.31, 0.6, kz + o);
    box('ebony', 0.42, 0.14, 0.42, kx - 0.05, 0.98, kz);
    // turntable + record (spins)
    const plat = new THREE.Group(); plat.position.set(kx - 0.05, 1.056, kz); room.add(plat);
    const rec = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.006, 40), new THREE.MeshPhysicalMaterial({ color: 0x050505, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.2 }));
    plat.add(rec);
    const lab = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.007, 24), new THREE.MeshStandardMaterial({ color: 0x7a1a14, roughness: 0.6 }));
    lab.position.set(0, 0.001, 0); plat.add(lab);
    animated.record = plat;
    // tone arm
    add('gold', new THREE.CylinderGeometry(0.006, 0.006, 0.24, 8), M(kx - 0.13, 1.08, kz + 0.1, 0, 0, Math.PI / 2 - 0.15));
    add('gold', new THREE.CylinderGeometry(0.015, 0.015, 0.05, 12), M(kx - 0.2, 1.07, kz + 0.17));
    // horn: flared lathe
    const pts = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; pts.push(new THREE.Vector2(0.012 + Math.pow(t, 3.2) * 0.3, t * 0.62)); }
    const horn = new THREE.LatheGeometry(pts, 40);
    horn.scale(1, 1, 1);
    const hm = new THREE.Matrix4().multiplyMatrices(M(kx - 0.15, 1.08, kz - 0.05), M(0, 0.35, Math.PI / 2 - 0.45));
    B.add('gold', horn, hm);
    B.add('gold', flipGeometry(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p.x * 0.985, p.y + 0.003)), 40)), hm);
    add('gold', new THREE.CylinderGeometry(0.012, 0.012, 0.18, 8), M(kx - 0.12, 1.12, kz - 0.06, 0, 0, Math.PI / 2 - 0.45));
    // small deco lamp on the cabinet
    cyl('gold', 0.05, 0.07, 0.03, kx, 0.93, kz - 0.42, 16);
    cyl('gold', 0.008, 0.008, 0.28, kx, 1.07, kz - 0.42, 8);
    add('opal', new THREE.SphereGeometry(0.09, 20, 14), M(kx, 1.27, kz - 0.42, 0, 0, 0, 1, 1.15, 1));
    animated.loungeLampPos = new THREE.Vector3(kx - 0.25, 1.35, kz - 0.42);
    world.addBox(M(kx, 0.5, kz), new THREE.Vector3(0.65, 1, 1.15));
    addBlob(room, blob, kx, kz, 1.0, 1.6, 0.8);
  }
  // potted palms
  const frondT = frondCanvas();
  mats.palm = new THREE.MeshStandardMaterial({ map: frondT, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, color: new THREE.Color(0.75, 0.85, 0.7) });
  const palm = (x, z, s = 1, seed = 1) => {
    const r = mulberry32(seed);
    // urn: black lacquer with gold bands
    const prof = [[0.0, 0], [0.22, 0], [0.24, 0.05], [0.2, 0.12], [0.26, 0.5], [0.32, 0.74], [0.34, 0.78], [0.3, 0.8]].map(([a, b]) => new THREE.Vector2(a * s, b * s));
    add('lacquer', new THREE.LatheGeometry(prof, 32), M(x, 0, z));
    for (const y of [0.13, 0.7]) { const t = new THREE.TorusGeometry((y > 0.5 ? 0.315 : 0.205) * s, 0.012 * s, 6, 32); t.rotateX(Math.PI / 2); add('gold', t, M(x, y * s, z)); }
    const so = new THREE.CircleGeometry(0.29 * s, 24); so.rotateX(-Math.PI / 2); add('soil', so, M(x, 0.76 * s, z));
    // stems + fronds
    const n = 11 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + r() * 0.4;
      const tilt = 0.25 + r() * 0.55;
      const len = (1.3 + r() * 0.7) * s;
      const base = new THREE.Vector3(x + Math.cos(a) * 0.05, 0.76 * s, z + Math.sin(a) * 0.05);
      const stemLen = 0.5 * s + r() * 0.5 * s;
      const top = base.clone().add(new THREE.Vector3(Math.cos(a) * Math.sin(tilt) * stemLen, Math.cos(tilt) * stemLen, Math.sin(a) * Math.sin(tilt) * stemLen));
      const stem = new THREE.CylinderGeometry(0.008 * s, 0.014 * s, stemLen, 5);
      const dir = top.clone().sub(base).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      B.add('trunk', stem, new THREE.Matrix4().compose(base.clone().lerp(top, 0.5), q, new THREE.Vector3(1, 1, 1)));
      // frond: curved strip, arching outward and down
      const seg = 10, fw = 0.55 * s;
      const g = new THREE.PlaneGeometry(fw, len, 1, seg);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const v = p.getY(k) / len + 0.5; // 0..1 along frond
        const u = p.getX(k) / fw;          // -0.5..0.5 across
        const arch = Math.sin(v * Math.PI * 0.85) * 0.35 * len - v * v * 0.55 * len;
        const out = v * len * 0.9;
        const curl = Math.abs(u) * 0.18 * s * (0.3 + v); // leaflets droop to the sides
        p.setXYZ(k, u * fw * (1 - v * 0.25), arch - curl, out);
      }
      g.computeVertexNormals();
      const yaw = -a + Math.PI / 2;
      const fm = new THREE.Matrix4().compose(top, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1));
      fm.multiply(M(0, 0, 0, -(tilt - 0.4) * 0.6, 0, (r() - 0.5) * 0.5));
      B.add('palm', g, fm);
    }
    world.addCircle(x, z, 0.4 * s);
    addBlob(room, blob, x, z, 1.4 * s, 1.4 * s, 0.7);
  };
  palm(8.25, -8.55, 1.05, 3); palm(8.25, -13.45, 1.0, 5);
  palm(-2.95, -19.85, 1.15, 7); palm(2.95, -19.85, 1.15, 9);
  palm(7.75, -1.35, 1.1, 11); palm(-7.75, -1.35, 1.1, 13);
  palm(-8.25, -16.6, 1.0, 15); palm(8.25, -17.9, 1.0, 17);
}

/* ------------------------------------------------------------------ */

function buildChandelier(B, add, cyl, mats, room, animated) {
  const cx = 0, cz = L.chZ, H = L.H;
  const tiers = [
    { r: 0.72, y: 5.85, n: 8, strands: 32, beads: 4 },
    { r: 1.18, y: 5.1, n: 12, strands: 48, beads: 5 },
    { r: 1.62, y: 4.38, n: 16, strands: 64, beads: 6 },
  ];
  // canopy, rod, crown
  cyl('gold', 0.42, 0.34, 0.06, cx, H - 0.03, cz, 32);
  cyl('gold', 0.26, 0.2, 0.06, cx, H - 0.09, cz, 32);
  cyl('gold', 0.022, 0.022, H - 0.1 - 6.35, cx, (H - 0.1 + 6.35) / 2, cz, 10);
  for (let i = 0; i < 5; i++) add('gold', new THREE.TorusGeometry(0.035, 0.008, 6, 12), M(cx, 6.5 + i * 0.12, cz, 0, i * 1.57, 0));
  { const t = new THREE.TorusGeometry(0.5, 0.02, 8, 48); t.rotateX(Math.PI / 2); add('gold', t, M(cx, 6.32, cz)); }
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; add('gold', new THREE.ConeGeometry(0.025, 0.16, 6), M(cx + Math.cos(a) * 0.5, 6.42, cz + Math.sin(a) * 0.5)); }
  // stem with stepped knots
  cyl('gold', 0.045, 0.045, 6.35 - 3.98, cx, (6.35 + 3.98) / 2, cz, 16);
  for (const [y, r] of [[6.3, 0.11], [5.85, 0.14], [5.1, 0.16], [4.38, 0.19], [4.05, 0.12]]) { cyl('gold', r, r * 0.8, 0.07, cx, y, cz, 24); cyl('gold', r * 0.7, r, 0.05, cx, y - 0.06, cz, 24); }
  add('gold', new THREE.SphereGeometry(0.06, 16, 10), M(cx, 3.92, cz));

  const beadM = [], prismM = [];
  const tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const bead = (x, y, z, s = 1, list = beadM) => { e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3); q.setFromEuler(e); sc.set(s, s * 1.25, s); list.push(new THREE.Matrix4().compose(pos.set(x, y, z), q, sc)); };
  const prism = (x, y, z, s = 1) => { e.set(0, Math.random() * 3, 0); q.setFromEuler(e); sc.set(s, s, s); prismM.push(new THREE.Matrix4().compose(pos.set(x, y, z), q, sc)); };
  const bulbs = [];
  for (const t of tiers) {
    const ringG = new THREE.TorusGeometry(t.r, 0.024, 8, 96); ringG.rotateX(Math.PI / 2);
    add('gold', ringG, M(cx, t.y, cz));
    const band = new THREE.CylinderGeometry(t.r, t.r, 0.07, 96, 1, true);
    add('gold', band, M(cx, t.y - 0.05, cz));
    // spokes + candles
    for (let i = 0; i < t.n; i++) {
      const a = (i / t.n) * TAU + (t.n === 12 ? 0.13 : 0);
      const ex = cx + Math.cos(a) * t.r, ez = cz + Math.sin(a) * t.r;
      const len = t.r - 0.05;
      const sp = new THREE.CylinderGeometry(0.012, 0.016, len, 6); sp.rotateZ(Math.PI / 2);
      add('gold', sp, M(cx + Math.cos(a) * (len / 2 + 0.05), t.y - 0.02, cz + Math.sin(a) * (len / 2 + 0.05), 0, -a, 0.08));
      cyl('gold', 0.034, 0.024, 0.03, ex, t.y + 0.03, ez, 12);
      cyl('goldSatin', 0.015, 0.015, 0.11, ex, t.y + 0.1, ez, 10);
      add('bulb', new THREE.SphereGeometry(0.022, 10, 8), M(ex, t.y + 0.18, ez, 0, 0, 0, 1, 1.45, 1));
      bulbs.push(new THREE.Vector3(ex, t.y + 0.18, ez));
      // swag garland to the next spoke
      const a2 = ((i + 1) / t.n) * TAU + (t.n === 12 ? 0.13 : 0);
      const nb = Math.round(t.r * 9);
      for (let k = 1; k < nb; k++) {
        const u = k / nb, aa = a + (a2 - a) * u;
        const sag = Math.sin(u * Math.PI) * (0.1 + t.r * 0.08);
        bead(cx + Math.cos(aa) * t.r * 1.01, t.y - 0.06 - sag, cz + Math.sin(aa) * t.r * 1.01, 0.85);
      }
    }
    // hanging strands with prisms (scalloped hem)
    for (let i = 0; i < t.strands; i++) {
      const a = (i / t.strands) * TAU;
      const n = t.beads + Math.round(1.5 + 1.5 * Math.cos(a * t.n));
      const x = cx + Math.cos(a) * (t.r - 0.015), z = cz + Math.sin(a) * (t.r - 0.015);
      for (let k = 0; k < n; k++) bead(x, t.y - 0.1 - k * 0.042, z, 0.9);
      prism(x, t.y - 0.1 - n * 0.042 - 0.05, z, 1);
    }
  }
  // waterfall from the crown down to the top tier
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * TAU;
    for (let k = 0; k <= 12; k++) {
      const u = k / 12;
      const r = 0.5 + (0.7 - 0.5) * u + Math.sin(u * Math.PI) * 0.06;
      bead(cx + Math.cos(a) * r, 6.28 - u * 0.4, cz + Math.sin(a) * r, 0.8);
    }
  }
  // inner cascade below the bottom tier
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    for (let k = 0; k < 9; k++) {
      const u = k / 8, r = 1.2 * (1 - u) + 0.08;
      bead(cx + Math.cos(a) * r, 4.32 - u * 0.42 - Math.sin(u * Math.PI) * 0.05, cz + Math.sin(a) * r, 0.85);
    }
  }
  prism(cx, 3.7, cz, 2.2);

  const crystal = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.85, 0.86, 0.9), roughness: 0.05, metalness: 0.15, envMapIntensity: 2.2, emissive: new THREE.Color(1, 0.86, 0.66), emissiveIntensity: 0.14, flatShading: true });
  const uTime = { value: 0 };
  crystal.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vSeed = fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        #else
          vSeed = 0.5;
        #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSeed;\nuniform float uTime;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float tw = pow(0.5 + 0.5 * sin(uTime * (0.9 + vSeed * 2.4) + vSeed * 91.0), 22.0);
        totalEmissiveRadiance *= 0.55 + vSeed * 0.6 + tw * 9.0;`);
  };
  crystal.customProgramCacheKey = () => 'lobby-crystal';
  const beadG = new THREE.OctahedronGeometry(0.017, 0);
  const prismG = new THREE.OctahedronGeometry(0.03, 0); prismG.scale(1, 2.8, 1);
  const mk = (g, list) => {
    const im = new THREE.InstancedMesh(g, crystal, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = false;
    room.add(im);
    return im;
  };
  const beads = mk(beadG, beadM);
  const prisms = mk(prismG, prismM);
  // halos on the candle bulbs
  const glowG = new THREE.BufferGeometry().setFromPoints(bulbs);
  const halo = new THREE.Points(glowG, new THREE.PointsMaterial({ map: glowCanvas(), size: 0.26, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(0.36, 0.23, 0.11) }));
  room.add(halo);
  // a soft bloom of light in the air around the chandelier
  const airMat = new THREE.SpriteMaterial({ map: glowCanvas(256, [[0, 'rgba(255,255,255,0.5)'], [0.4, 'rgba(255,255,255,0.12)'], [1, 'rgba(255,255,255,0)']]), color: new THREE.Color(0.075, 0.047, 0.022), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const air = new THREE.Sprite(airMat); air.scale.set(5.5, 5.5, 1); air.position.set(cx, 5.0, cz);
  room.add(air);
  animated.chandelier = { uTime, beads, prisms, halo, air, crystal, bulbs, center: new THREE.Vector3(cx, 4.95, cz) };
}
