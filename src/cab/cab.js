import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { labelTexture, DotMatrix, canvas, toTexture, FONT_DISPLAY } from './textures.js';
import { mulberry32 } from '../core/noise.js';
import { createCarLight, receiveCarLight } from './carlight.js';
import { traceUniforms } from './traces.glsl.js';
import { Shaft, WINDOW } from './shaft.js';
import { finish, floorFinish, finishTextures, scaled, terrazzo, pressFingers, LEAF, METAL } from './finish.js';
import { certificate, castPlate, diffuser, downlight, panelGlass, scratchedPane } from './plates.js';

// Cab dimensions (metres). Door plane is z = 0, interior extends to +z.
/**
 * Where its bounced light is kept (see core/gi.js). The room is given a little larger than it is: on its very edge,
 * rounding would decide row by row what the walls reflect.
 */
export const CAB_LIGHT = { min: [-0.86, 0.08, 0.2], max: [0.86, 2.38, 2.12], res: [6, 7, 6], from: [0, 1.4, 1.25], room: [[-0.97, -0.02, 0.10], [0.97, 2.47, 2.22]] };

export const CAB = {
  W: 1.9, D: 2.2, H: 2.45,
  wall: 0.1, front: 0.12,
  doorW: 0.9, doorH: 2.1,
};
CAB.halfW = CAB.W / 2;
const REVEAL = 0.13; // brightness of the gaps between the panels

export const BUTTON_LAYOUT = [
  ['44', '21'],
  ['13', '12'],
  ['9', '7'],
  ['2', 'L'],
  ['-3', 'KEY'],
  ['OPEN', 'CLOSE'],
  ['ALARM', 'PHONE'],
];

/** Texture coordinates in metres on the plane each face lies in, measured from the part's parent: wear and grain keep their size and place. */
function metric(g, x = 0, y = 0, z = 0) {
  const at = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < at.count; i++) {
    const px = at.getX(i) + x, py = at.getY(i) + y, pz = at.getZ(i) + z, ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (az >= ax && az >= ay) uv.setXY(i, px, py); else if (ax >= ay) uv.setXY(i, pz, py); else uv.setXY(i, px, pz);
  }
  return g;
}

function box(parent, w, h, d, mat, x, y, z, opts = {}) {
  const g = opts.round ? new RoundedBoxGeometry(w, h, d, 2, opts.round) : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(metric(g, x, y, z), mat);
  m.position.set(x, y, z);
  m.castShadow = opts.cast ?? false;
  m.receiveShadow = opts.receive ?? true;
  if (opts.name) m.name = opts.name;
  parent.add(m);
  return m;
}

/** Everything in a group that never moves apart, as one mesh per material. */
function fuse(group, keep = []) {
  const kinds = new Map();
  for (const o of [...group.children]) {
    if (!o.isMesh || o.isInstancedMesh || o.name || o.children.length || keep.includes(o) || o.material.transparent) continue;
    o.updateMatrix();
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix), key = `${o.material.uuid}|${o.castShadow}`;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.clearGroups();
    if (!kinds.has(key)) kinds.set(key, { mat: o.material, cast: o.castShadow, all: [] });
    kinds.get(key).all.push(g); o.removeFromParent();
  }
  for (const { mat, cast, all } of kinds.values()) {
    const m = new THREE.Mesh(mergeGeometries(all), mat);
    m.castShadow = cast; m.receiveShadow = true; group.add(m);
  }
}

/** Outline of a rectangle with rounded corners, for shapes and the holes in them. */
function rounded(path, x0, y0, x1, y1, r) {
  path.moveTo(x0 + r, y0); path.lineTo(x1 - r, y0); path.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x1, y1 - r); path.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
  path.lineTo(x0 + r, y1); path.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(x0, y0 + r); path.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}

