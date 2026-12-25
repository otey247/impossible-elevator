import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Simplex, mulberry32 } from '../../core/noise.js';
import { patchUnderwater, animatedDepthMaterial, BUMP_GLSL, PRESS_GLSL } from './env.js';
import { CURRENT } from './seabed.js';
import { groundHeight, terrainHeight, templeHeight, reefness, keepClear, channelX, DOORWAY, TEMPLE } from './layout.js';

const TAU = Math.PI * 2;
const _up = new THREE.Vector3(0, 1, 0);

/* ---------------- colour: [body, growing tips] ---------------- */
const PAL = {
  gold: [[0.52, 0.24, 0.03], [1.0, 0.72, 0.24]], tan: [[0.42, 0.21, 0.09], [0.96, 0.72, 0.46]], cream: [[0.56, 0.40, 0.22], [1.0, 0.88, 0.66]],
  rose: [[0.50, 0.13, 0.14], [0.96, 0.55, 0.48]], coral: [[0.62, 0.17, 0.07], [1.0, 0.56, 0.30]], mauve: [[0.27, 0.12, 0.33], [0.74, 0.52, 0.86]], blue: [[0.12, 0.13, 0.42], [0.45, 0.52, 0.98]],
  olive: [[0.15, 0.17, 0.045], [0.52, 0.55, 0.20]], jade: [[0.05, 0.20, 0.13], [0.30, 0.72, 0.46]], plum: [[0.20, 0.06, 0.12], [0.55, 0.26, 0.36]],
  orange: [[0.72, 0.22, 0.015], [1.0, 0.52, 0.07]], yellow: [[0.82, 0.44, 0.02], [1.0, 0.80, 0.18]], red: [[0.52, 0.035, 0.03], [0.90, 0.22, 0.12]], magenta: [[0.46, 0.05, 0.26], [0.98, 0.42, 0.66]], white: [[0.70, 0.52, 0.48], [1.0, 0.90, 0.84]],
};

/** What grows where. s: size range, tilt: how much it leans with the ground, two: seen from both sides. */
const KINDS = {
  staghornA: { s: [0.75, 1.7], tilt: 0.25, c: ['gold', 'cream', 'tan', 'blue', 'mauve'], sink: 0.02 },
  staghornB: { s: [0.75, 1.6], tilt: 0.35, c: ['tan', 'gold', 'cream', 'mauve'], sink: 0.02 },
  table: { s: [0.7, 1.7], tilt: 0.12, c: ['tan', 'gold', 'olive', 'plum'], sink: 0.02 },
  bush: { s: [0.6, 1.5], tilt: 0.8, c: ['rose', 'coral', 'cream', 'mauve', 'gold'], sink: 0.05 },
  foliose: { s: [0.7, 1.7], tilt: 0.5, c: ['tan', 'olive', 'plum', 'mauve'], sink: 0.04, two: true, trans: 0.35 },
  lobes: { s: [0.6, 1.9], tilt: 0.7, c: ['olive', 'gold', 'tan', 'jade'], sink: 0.12 },
  brain: { s: [0.5, 1.7], tilt: 0.7, c: ['jade', 'gold', 'olive', 'tan'], sink: 0.1, brain: 1 },
  tubes: { s: [0.7, 1.4], tilt: 0.4, c: ['yellow', 'mauve', 'orange', 'blue'], sink: 0.03, two: true },
  barrel: { s: [0.6, 1.1], tilt: 0.15, c: ['plum', 'coral', 'rose'], sink: 0.06, two: true },
  soft: { s: [0.7, 1.5], tilt: 0.6, c: ['magenta', 'red', 'orange', 'rose', 'white'], sink: 0.02, sway: 0.10, trans: 0.7 },
  fingers: { s: [0.7, 1.5], tilt: 0.6, c: ['cream', 'jade', 'olive', 'rose'], sink: 0.02, sway: 0.16, trans: 0.4 },
  clutter: { s: [0.8, 1.35], tilt: 0.9, c: ['gold', 'rose', 'tan', 'mauve', 'coral'], sink: 0.05 },
};
const KIND = Object.keys(KINDS), HUE = Object.keys(PAL);

