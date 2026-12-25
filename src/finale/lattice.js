import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/noise.js';
import { canvas, toTexture } from '../cab/textures.js';
import { clipShader } from '../floors/common.js';

/**
 * The impossible building: a self-similar lattice of elevator shafts with cabs riding in
 * every direction and landings whose doors stand open onto the other floors. One unit of the
 * lattice surrounds an (unfolded) cab; each unit sits on the floor of a cab K times larger, forever.
 */
export const K = 60; // self-similarity factor between levels

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0);

/** Merge a group's meshes into one mesh per material (positions baked relative to `root`). */
export function bakeGroup(root, { skip = () => false } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible || skip(o)) return;
    let vis = true; let p = o; while (p && p !== root) { if (!p.visible) vis = false; p = p.parent; }
    if (!vis) return;
    const mat = o.material;
    if (Array.isArray(mat) || mat.transparent || (mat.visible === false)) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); // eslint-disable-line
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.morphAttributes = {};
    g.applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld));
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(g);
  });
  const out = new THREE.Group();
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.frustumCulled = false;
    out.add(mesh);
  }
  return out;
}

function cabExteriorTexture() {
  const c = canvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#1b1c1f'; x.fillRect(0, 0, 256, 256);
  // panel seams + rivets
  x.strokeStyle = 'rgba(255,255,255,0.06)'; x.lineWidth = 2;
  for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, 256); x.stroke(); }
  x.beginPath(); x.moveTo(0, 128); x.lineTo(256, 128); x.stroke();
  return toTexture(c);
}

function cabGlowTexture() {
  // emissive mask for the cab ends: an open door onto a lit interior, seen from the shaft
  const c = canvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
  const L = 74, R = 182, T = 46;
  const g = x.createLinearGradient(0, T, 0, 256);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.12, '#e6e6e6'); g.addColorStop(0.7, '#9a9a9a'); g.addColorStop(1, '#4a4a4a');
  x.fillStyle = g; x.fillRect(L, T, R - L, 256 - T);
  // back wall: two panel seams, the handrail, a darker floor
  x.fillStyle = 'rgba(0,0,0,0.42)';
  x.fillRect(L + 35, T + 14, 3, 256 - T); x.fillRect(R - 38, T + 14, 3, 256 - T);
  x.fillRect(L + 6, 150, R - L - 12, 5);
  x.fillStyle = 'rgba(0,0,0,0.55)'; x.fillRect(L, 232, R - L, 24);
  // door leaves parked in the pockets, frame reveal
  x.fillStyle = '#000'; x.fillRect(L, T, 9, 256 - T); x.fillRect(R - 9, T, 9, 256 - T);
  x.fillStyle = 'rgba(255,255,255,0.16)'; x.fillRect(L - 6, T - 6, R - L + 12, 3);
  // hall indicator above the door
  x.fillStyle = '#fff'; x.fillRect(108, 16, 40, 13);
  x.fillStyle = '#000'; x.fillRect(126, 16, 4, 13);
  return toTexture(c, { srgb: false });
}

/* ---------- light: every girder is lit by the lamp or doorway nearest to it and by the cabs in its shaft ---------- */

const LIT_VERTEX_PARS = /* glsl */`
  attribute vec4 aLamp; attribute vec3 aLampC; attribute vec2 aCabs;
  uniform sampler2D uCabTex;
  varying vec3 vAt, vLampC; varying vec4 vLamp; varying vec3 vCab, vCabC;`;
const LIT_VERTEX = /* glsl */`
  vAt = (instanceMatrix * vec4(transformed, 1.0)).xyz; vLamp = aLamp; vLampC = aLampC;
  vCab = vCabC = vec3(0.0);
  if (aCabs.x >= 0.0) {
    vec3 mid = (instanceMatrix * vec4(0.0, 0.5, 0.0, 1.0)).xyz;
    vec3 a = texelFetch(uCabTex, ivec2(int(aCabs.x), 0), 0).xyz, b = texelFetch(uCabTex, ivec2(int(aCabs.y), 0), 0).xyz;
    bool first = distance(a, mid) < distance(b, mid);
    vCab = first ? a : b;
    vCabC = texelFetch(uCabTex, ivec2(int(first ? aCabs.x : aCabs.y), 1), 0).rgb;
  }`;