/** Pivot group: children are expressed relative to a hinge line. */
function hinge(parent, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

export function buildCab({ seed = 1 } = {}) {
  const rand = mulberry32(seed + 77);
  const { W, D, H, wall, front, doorW, doorH, halfW } = CAB;
  const root = new THREE.Group();
  root.name = 'cab';

  /* ---------- materials ---------- */
  const { metal, fibre, wood } = finishTextures, grain = scaled(metal, 1 / METAL, 1 / METAL), fine = [LEAF.w * 2 / 0.22, LEAF.h / 0.5];
  const metalOf = (color, roughness, kind, opts = {}) => finish(new THREE.MeshPhysicalMaterial({ color, map: grain, roughnessMap: grain, metalness: 1, roughness, ...opts }), kind);
  const woodMat = finish(new THREE.MeshPhysicalMaterial({
    color: 0xd6dadf, map: wood, roughnessMap: scaled(metal, ...fine), normalMap: scaled(fibre, ...fine),
    normalScale: new THREE.Vector2(0.22, 0.22), roughness: 0.56, clearcoat: 0.55, clearcoatRoughness: 0.2,
  }), 'wood');
  // satin graphite-bronze steel for the door wall; bright steel for rails and bezels
  const steelMat = metalOf(0xbdb1a0, 0.47, 'front', { anisotropy: 0.35, anisotropyRotation: Math.PI / 2 });
  // the leaves and the header hang right under the lamps: a darker finish keeps them from glaring beside the windows
  const doorMat = metalOf(0x9b938a, 0.42, 'front', { anisotropy: 0.35, anisotropyRotation: Math.PI / 2 });
  const railMat = metalOf(0xd2d2d6, 0.32, 'rail');
  const brassMat = metalOf(0xd8ae72, 0.25, 'brass');
  const kickMat = metalOf(0xb2a48e, 0.5, 'kick');
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, metalness: 0.6, roughness: 0.45 });
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, metalness: 0.2, roughness: 0.6 });
  const shellMat = new THREE.MeshStandardMaterial({ color: 0x2c2e31, metalness: 0.7, roughness: 0.55 });
  const terr = terrazzo(), traces = traceUniforms();
  terr.map.repeat.set(1.2, 1.4); terr.roughnessMap.repeat.set(1.2, 1.4);
  const floorMat = finish(new THREE.MeshPhysicalMaterial({ map: terr.map, roughnessMap: terr.roughnessMap, roughness: 1, clearcoat: 0.4, clearcoatRoughness: 0.2 }), floorFinish(traces));
  const ceilingMat = metalOf(0x8a7660, 0.36, 'ceiling');
  // a little warm light in the gaps between the veneer panels
  const revealMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.60, 0.28), emissiveIntensity: REVEAL, roughness: 1 });
  const mirrorMat = new THREE.MeshPhysicalMaterial({ color: 0x9a8670, metalness: 1, roughness: 0.07 });
  const diffuserMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.86, 0.68), emissiveMap: diffuser(), emissiveIntensity: 1.9, roughness: 1 });
  const downlightMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.85, 0.65), emissiveMap: downlight(), emissiveIntensity: 6, roughness: 1 });

  const mats = { woodMat, steelMat, doorMat, railMat, brassMat, kickMat, darkMetal, blackMat, shellMat, floorMat, ceilingMat, mirrorMat, diffuserMat, downlightMat, revealMat };

  /** A slotted screw, turned to wherever the fitter stopped. dir: the way its head looks. */
  const screwGeo = new THREE.SphereGeometry(0.0062, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.42, 1), slotGeo = new THREE.BoxGeometry(0.0098, 0.0008, 0.0014);
  const _q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const screw = (parent, x, y, z, dir, mat = brassMat, size = 1) => {
    _q.setFromUnitVectors(up, dir);
    for (const [geo, m, lift, turn] of [[screwGeo, mat, 0, 0], [slotGeo, blackMat, 0.0024, rand() * 3.14]]) {
      const o = new THREE.Mesh(geo, m); o.quaternion.copy(_q).multiply(new THREE.Quaternion().setFromAxisAngle(up, turn)); o.scale.setScalar(size);
      o.position.set(x, y, z).addScaledVector(dir, lift * size); parent.add(o);
    }
  };
  /** A sheet of veneer: which leaf of the log it is, whether it is turned over, and how far up the log it was cut. No two hang quite true. */
  const veneer = (parent, along, [tall, wide], x, y, z, leaf, flip, cut) => {
    const thick = 0.018, side = along === 'z', g = new RoundedBoxGeometry(side ? thick : wide, tall, side ? wide : thick, 2, 0.0035);
    const at = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < at.count; i++) { const t = (side ? at.getZ(i) : at.getX(i)) / LEAF.w + 0.5; uv.setXY(i, (leaf + (flip ? 1 - t : t)) / 2, (at.getY(i) + cut) / LEAF.h); }
    const m = new THREE.Mesh(g, woodMat); m.position.set(x, y, z); m.receiveShadow = true;
    const off = () => (rand() - 0.5) * 0.0042; if (side) m.rotation.set(0, off(), off()); else m.rotation.set(off(), off(), 0);
    parent.add(m); return m;
  };

  /* ---------- the shaft outside, and the light that comes in from it ---------- */
  const carLight = createCarLight(), shaft = new Shaft(carLight);
  const glassLevel = { value: 1 }; // how bright the car is, for the haze on the mirror

  /* ---------- floor (static) ---------- */
  const floor = new THREE.Group();
  root.add(floor);
  box(floor, W + wall * 2, 0.08, D + 0.02, shellMat, 0, -0.04 - 0.005, D / 2, { receive: true });
  const floorTop = new THREE.Mesh(new THREE.PlaneGeometry(W, D - front), floorMat);
  floorTop.rotation.x = -Math.PI / 2;
  floorTop.position.set(0, 0.001, front + (D - front) / 2);
  floorTop.receiveShadow = true;
  floor.add(floorTop);
  // brass inlay border
  const inl = 0.012, inset = 0.09;
  box(floor, W - inset * 2, 0.003, inl, brassMat, 0, 0.002, front + inset);
  box(floor, W - inset * 2, 0.003, inl, brassMat, 0, 0.002, D - inset);
  box(floor, inl, 0.003, D - front - inset * 2, brassMat, -halfW + inset, 0.002, front + (D - front) / 2);
  box(floor, inl, 0.003, D - front - inset * 2, brassMat, halfW - inset, 0.002, front + (D - front) / 2);
  // threshold sill (grooved aluminium)
  const sill = new THREE.Group();
  floor.add(sill);
  box(sill, doorW + 0.04, 0.012, front, steelMat, 0, 0.006 - 0.004, front / 2);
  for (let i = 0; i < 3; i++) box(sill, doorW + 0.04, 0.004, 0.006, darkMetal, 0, 0.0085, 0.025 + i * 0.03);
  for (const x of [-0.41, -0.14, 0.14, 0.41]) screw(sill, x, 0.0078, 0.1, up, railMat, 0.8);
  fuse(sill); fuse(floor);

  /* ---------- walls (hinged for the unfold) ---------- */
  const walls = {};
  const innerH = H;

  /** A length of handrail, its ends closed and rounded. Texture coordinates in metres. */
  const railTube = (len) => {
    const r = 0.018, pts = [[0, -len / 2], [r * 0.7, -len / 2], [r * 0.95, -len / 2 + 0.003], [r, -len / 2 + 0.008], [r, len / 2 - 0.008], [r * 0.95, len / 2 - 0.003], [r * 0.7, len / 2], [0, len / 2]].map(([x, y]) => new THREE.Vector2(x, y));
    const g = new THREE.LatheGeometry(pts, 24), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.113, g.attributes.position.getY(i));
    return g;
  };
  /** What holds the rail: a flange with three screws, and a short arm. */
  const bracket = (parent, x, y, z, dir) => {
    const turn = new THREE.Quaternion().setFromUnitVectors(up, dir);
    for (const [r0, r1, len, from] of [[0.026, 0.024, 0.005, 0], [0.009, 0.009, 0.056, 0.004]]) {
      const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, 24), railMat); o.quaternion.copy(turn); o.position.set(x, y, z).addScaledVector(dir, from + len / 2); parent.add(o);
    }
    for (let i = 0; i < 3; i++) { const v = new THREE.Vector3(Math.cos(i * 2.094 + 0.5) * 0.017, 0.005, Math.sin(i * 2.094 + 0.5) * 0.017).applyQuaternion(turn); screw(parent, x + v.x, y + v.y, z + v.z, dir, railMat, 0.6); }
  };

  // Helper that lays out the wood panels of a side wall in local coords where the wall's
  // interior face is +X, hinge at the bottom outer edge.
  function sideWall(sign) {
    const hg = hinge(root, sign * (halfW + wall), 0, 0);
    // all children in hinge-local space: interior face at x = -sign*wall
    const g = new THREE.Group();
    hg.add(g);
    const fx = -sign * wall; // interior face x
    // structural shell
    box(g, wall, innerH, D, shellMat, -sign * wall / 2, innerH / 2, D / 2);
    // exterior ribs
    for (let i = 0; i < 4; i++) box(g, 0.03, innerH - 0.1, 0.06, darkMetal, sign * 0.012, innerH / 2, 0.3 + i * 0.55);
    // three leaves of veneer from one log, opened like a book, with a lit gap between them
    const panelZ0 = front + 0.02, panelZ1 = D - 0.02, n = 3, into = new THREE.Vector3(-sign, 0, 0);
    const pw = (panelZ1 - panelZ0) / n;
    for (let i = 0; i < n; i++) {
      veneer(g, 'z', [innerH - 0.28, pw - 0.012], fx - sign * 0.009, 0.14 + (innerH - 0.28) / 2 + 0.02, panelZ0 + pw * (i + 0.5), sign < 0 ? [0, 0, 1][i] : [1, 1, 0][i], i % 2 === (sign < 0 ? 1 : 0), 1.1 + i * 0.013 + (sign < 0 ? 0 : 0.9));
      if (i) box(g, 0.004, innerH - 0.28, 0.012, revealMat, fx - sign * 0.004, 0.16 + (innerH - 0.28) / 2, panelZ0 + pw * i);
    }
    // the plate at foot height, and the crown
    box(g, 0.006, 0.146, D - front, kickMat, fx - sign * 0.017, 0.075, front + (D - front) / 2, { round: 0.0018 });
    box(g, 0.014, 0.14, D - front, blackMat, fx - sign * 0.007, 0.07, front + (D - front) / 2);
    for (let i = 0; i < 5; i++) for (const y of [0.022, 0.128]) screw(g, fx - sign * 0.020, y, front + 0.05 + i * (D - front - 0.1) / 4, into);
    box(g, 0.02, 0.05, D - front, brassMat, fx - sign * 0.01, innerH - 0.12, front + (D - front) / 2, { round: 0.004 });
    // handrail
    const rail = new THREE.Mesh(railTube(D - front - 0.36), railMat);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(fx - sign * 0.075, 0.92, front + (D - front) / 2 + 0.05);
    rail.castShadow = true;
    g.add(rail);
    for (const z of [front + 0.28, D - 0.14]) bracket(g, fx - sign * 0.018, 0.92, z, into);
    fuse(g);
    return hg;
  }
  walls.left = sideWall(-1);
  walls.right = sideWall(1);

  // back wall: hinge along bottom edge at z = D + wall
  {
    const hg = hinge(root, 0, 0, D + wall);
    const g = new THREE.Group();
    hg.add(g);
    const fz = -wall; // interior face z (local)
    box(g, W + wall * 2, innerH, wall, shellMat, 0, innerH / 2, -wall / 2);
    for (let i = 0; i < 4; i++) box(g, 0.06, innerH - 0.1, 0.03, darkMetal, -0.7 + i * 0.47, innerH / 2, 0.012);
    // lower wood, three narrower leaves
    const into = new THREE.Vector3(0, 0, -1), bw = (W - 0.04) / 3;
    for (let i = 0; i < 3; i++) {
      veneer(g, 'x', [0.78, bw - 0.012], (i - 1) * bw, 0.14 + 0.39 + 0.02, fz - 0.009, [1, 1, 0][i], i === 1, [0.45, 0.47, 1.62][i]);
      if (i) box(g, 0.012, 0.78, 0.004, revealMat, (i - 1.5) * bw, 0.55, fz - 0.004);
    }
    box(g, W, 0.146, 0.006, kickMat, 0, 0.075, fz - 0.017, { round: 0.0018 });
    box(g, W, 0.14, 0.014, blackMat, 0, 0.07, fz - 0.007);
    for (let i = 0; i < 5; i++) for (const y of [0.022, 0.128]) screw(g, -0.89 + i * 0.445, y, fz - 0.020, into);
    // mirror upper with brass frame
    const mH = innerH - 0.12 - 0.97 - 0.06, mY = 0.97 + mH / 2 + 0.02;
    const mirror = box(g, W - 0.16, mH, 0.01, mirrorMat, 0, mY, fz - 0.012);
    mirror.name = 'mirror';
    mirror.userData.size = [W - 0.16, mH];
    // smoked-bronze tint laid over the live reflection (the mirror itself is a portal, see main.js)
    const tint = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.16, mH), smokedGlass(W - 0.16, mH, glassLevel));
    tint.position.set(0, mY, fz - 0.0195);
    tint.rotation.y = Math.PI;
    tint.name = 'mirror-tint';
    g.add(tint);
    box(g, W - 0.12, 0.02, 0.022, brassMat, 0, mY + mH / 2 + 0.01, fz - 0.011, { round: 0.004 });
    box(g, W - 0.12, 0.02, 0.022, brassMat, 0, mY - mH / 2 - 0.01, fz - 0.011, { round: 0.004 });
    box(g, 0.02, mH + 0.04, 0.022, brassMat, -(W - 0.14) / 2, mY, fz - 0.011, { round: 0.004 });
    box(g, 0.02, mH + 0.04, 0.022, brassMat, (W - 0.14) / 2, mY, fz - 0.011, { round: 0.004 });
    box(g, W, 0.05, 0.02, brassMat, 0, innerH - 0.12, fz - 0.01, { round: 0.004 });
    // handrail
    const rail = new THREE.Mesh(railTube(W - 0.36), railMat);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, 0.92, fz - 0.075);
    rail.castShadow = true;
    g.add(rail);
    for (const x of [-(W / 2 - 0.22), W / 2 - 0.22]) bracket(g, x, 0.92, fz - 0.018, into);
    for (const sx of [-1, 1]) for (const y of [mY - mH / 2 - 0.01, mY, mY + mH / 2 + 0.01]) screw(g, sx * (W - 0.14) / 2, y, fz - 0.022, into, brassMat, 0.8);
    fuse(g);
    walls.back = hg;
  }

  // front wall: hinge along bottom edge at z = 0 (falls toward -z)
  const doors = {};
  let panel, display;
  {
    const hg = hinge(root, 0, 0, 0);
    const g = new THREE.Group();
    hg.add(g);
    const secW = (W - doorW) / 2; // width of each side section
    const sideX = doorW / 2 + secW / 2, outward = new THREE.Vector3(0, 0, 1);
    // outer skin and inner skin (door pocket between)
    for (const s of [-1, 1]) {
      box(g, secW + wall, innerH, 0.03, shellMat, s * (sideX + wall / 2), innerH / 2, 0.015);
      const inner = box(g, secW, doorH - 0.14, 0.03, steelMat, s * sideX, 0.14 + (doorH - 0.14) / 2, front - 0.015); // up to the header, which has the same face
      inner.name = s < 0 ? 'front-left' : 'front-right';
      box(g, secW, 0.14, 0.03, kickMat, s * sideX, 0.07, front - 0.014, { round: 0.0018 });
      for (const x of [0.03, secW - 0.03]) for (const y of [0.022, 0.12]) screw(g, s * (doorW / 2 + x), y, front + 0.0012, outward);
      // jamb return (brushed steel edge of opening)
      box(g, 0.02, doorH, front + 0.0016, darkMetal, s * (doorW / 2 + 0.01), doorH / 2, front / 2 + 0.0008); // proud of the wall, or the two faces fight
    }
    // header
    box(g, W + wall * 2, innerH - doorH, 0.03, shellMat, 0, doorH + (innerH - doorH) / 2, 0.015);
    box(g, W, innerH - doorH, 0.03, doorMat, 0, doorH + (innerH - doorH) / 2, front - 0.015);
    box(g, doorW + 0.04, 0.02, front + 0.0016, darkMetal, 0, doorH + 0.01, front / 2 + 0.0008);
    box(g, W, 0.05, 0.02, brassMat, 0, innerH - 0.12, front + 0.0, { round: 0.004 });
    for (const x of [-0.9, -0.5, 0.5, 0.9]) screw(g, x, doorH + 0.05, front, outward, railMat, 0.8);

    // car doors (slide into the pockets)
    const dw = doorW / 2 + 0.012;
    for (const s of [-1, 1]) {
      const dg = new THREE.Group();
      g.add(dg);
      dg.userData.closedX = s * dw / 2 - s * 0.006;
      dg.userData.openX = s * (doorW / 2 + dw / 2 - 0.01);
      // a tall window in each leaf: a hole in the steel, a brass bead round it, and wired glass in a black gasket
      const wx = [s * WINDOW.x0, s * WINDOW.x1].map((x) => x - dg.userData.closedX).sort((a, b) => a - b), wy = [WINDOW.y0, WINDOW.y1];
      const shape = rounded(new THREE.Shape(), -dw / 2 + 0.003, 0.003, dw / 2 - 0.003, doorH - 0.008, 0.002);
      shape.holes.push(rounded(new THREE.Path(), wx[0], wy[0], wx[1], wy[1], 0.022));
      const steel = new THREE.ExtrudeGeometry(shape, { depth: 0.024, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.002, bevelSegments: 2, curveSegments: 6 }).translate(0, 0.003, -0.012);
      const uv = steel.attributes.uv, at = steel.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, at.getX(i) + at.getZ(i) + dg.userData.closedX, at.getY(i) + at.getZ(i)); // depth counts too, or the edges have no grain direction and shine white
      const leaf = new THREE.Mesh(steel, doorMat);
      leaf.castShadow = leaf.receiveShadow = true;
      dg.add(leaf);
      const ring = (grow, wide, depth, mat) => {
        const o = rounded(new THREE.Shape(), wx[0] - grow - wide, wy[0] - grow - wide, wx[1] + grow + wide, wy[1] + grow + wide, 0.022 + grow + wide);
        o.holes.push(rounded(new THREE.Path(), wx[0] - grow, wy[0] - grow, wx[1] + grow, wy[1] + grow, 0.022 + grow));
        const m = new THREE.Mesh(new THREE.ExtrudeGeometry(o, { depth, bevelEnabled: true, bevelSize: 0.0015, bevelThickness: 0.0015, bevelSegments: 2, curveSegments: 6 }), mat);
        metric(m.geometry); m.receiveShadow = true; dg.add(m); return m;
      };
      ring(-0.0005, 0.012, 0.002, brassMat).position.z = 0.0125;
      ring(-0.006, 0.006, 0.003, blackMat).position.z = 0.0005;
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(wx[1] - wx[0], wy[1] - wy[0]), shaft.material);
      pane.position.set((wx[0] + wx[1]) / 2, (wy[0] + wy[1]) / 2, 0);
      pane.name = 'window';
      dg.add(pane); dg.userData.pane = pane; shaft.panes.push(pane);
      // rubber along the edge where the leaves meet
      box(dg, 0.006, doorH - 0.01, 0.03, blackMat, -s * (dw / 2 - 0.003), doorH / 2, 0);
      fuse(dg);
      dg.position.set(dg.userData.closedX, 0, front / 2);
      doors[s < 0 ? 'left' : 'right'] = dg;
    }

    // ----- button panel -----
    panel = buildPanel({ mats, screw });
    panel.group.position.set(sideX, 1.22, front + 0.004);
    g.add(panel.group);

    // ----- floor indicator -----
    display = buildDisplay({ mats });
    display.group.position.set(0, doorH + (innerH - 0.12 - doorH) / 2 + 0.005, front + 0.002);
    g.add(display.group);

    // what it may carry, under the panel, and who made it, above
    const plateOf = (rows, w, h, y) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ ...castPlate(rows, 512, Math.round(512 * h / w)), metalness: 0.75, roughness: 0.42 }));
      m.position.set(sideX, y, front + 0.0042); m.receiveShadow = true; g.add(m);
      box(g, w + 0.004, h + 0.004, 0.004, brassMat, sideX, y, front + 0.002, { round: 0.0015 });
      for (const s of [-1, 1]) screw(g, sideX + s * (w / 2 - 0.009), y, front + 0.0042, outward, brassMat, 0.62);
    };
    plateOf([['4 PERSONS   320 KG', 0.46, 0.27], ['DO NOT LEAN ON THE DOORS', 0.78, 0.17, { weight: 700 }]], 0.26, 0.07, 0.745);
    plateOf([['HALCYON', 0.40, 0.30, { track: 0.14 }], ['LIFT COMPANY', 0.62, 0.15, { track: 0.16 }], ['No. 0013       1964', 0.86, 0.14, { weight: 700 }]], 0.2, 0.1, 1.745);
    fuse(g);

    walls.front = hg;
  }

  /* ---------- ceiling (two flaps hinged on the side walls' top edges) ---------- */
  const ceiling = {};
  for (const s of [-1, 1]) {
    const wallHg = s < 0 ? walls.left : walls.right;
    const hg = new THREE.Group();
    hg.position.set(0, innerH, 0); // relative to the side wall hinge
    wallHg.children[0].add(hg);
    const g = new THREE.Group();
    hg.add(g);
    // flap spans from the wall (x=-s*wall) to the cab centre (x=-s*(halfW+wall))
    const span = halfW + wall;
    const cx = -s * (span / 2);
    box(g, span, 0.06, D + wall, ceilingMat, cx, 0.03, (D + wall) / 2 - wall / 2);
    // diffuser half
    const diff = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.1), diffuserMat);
    diff.rotation.x = Math.PI / 2;
    diff.position.set(-s * (span - 0.31), -0.002, front + (D - front) / 2);
    for (let i = 0; i < 4; i++) diff.geometry.attributes.uv.setX(i, (diff.geometry.attributes.uv.getX(i) + (s < 0 ? 0 : 1)) / 2); // half of the sheet each
    diff.name = 'diffuser';
    g.add(diff);
    // diffuser frame
    box(g, 0.014, 0.012, 1.13, brassMat, -s * (span - 0.625), -0.004, front + (D - front) / 2, { round: 0.003 });
    for (const e of [-1, 1]) box(g, 0.632, 0.012, 0.014, brassMat, -s * (span - 0.316), -0.004, front + (D - front) / 2 + e * 0.557, { round: 0.003 });
    for (const z of [front + 0.02, front + 0.45, D - 0.45, D - 0.03]) screw(g, -s * (span - 0.80), 0, z, new THREE.Vector3(0, -1, 0), brassMat, 0.8);
    for (const z of [front + 0.49, D - 0.49]) box(g, 0.27, 0.002, 0.0025, blackMat, -s * (span - 0.77), -0.0004, z); // where its sheets meet
    // downlights
    for (const z of [front + 0.28, D - 0.28]) {
      const dl = new THREE.Mesh(new THREE.CircleGeometry(0.035, 24), downlightMat);
      dl.rotation.x = Math.PI / 2;
      dl.position.set(-s * (span - 0.42), -0.003, z);
      g.add(dl);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.0045, 8, 32), brassMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(-s * (span - 0.42), -0.0035, z);
      g.add(ring);
    }
    fuse(g);
    ceiling[s < 0 ? 'left' : 'right'] = hg;
  }

  // CCTV dome in the back-right corner
  {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x050505, roughness: 0.05, metalness: 0, transmission: 0, clearcoat: 1 }));
    dome.rotation.x = Math.PI;
    // placed on the right ceiling flap so it unfolds with it
    dome.position.set(-0.12, -0.005, D - 0.15);
    ceiling.right.children[0].add(dome);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.005, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1a }));
    led.position.set(-0.12, -0.02, D - 0.18);
    led.name = 'cctv-led';
    ceiling.right.children[0].add(led);
  }

  // the certificate on the left wall, in a frame that has been taken down and put back a few times
  {
    const frame = new THREE.Group(), fw = 0.3, fh = 0.37, out = new THREE.Vector3(1, 0, 0);
    box(frame, 0.004, fh - 0.01, fw - 0.01, blackMat, -0.004, 0, 0);
    for (const e of [-1, 1]) { box(frame, 0.014, 0.018, fw, brassMat, 0, e * (fh - 0.018) / 2, 0, { round: 0.004 }); box(frame, 0.014, fh, 0.018, brassMat, 0, 0, e * (fw - 0.018) / 2, { round: 0.004 }); }
    for (const y of [-1, 1]) for (const z of [-1, 1]) screw(frame, 0.007, y * (fh - 0.018) / 2, z * (fw - 0.018) / 2, out, brassMat, 0.6);
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(fw - 0.034, fh - 0.034), new THREE.MeshStandardMaterial({ map: certificate(), color: 0xc4bfb6, roughness: 0.82 }));
    paper.rotation.y = Math.PI / 2; paper.rotation.x = 0.008; paper.position.x = -0.0015; paper.receiveShadow = true;
    frame.add(paper);
    fuse(frame);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(fw - 0.03, fh - 0.03), new THREE.MeshPhysicalMaterial({ color: 0xfff4e2, roughness: 0.08, metalness: 0, transparent: true, alphaMap: scratchedPane(), opacity: 0.8, depthWrite: false }));
    glass.rotation.y = Math.PI / 2; glass.position.x = 0.003;
    frame.add(glass);
    // left hinge-local space: the interior face sits at x = +wall
    frame.position.set(wall + 0.026, 1.5, 1.35);
    frame.rotation.x = -0.011;
    walls.left.children[0].add(frame);
  }

  /* ---------- lights ---------- */
  const lights = new THREE.Group();
  root.add(lights);
  const key = new THREE.PointLight(0xffd8a8, 2.2, 6, 2);
  key.position.set(0, innerH - 0.25, 1.2);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  key.shadow.bias = -0.002;
  key.shadow.radius = 4;
  lights.add(key);
  const fill = new THREE.PointLight(0xffe2c0, 1.1, 5, 2);
  fill.position.set(0, 1.3, 1.9);
  lights.add(fill);

  root.traverse((o) => { if (o.isMesh && o.material !== shaft.material) receiveCarLight(o.material, carLight); });

  /* ---------- api ---------- */
  const api = {
    root, walls, ceiling, doors, panel, display, lights: { key, fill }, mats, shaft, carLight, traces,
    doorOpen: 0,
    setDoors(t) {
      api.doorOpen = t;
      const e = t; // already eased by caller
      for (const d of [doors.left, doors.right]) { d.position.x = THREE.MathUtils.lerp(d.userData.closedX, d.userData.openX, e); d.userData.pane.visible = e < 0.999; } // wide open, the glass is inside the wall
    },
    grid: null, // bounced light (core/gi.js), set by whoever puts the car in a world
    level: 1, bounce: 1,
    /** How much of the lamps' light the walls throw back: less as they fold away. */
    setBounce(b) { api.bounce = b; if (api.grid) api.grid.level = api.level * b; },
    setLightLevel(k) {
      api.level = k;
      api.setBounce(api.bounce);
      key.intensity = 3.4 * k; fill.intensity = 1.5 * k;
      revealMat.emissiveIntensity = REVEAL * k;
      diffuserMat.emissiveIntensity = 1.9 * k; glassLevel.value = k;
      downlightMat.emissiveIntensity = 6 * k;
    },
    /** 0 = assembled, 1 = fully unfolded flat. Staged: ceiling flaps, then walls. */
    unfold: 0,
    setUnfold(u) {
      api.unfold = u;
      const cu = THREE.MathUtils.smoothstep(u, 0, 0.35);
      const wu = THREE.MathUtils.smoothstep(u, 0.2, 1.0);
      const ease = (x) => 1 - Math.pow(1 - x, 3);
      // lids swing up until they continue the wall plane, so the cab lies flat as a net
      ceiling.left.rotation.z = ease(cu) * Math.PI / 2;
      ceiling.right.rotation.z = -ease(cu) * Math.PI / 2;
      const a = ease(wu) * Math.PI / 2;
      walls.left.rotation.z = a;
      walls.right.rotation.z = -a;
      walls.back.rotation.x = a;
      walls.front.rotation.x = -a;
    },
  };
  return api;
}