/* ---------------- one material for every stony and soft coral ---------------- */
const sway = (matrix, amount) => /* glsl */`
  {
    vec3 ip = ${matrix}[3].xyz; mat3 im3 = mat3(${matrix});
    float h = max(position.y, 0.0), ph = uTime * 0.95 - dot(ip.xz, uCurrent.xz) * 0.55;
    vec3 push = uCurrent * (0.5 + 0.5 * sin(ph - h * 1.4)) + vec3(-uCurrent.z, 0.0, uCurrent.x) * 0.35 * sin(uTime * 1.4 + ip.x * 3.0 - h * 2.0);
    transformed += (transpose(im3) * push) / dot(im3[0], im3[0]) * ${amount} * h * h * 2.2;
  }`;

/** Per colony the batch colour carries: hue index, brightness, kind index, random. */
function coralMaterial(tex, two) {
  const uniforms = {
    uDetail: { value: tex.detail }, uCurrent: { value: CURRENT },
    uPal: { value: HUE.flatMap((n) => PAL[n].map((c) => new THREE.Vector3(...c))) },
    uKind: { value: KIND.map((n) => new THREE.Vector4(KINDS[n].sway || 0, KINDS[n].trans || 0, KINDS[n].brain || 0, KINDS[n].two ? 1 : 0)) },
  };
  return patchUnderwater(new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0, side: two ? THREE.DoubleSide : THREE.FrontSide }), {
    uniforms, envIntensity: 1.45, // living tissue scatters light and glows a little by itself
    vertexPars: `${PRESS_GLSL} attribute vec4 aM; uniform vec3 uPal[${HUE.length * 2}], uCurrent; uniform vec4 uKind[${KIND.length}]; varying vec4 vM, vKind; varying vec3 vBody, vTip, vOP, vON; varying float vLot;`,
    vertexBegin: `{
      vec4 who = getBatchingColor(getIndirectIndex(gl_DrawID)); int hue = int(who.x + 0.5) * 2;
      vKind = uKind[int(who.z + 0.5)];
      if (vKind.x > 0.0) ${sway('batchingMatrix', 'vKind.x')}
      transformed.y *= standing(batchingMatrix[3].xyz);
      vM = aM; vBody = uPal[hue] * who.y; vTip = min(uPal[hue + 1] * (0.4 + 0.6 * who.y), 1.0); vON = normal; vLot = who.w;
      vOP = position * length(batchingMatrix[0].xyz) + who.w * 7.0; // real size, so polyps stay polyp-sized
    }`,
    fragPars: `varying vec4 vM, vKind; varying vec3 vBody, vTip, vOP, vON; varying float vLot; uniform sampler2D uDetail; float coralH;
      vec3 skin(vec3 p, vec3 n) { vec3 w = pow(abs(normalize(n)), vec3(5.0)); w /= w.x + w.y + w.z; return texture2D(uDetail, p.xz).rgb * w.y + texture2D(uDetail, p.zy).rgb * w.x + texture2D(uDetail, p.xy).rgb * w.z; }
      ${BUMP_GLSL}`,
    fragColor: /* glsl */`
      {
        float near = 1.0 - smoothstep(5.0, 16.0, length(vDeepWP - cameraPosition));
        vec3 d = skin(vOP * mix(2.6, 1.7, vKind.z), vON);
        float maze = smoothstep(0.2, 0.75, d.g), h = mix(d.r, maze, vKind.z);
        vec3 c = mix(mix(vBody, vTip, clamp(vM.g + (h - 0.35) * 0.30 * near, 0.0, 1.0)), mix(vBody * 0.55, mix(vBody, vTip, 0.62), maze), vKind.z);
        c *= (0.80 + 0.4 * d.b) * (0.82 + 0.36 * vM.b);
        // no two colonies of a kind have quite the same colour, and none is as bright as paint
        c = mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 0.70 + 0.28 * fract(vLot * 7.3)) * mix(vec3(1.10, 0.98, 0.84), vec3(0.86, 1.0, 1.10), fract(vLot * 3.7));
        float hard = step(vKind.x, 0.001), up_ = normalize(vDeepWN).y, a = texture2D(uLight, vOP.xz * 0.31 + vOP.y * 0.17).b, b = texture2D(uLight, vOP.xy * 1.3 + vOP.z * 0.7).b;
        // the last growth is white bone; one colony in seven has gone pale altogether
        float pale = max(smoothstep(0.72, 1.0, vM.g + (b - 0.5) * 0.25) * 0.55, smoothstep(0.84, 0.90, fract(vLot * 5.1)) * smoothstep(0.30, 0.62, a + 0.25 * vM.g)) * hard;
        c = mix(c, vec3(0.74, 0.69, 0.58) * (0.72 + 0.4 * h), pale);
        // where it has died, fur grows: brown and olive turf, with a crust of dusty pink below
        float turf = hard * smoothstep(0.52, 0.70, a + 0.30 * (1.0 - vM.r) + 0.22 * fract(vLot * 9.7) - 0.12 * vM.g + (d.r - 0.5) * 0.25);
        c = mix(c, mix(vec3(0.115, 0.095, 0.045), vec3(0.15, 0.165, 0.065), b) * (0.5 + 1.0 * d.r), turf * 0.88);
        c = mix(vec3(0.15, 0.115, 0.075) * (0.6 + 0.8 * d.b) + vec3(0.09, 0.02, 0.035) * smoothstep(0.5, 0.7, b), c, smoothstep(0.16, 0.62, vM.r + 0.25 * d.b));
        c *= 1.0 - mix(0.35, 0.88, vKind.w) * vM.a * (1.0 - vKind.z);
        // silt settles on all that faces up, thickest between the polyps
        float silt = smoothstep(0.35, 0.95, up_ + (a - 0.5) * 0.7) * smoothstep(0.80, 0.25, h) * mix(0.30, 0.85, hard) * (0.6 + 0.6 * turf);
        c = mix(c, vec3(0.40, 0.345, 0.235) * (0.75 + 0.5 * b), clamp(silt, 0.0, 0.8));
        diffuseColor = vec4(c, 1.0);
        deepAO = vM.r * vM.r * (0.75 + 0.25 * h); deepTrans = vKind.y;
        coralH = (h + d.b * 0.25) * near * mix(0.0045, 0.014, vKind.z);
      }`,
    fragNormal: 'normal = deepBump(-vViewPosition, normal, coralH, 1.0);',
    // many corals glow faintly under blue light
    fragEmissive: 'totalEmissiveRadiance += vTip * vTip * smoothstep(0.45, 1.0, vM.g) * vec3(0.05, 0.06, 0.05) * deepDaylight(vDeepWP.y);',
  });
}

