import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Simplex, mulberry32, GLSL_NOISE } from '../../core/noise.js';
import { canvas, toTexture, heightToNormal } from '../../cab/textures.js';
import { patchUnderwater, animatedDepthMaterial } from './env.js';
import { groundHeight, terrainHeight, keepClear, DOORWAY, TEMPLE } from './layout.js';
import { stoneMaterial } from './ruins.js';
const ni = (g) => (g.index ? g.toNonIndexed() : g);

const TAU = Math.PI * 2;

/* ---------------- sand textures ---------------- */
function sandTextures(size = 512) {
  const S = new Simplex(31);
  const rnd = mulberry32(77);
  const h = new Float32Array(size * size);
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const NR = 17; // ripples per tile
  // every periodic term is separable (sin(a+b) = sin a cos b + cos a sin b): tables instead of per-pixel trig
  const T = (f) => { const a = new Float32Array(size); for (let i = 0; i < size; i++) a[i] = f(i / size); return a; };
  const su = T((u) => 0.25 * Math.sin(TAU * u));
  const C1 = T((u) => Math.cos(TAU * su[Math.round(u * size) % size])), S1 = T((u) => Math.sin(TAU * su[Math.round(u * size) % size]));
  const s2v = T((v) => Math.sin(TAU * 2 * v)), c2v = T((v) => Math.cos(TAU * 2 * v));
  const s3v = T((v) => Math.sin(TAU * 3 * v)), c3v = T((v) => Math.cos(TAU * 3 * v));
  const su1 = T((u) => Math.sin(TAU * u)), cu1 = T((u) => Math.cos(TAU * u));
  const su2 = T((u) => Math.sin(TAU * 2 * u)), cu2 = T((u) => Math.cos(TAU * 2 * u));
  const s5v = T((v) => Math.sin(TAU * 5 * v)), c5v = T((v) => Math.cos(TAU * 5 * v));
  const su7 = T((u) => Math.sin(TAU * 7 * u)), cu7 = T((u) => Math.cos(TAU * 7 * u));
  const s4v = T((v) => Math.sin(TAU * 4 * v)), c4v = T((v) => Math.cos(TAU * 4 * v));
  const s1v = T((v) => Math.sin(TAU * v)), c1v = T((v) => Math.cos(TAU * v));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = 0.55 * (s2v[y] * C1[x] + c2v[y] * S1[x]) + 0.3 * (s3v[y] * cu1[x] + c3v[y] * su1[x]) + 0.18 * (su2[x] * c5v[y] - cu2[x] * s5v[y]) + 0.08 * (su7[x] * c4v[y] + cu7[x] * s4v[y]);
      const ph = u * NR + warp;
      const fr = ph - Math.floor(ph);
      let f = fr < 0.68 ? fr / 0.68 : (1 - fr) / 0.32;
      f = f * f * (3 - 2 * f);
      // ripple amplitude varies slowly (periodic)
      const amp = 0.75 + 0.25 * (su2[x] * c1v[y] + cu2[x] * s1v[y]) * s2v[y];
      const grain = rnd();
      const hh = f * amp + grain * 0.06;
      h[y * size + x] = hh;
      // albedo: pale sand, detritus in troughs, specks
      const trough = Math.pow(1 - f, 2.2);
      let r = 182, g = 168, b = 134;
      const n = (rnd() - 0.5) * 22;
      r += n; g += n * 0.95; b += n * 0.85;
      r -= trough * 34; g -= trough * 28; b -= trough * 30;
      if (grain > 0.985) { r += 40; g += 40; b += 38; } // shell fragments
      else if (grain < 0.02) { r -= 60; g -= 58; b -= 50; } // dark grains
      const i = (y * size + x) * 4;
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = toTexture(c, { aniso: 8 });
  const normalMap = heightToNormal(h, size, size, 5.5);
  normalMap.anisotropy = 8;
  return { map, normalMap };
}

/* ---------------- the seabed mesh ---------------- */
export function buildSeabed(world) {
  const SIZE = 320, SEG = 136;
  const geo = new THREE.PlaneGeometry(2, 2, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  const remap = (s) => Math.sign(s) * Math.pow(Math.abs(s), 1.55) * SIZE / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = remap(pos.getX(i)), z = remap(pos.getZ(i)) - 10;
    pos.setXYZ(i, x, terrainHeight(x, z), z);
    uv.setXY(i, x / 3.2, z / 3.2);
  }
  geo.computeVertexNormals();
  const { map, normalMap } = sandTextures();
  // large-scale tint (darker organic patches, paler bars, darker basin walls), evaluated per vertex on the GPU
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.75, 0.75), roughness: 0.95, metalness: 0 }), {
    vertexPars: GLSL_NOISE + 'varying vec3 vSeaTint;',
    vertexEnd: `{
      vec2 q = vDeepWP.xz;
      float n1 = (snoise(vec3(q * 0.05, 0.0)) + 0.5 * snoise(vec3(q * 0.1, 3.0)) + 0.25 * snoise(vec3(q * 0.2, 6.0))) / 1.75;
      float n2 = snoise(vec3(q * 0.18, 9.0));
      float k = 0.92 + n1 * 0.12 + n2 * 0.04;
      k *= 1.0 - min(0.35, max(0.0, length(q) - 50.0) * 0.006);
      vSeaTint = vec3(k * (1.0 - max(0.0, -n1) * 0.12), k, k * (1.0 - max(0.0, -n1) * 0.05));
    }`,
    fragPars: 'varying vec3 vSeaTint;',
    fragColor: 'diffuseColor.rgb *= vSeaTint;',
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'seabed';
  world.add(mesh);
  return { mesh, map, normalMap };
}