/* ------------------------------------------------------------------ */

/** Numbers for floors; drawn symbols for the rest, so they look the same on every device. */
function buttonTexture(id) {
  const icon = {
    OPEN: ['M46 48 16 128l30 80z', 'M210 48l30 80-30 80z', 'M112 40h32v176h-32z'],
    CLOSE: ['M20 48l64 80-64 80z', 'M236 48l-64 80 64 80z', 'M112 40h32v176h-32z'],
    ALARM: ['M128 30c-42 0-66 32-66 74v48l-22 32h176l-22-32v-48c0-42-24-74-66-74z', 'M100 198h56a28 28 0 0 1-56 0z'],
    PHONE: ['M84 34 48 48c-14 6-18 20-14 36 18 70 68 120 138 138 16 4 30 0 36-14l14-36-52-32-24 24c-28-12-42-26-54-54l24-24z'],
  }[id];
  if (!icon) return labelTexture(id, { size: 256, fontScale: id.length > 1 ? 0.68 : 0.82, color: '#ffffff', weight: 800 });
  const c = canvas(256, 256), ctx = c.getContext('2d');
  ctx.translate(38, 38); ctx.scale(0.7, 0.7);
  ctx.fillStyle = '#ffffff';
  for (const d of icon) ctx.fill(new Path2D(d));
  return toTexture(c);
}

