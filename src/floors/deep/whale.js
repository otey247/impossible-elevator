import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Simplex, mulberry32 } from '../../core/noise.js';
import { canvas, toTexture } from '../../cab/textures.js';
import { patchUnderwater, animatedDepthMaterial } from './env.js';
const ni = (g) => (g.index ? g.toNonIndexed() : g);

const TAU = Math.PI * 2;
const L = 25, HEAD = 12.5;

function table(keys, s) {
  for (let i = 0; i < keys.length - 1; i++) {
    const [s0, v0] = keys[i], [s1, v1] = keys[i + 1];
    if (s <= s1) { const t = (s - s0) / (s1 - s0); return v0 + (v1 - v0) * t; }
  }
  return keys[keys.length - 1][1];
}
function smoothArr(a, passes = 3) {
  for (let p = 0; p < passes; p++) {
    const b = a.slice();
    for (let i = 1; i < a.length - 1; i++) b[i] = a[i - 1] * 0.25 + a[i] * 0.5 + a[i + 1] * 0.25;
    a = b;
  }
  return a;
}

const W_KEYS = [[0, 0.5], [0.008, 0.8], [0.025, 0.88], [0.06, 1.12], [0.12, 1.33], [0.2, 1.5], [0.3, 1.66], [0.38, 1.7], [0.48, 1.58], [0.58, 1.3], [0.68, 0.94], [0.76, 0.6], [0.83, 0.34], [0.88, 0.2], [0.905, 0.16]];
const HT_KEYS = [[0, 0.17], [0.008, 0.27], [0.025, 0.3], [0.06, 0.42], [0.12, 0.58], [0.2, 0.82], [0.3, 1.18], [0.38, 1.38], [0.48, 1.38], [0.58, 1.2], [0.68, 0.96], [0.76, 0.76], [0.83, 0.56], [0.88, 0.42], [0.905, 0.34]];
const HB_KEYS = [[0, 0.28], [0.008, 0.48], [0.025, 0.58], [0.06, 0.9], [0.12, 1.25], [0.2, 1.52], [0.3, 1.66], [0.38, 1.6], [0.48, 1.4], [0.58, 1.08], [0.68, 0.8], [0.76, 0.57], [0.83, 0.42], [0.88, 0.32], [0.905, 0.27]];
const YC_KEYS = [[0, 0.12], [0.1, 0.08], [0.25, 0], [0.6, 0], [0.9, 0.15]];

function whaleTexture() {
  const W = 512, H = 256;
  const S = new Simplex(5150);
  const rnd = mulberry32(51);
  const c = canvas(W, H), x = c.getContext('2d');
  const img = x.createImageData(W, H), d = img.data;
  const bump = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    const v = j / H; // 0.25 top, 0.75 belly
    const th = v * TAU;
    const up = Math.sin(th); // +1 top, -1 belly
    for (let i = 0; i < W; i++) {
      const u = i / W; // along body (0 snout .. 1 peduncle)
      // mottling: lighter blotches on blue-grey
      const m1 = S.noise2(u * 70, v * 26), m3 = S.noise2(u * 9, v * 4);
      const m2 = Math.sin(u * 900 + v * 300 + m1 * 6) * 0.5;
      const mott = Math.max(0, m1 * 0.75 + m2 * 0.25 - 0.05);
      let r = 52, g = 68, b = 88;
      r += mott * 85; g += mott * 90; b += mott * 92;
      r += m3 * 10; g += m3 * 10; b += m3 * 12;
      // paler belly with a sulphur cast
      const belly = Math.min(1, Math.max(0, (-up - 0.2) / 0.6));
      r += (165 - r) * belly * 0.75; g += (168 - g) * belly * 0.75; b += (158 - b) * belly * 0.75;
      let bh = mott * 0.3;
      // throat pleats: grooves along u on the underside, from chin to navel
      if (u > 0.02 && u < 0.48 && up < -0.15) {
        const fade = Math.min(1, (u - 0.02) / 0.04) * Math.min(1, (0.48 - u) / 0.1) * Math.min(1, (-up - 0.15) / 0.2);
        const pv = (v - 0.75) * 120 + Math.sin(u * 18) * 0.6;
        const groove = Math.pow(Math.abs(Math.sin(pv * Math.PI * 0.5)), 6);
        r -= groove * 55 * fade; g -= groove * 55 * fade; b -= groove * 50 * fade;
        bh -= groove * fade * 1.2;
      }
      // mouth line (both sides), curving up toward the snout
      if (u < 0.215) {
        const lift = (0.215 - u) * 0.2;
        const wrap = (a) => { const t = Math.abs(a - Math.round(a)); return t; };
        const d1 = wrap(v - (0.962 + lift)), d2 = wrap(v - (0.538 - lift));
        const k = (Math.max(0, 1 - d1 / 0.0045) + Math.max(0, 1 - d2 / 0.0045)) * Math.min(1, (0.215 - u) / 0.012);
        r -= k * 60; g -= k * 60; b -= k * 55; bh -= k * 1.5;
      }
      // eye
      for (const vc of [0.03, 0.47]) {
        const de = Math.hypot((u - 0.205) * 4, v - vc);
        if (de < 0.012) { const k = 1 - de / 0.012; r -= k * 70; g -= k * 70; b -= k * 65; }
      }
      // blowholes + splash guard on top of the head
      if (Math.abs(u - 0.165) < 0.012 && Math.abs(v - 0.25) < 0.02) {
        const k = Math.pow(Math.max(0, 1 - Math.abs(v - 0.25 - Math.sign(v - 0.25) * 0.008) / 0.006), 2) * (1 - Math.abs(u - 0.165) / 0.012);
        r -= k * 50; g -= k * 50; b -= k * 45; bh -= k;
      }
      // scars
      if (rnd() < 0.0006) { r += 40; g += 40; b += 40; }
      const n = (rnd() - 0.5) * 6;
      const k = (j * W + i) * 4;
      d[k] = r + n; d[k + 1] = g + n; d[k + 2] = b + n; d[k + 3] = 255;
      bump[j * W + i] = bh;
    }
  }
  x.putImageData(img, 0, 0);
  const map = toTexture(c, { aniso: 4 });
  map.wrapS = THREE.ClampToEdgeWrapping; map.wrapT = THREE.RepeatWrapping;
  // bump map
  const bc = canvas(W, H), bx = bc.getContext('2d');
  const bimg = bx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) { const v = Math.max(0, Math.min(255, 128 + bump[i] * 90)); bimg.data[i * 4] = bimg.data[i * 4 + 1] = bimg.data[i * 4 + 2] = v; bimg.data[i * 4 + 3] = 255; }
  bx.putImageData(bimg, 0, 0);
  const bumpMap = toTexture(bc, { srgb: false, aniso: 4 });
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  return { map, bumpMap };
}

