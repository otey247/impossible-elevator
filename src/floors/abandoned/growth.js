import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../../core/noise.js';
import { aged, GLSL_AGE, HATCH, U } from './age.js';

/*
 * What came in through the hatch: ivy, roots and moss, and the leaves they have dropped. Stems know how far along the
 * plant they are and leaves know where on the stem they sit, so one number (`uGrow`, metres of growth) draws the whole
 * plant back into the shaft or lets it down again. `uLift` does the same for the leaves on the floor.
 */

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function buildGrowth(world, { leaves: atlas, few }) {
  const rnd = mulberry32(64), r = (a, b) => a + rnd() * (b - a);
  const uniforms = { uGrow: { value: 0 }, uLift: { value: 0 }, uBeam: { value: 1 }, uDoor: { value: 0 } };
  const { x0, x1, z0, z1, cx, cz } = HATCH;
  const stems = [], seats = [];
  const wood = new THREE.Color(0.070, 0.050, 0.030), green = new THREE.Color(0.050, 0.075, 0.026), pale = new THREE.Color(0.165, 0.120, 0.075);

  /** A stem through `pts`. start: metres of growth before it begins; face(p): normal of the wall it climbs, or null where it hangs. */
  function stem(pts, { radius = 0.005, tip = 0.25, start = 0, color = wood, every = 0.034, face = null, size = [0.034, 0.068], sides = 5, dead = 0.12, bare = 0 } = {}) {
    const c = new THREE.CatmullRomCurve3(pts), L = c.getLength(), rings = Math.max(6, Math.round(L * 26));
    const g = new THREE.TubeGeometry(c, rings, 1, sides), P = g.attributes.position, n = P.count;
    const centre = new Float32Array(n * 3), along = new Float32Array(n), col = new Float32Array(n * 3), m = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i <= rings; i++) {
      c.getPointAt(i / rings, m);
      const R = radius * (1 - (1 - tip) * (i / rings)) * (0.85 + 0.3 * Math.sin(i * 1.7) * Math.sin(i * 0.6));
      for (let j = 0; j <= sides; j++) {
        const k = i * (sides + 1) + j;
        v.fromBufferAttribute(P, k).sub(m).multiplyScalar(R).add(m); P.setXYZ(k, v.x, v.y, v.z);
        m.toArray(centre, k * 3); along[k] = start + (i / rings) * L;
        const f = color === pale ? 0 : i / rings;
        col[k * 3] = color.r + (green.r - color.r) * f; col[k * 3 + 1] = color.g + (green.g - color.g) * f; col[k * 3 + 2] = color.b + (green.b - color.b) * f;
      }
    }
    g.setAttribute('aCentre', new THREE.BufferAttribute(centre, 3)); g.setAttribute('aAlong', new THREE.BufferAttribute(along, 1)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    stems.push(g);
    if (every) for (let d = L * bare + r(0, every); d < L; d += every * r(0.55, 1.5)) {
      const u = d / L, p = c.getPointAt(u);
      seats.push({ p, along: start + d, n: face?.(p) ?? null, size: r(...size) * (u > 0.9 ? 0.6 : 1) * (rnd() < 0.2 ? 0.6 : 1), dead: rnd() < dead });
    }
    return { c, L };
  }
  /** Points wandering from a to b with a little life in them. */
  const wander = (list, amp, step = 0.13) => {
    const c = new THREE.CatmullRomCurve3(list.map((p) => V(...p))), n = Math.max(3, Math.round(c.getLength() / step)), out = [];
    let a = 0, b = 0;
    for (let i = 0; i <= n; i++) {
      const p = c.getPointAt(i / n), e = i === 0 ? 0 : 1;
      a = a * 0.6 + r(-amp, amp); b = b * 0.6 + r(-amp, amp);
      out.push([p, a * e, b * e]);
    }
    return out;
  };
  const hang = (list, amp) => wander(list, amp).map(([p, a, b]) => p.add(V(a, 0, b)));

  /* ---------------- hanging in the light ---------------- */
  for (const [x, z, len, lean] of [[x1 - 0.03, z0 + 0.05, 1.70, 0.06], [x1 - 0.05, z0 + 0.20, 1.28, 0.03], [x1 - 0.12, z0 + 0.02, 0.98, 0.02], [x1 - 0.02, z1 - 0.10, 1.95, 0.05], [x1 - 0.09, z1 - 0.03, 0.72, 0.0], [x0 + 0.16, z0 + 0.03, 0.55, -0.02], [x0 + 0.05, z0 + 0.12, 0.88, -0.05], [x0 + 0.02, z1 - 0.08, 0.42, -0.04]]) {
    stem(hang([[x, 2.98, z], [x, 2.62, z], [x + lean * 0.5, 2.45 - len * 0.5, z + lean * 0.3], [x + lean, 2.45 - len, z + lean * 0.2]], 0.014), { radius: 0.0036, every: 0.036, bare: 0.25 });
  }
  /* ---------------- climbing over the ceiling and down the walls ---------------- */
  const ceil = () => V(0, -1, 0), back = () => V(0, 0, 1), right = () => V(-1, 0, 0), left = () => V(1, 0, 0);
  const on = (list, amp, n, start, o = {}) => {
    const pts = wander(list, amp).map(([p, a, b]) => p.add(n.y ? V(a, 0, b) : n.z ? V(a, b, 0) : V(0, a, b)));
    return stem(pts, { start, face: () => n, ...o });
  };
  const crawl = 0.030;
  // to the back right corner and down beside the mirror, with shoots across the glass
  on([[x1 - 0.05, 2.60, z0 + 0.02], [x1 + 0.06, 2.435, z0 - 0.05], [0.80, 2.435, -2.05], [0.89, 2.40, -2.15]], 0.02, ceil(), 0.1, { radius: 0.007, tip: 0.7 });
  on([[0.89, 2.41, -2.155], [0.88, 1.9, -2.155], [0.80, 1.4, -2.15], [0.87, 0.95, -2.10], [0.82, 0.45, -2.14]], crawl, back(), 0.9, { radius: 0.006, every: 0.024 });
  on([[0.86, 2.18, -2.155], [0.70, 2.10, -2.155], [0.52, 2.17, -2.155], [0.36, 2.12, -2.155]], crawl, back(), 1.2, { every: 0.026 });
  on([[0.84, 1.62, -2.155], [0.72, 1.45, -2.155], [0.66, 1.22, -2.155]], crawl, back(), 1.7, { every: 0.028, dead: 0.4 });
  // along the back of the ceiling to the left corner
  on([[x0 + 0.02, 2.62, z0 + 0.04], [x0 - 0.07, 2.435, z0 - 0.06], [-0.30, 2.435, -2.06], [-0.68, 2.435, -2.10], [-0.90, 2.40, -2.12]], 0.03, ceil(), 0.1, { radius: 0.006, tip: 0.6, every: 0.030 });
  on([[-0.90, 2.41, -2.12], [-0.915, 1.95, -2.05], [-0.915, 1.55, -2.10], [-0.915, 1.12, -1.98]], crawl, left(), 1.5, { every: 0.027 });
  on([[-0.88, 2.36, -2.155], [-0.80, 2.08, -2.155], [-0.86, 1.72, -2.155], [-0.78, 1.42, -2.155]], crawl, back(), 1.6, { every: 0.030, dead: 0.3 });
  on([[-0.30, 2.42, -2.10], [-0.24, 2.28, -2.155], [-0.29, 2.10, -2.155]], 0.02, back(), 0.9, { every: 0.030 });
  // the right wall
  on([[x1 - 0.02, 2.60, cz + 0.10], [x1 + 0.08, 2.435, cz + 0.12], [0.84, 2.43, -1.36], [0.915, 2.36, -1.33]], 0.02, ceil(), 0.1, { radius: 0.007, tip: 0.7 });
  on([[0.915, 2.38, -1.33], [0.915, 1.98, -1.22], [0.915, 1.60, -1.34], [0.915, 1.26, -1.16], [0.915, 0.98, -1.24]], crawl, right(), 0.8, { radius: 0.0055, every: 0.024 });
  on([[0.915, 2.08, -1.25], [0.915, 1.94, -0.98], [0.915, 1.70, -0.82], [0.915, 1.55, -0.62]], crawl, right(), 1.1, { every: 0.028 });
  on([[0.915, 1.72, -1.30], [0.915, 1.55, -1.56], [0.915, 1.32, -1.70]], crawl, right(), 1.5, { every: 0.028, dead: 0.3 });
  // forward along the ceiling to the doors, where it hangs into the way
  on([[x0 + 0.10, 2.62, z1 - 0.03], [x0 + 0.06, 2.435, z1 + 0.08], [0.18, 2.435, -0.80], [0.30, 2.435, -0.36], [0.26, 2.33, -0.17]], 0.03, ceil(), 0.1, { radius: 0.006, every: 0.034 });
  for (const [x, len, s] of [[0.27, 0.34, 1.5], [0.36, 0.20, 1.45], [0.20, 0.17, 1.4], [-0.02, 0.12, 1.75], [-0.33, 0.26, 2.0]]) stem(hang([[x, 2.26, -0.17], [x + 0.01, 2.20 - len * 0.4, -0.18], [x + 0.03, 2.18 - len, -0.19]], 0.008), { start: s, radius: 0.003, every: 0.026 });
  on([[0.26, 2.32, -0.15], [0.02, 2.29, -0.14], [-0.34, 2.31, -0.14], [-0.62, 2.22, -0.14]], 0.018, V(0, 0, -1), 1.35, { every: 0.030 });

  /* ---------------- roots, feeling their way down from the shaft ---------------- */
  for (let i = 0; i < 24; i++) {
    const edge = rnd(), x = edge < 0.35 ? r(x0, x1) : edge < 0.7 ? x0 + r(0, 0.05) : x1 - r(0, 0.05), z = edge < 0.35 ? z0 + r(0, 0.05) : r(z0, z1), len = Math.pow(rnd(), 1.8) * 1.05 + 0.12;
    const pts = [V(x, 2.95, z), V(x, 2.52, z)];
    let a = 0, b = 0;
    for (let k = 1; k <= 7; k++) { a += r(-0.018, 0.018); b += r(-0.018, 0.018); pts.push(V(x + a, 2.47 - (len * k) / 7, z + b)); }
    stem(pts, { radius: r(0.0016, 0.0052), tip: 0.12, color: pale, every: 0, sides: 4 });
  }

  /* ---------------- moss: cushions along the wet edges ---------------- */
  const moss = new THREE.Color(0.060, 0.085, 0.020), mossDry = new THREE.Color(0.105, 0.098, 0.035);
  const cushion = (x, y, z, R, flat, n, hue = rnd()) => {
    const g = new THREE.SphereGeometry(1, 9, 6), P = g.attributes.position, v = new THREE.Vector3(), q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), n), s = r(0, 50);
    const centre = new Float32Array(P.count * 3), col = new Float32Array(P.count * 3), along = new Float32Array(P.count).fill(-1);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i);
      const lump = 1 + 0.30 * Math.sin(v.x * 4 + s) * Math.sin(v.z * 5 + s * 1.7) + 0.16 * Math.sin(v.x * 11 + s) * Math.sin(v.z * 10 - s);
      v.set(v.x * R * lump, Math.max(v.y, -0.2) * R * flat * lump, v.z * R * lump * 0.8).applyQuaternion(q);
      P.setXYZ(i, x + v.x, y + v.y, z + v.z); centre.set([x, y, z], i * 3);
      const k = 0.65 + 0.35 * Math.max(0, lump - 0.6);
      for (let c = 0; c < 3; c++) col[i * 3 + c] = (moss.toArray()[c] * (1 - hue) + mossDry.toArray()[c] * hue) * k;
    }
    g.computeVertexNormals();
    g.setAttribute('aCentre', new THREE.BufferAttribute(centre, 3)); g.setAttribute('aAlong', new THREE.BufferAttribute(along, 1)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    stems.push(g);
  };
  const N = few ? 0.6 : 1;
  for (let i = 0; i < 150 * N; i++) { // round the rim of the hatch, hanging over it
    const e = i % 4, t = rnd(), x = e < 2 ? x0 + (x1 - x0) * t : e === 2 ? x0 - 0.008 : x1 + 0.008, z = e < 2 ? (e ? z1 + 0.008 : z0 - 0.008) : z0 + (z1 - z0) * t;
    cushion(x, 2.446 - r(0, 0.006) , z + r(-0.012, 0.012), r(0.009, 0.020) + 0.020 * rnd() * rnd(), r(0.4, 0.8), V(r(-0.4, 0.4), -1, r(-0.4, 0.4)).normalize());
  }
  for (let i = 0; i < 90 * N; i++) { // where floor and skirting meet
    const s = rnd() < 0.5 ? -1 : 1, bk = rnd() < 0.35;
    cushion(bk ? r(-0.9, 0.9) : s * 0.925, r(0, 0.03), bk ? -2.165 : r(-2.1, -0.3), r(0.010, 0.026) + 0.02 * rnd() * rnd(), r(0.35, 0.7), V(bk ? 0 : -s * 0.7, 1, bk ? 0.7 : 0).normalize());
  }
  for (let i = 0; i < 50 * N; i++) { const a = rnd() * 6.28, d = 0.18 + rnd() * 0.34; cushion(cx + Math.cos(a) * d, 0.0, cz + 0.2 + Math.sin(a) * d, r(0.010, 0.034), r(0.25, 0.45), V(0, 1, 0)); }

  for (const g of stems) g.deleteAttribute('uv');
  const stemMat = aged(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 'plant', {
    pars: 'attribute vec3 aCentre; attribute float aAlong; uniform float uGrow;',
    move: /* glsl */`
      float live = aAlong < 0.0 ? smoothstep(0.15, 0.95, ageOf((modelMatrix * vec4(aCentre, 1.0)).xyz, 0.0)) : smoothstep(0.0, 0.14, uGrow - aAlong);
      vec3 moved = mix(aCentre, position, live);`,
  });
  chain(stemMat, uniforms);
  const stemMesh = new THREE.Mesh(mergeGeometries(stems), stemMat);
  stemMesh.name = 'stems'; stemMesh.castShadow = stemMesh.receiveShadow = true;
  world.add(stemMesh);

  /* ---------------- leaves ---------------- */
  const litter = [];
  for (let i = 0; i < (few ? 220 : 420); i++) {
    // fallen: most under the hatch, blown into the corners and along the walls
    const w = rnd();
    let x, z;
    if (w < 0.42) { const a = rnd() * 6.28, d = Math.pow(rnd(), 0.6) * 0.62; x = cx - 0.05 + Math.cos(a) * d; z = cz + 0.2 + Math.sin(a) * d * 0.9; } else if (w < 0.75) { x = (rnd() < 0.5 ? -1 : 1) * (0.92 - Math.pow(rnd(), 2.2) * 0.35); z = r(-2.12, -0.2); } else { x = r(-0.9, 0.9); z = -2.12 + Math.pow(rnd(), 2) * 0.5; }
    litter.push({ p: V(THREE.MathUtils.clamp(x, -0.9, 0.9), 0.006 + rnd() * rnd() * 0.03, THREE.MathUtils.clamp(z, -2.13, -0.16)), size: r(0.045, 0.080) + 0.035 * rnd() * rnd() });
  }
  const hung = few ? seats.filter((_, i) => i % 5 < 3).map((s) => ({ ...s, size: s.size * 1.18 })) : seats;
  const count = hung.length + litter.length;
  const quad = new THREE.PlaneGeometry(1, 1, 2, 3).translate(0, 0.5, 0);
  const mesh = new THREE.InstancedMesh(quad, null, count);
  const aLeaf = new Float32Array(count * 4), y = V(), n = V(), x = V(), m4 = new THREE.Matrix4(), s3 = V();
  const put = (i, p, up, normal, size, cell, along, seed, curl) => {
    y.copy(up).addScaledVector(normal, -up.dot(normal)).normalize(); n.copy(normal).normalize(); x.crossVectors(y, n);
    m4.makeBasis(x, y, n).scale(s3.set(size, size, size)).setPosition(p); mesh.setMatrixAt(i, m4);
    aLeaf.set([cell + (0.02 + 0.96 * curl) * 0.5, along, seed, 0], i * 4);
  };
  hung.forEach((s, i) => {
    const wall = s.n, normal = wall ? wall.clone().add(V(r(-0.55, 0.55), r(-0.1, 0.65), r(-0.55, 0.55))).normalize() : V(r(-1, 1), r(-0.05, 0.9), r(-0.4, 1.2)).normalize();
    const up = wall && wall.y ? V(r(-1, 1), -0.25, r(-1, 1)) : V(r(-0.75, 0.75), -1, r(-0.5, 0.5));
    const p = s.p.clone(); if (wall) p.addScaledVector(wall, r(0.006, 0.026)); else p.add(V(r(-0.01, 0.01), 0, r(-0.01, 0.01)));
    const cell = s.dead ? [3, 5, 6, 7, 4][Math.floor(rnd() * 5)] : [0, 0, 0, 1, 1, 1, 2, 3][Math.floor(rnd() * 8)];
    put(i, p, up, normal, s.size, cell, s.along, rnd(), cell > 3 ? r(0.5, 1) : r(0.08, 0.32));
  });
  litter.forEach((l, k) => {
    const cell = [5, 5, 5, 6, 6, 6, 7, 7, 4, 3][Math.floor(rnd() * 10)], normal = V(r(-0.35, 0.35), rnd() < 0.72 ? 1 : -1, r(-0.35, 0.35)).normalize();
    put(hung.length + k, l.p, V(r(-1, 1), 0, r(-1, 1)), normal, l.size, cell, -1 - Math.hypot(l.p.x, l.p.z + 1.62) / 1.6, rnd(), r(0.25, 0.9));
  });
  quad.setAttribute('aLeaf', new THREE.InstancedBufferAttribute(aLeaf, 4));
  const PARS = /* glsl */`
    attribute vec4 aLeaf; varying vec3 vLeaf; uniform float uGrow, uLift;`;
  const MOVE = /* glsl */`
    float cell = floor(aLeaf.x), curl = (aLeaf.x - cell) * 2.0, seed = aLeaf.z;
    vec3 moved = position;
    // the blade folds along its midrib and hangs from the stalk; dead ones curl up
    moved.z += abs(moved.x) * (0.18 + curl * 0.75) - moved.y * moved.y * (0.22 + 0.55 * curl * (seed - 0.35));
    moved.x *= 1.0 - 0.32 * curl;
    objectNormal = normalize(vec3(-sign(position.x) * (0.18 + curl * 0.75) * step(0.01, abs(position.x)), 2.0 * position.y * (0.22 + 0.55 * curl * (seed - 0.35)), 1.0));
    float live = 1.0;
    vec3 path = vec3(0.0);
    if (aLeaf.y > -0.5) {
      live = smoothstep(0.0, 0.16, uGrow - aLeaf.y);
      float sway = sin(uTau * 0.9 + seed * 6.28 + instanceMatrix[3].y * 2.0) * 0.05 + sin(uTau * 2.3 + seed * 40.0) * 0.02;
      moved.x += sway * moved.y; moved.z += sway * 0.7 * moved.y;
    } else {
      // a fallen leaf goes back up the light it came down by
      float e = clamp((uLift * 2.6 + aLeaf.y + 1.0 - seed * 0.35) / 1.15, 0.0, 1.0), c = e * e * (3.0 - 2.0 * e);
      vec3 home = instanceMatrix[3].xyz, up = vec3((uHatch.x + uHatch.z) * 0.5 + (seed - 0.5) * 0.3, 2.75, (uHatch.y + uHatch.w) * 0.5);
      float w = e * (5.0 + seed * 5.0), wide = sin(3.1416 * c) * (0.10 + 0.24 * seed);
      path = (up - home) * vec3(smoothstep(0.0, 0.7, e), c * c * 0.6 + c * 0.4, smoothstep(0.0, 0.7, e)) + vec3(cos(w * 1.7 + seed * 6.0), 0.0, sin(w * 1.7 + seed * 6.0)) * wide;
      float s = sin(w * 2.0) * sin(3.1416 * c), co = sqrt(1.0 - s * s * 0.9);
      moved.yz = mat2(co, s, -s, co) * moved.yz;
      live = 1.0 - smoothstep(0.90, 1.0, e);
    }
    moved = moved * live + path * mat3(instanceMatrix) / max(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), 1e-8);
    vLeaf = vec3((vec2(position.x + 0.5, position.y) + vec2(mod(cell, 4.0), 1.0 - floor(cell / 4.0))) / vec2(4.0, 2.0), seed);`;
  const leafMat = aged(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.62, alphaTest: 0.5, alphaToCoverage: true }), 'leaf', { pars: PARS, move: MOVE });
  uniforms.tLeaves = { value: atlas };
  chain(leafMat, uniforms);
  mesh.material = leafMat;
  mesh.name = 'leaves'; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  // their shadows need the outline too
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: 0.5, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${GLSL_AGE}${PARS}`).replace('#include <begin_vertex>', `vec3 objectNormal = vec3(0.0);\n${MOVE}\nvec3 transformed = moved;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLeaf; uniform sampler2D tLeaves;').replace('#include <map_fragment>', 'diffuseColor.a = texture2D(tLeaves, vLeaf.xy).a;');
  };
  mesh.customDepthMaterial = depth;
  world.add(mesh);

  const full = stemMesh.geometry.attributes.aAlong.array.reduce((a, b) => Math.max(a, b), 0) + 0.3; // metres, when everything is out
  uniforms.uGrow.value = full;
  return { uniforms, stems: stemMesh, leaves: mesh, full };
}

/** More uniforms for a material that already has a hook. */
function chain(mat, uniforms) {
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { before.call(mat, sh, r); Object.assign(sh.uniforms, uniforms); };
}