function buildPanel({ mats, screw }) {
  const group = new THREE.Group(), still = new THREE.Group(); // still: what never moves
  group.add(still);
  const plateW = 0.3, plateH = 0.76, out = new THREE.Vector3(0, 0, 1);
  box(still, plateW, plateH, 0.012, mats.brassMat, 0, 0, 0.006, { round: 0.004 });
  for (const x of [-1, 1]) for (const y of [-1, 1]) screw(still, x * (plateW / 2 - 0.0105), y * (plateH / 2 - 0.0105), 0.0118, out, mats.brassMat, 0.72);

  const buttons = {};
  const colX = [-0.062, 0.062];
  const rowY0 = 0.285, rowStep = -0.092;
  const capGeo = new THREE.CylinderGeometry(0.033, 0.033, 0.012, 48);
  capGeo.rotateX(Math.PI / 2);
  const bezelGeo = new THREE.TorusGeometry(0.0385, 0.004, 12, 48);
  const ringGeo = new THREE.RingGeometry(0.0338, 0.0378, 48);
  const labelGeo = new THREE.PlaneGeometry(0.056, 0.056), enamel = enamelTexture();

  BUTTON_LAYOUT.forEach((row, ri) => {
    row.forEach((id, ci) => {
      const x = colX[ci], y = rowY0 + ri * rowStep;
      if (id === 'KEY') {
        // decorative fire-service key switch
        const k = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.02, 0.01, 32), mats.brassMat);
        k.rotation.x = Math.PI / 2; k.position.set(x, y + 0.004, 0.016); still.add(k);
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.016, 0.004), mats.blackMat);
        slot.position.set(x, y + 0.004, 0.0195); slot.rotation.z = 0.5; still.add(slot);
        const t = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.016), new THREE.MeshBasicMaterial({ map: labelTexture('SERVICE', { size: 256, fontScale: 0.22, color: '#bdb6a8', weight: 700 }), transparent: true, depthWrite: false }));
        t.scale.set(1, 3.6, 1); t.scale.y = 1;
        t.geometry = new THREE.PlaneGeometry(0.07, 0.07);
        t.position.set(x, y - 0.034, 0.0128); group.add(t);
        return;
      }
      const g = new THREE.Group();
      g.position.set(x, y, 0.012);
      group.add(g);
      const bezel = new THREE.Mesh(bezelGeo, mats.railMat);
      if (id === '13') g.add(bezel); else { bezel.position.set(x, y, 0.012); still.add(bezel); } // nothing shows where 13 will be
      const ringMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.78, 0.5), emissiveIntensity: 0.0, roughness: 1, toneMapped: true });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.z = 0.002;
      g.add(ring);
      // pale enamel caps with black numbers: readable from the doors and in every floor's light
      const capMat = new THREE.MeshPhysicalMaterial({ color: 0xf2eee6, map: enamel, metalness: 0, roughness: 0.42, emissive: new THREE.Color(1.0, 0.62, 0.2), emissiveIntensity: 0 });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.z = 0.006;
      g.add(cap);
      const labelMat = new THREE.MeshStandardMaterial({
        map: buttonTexture(id), transparent: true, depthWrite: false, color: 0x000000, roughness: 0.9,
      });
      const label = new THREE.Mesh(labelGeo, labelMat);
      label.position.z = 0.0122;
      g.add(label);
      // hit target slightly larger than the cap
      const hit = new THREE.Mesh(new THREE.CircleGeometry(0.045, 20), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.z = 0.014;
      g.add(hit);
      const special = id === 'ALARM' || id === 'ALARM';
      buttons[id] = { id, group: g, cap, capMat, ring, ringMat, label, hit, lit: 0, target: 0, press: 0, hidden: false, special };
    });
  });

  // raised dots beside the numbers
  const dotGeo = new THREE.SphereGeometry(0.0012, 6, 4);
  for (const b of Object.values(buttons)) {
    for (let i = 0; i < 3; i++) {
      const d = new THREE.Mesh(dotGeo, mats.railMat);
      d.position.set(b.group.position.x + (b.group.position.x < 0 ? -0.052 : 0.052), b.group.position.y + 0.008 - i * 0.006, 0.0127);
      still.add(d);
    }
  }
  // black glass, and the fingers that have missed the buttons for sixty years
  const inlay = new THREE.Mesh(new THREE.PlaneGeometry(plateW - 0.04, plateH - 0.04), new THREE.MeshPhysicalMaterial({
    ...panelGlass(plateW - 0.04, plateH - 0.04, Object.values(buttons).map((b) => ({ x: b.group.position.x, y: b.group.position.y, wear: { L: 7, 13: 1, ALARM: 1, PHONE: 1 }[b.id] ?? 4 })), pressFingers), roughness: 1, metalness: 0, ior: 1.6,
  }));
  inlay.position.z = 0.0125;
  still.add(inlay);
  fuse(still);

  const api = {
    group, buttons,
    setLit(id, on) { const b = buttons[id]; if (b) b.target = on ? 1 : 0; },
    press(id) { const b = buttons[id]; if (b) b.press = 1; },
    update(dt, t, flicker = 1) {
      for (const b of Object.values(buttons)) {
        b.lit += (b.target - b.lit) * (1 - Math.exp(-dt * 14));
        b.press = Math.max(0, b.press - dt * 5);
        const e = b.lit * flicker;
        b.ringMat.emissiveIntensity = e * 5.0 + (b.hover ? 0.6 : 0);
        b.capMat.emissiveIntensity = e * 0.9;
        b.cap.position.z = 0.006 - Math.sin(Math.min(1, b.press) * Math.PI) * 0.004;
        b.label.position.z = b.cap.position.z + 0.0062;
      }
    },
  };
  return api;
}