const LIT_FRAGMENT_PARS = /* glsl */`
  varying vec3 vAt, vLampC; varying vec4 vLamp; varying vec3 vCab, vCabC;
  vec3 near(vec3 at, vec3 color, float soft, vec3 n) { // a lamp's light, in the lattice's own units so every scale of it looks alike
    vec3 d = at - vAt; float d2 = dot(d, d);
    return color * (0.15 + 0.85 * saturate(dot(n, d * inversesqrt(d2)))) / (d2 + soft);
  }`;
const LIT_FRAGMENT = /* glsl */`
  {
    vec3 n = inverseTransformDirection(geometryNormal, viewMatrix);
    vec3 e = near(vLamp.xyz, vLampC, 0.12, n) + near(vCab, vCabC, 1.6, n);
    reflectedLight.directDiffuse += e * BRDF_Lambert(material.diffuseContribution);
  }`;

function litMaterial(params, uniforms) {
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>${LIT_VERTEX_PARS}`).replace('#include <project_vertex>', `#include <project_vertex>${LIT_VERTEX}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>${LIT_FRAGMENT_PARS}`)
      .replace('#include <lights_fragment_end>', `${LIT_FRAGMENT}\n#include <lights_fragment_end>`);
  };
  m.customProgramCacheKey = () => 'lattice-lit';
  return m;
}

/* ---------- parts, one unit in metres ---------- */

const boxes = (list) => mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)), false);
/** A landing on the outside of a shaft: origin at the foot of its door, +z points away from the shaft. */
const landingGeometry = () => boxes([
  [2.7, 0.1, 1.3, 0, -0.05, 0.7], [2.78, 0.2, 0.05, 0, -0.08, 1.36],
  [0.14, 2.52, 0.18, -0.65, 1.26, 0.08], [0.14, 2.52, 0.18, 0.65, 1.26, 0.08], [1.44, 0.22, 0.18, 0, 2.45, 0.08],
  [0.66, 2.7, 0.05, -1.03, 1.35, 0.02], [0.66, 2.7, 0.05, 1.03, 1.35, 0.02], [2.72, 0.12, 0.3, 0, 2.7, 0.12],
  ...[-1.32, 1.32].flatMap((x) => [[0.04, 1.0, 0.04, x, 0.5, 1.3], [0.04, 1.0, 0.04, x, 0.5, 0.12], [0.03, 0.03, 1.2, x, 1.0, 0.7], [0.02, 0.02, 1.2, x, 0.55, 0.7]]),
  [2.66, 0.03, 0.03, 0, 1.0, 1.3], [2.66, 0.02, 0.02, 0, 0.55, 1.3],
  [0.08, 0.1, 1.2, -1.1, -0.15, 0.66], [0.08, 0.1, 1.2, 1.1, -0.15, 0.66],
]);
/** The frame a cab hangs in. */
const slingGeometry = () => boxes([
  [0.09, 3.0, 0.2, -1.06, 1.34, 0], [0.09, 3.0, 0.2, 1.06, 1.34, 0], [2.3, 0.2, 0.24, 0, 2.78, 0], [2.3, 0.14, 0.24, 0, -0.1, 0],
  [0.3, 0.24, 0.3, 0, 2.98, 0], [1.9, 0.03, 0.03, 0, 2.95, 1.0], [1.9, 0.03, 0.03, 0, 2.95, -1.0], [0.03, 0.03, 2.0, 0.95, 2.95, 0], [0.03, 0.03, 2.0, -0.95, 2.95, 0],
  ...[-0.95, 0.95].flatMap((x) => [-1.0, 1.0].map((z) => [0.03, 0.5, 0.03, x, 2.7, z])),
]);

