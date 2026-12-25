import * as THREE from 'three';
import { clipShader } from '../common.js';

/*
 * The aurora she sails through. Two pairs of curtains stand up at her bow like a wave, slide along her sides and
 * trail off behind, folding slowly where she has been. The rays stay put in the air: it is she who moves.
 */
const LONG = 170; // metres of wake

export function buildWake(env) {
  const high = env.quality === 'high', N = high ? 84 : 52, R = 7, bands = [[1, 0], [-1, 0], [1, 1], [-1, 1]], count = bands.length * N * R;
  const base = new Float32Array(count * 3), out = new Float32Array(count * 3), info = new Float32Array(count * 4), idx = [];
  const at = (b, i, j) => (b * N + i) * R + j, back = (i) => LONG * (i / (N - 1)) ** 1.5;
  bands.forEach(([side, layer], b) => { for (let i = 0; i < N; i++) for (let j = 0; j < R; j++) { info.set([(j / (R - 1)) ** 1.4, 0, 0, side * (1 + layer)], at(b, i, j) * 4); if (i < N - 1 && j < R - 1) { const k = at(b, i, j), m = at(b, i + 1, j); idx.push(k, m, k + 1, k + 1, m, m + 1); } } });
  const g = new THREE.BufferGeometry(), dyn = (a, k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', dyn(base, 3)); g.setAttribute('aOut', dyn(out, 3)); g.setAttribute('aInfo', dyn(info, 4)); g.setIndex(idx);
  const U = { uGlow: { value: 0 } };
  const curtain = (flip) => {
    const m = new THREE.Mesh(g, clipShader({
      uniforms: { ...env.U, ...U }, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      vertexShader: /* glsl */`
        attribute vec3 aOut; attribute vec4 aInfo; uniform float uTime; varying vec3 vW; varying vec4 vI;
        float h(vec2 q){ vec3 a = fract(vec3(q.xyx) * 0.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
        float n(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main(){
          // aInfo: height up the curtain, place along the wake (fixed in the air), brightness, side and layer
          float v = aInfo.x, s = aInfo.y, far = aOut.y, l = abs(aInfo.w) - 1.0, k = aInfo.w * 7.0;
          float fold = (n(vec2(s * 0.085 + k, uTime * 0.11)) - 0.5) * (1.0 + far * 0.13) * 1.3 + (n(vec2(s * 0.30 - k, uTime * 0.23 + v * 0.7)) - 0.5) * (0.5 + far * 0.045) * (0.6 + v);
          float tall = (11.0 + 7.0 * l) * (0.62 + 0.75 * n(vec2(s * 0.10 + k, uTime * 0.07))) * smoothstep(-6.0, 26.0, far);
          vW = position; vW.xz += aOut.xz * (fold + v * v * 4.5); vW.y += v * tall + (n(vec2(s * 0.16 + k, uTime * 0.15)) - 0.5) * 1.6;
          vW.y = max(vW.y, 0.25 + v * tall); ${flip ? 'vW.y = -vW.y;' : ''} vI = aInfo;
          vec4 mvPosition = viewMatrix * vec4(vW, 1.0);
          // @clip
          gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`
        uniform float uGlow; varying vec3 vW; varying vec4 vI;
        ${env.GLSL}
        void main(){
          float v = vI.x, s = vI.y, k = vI.w * 13.0, t = uTime; vec3 V = cameraPosition - vW; float d = length(V); V /= d;
          vec3 nn = normalize(cross(dFdx(vW), dFdy(vW))); float edge = 1.0 / (0.30 + abs(dot(nn, V))); // a fold seen along itself is deeper light
          float q = pN2(vec2(s * 0.45 + k, t * 0.10)), r1 = pN2(vec2(s * 1.5 + q * 1.5 + k, t * 0.22)), r2 = pN2(vec2(s * 5.0 - k, t * 0.45)), r3 = pN2(vec2(s * 15.0 + k, t * 0.6)) * smoothstep(60.0, 15.0, d);
          float ray = 0.16 + 0.95 * r1 * r1 + 0.55 * r2 * r2 + 0.30 * r3 * r3, reach = 0.45 + 0.9 * r1, foot = 0.05 * r1 + 0.03 * r2;
          float low = smoothstep(foot, foot + 0.07, v) * exp(-max(v - foot, 0.0) * 4.6 / reach), top = smoothstep(0.02, 0.35, v) * exp(-v * 2.4 / reach) * (1.0 - smoothstep(0.7, 1.0, v));
          vec3 c = vec3(0.035, 1.0, 0.34) * low + vec3(0.02, 0.42, 0.42) * top * 0.45 + vec3(0.36, 0.13, 0.70) * top * smoothstep(0.25, 0.7, v) * 0.55;
          c += vec3(0.62, 0.05, 0.40) * smoothstep(foot - 0.03, foot + 0.03, v) * smoothstep(foot + 0.10, foot + 0.03, v) * r1 * 0.22; // nitrogen at the hem
          float a = uGlow * vI.z * ray * min(edge, 2.6) * smoothstep(2.0, 9.0, d) * uAur;
          ${flip ? 'if (vW.y > 0.0) discard; a *= 0.8;' : ''}
          gl_FragColor = vec4(c * a * 0.62, 1.0); }`,
    }));
    m.frustumCulled = false; m.renderOrder = flip ? 5 : 14; m.visible = false; m.name = flip ? 'wake-reflection' : 'wake'; return m;
  };
  const objects = [curtain(false)]; if (env.quality !== 'low') objects.push(curtain(true)); // the mirrored one goes under the ice, which is drawn over it

  const p = new THREE.Vector3(), a = {}, sm = THREE.MathUtils.smoothstep, tr = {};
  /** Lay the curtains round her as she lies at second t. */
  const update = (t, course, frame, strength) => {
    U.uGlow.value = strength; for (const m of objects) m.visible = strength > 0.002;
    if (!objects[0].visible) return;
    const { way } = course.at(t, a), e = frame.elements, hx = e[0], hz = e[2], hl = Math.hypot(hx, hz);
    for (let i = 0; i < N; i++) {
      const d = back(i), w = way + 19 - d, astern = sm(d, 22, 48); course.trail(w, tr);
      p.set(19 - d, 0, 0).applyMatrix4(frame); // alongside her: her own axis; behind her: the way she came
      const x = p.x + (tr.x - p.x) * astern, y = p.y + (tr.y - p.y) * astern, z = p.z + (tr.z - p.z) * astern, tx = hx / hl + (tr.tx - hx / hl) * astern, tz = hz / hl + (tr.tz - hz / hl) * astern;
      const lum = sm(d, 0, 9) * Math.exp(-d / 85) * (1 - sm(d, LONG * 0.8, LONG)) * sm(w, -20 + 12 * astern, 12);
      bands.forEach(([side, layer], b) => {
        const o = side * (0.6 + 7.2 * (1 - Math.exp(-d / 10)) + 0.085 * d + layer * (2.5 + 5 * sm(d, 4, 40) + 0.06 * d)), lift = -1.6 + 1.8 * sm(d, 0, 20) + 0.035 * d + layer * 2.2;
        for (let j = 0; j < R; j++) { const k = at(b, i, j); base[k * 3] = x - tz * o; base[k * 3 + 1] = y + lift; base[k * 3 + 2] = z + tx * o; out[k * 3] = -tz * side; out[k * 3 + 1] = d; out[k * 3 + 2] = tx * side; info[k * 4 + 1] = w; info[k * 4 + 2] = lum * (layer ? 0.6 : 1); }
      });
    }
    g.attributes.position.needsUpdate = g.attributes.aOut.needsUpdate = g.attributes.aInfo.needsUpdate = true;
  };
  return { objects, update };
}