function finGeometry(outline, thick = 0.05, bevel = 0.06) {
  const sh = new THREE.Shape();
  outline.forEach(([a, b], i) => (i ? sh.lineTo(a, b) : sh.moveTo(a, b)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -thick / 2);
  return g;
}

/** Procedural blue whale, snout at +x. */
export function whaleGeometry() {
  const RINGS = 120, RAD = 40;
  const ss = [];
  for (let i = 0; i <= RINGS; i++) { const t = i / RINGS; ss.push(0.905 * (t * t * 0.45 + t * 0.55)); } // denser at the head
  let hw = ss.map((s) => table(W_KEYS, s)), ht = ss.map((s) => table(HT_KEYS, s)), hb = ss.map((s) => table(HB_KEYS, s));
  hw = smoothArr(hw, 4); ht = smoothArr(ht, 4); hb = smoothArr(hb, 4);
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= RINGS; i++) {
    const s = ss[i];
    const x = HEAD - s * L;
    const yc = table(YC_KEYS, s);
    const n = s > 0.7 ? 2.4 - (s - 0.7) / 0.2 * 0.8 : 2.3; // keel toward the tail
    for (let j = 0; j <= RAD; j++) {
      const th = (j / RAD) * TAU;
      const c = Math.cos(th), sn = Math.sin(th);
      const ce = Math.sign(c) * Math.pow(Math.abs(c), 2 / n), se = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n);
      let z = ce * hw[i];
      let y = yc + (sn >= 0 ? se * ht[i] : se * hb[i]);
      // flat broad rostrum: flatten the top of the head
      if (s < 0.2 && sn > 0) y = yc + se * ht[i] * (0.8 + 0.2 * Math.abs(ce));
      // mouth-line crease
      if (s < 0.21 && s > 0.01) {
        const mouthY = yc - hb[i] * 0.15 + (0.21 - s) * 1.2;
        const dy = Math.abs(y - mouthY);
        if (dy < 0.06 && Math.abs(ce) > 0.5) { const k = (1 - dy / 0.06) * 0.03; z -= Math.sign(z) * k; }
      }
      pos.push(x, y, z);
      uv.push(s / 0.905, j / RAD);
    }
  }
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < RAD; j++) {
    const a = i * (RAD + 1) + j, b = a + RAD + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  // close the snout and the tail end
  const snout = pos.length / 3; pos.push(HEAD + 0.12, table(YC_KEYS, 0) + 0.02, 0); uv.push(0, 0.25);
  for (let j = 0; j < RAD; j++) idx.push(snout, j + 1, j);
  const tailC = pos.length / 3; pos.push(HEAD - ss[RINGS] * L - 0.05, table(YC_KEYS, 0.905), 0); uv.push(1, 0.25);
  const lr = RINGS * (RAD + 1);
  for (let j = 0; j < RAD; j++) idx.push(tailC, lr + j, lr + j + 1);
  let body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  body.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  body.setIndex(idx);
  body.computeVertexNormals();
  body = ni(body);

  const parts = [body];
  const finUV = (g, u, v) => { const n = g.attributes.position.count; g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2).map((_, k) => (k % 2 ? v : u)), 2)); return g; };
  // flukes (horizontal), attached at the end of the peduncle
  {
    const half = [[0.35, 0], [0.18, 0.55], [-0.25, 1.45], [-0.85, 2.45], [-1.5, 3.3], [-1.62, 3.15], [-1.42, 2.3], [-1.3, 1.3], [-1.35, 0.4], [-1.18, 0]];
    const outline = half.concat(half.slice(1, -1).reverse().map(([a, b]) => [a, -b]));
    let g = finGeometry(outline, 0.07, 0.08);
    g.rotateX(-Math.PI / 2);
    g.translate(HEAD - 0.905 * L + 0.25, table(YC_KEYS, 0.905) + 0.02, 0);
    g = ni(g);
    parts.push(finUV(g, 0.995, 0.25));
  }
  // pectoral fins
  for (const side of [1, -1]) {
    const outline = [[0, 0.32], [0.9, 0.36], [2.0, 0.26], [2.8, 0.12], [3.05, 0.0], [2.8, -0.1], [2.0, -0.18], [0.9, -0.3], [0, -0.38]];
    let g = finGeometry(outline, 0.04, 0.05);
    // lay it flat (length along local +x), then aim it outward/back/down
    g.rotateX(Math.PI / 2);
    const dir = new THREE.Vector3(-0.5, -0.5, side * 0.72).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    // roll so the leading edge stays forward
    g.applyQuaternion(q);
    g.translate(HEAD - 0.31 * L, -0.95, side * 1.22);
    g = ni(g);
    parts.push(finUV(g, 0.32, side > 0 ? 0.9 : 0.6));
  }
  // small dorsal fin
  {
    const outline = [[0.35, 0], [0.05, 0.18], [-0.3, 0.36], [-0.42, 0.33], [-0.32, 0.12], [-0.45, 0]];
    let g = finGeometry(outline, 0.05, 0.05);
    g.translate(HEAD - 0.765 * L, table(HT_KEYS, 0.765) * 0.95 + 0.0, 0);
    g = ni(g);
    parts.push(finUV(g, 0.77, 0.25));
  }
  for (const p of parts) for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'uv'].includes(k)) p.deleteAttribute(k);
  const g = mergeGeometries(parts);
  return g;
}