/** Soft balls of light in the haze. Sizes are in lattice units. */
const glowMaterial = (uniforms) => clipShader({
  uniforms,
  vertexShader: /* glsl */`
    attribute vec4 aGlow; uniform float uHeight, uFog; varying vec3 vC;
    void main() {
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      // @clip
      float scale = length(modelMatrix[0].xyz), z = -mvPosition.z;
      gl_Position = projectionMatrix * mvPosition;
      gl_PointSize = clamp(aGlow.w * scale * projectionMatrix[1][1] * uHeight / z, 0.0, 420.0);
      vC = aGlow.rgb * exp(-pow(uFog * z, 2.0)) * smoothstep(0.6, 3.0, z / scale);
    }`,
  fragmentShader: /* glsl */`
    varying vec3 vC;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0, soft = smoothstep(1.0, 0.0, d);
      gl_FragColor = vec4(vC * (soft * soft * soft * 0.16 + smoothstep(0.05, 0.02, d) * 7.0), 1.0);
    }`,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
});

// the average light of each picture in assets/finale/doors.webp, brightened: what its doorway throws on the steel around it
const DOORS = [[1, 0.64, 0.34], [1, 0.83, 0.31], [0.3, 0.85, 1], [1, 0.47, 0.41], [0.55, 0.52, 1], [1, 0.7, 0.52], [0.4, 0.95, 0.72]].map((c) => new THREE.Color(...c));
const LAMP = new THREE.Color(1.0, 0.62, 0.3);