/* ---------------- rocks ---------------- */
function rockGeometry(seed, detail = 3) {
  const S = new Simplex(seed);
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const rr = new Float32Array(p.count);
  const v = new THREE.Vector3();
  const stretch = new THREE.Vector3(1 + S.noise2(1, 2) * 0.35, 0.62 + S.noise2(3, 4) * 0.2, 1 + S.noise2(5, 6) * 0.35);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const wx = v.x + S.noise3(v.x * 0.8, v.y * 0.8, v.z * 0.8) * 0.4;
    const n = S.fbm3(wx * 1.2, v.y * 1.2, v.z * 1.2, 4);
    const ridge = 1 - Math.abs(S.noise3(wx * 2.1 + 7, v.y * 2.1, v.z * 2.1));
    let r = 1 + n * 0.42 + ridge * ridge * 0.16 + S.noise3(v.x * 7, v.y * 7, v.z * 7) * 0.03;
    v.multiplyScalar(r).multiply(stretch);
    // ledges / strata
    const ty = Math.round(v.y * 5) / 5;
    v.y += (ty - v.y) * 0.35;
    if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.3;
    p.setXYZ(i, v.x, v.y, v.z);
    rr[i] = r;
  }
  g.computeVertexNormals();
  for (let i = 0; i < p.count; i++) {
    const cav = Math.min(1, Math.max(0, (rr[i] - 0.7) / 0.7));
    const ao = 0.5 + cav * 0.5;
    col[i * 3] = ao; col[i * 3 + 1] = ao; col[i * 3 + 2] = ao;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function rockMaterial() {
  return stoneMaterial({ tone: [0.46, 0.43, 0.38] });
}

/**
 * Scatter rocks. `spots` are [x, z, scale, sink?]. Returns instanced meshes + colliders.
 */
export function buildRocks(world, spots, seedBase = 1) {
  const variants = [rockGeometry(seedBase * 11 + 1), rockGeometry(seedBase * 11 + 2), rockGeometry(seedBase * 11 + 3)];
  const mat = rockMaterial();
  const buckets = variants.map(() => []);
  const rnd = mulberry32(seedBase * 97);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (const [x, z, sc, sink = 0.25] of spots) {
    const vi = Math.floor(rnd() * variants.length);
    e.set((rnd() - 0.5) * 0.3, rnd() * TAU, (rnd() - 0.5) * 0.3);
    q.setFromEuler(e);
    const sy = sc * (0.6 + rnd() * 0.5);
    s.set(sc * (0.9 + rnd() * 0.3), sy, sc * (0.9 + rnd() * 0.3));
    p.set(x, groundHeight(x, z) - sink * sy, z);
    m.compose(p, q, s);
    buckets[vi].push(m.clone());
    if (sc > 0.5) world.addCircle(x, z, sc * 0.95, { yMax: p.y + sy * 1.0 });
  }
  const meshes = [];
  buckets.forEach((list, i) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(variants[i], mat, list.length);
    list.forEach((mm, j) => im.setMatrixAt(j, mm));
    im.castShadow = true; im.receiveShadow = true;
    im.computeBoundingSphere();
    world.add(im);
    meshes.push(im);
  });
  return meshes;
}

/* ---------------- pebbles & shells near the gate ---------------- */
export function buildPebbles(world, count = 420, seed = 5) {
  const rnd = mulberry32(seed);
  let g = new THREE.IcosahedronGeometry(1, 1);
  g = ni(g);
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 }));
  const im = new THREE.InstancedMesh(g, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  let n = 0;
  while (n < count) {
    const a = rnd() * TAU, r = 1.5 + Math.pow(rnd(), 1.4) * 22;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 6;
    if (keepClear(x, z, -0.6) && !(Math.abs(x) < 1.6 && z > -2.5 && z < 0.5)) continue;
    const sc = 0.012 + Math.pow(rnd(), 4) * 0.07;
    e.set(rnd() * TAU, rnd() * TAU, rnd() * TAU); q.setFromEuler(e);
    s.set(sc * (1 + rnd()), sc * (0.45 + rnd() * 0.4), sc * (1 + rnd() * 0.6));
    p.set(x, groundHeight(x, z) - s.y * 0.25, z);
    m.compose(p, q, s);
    im.setMatrixAt(n, m);
    const t = rnd();
    if (t < 0.25) c.setRGB(0.62, 0.58, 0.5); else if (t < 0.6) c.setRGB(0.22, 0.21, 0.2); else if (t < 0.72) c.setRGB(0.55, 0.36, 0.32); else c.setRGB(0.4, 0.38, 0.34);
    im.setColorAt(n, c);
    n++;
  }
  im.receiveShadow = true;
  im.computeBoundingSphere();
  world.add(im);
  return im;
}

