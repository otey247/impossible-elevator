import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Simplex, mulberry32, GLSL_NOISE } from '../../core/noise.js';
import { patchUnderwater } from './env.js';
import { TEMPLE, groundHeight, terrainHeight } from './layout.js';
const ni = (g) => (g.index ? g.toNonIndexed() : g);

const TAU = Math.PI * 2;

export const BUMP_GLSL = /* glsl */`
vec3 deepBump(vec3 surf_pos, vec3 surf_norm, float h, float scale) {
  vec3 sx = dFdx(surf_pos); vec3 sy = dFdy(surf_pos);
  vec3 r1 = cross(sy, surf_norm); vec3 r2 = cross(surf_norm, sx);
  float det = dot(sx, r1);
  float bx = dFdx(h) * scale; float by = dFdy(h) * scale;
  vec3 grad = sign(det) * (bx * r1 + by * r2);
  return normalize(abs(det) * surf_norm - grad);
}
`;

/** Encrusted limestone: base stone + algae turf on tops, coralline crusts, stains, sand in the low parts. */
export function stoneMaterial({ tone = [0.66, 0.6, 0.5] } = {}) {
  return patchUnderwater(new THREE.MeshStandardMaterial({ color: new THREE.Color(...tone), vertexColors: true, roughness: 0.95, metalness: 0 }), {
    fragPars: GLSL_NOISE + BUMP_GLSL + 'float stoneH;',
    fragColor: /* glsl */`
      {
        vec3 p = vDeepWP;
        vec3 n = normalize(vDeepWN);
        float dcam = length(p - cameraPosition);
        float hf = 1.0 - smoothstep(6.0, 22.0, dcam);
        float n1 = snoise(p * 0.45);
        float n2 = snoise(p * 1.7 + 3.1);
        float n3 = snoise(p * 6.0 - 1.7) * hf;
        float up = n.y;
        vec3 c = diffuseColor.rgb * (0.86 + 0.14 * n2 + 0.06 * n3);
        // dark mineral stains running down
        float stain = smoothstep(0.35, 0.8, snoise(vec3(p.x * 0.9, p.y * 0.25, p.z * 0.9) + 7.0));
        c *= 1.0 - stain * 0.35;
        // coralline crust (pink / mauve) on vertical faces
        float cor = smoothstep(0.15, 0.55, n2 + n1 * 0.4) * (1.0 - smoothstep(0.55, 0.9, up));
        c = mix(c, vec3(0.58, 0.32, 0.42) * (0.8 + 0.3 * n3), cor * 0.75);
        // olive turf algae on upward faces
        float turf = smoothstep(0.25, 0.75, up) * smoothstep(-0.35, 0.25, n1 + n3 * 0.25);
        c = mix(c, vec3(0.2, 0.26, 0.09) * (0.8 + 0.4 * n3), turf * 0.85);
        // yellow/orange encrusting sponge spots
        float warp = snoise(p * 5.5 - 4.0) * 0.35 + n3 * 0.2;
        float sp = smoothstep(0.6, 0.78, snoise(p * 1.6 + 11.0) + warp) * (1.0 - smoothstep(0.5, 0.9, up));
        c = mix(c, vec3(0.66, 0.42, 0.16) * (0.8 + 0.4 * n3), sp * 0.7);
        // fine porous grain (only up close)
        float grain = snoise(p * 21.0) * hf;
        // sand settled on the flattest tops
        float sand = smoothstep(0.88, 0.97, up) * smoothstep(0.0, 0.5, n2 + 0.3);
        c = mix(c, vec3(0.68, 0.62, 0.5), sand * 0.55);
        diffuseColor.rgb = c;
        stoneH = (1.0 - abs(n3)) * -0.35 + n2 * 0.8 + turf * 0.35 + sp * 0.35 + cor * 0.25 + grain * 0.06;
        c *= 0.9 + 0.1 * abs(n3) + grain * 0.06;
      }`,
    fragNormal: 'normal = deepBump(-vViewPosition, normal, stoneH, 0.035 * (1.0 - smoothstep(8.0, 30.0, length(vDeepWP - cameraPosition))));',
  });
}

