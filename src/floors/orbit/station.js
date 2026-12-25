import * as THREE from 'three';
import { clipShader } from '../common.js';
import { V3, M, box, soft, tube, cyl, cylX, cylZ, lathe, beam, scaleUV, setDetail, Kit } from './kit.js';
import { module, fittings, porthole, cupola, truss, wing, crewCapsule, roboticArm, relayDish, spacewalker } from './parts.js';

/*
 * The orbital station: an open platform with a grated balcony ahead of the gate; a laboratory module, nodes
 * and the main truss with eight tracking solar wings behind it; an observation module with a lit cupola to
 * the left and a boom that carries a ninth wing to the right, both framing the view of the Earth.
 */

const PI = Math.PI, UP = V3(0, 1, 0);

export function buildStation(world, mats, lite = false) {
  setDetail(lite ? 0.5 : 1);
  const root = new THREE.Group(), K = new Kit(mats, 12, lite), rnd = K.rnd;
  let walker;
  root.name = 'station';
  world.add(root);
  const colBox = (cx, cz, sx, sz, ry = 0, h = 6) => world.addBox(M(cx, h / 2 - 0.5, cz, 0, ry, 0), V3(sx, h, sz));
  const navPts = [], nav = (x, y, z, c, mode, phase = 0, size = 1) => navPts.push({ p: [x, y, z], c, mode, phase, size });

  /* ---------------- decks ---------------- */
  const slab = (x0, x1, z0, z1) => {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, g = box(w, 0.05, d);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + cx) / 1.2, (p.getZ(i) + cz) / 1.2);
    K.add(mats.deck, g, M(cx, -0.025, cz));
    for (const [a, b, c, e, n] of [[x0, z0, x1, z0, V3(0, 0, -1)], [x0, z1, x1, z1, V3(0, 0, 1)], [x0, z0, x0, z1, V3(-1, 0, 0)], [x1, z0, x1, z1, V3(1, 0, 0)]]) { // channel round the edge
      const p0 = V3(a, -0.13, b), p1 = V3(c, -0.13, e), L = p0.distanceTo(p1);
      K.add(mats.alu, beam(p0, p1, 0.05, 0.24, UP));
      for (const y of [-0.012, -0.245]) K.add(mats.alu, beam(p0.clone().setY(y), p1.clone().setY(y), 0.11, 0.018, UP));
      K.boltsAlong(p0.clone().addScaledVector(n, 0.026), p1.clone().addScaledVector(n, 0.026), n, Math.round(L / 0.4), 0.017);
    }
    for (let x = x0 + 0.6; x < x1; x += 1.2) { K.add(mats.grey, box(0.03, 0.26, d - 0.1), M(x, -0.18, cz)); K.add(mats.grey, box(0.12, 0.02, d - 0.1), M(x, -0.31, cz)); }
  };
  slab(-8, 8, -0.36, 6.4);
  slab(-15, -8, 2.2, 4.0);
  slab(-20.2, -15, 0.4, 5.8);

  // the balcony is bar grating: the Earth shows between your feet
  const bx0 = -2.6, bx1 = 2.6, bz0 = -4.6, bz1 = -0.36, bw = bx1 - bx0, bd = bz1 - bz0, bz = (bz0 + bz1) / 2;
  for (let i = 1, n = Math.round(bw / 0.058); i < n; i++) K.add(mats.grate, box(0.005, 0.032, bd), M(bx0 + bw * i / n, -0.016, bz));
  for (let i = 1, n = Math.round(bd / 0.115); i < n; i++) K.add(mats.grate, box(bw, 0.007, 0.007), M(0, -0.006, bz0 + bd * i / n));
  for (const s of [-1, 1]) K.add(mats.alu, box(0.06, 0.15, bd), M(s * (bx1 - 0.03), -0.072, bz));
  K.add(mats.alu, box(bw, 0.15, 0.06), M(0, -0.072, bz0 + 0.03));
  for (const x of [-1.3, 0, 1.3]) { K.add(mats.grey, box(0.016, 0.2, bd), M(x, -0.135, bz)); K.add(mats.grey, box(0.1, 0.014, bd), M(x, -0.235, bz)); }
  for (const x of [-2.2, 2.2]) K.add(mats.white, tube(V3(x, -0.15, -4.4), V3(x * 0.8, -2.4, 0.2), 0.055, 16));
  K.add(mats.white, tube(V3(-1.76, -2.4, 0.2), V3(1.76, -2.4, 0.2), 0.06, 16));
  K.boltsAlong(V3(-2.5, -0.07, bz0 - 0.002), V3(2.5, -0.07, bz0 - 0.002), V3(0, 0, -1), 14, 0.015);

  /* ---------------- railings: gold handrail, two steel lines, a small light at every foot ---------------- */
  const RAIL = 1.02;
  const railing = (x1, z1, x2, z2, { kick = true, step = 1.5, inner = 1 } = {}) => {
    const a = V3(x1, 0, z1), b = V3(x2, 0, z2), L = a.distanceTo(b), n = Math.max(1, Math.round(L / step)), yaw = -Math.atan2(z2 - z1, x2 - x1);
    for (let i = 0; i <= n; i++) {
      const p = a.clone().lerp(b, i / n), at = (...q) => M(p.x, 0, p.z, 0, yaw, 0).multiply(M(...q));
      K.add(mats.alu, cyl(0.017, RAIL, 12), at(0, RAIL / 2, 0)); K.add(mats.alu, soft(0.13, 0.014, 0.11, 0.005, 1), at(0, 0.008, 0));
      K.add(mats.alu, cyl(0.027, 0.07, 12), at(0, 0.04, 0)); K.add(mats.grey, cyl(0.025, 0.05, 12), at(0, RAIL - 0.03, 0));
      for (const h of [0.36, 0.70]) K.add(mats.grey, cyl(0.022, 0.03, 10), at(0, h, 0));
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) K.bolt(V3(u * 0.048, 0.016, v * 0.038).applyMatrix4(at()), UP, 0.009);
      K.add(mats.led, cyl(0.012, 0.006, 10), at(0, 0.018, 0.047 * inner));
    }
    K.add(mats.rail, tube(a.clone().setY(RAIL), b.clone().setY(RAIL), 0.019, 12, true));
    for (const h of [0.36, 0.70]) K.add(mats.cable, tube(a.clone().setY(h), b.clone().setY(h), 0.0042, 6));
    if (kick) K.add(mats.alu, beam(a.clone().setY(0.055), b.clone().setY(0.055), 0.008, 0.10, UP));
    world.addBox(M((x1 + x2) / 2, 2.5, (z1 + z2) / 2, 0, yaw, 0), V3(L + 0.3, 6, 0.3));
  };
  railing(bx0, bz0, bx1, bz0, { kick: false, step: 1.74 });
  railing(bx0, bz0, bx0, bz1, { kick: false, step: 2 });
  railing(bx1, bz0, bx1, bz1, { kick: false, step: 2 });
  for (const [x1, z1, x2, z2] of [[-8, -0.36, bx0, -0.36], [bx1, -0.36, 8, -0.36], [8, -0.36, 8, 6.4], [-8, -0.36, -8, 2.2], [-8, 4.0, -8, 6.4], [-8, 6.4, 8, 6.4], [-15, 2.2, -8, 2.2], [-15, 4.0, -8, 4.0],
    [-20.2, 0.4, -15, 0.4], [-15, 0.4, -15, 2.2], [-15, 4.0, -15, 5.8], [-20.2, 5.8, -15, 5.8], [-20.2, 0.4, -20.2, 5.8]]) railing(x1, z1, x2, z2);

  const paint = (name, w, x, z, turn = 0, h) => K.decal(name, w, M(x, 0.003, z, -PI / 2, 0, turn), h);
  paint('number', 1.0, 4.0, 1.5, PI, 1.0); paint('hazard', 5.1, 0, -0.55, 0, 0.26);
  paint('tether', 1.8, -4.6, 0.55, PI); paint('line', 6.4, -4.8, 3.1, 0, 0.07); paint('line', 6.8, -11.5, 3.1, 0, 0.07);
  paint('platform', 2.4, 3.4, 5.6, PI); paint('arrow', 0.5, -8.6, 3.1, PI / 2, 0.75);
  for (const [x, z] of [[-6.6, 1.2], [6.9, 1.0], [-16, 1.2]]) { paint('ring', 0.6, x, z, 0, 0.6); K.add(mats.alu, new THREE.TorusGeometry(0.06, 0.011, 8, 24), M(x, 0.055, z, 0, 0.6, 0)); K.add(mats.alu, box(0.08, 0.02, 0.05), M(x, 0.01, z)); }

  /* ---------------- on the balcony: a camera on the rail, a tether reel, a foot restraint ---------------- */
  {
    const c = M(1.86, 1.17, bz0 - 0.02, 0.24, -0.30, 0), at = (...q) => c.clone().multiply(M(...q));
    K.add(mats.grey, soft(0.1, 0.1, 0.09, 0.01), M(1.86, RAIL, bz0)); K.add(mats.alu, cyl(0.018, 0.13, 12), M(1.86, 1.06, bz0));
    K.clad(mats.quilt, soft(0.17, 0.15, 0.26, 0.03, 3), at(), 1.6); K.add(mats.white, cylZ(0.062, 0.2, 32), at(0, 0.005, -0.2)); K.add(mats.alu, cylZ(0.068, 0.02, 32), at(0, 0.005, -0.3));
    K.add(mats.glass, new THREE.CircleGeometry(0.05, 24).rotateY(PI), at(0, 0.005, -0.302)); K.add(mats.dark, soft(0.12, 0.09, 0.02, 0.006), at(0, 0, 0.135)); K.add(mats.led, box(0.012, 0.006, 0.004), at(0.045, 0.035, 0.147));
    K.handrail(V3(-0.05, 0.075, -0.06).applyMatrix4(c), V3(-0.05, 0.075, 0.08).applyMatrix4(c), UP, 0.045, 0.008);
    K.cables([V3(1.86, 1.1, bz0 + 0.12), V3(1.93, 0.8, bz0 + 0.05), V3(1.84, 0.42, bz0 + 0.07), V3(1.96, 0.1, bz0 + 0.04), V3(2.3, 0.02, bz0 + 0.2), V3(2.52, 0.02, bz0 + 1.2), V3(2.5, 0.02, bz1)], V3(0, 0, 1), 2, 0.007, mats.cable);
  }
  {
    const y = RAIL - 0.13, R = M(bx1 - 0.07, y, -1.25, 0, -PI / 2, 0), at = (...q) => R.clone().multiply(M(...q)); // reel, with slack line floating off it
    K.add(mats.white, cylZ(0.1, 0.055, 32), at()); K.add(mats.rail, cylZ(0.07, 0.066, 32), at()); K.add(mats.dark, cylZ(0.03, 0.074, 16), at()); K.boltRing(at(0, 0, 0.028, PI / 2, 0, 0), 0.085, 8, 0.006);
    K.add(mats.alu, box(0.05, 0.16, 0.012), at(0, 0.1, -0.03));
    const pts = []; for (let i = 0; i <= 26; i++) { const t = i / 26, a = t * 9; pts.push(V3(0.1 + t * 0.5 + Math.cos(a) * 0.08 * (0.3 + t), t * 0.3 + Math.sin(a) * 0.08 * (0.3 + t), 0.05 + t * 0.3 + Math.sin(a * 0.7) * 0.05).applyMatrix4(R)); }
    K.add(mats.cable, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.0045, 6));
    const h = pts.at(-1); K.add(mats.alu, new THREE.TorusGeometry(0.028, 0.005, 8, 20), M(h.x - 0.02, h.y + 0.02, h.z, 0.4, 0.7, 0)); K.add(mats.rail, soft(0.022, 0.07, 0.016, 0.005), M(h.x - 0.05, h.y + 0.05, h.z, 0.4, 0.7, 0.6));
  }
  { // tool bag, floating at the end of its strap
    const at = (...q) => M(2.2, 0.34, -3.95, 0.25, 0.5, 0.2).multiply(M(...q));
    K.clad(mats.quilt, soft(0.42, 0.26, 0.24, 0.05, 3), at(), 1.7); K.clad(mats.quilt, soft(0.3, 0.15, 0.05, 0.02), at(0, -0.02, 0.13), 1.7); K.add(mats.red, box(0.424, 0.03, 0.244), at(0, 0.06, 0));
    for (const s of [-1, 1]) K.add(mats.cable, new THREE.TorusGeometry(0.07, 0.008, 6, 20, PI), at(s * 0.08, 0.125, 0));
    K.add(mats.cable, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V3(2.2, 0.48, -3.95), V3(2.36, 0.62, -4.1), V3(2.5, 0.55, -4.35), V3(2.58, 0.7, bz0)]), 24, 0.006, 6));
  }

  { // what people leave: straps on the rail, the checklist, cable ties, a tag nobody has removed; screws, scuffs and a plate on the gate
    const strap = (x, z, turn, w = 0.045) => { const at = (...q) => M(x, RAIL, z, 0, turn, 0).multiply(M(...q)); K.add(mats.strap, new THREE.TorusGeometry(0.0235, 0.0045, 5, 18).scale(1, 1, w / 0.009), at()); K.add(mats.strap, soft(0.004, 0.13, w, 0.002, 1), at(0.024, -0.075, 0, 0, 0, 0.10)); K.add(mats.alu, soft(0.012, 0.022, w + 0.012, 0.003, 1), at(0.030, -0.115, 0, 0, 0, 0.10)); };
    strap(-1.05, bz0, PI / 2); strap(-0.93, bz0, PI / 2 + 0.05); strap(bx1, -2.75, 0); strap(bx0, -3.1, PI);
    const card = M(-1.5, 0.80, bz0 + 0.07, -0.16, PI, 0.10); // floats at the end of a string
    K.add(mats.white, soft(0.142, 0.272, 0.004, 0.002, 1), card.clone()); K.decal('card', 0.14, card.clone().multiply(M(0, 0, -0.0035, 0, PI, 0))); K.decal('card', 0.14, card.clone().multiply(M(0, 0, 0.0035)));
    K.add(mats.cable, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V3(0, 0.13, 0).applyMatrix4(card), V3(-1.47, 0.97, bz0 + 0.04), V3(-1.42, 0.99, bz0 + 0.05), V3(-1.40, RAIL, bz0)]), 14, 0.0022, 5)); K.add(mats.cable, new THREE.TorusGeometry(0.021, 0.0022, 5, 16), M(-1.40, RAIL, bz0, 0, PI / 2, 0));
    const tag = M(bx1 - 0.03, 0.74, -1.62, 0.10, -PI / 2 - 0.2, 0.22); K.add(mats.red, box(0.09, 0.18, 0.002), tag.clone()); K.decal('tag', 0.088, tag.clone().multiply(M(0, 0, 0.0025)), 0.176); K.decal('tag', 0.088, tag.clone().multiply(M(0, 0, -0.0025, 0, PI, 0)), 0.176);
    for (const [x, y, z, turn] of [[1.86, 0.62, bz0 + 0.058, 0.3], [1.90, 0.26, bz0 + 0.056, -0.2], [2.5, 0.022, -3.0, PI / 2], [2.5, 0.022, -2.0, PI / 2], [2.5, 0.022, -1.1, PI / 2]]) { K.add(mats.dark, new THREE.TorusGeometry(0.014, 0.0028, 5, 12), M(x, y, z, turn === PI / 2 ? 0 : PI / 2, 0, turn === PI / 2 ? 0 : turn)); K.add(mats.dark, box(0.003, 0.034, 0.005), M(x + 0.016, y + 0.012, z, 0.4, 0, -0.9)); }
    const face = -0.3425, on = (x, y, turn = 0) => M(x, y, face, 0, PI, 0).multiply(M(0, 0, 0, 0, 0, turn));
    K.decal('plate', 0.30, on(0.79, 1.62, 0.006)); K.decal('serial', 0.42, on(0.78, 2.70)); K.decal('hazard', 0.52, on(-0.785, 0.13), 0.05); K.decal('hazard', 0.52, on(0.785, 0.13), 0.05);
    for (const s of [-1, 1]) for (const [x, y] of [[0.56, 0.24], [1.03, 0.24], [0.56, 1.0], [1.03, 1.0], [0.56, 1.95], [1.03, 1.95], [0.56, 2.80], [1.03, 2.80]]) K.bolt(V3(s * x, y, face), V3(0, 0, -1), 0.0085);
  }

  /* ---------------- pressurised modules ---------------- */
  const LY = 2.5, LZ = 9.0, windows = [], F = PI; // F: the side of a module that looks at the platform
  module(K, M(-9, LY, LZ), 2.2, [['hull', 2.5], ['quilt', 5], ['hull', 3], ['quilt', 5], ['hull', 2.5]], { ends: [2, 2], lines: [F - 0.45, F - 1.15, F + 0.35, F - 1.8], harness: [F - 0.78, F + 0.62] });
  module(K, M(-26, LY, LZ), 2.05, [['quilt', 6], ['hull', 2.4], ['quilt', 5]], { lines: [F - 0.3, F - 1.0, F + 0.5], harness: [F - 0.7] });
  module(K, M(12.6, LY, LZ), 2.05, [['hull', 2.4], ['quilt', 6], ['hull', 4]], { lines: [F - 0.3, F - 1.0, F + 0.5], harness: [F - 0.7] });
  module(K, M(-10.8, LY, 11.4, 0, -PI / 2, 0), 2.05, [['quilt', 5], ['hull', 6]], { ends: [0, 1], lines: [0.4, 2.6], harness: [1.2] });
  for (const s of [-1, 1]) {
    module(K, M(s * 10.8 - 1.8, LY, LZ), 2.35, [['hull', 3.6]], { ends: [0, 0], lines: [F - 0.5, F - 1.2], harness: [] });
    for (const m of [M(s * 10.8, LY, LZ - 2.2, -PI / 2, 0, 0), M(s * 10.8, LY + 2.2, LZ)]) {
      K.add(mats.alu, lathe([[1.05, 0], [1.05, 0.2], [0.95, 0.24], [0.95, 0.4], [1.06, 0.42], [1.06, 0.56], [0.86, 0.58], [0.8, 0.5], [0, 0.5]], 48), m); K.boltRing(M(0, 0.56, 0).premultiply(m), 0.98, 28, 0.02);
    }
  }
  fittings(K, M(-9, LY, LZ), 2.2, 0.6, 17.4, 9, F - 1.6, F - 0.6);
  fittings(K, M(-26, LY, LZ), 2.05, 0.6, 13, 6, F - 1.5, F - 0.2); fittings(K, M(12.6, LY, LZ), 2.05, 0.6, 11.5, 6, F - 1.5, F - 0.2);
  for (const [x, a] of [[-7.7, 0.15], [-3.2, 0.2], [3.2, 0.2], [7.7, 0.15], [-5.0, 0.2], [5.0, 0.2]]) {
    const m = M(x, LY + Math.sin(a) * 2.22, LZ - Math.cos(a) * 2.22, 0, PI, 0).multiply(M(0, 0, 0, -a, 0, 0));
    porthole(K, m); windows.push(V3().setFromMatrixPosition(m));
  }
  const A = M(-9, LY, LZ); // the visitor sees this side from -Z, so the words run toward -X and up is a falling angle
  for (const [x0, x1] of [[4.75, 2.6], [15.4, 13.25]]) { K.wrap('name', A, 2.262, x0, x1, F - 0.60); K.wrap('flight', A, 2.262, x0, x1, F - 0.49); }
  { // airlock hatch facing the platform
    const m = M(0, 2.75, LZ - 2.2, 0, PI, 0), at = (...q) => m.clone().multiply(M(...q));
    K.add(mats.alu, lathe([[0.6, -0.1], [0.6, 0.16], [0.66, 0.2], [0.78, 0.2], [0.84, 0.14], [0.84, -0.3]].reverse().map(([r, y]) => [r, y]), 56).rotateX(PI / 2), m);
    K.add(mats.alu, lathe([[0.84, -0.3], [0.84, 0.14], [0.78, 0.2], [0.66, 0.2], [0.6, 0.16], [0.6, -0.1]], 56).rotateX(PI / 2), m); K.boltRing(at(0, 0, 0.2, PI / 2, 0, 0), 0.72, 24, 0.018);
    K.add(mats.white, cylZ(0.6, 0.12, 48), at(0, 0, 0.0)); for (let i = 0; i < 6; i++) K.add(mats.grey, box(0.05, 0.5, 0.03), at(0, 0, 0.075, 0, 0, i * PI / 3).multiply(M(0, 0.32, 0)));
    K.add(mats.rail, new THREE.TorusGeometry(0.17, 0.014, 8, 32), at(0, -0.2, 0.17)); K.add(mats.rail, box(0.32, 0.02, 0.02), at(0, -0.2, 0.17)); K.add(mats.alu, cylZ(0.03, 0.12, 12), at(0, -0.2, 0.12));
    porthole(K, at(0, 0.22, 0.05), 0.12, false);
    for (const s of [-1, 1]) K.handrail(V3(s * 1.0, -0.45, 0.02).applyMatrix4(m), V3(s * 1.0, 0.5, 0.02).applyMatrix4(m), V3(0, 0, -1), 0.1, 0.017);
    K.decal('caution', 1.0, at(0, 1.05, 0.0, -0.35, 0, 0)); K.decal('serial', 1.3, at(0, -1.0, 0.0, 0.35, 0, 0));
    K.add(mats.dark, soft(0.34, 0.1, 0.14, 0.02), at(0, 1.3, 0.05)); K.add(mats.lamp, box(0.26, 0.012, 0.07), at(0, 1.246, 0.07));
  }
  for (const x of [-6, -2, 2, 6]) { K.add(mats.white, tube(V3(x, -0.25, 6.3), V3(x, 0.6, 7.6), 0.07, 16)); K.add(mats.white, tube(V3(x, -0.3, 3.0), V3(x * 0.9, 0.4, 7.4), 0.06, 16)); }
  for (const [x, z, w, d] of [[-5, 2.5, 1.6, 1.0], [-1.5, 4.5, 2.0, 1.2], [4.5, 1.5, 1.4, 1.4]]) K.clad(mats.gold, soft(w, 0.7, d, 0.06), M(x, -0.7, z), 0.7);

  /* ---------------- ahead, on the left: the observation module and its cupola ---------------- */
  {
    const m = M(-8.3, -2.85, 0.9, 0, PI / 2 + 0.31, 0), r = 2.05, end = V3(17.0, 0, 0).applyMatrix4(m);
    module(K, m, r, [['hull', 3.4], ['quilt', 5], ['hull', 1.6], ['quilt', 5]], { ends: [0, 1], lines: [0.75, 1.35, -0.6], harness: [1.02, 1.8] });
    fittings(K, m, r, 0.8, 9.4, 7, 0.1, 1.5);
    const a = 0.3; cupola(K, m.clone().multiply(M(12.5, Math.sin(a) * (r + 0.09), Math.cos(a) * (r + 0.09), PI / 2 - a, 0, 0)), 1.12);
    for (const [x, b] of [[9.2, 0.12], [2.2, 0.3], [4.6, 0.25]]) porthole(K, m.clone().multiply(M(x, Math.sin(b) * (r + 0.05), Math.cos(b) * (r + 0.05), -b, 0, 0)), 0.22, x > 4);
    for (const [x, z, u, v] of [[-7.6, 1.4, 1.6, 1.2], [-7.6, -0.2, 1.6, 1.2], [-10.4, 2.3, 1.0, -1.1], [-10.4, 2.3, 3.0, -1.1]]) K.add(mats.white, tube(V3(x, -0.3, z), V3(u, 1.6, v).applyMatrix4(m), 0.06, 16));
    nav(end.x, end.y, end.z, [1.0, 0.10, 0.04], 3, 0.2, 0.8);
  }

  /* ---------------- ahead, on the right: a boom and the ninth wing, lit from behind ---------------- */
  {
    const a = V3(7.2, -0.85, 0.5), b = V3(16.2, -1.3, -16.5), d = b.clone().sub(a), L = d.length(); d.normalize();
    const z = V3().crossVectors(d, UP).normalize(), y = V3().crossVectors(z, d), m = new THREE.Matrix4().makeBasis(d, y, z).setPosition(a);
    truss(K, m, L, 0.42, 0.85, { t: 0.055, near: true });
    const top = []; for (let i = 0; i <= 20; i++) top.push(V3(i / 20 * L, 0.45, 0.2).applyMatrix4(m));
    K.cables(top, y, 5, 0.016);
    for (const [x, w, mat] of [[2.6, 0.7, 'hull'], [5.3, 1.3, 'gold'], [9.2, 1.1, 'quilt'], [12.1, 0.8, 'hull'], [15, 1.1, 'quilt']]) { K.clad(mats[mat], soft(w, 0.42, 0.62, 0.05), M(x, 0.67, -0.1).premultiply(m), 1); K.handrail(V3(x - w * 0.35, 0.67, -0.41).applyMatrix4(m), V3(x + w * 0.35, 0.67, -0.41).applyMatrix4(m), z.clone().negate(), 0.07); }
    for (let i = 0; i < 9; i++) K.handrail(V3(1.2 + i * 1.9, 0.44, -0.42).applyMatrix4(m), V3(2.4 + i * 1.9, 0.44, -0.42).applyMatrix4(m), z.clone().negate(), 0.08);
    const J = M(b.x, b.y, b.z);
    K.add(mats.silver, scaleUV(cyl(0.72, 1.1, 40, true), 3, 0.8), M(0, 0.1, 0).premultiply(J)); K.add(mats.alu, cyl(0.78, 0.12, 40), M(0, 0.66, 0).premultiply(J)); K.add(mats.alu, cyl(0.78, 0.12, 40), M(0, -0.46, 0).premultiply(J)); K.boltRing(M(0, 0.72, 0).premultiply(J), 0.68, 28, 0.022);
    K.clad(mats.quilt, soft(1.3, 0.9, 1.1, 0.08, 3), M(0, -0.95, 0).premultiply(J), 0.6);
    wing(K, M(b.x, b.y + 1.9, b.z).multiply(M(0, 0, 0, 0, -0.14, 0)).multiply(M(0, 0, 0, 0.16, 0, 0)).multiply(M(0, 0, 0, 0, 0, -0.16)), 30, 4.4);
    nav(b.x, b.y - 1.6, b.z, [0.1, 1.0, 0.3], 3, 0.7, 0.8);
    // someone is out there on a short tether, on the way from the platform to the boom
    walker = spacewalker(mats); walker.position.set(5.7, 1.0, -4.1); walker.rotation.set(-0.10, 0.92, 0.16); root.add(walker);
    walker.updateMatrix();
    const T = new Kit(mats, 5), home = walker.matrix.clone().invert(), P = (x, y, z) => V3(x, y, z).applyMatrix4(home), hook = V3(1.9, 0.5, -0.42).applyMatrix4(m), hand = walker.position;
    T.add(mats.cable, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([P(hook.x, hook.y, hook.z), P(hook.x - 0.5, hook.y + 0.75, hook.z - 0.7), P(hand.x + 0.7, hand.y + 0.25, hand.z + 0.9), V3(), V3(-0.12, 0.10, 0.05), V3(-0.28, -0.18, 0.02), V3(-0.38, -0.06, 0.2)]), 90, 0.009, 6));
    T.build(walker, { shadow: false });
  }

  /* ---------------- main truss ---------------- */
  const TY = 9.9, TZ = 9.0, TH = 1.5, X0 = -50, LEN = 100, TM = M(X0, TY, TZ);
  truss(K, TM, LEN, TH, 3.125, { t: 0.2 });
  { // what it carries: boxes in blankets and foil, finned radiators, tanks, cable runs
    const front = V3(0, 0, -1), at = (x, y, z) => M(x, TY + y, TZ + z);
    for (let x = X0 + 1.2, k = 0; x < X0 + LEN - 2; k++) {
      const w = 1.1 + rnd() * 1.5, h = 0.7 + rnd() * 0.9, d = 0.5 + rnd() * 0.5, cx = x + w / 2;
      x += w + 0.25 + (rnd() < 0.3 ? 1.4 : rnd() * 0.5);
      if (Math.abs(Math.abs(cx) - 21.5) < 2.2) continue;
      const mat = [mats.quilt, mats.gold, mats.hull, mats.quilt, mats.silver][k % 5], y = (rnd() - 0.4) * 1.1, z = -TH - 0.12 - d / 2;
      if (k % 7 === 3) { for (const s of [-0.5, 0.5]) { K.clad(mats.gold, new THREE.SphereGeometry(0.46, 32, 20), at(cx + s, y, z), 0.8); K.add(mats.alu, cyl(0.48, 0.05, 32), at(cx + s, y, z)); } K.add(mats.white, box(2, 0.1, 0.4), at(cx, y - 0.5, z)); continue; }
      K.clad(mat, soft(w, h, d, 0.07), at(cx, y, z), mat === mats.hull ? 0.5 : 0.8);
      if (k % 5 === 2) for (let i = 0; i < 14; i++) K.add(mats.white, box(0.012, h * 0.92, 0.22), at(cx - w * 0.45 + w * 0.9 * i / 13, y, z - d / 2 - 0.1));
      else { K.handrail(V3(cx - w * 0.32, TY + y + h * 0.28, TZ + z - d / 2), V3(cx + w * 0.32, TY + y + h * 0.28, TZ + z - d / 2), front, 0.1, 0.018); if (rnd() < 0.5) K.decal('serial', Math.min(w * 0.7, 1.1), at(cx, y - h * 0.2, z - d / 2 - 0.004).multiply(M(0, 0, 0, 0, PI, 0))); }
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) K.bolt(V3(cx + u * w * 0.44, TY + y + v * h * 0.42, TZ + z - d / 2), front, 0.026);
      if (rnd() < 0.5) K.clad(rnd() < 0.5 ? mats.quilt : mats.gold, soft(w * 0.8, 0.55, 1.2, 0.07), at(cx, TH + 0.38, (rnd() - 0.5) * 1.4), 0.8);
    }
    for (const [y, z, n, c, r] of [[-TH - 0.1, -TH - 0.02, V3(0, 0, -1), 6, 0.03], [TH + 0.1, -TH + 0.35, UP, 4, 0.028]]) { const pts = []; for (let x = X0; x <= X0 + LEN; x += 1.5625) pts.push(V3(x, TY + y, TZ + z)); K.cables(pts, n, c, r); }
  }
  for (const s of [-1, 1]) { // rotary joints
    K.add(mats.silver, scaleUV(cylX(1.95, 1.4, 56, true), 9, 1), M(s * 21.5, TY, TZ));
    for (const o of [-0.7, 0, 0.7]) K.add(mats.alu, lathe([[1.4, -0.09], [2.08, -0.09], [2.12, -0.05], [2.12, 0.05], [2.08, 0.09], [1.4, 0.09]], 72).rotateZ(-PI / 2), M(s * 21.5 + o, TY, TZ));
    K.boltRing(M(s * 21.5 - s * 0.8, TY, TZ, 0, 0, s * PI / 2), 1.9, 40, 0.035);
    for (const o of [-1, 1]) K.add(mats.white, tube(V3(s * 4 + o * 1.2, 4.6, LZ + o * 0.4), V3(s * 4, TY - TH, TZ + o * 1.2), 0.11, 16));
    // radiators hang edge-on to the Sun
    const x = s * 13, z0 = TZ + 4.2;
    K.add(mats.white, tube(V3(x, TY, TZ + TH), V3(x, TY, TZ + 4), 0.12, 16));
    for (let i = 0; i < 6; i++) { K.clad(mats.hull, box(3.2, 0.05, 3.1), M(x, TY + (i % 2 ? 0.1 : -0.1), z0 + 1.6 + i * 3.2, i % 2 ? 0.06 : -0.06, 0, 0)); K.add(mats.alu, box(3.36, 0.1, 0.1), M(x, TY, z0 + i * 3.2)); }
  }
  K.clad(mats.quilt, soft(3.0, 1.2, 2.2, 0.1), M(0, TY - TH - 0.7, TZ));

  /* ---------------- platform furniture ---------------- */
  const pallet = (x, z, ry) => {
    const at = (...q) => M(x, 0, z, 0, ry, 0).multiply(M(...q)), P = (...q) => V3(...q).applyMatrix4(at()), side = V3(0, 0, 1).transformDirection(at());
    K.add(mats.alu, soft(2.2, 0.1, 1.5, 0.02), at(0, 0.09, 0)); for (const sx of [-1, 1]) for (const sz of [-1, 1]) { K.add(mats.grey, cyl(0.05, 0.05, 16), at(sx * 0.95, 0.025, sz * 0.6)); K.bolt(P(sx * 1.02, 0.145, sz * 0.67), UP, 0.016); }
    K.clad(mats.gold, soft(1.0, 0.8, 1.2, 0.05, 3), at(-0.5, 0.55, 0), 1); K.clad(mats.quilt, soft(0.92, 0.55, 1.1, 0.05, 3), at(0.55, 0.42, -0.1), 1);
    for (const u of [-0.8, -0.2]) K.add(mats.cable, box(0.05, 0.83, 1.23), at(u, 0.55, 0)); // straps
    K.add(mats.white, cylX(0.17, 0.5, 32), at(0.55, 0.87, -0.1)); K.add(mats.alu, cylX(0.185, 0.04, 32), at(0.79, 0.87, -0.1)); K.add(mats.glass, new THREE.CircleGeometry(0.14, 32).rotateY(PI / 2), at(0.812, 0.87, -0.1));
    K.add(mats.alu, soft(0.4, 0.3, 0.3, 0.02), at(0.35, 0.85, 0.3)); K.add(mats.dark, box(0.3, 0.2, 0.01), at(0.35, 0.87, 0.452)); K.add(mats.led, box(0.03, 0.01, 0.005), at(0.24, 0.92, 0.46));
    K.handrail(P(-0.85, 0.75, 0.6), P(-0.15, 0.75, 0.6), side, 0.08); K.handrail(P(-0.85, 0.75, -0.6), P(-0.15, 0.75, -0.6), side.clone().negate(), 0.08);
    K.cables([P(0.4, 0.71, 0.42), P(0.3, 0.5, 0.52), P(0.1, 0.3, 0.6), P(-0.1, 0.16, 0.68), P(-0.7, 0.15, 0.7)], side, 3, 0.012, mats.dark);
    K.decal('serial', 0.7, at(-0.5, 0.42, 0.602)); K.decal('hazard', 0.8, at(0.55, 0.2, 0.452), 0.07);
    world.addBox(at(0, 0.5, 0), V3(2.3, 1.2, 1.6));
  };
  pallet(5.6, 2.6, 0.08); pallet(5.4, 4.9, -0.05);
  K.clad(mats.white, soft(1.1, 0.6, 0.6, 0.03), M(-5.6, 0.32, 5.7)); K.add(mats.alu, box(1.12, 0.02, 0.62), M(-5.6, 0.5, 5.7)); K.handrail(V3(-6.0, 0.42, 5.4), V3(-5.2, 0.42, 5.4), V3(0, 0, -1), 0.06); K.decal('hazard', 0.9, M(-5.6, 0.18, 5.397, 0, PI, 0), 0.08);
  K.add(mats.white, cylZ(0.27, 0.16, 32), M(-4.2, 0.5, 5.9)); K.add(mats.rail, cylZ(0.2, 0.18, 32), M(-4.2, 0.5, 5.9)); K.add(mats.grey, box(0.1, 0.5, 0.1), M(-4.2, 0.25, 5.98)); K.add(mats.grey, cylZ(0.05, 0.22, 16), M(-4.2, 0.5, 5.88));
  world.addBox(M(-5.0, 0.4, 5.75), V3(2.2, 0.8, 0.8));

  // work lights: two on the balcony, one on the far doorway
  const floods = [];
  for (const [px, pz, h, target, I] of [[-7.55, 6.05, 3.4, V3(0, 0, -2.4), 95], [7.55, 6.05, 3.4, V3(0, 0, -2.4), 95], [-15.45, 5.45, 2.9, V3(-17.2, 1.0, 3.1), 16]]) {
    const pos = V3(px, h + 0.05, pz), head = new THREE.Matrix4().lookAt(target, pos, UP).setPosition(pos), at = (...q) => head.clone().multiply(M(...q));
    K.add(mats.white, cyl(0.05, h, 16), M(px, h / 2, pz)); K.add(mats.alu, cyl(0.16, 0.03, 24), M(px, 0.015, pz)); K.boltRing(M(px, 0.03, pz), 0.12, 6, 0.014);
    K.cables([V3(px, 0.05, pz - 0.05), V3(px, h * 0.35, pz - 0.05), V3(px, h * 0.7, pz - 0.05), V3(px, h - 0.1, pz - 0.05)], V3(0, 0, -1), 2, 0.009, mats.dark);
    K.add(mats.dark, soft(0.5, 0.28, 0.2, 0.03), at()); for (let i = 0; i < 9; i++) K.add(mats.dark, box(0.012, 0.26, 0.12), at(-0.2 + i * 0.05, 0, -0.13));
    for (const s of [-0.125, 0.125]) { K.add(mats.alu, cylZ(0.105, 0.03, 32), at(s, 0, 0.105)); K.add(mats.lamp, new THREE.CircleGeometry(0.085, 32), at(s, 0, 0.122)); }
    world.addCircle(px, pz, 0.12);
    floods.push({ pos, target, I });
  }
  for (const [x, z] of [[-2.6, -4.6], [2.6, -4.6], [-20.2, 0.4], [-20.2, 5.8]]) { K.add(mats.dark, cyl(0.03, 0.05, 16), M(x, RAIL + 0.04, z)); nav(x, RAIL + 0.085, z, [1.0, 0.5, 0.12], 3, x * 0.1 + z, 0.16); }

  /* ---------------- docked, moving and distant things ---------------- */
  const capsule = crewCapsule(mats);
  capsule.position.set(10.8, 2.5, 6.25); capsule.rotation.x = -PI / 2; // nose at the port, body toward the Earth
  root.add(capsule);
  nav(10.8, 4.5, 3.25, [1, 1, 1], 2, 1.3, 0.5);
  world.addBox(M(10.8, 2.5, 2.9), V3(3.9, 4, 7.6));
  for (const s of [-1, 1]) { const x = 10.8 + s * 1.25; K.add(mats.dark, cylZ(0.09, 0.16, 20), M(x, 4.05, 6.3)); K.add(mats.lamp, new THREE.CircleGeometry(0.07, 20).rotateY(PI), M(x, 4.05, 6.215)); }

  const arrays = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group(), W = new Kit(mats, 20 + s, lite);
    g.position.set(0, TY, TZ);
    for (const x of [s * 28, s * 40]) for (const d of [-1, 1]) { wing(W, M(x, d * 2, 0, 0, 0, d < 0 ? PI : 0)); nav(x, TY + d * 36, TZ, [1, 1, 1], 2, x * 0.37 + d, 0.9); }
    W.build(g, { shadow: false }); root.add(g); arrays.push(g);
  }
  const arm = roboticArm(mats); arm.base.position.set(-3.6, 4.72, 8.0); root.add(arm.base);
  const dish = relayDish(mats); dish.position.set(7.0, TY + TH, TZ); root.add(dish);

  nav(X0 - 0.3, TY, TZ, [1.0, 0.08, 0.05], 1, 0, 1.4); nav(X0 + LEN + 0.3, TY, TZ, [0.1, 1.0, 0.25], 1, 0.5, 1.4);
  nav(-26.9, LY, LZ, [1.0, 0.1, 0.05], 3, 0.2, 0.7); nav(26.6, LY, LZ, [0.1, 1.0, 0.25], 3, 0.7, 0.7); nav(-10.8, LY, 23.8, [1, 1, 1], 2, 2.1, 0.8);
  const navPoints = buildNavLights(navPts); root.add(navPoints);
  K.build(root);
  return { root, arrays, arm, dish, capsule, floods, navPoints, windows, walker };
}

