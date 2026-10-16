import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Simplex, mulberry32 } from '../../core/noise.js';
import { canvas, toTexture } from '../../cab/textures.js';
import { patchUnderwater, animatedDepthMaterial } from './env.js';
import { CURRENT } from './seabed.js';

const TAU = Math.PI * 2;
const _up = new THREE.Vector3(0, 1, 0);

function colorize(g, fn) {
  const p = g.attributes.position;
  const c = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const [r, gg, b] = fn(v, i);
    c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function strip(g) { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color' && k !== 'aT' && k !== 'aSeed') g.deleteAttribute(k); return g; }

/** Tapered cylinder between two points. */
function branch(a, b, r0, r1, radial = 5) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, true);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(_up, new THREE.Vector3().subVectors(b, a).normalize());
  g.applyQuaternion(q); g.translate(a.x, a.y, a.z);
  return g;
}

/* ---------------- branching (staghorn) coral ---------------- */
function staghorn(seed, { tint = [0.75, 0.55, 0.5], tip = [0.95, 0.9, 0.82] } = {}) {
  const rnd = mulberry32(seed);
  const parts = [];
  const grow = (a, dir, len, r, depth) => {
    const b = a.clone().addScaledVector(dir, len);
    parts.push({ g: branch(a, b, r, r * 0.72), d0: depth, d1: depth + 1 });
    // rounded tip
    if (depth >= 3 || len < 0.06) {
      const s = new THREE.SphereGeometry(r * 0.72, 5, 3); s.translate(b.x, b.y, b.z);
      parts.push({ g: s, d0: depth + 1, d1: depth + 1 });
      return;
    }
    const n = depth === 0 ? 4 + Math.floor(rnd() * 2) : 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      const nd = dir.clone().add(new THREE.Vector3((rnd() - 0.5) * 1.3, rnd() * 0.5 + 0.15, (rnd() - 0.5) * 1.3)).normalize();
      grow(b, nd, len * (0.7 + rnd() * 0.25), r * 0.8, depth + 1);
    }
  };
  grow(new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(0, 1, 0), 0.2, 0.085, 0);
  const geos = parts.map(({ g, d0 }) => {
    strip(g);
    const k = Math.min(1, d0 / 4);
    return colorize(g, () => [tint[0] + (tip[0] - tint[0]) * k * k, tint[1] + (tip[1] - tint[1]) * k * k, tint[2] + (tip[2] - tint[2]) * k * k]);
  });
  return mergeGeometries(geos);
}

/* ---------------- brain coral ---------------- */
function brainCoral(seed) {
  const S = new Simplex(seed);
  const g = new THREE.SphereGeometry(1, 56, 28, 0, TAU, 0, Math.PI * 0.55);
  strip(g);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const hs = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = S.noise3(v.x * 2.2, v.y * 2.2, v.z * 2.2) + 0.4 * S.noise3(v.x * 5, v.y * 5, v.z * 5);
    const ridge = Math.abs(Math.sin(n * 9));
    const h = Math.pow(ridge, 0.6);
    hs[i] = h;
    v.multiplyScalar(1 + h * 0.045);
    v.y = v.y * 0.75 - 0.15;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return colorize(g, (vv, i) => { const h = hs[i]; return [0.42 + h * 0.3, 0.42 + h * 0.25, 0.22 + h * 0.12]; });
}

/* ---------------- table coral ---------------- */
function tableCoral(seed) {
  const S = new Simplex(seed);
  // ring segments for curl
  const g = new THREE.RingGeometry(0.05, 1, 40, 6);
  g.rotateX(-Math.PI / 2);
  strip(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), a = Math.atan2(z, x);
    const edge = 1 + S.noise2(Math.cos(a) * 1.5, Math.sin(a) * 1.5) * 0.18;
    const rr = r * edge;
    p.setXYZ(i, Math.cos(a) * rr, 0.6 + rr * rr * 0.12 + S.noise2(x * 3, z * 3) * 0.02, Math.sin(a) * rr);
  }
  g.computeVertexNormals();
  const top = g.clone();
  const bot = g.clone(); bot.translate(0, -0.04, 0);
  const bi = bot.index.array; for (let i = 0; i < bi.length; i += 3) { const t = bi[i]; bi[i] = bi[i + 1]; bi[i + 1] = t; }
  bot.computeVertexNormals();
  const stem = branch(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0, 0.6, 0), 0.12, 0.08, 7); strip(stem);
  const all = [top, bot, stem].map((gg) => colorize(gg, (v) => { const r = Math.hypot(v.x, v.z); return [0.5 + r * 0.25, 0.48 + r * 0.18, 0.35 + r * 0.1]; }));
  return mergeGeometries(all);
}

