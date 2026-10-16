import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CAB } from '../cab/cab.js';
import { Portal } from './portal.js';
import { brushedTextures, DotMatrix, labelTexture, FONT_DISPLAY } from '../cab/textures.js';

let sharedBrass = null, sharedSteel = null;
function defaultMats() {
  if (!sharedBrass) {
    const b = brushedTextures({ tone: [214, 172, 112], seed: 91 });
    sharedBrass = new THREE.MeshPhysicalMaterial({ map: b.map, roughnessMap: b.roughnessMap, metalness: 1, roughness: 0.85 });
    const s = brushedTextures({ tone: [205, 205, 210], seed: 92 });
    sharedSteel = new THREE.MeshPhysicalMaterial({ map: s.map, roughnessMap: s.roughnessMap, metalness: 1, roughness: 1, anisotropy: 0.6 });
  }
  return { brass: sharedBrass, steel: sharedSteel };
}

/**
 * The floor-side elevator entrance: a freestanding gate with landing doors, a hall
 * lantern + indicator, a call button, colliders and the portal that looks into the cab.
 *
 * `anchor` maps cab space into this world: the door plane is the anchor's z = 0, the cab
 * conceptually occupies anchor-local +z, and the floor side is anchor-local -z.
 *
 * Options:
 *   label      - floor label shown on the hall indicator (e.g. '7')
 *   frameMat   - material for the gate body (default: black stone)
 *   trimMat    - material for trim (default: brushed brass)
 *   doorMat    - landing door material (default: brushed steel)
 *   width/height/depth - gate body size
 *   backFinish - 'solid' (default) | 'none' (omit the back slab, e.g. when the gate is set in a wall)
 *   collide    - add colliders (default true)
 */