/* ---------------- seagrass meadows ---------------- */
const SWAY_PARS = /* glsl */`
  uniform vec3 uCurrent;
`;
// sway in world space: displacement grows with height^2
const SWAY_BEGIN = /* glsl */`
  {
    float hh = clamp(position.y / 0.9, 0.0, 1.5);
    #ifdef USE_INSTANCING
      vec3 ip = instanceMatrix[3].xyz;
      mat3 im3 = mat3(instanceMatrix);
      vec3 dirL = normalize(transpose(im3) * uCurrent);
      vec3 sideL = normalize(transpose(im3) * vec3(-uCurrent.z, 0.0, uCurrent.x));
    #else
      vec3 ip = vec3(0.0); vec3 dirL = uCurrent; vec3 sideL = vec3(-uCurrent.z, 0.0, uCurrent.x);
    #endif
    float ph = uTime * 1.25 - dot(ip.xz, uCurrent.xz) * 0.55 + ip.x * 0.13;
    float sway = (0.55 + 0.45 * sin(ph)) * 0.75 + 0.12 * sin(uTime * 3.1 + ip.z * 3.0);
    transformed += dirL * sway * hh * hh * 0.35 + sideL * sin(uTime * 2.3 + ip.x * 5.0) * hh * hh * 0.06;
    transformed.y -= sway * hh * hh * 0.08;
  }
`;
export const CURRENT = new THREE.Vector3(0.85, 0, 0.52).normalize();

export function buildSeagrass(world, { patches, seed = 3, perPatch = 420 } = {}) {
  const rnd = mulberry32(seed);
  // a single blade: 4 segments, tapering, slightly curved
  const segs = 4;
  const bp = [], bi = [], bn = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, w = 0.02 * (1 - t * 0.55);
    const bend = t * t * 0.08;
    bp.push(-w, t * 0.9, bend, w, t * 0.9, bend);
    bn.push(0, 0, 1, 0, 0, 1);
    if (i < segs) { const a = i * 2; bi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute(bn, 3));
  blade.setIndex(bi);
  const mats = [];
  for (const [cx, cz, rad, dens = 1] of patches) {
    const n = Math.floor(perPatch * dens * (rad / 3) ** 1.2);
    for (let k = 0; k < n; k++) {
      const a = rnd() * TAU, r = rad * Math.sqrt(rnd());
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (keepClear(x, z, 0.1)) continue;
      const edge = 1 - r / rad;
      const h = (0.35 + rnd() * 0.75) * (0.55 + edge * 0.6);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, groundHeight(x, z) - 0.02, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.25, rnd() * TAU, (rnd() - 0.5) * 0.25)),
        new THREE.Vector3(1 + rnd() * 0.8, h, 1),
      );
      mats.push(m);
    }
  }
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0, side: THREE.DoubleSide }), {
    vertexPars: SWAY_PARS + 'varying float vH;',
    vertexBegin: SWAY_BEGIN + 'vH = position.y / 0.9;',
    fragPars: 'varying float vH;',
    fragColor: "diffuseColor.rgb *= mix(vec3(0.16, 0.22, 0.07), vec3(0.5, 0.56, 0.22), vH) * mix(vec3(1.0), vec3(1.25, 0.95, 0.6), smoothstep(0.75, 1.0, vH));",
    fragEmissive: 'totalEmissiveRadiance += diffuseColor.rgb * 0.35 * pow(max(dot(normalize(vDeepWP - cameraPosition), uSunDir), 0.0), 2.0);',
    uniforms: { uCurrent: { value: CURRENT } },
    causticScale: 0.7,
  });
  mat.vertexColors = false;
  // per-instance tint via instanceColor
  const im = new THREE.InstancedMesh(blade, mat, mats.length);
  const c = new THREE.Color();
  mats.forEach((m, i) => { im.setMatrixAt(i, m); c.setHSL(0.16 + rnd() * 0.1, 0.4 + rnd() * 0.2, 0.35 + rnd() * 0.3); im.setColorAt(i, c); });
  im.receiveShadow = false; im.castShadow = false;
  im.computeBoundingSphere();
  // vColor is defined by instanceColor (USE_INSTANCING_COLOR -> USE_COLOR)
  world.add(im);
  return im;
}

export { SWAY_PARS, SWAY_BEGIN };