/**
 * All colonies in one draw: each is culled on its own and drawn at one of three levels of detail,
 * chosen for whichever camera is looking. The shadow pass takes the coarsest and skips the small fry.
 */
class Garden extends THREE.BatchedMesh {
  constructor(plants, geo, material, high) {
    const kinds = [...new Set(plants.map((p) => p.kind))], levels = kinds.flatMap((k) => [geo[k], geo[`${k}_`], geo[`${k}__`]]);
    super(plants.length, levels.reduce((n, g) => n + g.attributes.position.count, 0), levels.reduce((n, g) => n + g.index.count, 0), material);
    const ids = new Map(kinds.map((k) => [k, ['', '_', '__'].map((l) => this.addGeometry(geo[k + l]))])), who = new THREE.Vector4();
    this.plants = plants.map((p) => {
      const lod = ids.get(p.kind), i = this.addInstance(lod[2]);
      this.setMatrixAt(i, p.m); this.setColorAt(i, who.set(p.hue, p.v, KIND.indexOf(p.kind), p.w));
      return { lod, fine: p.kind === 'clutter' ? 0.55 : 1, r: p.r, x: p.m.elements[12], y: p.m.elements[13], z: p.m.elements[14] };
    });
    this.reach = high ? 0.86 : 0.45; this.shade = high ? 0.42 : 0.8;
    this.frustumCulled = false; // every colony is tested by itself
    this.castShadow = this.receiveShadow = true;
  }
  onBeforeRender(renderer, scene, camera, geometry, material) {
    const { x, y, z } = camera.getWorldPosition(_s), k = this.reach;
    for (let i = 0; i < this.plants.length; i++) {
      const p = this.plants[i], d = scene ? Math.sqrt((p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2) / k : 0;
      this.setGeometryIdAt(i, p.lod[!scene ? 2 : d < (3.5 + p.r * 4) * p.fine ? 0 : d < 7 + p.r * 11 ? 1 : 2]);
      this.setVisibleAt(i, scene ? d < 26 + p.r * 45 : p.r > this.shade); // no scene: this is the shadow pass
    }
    super.onBeforeRender(renderer, scene, camera, geometry, material);
  }
}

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

const TENTACLE_PARS = /* glsl */`${PRESS_GLSL}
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
    transformed += vec3(sin(uTime * 2.2 + aSeed), 0.0, cos(uTime * 1.9 + aSeed * 1.3)) * t2 * 0.025; transformed.y *= standing(ip);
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

/* ---------------- sea fans and feather stars, cut from the lace atlas ---------------- */
function fanGeometry(variant) {
  const g = new THREE.PlaneGeometry(1, 1, 8, 8); g.translate(0, 0.5, 0);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, x * x * 0.35 - 0.05 * Math.sin(y * 5 + variant * 2) + Math.sin(x * 9 + variant) * 0.02);
    uv.setXY(i, (x + 0.5) * 0.5 + variant * 0.5, 0.2 + y * 0.8);
  }
  g.computeVertexNormals();
  return g;
}

function featherGeometry(arms = 17) {
  const rnd = mulberry32(19), pos = [], uv = [], idx = [];
  for (let a = 0; a < arms; a++) {
    const yaw = a / arms * TAU + (rnd() - 0.5) * 0.3, up = 0.9 + (a % 3) * 0.55 + rnd() * 0.2, L = 0.3 + rnd() * 0.12, n = 7, base = pos.length / 3;
    const c = Math.cos(yaw), s = Math.sin(yaw), roll = (rnd() - 0.5) * 1.2;
    let r = 0.015, y = 0.02, ang = 0.35 + up * 0.35;
    for (let i = 0; i <= n; i++) {
      const t = i / n, w = 0.05;
      for (const e of [-1, 1]) { const side = e * w, k = roll * 0.5; pos.push(c * r - s * side * Math.cos(k), y + side * Math.sin(k), s * r + c * side * Math.cos(k)); uv.push(t * 0.98 + 0.01, 0.1 + e * 0.095); }
      r += Math.cos(ang) * L / n; y += Math.sin(ang) * L / n; ang += t < 0.6 ? 0.1 : 0.5; // tips curl in
      if (i < n) { const b = base + i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function laceMaterial(tex, amount) {
  const uniforms = { uCurrent: { value: CURRENT }, uSway: { value: amount } };
  const pars = `${PRESS_GLSL} uniform vec3 uCurrent; uniform float uSway;`, begin = `${sway('instanceMatrix', 'uSway')} transformed.y *= standing(instanceMatrix[3].xyz);`;
  const mat = patchUnderwater(new THREE.MeshStandardMaterial({ alphaMap: tex.lace, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 }), {
    vertexPars: pars, vertexBegin: begin, uniforms,
    fragColor: `diffuseColor.rgb *= 0.55 + 0.6 * texture2D(uLight, vDeepWP.xy * 0.9 + vDeepWP.z).b; deepTrans = 0.75; deepAO = 0.85;
      diffuseColor.a *= 1.0 + 0.35 * clamp(log2(max(length(fwidth(vAlphaMapUv)) * 700.0, 1.0)), 0.0, 4.0); // thin twigs must not vanish with distance`,
  });
  return { mat, depth: animatedDepthMaterial({ vertexPars: pars, vertexBegin: begin, uniforms, alphaMap: tex.lace, alphaTest: 0.42 }) };
}

