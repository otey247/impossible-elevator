import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clipShader } from '../common.js';
import { mulberry32, Simplex } from '../../core/noise.js';
import { FIELD, RIDGES, TRAILS, shipLocal, shipW } from './layout.js';

/*
 * The sea ice underfoot: wind-carved snow, black ice you can look into, and the pressure ridges.
 * Snow and bare ice are one survey (field.bin): where its depth drops below zero the snow surface
 * opens, and a sheet of clear ice shows the mirrored world below y = 0.
 */

/* ---------- light shared by snow, ice and slabs ---------- */

/** Lantern light baked round the ship, and what the rest of the sky puts on a surface facing `n`. */
export const groundLight = (env, map, rect) => {
  Object.assign(env.U, { uShipT: { value: map }, uShipR: { value: new THREE.Vector4(rect[0], rect[1], rect[2], 0) } });
  return /* glsl */`
    uniform sampler2D uShipT; uniform vec4 uShipR;
    vec3 litAt; // the point being lit: she lights what she passes over
    float lampOn(vec2 xz, vec3 l){ vec3 d = l - vec3(xz.x, 0.0, xz.y); float q = dot(d, d); return max(l.y, 0.0) * smoothstep(-2.0, 1.0, l.y) / (q * sqrt(q) + 1.0); }
    vec2 shipLight(vec2 xz){ // lantern light, open sky
      vec2 uv = (xz - uShipR.xy) / uShipR.z, e = min(uv, 1.0 - uv);
      vec2 v = texture2D(uShipT, uv).rg; v *= v; v.r *= 2.0; v.r *= v.r / (v.r + 0.012); // drop the faint far tail: it only turns blue snow mauve
      v = mix(vec2(0.0, 1.0), v, smoothstep(0.0, 0.06, min(e.x, e.y)));
      if (uAway > 0.0) { // only the lamp by the gangway stays behind; the others travel, and her shadow with them
        vec2 camp = xz - vec2(${shipW(-4.1, 10.9).map((v) => v.toFixed(2)).join(', ')}); v = mix(v, vec2(v.r * exp(-dot(camp, camp) * 0.02), 1.0), uAway);
        vec2 d = xz - uHull.xz, q = vec2(dot(d, uHead), dot(d, vec2(-uHead.y, uHead.x))); float h = max(uHull.w, 0.0);
        float under = exp(-dot(q * q, vec2(1.0 / (170.0 + 6.0 * h * h), 1.0 / (14.0 + 3.0 * h * h))));
        v.g *= 1.0 - uAway * 0.72 * under / (1.0 + 0.10 * h); v.r += uAway * (lampOn(xz, uLampA) * 2.6 + lampOn(xz, uLampB) * 1.3) * (1.0 - 0.85 * under); // her own hull keeps the light off what lies right below
      }
      v.r *= uLampK; return v;
    }
    vec3 shine(vec3 n){ // green light off her sails and the curtains round her
      vec3 d = uHull.xyz + vec3(0.0, 9.0, 0.0) - litAt; float q = dot(d, d);
      return vec3(0.030, 0.62, 0.27) * uShine * (0.30 + 0.70 * max(dot(n, d) / sqrt(q) * 0.7 + 0.3, 0.0)) * 46.0 / (90.0 + q); }
    vec3 auroraOn(vec3 n){ // the half of the sky a surface sees: what stands opposite it, and the glow of the whole
      return (aurora(normalize(n + vec3(0.0, 0.35, -0.35)), 8.0) * 0.40 + aurora(n, 10.0) * 1.3) * uAur * vec3(0.62, 0.86, 0.88) + (uShine > 0.0 ? shine(n) : vec3(0.0)); }
    // snow snakes: grains streaming a hand above the ground, seen from the side as pale ribbons
    float snakes(vec2 xz){
      vec2 w = vec2(dot(xz, uWindDir.xz), dot(xz, vec2(-uWindDir.z, uWindDir.x)));
      w.y += (pN2(vec2(w.x * 0.14 - uTime * 0.45, w.y * 0.2)) - 0.5) * 3.2;
      float a = smoothstep(0.52, 0.88, pN2(vec2(w.x * 0.09 - uTime * 0.30, w.y * 0.7)));
      return a * (0.25 + 0.75 * pN2(vec2(w.x * 0.8 - uTime * 2.4, w.y * 7.0))) * smoothstep(0.05, 0.7, uWind);
    }`;
};

/* ---------- snow ---------- */

