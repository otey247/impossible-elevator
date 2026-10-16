import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';

/*
 * Night sky for the polar floor. Every element is mirror-aware: directions / positions below the
 * horizon show the reflection of the sky above, so the black ice (which simply lets the snow
 * surface open up) reveals a correct reflection without any extra render pass.
 */

const HASH = /* glsl */`
float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }
float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm2(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += vn2(p) * a; p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

// Milky Way great circle: pole and in-plane axes (tilted band rising from the left horizon)
const MW_POLE = new THREE.Vector3(0.55, 0.42, 0.72).normalize();
const MW_A = new THREE.Vector3().crossVectors(MW_POLE, new THREE.Vector3(0, 1, 0)).normalize();
const MW_B = new THREE.Vector3().crossVectors(MW_POLE, MW_A).normalize();

export function polarSky(U) {
  const mat = clipShader({
    uniforms: { ...U, uMwP: { value: MW_POLE }, uMwA: { value: MW_A }, uMwB: { value: MW_B } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vDir = normalize(position);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uAur;
      uniform vec3 uMoonDir, uFogCol, uMwP, uMwA, uMwB;
      varying vec3 vDir;
      ${HASH}
      void main(){
        vec3 d = normalize(vDir);
        vec3 m = vec3(d.x, abs(d.y), d.z);
        float y = m.y;
        vec3 col = mix(vec3(0.010, 0.020, 0.036), vec3(0.0016, 0.0034, 0.0095), pow(y, 0.42));
        // faint green airglow hugging the horizon
        col += vec3(0.002, 0.008, 0.004) * exp(-y * 9.0);
        // milky way: soft band with knotty structure and dark dust lanes
        float lat = dot(m, uMwP);
        vec2 bc = vec2(atan(dot(m, uMwB), dot(m, uMwA)), lat);
        float band = exp(-lat * lat * 38.0);
        float core = exp(-lat * lat * 160.0);
        float st = fbm2(bc * vec2(7.0, 22.0));
        float lanes = smoothstep(0.42, 0.62, fbm2(bc * vec2(5.0, 30.0) + 7.3)) * exp(-pow((lat - 0.015) * 18.0, 2.0));
        float bulge = exp(-pow((bc.x - 0.9) * 1.6, 2.0));
        col += vec3(0.020, 0.021, 0.026) * band * (0.35 + 0.9 * st) * (1.0 - 0.75 * lanes) * (0.6 + 0.6 * bulge);
        col += vec3(0.022, 0.020, 0.019) * core * st * (1.0 - lanes) * bulge;
        // the aurora lights the sky around it
        float ahead = smoothstep(-0.3, 0.9, -m.z);
        col += vec3(0.002, 0.011, 0.007) * exp(-pow((y - 0.16) / 0.16, 2.0)) * ahead * uAur;
        col += vec3(0.004, 0.0015, 0.005) * exp(-pow((y - 0.45) / 0.25, 2.0)) * ahead * uAur;
        // moon, its glow and a 22 degree ice-crystal halo
        float cm = clamp(dot(m, uMoonDir), -1.0, 1.0);
        float ang = acos(cm);
        float disc = smoothstep(0.0062, 0.0052, ang);
        vec2 mp = vec2(dot(m, normalize(cross(uMoonDir, vec3(0, 1, 0)))), m.y - uMoonDir.y) / 0.0062;
        float maria = vn2(mp * 1.6 + 3.0) * 0.6 + vn2(mp * 4.0) * 0.4;
        col += vec3(3.4, 3.5, 3.6) * disc * (0.78 + 0.3 * smoothstep(0.35, 0.7, maria));
        col += vec3(0.2, 0.22, 0.27) * exp(-ang * 30.0) + vec3(0.03, 0.034, 0.048) * exp(-ang * 6.0);
        float halo = exp(-pow((ang - 0.386) / 0.011, 2.0));
        col += vec3(0.016, 0.017, 0.021) * halo + vec3(0.008, 0.005, 0.003) * exp(-pow((ang - 0.372) / 0.008, 2.0)) + vec3(0.004, 0.006, 0.01) * exp(-pow((ang - 0.405) / 0.02, 2.0));
        col *= 1.0 - 0.25 * smoothstep(0.38, 0.1, ang) * (1.0 - exp(-ang * 24.0)); // darker inside the halo
        // horizon haze
        col = mix(col, uFogCol, exp(-y * 28.0) * 0.85);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(3900, 64, 32), mat);
  m.renderOrder = -1000;
  m.frustumCulled = false;
  m.name = 'sky';
  return m;
}

/** Stars (and their reflections): each star is stored twice, once mirrored below the horizon. */
export function polarStars(U, { count = 7000, radius = 3700, seed = 4 } = {}) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 2 * 3), rd = new Float32Array(count * 2 * 4);
  const v = new THREE.Vector3();
  let i = 0;
  while (i < count) {
    if (rnd() < 0.35) {
      // concentrate faint stars in the Milky Way band
      const a = rnd() * Math.PI * 2, lat = (rnd() + rnd() + rnd() - 1.5) * 0.18;
      v.copy(MW_A).multiplyScalar(Math.cos(a)).addScaledVector(MW_B, Math.sin(a)).multiplyScalar(Math.sqrt(1 - lat * lat)).addScaledVector(MW_POLE, lat);
    } else {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      v.set(r * Math.cos(th), u, r * Math.sin(th));
    }
    if (v.y < 0.01) continue;
    const mag = Math.pow(rnd(), 7) * 3.2 + 0.18;
    const t = rnd(), tint = t < 0.18 ? 0.0 : t > 0.86 ? 1.0 : 0.5;
    for (let k = 0; k < 2; k++) {
      const j = i * 2 + k;
      pos[j * 3] = v.x * radius; pos[j * 3 + 1] = (k ? -v.y : v.y) * radius; pos[j * 3 + 2] = v.z * radius;
      rd[j * 4] = mag; rd[j * 4 + 1] = tint; rd[j * 4 + 2] = rnd(); rd[j * 4 + 3] = k;
    }
    i++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aR', new THREE.BufferAttribute(rd, 4));
  const mat = clipShader({
    uniforms: { ...U, uPR: { value: Math.min(window.devicePixelRatio || 1, 2) } },
    vertexShader: /* glsl */`
      attribute vec4 aR;
      uniform float uTime, uPR;
      varying vec3 vCol;
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float el = abs(position.y) / 3700.0;
        float ext = smoothstep(0.0, 0.18, el);
        float tw = 1.0 + 0.45 * sin(uTime * (2.0 + aR.z * 5.0) + aR.z * 60.0) * (1.0 - ext * 0.6);
        vec3 tint = aR.y < 0.25 ? vec3(0.75, 0.85, 1.25) : (aR.y > 0.75 ? vec3(1.25, 0.95, 0.72) : vec3(1.0));
        vCol = tint * aR.x * tw * mix(0.25, 1.0, ext) * 0.9;
        gl_PointSize = uPR * (1.2 + aR.x * 0.9);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vCol * a * a, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.renderOrder = -990;
  p.frustumCulled = false;
  p.name = 'stars';
  return p;
}

