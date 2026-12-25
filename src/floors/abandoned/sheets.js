import * as THREE from 'three';
import { mulberry32 } from '../../core/noise.js';
import { aged } from './age.js';

/*
 * Veneer that has come away from the walls. Every sheet is modelled lying flat, where it was glued, with the same bit
 * of walnut on it as the wall behind; the vertex shader rolls it up by its age. Under it lies a patch of bare core.
 */

const FACE = 0.9305; // the walls' inner faces, |x|
const BACK = -2.1605;

/** wall: 'L', 'R' or 'B'; x: along the wall (z, or x on the back); y: middle; w, h: size; from: the edge still glued; roll: radians at the free edge. */
const SHEETS = [
  ['L', -1.93, 1.50, 0.22, 1.10, 'left', 2.3], ['L', -1.62, 0.74, 0.15, 0.74, 'right', 1.7], ['L', -1.26, 1.80, 0.17, 0.80, 'top', 1.35],
  ['L', -0.98, 0.98, 0.11, 0.88, 'left', 2.6], ['L', -0.52, 1.50, 0.19, 1.05, 'right', 1.5], ['L', -0.36, 0.55, 0.10, 0.52, 'bottom', 1.6],
  ['R', -2.00, 1.72, 0.14, 0.84, 'right', 2.1], ['R', -1.68, 0.92, 0.19, 1.04, 'left', 1.6], ['R', -1.17, 1.62, 0.12, 0.98, 'right', 2.7],
  ['R', -0.86, 0.66, 0.16, 0.66, 'top', 1.2], ['R', -0.66, 1.70, 0.20, 0.88, 'left', 1.9], ['R', -0.33, 1.08, 0.11, 1.16, 'right', 2.2],
  ['B', -0.66, 0.50, 0.17, 0.56, 'left', 1.8], ['B', -0.10, 0.56, 0.12, 0.52, 'right', 2.4], ['B', 0.62, 0.50, 0.20, 0.58, 'top', 1.1],
];

export function buildSheets(world, woodMesh) {
  const rnd = mulberry32(41), ray = new THREE.Raycaster();
  const A = { position: [], normal: [], uv: [], aPeel: [], aCurl: [], aSheet: [] }, index = [];
  const o = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(), across = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  woodMesh.updateWorldMatrix(true, false);
  for (const [wall, x, y, w, h, from, roll] of SHEETS) {
    n.set(wall === 'L' ? 1 : wall === 'R' ? -1 : 0, 0, wall === 'B' ? 1 : 0);
    across.crossVectors(up, n); // to the right, looking at the wall
    const side = from === 'left' || from === 'right';
    t.copy(side ? across : up).multiplyScalar(from === 'left' || from === 'bottom' ? 1 : -1);
    const L = side ? w : h, WD = side ? h : w, other = side ? up : across;
    const centre = wall === 'B' ? new THREE.Vector3(x, y, BACK) : new THREE.Vector3((wall === 'L' ? -1 : 1) * FACE, y, x);
    for (const bare of [false, true]) {
      const nu = bare ? 6 : 14, nv = bare ? 10 : 20, first = A.position.length / 3, seed = rnd();
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const s = (i / nu) * L, c = j / nv;
        o.copy(centre).addScaledVector(t, s - L / 2).addScaledVector(other, (c - 0.5) * WD).addScaledVector(n, bare ? 0.0006 : 0.0014);
        ray.set(new THREE.Vector3().copy(o).addScaledVector(n, 0.02), n.clone().negate()); ray.far = 0.06;
        const uv = ray.intersectObject(woodMesh)[0]?.uv ?? new THREE.Vector2(c, i / nu);
        A.position.push(o.x, o.y, o.z); A.normal.push(n.x, n.y, n.z); A.uv.push(uv.x, uv.y);
        A.aPeel.push(t.x, t.y, t.z, s);
        A.aCurl.push(n.x, n.y, n.z, bare ? 0 : roll * (0.70 + 0.42 * Math.sin(c * 4.4 + seed * 30) + 0.16 * Math.sin(c * 13 + seed * 20)));
        A.aSheet.push(c, i / nu, seed * 0.98 + 0.01 + (side ? 3 : 0) + (bare ? 10 : 0));
      }
      const facing = new THREE.Vector3().crossVectors(t, other).dot(n) > 0;
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = first + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
        index.push(...(facing ? [a, b, d, a, d, c] : [a, d, b, a, c, d]));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(A)) g.setAttribute(k, new THREE.Float32BufferAttribute(a, { uv: 2, aPeel: 4, aCurl: 4 }[k] ?? 3));
  g.setIndex(index);
  const wood = woodMesh.material;
  const mat = aged(new THREE.MeshStandardMaterial({ map: wood.map, roughnessMap: wood.roughnessMap, normalMap: wood.normalMap, normalScale: wood.normalScale.clone(), side: THREE.DoubleSide }), 'veneer', {
    pars: 'attribute vec4 aPeel, aCurl; attribute vec3 aSheet; varying vec3 vSheet;',
    move: /* glsl */`
      vSheet = aSheet;
      float k = aSheet.z < 9.0 ? ageOf((modelMatrix * vec4(position, 1.0)).xyz, 0.0) : 0.0;
      float turn = aCurl.w * k * k * (1.0 + 0.012 * sin(uTau * 1.3 + fract(aSheet.z) * 40.0));
      vec2 at = vec2(0.0);
      for (int i = 0; i < 7; i++) { float a = turn * pow((float(i) + 0.5) / 7.0 * aSheet.y, 1.6); at += vec2(cos(a), sin(a)) * aPeel.w / 7.0; }
      vec3 moved = position + aPeel.xyz * (at.x - aPeel.w) + aCurl.xyz * at.y;
      float end = turn * pow(aSheet.y, 1.6);
      objectNormal = cos(end) * aCurl.xyz - sin(end) * aPeel.xyz;`,
  });
  const m = new THREE.Mesh(g, mat);
  m.name = 'veneer'; m.receiveShadow = true; m.frustumCulled = false;
  world.add(m);
  return m;
}