/* ---------------- sponges ---------------- */
function barrelSponge(seed) {
  const S = new Simplex(seed);
  const pts = [];
  const H = 1;
  // outside going up, lip, inside going down
  for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(0.35 + Math.sin(t * Math.PI * 0.85) * 0.28 + t * 0.12, t * H)); }
  pts.push(new THREE.Vector2(0.72, H + 0.03));
  for (let i = 10; i >= 2; i--) { const t = i / 10; pts.push(new THREE.Vector2(0.27 + Math.sin(t * Math.PI * 0.85) * 0.22 + t * 0.1, t * H - 0.02)); }
  const g = new THREE.LatheGeometry(pts, 36);
  strip(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x);
    const ridge = 1 + Math.pow(Math.abs(Math.sin(a * 9)), 3) * 0.05 + S.noise3(x * 3, y * 3, z * 3) * 0.04;
    p.setXYZ(i, x * ridge, y, z * ridge);
  }
  g.computeVertexNormals();
  return colorize(g, (v) => [0.55 + v.y * 0.1, 0.32 + v.y * 0.05, 0.25]);
}

function tubeCluster(seed) {
  const rnd = mulberry32(seed);
  const geos = [];
  const n = 3 + Math.floor(rnd() * 4);
  for (let k = 0; k < n; k++) {
    const h = 0.5 + rnd() * 0.9, r = 0.05 + rnd() * 0.04;
    const pts = [new THREE.Vector2(r * 0.8, 0), new THREE.Vector2(r, h * 0.5), new THREE.Vector2(r * 1.15, h), new THREE.Vector2(r * 0.8, h - 0.01), new THREE.Vector2(r * 0.75, h * 0.6)];
    const g = new THREE.LatheGeometry(pts, 10);
    strip(g);
    const ang = rnd() * TAU, off = rnd() * 0.12;
    g.rotateZ((rnd() - 0.5) * 0.35); g.rotateX((rnd() - 0.5) * 0.35);
    g.translate(Math.cos(ang) * off, 0, Math.sin(ang) * off);
    geos.push(colorize(g, (v) => { const t = v.y; return [0.8 + t * 0.1, 0.62 + t * 0.15, 0.2]; }));
  }
  return mergeGeometries(geos);
}

/* ---------------- sea fan texture ---------------- */
function seaFanTexture() {
  const W = 512, H = 512;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  const rnd = mulberry32(42);
  x.clearRect(0, 0, W, H);
  x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  // collect segments per depth, then stroke each depth in one path (fast on any canvas backend)
  const levels = [];
  const pts = [];
  const grow = (px, py, ang, len, d) => {
    if (d > 8 || len < 4) return;
    let cx = px, cy = py;
    const seg = [[cx, cy]];
    for (let i = 0; i < 6; i++) { ang += (rnd() - 0.5) * 0.25; cx += Math.cos(ang) * len / 6; cy += Math.sin(ang) * len / 6; seg.push([cx, cy]); pts.push([cx, cy]); }
    (levels[d] = levels[d] || []).push(seg);
    for (let i = 0; i < 2; i++) grow(cx, cy, ang + (i === 0 ? -1 : 1) * (0.25 + rnd() * 0.35), len * (0.72 + rnd() * 0.12), d + 1);
  };
  grow(W / 2, H - 4, -Math.PI / 2, 110, 0);
  levels.forEach((segs, d) => {
    x.lineWidth = Math.max(1.3, 9 * Math.pow(0.7, d));
    x.beginPath();
    for (const seg of segs) { x.moveTo(seg[0][0], seg[0][1]); for (let i = 1; i < seg.length; i++) x.lineTo(seg[i][0], seg[i][1]); }
    x.stroke();
  });
  // fine cross-links (the lattice of a gorgonian)
  x.lineWidth = 1.2;
  x.beginPath();
  for (let k = 0; k < 1600; k++) {
    const [px, py] = pts[Math.floor(rnd() * pts.length)];
    const a = rnd() * TAU, l = 5 + rnd() * 11;
    x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l);
  }
  x.stroke();
  return toTexture(c, { srgb: false });
}

