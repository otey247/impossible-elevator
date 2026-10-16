import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CAB } from '../cab/cab.js';
import { Portal, linkPortals } from './portal.js';
import { placardTexture, brushedTextures } from '../cab/textures.js';

let brass = null;
function brassMat() {
  if (!brass) {
    const b = brushedTextures({ tone: [214, 172, 112], seed: 31 });
    brass = new THREE.MeshPhysicalMaterial({ map: b.map, roughnessMap: b.roughnessMap, metalness: 1, roughness: 0.85 });
  }
  return brass;
}

/**
 * A freestanding doorway (no doors) that leads directly to another floor.
 * Same anchor convention as landings: viewer side is anchor-local -z.
 */
export function createDoorway(world, anchor, { toLabel, toName, frameMat, trimMat, sees } = {}) {
  const W = CAB.doorW, H = CAB.doorH;
  const GW = 1.7, GH = 2.6, GD = 0.26, colW = (GW - W) / 2;
  const fm = frameMat || new THREE.MeshPhysicalMaterial({ color: 0x0d0d0e, roughness: 0.32, clearcoat: 0.6 });
  const tm = trimMat || brassMat();
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  group.matrix.copy(anchor);
  world.add(group);
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };
  for (const s of [-1, 1]) {
    add(new RoundedBoxGeometry(colW, GH, GD, 3, 0.01), fm, s * (W / 2 + colW / 2), GH / 2, -GD / 2);
    add(new THREE.BoxGeometry(0.03, H, GD + 0.004), tm, s * (W / 2 + 0.015), H / 2, -GD / 2);
  }
  add(new RoundedBoxGeometry(W + 0.02, GH - H, GD, 3, 0.01), fm, 0, H + (GH - H) / 2, -GD / 2);
  add(new THREE.BoxGeometry(W + 0.04, 0.03, GD + 0.004), tm, 0, H + 0.015, -GD / 2);
  add(new THREE.BoxGeometry(GW + 0.04, 0.05, GD + 0.04), fm, 0, 0.025, -GD / 2);
  // destination plaque
  const tex = placardTexture([
    { text: `FLOOR ${toLabel}`, size: 0.2, weight: 900, tracking: 8 },
    { text: (toName || '').toUpperCase(), size: 0.11, weight: 700, alpha: 0.75, gap: 0.24, tracking: 4 },
  ], { w: 1024, h: 256, bg: '#0e0e0e', fg: '#e6cf9c', border: false });
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.155), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.4 }));
  plaque.position.set(0, H + (GH - H) / 2, -GD - 0.003);
  plaque.rotation.y = Math.PI;
  group.add(plaque);
  const pm = new THREE.Matrix4().multiplyMatrices(anchor, new THREE.Matrix4().makeTranslation(0, H / 2, 0)).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
  const portal = new Portal(world, pm, W, H, { name: `doorway-to-${toLabel}`, maxDepth: 2, sees });
  const colBox = (x, y, z, sx, sy, sz) => world.addBox(new THREE.Matrix4().multiplyMatrices(anchor, new THREE.Matrix4().makeTranslation(x, y, z)), new THREE.Vector3(sx, sy, sz));
  colBox(W / 2 + colW / 2, GH / 2, -GD / 2, colW, GH, GD);
  colBox(-(W / 2 + colW / 2), GH / 2, -GD / 2, colW, GH, GD);
  return { group, portal };
}

/** Pair up `world.links` declared by floors: { to: floorId, anchor: Matrix4 } on both sides. */
export function connectDoorways(floors) {
  const byId = new Map(floors.map((f) => [f.id, f]));
  const done = new Set();
  for (const f of floors) {
    for (const link of f.world.links || []) {
      const other = byId.get(link.to);
      if (!other) continue;
      const key = [f.id, other.id].sort().join('|');
      if (done.has(key)) continue;
      const back = (other.world.links || []).find((l) => l.to === f.id);
      if (!back) continue;
      done.add(key);
      const a = createDoorway(f.world, link.anchor, { toLabel: other.label, toName: other.name, sees: link.sees, ...(link.style || {}) });
      const b = createDoorway(other.world, back.anchor, { toLabel: f.label, toName: f.name, sees: back.sees, ...(back.style || {}) });
      linkPortals(a.portal, b.portal);
    }
  }
}
