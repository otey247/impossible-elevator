import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clipShader } from '../common.js';
import * as TX from './textures.js';

/*
 * The orbital station: an external platform (balcony + main deck) on the side of a pressurised
 * lab module, with nodes, a long integrated truss, eight tracking solar array wings, radiators,
 * a robotic arm, a high-gain dish, a docked crew capsule, deck furniture, floodlights and
 * blinking navigation lights. Static parts are merged into one mesh per material.
 */

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export function M(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V3(sx, sy, sz));
}

function clean(g) {
  if (!g.index) {
    const n = g.attributes.position.count;
    const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

class Batch {
  constructor() { this.groups = new Map(); }
  add(mat, geo, m) { if (m) geo.applyMatrix4(m); if (!this.groups.has(mat)) this.groups.set(mat, []); this.groups.get(mat).push(geo); return geo; }
  build(parent, { cast = () => true, receive = true } = {}) {
    const out = [];
    for (const [mat, geos] of this.groups) {
      const g = mergeGeometries(geos.map(clean), false);
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = cast(mat);
      mesh.receiveShadow = receive;
      parent.add(mesh);
      out.push(mesh);
    }
    this.groups.clear();
    return out;
  }
}

function scaleUV(g, su, sv) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return g; }
function box(w, h, d, su = 0, sv = 0) { const g = new THREE.BoxGeometry(w, h, d); if (su) scaleUV(g, su, sv); return g; }
function tube(a, b, r, seg = 8, caps = false) {
  const d = b.clone().sub(a); const len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, !caps);
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize()), V3(1, 1, 1)));
  return g;
}
function cylX(r, len, seg = 32, open = false, r2 = r) { const g = new THREE.CylinderGeometry(r2, r, len, seg, 1, open); g.rotateZ(-Math.PI / 2); return g; }
function cylZ(r, len, seg = 32, open = false, r2 = r) { const g = new THREE.CylinderGeometry(r2, r, len, seg, 1, open); g.rotateX(Math.PI / 2); return g; }

export function stationMaterials(envMap) {
  const hull = TX.hullTextures();
  const gold = TX.foilTextures(5, [236, 176, 88]);
  const silver = TX.foilTextures(7, [214, 216, 222]);
  const solar = TX.solarTextures();
  const deck = TX.deckTextures();
  const grate = TX.gratingTextures();
  const S = (o) => new THREE.MeshStandardMaterial({ envMapIntensity: 1.0, ...o });
  const m = {
    hull: S({ map: hull.map, normalMap: hull.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.78, metalness: 0.0 }),
    gold: S({ map: gold.map, normalMap: gold.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.3, metalness: 1.0 }),
    silver: S({ map: silver.map, normalMap: silver.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.26, metalness: 1.0 }),
    alu: S({ color: 0xb9bdc3, roughness: 0.36, metalness: 0.9 }),
    white: S({ color: 0xe4e5e7, roughness: 0.55, metalness: 0.05 }),
    grey: S({ color: 0x6d7076, roughness: 0.5, metalness: 0.5 }),
    dark: S({ color: 0x17181b, roughness: 0.45, metalness: 0.35 }),
    yellow: S({ color: 0xe3ae17, roughness: 0.42, metalness: 0.15 }),
    deck: S({ map: deck.map, normalMap: deck.normalMap, roughnessMap: deck.roughnessMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.62, metalness: 0.8 }),
    grating: S({ map: grate.map, alphaMap: grate.alphaMap, alphaTest: 0.5, roughness: 0.42, metalness: 0.85, side: THREE.DoubleSide }),
    solarF: S({ map: solar.front, roughness: 0.24, metalness: 0.6 }),
    solarB: S({ map: solar.back, roughness: 0.55, metalness: 0.35 }),
    radiator: S({ map: TX.radiatorTexture(), roughness: 0.45, metalness: 0.1 }),
    decal: S({ map: TX.decalTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.6, metalness: 0.3 }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(5.5, 5.8, 6.2) }),
    led: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 1.4, 2.6) }),
    window: new THREE.MeshBasicMaterial({ map: TX.windowTexture(), color: new THREE.Color(1.15, 1.08, 1.0) }),
    glass: S({ color: 0x0a0c10, roughness: 0.08, metalness: 0.9 }),
  };
  m.deck.map.repeat.set(1, 1);
  for (const k in m) if (m[k].isMeshStandardMaterial && envMap) m[k].envMap = envMap;
  return m;
}

