import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, Simplex } from '../../core/noise.js';
import { patchUnderwater, animatedDepthMaterial, SURFACE_Y } from './env.js';
import { CURRENT } from './seabed.js';
import { groundHeight } from './layout.js';

const TAU = Math.PI * 2;

/**
 * One giant-kelp plant in local space: a stipe rising H metres (bending over into a surface canopy
 * when tall enough) with alternating ruffled blades. Attributes: aH (height fraction 0..1 along the
 * stipe), aB (0 at blade root -> 1 at tip, 0 for the stipe), aS (seed).
 */
function stipe(geos, rnd, S, H, ox, oz, phase) {
  const canopy = H > SURFACE_Y - 4.5;
  const pts = [];
  const N = 36;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let x = ox * (0.4 + t * 0.6) + S.noise2(t * 2 + phase, 1) * 0.7 * t, z = oz * (0.4 + t * 0.6) + S.noise2(t * 2 + phase, 5) * 0.7 * t, y = t * H;
    if (canopy) {
      const top = SURFACE_Y - 1.0;
      if (y > top - 2.5) {
        const over = y - (top - 2.5);
        const k = Math.min(1, over / 3.5);
        y = top - 2.5 + over * (1 - k * 0.85);
        x += over * k * 0.95;
      }
    }
    pts.push(new THREE.Vector3(x, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const len = curve.getLength();
  const tube = new THREE.TubeGeometry(curve, 28, 0.022, 3, false);
  {
    const p = tube.attributes.position;
    const aH = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) aH[i] = Math.floor(i / 4) / 28;
    tube.deleteAttribute('uv');
    tube.setAttribute('aH', new THREE.BufferAttribute(aH, 1));
    tube.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(p.count), 1));
    tube.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(p.count), 1));
    geos.push(tube);
  }
  const spacing = 0.5;
  const nb = Math.floor(len / spacing);
  const tmpP = new THREE.Vector3();
  for (let b = 2; b < nb; b++) {
    const u = (b * spacing + rnd() * 0.12) / len;
    if (u > 0.995) break;
    curve.getPointAt(u, tmpP);
    const side = b % 2 ? 1 : -1;
    const ang = rnd() * 0.9 + (side > 0 ? 0 : Math.PI) + u * 3.0 + phase;
    const bl = (0.75 + rnd() * 0.55) * (1 - u * 0.25), bw = 0.1 + rnd() * 0.09;
    const SL = 4, SW = 1;
    const pos = [], idx = [], aB = [];
    for (let i = 0; i <= SL; i++) {
      const t = i / SL;
      const w = bw * Math.pow(Math.sin(Math.min(1, t * 1.1 + 0.02) * Math.PI), 0.8) + 0.008;
      for (let j = 0; j <= SW; j++) {
        const sx = j / SW - 0.5;
        const ruffle = Math.sin(t * 19 + b + sx * 3.0) * 0.025;
        pos.push(t * bl, -t * t * bl * 0.3 + ruffle, sx * 2 * w + Math.sin(t * 6 + b) * 0.02);
        aB.push(t);
      }
    }
    for (let i = 0; i < SL; i++) for (let j = 0; j < SW; j++) {
      const a = i * (SW + 1) + j, c = a + SW + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.rotateZ(0.6 + rnd() * 0.45);
    g.rotateY(ang);
    g.translate(tmpP.x, tmpP.y, tmpP.z);
    g.computeVertexNormals();
    const n = g.attributes.position.count;
    g.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(n).fill(u * H / 23), 1));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 1));
    g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(n).fill(rnd() * 10), 1));
    geos.push(g);
  }
}

/** A giant-kelp plant: two or three stipes from one holdfast. */
function kelpGeometry(seed, H) {
  const rnd = mulberry32(seed);
  const S = new Simplex(seed);
  const geos = [];
  const n = H > 18 ? 2 : 3;
  for (let k = 0; k < n; k++) {
    const a = rnd() * TAU;
    stipe(geos, rnd, S, H * (k === 0 ? 1 : 0.6 + rnd() * 0.3), Math.cos(a) * 0.5, Math.sin(a) * 0.5, k * 3.1);
  }
  const hold = new THREE.SphereGeometry(0.3, 8, 5);
  hold.scale(1, 0.4, 1);
  hold.deleteAttribute('uv');
  const hn = hold.attributes.position.count;
  hold.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(hn), 1));
  hold.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(hn), 1));
  hold.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(hn), 1));
  geos.push(hold);
  const merged = mergeGeometries(geos);
  merged.userData.height = H;
  return merged;
}