function snowGeometry(field, quality) {
  const n = field.n, half = FIELD.size / 2, pos = [], idx = [], H = field.H;
  const y = (i, j) => H[j * n + i];
  // full detail round the gate and the start of the trail, half elsewhere
  const c0 = 160, c1 = 352, z0 = 288, z1 = 480, base = quality === 'high' ? 2 : 4, end = Math.floor((n - 1) / base) * base;
  const block = (i0, i1, j0, j1, st, snap) => {
    const b = pos.length / 3, w = Math.floor((i1 - i0) / st) + 1, h = Math.floor((j1 - j0) / st) + 1;
    for (let b_ = 0; b_ < h; b_++) for (let a = 0; a < w; a++) {
      const i = Math.min(i0 + a * st, n - 1), j = Math.min(j0 + b_ * st, n - 1);
      let v = y(i, j);
      if (snap) { // the fine block meets the coarse one along straight edges
        if ((i === i0 || i === i1) && (j - j0) % base) v = (y(i, j - st) + y(i, j + st)) / 2;
        if ((j === j0 || j === j1) && (i - i0) % base) v = (y(i - st, j) + y(i + st, j)) / 2;
      }
      pos.push(FIELD.x - half + i * field.step, v, FIELD.z - half + j * field.step);
    }
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) { const p = b + j * w + i, q = p + w; idx.push(p, q, p + 1, p + 1, q, q + 1); }
  };
  if (quality !== 'low') {
    block(0, end, 0, z0, base); block(0, end, z1, end, base); block(0, c0, z0, z1, base); block(c1, end, z0, z1, base); block(c0, c1, z0, z1, base / 2, true);
  } else block(0, end, 0, end, base);
  // beyond the survey: flat ice to the foot of the mountains
  const seg = 128, rings = 22, b = pos.length / 3, sx = new Simplex(4402), inner = half - 1.2;
  for (let k = 0; k <= rings; k++) for (let i = 0; i <= seg; i++) {
    const a = i / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), sq = inner / Math.max(Math.abs(ca), Math.abs(sa)), t = k / rings, r = sq + (2300 - sq) * t * t * t;
    const f = Math.min(1, k / 5), x = ca * r, z = sa * r;
    pos.push(FIELD.x + x, (k ? 0.15 : 0.08) + f * (0.25 + 0.35 * sx.noise2(x * 0.012, z * 0.03)) * (r < 900 ? 1 : 0.4), FIELD.z + z);
  }
  for (let k = 0; k < rings; k++) for (let i = 0; i < seg; i++) { const p = b + k * (seg + 1) + i, q = p + seg + 1; idx.push(p, p + 1, q, q, p + 1, q + 1); }
  const g = new THREE.BufferGeometry(), P = new Float32Array(pos);
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  const N = new Float32Array(P.length); for (let i = 1; i < N.length; i += 3) N[i] = 1; // the shader reads slopes from the survey
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setIndex(idx);
  return g;
}

/** Boot prints: one per 0.4 m cell at most. R, G where in the cell, B heading, A 255 where there is one. */
function footprints(field) {
  const n = 400, cell = FIELD.size / n, d = new Uint8Array(n * n * 4), rnd = mulberry32(5);
  const put = (x, z, a) => {
    if (field.depth(x, z) < 0.012) return;
    const u = (x - FIELD.x) / cell + n / 2, v = (z - FIELD.z) / cell + n / 2, i = Math.floor(u), j = Math.floor(v);
    if (i < 1 || j < 1 || i >= n - 1 || j >= n - 1) return;
    const o = (j * n + i) * 4; if (d[o + 3]) return;
    d[o] = (u - i) * 255; d[o + 1] = (v - j) * 255; d[o + 2] = (((a / (Math.PI * 2)) % 1) + 1) % 1 * 255; d[o + 3] = 255;
  };
  const walk = (pts, off, dir, stride) => {
    const c = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z))), L = c.getLength(), k = Math.floor(L / stride), p = new THREE.Vector3(), t = new THREE.Vector3();
    for (let i = 1; i < k; i++) {
      const u = i / k; c.getPointAt(u, p); c.getTangentAt(u, t);
      const s = (i % 2 ? 1 : -1) * 0.12 + off + Math.sin(i * 0.11 + off * 9) * 0.10 + (rnd() - 0.5) * 0.05;
      put(p.x - t.z * s + (rnd() - 0.5) * 0.08, p.z + t.x * s + (rnd() - 0.5) * 0.08, Math.atan2(t.x, -t.z) + (dir < 0 ? Math.PI : 0) + (rnd() - 0.5) * 0.25 + (i % 2 ? 0.12 : -0.12));
    }
  };
  walk(TRAILS[0], 0.28, 1, 0.70); walk(TRAILS[0], -0.34, -1, 0.74); walk(TRAILS[1], 0.1, 1, 0.68);
  // someone wandered off to look at the ice, and came back
  walk([[3.6, -8.4], [5.2, -11], [8.6, -13], [11.6, -21], [15.5, -31], [14, -40], [9.5, -47]], 0, 1, 0.72);
  const t = new THREE.DataTexture(d, n, n); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  return t;
}

