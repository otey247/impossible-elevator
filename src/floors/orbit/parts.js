import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { V3, M, along, box, soft, tube, cyl, cylX, cylZ, lathe, beam, scaleUV, Kit } from './kit.js';

/* The big pieces: pressurised modules, the cupola, trusses, solar wings, the capsule and people. */

const X = V3(1, 0, 0), Z = V3(0, 0, 1);
const TAU = Math.PI * 2;

/** Point and outward normal on a module: `x` along it, `a` around it (0 = local +Z, a quarter turn = up). */
const skin = (m, r, x, a, out = 0) => V3(x, Math.sin(a) * (r + out), Math.cos(a) * (r + out)).applyMatrix4(m);
const normalAt = (m, a) => V3(0, Math.sin(a), Math.cos(a)).transformDirection(m);

/**
 * A pressurised module along local +X from the origin. `skins` lists [kind, length]: 'quilt' is a blanket
 * that swells between its seams, 'hull' is bolted shielding. `lines` are the angles of its handrails.
 */
export function module(K, m, r, skins, { ends = [1, 1], lines = [0.35, 1.2, 2.4, -0.7], harness = [0.8, 2.0], port = 0.62 } = {}) {
  const { m: mt } = K, C = TAU * r, around = Math.round(C / 2);
  let x = 0;
  const ring = (at) => {
    K.add(mt.alu, lathe([[r - 0.02, -0.09], [r + 0.045, -0.09], [r + 0.06, -0.07], [r + 0.06, 0.07], [r + 0.045, 0.09], [r - 0.02, 0.09]], 72).rotateZ(-Math.PI / 2), M(at, 0, 0).premultiply(m));
    for (let i = 0, n = Math.round(C / 0.36); i < n; i++) { const a = i / n * TAU; K.bolt(skin(m, r, at, a, 0.06), normalAt(m, a), 0.017); }
  };
  for (const [kind, len] of skins) {
    const quilt = kind === 'quilt', su = Math.max(2, Math.round(len * (quilt ? K.lite ? 4 : 6 : 1))), seg = quilt ? around * (K.lite ? 8 : 14) : K.lite ? 40 : 72;
    const g = new THREE.CylinderGeometry(r, r, len, seg, su, true), p = g.attributes.position, uv = g.attributes.uv, off = K.rnd();
    for (let i = 0; i < p.count; i++) {
      const u = uv.getX(i) * around, v = uv.getY(i) * Math.round(len) / 2 + (quilt ? 0 : off);
      uv.setXY(i, u + (quilt ? 0 : off), v);
      if (quilt) { const k = 1 + 0.045 / r * Math.abs(Math.sin(u * TAU) * Math.sin(v * TAU)) ** 0.4; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    }
    if (quilt) g.computeVertexNormals();
    K.add(quilt ? mt.quilt : mt.hull, g.rotateZ(-Math.PI / 2), M(x + len / 2, 0, 0).premultiply(m));
    ring(x); x += len;
  }
  ring(x);
  // tapering ends in foil, then the berthing ring
  for (const s of [0, 1]) if (ends[s]) {
    const e = M(s ? x : 0, 0, 0, 0, 0, s ? -Math.PI / 2 : Math.PI / 2).premultiply(m), q = r * port;
    K.add(ends[s] === 2 ? mt.silver : mt.gold, scaleUV(lathe([[r, 0], [r * 0.97, 0.12], [q + 0.06, 0.78], [q, 0.84]], 64), Math.round(C / 1.4), 0.7), e);
    K.add(mt.alu, lathe([[q, 0.82], [q + 0.07, 0.84], [q + 0.07, 0.96], [q, 0.98], [q, 1.12], [q + 0.09, 1.14], [q + 0.09, 1.3], [q - 0.02, 1.32], [q - 0.10, 1.32], [q - 0.12, 1.2], [0, 1.2]], 64), e);
    K.boltRing(M(0, 1.32, 0).premultiply(e), q + 0.035, 32);
    for (let i = 0; i < 6; i++) { // struts over the cone
      const a = i / 6 * TAU + 0.3, c = Math.cos(a), t = Math.sin(a);
      K.add(mt.white, tube(V3(c * (r + 0.02), 0.02, t * (r + 0.02)).applyMatrix4(e), V3(c * (q + 0.1), 0.92, t * (q + 0.1)).applyMatrix4(e), 0.028, 6));
    }
  }
  for (const a of lines) for (let at = 0.5 + K.rnd() * 0.5; at < x - 1.5;) {
    const len = 0.9 + K.rnd() * 0.8;
    K.handrail(skin(m, r, at, a, 0.03), skin(m, r, at + len, a, 0.03), normalAt(m, a)); at += len + 0.35 + K.rnd() * 0.7;
  }
  for (const a of harness) {
    const pts = []; for (let at = 0.25; at < x - 0.1; at += 0.85) pts.push(skin(m, r, at, a + Math.sin(at * 0.9) * 0.02, 0.05));
    if (pts.length > 2) K.cables(pts, normalAt(m, a), 3 + (K.rnd() * 3 | 0), 0.016);
  }
  return x;
}

/** Things bolted to a module's skin: blanketed boxes, antennas, grapple fixtures. */
export function fittings(K, m, r, x0, x1, count, a0 = 0, a1 = Math.PI) {
  const { m: mt } = K;
  for (let i = 0; i < count; i++) {
    const a = a0 + (a1 - a0) * K.rnd(), x = x0 + (x1 - x0) * (i + K.rnd() * 0.7) / count, p = skin(m, r, x, a), n = normalAt(m, a);
    const f = new THREE.Matrix4().makeBasis(X.clone().transformDirection(m), n, V3().crossVectors(X.clone().transformDirection(m), n)).setPosition(p), t = K.rnd();
    if (t < 0.4) {
      const w = 0.35 + K.rnd() * 0.5, h = 0.18 + K.rnd() * 0.22, d = 0.3 + K.rnd() * 0.4;
      K.clad([mt.quilt, mt.gold, mt.hull][K.rnd() * 3 | 0], soft(w, h, d, 0.04), M(0, h / 2 + 0.02, 0).premultiply(f), 1);
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) K.bolt(V3(u * (w / 2 + 0.03), 0.05, v * (d / 2 - 0.04)).applyMatrix4(f), n, 0.016);
    } else if (t < 0.7) { // grapple fixture
      K.add(mt.white, cyl(0.24, 0.05, 32), M(0, 0.05, 0).premultiply(f)); K.add(mt.dark, cyl(0.17, 0.012, 32), M(0, 0.081, 0).premultiply(f));
      K.add(mt.alu, cyl(0.014, 0.26, 10), M(0, 0.2, 0).premultiply(f)); K.boltRing(M(0, 0.075, 0).premultiply(f), 0.2, 8, 0.012);
      for (let k = 0; k < 3; k++) K.add(mt.grey, box(0.07, 0.07, 0.03), M(0, 0.1, 0, 0, k * TAU / 3, 0).multiply(M(0.16, 0, 0)).premultiply(f));
    } else { // whip antenna on a cone
      K.add(mt.white, cyl(0.06, 0.16, 16, false, 0.02), M(0, 0.08, 0).premultiply(f)); K.add(mt.alu, cyl(0.006, 0.7, 6), M(0, 0.5, 0).premultiply(f));
    }
  }
}