/** Chip/erode a geometry with noise (vertices pushed along their position-from-centre). */
function erode(g, seed, amt = 0.04, freq = 2.5) {
  const S = new Simplex(seed);
  g = mergeVertices(g.index ? g : g, 1e-4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = S.noise3(x * freq, y * freq, z * freq) * 0.7 + S.noise3(x * freq * 3, y * freq * 3, z * freq * 3) * 0.3;
    const d = Math.min(0, n) * amt * 2 + n * amt * 0.4;
    const len = Math.hypot(x, y, z) || 1;
    p.setXYZ(i, x + x / len * d, y + y / len * d, z + z / len * d);
  }
  g.computeVertexNormals();
  return g;
}

function withColor(g, c = [1, 1, 1]) {
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Fluted column drum, radius R, height H, base at y=0. broken: jagged top. */
function drumGeometry(R, H, seed, { broken = false, flutes = 20 } = {}) {
  const S = new Simplex(seed);
  const RS = flutes * 4, HS = broken ? 6 : 3;
  const pos = [], idx = [];
  const rAt = (a) => R * (1 - 0.045 * Math.pow(Math.abs(Math.sin(a * flutes / 2)), 0.65));
  const ring = [];
  for (let j = 0; j <= HS; j++) {
    for (let i = 0; i <= RS; i++) {
      const a = (i % RS) / RS * TAU;
      let y = (j / HS) * H;
      let r = rAt(a);
      const rim = Math.min(y, H - y);
      if (rim < 0.08 && !(broken && j === HS)) r *= 1 - (0.08 - rim) * 0.5 * (0.5 + 0.5 * S.noise2(a * 3, j));
      if (broken && j === HS) y += Math.cos(a - 1.3) * 0.22 + S.noise2(Math.cos(a) * 0.9, Math.sin(a) * 0.9) * 0.22 + S.noise2(Math.cos(a) * 3, Math.sin(a) * 3) * 0.04 + 0.05;
      r *= 1 + S.noise3(Math.cos(a) * 2, y * 2, Math.sin(a) * 2) * 0.015;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  }
  for (let j = 0; j < HS; j++) for (let i = 0; i < RS; i++) {
    const a = j * (RS + 1) + i, b = a + RS + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const side = new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  side.setIndex(idx);
  side.computeVertexNormals();
  // caps (separate vertices so the rim stays crisp)
  const cap = (top) => {
    const cp = [], ci = [];
    const ringStart = top ? HS * (RS + 1) : 0;
    const cy = top ? (broken ? H + 0.12 : H) : 0;
    cp.push(0, cy, 0);
    for (let i = 0; i <= RS; i++) { const k = (ringStart + i) * 3; cp.push(pos[k], pos[k + 1], pos[k + 2]); }
    for (let i = 1; i <= RS; i++) { if (top) ci.push(0, i + 1, i); else ci.push(0, i, i + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    g.setIndex(ci);
    g.computeVertexNormals();
    return ni(g);
  };
  const g = mergeGeometries([ni(side), cap(false), cap(true)]);
  return g;
}

function capitalGeometry(R) {
  // Doric: necking + echinus + abacus
  const prof = [new THREE.Vector2(0, 0), new THREE.Vector2(R * 0.93, 0), new THREE.Vector2(R * 0.93, 0.08), new THREE.Vector2(R * 0.98, 0.1), new THREE.Vector2(R * 1.05, 0.2), new THREE.Vector2(R * 1.25, 0.32), new THREE.Vector2(R * 1.32, 0.38), new THREE.Vector2(0, 0.38)];
  const ech = new THREE.LatheGeometry(prof, 40);
  const ab = new RoundedBoxGeometry(R * 2.75, 0.26, R * 2.75, 2, 0.03); ab.translate(0, 0.38 + 0.13, 0);
  const g = mergeGeometries([withColor(ni(ech), [1, 1, 1]), withColor(ni(ab), [0.97, 0.96, 0.94])]);
  return erode(g, 9, 0.03, 3);
}

function amphoraGeometry(broken = false) {
  // Roman wine amphora (Dressel 1): carrot body, sharp shoulder, long neck with a collar rim, toe spike
  const P = [[0.0, 0.0], [0.035, 0.0], [0.04, 0.09], [0.05, 0.16], [0.09, 0.3], [0.15, 0.48], [0.185, 0.64], [0.19, 0.74], [0.175, 0.8], [0.12, 0.84], [0.068, 0.87], [0.06, 0.95], [0.058, 1.12], [0.07, 1.14], [0.078, 1.2], [0.07, 1.23], [0.05, 1.22], [0.045, 1.0]];
  const prof = P.map(([r, y]) => new THREE.Vector2(r, y));
  let body = ni(new THREE.LatheGeometry(prof, 16));
  if (broken) {
    // the neck snapped off at the shoulder
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.86) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, 0.86 + Math.sin(a * 3) * 0.03); }
    body.computeVertexNormals();
  }
  const parts = [withColor(body, [1, 1, 1])];
  if (!broken) {
    // vertical strap handles running from under the rim down to the shoulder
    for (const s of [1, -1]) {
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0.055, 1.1, 0), new THREE.Vector3(0.12, 1.1, 0), new THREE.Vector3(0.135, 1.0, 0), new THREE.Vector3(0.135, 0.9, 0), new THREE.Vector3(0.12, 0.83, 0)].map((v) => v.setX(v.x * s)));
      const h = new THREE.TubeGeometry(c, 8, 0.018, 4, false);
      h.scale(1, 1, 1.6);
      h.deleteAttribute('uv'); h.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(h.attributes.position.count * 2), 2));
      parts.push(withColor(ni(h), [0.92, 0.92, 0.92]));
    }
  }
  return mergeGeometries(parts);
}

