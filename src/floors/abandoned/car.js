import * as THREE from 'three';
import { buildCab } from '../../cab/cab.js';
import { bakeStatic } from './bake.js';
import { aged } from './age.js';
import { canvas, tex } from './textures.js';

/** A copy of a material that keeps its shader hooks, which three's own clone() drops. */
const twin = (m) => Object.assign(m.clone(), { onBeforeCompile: m.onBeforeCompile, customProgramCacheKey: m.customProgramCacheKey });

/**
 * The car itself: the very one the visitor came in, turned to face it, with every material taught to be old.
 * Whatever the builder gives it (doors, wood, brass) is what stands here for the few seconds that it is new again.
 */
export function buildCar(world) {
  const cab = buildCab({ decay: 0, seed: 1 }); // the same car as the good one, so the builder can reuse what it keeps
  cab.setLightLevel(1);
  const { root, mats, panel, lights } = cab;
  root.rotation.y = Math.PI; // door plane at z = 0, interior toward -z
  world.add(root);
  root.updateMatrixWorld(true);

  // the mirror and the floor get versions of their own
  const mirror = root.getObjectByName('mirror'), tint = root.getObjectByName('mirror-tint');
  const glass = { matrix: mirror.matrixWorld.clone(), size: mirror.userData.size, tint: tint?.material.color.clone() ?? new THREE.Color(0x3a2c1c), veil: tint?.material.opacity ?? 0.24 };
  // the mirror's own slab stays behind the live reflection, for the views that are too deep to draw one
  const slab = new THREE.Mesh(mirror.geometry, twin(mirror.material));
  slab.applyMatrix4(mirror.matrixWorld);
  world.add(slab);
  for (const o of [mirror, tint]) o?.removeFromParent();
  let floor = null; // the floor's own geometry, in the world: it gets water and silt (see fx.js)
  root.traverse((o) => { if (o.material === mats.floorMat) { o.visible = false; floor = o.geometry.clone().applyMatrix4(o.matrixWorld); } });

  // one ring, one cap and one sheet of numbers for all buttons, so that they are three draws and not forty
  const ids = Object.keys(panel.buttons), first = panel.buttons[ids[0]];
  const ring = twin(first.ring.material), cap = twin(first.cap.material);
  {
    const N = 4, S = 256, atlas = canvas(N * S, N * S), x = atlas.getContext('2d');
    const label = twin(first.label.material);
    ids.forEach((id, i) => {
      const b = panel.buttons[id], img = b.label.material.map?.image, col = i % N, row = Math.floor(i / N);
      b.ring.material = ring; b.cap.material = cap;
      if (img) x.drawImage(img, col * S, row * S, S, S);
      const g = b.label.geometry.clone(), uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (col + uv.getX(k)) / N, (N - 1 - row + uv.getY(k)) / N);
      b.label.geometry = g; b.label.material = label;
    });
    label.map = tex(atlas);
  }

  // every material twice as old as it looks
  const kinds = new Map([
    [mats.woodMat, 'wood'], [mats.steelMat, 'steel'], [mats.railMat, 'steel'], [mats.brassMat, 'brass'], [mats.ceilingMat, 'ceiling'],
    [mats.revealMat, 'lamp'], [mats.downlightMat, 'lamp'], [mats.diffuserMat, 'diffuser'],
  ]);
  const made = new Map();
  root.traverse((o) => {
    const m = o.isMesh && o.material;
    if (!m || Array.isArray(m) || m.visible === false || o.material === mats.floorMat) return;
    if (!made.has(m)) {
      const kind = kinds.get(m) ?? (m.isMeshBasicMaterial ? 'paint' : m.emissive?.getHex() && m.emissiveIntensity > 0.5 ? 'lamp' : m.metalness > 0.9 ? 'steel' : 'paint');
      made.set(m, m === ring || m === cap ? aged(m, 'paint') : aged(twin(m), kind));
    }
    o.material = made.get(m);
  });

  // merge what never moves apart; the two doors still slide
  const doors = [cab.doors.left, cab.doors.right];
  for (const d of doors) bakeStatic(d);
  bakeStatic(root, { keep: new Set(doors) });

  /* the lamps: one point light plays the ceiling light of the new car and the dying tube of the old one */
  const lamp = lights.key, fill = lights.fill;
  const bright = { lamp: lamp.intensity, fill: fill.intensity, color: lamp.color.clone(), at: lamp.position.clone() };
  lamp.castShadow = false;
  for (const l of [lights.spill, lights.tubeLight]) { l?.target?.removeFromParent(); l?.removeFromParent(); }

  return { cab, root, glass, slab, ring, lamp, fill, bright, woodMesh: root.children.find((o) => o.material === made.get(mats.woodMat)), floor, floorMat: twin(mats.floorMat) };
}