/** Position lights and beacons in one draw: slow pulses, and a soft double wink for the strobes. */
function buildNavLights(pts) {
  const g = new THREE.BufferGeometry(), attr = (name, n, f) => g.setAttribute(name, new THREE.Float32BufferAttribute(pts.flatMap(f), n));
  attr('position', 3, (p) => p.p); attr('aCol', 3, (p) => p.c); attr('aPrm', 3, (p) => [p.mode, p.phase, p.size]);
  const mat = clipShader({
    uniforms: { uTime: { value: 0 }, uPR: { value: Math.min(window.devicePixelRatio, 2) } },
    vertexShader: /* glsl */`
      attribute vec3 aCol, aPrm;
      uniform float uTime, uPR;
      varying vec3 vCol;
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float t = uTime + aPrm.y * 3.7, f = fract(t * 0.42), I;
        if (aPrm.x < 1.5) I = 0.2 + 0.8 * smoothstep(0.3, 0.42, f) * (1.0 - smoothstep(0.7, 0.85, f));
        else if (aPrm.x < 2.5) I = 0.05 + smoothstep(0.0, 0.03, f) * exp(-f * 22.0) + smoothstep(0.2, 0.23, f) * exp(-max(f - 0.23, 0.0) * 22.0) * 0.8;
        else I = 0.75 + 0.25 * sin(t * 1.6);
        vCol = aCol * I;
        gl_PointSize = clamp(uPR * aPrm.z * 260.0 / -mvPosition.z, 3.0, 40.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      void main(){
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vCol * (smoothstep(0.24, 0.0, r) * 7.0 + exp(-r * 6.0) * smoothstep(1.0, 0.6, r)), 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false; p.name = 'nav-lights';
  return p;
}