const KELP_PARS = /* glsl */`
  attribute float aH; attribute float aB; attribute float aS;
  uniform vec3 uCurrent;
  varying float vB; varying float vHk;
`;
const KELP_BEGIN = /* glsl */`
  {
    #ifdef USE_INSTANCING
      vec3 ip = instanceMatrix[3].xyz;
      mat3 im3 = mat3(instanceMatrix);
      vec3 dirL = normalize(transpose(im3) * uCurrent);
      vec3 sideL = normalize(transpose(im3) * vec3(-uCurrent.z, 0.0, uCurrent.x));
    #else
      vec3 ip = vec3(0.0); vec3 dirL = uCurrent; vec3 sideL = vec3(-uCurrent.z, 0.0, uCurrent.x);
    #endif
    float h = aH;
    float ph = uTime * 0.42 - dot(ip.xz, uCurrent.xz) * 0.12 - h * 1.6 + ip.x * 0.05;
    float bend = pow(h, 1.35);
    float s = (0.6 + 0.4 * sin(ph)) * 2.4 + sin(uTime * 0.9 + ip.z * 0.3 - h * 3.0) * 0.35;
    vec3 off = dirL * s * bend + sideL * sin(uTime * 0.31 + ip.x * 0.2 - h * 2.2) * 0.9 * bend;
    off.y -= s * bend * 0.12;
    // blade flutter
    float fl = sin(uTime * 2.4 + aS * 3.0 + h * 9.0) * aB * aB;
    off += (dirL * 0.12 + vec3(0.0, 0.1, 0.0)) * fl + dirL * aB * aB * 0.18 * (0.6 + 0.4 * sin(ph));
    transformed += off;
    vB = aB; vHk = aH;
  }
`;

/** Instanced kelp forest. spots: [x, z, scale]. */
export function buildKelp(world, spots, { seed = 1 } = {}) {
  const rnd = mulberry32(seed);
  const variants = [kelpGeometry(seed * 3 + 1, 23.5), kelpGeometry(seed * 3 + 2, 19), kelpGeometry(seed * 3 + 3, 14.5), kelpGeometry(seed * 3 + 4, 22.5)];
  const uniforms = { uCurrent: { value: CURRENT } };
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0, side: THREE.DoubleSide }), {
    vertexPars: KELP_PARS, vertexBegin: KELP_BEGIN, uniforms,
    fragPars: 'varying float vB; varying float vHk;',
    fragColor: 'diffuseColor.rgb *= mix(vec3(0.26, 0.2, 0.07), vec3(0.5, 0.42, 0.14), vB) * (0.75 + 0.35 * vHk) * mix(vec3(1.0), vec3(0.78, 0.66, 0.42), step(vB, 0.0001));',
    fragEmissive: 'totalEmissiveRadiance += vec3(0.55, 0.5, 0.16) * (0.15 + 0.85 * vB) * 0.55 * pow(max(dot(normalize(vDeepWP - cameraPosition), uSunDir), 0.0), 2.5) * (0.4 + 0.6 * vHk);',
    causticScale: 0.8,
  });
  const depth = animatedDepthMaterial({ vertexPars: KELP_PARS, vertexBegin: KELP_BEGIN, uniforms });
  const buckets = variants.map(() => []);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  for (const [x, z, sc = 1] of spots) {
    const vi = Math.floor(rnd() * variants.length);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * TAU);
    const h = variants[vi].userData.height;
    // never poke through the surface
    const gy = groundHeight(x, z);
    const sy = Math.min(sc * (0.9 + rnd() * 0.2), (SURFACE_Y - 0.6 - gy) / h);
    s.set(sc, sy, sc);
    p.set(x, gy - 0.05, z);
    m.compose(p, q, s);
    buckets[vi].push(m.clone());
  }
  const meshes = [];
  buckets.forEach((list, i) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(variants[i], mat, list.length);
    list.forEach((mm, j) => im.setMatrixAt(j, mm));
    im.castShadow = true; im.receiveShadow = true;
    im.customDepthMaterial = depth;
    im.frustumCulled = false;
    world.add(im);
    meshes.push(im);
  });
  return meshes;
}