const SNOW = /* glsl */`
  uniform sampler2D uFootT;
  vec3 snN; float snHollow;
  float boot(vec2 p){ // sole and heel: distance outside the print
    vec2 a = (p - vec2(0.004, 0.058)) / vec2(0.050, 0.092), b = (p + vec2(0.0, 0.100)) / vec2(0.040, 0.046), w = (p + vec2(0.0, 0.03)) / vec2(0.033, 0.080);
    float d = min(min((length(a) - 1.0) * 0.060, (length(b) - 1.0) * 0.042), (length(w) - 1.0) * 0.045);
    return d + (pN2(p * 60.0 + vWPos.zx * 3.0) - 0.5) * 0.012; // the edges have crumbled
  }
  float bootH(vec2 p){ float d = boot(p); return -0.045 * smoothstep(0.012, -0.018, d) + 0.003 * exp(-d * d * 1800.0) + 0.0006 * smoothstep(0.0, -0.02, d) * sin(p.y * 230.0); }
  // surface slope and moon shadow of the snow at P
  void snowSurface(vec3 P, float dist){
    vec2 slope = vec2(0.0); float moon = 1.0;
    if (onField(P.xz)) { vec4 f = fieldAt(P.xz); slope = (f.xy - 0.5) * 3.0; moon = f.b; }
    vec2 wx = uWindDir.xz, wz = vec2(-wx.y, wx.x), w = vec2(dot(P.xz, wx), dot(P.xz, wz));
    vec4 a = texture2D(uSnowT, w / 4.2), b = texture2D(uSnowT, w.yx * vec2(-1.0, 1.0) / 1.37 + 0.31), c = texture2D(uSnowT, w / 23.0 + 0.17);
    float bank = smoothstep(0.75, 0.25, length(slope));           // ripples lie on the flat, not on banks
    vec2 t = (a.xy - 0.5) * 0.80 * (0.35 + 0.65 * bank) + (c.xy - 0.5) * 0.55 * bank;
    vec2 g = (b.xy - 0.5) * 0.42 * smoothstep(14.0, 2.0, dist);
    t += vec2(g.y, -g.x);
    slope += wx * t.x + wz * t.y;
    snHollow = a.b * 0.65 + c.b * 0.35;
    if (dist < 32.0 && onField(P.xz)) {
      vec2 q = (P.xz - uField.xy) / uField.z * 400.0 + 200.0; ivec2 q0 = ivec2(floor(q - 0.5)); float best = 9.0; vec4 bf = vec4(0.0);
      for (int k = 0; k < 4; k++) { ivec2 ce = q0 + ivec2(k & 1, k >> 1); vec4 f = texelFetch(uFootT, ce, 0); if (f.a > 0.5) { vec2 o = (vec2(ce) + f.rg - q) * 0.4; float l = dot(o, o); if (l < best) { best = l; bf = vec4(-o, f.b * 6.2831853, 1.0); } } }
      if (bf.w > 0.5 && best < 0.05) {
        float ca = cos(bf.z), sa = sin(bf.z); vec2 right = vec2(ca, sa), fw = vec2(sa, -ca), p = vec2(dot(bf.xy, right), dot(bf.xy, fw));
        float h = bootH(p), hx = bootH(p + vec2(0.004, 0.0)), hy = bootH(p + vec2(0.0, 0.004)), fade = smoothstep(32.0, 16.0, dist);
        vec2 bs = (right * (hx - h) + fw * (hy - h)) / 0.004 * 0.4; slope += bs / (1.0 + 0.9 * length(bs)) * fade;
        float in_ = smoothstep(0.004, -0.016, boot(p)), lee = smoothstep(0.004, -0.016, boot(p + vec2(dot(uMoonDir.xz, right), dot(uMoonDir.xz, fw)) * 0.05));
        moon *= 1.0 - in_ * mix(0.2, 0.85, lee) * fade; snHollow = mix(snHollow, 0.30, in_ * fade * 0.8);
      }
    }
    snN = normalize(vec3(-slope.x, 1.0, -slope.y)); fMoon = moon;
  }`;