/* ---------------- planting ---------------- */
const _n = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3();
function slope(x, z, out = _n) { const e = 0.35; return out.set(terrainHeight(x - e, z) - terrainHeight(x + e, z), 2 * e, terrainHeight(x, z - e) - terrainHeight(x, z + e)).normalize(); }

function instanced(world, geo, mat, list, { cast = false, depth = null } = {}) {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length), c = new THREE.Color();
  list.forEach((it, i) => { im.setMatrixAt(i, it.m); if (it.c) im.setColorAt(i, c.setRGB(...it.c)); });
  im.castShadow = cast; im.receiveShadow = true;
  if (depth) im.customDepthMaterial = depth;
  im.computeBoundingSphere();
  world.add(im);
  return im;
}

export const matrix = (x, y, z, s = 1, ry = 0, n = null, tilt = 0) => {
  _q.setFromAxisAngle(_up, ry);
  if (n && tilt) { _q2.setFromUnitVectors(_up, _s.copy(_up).lerp(n, tilt).normalize()); _q.premultiply(_q2); }
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q, typeof s === 'number' ? _s.set(s, s, s) : s);
};

/**
 * Plant the reef. `heroes` are placed by hand: [kind, x, z, size, colour, yaw?, y?]. Everything else is
 * scattered over the living ground, in drifts of the same species, big colonies first. `perches` are
 * tops of fallen stones [x, z, y] that something has settled on.
 */