/* ---------------- anemone ---------------- */
function anemoneGeometry(seed, tentacles = 90) {
  const rnd = mulberry32(seed);
  const geos = [];
  // short column flaring into an oral disc
  const prof = [new THREE.Vector2(0.0, 0.0), new THREE.Vector2(0.13, 0.0), new THREE.Vector2(0.12, 0.05), new THREE.Vector2(0.15, 0.09), new THREE.Vector2(0.2, 0.11), new THREE.Vector2(0.0, 0.115)];
  const col = new THREE.LatheGeometry(prof, 18); strip(col);
  col.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(col.attributes.position.count).fill(0.15), 1));
  col.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(col.attributes.position.count).fill(0), 1));
  geos.push(col);
  for (let i = 0; i < tentacles; i++) {
    const ring = Math.sqrt(rnd());
    const a = rnd() * TAU, r = 0.03 + ring * 0.16;
    const len = 0.16 + rnd() * 0.2;
    const base = new THREE.Vector3(Math.cos(a) * r, 0.105, Math.sin(a) * r);
    const out = new THREE.Vector3(Math.cos(a) * (0.35 + ring * 1.1), 1, Math.sin(a) * (0.35 + ring * 1.1)).normalize();
    const g = new THREE.CylinderGeometry(0.004, 0.01, len, 3, 3, true);
    g.translate(0, len / 2, 0);
    const p = g.attributes.position;
    const aT = new Float32Array(p.count);
    for (let k = 0; k < p.count; k++) aT[k] = p.getY(k) / len;
    // gentle outward curl
    for (let k = 0; k < p.count; k++) { const t = aT[k]; p.setZ(k, p.getZ(k) + t * t * 0.05); }
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, out));
    g.rotateY(0);
    g.translate(base.x, base.y, base.z);
    strip(g);
    g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(p.count).fill(rnd() * 10), 1));
    geos.push(g);
  }
  return mergeGeometries(geos);
}

const TENTACLE_PARS = /* glsl */`
  attribute float aT; attribute float aSeed;
  uniform vec3 uCurrent;
  varying float vT;
`;
const TENTACLE_BEGIN = /* glsl */`
  {
    float t2 = aT * aT;
    #ifdef USE_INSTANCING
      vec3 ip = instanceMatrix[3].xyz;
      vec3 dirL = normalize(transpose(mat3(instanceMatrix)) * uCurrent);
    #else
      vec3 ip = vec3(0.0); vec3 dirL = uCurrent;
    #endif
    float ph = uTime * 1.1 - dot(ip.xz, uCurrent.xz) * 0.55;
    float s = 0.55 + 0.45 * sin(ph);
    transformed += dirL * s * t2 * 0.09;
    transformed += vec3(sin(uTime * 2.2 + aSeed), 0.0, cos(uTime * 1.9 + aSeed * 1.3)) * t2 * 0.025;
    vT = aT;
  }
`;

/* ---------------- starfish ---------------- */
function starfishGeometry(seed) {
  const S = new Simplex(seed);
  const shape = new THREE.Shape();
  const arms = 5, R = 1, r = 0.32;
  const N = 60;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * TAU;
    const k = Math.pow(Math.abs(Math.cos(a * arms / 2)), 1.8);
    const rr = r + (R - r) * k;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 2, curveSegments: 2 });
  g.rotateX(-Math.PI / 2);
  strip(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rr = Math.hypot(x, z);
    p.setY(i, y * (1.15 - rr * 0.7) + Math.max(0, y) * S.noise2(x * 9, z * 9) * 0.05);
  }
  g.computeVertexNormals();
  return colorize(g, (v) => { const n = S.noise2(v.x * 12, v.z * 12); return [0.85 + n * 0.1, 0.34 + n * 0.08, 0.16]; });
}

/* ---------------- urchin ---------------- */
function urchinGeometry(seed) {
  const rnd = mulberry32(seed);
  const geos = [];
  const body = new THREE.SphereGeometry(0.06, 10, 7); body.scale(1, 0.75, 1); strip(body);
  geos.push(colorize(body, () => [0.12, 0.05, 0.1]));
  for (let i = 0; i < 70; i++) {
    const u = rnd() * 2 - 1, a = rnd() * TAU, s = Math.sqrt(1 - u * u);
    const d = new THREE.Vector3(Math.cos(a) * s, Math.abs(u) * 0.9 + 0.1, Math.sin(a) * s).normalize();
    const len = 0.1 + rnd() * 0.12;
    const g = new THREE.ConeGeometry(0.004, len, 3, 1, true);
    g.translate(0, len / 2 + 0.03, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, d));
    strip(g);
    geos.push(colorize(g, () => [0.09, 0.03, 0.1]));
  }
  return mergeGeometries(geos);
}

/* ---------------- placement helpers ---------------- */
function instanced(world, geo, mat, list, { cast = false, receive = true, depth = null } = {}) {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  list.forEach((it, i) => {
    q.setFromEuler(new THREE.Euler(it.rx || 0, it.ry || 0, it.rz || 0));
    m.compose(it.p, q, typeof it.s === 'number' ? new THREE.Vector3(it.s, it.s, it.s) : it.s);
    im.setMatrixAt(i, m);
    if (it.c) im.setColorAt(i, c.setRGB(it.c[0], it.c[1], it.c[2]));
  });
  im.castShadow = cast; im.receiveShadow = receive;
  if (depth) im.customDepthMaterial = depth;
  im.computeBoundingSphere();
  world.add(im);
  return im;
}