export function buildStation(world, mats) {
  const root = new THREE.Group();
  root.name = 'station';
  world.add(root);
  const B = new Batch();
  const colliders = [];
  const colBox = (cx, cz, sx, sz, ry = 0, h = 6) => colliders.push(world.addBox(M(cx, h / 2 - 0.5, cz, 0, ry, 0), V3(sx, h, sz)));
  const colSeg = (x1, z1, x2, z2, t = 0.3) => { const dx = x2 - x1, dz = z2 - z1; const L = Math.hypot(dx, dz); colBox((x1 + x2) / 2, (z1 + z2) / 2, L + t, t, -Math.atan2(dz, dx)); };

  /* ---------------- floors ---------------- */
  // tread-plate slab helper (top at y=0)
  const slab = (x0, x1, z0, z1) => {
    const w = x1 - x0, d = z1 - z0;
    const g = box(w, 0.08, d);
    // world-scaled UVs on top face
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + x0 + w / 2) / 2.4, (pos.getZ(i) + z0 + d / 2) / 2.4);
    B.add(mats.deck, g, M(x0 + w / 2, -0.04, z0 + d / 2));
    // edge channel
    for (const [a, b, c, e] of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]]) {
      const L = Math.hypot(c - a, e - b);
      B.add(mats.grey, box(L, 0.22, 0.08), M((a + c) / 2, -0.15, (b + e) / 2, 0, -Math.atan2(e - b, c - a), 0));
    }
    // under-beams
    for (let x = x0 + 0.6; x < x1; x += 1.6) B.add(mats.grey, box(0.12, 0.3, d - 0.2), M(x, -0.25, (z0 + z1) / 2));
  };
  // main deck behind/around the gate
  slab(-8, 8, -0.36, 6.4);
  // walkway to the doorway platform and the platform itself
  slab(-15, -8, 2.2, 4.0);
  slab(-20.2, -15, 0.4, 5.8);

  // balcony: see-through bar grating on a frame, cantilevered in front of the gate
  const bx0 = -2.6, bx1 = 2.6, bz0 = -4.6, bz1 = -0.36;
  {
    const w = bx1 - bx0, d = bz1 - bz0;
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    scaleUV(g, w / 0.4, d / 0.4);
    B.add(mats.grating, g, M(0, -0.005, (bz0 + bz1) / 2));
    // frame + beams visible through the grating
    for (const x of [bx0 + 0.04, bx1 - 0.04]) B.add(mats.alu, box(0.08, 0.14, d), M(x, -0.07, (bz0 + bz1) / 2));
    B.add(mats.alu, box(w, 0.14, 0.08), M(0, -0.07, bz0 + 0.04));
    for (const x of [-1.3, 0, 1.3]) {
      B.add(mats.grey, box(0.03, 0.26, d), M(x, -0.16, (bz0 + bz1) / 2)); // web
      B.add(mats.grey, box(0.14, 0.02, d), M(x, -0.04, (bz0 + bz1) / 2)); // flange
      B.add(mats.grey, box(0.14, 0.02, d), M(x, -0.29, (bz0 + bz1) / 2));
    }
    for (const z of [-1.4, -2.5, -3.6]) B.add(mats.grey, box(w, 0.18, 0.05), M(0, -0.11, z));
    // diagonal struts back to the deck structure
    for (const x of [-2.2, 2.2]) B.add(mats.alu, tube(V3(x, -0.15, -4.4), V3(x * 0.8, -2.4, 0.2), 0.06), null);
    B.add(mats.alu, tube(V3(-1.76, -2.4, 0.2), V3(1.76, -2.4, 0.2), 0.07), null);
    B.add(mats.alu, tube(V3(0, -0.15, -2.5), V3(0, -2.4, 0.2), 0.05), null);
  }

  /* ---------------- railings ---------------- */
  const leds = [];
  const railing = (x1, z1, x2, z2, { kick = true, led = true, posts = true } = {}) => {
    const a = V3(x1, 0, z1), b = V3(x2, 0, z2);
    const L = a.distanceTo(b);
    const n = Math.max(1, Math.ceil(L / 1.35));
    const yaw = -Math.atan2(z2 - z1, x2 - x1);
    if (posts) for (let i = 0; i <= n; i++) {
      const p = a.clone().lerp(b, i / n);
      B.add(mats.alu, box(0.05, 1.1, 0.05), M(p.x, 0.55, p.z, 0, yaw, 0));
      B.add(mats.grey, box(0.12, 0.02, 0.12), M(p.x, 0.01, p.z, 0, yaw, 0));
    }
    B.add(mats.yellow, tube(V3(x1, 1.1, z1), V3(x2, 1.1, z2), 0.026, 10), null);
    B.add(mats.alu, tube(V3(x1, 0.58, z1), V3(x2, 0.58, z2), 0.016, 8), null);
    if (kick) B.add(mats.alu, box(L, 0.12, 0.012), M((x1 + x2) / 2, 0.06, (z1 + z2) / 2, 0, yaw, 0));
    if (led) leds.push([x1, z1, x2, z2, yaw, L]);
    colSeg(x1, z1, x2, z2);
  };
  // balcony
  railing(bx0, bz0, bx1, bz0);
  railing(bx0, bz0, bx0, bz1);
  railing(bx1, bz0, bx1, bz1);
  // main deck front edges beside the balcony, sides (with the walkway opening), back
  railing(-8, -0.36, bx0, -0.36);
  railing(bx1, -0.36, 8, -0.36);
  railing(8, -0.36, 8, 6.4);
  railing(-8, -0.36, -8, 2.2);
  railing(-8, 4.0, -8, 6.4);
  railing(-8, 6.4, 8, 6.4, { led: false });
  // walkway
  railing(-15, 2.2, -8, 2.2);
  railing(-15, 4.0, -8, 4.0);
  // doorway platform
  railing(-20.2, 0.4, -15, 0.4);
  railing(-15, 0.4, -15, 2.2);
  railing(-15, 4.0, -15, 5.8);
  railing(-20.2, 5.8, -15, 5.8);
  railing(-20.2, 0.4, -20.2, 5.8);
  for (const [x1, z1, x2, z2, yaw, L] of leds) {
    // LED strip on the inner face of the kick plate
    const nx = Math.sin(yaw) * 0.02, nz = Math.cos(yaw) * 0.02;
    B.add(mats.led, box(L, 0.012, 0.006), M((x1 + x2) / 2 - nx, 0.1, (z1 + z2) / 2 - nz, 0, yaw, 0));
  }

  /* ---------------- decals ---------------- */
  const decal = (u0, v0, u1, v1, w, d, x, z, ry = 0) => {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    B.add(mats.decal, g, M(x, 0.003, z, 0, ry, 0));
  };
  decal(0, 0.5, 0.5, 1, 2.0, 1.0, 5.2, 3.2, Math.PI);             // "12"
  decal(0.5, 0.75, 1, 1, 5.2, 0.32, 0, -0.62, 0);                 // hazard band at the balcony threshold
  decal(0.5, 0.5, 1, 0.75, 2.4, 0.5, -4.6, 0.8, Math.PI);           // tether text
  decal(0, 0.25, 1, 0.5, 6.4, 0.25, -4.6, 3.1, 0);                 // walkway line
  decal(0, 0.25, 1, 0.5, 6.6, 0.25, -11.5, 3.1, 0);
  decal(0, 0, 0.5, 0.25, 3.0, 0.75, 3.6, 5.6, Math.PI);             // stencil
  decal(0.5, 0, 1, 0.25, 1.6, 0.8, -6.6, 5.3, Math.PI);             // tether point

  /* ---------------- pressurised modules ---------------- */
  const windows = [];
  const moduleX = (x0, x1, y, z, r, { cones = true, foilEnds = 'silver' } = {}) => {
    const len = x1 - x0, cx = (x0 + x1) / 2;
    B.add(mats.hull, scaleUV(cylX(r, len, 56, true), (2 * Math.PI * r) / 2.4, len / 2.4), M(cx, y, z));
    for (let x = x0 + 0.15; x <= x1 - 0.1; x += (len - 0.3) / Math.max(1, Math.round(len / 3.2))) B.add(mats.alu, cylX(r + 0.035, 0.12, 56, true), M(x, y, z));
    if (cones) for (const s of [-1, 1]) {
      const ex = s < 0 ? x0 : x1;
      const g = new THREE.CylinderGeometry(r * 0.62, r, 0.9, 48, 1, true); g.rotateZ(s < 0 ? Math.PI / 2 : -Math.PI / 2);
      B.add(foilEnds === 'gold' ? mats.gold : mats.silver, scaleUV(g, 4, 1), M(ex + s * 0.45, y, z));
      B.add(mats.alu, cylX(r * 0.62, 0.35, 40), M(ex + s * 1.05, y, z));
    }
    // handrails along the hull
    for (const a of [0.55, 1.25, 2.1, 2.75, -0.4]) {
      const yy = y + Math.sin(a) * (r + 0.14), zz = z - Math.cos(a) * (r + 0.14);
      B.add(mats.yellow, tube(V3(x0 + 0.6, yy, zz), V3(x1 - 0.6, yy, zz), 0.022, 6), null);
      for (let x = x0 + 0.8; x < x1 - 0.6; x += 1.4) {
        const y2 = y + Math.sin(a) * r, z2 = z - Math.cos(a) * r;
        B.add(mats.yellow, tube(V3(x, y2, z2), V3(x, yy, zz), 0.016, 5), null);
      }
    }
  };
  // Module A (lab) right behind the deck, nodes, further modules
  moduleX(-9, 9, 2.5, 9.0, 2.2);
  moduleX(-26, -12.6, 2.5, 9.0, 2.05, { foilEnds: 'gold' });
  moduleX(12.6, 25, 2.5, 9.0, 2.05);
  for (const nx of [-10.8, 10.8]) {
    B.add(mats.hull, scaleUV(cylX(2.35, 3.6, 48, true), 6, 1.5), M(nx, 2.5, 9.0));
    for (const s of [-1, 1]) B.add(mats.silver, scaleUV(cylX(2.35, 0.25, 48, true, 2.2), 4, 1), M(nx + s * 1.9, 2.5, 9.0));
    B.add(mats.alu, cylZ(0.95, 0.5, 32), M(nx, 2.5, 9.0 - 2.5)); // forward port
    B.add(mats.alu, new THREE.CylinderGeometry(0.95, 0.95, 0.5, 32), M(nx, 5.0, 9.0)); // zenith port
  }
  // aft module from node 1 (seen when looking back)
  {
    const g = new THREE.CylinderGeometry(2.05, 2.05, 11, 48, 1, true); g.rotateX(Math.PI / 2);
    B.add(mats.hull, scaleUV(g, 5.4, 4.6), M(-10.8, 2.5, 17.0));
    const c = new THREE.CylinderGeometry(1.3, 2.05, 0.9, 40, 1, true); c.rotateX(Math.PI / 2);
    B.add(mats.gold, scaleUV(c, 4, 1), M(-10.8, 2.5, 22.95));
  }
  // windows with warm interior light on module A's deck side, and a big hatch
  for (const [x, a] of [[-6.5, 0.15], [-3.2, 0.15], [3.2, 0.15], [6.5, 0.15], [-4.8, 0.9], [4.8, 0.9]]) {
    const yy = 2.5 + Math.sin(a) * 2.205, zz = 9.0 - Math.cos(a) * 2.205;
    const rot = M(x, yy, zz, -a, Math.PI, 0);
    B.add(mats.window, new THREE.CircleGeometry(0.22, 24), rot);
    B.add(mats.alu, new THREE.TorusGeometry(0.25, 0.04, 6, 24), rot);
    windows.push(V3(x, yy, zz));
  }
  {
    const a = -0.05, yy = 2.5 + Math.sin(a) * 2.2, zz = 9.0 - Math.cos(a) * 2.2;
    B.add(mats.grey, new THREE.CylinderGeometry(0.62, 0.62, 0.16, 40).rotateX(Math.PI / 2), M(0, yy + 0.4, zz - 0.06, -a, 0, 0));
    B.add(mats.alu, new THREE.TorusGeometry(0.66, 0.06, 8, 40), M(0, yy + 0.4, zz - 0.12, -a, 0, 0));
    B.add(mats.yellow, tube(V3(-0.35, yy + 0.4, zz - 0.2), V3(0.35, yy + 0.4, zz - 0.2), 0.025), null);
    B.add(mats.window, new THREE.CircleGeometry(0.13, 20), M(0, yy + 0.75, zz - 0.15, -a, Math.PI, 0));
  }
  // struts tying the deck to the module
  for (const x of [-6, -2, 2, 6]) {
    B.add(mats.alu, tube(V3(x, -0.25, 6.3), V3(x, 0.6, 7.6), 0.07), null);
    B.add(mats.alu, tube(V3(x, -0.3, 3.0), V3(x * 0.9, 0.4, 7.4), 0.06), null);
  }
  // under-deck service bay: cable trays and MLI-wrapped boxes hanging below the main deck
  for (const [x, z, w, d] of [[-5, 2.5, 1.6, 1.0], [-1.5, 4.5, 2.0, 1.2], [4.5, 1.5, 1.4, 1.4]]) B.add(mats.gold, box(w, 0.7, d, 1, 1), M(x, -0.75, z));

  /* ---------------- integrated truss ---------------- */
  const TY = 9.9, TZ = 9.0, TH = 1.5, TX0 = -50, TX1 = 50;
  for (const [dy, dz] of [[-TH, -TH], [-TH, TH], [TH, -TH], [TH, TH]]) B.add(mats.white, tube(V3(TX0, TY + dy, TZ + dz), V3(TX1, TY + dy, TZ + dz), 0.11, 8), null);
  const bay = 3.125;
  for (let x = TX0; x <= TX1 + 0.01; x += bay) {
    const c = [[-TH, -TH], [TH, -TH], [TH, TH], [-TH, TH]];
    for (let i = 0; i < 4; i++) {
      const [y1, z1] = c[i], [y2, z2] = c[(i + 1) % 4];
      B.add(mats.white, tube(V3(x, TY + y1, TZ + z1), V3(x, TY + y2, TZ + z2), 0.07, 6), null);
      if (x + bay <= TX1 + 0.01) {
        const flip = (Math.round((x - TX0) / bay) % 2) ? 1 : 0;
        const [ya, za] = flip ? [y1, z1] : [y2, z2], [yb, zb] = flip ? [y2, z2] : [y1, z1];
        B.add(mats.alu, tube(V3(x, TY + ya, TZ + za), V3(x + bay, TY + yb, TZ + zb), 0.05, 6), null);
      }
    }
  }
  // equipment along the truss: boxes, foil-wrapped units, cable trays
  {
    let x = TX0 + 1.5;
    let k = 0;
    while (x < TX1 - 1.5) {
      const w = 1.0 + ((k * 7919) % 13) / 10, h = 0.6 + ((k * 104729) % 7) / 10;
      if (Math.abs(x) > 23 || Math.abs(x) < 20) {
        const mat = [mats.gold, mats.white, mats.silver, mats.grey][k % 4];
        B.add(mat, box(w, h, 1.3, 1, 1), M(x, TY + TH + h / 2, TZ - 0.4 + (k % 3) * 0.3));
        if (k % 2 === 0) B.add(mats.white, box(w * 0.8, 0.5, 0.9, 1, 1), M(x + 0.2, TY - 0.2, TZ - TH - 0.45));
      }
      x += w + 0.6 + ((k * 31) % 5) / 5;
      k++;
    }
    B.add(mats.grey, box(TX1 - TX0, 0.08, 0.5), M(0, TY - TH + 0.05, TZ - TH - 0.3));
  }
  // rotary joints (SARJ)
  for (const s of [-1, 1]) {
    B.add(mats.silver, scaleUV(cylX(2.0, 1.4, 48), 4, 1), M(s * 21.5, TY, TZ));
    B.add(mats.dark, cylX(2.05, 0.2, 48), M(s * 21.5, TY, TZ));
  }
  // supports from module A up to the truss
  for (const x of [-4, 4]) for (const s of [-1, 1]) B.add(mats.white, tube(V3(x + s * 1.2, 4.6, 9.0 + s * 0.4), V3(x, TY - TH, TZ + s * 1.2), 0.12), null);
  B.add(mats.gold, box(3.0, 1.2, 2.2, 1, 1), M(0, TY - TH - 0.6, TZ));

  /* ---------------- radiators (static, edge-on to the sun) ---------------- */
  for (const s of [-1, 1]) {
    const x = s * 13;
    B.add(mats.white, tube(V3(x, TY, TZ + TH), V3(x, TY, TZ + 4.0), 0.12), null);
    for (let i = 0; i < 4; i++) {
      const z0 = TZ + 4.2 + i * 4.9;
      const g = new THREE.PlaneGeometry(3.2, 4.6); g.rotateX(-Math.PI / 2);
      B.add(mats.radiator, g, M(x, TY + 0.06, z0 + 2.3));
      const g2 = new THREE.PlaneGeometry(3.2, 4.6); g2.rotateX(Math.PI / 2);
      B.add(mats.radiator, g2, M(x, TY - 0.06, z0 + 2.3));
      B.add(mats.alu, box(3.3, 0.14, 0.1), M(x, TY, z0));
      B.add(mats.alu, box(0.08, 0.1, 4.6), M(x - 1.62, TY, z0 + 2.3));
      B.add(mats.alu, box(0.08, 0.1, 4.6), M(x + 1.62, TY, z0 + 2.3));
    }
  }

  /* ---------------- deck furniture ---------------- */
  // payload pallets (right side of the main deck)
  const pallet = (x, z, ry) => {
    const mm = (dx, dy, dz) => M(x, 0, z, 0, ry, 0).multiply(M(dx, dy, dz));
    B.add(mats.grey, box(2.2, 0.12, 1.5), mm(0, 0.06, 0));
    B.add(mats.gold, box(1.0, 0.8, 1.2, 1, 1), mm(-0.5, 0.52, 0));
    B.add(mats.white, box(0.9, 0.55, 1.1, 1, 1), mm(0.55, 0.4, -0.1));
    B.add(mats.dark, cylX(0.16, 0.5, 20), mm(0.55, 0.8, -0.1));
    B.add(mats.glass, new THREE.CircleGeometry(0.12, 20).rotateY(Math.PI / 2), mm(0.81, 0.8, -0.1));
    B.add(mats.silver, box(0.5, 0.35, 0.5, 1, 1), mm(0.6, 0.85, 0.35));
    B.add(mats.yellow, tube(V3(-1.0, 1.0, 0.65).applyMatrix4(mm(0, 0, 0)), V3(0.0, 1.0, 0.65).applyMatrix4(mm(0, 0, 0)), 0.02), null);
    colliders.push(world.addBox(mm(0, 0.5, 0), V3(2.3, 1.2, 1.6)));
  };
  pallet(5.6, 2.6, 0.08);
  pallet(5.4, 4.9, -0.05);
  // tool stowage box + tether reel on the left
  B.add(mats.white, box(1.1, 0.65, 0.6, 1, 1), M(-5.6, 0.33, 5.7));
  B.add(mats.yellow, tube(V3(-6.0, 0.7, 5.42), V3(-5.2, 0.7, 5.42), 0.018), null);
  B.add(mats.grey, cylZ(0.25, 0.15, 24), M(-4.2, 0.5, 5.9));
  B.add(mats.grey, box(0.1, 0.5, 0.1), M(-4.2, 0.25, 5.95));
  colliders.push(world.addBox(M(-5.0, 0.4, 5.75), V3(2.2, 0.8, 0.8)));
  // foot restraint on the balcony corner
  B.add(mats.grey, tube(V3(-2.1, 0, -4.1), V3(-2.1, 0.35, -3.9), 0.04), null);
  B.add(mats.dark, box(0.5, 0.05, 0.36), M(-2.1, 0.37, -3.85));

  // floodlight masts: two aimed at the balcony, one lighting the doorway on the far platform
  const floods = [];
  for (const [px, pz, h, target, I] of [[-7.55, 6.05, 3.4, V3(0, 0, -2.4), 45], [7.55, 6.05, 3.4, V3(0, 0, -2.4), 45], [-15.45, 5.45, 2.9, V3(-17.2, 1.0, 3.1), 22]]) {
    B.add(mats.alu, tube(V3(px, 0, pz), V3(px, h, pz), 0.07, 10), null);
    B.add(mats.grey, box(0.3, 0.06, 0.3), M(px, 0.03, pz));
    const pos = V3(px, h + 0.05, pz);
    const head = new THREE.Matrix4().lookAt(target, pos, V3(0, 1, 0)).setPosition(pos);
    B.add(mats.dark, box(0.55, 0.32, 0.32), head);
    B.add(mats.grey, box(0.08, 0.3, 0.08), head.clone().multiply(M(0, -0.2, -0.05)));
    B.add(mats.lamp, new THREE.PlaneGeometry(0.48, 0.24), head.clone().multiply(M(0, 0, 0.165)));
    colliders.push(world.addCircle(px, pz, 0.12));
    floods.push({ pos, target, I });
  }

  // deck beacons
  const navPts = [];
  const nav = (x, y, z, color, mode, phase = 0, size = 1) => navPts.push({ p: V3(x, y, z), c: color, mode, phase, size });
  for (const [x, z] of [[-2.6, -4.6], [2.6, -4.6], [-20.2, 0.4], [-20.2, 5.8]]) {
    B.add(mats.dark, new THREE.CylinderGeometry(0.05, 0.06, 0.08, 12), M(x, 1.16, z));
    nav(x, 1.24, z, [1.0, 0.55, 0.15], 1, x * 0.1 + z, 0.6);
  }

  /* ---------------- docked crew capsule ---------------- */
  const capsule = new THREE.Group();
  capsule.position.set(10.8, 2.5, 6.25);
  capsule.rotation.x = -Math.PI / 2; // lathe axis (+y) points to world -z
  {
    const CB = new Batch();
    const lathe = (pts, mat, seg = 48, su = 0, sv = 0) => { const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg); if (su) scaleUV(g, su, sv); return CB.add(mat, g); };
    lathe([[0.78, 0], [0.78, 0.35], [0.7, 0.36]], mats.alu);
    lathe([[0.7, 0.36], [0.82, 0.5], [0.98, 1.1]], mats.white);
    lathe([[0.98, 1.1], [1.86, 3.55]], mats.hull, 64, 4, 1.1);
    lathe([[1.86, 3.55], [1.9, 3.62], [1.9, 3.82], [1.84, 3.86]], mats.dark);
    lathe([[1.84, 3.86], [1.84, 6.5]], mats.white, 64);
    lathe([[1.84, 6.5], [1.78, 6.58], [1.2, 6.62], [0.0, 6.64]], mats.dark);
    // service-section bands and the aft ring
    for (const y of [4.1, 6.35]) CB.add(mats.grey, new THREE.CylinderGeometry(1.875, 1.875, 0.1, 64, 1, true), M(0, y, 0));
    // trunk solar cells on one half
    const tg = new THREE.CylinderGeometry(1.856, 1.856, 1.9, 48, 1, true, -0.2, Math.PI * 0.95);
    scaleUV(tg, 2.4, 0.42);
    CB.add(mats.solarF, tg, M(0, 5.25, 0));
    // radiator fins on the trunk
    for (const a of [Math.PI * 1.25, Math.PI * 1.75]) CB.add(mats.radiator, box(0.06, 2.3, 1.0), M(Math.cos(a) * 2.3, 5.15, Math.sin(a) * 2.3, 0, -a, 0));
    // aft engine cluster: four bells and a central plug on the dark bulkhead
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const bell = new THREE.LatheGeometry([[0.08, 0], [0.1, 0.06], [0.2, 0.32], [0.24, 0.42]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
      CB.add(mats.grey, bell, M(Math.cos(a) * 1.05, 6.62, Math.sin(a) * 1.05));
      CB.add(mats.dark, new THREE.CylinderGeometry(0.14, 0.14, 0.1, 16), M(Math.cos(a) * 1.05, 6.62, Math.sin(a) * 1.05));
    }
    CB.add(mats.gold, new THREE.CylinderGeometry(0.42, 0.5, 0.18, 24), M(0, 6.7, 0));
    // windows and RCS thruster pods sitting on the cone (r(y) = 0.98 + 0.359 (y - 1.1))
    const coneR = (y) => 0.98 + 0.359 * (y - 1.1), slope = Math.atan(0.359);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const rw = coneR(2.2) + 0.012;
      const wm = M(Math.cos(a) * rw, 2.2, Math.sin(a) * rw, 0, -a + Math.PI / 2, 0).multiply(M(0, 0, 0, -slope, 0, 0));
      CB.add(mats.glass, box(0.32, 0.24, 0.02), wm);
      CB.add(mats.dark, box(0.38, 0.3, 0.012), wm.clone().multiply(M(0, 0, -0.006)));
      const ap = a + 0.45, rp = coneR(1.7) + 0.06;
      CB.add(mats.dark, box(0.26, 0.36, 0.12), M(Math.cos(ap) * rp, 1.7, Math.sin(ap) * rp, 0, -ap + Math.PI / 2, 0).multiply(M(0, 0, 0, -slope, 0, 0)));
      for (const dy of [-0.1, 0.1]) CB.add(mats.grey, new THREE.CylinderGeometry(0.03, 0.045, 0.08, 10).rotateX(Math.PI / 2), M(Math.cos(ap) * (rp + 0.08), 1.7 + dy, Math.sin(ap) * (rp + 0.08), 0, -ap + Math.PI / 2, 0));
    }
    // a band of black thermal tiles near the nose and grab handles
    CB.add(mats.dark, new THREE.LatheGeometry([[0.985, 1.12], [1.06, 1.32]].map(([r, y]) => new THREE.Vector2(r, y)), 48));
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; CB.add(mats.yellow, tube(V3(Math.cos(a) * 1.5, 2.6, Math.sin(a) * 1.5), V3(Math.cos(a) * 1.78, 3.4, Math.sin(a) * 1.78), 0.018, 5), null); }
    CB.build(capsule);
  }
  root.add(capsule);
  nav(10.8, 2.5 + 2.0, 6.25 - 3.0, [1, 1, 1], 2, 1.3, 0.7);
  colliders.push(world.addBox(M(10.8, 2.5, 2.9), V3(3.9, 4, 7.6)));

  /* ---------------- solar arrays (two rotating sides) ---------------- */
  const arrays = [];
  for (const s of [-1, 1]) {
    const grp = new THREE.Group();
    grp.position.set(0, TY, TZ);
    const AB = new Batch();
    for (const xc of [s * 28, s * 40]) {
      // mast base + blanket boxes
      AB.add(mats.grey, box(1.2, 3.4, 1.2), M(xc, 0, 0));
      for (const dir of [-1, 1]) {
        const y0 = dir * 2.0, L = 33;
        // mast (thin coilable truss)
        AB.add(mats.alu, tube(V3(xc, y0, 0.25), V3(xc, y0 + dir * (L + 0.6), 0.25), 0.09, 6), null);
        for (let k = 1; k < 16; k++) AB.add(mats.alu, tube(V3(xc - 0.12, y0 + dir * k * 2.1, 0.25), V3(xc + 0.12, y0 + dir * k * 2.1, 0.25), 0.02, 4), null);
        for (const side of [-1, 1]) {
          const bxc = xc + side * (0.32 + 2.3);
          const f = new THREE.PlaneGeometry(4.6, L); f.rotateY(Math.PI); scaleUV(f, 1, L / 4.6);
          AB.add(mats.solarF, f, M(bxc, y0 + dir * L / 2, -0.01));
          const b = new THREE.PlaneGeometry(4.6, L); scaleUV(b, 1, L / 4.6 * 2);
          AB.add(mats.solarB, b, M(bxc, y0 + dir * L / 2, 0.01));
          // tensioning box at the tip and storage box at the base
          AB.add(mats.grey, box(4.7, 0.35, 0.45), M(bxc, y0 + dir * (L + 0.2), 0));
          AB.add(mats.gold, box(4.7, 0.55, 0.55, 1, 1), M(bxc, y0, 0));
        }
        nav(xc, TY + y0 + dir * (L + 0.6), TZ, [1, 1, 1], 2, xc * 0.37 + dir, 1.2);
      }
    }
    AB.build(grp, { cast: () => false });
    root.add(grp);
    arrays.push(grp);
  }

  /* ---------------- robotic arm ---------------- */
  const arm = { base: new THREE.Group(), shoulder: new THREE.Group(), elbow: new THREE.Group(), wrist: new THREE.Group() };
  {
    arm.base.position.set(-3.6, 4.72, 8.0);
    const AB0 = new Batch();
    AB0.add(mats.grey, new THREE.CylinderGeometry(0.45, 0.55, 0.35, 32), M(0, 0.17, 0));
    AB0.add(mats.white, new THREE.CylinderGeometry(0.34, 0.34, 0.8, 32), M(0, 0.7, 0));
    AB0.build(arm.base);
    arm.shoulder.position.set(0, 1.0, 0);
    arm.base.add(arm.shoulder);
    const L1 = 7.4, L2 = 7.0;
    const AB1 = new Batch();
    AB1.add(mats.dark, cylZ(0.38, 0.7, 32), M(0, 0, 0));
    AB1.add(mats.white, cylX(0.2, L1, 24), M(L1 / 2, 0, 0));
    AB1.add(mats.gold, cylX(0.215, 0.7, 24), M(1.0, 0, 0));
    AB1.add(mats.dark, cylX(0.23, 0.12, 24), M(L1 - 0.6, 0, 0));
    AB1.build(arm.shoulder);
    arm.elbow.position.set(L1, 0, 0);
    arm.shoulder.add(arm.elbow);
    const AB2 = new Batch();
    AB2.add(mats.dark, cylZ(0.36, 0.7, 32), M(0, 0, 0));
    AB2.add(mats.white, cylX(0.19, L2, 24), M(L2 / 2, 0, 0));
    AB2.add(mats.gold, cylX(0.205, 0.6, 24), M(L2 - 1.2, 0, 0));
    AB2.build(arm.elbow);
    arm.wrist.position.set(L2, 0, 0);
    arm.elbow.add(arm.wrist);
    const AB3 = new Batch();
    AB3.add(mats.dark, new THREE.SphereGeometry(0.32, 20, 12), M(0, 0, 0));
    AB3.add(mats.white, cylX(0.26, 1.1, 24), M(0.7, 0, 0));
    AB3.add(mats.grey, cylX(0.3, 0.2, 24), M(1.3, 0, 0));
    AB3.add(mats.dark, box(0.12, 0.25, 0.25), M(1.0, 0.3, 0));
    AB3.build(arm.wrist);
    root.add(arm.base);
  }

  /* ---------------- high-gain dish ---------------- */
  const dish = new THREE.Group();
  {
    dish.position.set(7.0, TY + TH, TZ);
    const DB = new Batch();
    DB.add(mats.white, tube(V3(0, 0, 0), V3(0, 2.2, 0), 0.1), null);
    DB.build(dish);
    const head = new THREE.Group();
    head.position.set(0, 2.3, 0);
    dish.add(head);
    const HB = new Batch();
    const pts = [];
    for (let i = 0; i <= 12; i++) { const r = i / 12 * 1.0; pts.push(new THREE.Vector2(r, r * r * 0.35)); }
    const dg = new THREE.LatheGeometry(pts, 40); dg.rotateX(-Math.PI / 2 + 0.0);
    HB.add(mats.white, dg, M(0, 0, 0));
    const bg = new THREE.LatheGeometry(pts.slice().reverse().map((p) => new THREE.Vector2(p.x, p.y - 0.02)), 40); bg.rotateX(-Math.PI / 2);
    HB.add(mats.gold, bg, M(0, 0, 0));
    for (let i = 0; i < 3; i++) { const a = i * 2.094; HB.add(mats.grey, tube(V3(Math.cos(a) * 0.95, Math.sin(a) * 0.95, -0.33), V3(0, 0, -0.9), 0.02, 4), null); }
    HB.add(mats.dark, cylZ(0.08, 0.2, 12), M(0, 0, -0.95));
    HB.build(head);
    dish.userData.head = head;
    root.add(dish);
  }

  /* ---------------- navigation lights ---------------- */
  nav(TX0 - 0.3, TY, TZ, [1.0, 0.08, 0.05], 1, 0, 1.6);
  nav(TX1 + 0.3, TY, TZ, [0.1, 1.0, 0.25], 1, 0.5, 1.6);
  nav(-26.9, 2.5, 9.0, [1.0, 0.1, 0.05], 3, 0.2, 0.9);
  nav(25.9, 2.5, 9.0, [0.1, 1.0, 0.25], 3, 0.7, 0.9);
  nav(-10.8, 2.5, 23.6, [1, 1, 1], 2, 2.1, 1.0);
  const navPoints = buildNavLights(navPts);
  root.add(navPoints);

  const staticMeshes = B.build(root, { cast: (m) => m !== mats.decal && m !== mats.led && m !== mats.lamp && m !== mats.window && m !== mats.radiator });
  return { root, arrays, arm, dish, capsule, floods, navPoints, windows, staticMeshes, colliders };
}

