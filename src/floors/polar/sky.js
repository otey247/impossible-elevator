import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';
import { RANGES, BERGS } from './matte_rects.js';

/*
 * Everything beyond the reach of a walk: night sky, moon, stars, and the path-traced mountains
 * and icebergs. All of it also exists below the horizon, upside down, which is what the bare ice
 * shows: a true reflection without a second render.
 */

const HASH = /* glsl */`
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm2(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += vn2(p) * a; p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

// Milky Way great circle: pole and in-plane axes (tilted band rising from the left horizon)
const MW_POLE = new THREE.Vector3(0.62, 0.5, 0.6).normalize();
const MW_A = new THREE.Vector3().crossVectors(MW_POLE, new THREE.Vector3(0, 1, 0)).normalize();
const MW_B = new THREE.Vector3().crossVectors(MW_POLE, MW_A).normalize();

export function polarSky(env) {
  const mat = clipShader({
    uniforms: { ...env.U, uMwP: { value: MW_POLE }, uMwA: { value: MW_A }, uMwB: { value: MW_B } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vDir = position;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${env.GLSL}
      uniform vec3 uMwP, uMwA, uMwB;
      varying vec3 vDir;
      ${HASH}
      void main(){
        vec3 m = normalize(vDir); m.y = abs(m.y);
        float y = m.y;
        // deep arctic blue that pales toward the horizon
        vec3 col = mix(vec3(0.0030, 0.0076, 0.0210), vec3(0.0105, 0.0260, 0.0540), exp(-y * 3.6));
        // milky way: soft band with knotty structure and dark dust lanes
        float lat = dot(m, uMwP);
        vec2 bc = vec2(atan(dot(m, uMwB), dot(m, uMwA)), lat);
        float band = exp(-lat * lat * 34.0), st = fbm2(bc * vec2(6.0, 15.0));
        float lanes = smoothstep(0.42, 0.62, fbm2(bc * vec2(5.0, 24.0) + 7.3)) * exp(-pow((lat - 0.015) * 15.0, 2.0));
        col += vec3(0.0125, 0.0140, 0.0190) * band * (0.15 + 1.2 * st) * (1.0 - 0.75 * lanes);
        // moon: disc with its seas, the glow of ice crystals round it, the 22 degree halo with its
        // reddish inner edge, a mock moon on either side and a faint pillar
        float ang = acos(clamp(dot(m, uMoonDir), -1.0, 1.0));
        vec3 rt = normalize(cross(uMoonDir, vec3(0, 1, 0))), up = cross(rt, uMoonDir);
        vec2 mp = vec2(dot(m, rt), dot(m, up));
        float R = 0.0150, disc = smoothstep(R, R * 0.94, ang);
        vec2 q = mp / R; float limb = sqrt(max(1.0 - dot(q, q), 0.0));
        float seas = smoothstep(0.42, 0.66, vn2(q * 1.9 + 3.0) * 0.65 + vn2(q * 5.0 + 1.0) * 0.35) * smoothstep(1.0, 0.55, length(q - vec2(-0.15, 0.2)));
        vec3 white = vec3(1.0, 0.985, 0.95);
        vec3 haze = vec3(0.0);
        haze += vec3(0.42, 0.62, 1.0) * (0.17 * exp(-ang * 26.0) + 0.030 * exp(-ang * 6.0));
        float s = (ang - 0.384) / 0.0135;
        haze += (vec3(1.0, 0.72, 0.52) * exp(-(s + 0.75) * (s + 0.75) * 1.7) * 0.55 + vec3(0.80, 0.93, 1.0) * exp(-max(s, -s * 2.2) * 0.55) * 0.85) * 0.034 * (0.72 + 0.28 * vn2(m.xz * 9.0));
        haze -= col * 0.35 * smoothstep(0.384, 0.35, ang) * smoothstep(0.05, 0.25, ang);
        float side = abs(mp.x) - 0.395, lvl = (m.y - uMoonDir.y) / 0.020;
        haze += vec3(0.95, 0.88, 0.80) * 0.075 * exp(-lvl * lvl) * (exp(-side * side * 5200.0) + 0.35 * exp(-max(side, 0.0) * 16.0) * step(0.0, side));
        haze += vec3(0.62, 0.72, 0.9) * 0.028 * exp(-abs(mp.x) * 62.0) * exp(-abs(mp.y) * 5.0) * step(ang, 0.6);
        // rays follow the field lines, which all meet at the magnetic zenith: finer ones than the picture can hold
        vec3 mz = vec3(0.0296, 0.9911, 0.1288); vec2 fr = vec2(dot(m, vec3(1.0, -0.03, 0.0)), dot(m, vec3(0.0, -0.13, 1.0))); float ph = atan(fr.y, fr.x), fall = smoothstep(0.99, 0.90, dot(m, mz));
        float r1 = vn2(vec2(ph * 46.0, uTime * 0.05)), r2 = vn2(vec2(ph * 118.0 + 7.0, uTime * 0.09)), r3 = vn2(vec2(ph * 260.0, uTime * 0.12));
        float ray = mix(1.0, 0.40 + 0.70 * r1 + 0.55 * r2 * r2 + 0.45 * r3 * r3, fall);
        float near_ = 0.0; vec3 am = m;
        if (uBow.w > 0.0) { // the curtains part round the ship like water round a bow, and pile up bright beside her
          float a = acos(clamp(dot(m, uBow.xyz), -1.0, 1.0)); vec3 e = (m - uBow.xyz * cos(a)) / max(sin(a), 0.02); float k = a / 0.62, g = exp(-k * k), d = a * (1.0 - 0.80 * uBow.w * g); am = normalize(uBow.xyz * cos(d) + e * sin(d)); am.y = max(am.y, 0.02); near_ = uBow.w * (0.75 * exp(-pow((a - 0.52) * 5.5, 2.0)) - 0.66 * exp(-a * a * 9.0)); }
        vec3 au = aurora(am, 0.0) * (1.0 + near_); au *= mix(ray, 1.0, 0.2 * smoothstep(0.6, 2.0, au.g));
        col += haze + au * uAur + aurora(m, 5.0) * uAur * 0.16;
        col = mix(col, white * 3.6 * (0.55 + 0.45 * limb) * (1.0 - 0.42 * seas), disc);
        col = mix(col, airGlow(m), exp(-y * 21.0) * 0.8);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(5600, 48, 32), mat);
  m.renderOrder = -1000; m.frustumCulled = false; m.name = 'sky';
  return m;
}

/** Stars (and their reflections): each star is stored twice, once mirrored below the horizon. */
export function polarStars(env, { count = 7000, radius = 5400, seed = 4 } = {}) {
  const rnd = mulberry32(seed), pos = new Float32Array(count * 6), rd = new Float32Array(count * 6), v = new THREE.Vector3();
  for (let i = 0; i < count;) {
    if (rnd() < 0.4) { // the faint ones crowd into the Milky Way
      const a = rnd() * Math.PI * 2, lat = (rnd() + rnd() + rnd() - 1.5) * 0.2;
      v.copy(MW_A).multiplyScalar(Math.cos(a)).addScaledVector(MW_B, Math.sin(a)).multiplyScalar(Math.sqrt(1 - lat * lat)).addScaledVector(MW_POLE, lat);
    } else { const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u); v.set(r * Math.cos(th), u, r * Math.sin(th)); }
    if (v.y < 0.03) continue;
    const mag = 0.05 * Math.pow(rnd() + 0.004, -0.62), t = rnd(), tint = t < 0.25 ? 0 : t > 0.85 ? 1 : 0.5; // few bright, many faint
    for (let k = 0; k < 2; k++) {
      const j = (i * 2 + k) * 3;
      pos[j] = v.x * radius; pos[j + 1] = (k ? -v.y : v.y) * radius; pos[j + 2] = v.z * radius;
      rd[j] = mag; rd[j + 1] = tint; rd[j + 2] = i % 97 / 97;
    }
    i++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aR', new THREE.BufferAttribute(rd, 3));
  const mat = clipShader({
    uniforms: { ...env.U, uPR: { value: Math.min(window.devicePixelRatio || 1, 2) } },
    vertexShader: /* glsl */`
      attribute vec3 aR; uniform float uTime, uPR; varying vec3 vCol;
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float ext = smoothstep(0.02, 0.30, abs(position.y) / ${radius.toFixed(1)}), size = clamp(1.0 + aR.x * 1.3, 1.0, 3.0) * uPR;
        float tw = 1.0 + 0.35 * sin(uTime * (1.5 + aR.z * 3.0) + aR.z * 60.0) * (1.0 - ext * 0.7);
        vCol = (aR.y < 0.25 ? vec3(0.72, 0.85, 1.25) : aR.y > 0.75 ? vec3(1.2, 0.92, 0.72) : vec3(1.0)) * min(aR.x, 2.2) * tw * mix(0.2, 1.0, ext) * 1.5;
        gl_PointSize = size + 1.0;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vCol * exp(-d * d * 3.2) * smoothstep(1.0, 0.7, d), 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.renderOrder = -990; p.frustumCulled = false; p.name = 'stars';
  return p;
}