export function buildReef(world, { tex, geo, quality, heroes = [], perches = [] }) {
  const rnd = mulberry32(4711), S = new Simplex(99), high = quality === 'high';
  const plants = []; // { kind, x, z, r, m, hue, v, w }
  const cells = new Map(), key = (x, z) => `${Math.floor(x)},${Math.floor(z)}`;
  const crowded = (x, z, r, pack) => {
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const p of cells.get(key(x + i, z + j)) || []) if (Math.hypot(p.x - x, p.z - z) < (p.r + r) * pack) return true;
    return false;
  };
  const pathDistance = (x, z) => (z > 1 ? Math.hypot(x, z - 1) : z < -24 ? 99 : Math.min(Math.abs(x - channelX(z)), Math.hypot(x - DOORWAY.x, z - DOORWAY.z) + 1));
  const put = (kind, x, z, s, col, ry = rnd() * TAU, y = null) => {
    const k = KINDS[kind], p = { kind, x, z, r: geo[kind].boundingSphere.radius * s, hue: HUE.indexOf(col), v: 0.8 + rnd() * 0.4, w: rnd(), m: matrix(x, (y ?? groundHeight(x, z)) - k.sink * s, z, s, ry, y === null ? slope(x, z, new THREE.Vector3()) : null, k.tilt) };
    plants.push(p);
    const id = key(x, z); if (!cells.has(id)) cells.set(id, []); cells.get(id).push(p);
  };
  for (const [kind, x, z, s, col, ry, y] of heroes) put(kind, x, z, s, col, ry, y);

  const pick = (list, x, z, salt) => list[Math.min(list.length - 1, Math.floor((S.noise2(x * 0.16 + salt, z * 0.16) * 0.5 + 0.5) * 0.999 * list.length * (0.75 + rnd() * 0.5)))] ?? list[0];
  const scatter = (kinds, tries, s0, reefMin, { w = 58, z0 = 17, z1 = -44, pack = 0.62 } = {}) => {
    for (let i = 0; i < tries; i++) {
      const x = (rnd() - 0.5) * w + 0.5, z = z0 + rnd() * (z1 - z0);
      if (reefness(x, z) < reefMin || keepClear(x, z, 0.25 * s0)) continue;
      const kind = pick(kinds, x, z, s0 * 7), k = KINDS[kind], far = Math.min(1, pathDistance(x, z) / 14);
      const s = s0 * (k.s[0] + (k.s[1] - k.s[0]) * rnd() ** 1.5) * (0.85 + far * 0.6);
      if (crowded(x, z, geo[kind].boundingSphere.radius * s, pack)) continue;
      put(kind, x, z, s, pick(k.c, x, z, 31 + kind.length));
    }
  };
  const d = high ? 1 : 0.5;
  scatter(['table', 'barrel', 'lobes', 'staghornB', 'brain', 'foliose'], 420 * d, 1.25, 0.75);
  scatter(['staghornB', 'table', 'soft', 'lobes', 'bush', 'fingers', 'tubes'], 260 * d, 1.1, 0.6, { w: 44, z0: -43, z1: -50, pack: 0.5 }); // the lip of the drop-off
  scatter(['staghornA', 'foliose', 'bush', 'soft', 'staghornB', 'lobes', 'tubes', 'brain', 'fingers'], 1500 * d, 0.85, 0.6);
  scatter(['bush', 'fingers', 'soft', 'clutter', 'tubes', 'bush', 'clutter', 'brain'], 2600 * d, 0.55, 0.42);

  scatter(['clutter', 'bush', 'fingers', 'clutter', 'brain', 'soft'], 1500 * d, 0.5, 0.5, { w: 17, z0: 1, z1: -14, pack: 0.42 }); // no bare rock beside the path
  // the reef has moved in on the temple: steps, plinths and whatever fell
  const T = TEMPLE, edge = () => (rnd() < 0.7 ? [T.x + (rnd() - 0.5) * (T.w - 1), T.front - rnd() ** 1.5 * 4.2] : [T.x + (rnd() < 0.5 ? -1 : 1) * (T.w / 2 - rnd() * 3.5), T.z + (rnd() - 0.5) * T.d]);
  for (let i = 0; i < 110 * d; i++) { const [x, z] = edge(), kind = pick(['bush', 'fingers', 'brain', 'soft', 'staghornA', 'tubes', 'lobes', 'clutter'], x, z, 5), s = 0.5 + rnd() ** 2 * 1.1; if (!crowded(x, z, 0.4 * s, 0.6)) put(kind, x, z, s, pick(KINDS[kind].c, x * 3, z, 3), undefined, templeHeight(x, z) - 0.02); }
  for (const [x, z, y] of perches) for (let i = 0; i < 3; i++) { const kind = ['bush', 'fingers', 'soft', 'brain', 'tubes', 'clutter'][Math.floor(rnd() * 6)]; put(kind, x + (rnd() - 0.5) * 0.9, z + (rnd() - 0.5) * 0.9, 0.4 + rnd() * 0.6, KINDS[kind].c[Math.floor(rnd() * KINDS[kind].c.length)], undefined, y - 0.12); }
  for (const two of [false, true]) world.add(new Garden(plants.filter((p) => !!KINDS[p.kind].two === two), geo, coralMaterial(tex, two), high));
}