/** Blinking navigation lights + beacons as one GPU point system. */
function buildNavLights(pts) {
  const n = pts.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), prm = new Float32Array(n * 3);
  pts.forEach((p, i) => { pos.set([p.p.x, p.p.y, p.p.z], i * 3); col.set(p.c, i * 3); prm.set([p.mode, p.phase, p.size], i * 3); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aPrm', new THREE.BufferAttribute(prm, 3));
  const mat = clipShader({
    uniforms: { uTime: { value: 0 }, uPR: { value: Math.min(window.devicePixelRatio, 2) } },
    vertexShader: /* glsl */`
      attribute vec3 aCol; attribute vec3 aPrm;
      uniform float uTime, uPR;
      varying vec3 vCol; varying float vI;
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float mode = aPrm.x, ph = aPrm.y;
        float t = uTime + ph * 3.7;
        float I = 1.0;
        if (mode < 1.5) I = 0.25 + 0.75 * smoothstep(0.55, 0.6, fract(t * 0.5)) * (1.0 - smoothstep(0.85, 0.9, fract(t * 0.5)));   // slow blink
        else if (mode < 2.5) { float f = fract(t * 0.42); I = exp(-f * 40.0) + exp(-max(f - 0.12, 0.0) * 40.0) * step(0.12, f) * 0.8; }    // double strobe
        else I = 0.6 + 0.4 * sin(t * 2.0);
        vI = I;
        vCol = aCol;
        float d = -mvPosition.z;
        gl_PointSize = clamp(uPR * aPrm.z * 260.0 / d, 2.0, 64.0) * (0.6 + 0.4 * I);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying float vI;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c) * 2.0;
        float core = smoothstep(0.22, 0.0, r);
        float halo = exp(-r * 5.0) * 0.6;
        gl_FragColor = vec4(vCol * (core * 9.0 + halo * 2.0) * vI, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.name = 'nav-lights';
  return p;
}