function inst(world, geo, mat, list, cast = true) {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((m, i) => im.setMatrixAt(i, m));
  im.castShadow = cast; im.receiveShadow = true;
  im.computeBoundingSphere();
  world.add(im);
  return im;
}

const M = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));

/** The sunken temple. Returns { stone, focus } */
export function buildRuins(world) {
  const rnd = mulberry32(2024);
  const stone = stoneMaterial();
  const T = TEMPLE;
  const R = 0.52, DRUM = 1.08;

  /* ---- stylobate blocks ---- */
  const blockGeo = erode(withColor(ni(new RoundedBoxGeometry(1, 1, 1, 2, 0.06)), [1, 1, 1]), 3, 0.025, 3.5);
  const blocks = [];
  for (let s = 0; s < T.steps; s++) {
    const inset = s * T.stepD;
    const w = T.w - inset * 2, d = T.d - inset * 2;
    const y = s * T.stepH + T.stepH / 2;
    if (s < T.steps - 1) {
      // perimeter ring of blocks for lower steps
      const ring = [];
      const L = 2.1;
      const nx = Math.round(w / L), nz = Math.round((d - T.stepD * 2) / L);
      for (let i = 0; i < nx; i++) {
        const bl = w / nx;
        const x = T.x - w / 2 + bl * (i + 0.5);
        ring.push([x, T.z + d / 2 - T.stepD / 2, bl, T.stepD], [x, T.z - d / 2 + T.stepD / 2, bl, T.stepD]);
      }
      for (let i = 0; i < nz; i++) {
        const bl = (d - T.stepD * 2) / nz;
        const z = T.z - d / 2 + T.stepD + bl * (i + 0.5);
        ring.push([T.x - w / 2 + T.stepD / 2, z, T.stepD, bl], [T.x + w / 2 - T.stepD / 2, z, T.stepD, bl]);
      }
      for (const [x, z, sx, sz] of ring) {
        if (rnd() < 0.05) continue; // a few blocks missing
        const tilt = rnd() < 0.15 ? 0.06 : 0.012;
        blocks.push(M(x + (rnd() - 0.5) * 0.06, y - rnd() * 0.04, z + (rnd() - 0.5) * 0.06, (rnd() - 0.5) * tilt, (rnd() - 0.5) * 0.03, (rnd() - 0.5) * tilt, sx - 0.03, T.stepH, sz - 0.03));
      }
    } else {
      // top platform: paving slabs
      const L = 1.75;
      const nx = Math.round(w / L), nz = Math.round(d / L);
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const bx = w / nx, bz = d / nz;
        const x = T.x - w / 2 + bx * (i + 0.5), z = T.z - d / 2 + bz * (j + 0.5);
        if (rnd() < 0.04) continue;
        const crack = rnd() < 0.12;
        blocks.push(M(x, y - rnd() * 0.05 - (crack ? 0.08 : 0), z, (rnd() - 0.5) * (crack ? 0.08 : 0.015), (rnd() - 0.5) * 0.02, (rnd() - 0.5) * (crack ? 0.08 : 0.015), bx - 0.035, T.stepH, bz - 0.035));
      }
    }
  }
  // a core block under everything so gaps never show the void
  const core = new THREE.Mesh(withColor(ni(new THREE.BoxGeometry(T.w - 0.3, T.top - 0.1, T.d - 0.3)), [0.55, 0.52, 0.47]), stone);
  core.position.set(T.x, (T.top - 0.1) / 2, T.z);
  core.receiveShadow = true;
  world.add(core);
  inst(world, blockGeo, stone, blocks);

  /* ---- columns ---- */
  const drumA = drumGeometry(R, DRUM, 1), drumB = drumGeometry(R, DRUM, 2);
  const brokenA = drumGeometry(R, DRUM * 0.8, 3, { broken: true }), brokenB = drumGeometry(R, DRUM * 0.6, 4, { broken: true });
  [drumA, drumB, brokenA, brokenB].forEach((g) => withColor(g, [1, 1, 1]));
  const cap = capitalGeometry(R);
  const lists = { a: [], b: [], ba: [], bb: [], cap: [] };
  const topY = T.top;
  const colliders = [];
  const column = (x, z, drums, { capital = false, brokenTop = true, lean = 0 } = {}) => {
    let y = topY;
    const baseRot = rnd() * TAU;
    for (let k = 0; k < drums; k++) {
      const r = baseRot + (rnd() - 0.5) * 0.08;
      const off = k * 0.006;
      (k % 2 ? lists.b : lists.a).push(M(x + (rnd() - 0.5) * 0.02 + lean * k * 0.03, y, z + off, (rnd() - 0.5) * 0.008, r, (rnd() - 0.5) * 0.008));
      y += DRUM;
    }
    if (capital) { lists.cap.push(M(x, y, z, 0, (rnd() - 0.5) * 0.06, 0)); y += 0.64; }
    else if (brokenTop) { (rnd() < 0.5 ? lists.ba : lists.bb).push(M(x, y, z, 0, rnd() * TAU, 0)); y += DRUM * 0.7; }
    world.addCircle(x, z, R + 0.05, { yMax: y });
    colliders.push({ x, z, top: y });
    return y;
  };
  const xs = [-8.1, -4.86, -1.62, 1.62, 4.86, 8.1];
  const zf = T.front - T.stepD * 2 - 1.3; // front colonnade
  const zb = T.back + T.stepD * 2 + 1.3;
  const front = [[2, {}], [4, {}], [6, { capital: true }], [6, { capital: true }], [6, { capital: true }], [3, {}]];
  const back = [[6, { capital: true }], [1, {}], [6, { capital: true }], [5, {}], [6, { capital: true }], [6, { capital: true }]];
  const tops = {};
  xs.forEach((x, i) => { tops['f' + i] = column(x, zf, front[i][0], front[i][1]); tops['b' + i] = column(x, zb, back[i][0], back[i][1]); });
  // side colonnades (mostly stumps)
  const zs = [zf - 3.3, zf - 6.6];
  [[-9.4, 2, 1], [9.4, 3, 0]].forEach(([x, a, b]) => { column(x, zs[0], a); column(x, zs[1], b + 1); });
  for (const [k, list] of [['a', drumA], ['b', drumB], ['ba', brokenA], ['bb', brokenB], ['cap', cap]]) inst(world, list, stone, lists[k]);

  /* ---- architraves ---- */
  const archGeo = erode(withColor(ni(new RoundedBoxGeometry(1, 1, 1, 2, 0.05)), [0.96, 0.95, 0.93]), 7, 0.03, 2.2);
  const arch = [];
  const ay = topY + DRUM * 6 + 0.64;
  // over the central pair (the frame of the hero view) and the right pair
  arch.push(M(0, ay + 0.42, zf, 0, 0, 0, 3.24 + 1.3, 0.84, 1.1));
  arch.push(M(6.48, ay + 0.42, zf, 0, 0.01, 0, 3.24 + 1.3, 0.84, 1.1));
  // frieze block with triglyph rhythm suggested by a second, set-back course
  arch.push(M(0.1, ay + 0.84 + 0.36, zf - 0.05, 0, 0.02, 0.01, 4.3, 0.72, 0.95));
  // back row architraves
  arch.push(M(8.1 - 1.62, ay + 0.42, zb, 0, -0.01, 0, 3.24 + 1.3, 0.84, 1.1));
  arch.push(M(-6.48, ay + 0.42 - 0.02, zb, 0.0, 0.0, -0.01, 3.24 + 1.3, 0.84, 1.1));
  // fallen architrave lying askew on the steps
  arch.push(M(-6.2, topY - 0.05, T.front - 1.2, 0.18, 0.35, 0.12, 4.2, 0.84, 1.05));
  // a lintel slipped down leaning between a stump and the floor
  arch.push(M(-3.2, topY + 1.2, zb + 0.4, 0, 0.12, 0.42, 4.2, 0.8, 1.0));
  inst(world, archGeo, stone, arch);

  /* ---- pediment fragment ---- */
  {
    const sh = new THREE.Shape();
    sh.moveTo(-3.6, 0); sh.lineTo(3.6, 0); sh.lineTo(0, 1.5); sh.lineTo(-3.6, 0);
    let g = new THREE.ExtrudeGeometry(sh, { depth: 0.55, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.08, bevelSegments: 1 });
    g = ni(g);
    g.translate(0, 0, -0.27);
    g = erode(withColor(g, [0.95, 0.93, 0.9]), 12, 0.05, 1.6);
    const ped = new THREE.Mesh(g, stone);
    // lying broken on the sand to the left of the temple, half buried
    ped.position.set(-13.5, terrainHeight(-13.5, -27.5) - 0.25, -27.5);
    ped.rotation.set(-1.32, 0.5, 0.06);
    ped.castShadow = true; ped.receiveShadow = true;
    world.add(ped);
    world.addCircle(-13.5, -27.5, 2.2, { yMax: 1.4 });
  }

  /* ---- fallen column: drums in a row on the sand ---- */
  const fallen = [];
  const f0 = new THREE.Vector3(8.6, 0, -21.5), fdir = new THREE.Vector3(0.82, 0, 0.57).normalize();
  for (let k = 0; k < 5; k++) {
    const p = f0.clone().addScaledVector(fdir, k * (DRUM + 0.12 + rnd() * 0.25));
    p.x += (rnd() - 0.5) * 0.3; p.z += (rnd() - 0.5) * 0.3;
    const gy = terrainHeight(p.x, p.z);
    const yaw = Math.atan2(fdir.x, fdir.z) + (rnd() - 0.5) * 0.25;
    // drum axis horizontal: rotate the drum (axis +y) to lie along fdir
    const qd = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * TAU));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x, gy + R * 0.82, p.z), qd, new THREE.Vector3(1, 1, 1));
    // drum origin is at its base; shift so it is centred on p along the axis
    const shift = new THREE.Vector3(0, -DRUM / 2, 0).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(m));
    m.setPosition(p.x + shift.x, gy + R * 0.82 + shift.y, p.z + shift.z);
    fallen.push(m);
    world.addCircle(p.x, p.z, R + 0.1, { yMax: gy + R * 1.8 });
  }
  inst(world, drumA, stone, fallen);
  // a capital lying upside down near the fallen drums
  inst(world, cap, stone, [M(13.6, terrainHeight(13.6, -18.2) + 0.62, -18.2, Math.PI + 0.15, 0.6, 0.1)]);

  /* ---- amphorae: a spilled cargo, stacked in rows and half buried ---- */
  const amphG = amphoraGeometry(false), amphB = amphoraGeometry(true);
  const amph = [], amphBroken = [];
  const cargo = (cx, cz, yaw, rows, perRow, scatter) => {
    const ax = Math.cos(yaw), az = -Math.sin(yaw); // row direction
    for (let r = 0; r < rows; r++) for (let k = 0; k < perRow; k++) {
      if (rnd() < 0.15) continue;
      const along = (k - (perRow - 1) / 2) * 0.4 + (r % 2) * 0.2, across = (r - (rows - 1) / 2) * 0.62;
      let x = cx + ax * along - az * across, z = cz + az * along + ax * across;
      x += (rnd() - 0.5) * scatter; z += (rnd() - 0.5) * scatter;
      const flip = (k + r) % 2 ? Math.PI : 0; // stowed head-to-toe
      const y = terrainHeight(x, z) - 0.04 + rnd() * 0.08 - (r === 0 || r === rows - 1 ? 0.06 : 0);
      const m = M(x, y, z, Math.PI / 2 + (rnd() - 0.5) * 0.25, yaw + Math.PI / 2 + flip + (rnd() - 0.5) * 0.35, (rnd() - 0.5) * 0.3);
      // lathe origin is the toe: shift so the amphora is centred on (x,z)
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      const sh = new THREE.Vector3(0, -0.6, 0).applyQuaternion(q);
      m.setPosition(x + sh.x, y + sh.y, z + sh.z);
      (rnd() < 0.2 ? amphBroken : amph).push(m);
    }
    // a few lying askew or standing up out of the sand around the mound
    for (let k = 0; k < 4; k++) {
      const a = rnd() * TAU, d = 1.4 + rnd() * 1.2;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const stand = rnd() < 0.5;
      amph.push(M(x, terrainHeight(x, z) - (stand ? 0.35 : -0.05), z, stand ? (rnd() - 0.5) * 0.5 : Math.PI / 2 + (rnd() - 0.5) * 0.3, rnd() * TAU, stand ? (rnd() - 0.5) * 0.5 : 0));
    }
  };
  cargo(11.8, -25.6, 0.5, 3, 5, 0.12);
  cargo(-10.8, -19.2, -0.4, 2, 4, 0.15);
  for (const [x, z] of [[3.4, -21.5], [-2.8, -22.6], [2.2, -20.6]]) {
    const stand = rnd() < 0.5;
    amph.push(M(x, terrainHeight(x, z) - (stand ? 0.4 : -0.03), z, stand ? 0.35 : Math.PI / 2 + 0.2, rnd() * TAU, stand ? 0.2 : 0.1));
  }
  const amphMat = patchUnderwater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }), {
    fragPars: GLSL_NOISE,
    fragColor: /* glsl */`{
      vec3 p = vDeepWP; float n = snoise(p * 4.0), n2 = snoise(p * 13.0 + 3.0);
      vec3 terra = mix(vec3(0.62, 0.24, 0.1), vec3(0.74, 0.36, 0.18), n * 0.5 + 0.5);
      vec3 crust = vec3(0.5, 0.47, 0.4) * (0.85 + 0.2 * n2);
      float cr = smoothstep(0.1, 0.6, snoise(p * 2.3 + 7.0) * 0.8 + n2 * 0.3);
      vec3 c = mix(terra, crust, cr * 0.7);
      c = mix(c, vec3(0.5, 0.2, 0.3), smoothstep(0.55, 0.8, snoise(p * 3.1 - 2.0)) * 0.6); // pink coralline
      c = mix(c, vec3(0.55, 0.5, 0.4), smoothstep(0.5, 0.95, normalize(vDeepWN).y) * 0.3); // silt on top
      diffuseColor.rgb = c * diffuseColor.rgb;
    }`,
  });
  inst(world, amphG, amphMat, amph);
  inst(world, amphB, amphMat, amphBroken);

  return { stone, columnTops: tops, colliders, frontZ: zf, backZ: zb, drumH: DRUM, radius: R };
}