const WHALE_PARS = /* glsl */`
  uniform float uWT, uAmp;
  float whaleS(vec3 p){ return clamp((12.5 - p.x) / 25.0, 0.0, 1.0); }
  float whaleA(float s){ return uAmp * (0.04 + 0.96 * pow(smoothstep(0.2, 1.0, s), 1.7)); }
`;
const WHALE_NORMAL = /* glsl */`
  {
    float s = whaleS(position);
    float ph = uWT - s * 4.0;
    float slope = whaleA(s) * cos(ph) * 4.0 / 25.0; // dy/dx
    float a = atan(slope);
    float c = cos(a), sn = sin(a);
    objectNormal = vec3(c * objectNormal.x - sn * objectNormal.y, sn * objectNormal.x + c * objectNormal.y, objectNormal.z);
  }
`;
const WHALE_BEGIN = /* glsl */`
  {
    float s = whaleS(position);
    float ph = uWT - s * 4.0;
    transformed.y += whaleA(s) * sin(ph);
    // pectorals paddle very slightly
    if (abs(position.z) > 1.3 && position.x > 1.0) transformed.y += sin(uWT * 0.8) * 0.12 * (abs(position.z) - 1.3);
  }
`;

export function buildWhale() {
  const geo = whaleGeometry();
  const { map, bumpMap } = whaleTexture();
  const uniforms = { uWT: { value: 0 }, uAmp: { value: 0.85 } };
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ map, bumpMap, bumpScale: 1.4, roughness: 0.5, metalness: 0.0 }), {
    vertexPars: WHALE_PARS, normalBegin: WHALE_NORMAL, vertexBegin: WHALE_BEGIN, uniforms,
    fogScale: 0.78, causticScale: 0.9,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = false;
  mesh.customDepthMaterial = animatedDepthMaterial({ vertexPars: WHALE_PARS, vertexBegin: WHALE_BEGIN, uniforms });
  mesh.frustumCulled = false;
  mesh.name = 'blue-whale';
  return { mesh, uniforms };
}