/** A porthole: glowing pane, deep frame, bolts and an open cover. `m` faces out along +Z. */
export function porthole(K, m, r = 0.24, cover = true) {
  const { m: mt } = K;
  K.add(mt.window, new THREE.CircleGeometry(r, 32), M(0, 0, 0.03).premultiply(m));
  K.add(mt.alu, lathe([[r, 0.02], [r, 0.09], [r + 0.03, 0.12], [r + 0.08, 0.12], [r + 0.11, 0.06], [r + 0.11, -0.05]], 40).rotateX(Math.PI / 2), m);
  K.boltRing(M(0, 0, 0.12, Math.PI / 2, 0, 0).premultiply(m), r + 0.055, 12, 0.011);
  if (cover) {
    K.add(mt.hull, cylZ(r + 0.06, 0.05, 32), M(0, r + 0.18, 0.12, -1.15, 0, 0).multiply(M(0, r + 0.02, 0)).premultiply(m));
    K.add(mt.grey, box(0.16, 0.08, 0.08), M(0, r + 0.15, 0.08).premultiply(m));
  }
}

const tint = (g, f) => { const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) f(p.getX(i), p.getY(i), p.getZ(i), c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
const flatTint = (g, r, gg, b) => tint(g, (x, y, z, c, i) => { c[i] = r; c[i + 1] = gg; c[i + 2] = b; });

/**
 * The cupola: six windows and a round one over a lit cabin, shutters open, someone at the glass.
 * `m` puts its base on the hull with +Y looking out.
 */
export function cupola(K, m, s = 1) {
  const { m: mt } = K, at = (x) => x.premultiply(m), S = (x) => M(0, 0, 0, 0, 0, 0, s, s, s).multiply(x);
  const y0 = 0.55, y1 = 1.55, R0 = 1.42, R1 = 0.72, hex = (R, y, i) => V3(Math.cos(i * TAU / 6) * R, y, Math.sin(i * TAU / 6) * R).multiplyScalar(s).applyMatrix4(m);
  const out = Y3.clone().transformDirection(m);
  // collar in foil and the ring the windows stand on
  K.add(mt.gold, scaleUV(lathe([[1.62, -0.35], [1.62, 0.05], [1.56, 0.32], [1.5, 0.36]], 64), 8, 0.6), at(S(M())));
  K.add(mt.hull, scaleUV(lathe([[1.5, 0.34], [1.6, 0.36], [1.6, 0.52], [1.52, 0.56], [1.3, 0.56]], 64), 5, 0.25), at(S(M())));
  K.boltRing(at(S(M(0, 0.555, 0))), 1.535, 48, 0.013 * s);
  // the cabin behind: a bright hatchway into the module, racks round it, two lamps, a laptop
  const room = (g, c, x) => K.add(mt.room, typeof c === 'function' ? tint(g, c) : flatTint(g, ...c), at(S(x)));
  room(new THREE.CircleGeometry(1.4, 48).rotateX(-Math.PI / 2), [0.16, 0.085, 0.042], M(0, 0.06, 0));
  room(new THREE.RingGeometry(0.01, 0.62, 40, 6).rotateX(-Math.PI / 2), (x, y, z, c, i) => { const r = Math.hypot(x, z), k = 2.4 * Math.exp(-r * r * 9) + 0.42; c[i] = k; c[i + 1] = k * 0.70; c[i + 2] = k * 0.42; }, M(0, 0.075, 0));
  room(new THREE.TorusGeometry(0.66, 0.05, 8, 48).rotateX(Math.PI / 2), [0.42, 0.26, 0.15], M(0, 0.1, 0));
  room(cyl(1.38, 0.5, 72, true), (x, y, z, c, i) => { const a = Math.atan2(z, x), k = (0.35 + 0.5 * (Math.sin(a * 12) > -0.6)) * (0.34 + 0.3 * y + 0.25 * Math.sin(a * 2 + 1)); c[i] = k; c[i + 1] = k * 0.6; c[i + 2] = k * 0.32; }, M(0, 0.31, 0));
  for (let i = 0; i < 12; i++) { const a = (i + 0.5) * TAU / 12, k = 0.22 + (i * 7 % 5) * 0.08; room(soft(0.5, 0.12, 0.42, 0.03), [k, k * 0.62, k * 0.36], M(Math.cos(a) * 1.08, 0.12, Math.sin(a) * 1.08, 0, -a + Math.PI / 2, 0)); room(box(0.3, 0.02, 0.03), [0.7, 0.42, 0.14], M(Math.cos(a) * 1.0, 0.2, Math.sin(a) * 1.0, 0, -a + Math.PI / 2, 0)); }
  for (const a of [0.7, 3.8]) room(box(0.7, 0.05, 0.08), [5.5, 4.2, 2.7], M(Math.cos(a) * 1.22, 0.44, Math.sin(a) * 1.22, 0, -a + Math.PI / 2, 0));
  room(box(0.34, 0.015, 0.22), [0.5, 1.2, 1.9], M(-0.85, 0.42, 0.35, 0.3, 0.6, 0.5));
  person(K, at(S(M(0.05, 0.28, 0.05, -0.2, 0.5, 0.2, 1.12, 1.12, 1.12))));
  // window frames, panes and shutters
  for (let i = 0; i < 6; i++) {
    const a = hex(R0, y0, i), b = hex(R0, y0, i + 1), c = hex(R1, y1, i + 1), d = hex(R1, y1, i), mid = a.clone().add(b).add(c).add(d).multiplyScalar(0.25), n = V3().crossVectors(d.clone().sub(a), b.clone().sub(a)).normalize();
    const w = 0.11 * s;
    K.add(mt.white, beam(a, d, w, w, n)); K.add(mt.white, beam(a, b, w * 0.9, w, n)); K.add(mt.white, beam(d, c, w * 0.9, w, n));
    // a dark gasket inside each frame
    const q = [a, b, c, d].map((v) => v.clone().lerp(mid, 0.12));
    for (let k = 0; k < 4; k++) K.add(mt.dark, beam(q[k], q[(k + 1) % 4], 0.035 * s, 0.05 * s, n));
    K.boltsAlong(q[0].clone().lerp(a, 0.55).addScaledVector(n, w * 0.52), q[1].clone().lerp(b, 0.55).addScaledVector(n, w * 0.52), n, 9, 0.011 * s);
    const pane = new THREE.BufferGeometry(), v = q.map((e) => e.clone().addScaledVector(n, 0.02));
    pane.setAttribute('position', new THREE.Float32BufferAttribute([0, 2, 1, 0, 3, 2].flatMap((k) => v[k].toArray()), 3));
    pane.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 2, 3, 4, 5].flatMap(() => n.toArray()), 3));
    K.add(mt.pane, pane);
    // shutter: hinged on the base ring and folded out flat, blanket outside
    const e = a.clone().add(b).multiplyScalar(0.5), t = b.clone().sub(a).normalize(), rad = V3().crossVectors(t, out).normalize(), open = rad.multiplyScalar(Math.sign(rad.dot(n))).multiplyScalar(0.93).addScaledVector(out, 0.36).normalize();
    const F = new THREE.Matrix4().makeBasis(t, open, V3().crossVectors(t, open)).setPosition(e.clone().addScaledVector(open, 0.2 * s).addScaledVector(out, 0.04 * s));
    const sh = new THREE.Shape([[-0.66, 0], [0.66, 0], [0.4, 0.98], [-0.4, 0.98]].map(([x, y]) => new THREE.Vector2(x * s, y * s)));
    K.clad(mt.quilt, new THREE.ExtrudeGeometry(sh, { depth: 0.05 * s, bevelEnabled: true, bevelSize: 0.02 * s, bevelThickness: 0.015 * s, bevelSegments: 2 }), F.clone(), 1);
    for (const h of [-0.45, 0.45]) K.add(mt.alu, soft(0.12 * s, 0.24 * s, 0.09 * s, 0.02), M(h * s, -0.07 * s, 0.03 * s).premultiply(F));
    K.add(mt.rail, tube(V3(-0.25 * s, 0.6 * s, -0.09 * s).applyMatrix4(F), V3(0.25 * s, 0.6 * s, -0.09 * s).applyMatrix4(F), 0.013, 6));
  }
  K.add(mt.white, lathe([[0.42, y1 + 0.02], [0.44, y1 + 0.09], [0.52, y1 + 0.10], [0.78, y1 + 0.03], [0.78, y1 - 0.06], [0.42, y1 - 0.06]], 48), at(S(M())));
  K.boltRing(at(S(M(0, y1 + 0.09, 0))), 0.55, 18, 0.012 * s);
  K.add(mt.pane, new THREE.CircleGeometry(0.43, 32).rotateX(-Math.PI / 2), at(S(M(0, y1 + 0.03, 0))));
}
const Y3 = V3(0, 1, 0);