export function snowField(env, assets, light) {
  const uniforms = { uFootT: { value: footprints(assets.field) } };
  const mat = env.patch(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.86, 0.90, 0.95), roughness: 0.62 }), {
    key: 'snow', uniforms, glint: true, pars: `${light}\n${SNOW}`,
    cut: 'if (snowDepth(vWPos.xz) < 0.0) discard;',
    surface: 'float sDist = length(cameraPosition - vWPos); roughnessFactor = mix(0.62, 0.95, smoothstep(30.0, 120.0, sDist)); snowSurface(vWPos, sDist); vec2 sl = shipLight(vWPos.xz); diffuseColor.rgb *= mix(vec3(0.80, 0.86, 0.94), vec3(1.0), smoothstep(0.2, 0.6, snHollow));',
    normal: 'normal = toView(snN);',
    light: /* glsl */`
      float occ = sl.g * mix(0.55, 1.05, smoothstep(0.1, 0.62, snHollow)) * mix(0.85, 1.0, fMoon) * clamp(1.0 + dot(snN.xz, vec2(0.35, -0.9)) * 1.1, 0.45, 1.5); // more sky ahead, where the aurora stands
      reflectedLight.indirectDiffuse = (reflectedLight.indirectDiffuse + diffuseColor.rgb * auroraOn(snN)) * occ;
      reflectedLight.indirectSpecular *= occ; reflectedLight.directSpecular *= mix(0.9, 0.25, smoothstep(40.0, 200.0, sDist));
      reflectedLight.directDiffuse += diffuseColor.rgb * uLampCol * sl.r * clamp(0.55 + 1.2 * (snN.y - 0.62), 0.3, 1.2);`,
    final: 'outgoingLight += glitter(vWPos, clamp(dot(reflectedLight.directDiffuse, vec3(4.0)), 0.0, 1.0)); outgoingLight = mix(outgoingLight, uMoonCol * 0.085 + uSkyCol + uLampCol * sl.r, 0.55 * snakes(vWPos.xz) * smoothstep(90.0, 30.0, sDist));',
  });
  const g = snowGeometry(assets.field, env.quality), m = new THREE.Mesh(g, mat);
  m.receiveShadow = true; m.name = 'snow'; m.frustumCulled = false;
  // what the ice mirrors of the banks: a coarse copy, unlit by glitter and prints
  const f = assets.field, st = 4, w = Math.floor((f.n - 1) / st) + 1, P = [], idx = [];
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) P.push(FIELD.x - FIELD.size / 2 + i * st * f.step, Math.max(f.H[j * st * f.n + i * st], -0.05), FIELD.z - FIELD.size / 2 + j * st * f.step);
  for (let j = 0; j < w - 1; j++) for (let i = 0; i < w - 1; i++) {
    const p = j * w + i, q = p + w; if (Math.max(P[p * 3 + 1], P[p * 3 + 4], P[q * 3 + 1], P[q * 3 + 4]) > 0.12) idx.push(p, q, p + 1, p + 1, q, q + 1);
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); rg.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); rg.setIndex(idx);
  const o = mat.userData.polar, rm = env.patch(new THREE.MeshStandardMaterial({ color: mat.color, roughness: 0.8, side: THREE.DoubleSide }), { ...o, key: 'snowr', side: 'below', glint: false, cut: '', final: '' });
  const r = new THREE.Mesh(rg, rm); r.scale.y = -1; r.name = 'snow-reflection';
  return [m, r];
}

/* ---------- black ice ---------- */