/* ---------------- manta ray ---------------- */
export function mantaGeometry() {
  const NW = 44, NC = 16, SPAN = 2.5;
  const xle = (w) => 0.95 - 1.45 * Math.pow(w / SPAN, 1.25);
  const xte = (w) => -0.95 + 0.4 * Math.pow(w / SPAN, 2.2);
  const pos = [], col = [], idx = [];
  const grid = (top) => {
    const base = pos.length / 3;
    for (let i = 0; i <= NW; i++) {
      const v = (i / NW) * 2 - 1;
      const w = Math.abs(v) * SPAN;
      for (let j = 0; j <= NC; j++) {
        const u = j / NC;
        const x = xte(w) + (xle(w) - xte(w)) * u;
        const th = 0.34 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(v), 1.4)), 0.9) * Math.pow(Math.sin(Math.PI * u), 0.7);
        const y = top ? th * 0.62 : -th * 0.38;
        pos.push(x, y, v * SPAN);
        if (top) {
          // charcoal back with pale shoulder patches
          const sh = Math.max(0, 1 - Math.hypot((x - 0.1) / 0.5, (w - 0.75) / 0.55));
          const k = Math.min(1, sh * 2.2);
          col.push(0.05 + k * 0.6, 0.055 + k * 0.6, 0.06 + k * 0.6);
        } else {
          const edge = Math.max(0, (w / SPAN - 0.75) / 0.25) + Math.max(0, (0.1 - u) / 0.1);
          const k = Math.min(1, edge);
          col.push(0.88 - k * 0.7, 0.88 - k * 0.7, 0.86 - k * 0.68);
        }
      }
    }
    for (let i = 0; i < NW; i++) for (let j = 0; j < NC; j++) {
      const a = base + i * (NC + 1) + j, b = a + NC + 1;
      if (top) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  };
  grid(true); grid(false);
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g = ni(g);
  const parts = [g];
  // cephalic lobes
  for (const s of [1, -1]) {
    const lobe = new THREE.CylinderGeometry(0.03, 0.07, 0.42, 6, 2);
    lobe.rotateZ(-Math.PI / 2 + 0.25);
    lobe.translate(1.08, -0.02, s * 0.3);
    const lp = ni(lobe);
    lp.deleteAttribute('uv');
    const n = lp.attributes.position.count;
    lp.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(0.07), 3));
    parts.push(lp);
  }
  // tail
  {
    const tail = new THREE.CylinderGeometry(0.008, 0.035, 1.3, 5, 4);
    tail.rotateZ(Math.PI / 2);
    tail.translate(-1.55, 0.0, 0);
    const tp = ni(tail);
    tp.deleteAttribute('uv');
    const n = tp.attributes.position.count;
    tp.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(0.06), 3));
    parts.push(tp);
  }
  return mergeGeometries(parts);
}

const MANTA_PARS = 'uniform float uMT;';
const MANTA_BEGIN = /* glsl */`
  {
    float w = abs(position.z) / 2.5;
    float ph = uMT - w * 1.3;
    transformed.y += sin(ph) * 0.62 * pow(w, 1.5) - sin(uMT) * 0.04;
    transformed.x += cos(ph) * 0.06 * w;
    if (position.x < -0.9) transformed.z += sin(uMT * 1.3 + position.x * 2.0) * 0.08 * (-0.9 - position.x);
  }
`;
export function buildManta() {
  const geo = mantaGeometry();
  const uniforms = { uMT: { value: 0 } };
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide }), { vertexPars: MANTA_PARS, vertexBegin: MANTA_BEGIN, uniforms, causticScale: 0.9 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.customDepthMaterial = animatedDepthMaterial({ vertexPars: MANTA_PARS, vertexBegin: MANTA_BEGIN, uniforms });
  mesh.frustumCulled = false;
  mesh.name = 'manta';
  return { mesh, uniforms };
}

/** Orient an object (local +x forward) along a curve with banking. */
export function orientAlong(obj, curve, u, bankK = 1.0, lookAhead = 0.004) {
  const p = curve.getPointAt(((u % 1) + 1) % 1);
  const p2 = curve.getPointAt((((u + lookAhead) % 1) + 1) % 1);
  const p0 = curve.getPointAt((((u - lookAhead) % 1) + 1) % 1);
  const F = new THREE.Vector3().subVectors(p2, p0).normalize();
  const turn = new THREE.Vector3().subVectors(p2, p).normalize().cross(new THREE.Vector3().subVectors(p, p0).normalize()).y;
  const Z = new THREE.Vector3().crossVectors(F, new THREE.Vector3(0, 1, 0)).normalize();
  const U = new THREE.Vector3().crossVectors(Z, F);
  const roll = THREE.MathUtils.clamp(-turn * 40 * bankK, -0.6, 0.6);
  const m = new THREE.Matrix4().makeBasis(F, U, Z);
  obj.quaternion.setFromRotationMatrix(m);
  obj.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), roll));
  obj.position.copy(p);
  return F;
}
