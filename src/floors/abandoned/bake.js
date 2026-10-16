import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const KEEP_ATTR = ['position', 'normal', 'uv'];

/** Reverse triangle winding of a non-indexed geometry (after a mirroring transform). */
function flipWinding(g) {
  for (const name of KEEP_ATTR) {
    const a = g.attributes[name];
    if (!a) continue;
    const s = a.itemSize, arr = a.array;
    for (let i = 0; i < a.count; i += 3) {
      for (let c = 0; c < s; c++) { const t = arr[(i + 1) * s + c]; arr[(i + 1) * s + c] = arr[(i + 2) * s + c]; arr[(i + 2) * s + c] = t; }
    }
  }
}

/** A geometry reduced to position/normal/uv, non-indexed, transformed by `m`. */
export function prepGeometry(geo, m) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const n of Object.keys(g.attributes)) if (!KEEP_ATTR.includes(n)) g.deleteAttribute(n);
  g.morphAttributes = {};
  g.clearGroups();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (m) { g.applyMatrix4(m); if (m.determinant() < 0) flipWinding(g); }
  return g;
}

/**
 * Bake every static mesh under `root` into one mesh per material: the decayed cab is ~250
 * small meshes as built; this brings it down to a few dozen draw calls. Objects in `keep`
 * (and their subtrees) are left alone; InstancedMeshes and invisible meshes are skipped.
 * Merged meshes are added to `root` with an identity transform (geometry in root space).
 */
export function bakeStatic(root, { keep = new Set() } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byMat = new Map();
  const removed = [];
  const visit = (o) => {
    if (keep.has(o)) return;
    const kids = [...o.children];
    if (o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material) && o.visible && o.material.visible !== false) {
      const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      if (!byMat.has(o.material)) byMat.set(o.material, { geos: [], cast: false, receive: false, order: o.renderOrder });
      const e = byMat.get(o.material);
      e.geos.push(prepGeometry(o.geometry, m));
      e.cast ||= o.castShadow; e.receive ||= o.receiveShadow;
      removed.push(o);
    }
    for (const c of kids) visit(c);
  };
  visit(root);
  for (const o of removed) {
    // keep any un-baked children (e.g. hit targets) where they are
    for (const c of [...o.children]) if (!removed.includes(c)) o.parent.attach(c);
    o.parent.remove(o);
  }
  const out = [];
  for (const [mat, e] of byMat) {
    const mesh = new THREE.Mesh(e.geos.length === 1 ? e.geos[0] : mergeGeometries(e.geos), mat);
    mesh.castShadow = e.cast; mesh.receiveShadow = e.receive; mesh.renderOrder = e.order;
    mesh.name = 'baked:' + (mat.name || mat.type);
    root.add(mesh);
    out.push(mesh);
  }
  return out;
}