export function blackIce(env, light) {
  const steps = { high: 11, medium: 6, low: 3 }[env.quality];
  const mat = clipShader({
    uniforms: { ...env.U },
    defines: { STEPS: steps },
    vertexShader: /* glsl */`
      varying vec3 vW;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w;
        // @clip
        gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: /* glsl */`
      ${env.GLSL}
      ${light}
      varying vec3 vW;
      float gLod;
      float crack(vec2 p){ float r = textureLod(uIceT, p / 8.0, gLod).r; return r * r * 0.5; } // metres to the nearest fracture
      void main(){
        float depth = snowDepth(vW.xz); if (depth > 0.05) discard; // runs on a little under the snow, so no gap shows at its edge
        litAt = vW; vec3 P = vW, V = cameraPosition - P; float dist = length(V); V /= dist;
        vec2 uv = P.xz / 8.0; gLod = max(log2(max(length(dFdx(uv)), length(dFdy(uv))) * 1024.0) - 0.7, 0.0);
        // an almost flawless mirror: long low swells where the water froze
        vec3 N = normalize(vec3((pN2(P.xz * 0.35) - 0.5) * 0.010, 1.0, (pN2(P.zx * 0.35 + 9.0) - 0.5) * 0.010));
        float hole = berth(P.xz), wet = smoothstep(0.0, -0.12, hole);
        if (wet > 0.0) { vec2 q = P.xz * 1.7 + uTime * vec2(0.22, 0.17), r = P.zx * 3.1 - uTime * vec2(0.31, 0.12); N = normalize(N + wet * vec3(pN2(q) - pN2(q + vec2(0.35, 0.0)) + 0.5 * (pN2(r) - pN2(r + vec2(0.35, 0.0))), 0.0, pN2(q) - pN2(q + vec2(0.0, 0.35)) + 0.5 * (pN2(r) - pN2(r + vec2(0.0, 0.35)))) * 0.16); }
        float cv = max(dot(N, V), 0.0);
        // light reaching a white speck in the ice
        vec4 f = fieldAt(P.xz); vec2 sl = shipLight(P.xz);
        vec3 amb = (uSkyCol * 0.85 + auroraOn(vec3(0.0, 0.45, -0.85)) * 0.8) * sl.g;
        vec3 lamp = uLampCol * sl.r;
        vec3 wl = uDoorPos - P; float wd = length(wl); vec3 door = uDoorCol * 2.6 * max(wl.y / wd, 0.0) / (1.0 + wd * wd * 0.22) * smoothstep(20.0, 8.0, wd);
        vec3 speck = uMoonCol * 0.075 * f.b + amb + lamp + door;
        // look down through it: fractures stand in the ice as pale sheets, traced along the bent ray
        vec3 r = refract(-V, N, 0.763); vec2 s = r.xz / max(-r.y, 0.2); float sl_ = max(length(s), 0.30);
        float near = smoothstep(46.0, 10.0, dist), y = 0.0, seen = 0.0; vec3 deep = vec3(0.0); const vec3 absorb = vec3(3.6, 0.95, 0.70);
        float line = crack(P.xz);
        if (near > 0.0) {
          for (int i = 0; i < STEPS; i++) {
            vec2 q = P.xz + s * y + vec2(0.13, -0.09) * y;
            float d = crack(q), tall = mix(0.05, 0.95, pow(pN2(q * 0.55 + 3.0), 1.6));
            if (d < 0.010) {
              float feather = 0.35 + 0.65 * pN2(vec2(dot(q, vec2(2.7, 3.1)) * 2.2, y * 13.0 + pN2(q * 3.0) * 3.0));
              float k = smoothstep(0.010, 0.003, d) * smoothstep(tall, tall * 0.35, y) * feather * feather * 0.85;
              deep += (1.0 - seen) * k * exp(-absorb * y * 1.7) * vec3(0.72, 0.95, 1.0); seen += (1.0 - seen) * k * 0.8; y += 0.05;
            } else y += clamp((d - 0.006) / sl_, 0.016, 0.24);
            if (y > 0.95) break;
          }
          // gas that froze on its way up: flat white discs, one above the other
          for (int k = 0; k < 3; k++) {
            float yk = 0.07 + float(k) * 0.12; vec2 q = P.xz + s * yk;
            float g = textureLod(uIceT, q / 8.0 + vec2(0.003, 0.002) * float(k), gLod).g;
            float b = smoothstep(0.25, 0.9, g) * (1.0 - 0.22 * float(k)); deep += (1.0 - seen) * b * exp(-absorb * yk * 1.7) * vec3(0.80, 0.96, 1.0) * 0.8; seen += (1.0 - seen) * b * 0.7;
          }
          deep *= near; seen *= near;
        }
        float cloud = textureLod(uIceT, (P.xz + s * 0.35) / 23.0 + 0.4, gLod).b;
        vec3 body = vec3(0.003, 0.018, 0.026) * (0.35 + 1.3 * cloud) * (0.30 + dot(speck, vec3(2.2)));
        vec3 col = body + deep * speck * 1.15;
        // frost: hairlines on the surface, a crust along the snow, dust drawn out by the wind
        vec2 w = vec2(dot(P.xz, uWindDir.xz), dot(P.xz, vec2(-uWindDir.z, uWindDir.x)));
        float st = pN2(w * vec2(0.22, 1.5) + pN2(w * 0.4) * 1.5), fine = pN2(w * vec2(2.6, 17.0)) * 0.6 + pN2(w * vec2(9.0, 40.0)) * 0.4;
        float rim = smoothstep(-0.052, -0.004, depth);
        float grit = pN2(P.xz * 23.0) * 0.5 + pN2(P.xz * 61.0) * 0.5, fern = texture2D(uSnowT, P.zx * 0.31).b;
        float dust = max(smoothstep(0.80, 1.02, st * 0.80 + fine * 0.42 + rim * 0.12), smoothstep(0.42, 0.95, rim * 0.95 + (fern - 0.5) * 0.9 + (grit - 0.5) * 0.5)) * 0.9;
        float hair = smoothstep(0.0055, 0.0, line) * smoothstep(0.35, 0.7, pN2(P.xz * 0.8 + 5.0)) * smoothstep(38.0, 9.0, dist) * 0.55;
        if (wet > 0.0) { // black water with brash ice turning in it
          vec2 q = P.xz * 1.15 + vec2(sin(uTime * 0.21), cos(uTime * 0.17)) * 0.25; float chip = pN2(q) * 0.6 + pN2(q * 2.7 + 3.0) * 0.4, ice = smoothstep(0.60, 0.64, chip) + 0.5 * smoothstep(0.62, 0.66, pN2(P.xz * 6.0 + uTime * 0.05)) * smoothstep(0.45, 0.6, chip);
          dust = mix(dust, clamp(ice, 0.0, 0.85), wet); hair *= 1.0 - wet; col = mix(col, vec3(0.0015, 0.006, 0.009) * (0.4 + dot(speck, vec3(1.2))), wet); }
        float frost = clamp(max(max(dust, hair), 0.55 * snakes(P.xz)), 0.0, 1.0);
        vec3 white = vec3(0.80, 0.88, 0.96) * speck * (0.70 + 0.65 * grit);
        // polish: more mirror than physics allows for clear ice, because the eye expects it at night
        float F = 0.030 + 0.93 * pow(1.0 - cv, 2.7); F *= 1.0 - 0.35 * cloud * smoothstep(0.0, 0.3, cv);
        // the door is not part of the mirrored world, so its light gets its own long glint
        vec3 H = normalize(wl / wd + V); float gl = pow(max(dot(N, H), 0.0), 900.0) * 1.6 + pow(max(dot(N, H), 0.0), 90.0) * 0.045;
        vec3 spec = uDoorCol * gl * smoothstep(24.0, 6.0, wd);
        vec3 Hm = normalize(uMoonDir + V); spec += uMoonCol * pow(max(dot(N, Hm), 0.0), 260.0) * 0.10 * f.b;
        col = col * (1.0 - F) + spec;
        col = mix(col, white, frost);
        float a = mix(1.0 - F, 1.0, frost), hz = 1.0 - exp(-dist * 0.0004);
        gl_FragColor = vec4(mix(col, airGlow(-V) * a, hz), a);
      }`,
    transparent: true, depthWrite: true, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
  });
  const g = new THREE.PlaneGeometry(FIELD.size, FIELD.size); g.rotateX(-Math.PI / 2); g.translate(FIELD.x, 0, FIELD.z);
  const m = new THREE.Mesh(g, mat); m.renderOrder = 10; m.name = 'black-ice';
  return m;
}

/* ---------- pressure ridges ---------- */

/** One broken floe: an irregular plate with chipped, slanting edges. Unit size, y is its thickness. */
export function slab(rnd, k = 4) {
  const n = 5 + Math.floor(rnd() * 3), out = [], skew = [(rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.4], long = 0.75 + rnd() * 0.5;
  for (let i = 0; i < n; i++) { // long straight breaks with small chips at the corners
    const a = (i + (rnd() - 0.5) * 0.7) / n * Math.PI * 2, r = 0.34 + rnd() * 0.36;
    out.push([Math.cos(a) * r * long, Math.sin(a) * r / long]);
  }
  const ring = [];
  out.forEach(([x, z], i) => {
    const [x2, z2] = out[(i + 1) % n];
    for (let j = 0; j < k; j++) { const t = (j + (j ? (rnd() - 0.5) * 0.6 : 0)) / k, b = (rnd() - 0.5) * 0.10 * (j ? 1 : 0.2); ring.push([x + (x2 - x) * t + (z2 - z) * b, z + (z2 - z) * t - (x2 - x) * b]); }
  });
  const m = ring.length, L = (k > 1 ? [[0.5, 0.97], [0.36, 1.0], [-0.10, 0.96], [-0.5, 0.90]] : [[0.5, 0.95], [-0.5, 0.92]]).map(([y, s]) => ring.map(([x, z]) => {
    const j = 1 + (rnd() - 0.5) * 0.09; return new THREE.Vector3(x * s * j + skew[0] * y * 0.5, y * (1 + (rnd() - 0.5) * 0.16), z * s * j + skew[1] * y * 0.5);
  }));
  const pos = [], tri = (a, b, c) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const top = new THREE.Vector3(0, 0.52, 0), bot = new THREE.Vector3(0, -0.5, 0);
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m; tri(top, L[0][j], L[0][i]); tri(bot, L[L.length - 1][i], L[L.length - 1][j]);
    for (let r = 0; r < L.length - 1; r++) { tri(L[r][i], L[r][j], L[r + 1][i]); tri(L[r][j], L[r + 1][j], L[r + 1][i]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return toCreasedNormals(g, 0.7); // chips blend into the break, corners stay sharp
}

/** Sea ice broken to the core: columns in the break, frost on the edges, snow on top. moving: the pattern stays with the floe (needs aSeed; above 1 it carries no snow). */
export function floeMaterial(env, light, moving = false) {
  return env.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32 }), {
    key: moving ? 'floe' : 'slab', side: 'above', attrs: `${moving ? 'attribute float aSeed;' : ''} varying vec3 vPat; varying vec3 vLoc; varying vec3 vOn; varying vec3 vSiz; varying float vRnd;`,
    vertex: `vLoc = position; vOn = normal; vRnd = ${moving ? 'aSeed' : 'fract(sin(instanceMatrix[3].x * 12.9 + instanceMatrix[3].z * 78.2) * 43758.5)'};
      vSiz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vPat = ${moving ? 'position * vSiz + aSeed * 40.0' : 'vWPos'};`,
    pars: `${light}\nvarying vec3 vPat; varying vec3 vLoc; varying vec3 vOn; varying vec3 vSiz; varying float vRnd; float sbSnow; vec3 sbN, sbT; vec2 sbL;`,
    surface: /* glsl */`
      sbN = toWorld(normalize(vNormal)); vec3 q = vLoc * vSiz, an = abs(vOn);
      vec2 u = an.y > 0.6 ? q.xz : (an.x > an.z ? q.zy : q.xy);
      vec4 d = texture2D(uIceT, (u + vRnd * 7.0) / 3.1); float ck = d.r * d.r * 0.5;
      // grown downward in columns; the break shows them
      float col_ = pN2(vec2((an.y > 0.6 ? pN2(u * 3.0) * 4.0 : u.x * 17.0) + vRnd * 9.0, u.y * 1.6)), side = 1.0 - smoothstep(0.5, 0.8, an.y);
      float mist = pN2(q.xz * 2.4 + vRnd * 30.0) * 0.6 + pN2(vPat.xz * 7.0 + vPat.y * 3.0) * 0.4;
      ${moving ? 'sbSnow = smoothstep(0.55, 0.8, vOn.y) * smoothstep(0.26, 0.36, mist + 0.12 * vOn.y) * step(vRnd, 1.0);' : 'sbSnow = smoothstep(0.24, 0.46, sbN.y + (mist - 0.5) * 0.7);'}
      sbSnow = max(sbSnow, smoothstep(0.30, 0.02, vWPos.y - max((fieldAt(vWPos.xz).a - 0.5) * 0.4, 0.0) - 0.20 * mist) * 0.9);
      float frost = smoothstep(0.40, 0.50, abs(vLoc.y)) * side * 0.5 + smoothstep(0.35, 0.85, mist + 0.2 * (1.0 - side)) * 0.45 + 0.30 + smoothstep(0.012, 0.0, ck) * 0.2 + d.g * 0.15${moving ? ' + step(1.0, vRnd) * (0.35 * mist + 0.12)' : ''};
      vec3 ice = mix(vec3(0.05, 0.14, 0.19), vec3(0.24, 0.41, 0.48), col_ * side + 0.25 * d.b);
      diffuseColor.rgb = mix(mix(ice, vec3(0.58, 0.70, 0.77), clamp(frost, 0.0, 0.9)), vec3(0.86, 0.90, 0.95), sbSnow);
      roughnessFactor = mix(mix(0.20, 0.70, clamp(frost * 1.2 + col_ * 0.2, 0.0, 1.0)), 0.75, sbSnow);
      // how much light passes: thin edges glow, cracks scatter it
      sbT = vec3(0.09, 0.30, 0.40) * (0.30 + 0.8 * col_ * side + 0.35 * frost) * (1.0 - 0.75 * sbSnow)${moving ? ' * (0.15 + 0.9 * mist * mist + 0.35 * smoothstep(0.03, 0.0, ck))' : ''}; sbL = shipLight(vWPos.xz);`,
    normal: `{ vec3 n = sbN; float e_ = 0.02; vec3 p = vPat * 5.0; float n0 = pN2(p.xz + p.y), n1 = pN2(p.xz + vec2(0.2, 0.0) + p.y), n2 = pN2(p.xz + vec2(0.0, 0.2) + p.y);
      vec2 cr = (texture2D(uSnowT, vPat.xz * vec2(0.9, 0.55) + vRnd * 5.0).xy - 0.5) * 1.5 * smoothstep(0.35, 0.8, abs(vOn.y));
      normal = toView(normalize(n + vec3(n0 - n1 + cr.x, 0.0, n0 - n2 + cr.y) * mix(0.45, 0.75, sbSnow))); }`,
    light: /* glsl */`{
      vec3 V = normalize(cameraPosition - vWPos), n = sbN;
      float thin = exp(-min(vSiz.y, 0.6) * 2.2);
      float through = max(dot(-n, uMoonDir), 0.0) * 0.7 + pow(max(dot(-V, uMoonDir), 0.0), 3.0) * 0.8;
      reflectedLight.directDiffuse += sbT * uMoonCol * through * thin * 0.20;
      reflectedLight.indirectDiffuse += diffuseColor.rgb * auroraOn(n) + sbT * (auroraOn(-V) * 0.8 + uSkyCol * 0.8);
      reflectedLight.indirectDiffuse *= sbL.g;
      reflectedLight.directDiffuse += diffuseColor.rgb * uLampCol * sbL.r * ${moving ? '0.4 / (1.0 + 0.5 * vWPos.y * vWPos.y)' : '0.8'}; }`,
  });
}

export function pressureRidges(env, assets, light) {
  const rnd = mulberry32(4407), field = assets.field, VARIANTS = 4, near = Array.from({ length: VARIANTS }, () => []), far = near.map(() => []), rubble = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), ax = new THREE.Vector3(), q2 = new THREE.Quaternion();
  const keep = env.quality === 'high' ? 1 : env.quality === 'medium' ? 0.7 : 0.5;
  for (const rd of RIDGES) {
    const c = new THREE.CatmullRomCurve3(rd.pts.map(([x, z]) => new THREE.Vector3(x, 0, z))), L = c.getLength(), k = Math.floor(L / rd.step * keep), t = new THREE.Vector3(), a = new THREE.Vector3();
    for (let i = 0; i < k; i++) {
      const u = (i + rnd()) / k; c.getPointAt(u, a); c.getTangentAt(u, t);
      const off = (rnd() + rnd() - 1) * 0.5, crest = 1 - Math.abs(off) * 1.7, x = a.x - t.z * off * rd.width, z = a.z + t.x * off * rd.width;
      const swell = 0.55 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(u * L * 0.21 + rd.width * 3), 1.3), big = Math.pow(rnd(), 2.2);
      const size = rd.size * (0.42 + big * 1.55) * (0.65 + 0.35 * crest) * swell, thick = 0.10 + 0.20 * Math.min(1, size / 2.4) * (0.5 + rnd() * 0.9);
      if (rd.bow) { const [lx, lz] = shipLocal(x, z); if (Math.abs(lx) < 17 && Math.abs(lz) < 4.6) continue; }
      if (Math.hypot(x, z + 0.4) < 6) continue;
      // shoved up along the line: most lean away from the push, some lie flat, a few stand on edge
      const lean = rnd() < 0.2 ? rnd() * 0.25 : 0.4 + rnd() * 0.95 * (0.5 + crest * 0.6), side = rnd() < (rd.hero ? 0.88 : 0.72) ? 1 : -1;
      q.setFromEuler(e.set(0, rnd() * 6.283, 0)); ax.set(t.x, 0, t.z).applyAxisAngle(up, (rnd() - 0.5) * 1.3).normalize(); q2.setFromAxisAngle(ax, lean * side); q.premultiply(q2);
      const g = Math.max(field.depth(x, z), 0), lift = Math.sin(lean) * size * 0.30 + crest * rnd() * 0.45 * rd.size * (size < 1 ? 1 : 0.4);
      p.set(x, g * 0.7 + lift - 0.05, z); s.set(size * (0.8 + rnd() * 0.5), thick, size * (0.8 + rnd() * 0.45));
      (Math.abs(x) < 26 && z > -80 && z < 0 ? near : far)[Math.floor(rnd() * VARIANTS)].push(m4.compose(p, q, s).clone());
    }
    for (let i = 0; i < k * 1.5; i++) { // rubble: fist to barrel sized blocks spilled down both flanks
      c.getPointAt(rnd(), a); const off = (rnd() + rnd() - 1) * 0.95, x = a.x + (rnd() - 0.5) * rd.width * 1.5, z = a.z + off * rd.width * (Math.abs(a.x) > 30 ? 0.4 : 1), size = 0.14 + Math.pow(rnd(), 3) * 0.75 * rd.size;
      if (rd.bow) { const [lx, lz] = shipLocal(x, z); if (Math.abs(lx) < 17 && Math.abs(lz) < 4.6) continue; }
      if (Math.hypot(x, z + 0.4) < 6) continue;
      q.setFromEuler(e.set(rnd() * 6.283, rnd() * 6.283, rnd() * 6.283)); p.set(x, Math.max(field.depth(x, z), 0) + size * 0.08, z); s.set(size, size * (0.4 + rnd() * 0.4), size * (0.6 + rnd() * 0.4));
      rubble.push(m4.compose(p, q, s).clone());
    }
  }
  const mat = floeMaterial(env, light);
  const out = [];
  const place = (g, l, mirrored) => {
    if (!l.length) return;
    const im = new THREE.InstancedMesh(g, mat, l.length); l.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = g !== chip; im.receiveShadow = true; im.computeBoundingSphere(); im.name = 'ridges'; out.push(im);
    if (mirrored && env.quality !== 'low') out.push(env.reflect(im));
  };
  const chip = slab(rnd, 1);
  for (let i = 0; i < VARIANTS; i++) { const g = slab(rnd, env.quality === 'high' ? 4 : 2); place(g, near[i], true); place(g, far[i], false); } // only the near ones can be seen in the ice
  place(chip, rubble, false);
  return out;
}

export { mergeGeometries };