/** Someone floating at a window, seen against the light. */
function person(K, m) {
  const { m: mt } = K, shape = (g, x, r, gg, b) => K.add(mt.room, flatTint(g, r, gg, b), x.premultiply(m)), limb = (a, b, r, c) => shape(new THREE.CapsuleGeometry(r, a.distanceTo(b), 4, 12).applyMatrix4(along(a.clone().add(b).multiplyScalar(0.5), b.clone().sub(a))), M(), ...c);
  const shirt = [0.035, 0.045, 0.075], flesh = [0.30, 0.15, 0.08], hair = [0.018, 0.012, 0.01];
  shape(new THREE.SphereGeometry(0.1, 20, 14), M(0, 0.66, 0, 0, 0, 0, 0.9, 1.12, 1.02), ...flesh);
  shape(new THREE.SphereGeometry(0.108, 20, 14), M(-0.012, 0.69, -0.02, 0, 0, 0, 0.95, 1.05, 1.0), ...hair);
  limb(V3(0, 0.52, 0), V3(0, 0.58, 0), 0.045, flesh);
  limb(V3(-0.13, 0.43, 0), V3(0.13, 0.43, 0), 0.075, shirt); limb(V3(0, 0.02, 0), V3(0, 0.36, 0), 0.135, shirt);
  limb(V3(0.2, 0.42, 0), V3(0.38, 0.26, 0.1), 0.047, shirt); limb(V3(0.38, 0.26, 0.1), V3(0.5, 0.5, 0.16), 0.037, flesh);
  limb(V3(-0.2, 0.42, 0), V3(-0.36, 0.3, 0.14), 0.047, shirt); limb(V3(-0.36, 0.3, 0.14), V3(-0.3, 0.52, 0.26), 0.037, flesh);
}