/** `doors`: one texture, a row of upright pictures, each the view through one floor's doors. */
export function buildLattice({ doors, seed = 13, camAzimuth = 0, wedge = 0.5, hero = null } = {}) {
  const rand = mulberry32(seed);

  /* ---------- girder shafts (one instanced mesh of beams) ---------- */
  const beams = [];
  const shafts = [], lamps = [], landings = [];
  let shaft = null; // the one being built
  const addBeam = (a, b, t = 0.12) => beams.push([a.clone(), b.clone(), t, shaft]);
  const rIn = 7, rOut = 52;
  // keep the central chimney above the cab clear (the camera rises through it)
  // a clear wedge toward the camera azimuth so the pull-back never flies through girders
  const angOk = (x, z) => {
    let d = Math.atan2(x, z) - camAzimuth;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return Math.abs(d) > wedge;
  };
  const heroOk = (x, z, pad = 0) => !hero || Math.hypot(x - hero.x, z - hero.z) > 4.2 + pad;
  const segClear = (A, B, r = rIn + 1.6) => {
    for (let k = 0; k <= 16; k++) {
      const t = k / 16, x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t;
      if (!angOk(x, z) || !heroOk(x, z)) return false;
    }
    const ax = A.x, az = A.z, dx = B.x - A.x, dz = B.z - A.z;
    const l2 = dx * dx + dz * dz || 1e-6;
    const t = THREE.MathUtils.clamp(-(ax * dx + az * dz) / l2, 0, 1);
    return Math.hypot(ax + dx * t, az + dz * t) > r;
  };
  const nShaft = 58;
  for (let i = 0; i < nShaft; i++) {
    const ang = (i / nShaft) * Math.PI * 2 + rand() * 0.25;
    const r = rIn + 2 + Math.pow(rand(), 0.8) * (rOut - rIn - 4);
    const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
    const h = 10 + rand() * (34 + (r / rOut) * 20);
    if (!angOk(x, z) || !heroOk(x, z, 1.5)) continue;
    const w = 2.8, half = w / 2;
    const rot = rand() * Math.PI;
    const corner = (cx, cz, y) => new THREE.Vector3(x + Math.cos(rot) * cx - Math.sin(rot) * cz, y, z + Math.sin(rot) * cx + Math.cos(rot) * cz);
    const cs = [[-half, -half], [half, -half], [half, half], [-half, half]];
    const step = 3.2;
    shaft = { kind: 'v', x, z, h, rot, w, cabs: [] };
    for (const [cx, cz] of cs) for (let y = 0; y < h; y += step) addBeam(corner(cx, cz, y), corner(cx, cz, Math.min(h, y + step)), 0.16);
    for (let y = step; y <= h; y += step) {
      for (let k = 0; k < 4; k++) {
        const [ax, az] = cs[k], [bx, bz] = cs[(k + 1) % 4];
        addBeam(corner(ax, az, y), corner(bx, bz, y), 0.1);
        if (k % 2 === 0) addBeam(corner(ax, az, y - step), corner(bx, bz, y), 0.06);
      }
    }
    // landings, mostly on the side that faces the middle, each with its doors open onto one of the floors
    const out = [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([lx, lz]) => new THREE.Vector3(Math.cos(rot) * lx - Math.sin(rot) * lz, 0, Math.sin(rot) * lx + Math.cos(rot) * lz));
    const facing = [...out].sort((a, b) => (a.x * x + a.z * z) - (b.x * x + b.z * z));
    for (let y = step; y < h - 2; y += step) {
      if (rand() > (r < 26 ? 0.5 : 0.3)) continue;
      const n = facing[rand() < 0.7 ? 0 : 1], at = new THREE.Vector3(x, y, z).addScaledVector(n, half + 0.06), far = at.clone().addScaledVector(n, 1.4);
      if (Math.hypot(far.x, far.z) < rIn - 1 || !angOk(far.x, far.z) || !heroOk(far.x, far.z)) continue;
      const floor = Math.floor(rand() * DOORS.length), door = at.clone().addScaledVector(n, 0.55); door.y += 1.25;
      landings.push({ m: new THREE.Matrix4().makeRotationY(Math.atan2(n.x, n.z)).setPosition(at), floor, door });
      lamps.push({ p: door, c: DOORS[floor], k: 6.5, glow: 0.8, size: 5 });
    }
    for (let y = step; y < h; y += step * (2 + Math.floor(rand() * 3))) lamps.push({ p: corner(half + 0.16, 0, y), c: LAMP, k: 4, glow: 1, size: 2.6 });
    shafts.push(shaft);
  }
  // horizontal shafts bridging pairs of vertical shafts (cabs ride sideways)
  for (let i = 0; i < 22; i++) {
    const nv = shafts.length; const a = shafts[Math.floor(rand() * nv)], b = shafts[Math.floor(rand() * nv)];
    if (a === b) continue;
    const y = 6 + rand() * Math.min(a.h, b.h) * 0.8;
    const A = new THREE.Vector3(a.x, y, a.z), B = new THREE.Vector3(b.x, y, b.z);
    if (A.distanceTo(B) > 34 || A.distanceTo(B) < 6 || !segClear(A, B)) continue;
    shaft = { kind: 'h', A, B, y, cabs: [] };
    const dir = B.clone().sub(A).normalize();
    const side = new THREE.Vector3().crossVectors(dir, UP).multiplyScalar(1.35);
    for (const s of [-1, 1]) for (const yy of [-1.35, 1.35]) {
      addBeam(A.clone().addScaledVector(side, s).setY(y + yy), B.clone().addScaledVector(side, s).setY(y + yy), 0.1);
    }
    const len = A.distanceTo(B), n = Math.floor(len / 3);
    for (let k = 1; k < n; k++) {
      const P = A.clone().lerp(B, k / n);
      addBeam(P.clone().add(side).setY(y - 1.35), P.clone().add(side).setY(y + 1.35), 0.07);
      addBeam(P.clone().sub(side).setY(y - 1.35), P.clone().sub(side).setY(y + 1.35), 0.07);
    }
    shafts.push(shaft);
  }
  // a few impossible tilted shafts
  for (let i = 0; i < 8; i++) {
    const a = shafts[Math.floor(rand() * shafts.length)];
    if (a.kind !== 'v') continue;
    const A = new THREE.Vector3(a.x, 2 + rand() * a.h * 0.6, a.z);
    const dir = new THREE.Vector3(rand() - 0.5, (rand() - 0.2) * 1.2, rand() - 0.5).normalize();
    const B = A.clone().addScaledVector(dir, 14 + rand() * 14);
    if (B.y < 2) continue;
    if (Math.hypot(B.x, B.z) < rIn + 1 || !segClear(A, B)) continue;
    shaft = { kind: 'h', A, B, y: A.y, tilted: true, cabs: [] };
    const side = new THREE.Vector3().crossVectors(dir, UP).normalize().multiplyScalar(1.3);
    const up2 = new THREE.Vector3().crossVectors(side, dir).normalize().multiplyScalar(1.3);
    for (const s of [-1, 1]) for (const u of [-1, 1]) addBeam(A.clone().addScaledVector(side, s).addScaledVector(up2, u), B.clone().addScaledVector(side, s).addScaledVector(up2, u), 0.1);
    shafts.push(shaft);
  }

  // the hero shaft: a clean, open-fronted shaft beside the player where a copy of their cab arrives
  if (hero) {
    const { x, z, rot } = hero, half = 1.42, h = 64;
    const corner = (cx, cz, y) => new THREE.Vector3(x + Math.cos(rot) * cx + Math.sin(rot) * cz, y, z - Math.sin(rot) * cx + Math.cos(rot) * cz);
    const cs = [[-half, -half], [half, -half], [half, half], [-half, half]]; // local -z face looks at the player
    shaft = { kind: 'hero', x, z, h, rot, w: half * 2, cabs: [] };
    for (const [cx, cz] of cs) for (let y = -0.02; y < h; y += 3.2) addBeam(corner(cx, cz, y), corner(cx, cz, Math.min(h, y + 3.2)), 0.17);
    for (let y = 12.55; y < h; y += 9.6) lamps.push({ p: corner(half + 0.16, 0, y), c: LAMP, k: 4, glow: 1, size: 2.6 });
    for (let y = 2.95; y <= h; y += 3.2) {
      for (let k = 0; k < 4; k++) {
        const [ax, az] = cs[k], [bx, bz] = cs[(k + 1) % 4];
        addBeam(corner(ax, az, y), corner(bx, bz, y), 0.1);
        if ((k === 1 || k === 3) && y > 3) addBeam(corner(ax, az, y - 3.2), corner(bx, bz, y), 0.06); // braces on the sides only
      }
    }
    // landing sill
    addBeam(corner(-half - 0.2, -half - 0.05, 0.0), corner(half + 0.2, -half - 0.05, 0.0), 0.14);
    shafts.push(shaft);
  }

  /* ---------- cabs riding the shafts ---------- */
  const palette = [
    new THREE.Color(1.0, 0.72, 0.4), new THREE.Color(0.55, 1.0, 0.45), new THREE.Color(0.3, 0.75, 1.0),
    new THREE.Color(1.0, 0.55, 0.75), new THREE.Color(0.85, 0.9, 1.0), new THREE.Color(0.45, 1.0, 0.8),
  ];
  const cabs = [];
  for (const s of shafts) {
    if (s.kind === 'hero') continue;
    const n = s.kind === 'v' ? 1 + Math.floor(rand() * 2) : 1;
    for (let i = 0; i < n; i++) {
      cabs.push({
        shaft: s, part: i / n, share: 1 / n, phase: rand() * Math.PI * 2, speed: 0.04 + rand() * 0.09,
        color: palette[Math.floor(rand() * palette.length)].clone().multiplyScalar(1.1 + rand() * 1.3),
        flip: rand() < 0.18, // upside-down cabs
      });
      s.cabs.push(cabs.length - 1);
    }
  }
  // where every cab is and what light it gives, for the girders to read
  const cabData = new Float32Array(cabs.length * 8);
  cabs.forEach((c, i) => cabData.set([c.color.r * 9, c.color.g * 9, c.color.b * 9, 1], (cabs.length + i) * 4));
  const cabTex = new THREE.DataTexture(cabData, cabs.length, 2, THREE.RGBAFormat, THREE.FloatType);
  cabTex.needsUpdate = true;
  const lit = { uCabTex: { value: cabTex } };

  const beamGeo = new THREE.BoxGeometry(1, 1, 1);
  beamGeo.translate(0, 0.5, 0);
  const beamMat = litMaterial({ color: 0x4d535c, metalness: 0.35, roughness: 0.5 }, lit);
  const beamMesh = new THREE.InstancedMesh(beamGeo, beamMat, beams.length);
  const lampAt = new Float32Array(beams.length * 4), lampColor = new Float32Array(beams.length * 3), cabOf = new Float32Array(beams.length * 2);
  beams.forEach(([a, b, t, s], i) => {
    const d = b.clone().sub(a), len = d.length();
    _q.setFromUnitVectors(UP, d.normalize());
    _s.set(t, len, t);
    beamMesh.setMatrixAt(i, _m.compose(a, _q, _s));
    const mid = a.clone().lerp(b, 0.5);
    let best = null, least = 49;
    for (const l of lamps) { const d2 = l.p.distanceToSquared(mid); if (d2 < least) { least = d2; best = l; } }
    if (best) { lampAt.set([best.p.x, best.p.y, best.p.z, 1], i * 4); lampColor.set([best.c.r * best.k, best.c.g * best.k, best.c.b * best.k], i * 3); }
    cabOf.set([s.cabs[0] ?? -1, s.cabs[1] ?? s.cabs[0] ?? -1], i * 2);
  });
  beamGeo.setAttribute('aLamp', new THREE.InstancedBufferAttribute(lampAt, 4));
  beamGeo.setAttribute('aLampC', new THREE.InstancedBufferAttribute(lampColor, 3));
  beamGeo.setAttribute('aCabs', new THREE.InstancedBufferAttribute(cabOf, 2));

  /* ---------- landings and the floors beyond their doors ---------- */
  const landGeo = landingGeometry(), landMat = litMaterial({ color: 0x5b5048, metalness: 0.3, roughness: 0.45 }, lit);
  const landMesh = new THREE.InstancedMesh(landGeo, landMat, landings.length);
  const doorGeo = new THREE.PlaneGeometry(1.16, 2.34).translate(0, 1.17, 0.07);
  const doorMat = new THREE.MeshBasicMaterial({ map: doors, color: new THREE.Color(1.9, 1.9, 1.9) });
  doorMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFloor;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv.x = (vMapUv.x + aFloor) / ${DOORS.length}.0;`);
  };
  const doorMesh = new THREE.InstancedMesh(doorGeo, doorMat, landings.length);
  doorGeo.setAttribute('aFloor', new THREE.InstancedBufferAttribute(new Float32Array(landings.map((l) => l.floor)), 1));
  landGeo.setAttribute('aLamp', new THREE.InstancedBufferAttribute(new Float32Array(landings.flatMap((l) => [...l.door, 1])), 4));
  landGeo.setAttribute('aLampC', new THREE.InstancedBufferAttribute(new Float32Array(landings.flatMap((l) => DOORS[l.floor].clone().multiplyScalar(3).toArray())), 3));
  landGeo.setAttribute('aCabs', new THREE.InstancedBufferAttribute(new Float32Array(landings.length * 2).fill(-1), 2));
  landings.forEach((l, i) => { landMesh.setMatrixAt(i, l.m); doorMesh.setMatrixAt(i, l.m); });

  const cabGeo = new THREE.BoxGeometry(2.0, 2.45, 2.2);
  cabGeo.translate(0, 1.225, 0);
  // front face gets the glow texture via a second material group: use a single material with emissiveMap
  // only the front (+z) face carries the lit door slot; the rest is dark hull
  const bodyMat = new THREE.MeshStandardMaterial({ map: cabExteriorTexture(), metalness: 0.6, roughness: 0.5 });
  bodyMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', ''); };
  const cabMat = new THREE.MeshStandardMaterial({ map: cabExteriorTexture(), emissiveMap: cabGlowTexture(), emissive: 0xffffff, emissiveIntensity: 2.2, metalness: 0.6, roughness: 0.5 });
  const cabMats = [bodyMat, bodyMat, bodyMat, bodyMat, cabMat, cabMat];
  const cabMesh = new THREE.InstancedMesh(cabGeo, cabMats, cabs.length);
  cabs.forEach((c, i) => cabMesh.setColorAt(i, c.color));
  cabMesh.instanceColor.needsUpdate = true;
  // instanceColor tints the base colour too; keep the body dark by darkening map through color
  cabMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #ifdef USE_INSTANCING_COLOR
          totalEmissiveRadiance *= vColor;
        #endif`);
  };
  const slingMat = new THREE.MeshStandardMaterial({ color: 0x3c4047, metalness: 0.5, roughness: 0.45 });
  const slingMesh = new THREE.InstancedMesh(slingGeometry(), slingMat, cabs.length);
  slingMesh.instanceMatrix = cabMesh.instanceMatrix;

  /* ---------- cables hanging into the dark ---------- */
  const cablePts = [];
  for (const s of shafts) {
    if (s.kind !== 'v' && s.kind !== 'hero') continue;
    cablePts.push(s.x - 0.3, s.h, s.z, s.x - 0.3, s.h + 30 + rand() * 60, s.z);
    cablePts.push(s.x + 0.3, s.h, s.z, s.x + 0.3, s.h + 30 + rand() * 60, s.z);
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cablePts, 3));
  const cableMat = new THREE.LineBasicMaterial({ color: 0x15161a, transparent: true, opacity: 0.7 });

  /* ---------- lamps, doorways and cabs glowing in the haze ---------- */
  const glowMat = glowMaterial({ uHeight: { value: 720 }, uFog: { value: 0 } });
  const lampGeo = new THREE.BufferGeometry();
  lampGeo.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((l) => [...l.p]), 3));
  lampGeo.setAttribute('aGlow', new THREE.Float32BufferAttribute(lamps.flatMap((l) => [l.c.r * l.glow, l.c.g * l.glow, l.c.b * l.glow, l.size]), 4));
  const rideGeo = new THREE.BufferGeometry(), ride = new THREE.Float32BufferAttribute(new Float32Array(cabs.length * 3), 3);
  rideGeo.setAttribute('position', ride);
  rideGeo.setAttribute('aGlow', new THREE.Float32BufferAttribute(cabs.flatMap((c) => [c.color.r * 0.5, c.color.g * 0.5, c.color.b * 0.5, 8]), 4));

  /* ---------- per-frame cab motion (writes the shared instance buffer) ---------- */
  function update(t) {
    for (let i = 0; i < cabs.length; i++) {
      const c = cabs[i], s = c.shaft;
      const u = c.part + c.share * (0.5 + 0.5 * Math.sin(t * c.speed * 2 + c.phase)); // two cabs in one shaft keep to their own halves
      if (s.kind === 'v') {
        _p.set(s.x, u * Math.max(0.1, s.h - 3.4), s.z);
        _e.set(c.flip ? Math.PI : 0, s.rot, 0);
        if (c.flip) _p.y += 2.45;
      } else {
        _p.copy(s.A).lerp(s.B, u);
        _p.y -= 1.2;
        const d = s.B.x - s.A.x, dz = s.B.z - s.A.z;
        _e.set(0, Math.atan2(d, dz), c.flip ? Math.PI / 2 : 0);
      }
      _q.setFromEuler(_e);
      _s.set(1, 1, 1);
      cabMesh.setMatrixAt(i, _m.compose(_p, _q, _s));
      _p.y += c.flip && s.kind === 'v' ? -1.2 : 1.2;
      _p.toArray(cabData, i * 4); _p.toArray(ride.array, i * 3);
    }
    cabMesh.instanceMatrix.needsUpdate = cabTex.needsUpdate = ride.needsUpdate = true;
  }
  update(0);

  const solids = [beamMesh, landMesh, cabMesh, slingMesh, doorMesh];
  /** A lattice for one scale of the building. All of them share geometry, materials and instance buffers. */
  function instance() {
    const g = new THREE.Group();
    g.name = 'lattice';
    for (const o of solids) {
      const m = new THREE.InstancedMesh(o.geometry, o.material, o.count);
      m.instanceMatrix = o.instanceMatrix; m.instanceColor = o.instanceColor;
      g.add(m);
    }
    g.userData.casters = g.children.slice(0, 4);
    g.add(new THREE.LineSegments(cg, cableMat), new THREE.Points(lampGeo, glowMat), new THREE.Points(rideGeo, glowMat));
    for (const o of g.children) o.frustumCulled = false;
    return g;
  }

  return { update, instance, glow: glowMat.uniforms };
}