const D = Math.PI / 180;

/** Mountains: three matte layers on a coarse relief of their true distances, plus the reflection of each. */
export function mountains(env, map, bytes) {
  const { cols, rows, layers, from, width, height } = RANGES, dist = new Uint16Array(bytes), pos = [], uv = [], idx = [], perDeg = width / 360;
  map.wrapS = THREE.RepeatWrapping;
  layers.forEach(([row, tall], l) => {
    for (const s of [1, -1]) {
      const base = pos.length / 3;
      for (let i = 0; i < rows; i++) for (let j = 0; j <= cols; j++) {
        const t = dist[(l * rows + i) * cols + (j % cols)], d = t < 3000 ? t : 3000 + (t - 3000) * 0.3, // inside the camera's reach; nobody can tell from here
          az = (j / cols * 360 - 180) * D, el = (from + (i / (rows - 1)) * tall / perDeg) * D;
        pos.push(Math.sin(az) * d, s * (1.7 + Math.tan(el) * d), -Math.cos(az) * d);
        uv.push(j / cols, (row + (1 - i / (rows - 1)) * (tall - 2) + 1) / height);
      }
      for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols; j++) { const a = base + i * (cols + 1) + j, b = a + cols + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    }
  });
  const mat = matte(env, map, /* glsl */`
    vec4 t = texture2D(uMap, vUv); if (t.a < 0.03) discard;
    vec3 k = t.rgb * t.rgb;
    vec3 col = k.r * uMoonCol * 0.36 + k.g * uSkyCol * 1.05 + k.b * uAurCol * uAur * 1.25;
    // their feet run out into the lit plain
    col = mix(col, uMoonCol * 0.058 + uSkyCol * 0.8 + uAurCol * uAur * 0.5, 0.9 * smoothstep(62.0, 3.0, abs(vW.y)));`);
  return quads(pos, uv, idx, mat, 'mountains');
}