/**
 * Square lattice girder along local +X. Longerons are box section, every joint has a gusset with bolts,
 * and the bracing changes direction from bay to bay.
 */
export function truss(K, m, len, h, bay, { t = 0.12, near = false } = {}) {
  const { m: mt } = K, n = Math.round(len / bay), b = len / n, P = (x, i) => V3(x, i === 0 || i === 3 ? -h : h, i < 2 ? -h : h).applyMatrix4(m);
  const N = [V3(0, 0, -1), V3(0, 1, 0), V3(0, 0, 1), V3(0, -1, 0)].map((v) => v.transformDirection(m)), ax = X.clone().transformDirection(m);
  for (let i = 0; i < 4; i++) K.add(mt.white, beam(P(0, i), P(len, i), t, t, N[i]));
  for (let k = 0; k <= n; k++) for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, a = P(k * b, i), c = P(k * b, j), d = c.clone().sub(a).normalize();
    K.add(mt.white, beam(a, c, t * 0.7, t * 0.7, N[i]));
    if (k < n) { const f = k % 2 ? [P(k * b, i), P((k + 1) * b, j)] : [P(k * b, j), P((k + 1) * b, i)]; K.add(mt.alu, tube(...f, t * 0.27, 8)); if (near) for (const [e, g] of [[f[0], f[1]], [f[1], f[0]]]) K.add(mt.grey, tube(e.clone().lerp(g, 0.06), e.clone().lerp(g, 0.13), t * 0.36, 8)); }
    // gusset plate in this face, at corner i
    const g = a.clone().addScaledVector(d, t * 1.1).addScaledVector(N[i], t * 0.52), G = new THREE.Matrix4().makeBasis(ax, d, V3().crossVectors(ax, d)).setPosition(g);
    K.add(mt.alu, box(t * 3.4, t * 3.0, t * 0.09), G);
    for (const [u, v] of [[-1.3, -1.1], [0, -1.1], [1.3, -1.1], [-1.3, 0.3], [1.3, 0.3], [0, 1.1]]) K.bolt(g.clone().addScaledVector(ax, u * t).addScaledVector(d, v * t), N[i], t * 0.13);
  }
  return n;
}