/**
 * Build all reef life. `sites` = arrays of placements prepared by the floor:
 * { staghorn:[{p,s,ry,c}], brain:[], table:[], barrel:[], tubes:[], fans:[], anemones:[], stars:[], urchins:[] }
 */
export function buildReef(world, sites, T = () => {}) {
  const out = {};
  const coralMat = patchUnderwater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }));
  // staghorn: three variants
  const stag = [staghorn(5, { tint: [0.72, 0.36, 0.3], tip: [0.98, 0.8, 0.7] }), staghorn(9, { tint: [0.48, 0.26, 0.52], tip: [0.85, 0.7, 0.95] }), staghorn(13, { tint: [0.68, 0.55, 0.3], tip: [0.95, 0.9, 0.62] })];
  stag.forEach((g, i) => instanced(world, g, coralMat, sites.staghorn.filter((_, k) => k % 3 === i), { cast: true }));
  T('reef:stag');
  const brainG = [brainCoral(3), brainCoral(17)];
  brainG.forEach((g, i) => instanced(world, g, coralMat, sites.brain.filter((_, k) => k % 2 === i), { cast: true }));
  T('reef:brain');
  instanced(world, tableCoral(21), coralMat, sites.table, { cast: true });
  T('reef:table');
  const spongeMat = patchUnderwater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide }));
  instanced(world, barrelSponge(4), spongeMat, sites.barrel, { cast: true });
  T('reef:barrel');
  const tubes = [tubeCluster(7), tubeCluster(8)];
  tubes.forEach((g, i) => instanced(world, g, spongeMat, sites.tubes.filter((_, k) => k % 2 === i), { cast: false }));

  T('reef:tubes');
  // sea fans: alpha-tested lattice, gently swaying
  const fanTex = seaFanTexture();
  T('reef:fantex');
  const fanGeo = new THREE.PlaneGeometry(1, 1, 4, 4); fanGeo.translate(0, 0.5, 0);
  const FAN_PARS = 'uniform vec3 uCurrent;';
  const FAN_BEGIN = `{
    float hh = position.y;
    #ifdef USE_INSTANCING
      vec3 ip = instanceMatrix[3].xyz;
    #else
      vec3 ip = vec3(0.0);
    #endif
    float s = sin(uTime * 0.9 - dot(ip.xz, uCurrent.xz) * 0.5 + ip.x);
    transformed.z += s * hh * hh * 0.12;
    transformed.x += sin(uTime * 1.3 + ip.z) * hh * hh * 0.03;
  }`;
  const fanMat = patchUnderwater(new THREE.MeshStandardMaterial({ alphaMap: fanTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 }), {
    vertexPars: FAN_PARS, vertexBegin: FAN_BEGIN, uniforms: { uCurrent: { value: CURRENT } },
    fragEmissive: 'totalEmissiveRadiance += diffuseColor.rgb * 0.25 * pow(max(dot(normalize(vDeepWP - cameraPosition), uSunDir), 0.0), 2.0);',
  });
  const fanDepth = animatedDepthMaterial({ vertexPars: FAN_PARS, vertexBegin: FAN_BEGIN, uniforms: { uCurrent: { value: CURRENT } }, alphaMap: fanTex, alphaTest: 0.5 });
  out.fans = instanced(world, fanGeo, fanMat, sites.fans, { cast: true, depth: fanDepth });

  T('reef:fans');
  // anemones
  const anemMat = patchUnderwater(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0 }), {
    vertexPars: TENTACLE_PARS, vertexBegin: TENTACLE_BEGIN,
    fragPars: 'varying float vT;',
    fragColor: 'diffuseColor.rgb *= mix(vec3(0.45), vec3(1.2), vT);',
    fragEmissive: 'totalEmissiveRadiance += vColor.rgb * smoothstep(0.75, 1.0, vT) * 0.55;',
    uniforms: { uCurrent: { value: CURRENT } },
  });
  instanced(world, anemoneGeometry(1, 72), anemMat, sites.anemones.filter((_, k) => k % 2 === 0));
  instanced(world, anemoneGeometry(2, 88), anemMat, sites.anemones.filter((_, k) => k % 2 === 1));

  T('reef:anem');
  const bodyMat = patchUnderwater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 }));
  instanced(world, starfishGeometry(6), bodyMat, sites.stars, { cast: false });
  instanced(world, urchinGeometry(8), bodyMat, sites.urchins, { cast: false });
  T('reef:stars');
  return out;
}
