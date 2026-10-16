import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/noise.js';
import { canvas, toTexture } from '../cab/textures.js';
import { clipShader } from '../floors/common.js';

/**
 * The impossible building: a self-similar lattice of elevator shafts with cabs riding in
 * every direction. One unit of the lattice surrounds an (unfolded) cab; each unit sits on
 * the floor of a cab K times larger, forever.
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

export function buildLattice({ seed = 13, camAzimuth = 0, wedge = 0.5, hero = null } = {}) {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  group.name = 'lattice';

  /* ---------- girder shafts (one instanced mesh of beams) ---------- */
  const beams = [];
  const shafts = [];
  const addBeam = (a, b, t = 0.12) => beams.push([a.clone(), b.clone(), t]);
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
    for (const [cx, cz] of cs) addBeam(corner(cx, cz, 0), corner(cx, cz, h), 0.16);
    const step = 3.2;
    for (let y = step; y <= h; y += step) {
      for (let k = 0; k < 4; k++) {
        const [ax, az] = cs[k], [bx, bz] = cs[(k + 1) % 4];
        addBeam(corner(ax, az, y), corner(bx, bz, y), 0.1);
        if (k % 2 === 0) addBeam(corner(ax, az, y - step), corner(bx, bz, y), 0.06);
      }
    }
    shafts.push({ kind: 'v', x, z, h, rot, w });
  }
  // horizontal shafts bridging pairs of vertical shafts (cabs ride sideways)
  for (let i = 0; i < 22; i++) {
    const nv = shafts.length; const a = shafts[Math.floor(rand() * nv)], b = shafts[Math.floor(rand() * nv)];
    if (a === b) continue;
    const y = 6 + rand() * Math.min(a.h, b.h) * 0.8;
    const A = new THREE.Vector3(a.x, y, a.z), B = new THREE.Vector3(b.x, y, b.z);
    if (A.distanceTo(B) > 34 || A.distanceTo(B) < 6 || !segClear(A, B)) continue;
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
    shafts.push({ kind: 'h', A, B, y });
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
    const side = new THREE.Vector3().crossVectors(dir, UP).normalize().multiplyScalar(1.3);
    const up2 = new THREE.Vector3().crossVectors(side, dir).normalize().multiplyScalar(1.3);
    for (const s of [-1, 1]) for (const u of [-1, 1]) addBeam(A.clone().addScaledVector(side, s).addScaledVector(up2, u), B.clone().addScaledVector(side, s).addScaledVector(up2, u), 0.1);
    shafts.push({ kind: 'h', A, B, y: A.y, tilted: true });
  }

  // the hero shaft: a clean, open-fronted shaft beside the player where a copy of their cab arrives
  if (hero) {
    const { x, z, rot } = hero, half = 1.42, h = 64;
    const corner = (cx, cz, y) => new THREE.Vector3(x + Math.cos(rot) * cx + Math.sin(rot) * cz, y, z - Math.sin(rot) * cx + Math.cos(rot) * cz);
    const cs = [[-half, -half], [half, -half], [half, half], [-half, half]]; // local -z face looks at the player
    for (const [cx, cz] of cs) addBeam(corner(cx, cz, -0.02), corner(cx, cz, h), 0.17);
    for (let y = 2.95; y <= h; y += 3.2) {
      for (let k = 0; k < 4; k++) {
        const [ax, az] = cs[k], [bx, bz] = cs[(k + 1) % 4];
        addBeam(corner(ax, az, y), corner(bx, bz, y), 0.1);
        if ((k === 1 || k === 3) && y > 3) addBeam(corner(ax, az, y - 3.2), corner(bx, bz, y), 0.06); // braces on the sides only
      }
    }
    // landing sill
    addBeam(corner(-half - 0.2, -half - 0.05, 0.0), corner(half + 0.2, -half - 0.05, 0.0), 0.14);
    shafts.push({ kind: 'hero', x, z, h, rot, w: half * 2 });
  }

  const beamGeo = new THREE.BoxGeometry(1, 1, 1);
  beamGeo.translate(0, 0.5, 0);
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x2a2c31, metalness: 0.8, roughness: 0.45 });
  const beamMesh = new THREE.InstancedMesh(beamGeo, beamMat, beams.length);
  beams.forEach(([a, b, t], i) => {
    const d = b.clone().sub(a), len = d.length();
    _q.setFromUnitVectors(UP, d.normalize());
    _s.set(t, len, t);
    beamMesh.setMatrixAt(i, _m.compose(a, _q, _s));
  });
  beamMesh.instanceMatrix.needsUpdate = true;
  beamMesh.frustumCulled = false;
  group.add(beamMesh);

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
        shaft: s, phase: rand() * Math.PI * 2, speed: 0.04 + rand() * 0.09,
        color: palette[Math.floor(rand() * palette.length)].clone().multiplyScalar(1.1 + rand() * 1.3),
        flip: rand() < 0.18, // upside-down cabs
      });
    }
  }
  const cabGeo = new THREE.BoxGeometry(2.0, 2.45, 2.2);
  cabGeo.translate(0, 1.225, 0);
  // front face gets the glow texture via a second material group: use a single material with emissiveMap
  // only the front (+z) face carries the lit door slot; the rest is dark hull
  const bodyMat = new THREE.MeshStandardMaterial({ map: cabExteriorTexture(), metalness: 0.6, roughness: 0.5 });
  bodyMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', ''); };
  const cabMat = new THREE.MeshStandardMaterial({ map: cabExteriorTexture(), emissiveMap: cabGlowTexture(), emissive: 0xffffff, emissiveIntensity: 1.4, metalness: 0.6, roughness: 0.5 });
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
  cabMesh.frustumCulled = false;
  group.add(cabMesh);

  /* ---------- cables hanging into the dark ---------- */
  const cablePts = [];
  for (const s of shafts) {
    if (s.kind !== 'v' && s.kind !== 'hero') continue;
    cablePts.push(s.x - 0.3, s.h, s.z, s.x - 0.3, s.h + 30 + rand() * 60, s.z);
    cablePts.push(s.x + 0.3, s.h, s.z, s.x + 0.3, s.h + 30 + rand() * 60, s.z);
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cablePts, 3));
  const cables = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0x15161a, transparent: true, opacity: 0.7 }));
  cables.frustumCulled = false;
  group.add(cables);

  /* ---------- warm work lights at junctions ---------- */
  const lightPos = [];
  for (const s of shafts) {
    if (s.kind !== 'v') continue;
    for (let y = 3.2; y < s.h; y += 3.2 * (2 + Math.floor(rand() * 3))) lightPos.push(s.x + 1.5 * Math.cos(s.rot), y, s.z + 1.5 * Math.sin(s.rot));
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lightPos, 3));
  const lightMat = clipShader({
    uniforms: { uScale: { value: 1 }, uPR: { value: Math.min(window.devicePixelRatio, 2) } },
    vertexShader: `uniform float uScale, uPR; void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      // @clip
      gl_Position = projectionMatrix * mvPosition; float sc = length(modelMatrix[0].xyz); gl_PointSize = clamp(260.0 * sc / -mvPosition.z, 0.0, 40.0) * uPR; }`,
    fragmentShader: `void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vec3(3.0, 2.0, 1.1) * a * a, 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const lights = new THREE.Points(lg, lightMat);
  lights.frustumCulled = false;
  group.add(lights);

  /* ---------- per-frame cab motion (writes the shared instance buffer) ---------- */
  function update(t) {
    for (let i = 0; i < cabs.length; i++) {
      const c = cabs[i], s = c.shaft;
      const u = 0.5 + 0.5 * Math.sin(t * c.speed * 2 + c.phase);
      if (s.kind === 'v') {
        _p.set(s.x, u * Math.max(0.1, s.h - 2.6), s.z);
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
    }
    cabMesh.instanceMatrix.needsUpdate = true;
  }
  update(0);

  /** A lightweight copy sharing geometry, materials and instance buffers. */
  function instance() {
    const g = new THREE.Group();
    const bm = new THREE.InstancedMesh(beamGeo, beamMat, beams.length); bm.instanceMatrix = beamMesh.instanceMatrix; bm.frustumCulled = false;
    const cm = new THREE.InstancedMesh(cabGeo, cabMats, cabs.length); cm.instanceMatrix = cabMesh.instanceMatrix; cm.instanceColor = cabMesh.instanceColor; cm.frustumCulled = false;
    const cl = new THREE.LineSegments(cg, cables.material); cl.frustumCulled = false;
    const lp = new THREE.Points(lg, lightMat); lp.frustumCulled = false;
    g.add(bm, cm, cl, lp);
    return g;
  }

  return { group, update, instance, lightMat, cabs };
}