/** A pleated blanket of cells, hinged every third of a metre. Lies in local XY, cells looking along -Z. */
function blanket(w, L, seed) {
  const n = Math.round(L * 3), pos = [], uv = [], nor = [];
  const z = (j) => (j % 2 ? 0.028 : -0.028) + Math.sin(j * 0.37 + seed) * 0.012, x = (j, s) => s * (w / 2 - 0.05 * Math.sin((j / n) * Math.PI) - (j % 2) * 0.012);
  for (let j = 0; j < n; j++) {
    const y0 = j / n * L, y1 = (j + 1) / n * L, dz = z(j + 1) - z(j), l = Math.hypot(dz, y1 - y0), N = [0, dz / l, -(y1 - y0) / l];
    const v = [[x(j, 1), y0, z(j)], [x(j, -1), y0, z(j)], [x(j + 1, -1), y1, z(j + 1)], [x(j + 1, 1), y1, z(j + 1)]];
    for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...v[k]); nor.push(...N); uv.push(k === 0 || k === 3 ? w / 2 : 0, k < 2 ? j / 6 : (j + 1) / 6); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** A solar wing growing along local +Y from its stowage boxes, cells looking along -Z. */
export function wing(K, m, L = 33, w = 4.6) {
  const { m: mt } = K, at = (x) => x.premultiply(m), P = (x, y, z) => V3(x, y, z).applyMatrix4(m), z0 = 0.3;
  // coilable mast: three rods, rings and wire bracing
  const rod = (i) => [Math.cos(i * TAU / 3 + 0.5) * 0.2, Math.sin(i * TAU / 3 + 0.5) * 0.2 + z0], bay = K.lite ? 1.1 : 0.55, n = Math.floor(L / bay);
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const [x, z] = rod(i), [u, v] = rod(i + 1);
    parts.push(tube(V3(x, 0, z), V3(x, L + 0.5, z), 0.016, 5));
    for (let k = 0; k < n; k++) { parts.push(tube(V3(x, k * bay, z), V3(u, k * bay, v), 0.010, 3)); parts.push(tube(V3(k % 2 ? x : u, k * bay, k % 2 ? z : v), V3(k % 2 ? u : x, (k + 1) * bay, k % 2 ? v : z), 0.006, 3)); }
  }
  K.add(mt.alu, mergeGeometries(parts), m.clone());
  K.add(mt.grey, cyl(0.36, 1.5, 24), at(M(0, -0.6, z0))); K.add(mt.white, soft(1.0, 0.5, 0.9), at(M(0, -0.1, 0.1)));
  for (const s of [-1, 1]) {
    const x = s * (w / 2 + 0.34);
    K.add(mt.solar, blanket(w, L, s), at(M(x, 0.35, 0)));
    K.clad(mt.gold, soft(w + 0.12, 0.42, 0.5, 0.05), at(M(x, 0, 0)), 0.8); K.add(mt.alu, box(w + 0.2, 0.05, 0.56), at(M(x, 0.24, 0)));
    K.add(mt.white, soft(w + 0.1, 0.2, 0.26, 0.04), at(M(x, L + 0.5, 0))); K.add(mt.alu, box(w + 0.16, 0.05, 0.3), at(M(x, L + 0.37, 0)));
    for (const q of [-0.5, 0.5]) K.add(mt.alu, tube(P(x + q * (w + 0.06), 0.2, 0.05), P(x + q * (w + 0.06), L + 0.4, 0.05), 0.006, 3));
    for (let k = 1; k < 5; k++) K.add(mt.alu, tube(P(0, k * L / 5, z0 - 0.15), P(s * 0.36, k * L / 5, 0.04), 0.012, 4));
  }
}