export function createLanding(world, anchor, opts = {}) {
  const { doorW, doorH } = CAB;
  const mats = defaultMats();
  const frameMat = opts.frameMat || new THREE.MeshPhysicalMaterial({ color: 0x0d0d0e, roughness: 0.32, metalness: 0.0, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  const trimMat = opts.trimMat || mats.brass;
  const doorMat = opts.doorMat || mats.steel;
  const GW = opts.width ?? 2.2, GH = opts.height ?? 2.9, GD = opts.depth ?? 0.34;
  const colW = (GW - doorW) / 2;

  const group = new THREE.Group();
  group.name = 'landing';
  group.matrixAutoUpdate = false;
  group.matrix.copy(anchor);
  world.add(group);

  const add = (geo, mat, x, y, z, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast; m.receiveShadow = true;
    group.add(m);
    return m;
  };
  // columns + header (gate body sits on the floor side: z in [-GD, 0])
  for (const s of [-1, 1]) {
    add(new RoundedBoxGeometry(colW, GH, GD, 3, 0.012), frameMat, s * (doorW / 2 + colW / 2), GH / 2, -GD / 2);
    // inner jamb in brushed steel
    add(new THREE.BoxGeometry(0.03, doorH, GD + 0.002), doorMat, s * (doorW / 2 + 0.015), doorH / 2, -GD / 2, false);
    // brass architrave on the front face
    add(new THREE.BoxGeometry(0.035, doorH + 0.035, 0.02), trimMat, s * (doorW / 2 + 0.05), (doorH + 0.035) / 2, -GD - 0.008, false);
  }
  add(new RoundedBoxGeometry(doorW + 0.02, GH - doorH, GD, 3, 0.012), frameMat, 0, doorH + (GH - doorH) / 2, -GD / 2);
  add(new THREE.BoxGeometry(doorW + 0.135, 0.035, 0.02), trimMat, 0, doorH + 0.035 / 2 + 0.018, -GD - 0.008, false);
  add(new THREE.BoxGeometry(doorW + 0.02, 0.03, GD + 0.002), doorMat, 0, doorH + 0.015, -GD / 2, false);
  // sill
  add(new THREE.BoxGeometry(doorW + 0.06, 0.03, GD + 0.12), doorMat, 0, 0.0, -GD / 2 - 0.04, false);
  // plinth
  add(new THREE.BoxGeometry(GW + 0.06, 0.06, GD + 0.06), frameMat, 0, 0.03, -GD / 2, false);
  if (opts.backFinish !== 'none') {
    // back slab: closes the gate so that from behind it reads as a monolith with an empty doorway
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, GH - 0.1, 0.02), trimMat, s * (GW / 2 - 0.08), GH / 2, 0.006, false);
  }

  // hall indicator + lantern above the doors
  const dm = new DotMatrix({ cols: 48, rows: 20, dot: 8 });
  const indGroup = new THREE.Group();
  indGroup.position.set(0, doorH + (GH - doorH) / 2 + 0.02, -GD - 0.004);
  indGroup.rotation.y = Math.PI;
  group.add(indGroup);
  const indBezel = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.16, 0.012, 2, 0.004), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.3 }));
  indGroup.add(indBezel);
  const indScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.125), new THREE.MeshStandardMaterial({ map: dm.texture, emissiveMap: dm.texture, emissive: 0xffffff, emissiveIntensity: 1.8, color: 0 }));
  indScreen.position.z = 0.0065;
  indGroup.add(indScreen);
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(1.0, 0.75, 0.42), emissiveIntensity: 0, roughness: 0.4 });
  for (const s of [-1, 1]) {
    const tri = new THREE.Mesh(new THREE.CircleGeometry(0.035, 3), lanternMat);
    tri.position.set(s * 0.24, 0, 0.004);
    tri.rotation.z = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    indGroup.add(tri);
  }
  const label = opts.label ?? '?';
  const drawIndicator = (lit, t = 0) => {
    dm.draw(`${label}|${lit ? 1 : 0}`, (ctx, cols, rows) => {
      ctx.font = `800 18px ${FONT_DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.fillText(label, cols / 2, 17);
    });
  };
  drawIndicator(false);

  // call button plate on the right column (as seen from the floor side: anchor -x is the viewer's right)
  const callGroup = new THREE.Group();
  callGroup.position.set(-(doorW / 2 + colW / 2), 1.15, -GD - 0.006);
  callGroup.rotation.y = Math.PI;
  group.add(callGroup);
  const plate = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.2, 0.012, 2, 0.004), trimMat);
  callGroup.add(plate);
  const callRingMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.78, 0.5), emissiveIntensity: 0.25 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.026, 0.031, 40), callRingMat);
  ring.position.z = 0.0075;
  callGroup.add(ring);
  const capGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.01, 40); capGeo.rotateX(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, mats.steel);
  cap.position.z = 0.01;
  callGroup.add(cap);
  const arrow = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.03), new THREE.MeshBasicMaterial({ map: labelTexture('◆', { fontScale: 0.5, color: '#2a2a2a' }), transparent: true, depthWrite: false }));
  arrow.position.z = 0.0156;
  callGroup.add(arrow);
  const callHit = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), new THREE.MeshBasicMaterial({ visible: false }));
  callHit.position.z = 0.02;
  callGroup.add(callHit);

  // landing doors
  const doors = [];
  const dw = doorW / 2 + 0.012;
  for (const s of [-1, 1]) {
    const leaf = new THREE.Mesh(new RoundedBoxGeometry(dw, doorH - 0.005, 0.026, 2, 0.004), doorMat);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    leaf.userData.closedX = s * (dw / 2 - 0.006);
    leaf.userData.openX = s * (doorW / 2 + dw / 2 - 0.01);
    leaf.position.set(leaf.userData.closedX, doorH / 2, -GD * 0.55);
    group.add(leaf);
    doors.push(leaf);
  }

  // portal: faces the floor side (anchor -z)
  const pm = new THREE.Matrix4().multiplyMatrices(anchor, new THREE.Matrix4().makeTranslation(0, doorH / 2, 0)).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
  const landing = {
    group, doors, label, anchor: anchor.clone(), open: 0, callHit, cap, callRingMat, lanternMat,
    portal: null,
    setDoors(t) {
      landing.open = t;
      for (const d of doors) d.position.x = THREE.MathUtils.lerp(d.userData.closedX, d.userData.openX, t);
    },
    setLantern(k) { lanternMat.emissiveIntensity = k * 4; callRingMat.emissiveIntensity = 0.25 + k * 3; },
    pressCall() { landing.press = 1; },
    press: 0,
    update(dt) {
      landing.press = Math.max(0, landing.press - dt * 5);
      cap.position.z = 0.01 - Math.sin(Math.min(1, landing.press) * Math.PI) * 0.004;
    },
  };
  landing.portal = new Portal(world, pm, doorW, doorH, { name: `landing-${label}`, enabled: () => landing.open > 0.001 });

  if (opts.collide !== false) {
    const colBox = (x, y, z, sx, sy, sz, o) => world.addBox(new THREE.Matrix4().multiplyMatrices(anchor, new THREE.Matrix4().makeTranslation(x, y, z)), new THREE.Vector3(sx, sy, sz), o);
    colBox(doorW / 2 + colW / 2, GH / 2, -GD / 2, colW, GH, GD);
    colBox(-(doorW / 2 + colW / 2), GH / 2, -GD / 2, colW, GH, GD);
    // closed landing doors
    colBox(0, doorH / 2, -GD * 0.55, doorW, doorH, 0.12, { enabled: () => landing.open < 0.75 });
  }
  return landing;
}