/** Small animals and lace: each list holds { m: Matrix4, c: [r, g, b] }. */
export function buildReefLife(world, { tex, fans = [], feathers = [], anemones = [], stars = [], urchins = [] }) {
  const lace = laceMaterial(tex, 0.09);
  for (const v of [0, 1]) instanced(world, fanGeometry(v), lace.mat, fans.filter((_, i) => i % 2 === v), { cast: true, depth: lace.depth });
  instanced(world, featherGeometry(), laceMaterial(tex, 0.2).mat, feathers);
  const anemMat = patchUnderwater(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0 }), {
    vertexPars: TENTACLE_PARS, vertexBegin: TENTACLE_BEGIN,
    fragPars: 'varying float vT;',
    fragColor: 'diffuseColor.rgb *= mix(vec3(0.30), vec3(1.1), vT); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.62, 0.85), smoothstep(0.86, 1.0, vT) * 0.7); deepAO = 0.35 + 0.65 * vT; deepTrans = 0.8;',
    uniforms: { uCurrent: { value: CURRENT } },
  });
  instanced(world, anemoneGeometry(1, 150), anemMat, anemones);
  const bodyMat = patchUnderwater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 }));
  instanced(world, starfishGeometry(6), bodyMat, stars);
  instanced(world, urchinGeometry(8), bodyMat, urchins);
}

export { slope };