/** The crew capsule, nose at the origin, body along +Y. */
export function crewCapsule(mats) {
  const group = new THREE.Group(), K = new Kit(mats, 7), m = mats;
  K.add(m.alu, lathe([[0.78, 0], [0.78, 0.35], [0.7, 0.36]])); K.boltRing(M(0, 0.02, 0, Math.PI, 0, 0), 0.74, 24, 0.014);
  K.add(m.white, lathe([[0.7, 0.36], [0.82, 0.5], [0.98, 1.1]]));
  K.add(m.dark, lathe([[0.985, 1.12], [1.06, 1.32]]));
  K.add(m.hull, scaleUV(lathe([[0.98, 1.1], [1.86, 3.55]], 64), 5, 1.3));
  K.add(m.dark, lathe([[1.86, 3.55], [1.9, 3.62], [1.9, 3.82], [1.84, 3.86]], 64));
  K.add(m.hull, scaleUV(lathe([[1.84, 3.86], [1.84, 6.5]], 64), 6, 1.3));
  K.add(m.white, lathe([[1.84, 6.5], [1.8, 6.56], [1.74, 6.58]], 64)); K.add(m.silver, scaleUV(new THREE.CircleGeometry(1.75, 64), 2.2, 2.2), M(0, 6.585, 0, -Math.PI / 2, 0, 0)); K.boltRing(M(0, 6.57, 0), 1.79, 48, 0.016);
  for (const y of [4.1, 6.35]) { K.add(m.alu, lathe([[1.84, y - 0.06], [1.885, y - 0.05], [1.885, y + 0.05], [1.84, y + 0.06]], 64)); K.boltRing(M(0, y, 0), 1.885, 40, 0.014); }
  const cells = new THREE.CylinderGeometry(1.856, 1.856, 1.9, 48, 1, true, -0.2, Math.PI * 0.95);
  K.add(m.solar, scaleUV(cells, 5.5, 1.9), M(0, 5.25, 0));
  for (const a of [Math.PI * 1.25, Math.PI * 1.75]) K.clad(m.hull, box(0.06, 2.3, 1.0), M(Math.cos(a) * 2.3, 5.15, Math.sin(a) * 2.3, 0, -a, 0));
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    for (const bell of [[[0.10, 0], [0.13, 0.08], [0.26, 0.38], [0.31, 0.52]], [[0.30, 0.52], [0.25, 0.38], [0.12, 0.08], [0, 0.06]]]) K.add(m.alu, lathe(bell, 32), M(Math.cos(a) * 1.0, 6.6, Math.sin(a) * 1.0));
    // cone radius at height y is 0.98 + 0.359 (y - 1.1)
    const cone = (y) => 0.98 + 0.359 * (y - 1.1), slope = Math.atan(0.359), on = (b, y, o) => M(Math.cos(b) * (cone(y) + o), y, Math.sin(b) * (cone(y) + o), 0, -b + Math.PI / 2, 0).multiply(M(0, 0, 0, -slope, 0, 0));
    K.add(m.glass, soft(0.34, 0.26, 0.03, 0.05), on(a, 2.2, 0.02)); K.add(m.dark, soft(0.44, 0.36, 0.03, 0.06), on(a, 2.2, 0.008));
    K.add(m.dark, soft(0.28, 0.4, 0.14, 0.04), on(a + 0.45, 1.7, 0.05));
    for (const dy of [-0.1, 0.1]) K.add(m.dark, cylZ(0.03, 0.08, 12, true, 0.045), on(a + 0.45, 1.7 + dy, 0.15));
    K.handrail(V3(Math.cos(a - 0.3) * cone(2.6), 2.6, Math.sin(a - 0.3) * cone(2.6)), V3(Math.cos(a - 0.3) * cone(3.3), 3.3, Math.sin(a - 0.3) * cone(3.3)), V3(Math.cos(a - 0.3), 0, Math.sin(a - 0.3)), 0.08);
  }
  K.clad(m.gold, cyl(0.5, 0.18, 24, false, 0.42), M(0, 6.7, 0), 1);
  K.build(group);
  return group;
}