/** Icebergs: upright cards with light that has travelled through the ice. */
export function icebergs(env, map) {
  const pos = [], uv = [], idx = [];
  for (const { deg: [l, r, b, t], dist, px: [x, y, w, h] } of BERGS.items) for (const s of [1, -1]) {
    const c = Math.cos((r - l) / 2 * D), n = 6, base = pos.length / 3; // gently bowed to follow the picture's projection
    for (let i = 0; i <= n; i++) { const az = (l + (r - l) * i / n) * D; for (const [el, v] of [[b, y + h - 1], [t, y + 1]]) { pos.push(Math.sin(az) * dist * c, s * (1.7 + Math.tan(el * D) * dist), -Math.cos(az) * dist * c); uv.push((x + w * i / n) / BERGS.width, v / BERGS.height); } }
    for (let i = 0; i < n; i++) { const a = base + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const mat = matte(env, map, /* glsl */`
    vec4 t = texture2D(uMap, vUv); if (t.a < 0.03) discard;
    vec3 a = t.rgb * t.rgb, b = texture2D(uMap, vUv + vec2(0.5, 0.0)).rgb; b *= b;
    vec3 col = a * uMoonCol * 0.50 + b * (uSkyCol * 0.9 + uAurCol * uAur * 0.6); col = mix(vec3(dot(col, vec3(0.25, 0.6, 0.15))), col, 0.72);`);
  return quads(pos, uv, idx, mat, 'icebergs');
}

function matte(env, map, body) {
  return clipShader({
    uniforms: { ...env.U, uMap: { value: map } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vW;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w;
        // @clip
        gl_Position = projectionMatrix * mvPosition; }`,
    // the clip chunk divides by the plane's screen derivative when coverage is on, which is zero on cards that face the gate
    fragmentShader: /* glsl */`
      #undef ALPHA_TO_COVERAGE
      ${env.GLSL}
      uniform sampler2D uMap; varying vec2 vUv; varying vec3 vW;
      void main(){
        ${body}
        gl_FragColor = vec4(polarAir(col, vW), clamp((t.a - 0.5) / max(fwidth(t.a), 0.02) + 0.5, 0.0, 1.0));
      }`,
    side: THREE.DoubleSide, alphaToCoverage: true, fog: false,
  });
}
function quads(pos, uv, idx, mat, name) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = -900; m.name = name;
  return m;
}