function buildDisplay({ mats }) {
  const group = new THREE.Group();
  const w = 0.62, h = 0.17;
  const bezel = new THREE.Mesh(new RoundedBoxGeometry(w + 0.03, h + 0.03, 0.014, 2, 0.004), mats.blackMat);
  bezel.position.z = 0.007;
  group.add(bezel);
  const dm = new DotMatrix({ cols: 120, rows: 30, dot: 8, on: '#ffb547' });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({
    map: dm.texture, color: new THREE.Color().setScalar(2.2), // unlit, so the ceiling light can't wash it out
  }));
  screen.position.z = 0.0145;
  group.add(screen);

  const state = { floor: 'L', dir: 0, name: '', mode: 'normal', glitch: 0 };
  function render(t) {
    const arrowPhase = Math.floor(t * 3) % 3;
    const key = `${state.floor}|${state.dir}|${arrowPhase}|${state.name}|${state.mode}|${state.glitch > 0 ? Math.floor(t * 20) : 0}`;
    dm.draw(key, (ctx, cols, rows) => {
      if (state.mode === 'off') return;
      // arrow (animated chevrons)
      if (state.dir !== 0) {
        ctx.save();
        ctx.translate(10, rows / 2);
        if (state.dir < 0) ctx.scale(1, -1);
        for (let i = 0; i < 2; i++) {
          const yy = 6 - ((arrowPhase + i * 1.5) % 3) * 4;
          ctx.beginPath();
          ctx.moveTo(-7, yy + 4); ctx.lineTo(0, yy - 3); ctx.lineTo(7, yy + 4); ctx.lineTo(7, yy + 7); ctx.lineTo(0, yy); ctx.lineTo(-7, yy + 7);
          ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }
      // floor number, big
      ctx.font = `800 26px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      let f = state.floor;
      if (state.glitch > 0) {
        const opts = ['13', '1̷3', '∞', '??', 'ERR', '12', '-0', '⌀'];
        f = opts[Math.floor(Math.random() * opts.length)];
      }
      ctx.fillText(f, 36, 26);
      if (state.name) {
        // the whole name at once, on as many lines as it needs
        ctx.textAlign = 'left';
        const x = 58, avail = cols - x - 1;
        for (let size = 13; size >= 7; size--) {
          ctx.font = `800 ${size}px ${FONT_DISPLAY}`;
          const lines = [];
          for (const word of state.name.split(' ')) {
            const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
            if (lines.length && ctx.measureText(joined).width <= avail) lines[lines.length - 1] = joined; else lines.push(word);
          }
          const step = size * 0.92;
          if (size > 7 && (lines.length * step > rows - 2 || lines.some((l) => ctx.measureText(l).width > avail))) continue;
          lines.forEach((l, i) => ctx.fillText(l, x, rows / 2 + size * 0.36 + (i - (lines.length - 1) / 2) * step));
          break;
        }
      }
    });
  }
  return {
    group, state, dm,
    set(o) { Object.assign(state, o); },
    update(dt, t) { render(t); },
  };
}

/** Cap of a button: enamel gone ivory, with a crescent of wear where thumbs land. */
function enamelTexture() {
  const c = canvas(128, 128), x = c.getContext('2d'), r = mulberry32(12);
  x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128);
  const g = x.createRadialGradient(64, 60, 20, 64, 64, 66); g.addColorStop(0, 'rgba(236,214,170,0)'); g.addColorStop(0.75, 'rgba(224,196,146,0.16)'); g.addColorStop(1, 'rgba(120,88,48,0.62)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(70,56,40,0.14)'; x.lineWidth = 0.7;
  for (let i = 0; i < 16; i++) { const a = r() * 6.28, px = r() * 128, py = r() * 128; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * 22, py + Math.sin(a) * 22); x.stroke(); }
  return toTexture(c);
}

/** The smoked glass of the mirror: finger marks, a wipe or two, and silver going blind at the edges. */
function smokedGlass(w, h, level) {
  const m = new THREE.MeshBasicMaterial({ color: 0x3a2c1c, transparent: true, opacity: 0.24, depthWrite: false });
  finish(m, {
    key: 'smoked', uniforms: { uGlass: { value: new THREE.Vector2(w, h) }, uLevel: level }, map: '', rough: '',
  });
  const wear = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    wear(sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGlassUv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlassUv = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'varying vec2 vGlassUv; uniform vec2 uGlass; uniform float uLevel;\nvoid main() {')
      .replace('#include <opaque_fragment>', /* glsl */`
        vec2 M = vGlassUv * uGlass, e = min(M, uGlass - M); float rim = min(e.x, e.y);
        vec2 turned = mat2(0.88, 0.47, -0.47, 0.88) * M; vec3 a = max(texture2D(tWear, M / 0.31 + 0.13) * smoothstep(0.42, 0.60, texture2D(tWear, M * 1.3 + 0.6).b), texture2D(tWear, turned / 0.24) * smoothstep(0.50, 0.66, texture2D(tWear, turned * 1.1).b)).rgb, b = texture2D(tWear, M * vec2(0.9, 1.3)).rgb;
        float low = smoothstep(0.75, 0.1, M.y), film = 0.020 + 0.30 * a.r * (0.25 + 0.75 * low * smoothstep(0.40, 0.62, b.b)) + 0.045 * smoothstep(0.5, 0.85, b.b) + 0.05 * texture2D(tWear, M / 0.5).g + 0.10 * exp(-rim / 0.012);
        float blind = smoothstep(0.16, 0.0, rim + 0.13 * (texture2D(tWear, M * 2.3).b * 0.7 + texture2D(tWear, M * 9.0).b * 0.3) - 0.035);
        float over = 1.0 - (1.0 - opacity) * (1.0 - film) * (1.0 - 0.75 * blind);
        outgoingLight = (outgoingLight * opacity + vec3(0.36, 0.27, 0.18) * film * uLevel + vec3(0.030, 0.022, 0.015) * blind) / over; diffuseColor.a = over;
        #include <opaque_fragment>`);
  };
  return m;
}