/** Robotic arm: four jointed groups the floor turns one at a time. */
export function roboticArm(mats) {
  const arm = { base: new THREE.Group(), shoulder: new THREE.Group(), elbow: new THREE.Group(), wrist: new THREE.Group() }, m = mats, L1 = 7.4, L2 = 7.0;
  const boom = (K, L) => {
    K.add(m.dark, cylZ(0.36, 0.72, 32)); K.add(m.white, cylZ(0.38, 0.4, 32)); 
    K.add(m.quilt, scaleUV(cylX(0.2, L - 0.9, 32, true), 1, (L - 0.9) / 2), M(L / 2, 0, 0));
    for (let x = 0.5; x < L; x += 1.07) K.add(m.dark, cylX(0.212, 0.05, 32), M(x, 0, 0));
    K.add(m.gold, scaleUV(cylX(0.215, 0.6, 32, true), 2, 1), M(1.0, 0, 0));
    K.cables([0.4, 1.6, 2.8, 4.0, 5.2, 6.4].map((x) => V3(x, 0.205, 0)), V3(0, 1, 0), 3, 0.012, m.dark, m.dark);
  };
  let K = new Kit(mats, 3);
  K.add(m.dark, cyl(0.55, 0.35, 32, false, 0.45), M(0, 0.17, 0)); K.add(m.white, cyl(0.34, 0.8, 32), M(0, 0.7, 0)); K.build(arm.base, { shadow: false });
  arm.shoulder.position.set(0, 1.0, 0); arm.base.add(arm.shoulder); boom(K, L1); K.build(arm.shoulder);
  arm.elbow.position.set(L1, 0, 0); arm.shoulder.add(arm.elbow); boom(K, L2); K.build(arm.elbow);
  arm.wrist.position.set(L2, 0, 0); arm.elbow.add(arm.wrist);
  K.add(m.dark, new THREE.SphereGeometry(0.32, 24, 16)); K.add(m.white, cylX(0.26, 1.1, 32), M(0.7, 0, 0)); K.add(m.dark, cylX(0.3, 0.2, 32), M(1.3, 0, 0));
  K.add(m.dark, soft(0.16, 0.25, 0.25), M(1.0, 0.36, 0)); K.add(m.white, cylX(0.09, 0.03, 20), M(1.09, 0.36, 0));
  K.build(arm.wrist, { shadow: false });
  return arm;
}

/** High-gain dish on a two-axis mount; `userData.head` tilts. */
export function relayDish(mats) {
  const dish = new THREE.Group(), head = new THREE.Group(), K = new Kit(mats, 9), m = mats;
  K.add(m.white, tube(V3(), V3(0, 2.1, 0), 0.09, 16)); K.add(m.white, cyl(0.2, 0.3, 24), M(0, 0.15, 0)); K.build(dish, { shadow: false });
  head.position.set(0, 2.3, 0); dish.add(head); dish.userData.head = head;
  const bowl = (d) => Array.from({ length: 13 }, (_, i) => [i / 12, (i / 12) ** 2 * 0.35 - d]);
  K.add(m.white, lathe(bowl(0), 48).rotateX(-Math.PI / 2)); K.add(m.gold, scaleUV(lathe(bowl(0.025).reverse(), 48), 4, 1).rotateX(-Math.PI / 2));
  K.add(m.white, new THREE.TorusGeometry(1.0, 0.018, 6, 64), M(0, 0, -0.345));
  for (let i = 0; i < 3; i++) { const a = i * TAU / 3; K.add(m.white, tube(V3(Math.cos(a) * 0.95, Math.sin(a) * 0.95, -0.33), V3(0, 0, -0.9), 0.014, 6)); }
  K.add(m.white, cylZ(0.09, 0.16, 24), M(0, 0, -0.94)); K.add(m.white, soft(0.4, 0.4, 0.3), M(0, 0, 0.18)); K.build(head, { shadow: false });
  return dish;
}

/**
 * A spacewalker, about two metres tall, holding a rail with the right hand; the origin is that hand.
 * Soft cloth over a hard torso, life support on the back, gold visor, red bands for the crew's number one.
 */