function catmull(ctrl, n) {
  const out = [];
  const seg = ctrl.length - 1;
  for (let k = 0; k <= n; k++) {
    const u = (k / n) * seg, i = Math.min(seg - 1, Math.floor(u)), t = u - i;
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(seg, i + 2)];
    const t2 = t * t, t3 = t2 * t;
    const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
  }
  return out;
}

/**
 * Aurora curtains: vertical ribbons following curves in the sky, folding and rippling in the
 * vertex shader; sharp bright lower border, green body, magenta tops, drifting rays.
 * Each curtain also has a mirrored copy (for the black ice). curtains: [{ pts, y0, h, k, seed }]
 */
export function auroraCurtains(U, curtains) {
  const P = [], UV = [], NR = [], K = [], M = [], idx = [];
  for (const c of curtains) {
    const pts = catmull(c.pts, c.n || 260);
    let len = 0;
    const along = [0];
    for (let i = 1; i < pts.length; i++) { len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); along.push(len); }
    const y0f = typeof c.y0 === 'function' ? c.y0 : () => c.y0;
    const hf = typeof c.h === 'function' ? c.h : () => c.h;
    for (const mir of [0, 1]) {
      const base = P.length / 3;
      for (let i = 0; i < pts.length; i++) {
        const u = i / (pts.length - 1), y0 = y0f(u), hh = hf(u);
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        for (const v of [0, 1]) {
          P.push(pts[i][0], y0 + v * hh, pts[i][1]);
          UV.push(along[i], v);
          NR.push(-tz, tx);
          K.push(c.k, c.seed, len, hh);
          M.push(mir);
        }
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const q = base + i * 2;
        idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('aNr', new THREE.Float32BufferAttribute(NR, 2));
  g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 4));
  g.setAttribute('aMir', new THREE.Float32BufferAttribute(M, 1));
  g.setIndex(idx);
  const mat = clipShader({
    uniforms: { ...U },
    vertexShader: /* glsl */`
      attribute vec2 aUV; attribute vec2 aNr; attribute vec4 aK; attribute float aMir;
      uniform float uTime;
      varying vec2 vUV; varying vec4 vK; varying float vEdge; varying float vEl;
      void main(){
        float s = aUV.x, v = aUV.y, sd = aK.y;
        float t = uTime;
        // travelling folds (bigger toward the top), plus a slow sway of the whole curtain
        float fold = sin(s * 0.0019 + t * 0.045 + sd) * 210.0 + sin(s * 0.0052 - t * 0.085 + sd * 2.3) * 85.0 + sin(s * 0.0125 + t * 0.19 + sd * 4.1) * 28.0;
        float dfold = cos(s * 0.0019 + t * 0.045 + sd) * 0.0019 * 210.0 + cos(s * 0.0052 - t * 0.085 + sd * 2.3) * 0.0052 * 85.0 + cos(s * 0.0125 + t * 0.19 + sd * 4.1) * 0.0125 * 28.0;
        vec3 n = vec3(aNr.x, 0.0, aNr.y);
        vec3 tg = vec3(aNr.y, 0.0, -aNr.x);
        vec3 p = position + n * fold * (0.7 + 0.5 * v);
        p.y += sin(s * 0.0033 + t * 0.11 + sd) * 60.0 * (1.0 - 0.5 * v);
        if (aMir > 0.5) p.y = -p.y;
        // local surface normal after folding: brighter where the curtain is seen edge-on
        vec3 sn = normalize(n - tg * dfold * (0.7 + 0.5 * v));
        vec3 toCam = normalize(cameraPosition - p);
        vEdge = 1.0 - abs(dot(sn, toCam));
        vEl = abs(toCam.y);
        vUV = aUV; vK = aK;
        vec4 mvPosition = viewMatrix * modelMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uAur;
      varying vec2 vUV; varying vec4 vK; varying float vEdge; varying float vEl;
      ${HASH}
      void main(){
        float s = vUV.x, v = vUV.y, t = uTime, sd = vK.y;
        // vertical rays: several octaves of 1D noise drifting along the curtain (dark gaps between)
        float r1 = vn1(s * 0.018 + t * 0.35 + sd * 10.0);
        float r2 = vn1(s * 0.06 - t * 0.9 + sd * 3.0);
        float r3 = vn1(s * 0.19 + t * 2.1);
        float rays = 0.1 + 1.45 * pow(r1, 2.2) + 0.6 * r2 * r2 * r2 + 0.3 * r3 * r3;
        // patchy brightness that slowly pulses along the arc
        float patchv = 0.1 + 0.95 * smoothstep(0.3, 0.8, vn1(s * 0.0011 - t * 0.05 + sd)) + 0.35 * smoothstep(0.55, 0.9, vn1(s * 0.0042 + t * 0.12 + sd * 5.0));
        float lower = smoothstep(0.0, 0.012 + 0.02 * r2, v);
        float prof = lower * (exp(-v * 4.2) + 0.7 * exp(-v * 32.0) + 0.08 * exp(-v * 1.3)) * smoothstep(1.0, 0.55, v);
        float topv = smoothstep(0.28, 0.55, v) * smoothstep(1.0, 0.62, v);
        float ends = smoothstep(0.0, 0.1, s / vK.z) * smoothstep(1.0, 0.88, s / vK.z);
        vec3 cLow = vec3(0.5, 1.0, 0.66);
        vec3 cMid = vec3(0.06, 1.0, 0.4);
        vec3 col = mix(cLow, cMid, smoothstep(0.0, 0.1, v));
        col = mix(col, vec3(0.04, 0.7, 0.52), smoothstep(0.18, 0.4, v) * 0.5);
        col = mix(col, vec3(1.0, 0.32, 0.72), (1.0 - smoothstep(0.0, 0.025, v)) * 0.5 * r3);
        float struct_ = rays * patchv * ends * (0.3 + 1.6 * pow(vEdge, 2.5)) * vK.x * uAur;
        vec3 c = col * prof * struct_ + vec3(0.62, 0.1, 0.55) * topv * 0.13 * (0.4 + 0.6 * r1) * patchv * ends * vK.x * uAur;
        c *= smoothstep(0.0, 0.06, vEl); // extinction at the horizon
        c *= 0.95;
        c = c / (1.0 + 0.25 * c); // keep the brightest knots from blowing out
        gl_FragColor = vec4(c, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = -980;
  m.name = 'aurora';
  return m;
}