export function spacewalker(mats) {
  const g = new THREE.Group(), K = new Kit(mats, 31), m = mats, at = M(-0.40, 0.30, 0.34);
  const P = (p) => V3(...p).applyMatrix4(at), put = (mat, geo, x) => K.add(mat, geo, x.premultiply(at));
  const limb = (a, b, r0, r1, mat = m.suit) => { // sleeve with a bearing ring at its upper end
    const p = P(a), q = P(b), d = q.clone().sub(p), L = d.length(), pts = [];
    for (let i = 0; i <= 14; i++) { const t = i / 14, r = r0 + (r1 - r0) * t; pts.push([r * (Math.min(1, Math.sin(Math.PI * Math.min(t * 1.02 + 0.02, 0.98)) * 2.2) * 0.25 + 0.75) + Math.sin(t * L * 62) * 0.004, t * L]); }
    K.add(mat, scaleUV(lathe(pts, 24), 1, L), along(p, d)); K.add(m.suit, new THREE.SphereGeometry(r0 * 0.93, 20, 14), M(p.x, p.y, p.z)); K.add(m.suit, new THREE.SphereGeometry(r1 * 0.93, 20, 14), M(q.x, q.y, q.z));
  };
  const band = (a, b, t, r, mat) => { const p = P(a), q = P(b); K.add(mat, cyl(r, 0.045, 24), along(p.clone().lerp(q, t), q.clone().sub(p))); };
  K.clad(m.suit, soft(0.50, 0.56, 0.34, 0.13, 5), at.clone(), 0.8);                                            // hard upper torso
  put(m.alu, cyl(0.2, 0.035, 32), M(0, -0.30, 0, 0, 0, 0, 1, 1, 0.82)); K.clad(m.suit, soft(0.42, 0.24, 0.32, 0.11, 4), M(0, -0.42, 0).premultiply(at), 0.8);
  K.clad(m.suit, soft(0.56, 0.80, 0.24, 0.05, 3), M(0, 0.08, 0.29).premultiply(at), 0.8); K.clad(m.white, soft(0.46, 0.18, 0.2, 0.04), M(0, -0.42, 0.28).premultiply(at)); // life support, jet pack
  put(m.grey, box(0.4, 0.012, 0.01), M(0, 0.30, 0.415)); put(m.dark, soft(0.14, 0.05, 0.02, 0.01), M(0.12, 0.2, 0.415));
  K.clad(m.white, soft(0.32, 0.17, 0.13, 0.03), M(0, -0.03, -0.22).premultiply(at)); for (let i = 0; i < 4; i++) put(m.dark, cyl(0.016, 0.03, 10), M(-0.1 + i * 0.066, 0.06, -0.24)); // chest controls
  put(m.alu, cyl(0.155, 0.03, 32), M(0, 0.29, -0.01)); put(m.suit, new THREE.SphereGeometry(0.185, 32, 24), M(0, 0.44, 0.0)); // helmet
  put(m.visor, new THREE.SphereGeometry(0.17, 32, 24, 0, Math.PI, 0.55, 1.7), M(0, 0.44, -0.035, 0, Math.PI, 0, 1.0, 1.0, 1.0)); put(m.white, new THREE.TorusGeometry(0.168, 0.016, 8, 40, Math.PI * 1.25), M(0, 0.45, -0.035, 0, 0, -0.39));
  for (const s of [-1, 1]) { put(m.white, soft(0.06, 0.08, 0.12, 0.02), M(s * 0.2, 0.5, -0.05)); put(m.lamp, new THREE.CircleGeometry(0.02, 16).rotateY(Math.PI), M(s * 0.2, 0.5, -0.112)); put(m.alu, new THREE.TorusGeometry(0.112, 0.014, 8, 28), M(s * 0.25, 0.14, 0, 0, s * 1.25, 0)); }
  // the right hand holds the rail, the left a driver; hips and knees bend as they do when nothing weighs
  const hand = [0.40, -0.30, -0.34];
  limb([0.27, 0.14, 0], [0.47, -0.10, -0.08], 0.10, 0.088); limb([0.47, -0.10, -0.08], [0.41, -0.27, -0.28], 0.086, 0.068); band([0.47, -0.10, -0.08], [0.41, -0.27, -0.28], 0.9, 0.074, m.alu);
  limb([-0.27, 0.14, 0], [-0.47, -0.06, -0.12], 0.10, 0.088); limb([-0.47, -0.06, -0.12], [-0.32, 0.06, -0.42], 0.086, 0.068); band([-0.47, -0.06, -0.12], [-0.32, 0.06, -0.42], 0.9, 0.074, m.alu);
  for (const [x, y, z] of [hand, [-0.29, 0.08, -0.49]]) { put(m.grey, new THREE.SphereGeometry(0.06, 16, 12), M(x, y, z, 0.3, 0, 0, 0.9, 1.1, 1.0)); for (let i = 0; i < 4; i++) put(m.grey, new THREE.CapsuleGeometry(0.014, 0.05, 3, 8), M(x - 0.036 + i * 0.024, y + 0.045, z - 0.035, 1.0, 0, 0)); }
  put(m.white, soft(0.07, 0.16, 0.08, 0.02), M(-0.29, 0.01, -0.53, 0.2, 0, 0)); put(m.dark, cylZ(0.035, 0.2, 20), M(-0.29, 0.11, -0.58)); put(m.alu, cylZ(0.014, 0.12, 12), M(-0.29, 0.11, -0.73)); // pistol-grip driver
  for (const [hip, knee, foot] of [[[0.12, -0.5, 0], [0.18, -0.84, -0.26], [0.17, -1.20, -0.02]], [[-0.12, -0.5, 0], [-0.19, -0.88, -0.14], [-0.22, -1.20, 0.16]]]) {
    limb(hip, knee, 0.128, 0.112); limb(knee, foot, 0.112, 0.094); band(hip, knee, 0.62, 0.130, m.red);
    const p = P(foot); K.clad(m.suit, soft(0.15, 0.14, 0.32, 0.055, 4), M(p.x, p.y - 0.07, p.z - 0.05, -0.45, 0, 0), 1); K.add(m.grey, soft(0.155, 0.03, 0.33, 0.012), M(p.x, p.y - 0.145, p.z - 0.02, -0.45, 0, 0));
  }
  K.build(g);
  return g;
}
