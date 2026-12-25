import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';

/* Things in the air: snow snaking over the ground, floating ice crystals, haze that holds light. */

/** Spindrift: grains in a box that follows the eye, streaming downwind in snakes a hand high. */
export function spindrift(env, { count, box = 34 }) {
  const rnd = mulberry32(61), p = new Float32Array(count * 3), r = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) { p[i * 3] = rnd() * box; p[i * 3 + 1] = Math.pow(rnd(), 3.2); p[i * 3 + 2] = rnd() * box; r[i * 2] = rnd(); r[i * 2 + 1] = rnd(); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(p, 3)); g.setAttribute('aR', new THREE.InstancedBufferAttribute(r, 2)); g.instanceCount = count;
  const m = new THREE.Mesh(g, clipShader({
    uniforms: { ...env.U, uBox: { value: box } },
    vertexShader: /* glsl */`
      attribute vec3 aP; attribute vec2 aR; uniform float uTime, uWind, uBox; uniform vec3 uWindDir, uMoonDir, uMoonCol, uSkyCol, uAurCol; uniform float uAur; varying vec2 vC; varying vec3 vCol;
      float h(vec2 q){ vec3 a = fract(vec3(q.xyx) * 0.1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
      float n(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        float sp = 2.6 + aR.x * 2.4; vec3 q = aP; q.xz += uWindDir.xz * uTime * sp;
        q.xz = mod(q.xz - cameraPosition.xz, uBox) - uBox * 0.5; vec2 w = q.xz + cameraPosition.xz;
        vec2 wc = vec2(dot(w, uWindDir.xz), dot(w, vec2(-uWindDir.z, uWindDir.x)));
        wc.y += (n(vec2(wc.x * 0.16 - uTime * 0.3, wc.y * 0.2)) - 0.5) * 3.0;
        float snake = smoothstep(0.48, 0.82, n(vec2(wc.x * 0.10 - uTime * 0.34, wc.y * 0.75))) * smoothstep(0.15, 0.7, uWind + 0.12);
        vec3 P = vec3(w.x, 0.02 + q.y * 0.55 + 0.05 * sin(uTime * 3.0 + aR.y * 40.0), w.y); float d = distance(P, cameraPosition);
        vec4 a = viewMatrix * vec4(P, 1.0); vec3 vd = mat3(viewMatrix) * uWindDir; vec2 dir = normalize(vd.xy + 1e-4);
        float s = 0.0035 + 0.0035 * aR.y; s = max(s, d * 0.0007);
        vec4 mvPosition = a; mvPosition.xy += dir * position.x * s * (1.5 + 5.0 * length(vd.xy)) + vec2(-dir.y, dir.x) * position.y * s;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float fwd = pow(max(dot(normalize(P - cameraPosition), uMoonDir), 0.0), 3.0);
        vC = position.xy; vCol = (uMoonCol * (0.10 + 0.55 * fwd) + (uSkyCol + uAurCol * uAur) * 0.9) * snake * smoothstep(uBox * 0.5, uBox * 0.28, d) * smoothstep(0.5, 1.4, d) * 0.8;
      }`,
    fragmentShader: 'varying vec2 vC; varying vec3 vCol; void main(){ float a = max(1.0 - dot(vC, vC), 0.0); gl_FragColor = vec4(vCol * a, 1.0); }',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  m.frustumCulled = false; m.renderOrder = 12; m.name = 'spindrift';
  return m;
}

/** Diamond dust: crystals sinking through still air, each lighting up as it tumbles past the moon's angle. */
export function diamondDust(env, { count, box = 22 }) {
  const rnd = mulberry32(62), p = new Float32Array(count * 3), r = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) { for (let k = 0; k < 3; k++) p[i * 3 + k] = rnd() * box; r[i * 2] = rnd(); r[i * 2 + 1] = rnd(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aR', new THREE.BufferAttribute(r, 2));
  const m = new THREE.Points(g, clipShader({
    uniforms: { ...env.U, uBox: { value: box }, uPR: { value: Math.min(window.devicePixelRatio || 1, 2) } },
    vertexShader: /* glsl */`
      attribute vec2 aR; uniform float uTime, uBox, uPR, uAur; uniform vec3 uWindDir, uMoonDir, uMoonCol; varying vec3 vCol;
      void main(){
        vec3 q = position + vec3(uWindDir.x * 0.16, -0.07 - 0.05 * aR.x, uWindDir.z * 0.16) * uTime; q += vec3(sin(uTime * 0.4 + aR.x * 30.0), 0.0, cos(uTime * 0.35 + aR.y * 30.0)) * 0.25;
        q = mod(q - cameraPosition, uBox) - uBox * 0.5 + cameraPosition; float d = distance(q, cameraPosition);
        vec4 mvPosition = viewMatrix * vec4(q, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition; gl_PointSize = uPR * clamp(9.0 / d, 1.4, 2.6);
        float fwd = pow(max(dot((q - cameraPosition) / d, uMoonDir), 0.0), 2.5), glint = pow(max(sin(uTime * (0.6 + aR.x * 1.2) + aR.y * 70.0), 0.0), 26.0);
        vCol = (uMoonCol * (0.16 + 1.5 * fwd) + vec3(0.02, 0.16, 0.09) * uAur) * glint * step(0.0, q.y) * smoothstep(uBox * 0.5, uBox * 0.3, d) * smoothstep(0.4, 1.2, d) * 1.3;
      }`,
    fragmentShader: 'varying vec3 vCol; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vCol * smoothstep(1.0, 0.1, d), 1.0); }',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  }));
  m.frustumCulled = false; m.renderOrder = 13; m.name = 'diamond-dust';
  return m;
}

/** Breath: at forty below it hangs in front of the face, drifts off and sinks. */
export function breath(env) {
  const EACH = 6, N = EACH * 2, p = new Float32Array(N * 4), v = new Float32Array(N * 4), fwd = new THREE.Vector3(), at = new THREE.Vector3(); for (let i = 0; i < N; i++) p[i * 4 + 3] = -99;
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); g.instanceCount = N;
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(p, 4)); g.setAttribute('aV', new THREE.InstancedBufferAttribute(v, 4));
  const m = new THREE.Mesh(g, clipShader({
    uniforms: { ...env.U }, transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */`
      attribute vec4 aP, aV; uniform float uTime; varying vec2 vC; varying vec3 vI; varying vec3 vW; // aP: mouth, second; aV: the way it went, seed
      void main(){
        float age = uTime - aP.w, u = age / 3.4; vC = position.xy; vI = vec3(u, aV.w, 0.0); if (u < 0.0 || u > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float gone = 1.0 - exp(-age * 2.6), s = 0.035 + 0.20 * gone + 0.07 * age; vW = aP.xyz + aV.xyz * gone * (0.35 + 0.35 * aV.w) + vec3(0.05 * age, 0.05 * gone - 0.012 * age * age, 0.035 * age);
        vec4 mvPosition = viewMatrix * vec4(vW, 1.0); mvPosition.xy += position.xy * s; vI.z = smoothstep(0.12, 0.45, -mvPosition.z);
        // @clip
        gl_Position = projectionMatrix * mvPosition; }`,
    fragmentShader: /* glsl */`
      varying vec2 vC; varying vec3 vI; varying vec3 vW;
      ${env.GLSL}
      void main(){
        vec2 q = vC * 1.2 + vI.y * 29.0; q += (vec2(pN2(q * 1.3 + uTime * 0.3), pN2(q * 1.3 + 9.0 - uTime * 0.2)) - 0.5) * 1.1; float f = pN2(q * 1.7) * 0.55 + pN2(q * 4.1) * 0.3 + pN2(q * 9.0) * 0.15, u = vI.x;
        float a = smoothstep(1.0, 0.0, length(vC) + (f - 0.5) * 0.7) * smoothstep(0.15 + 0.35 * u, 0.85, f + 0.2) * smoothstep(0.0, 0.10, u) * pow(1.0 - u, 1.6) * vI.z * 0.13;
        float c = max(dot(normalize(vW - cameraPosition), uMoonDir), 0.0); vec3 dd = vW - uDoorPos;
        gl_FragColor = vec4((uMoonCol * (0.09 + 0.4 * c * c * c) + uSkyCol + (uAurCol * uAur + vec3(0.004, 0.05, 0.024) * uShine) * 1.3 + uDoorCol * 0.5 / (1.0 + dot(dd, dd))) * a, a); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 15; m.name = 'breath';
  let next = 2.5, slot = 0;
  const update = (dt, t, { isCurrent, camera }) => {
    if (!isCurrent || (next -= dt) > 0) return;
    next = 4.2 + 1.4 * Math.random(); camera.getWorldDirection(fwd); at.copy(camera.position).addScaledVector(fwd, 0.16); at.y -= 0.14;
    for (let i = 0; i < EACH; i++) { const k = slot * EACH + i; p.set([at.x, at.y, at.z, t + i * 0.13], k * 4); v.set([fwd.x + (Math.random() - 0.5) * 0.3, fwd.y * 0.6 - 0.22 + (Math.random() - 0.5) * 0.2, fwd.z + (Math.random() - 0.5) * 0.3, Math.random()], k * 4); }
    slot = 1 - slot; g.attributes.aP.needsUpdate = g.attributes.aV.needsUpdate = true;
  };
  return { mesh: m, update };
}

/** Haze for the volume pass: a thin cold layer on the ice, drifting, lit by moon, sky and lamps: hers, wherever she is, and the one by the gangway. */
export function polarHaze(env, camp) {
  return {
    far: 130, steps: 22, light: env.moon, uniforms: { ...env.U },
    glsl: /* glsl */`${env.GLSL.replaceAll('cameraPosition', 'uView[3].xyz')}
      vec4 volumeAt(vec3 p, vec3 rd){
        float y = abs(p.y); vec2 w = vec2(dot(p.xz, uWindDir.xz), dot(p.xz, vec2(-uWindDir.z, uWindDir.x)));
        float wisp = textureLod(uSnowT, vec2(w.x * 0.012 - uTime * 0.006, w.y * 0.045 + y * 0.03), 2.0).b;
        float dens = 0.0007 + 0.0045 * exp(-y * 0.42) * smoothstep(0.15, 0.75, wisp) + 0.010 * exp(-y * 2.6) * smoothstep(0.35, 0.8, wisp) * (0.4 + uWind);
        float c = max(dot(rd, uMoonDir), 0.0), phase = 0.05 + 0.10 * pow(c, 3.0) + 0.55 * pow(c, 24.0);
        vec3 s = uMoonCol * vec3(0.62, 0.82, 1.0) * phase * sunVisible(p) + uSkyCol * 0.8 + uAurCol * uAur * 0.7;
        float glow = 0.0;
        vec3 a = p - uLampA, b = p - uLampB, c_ = p - vec3(${camp.p.toArray().map((v) => v.toFixed(2)).join(', ')}), h = p - uHull.xyz - vec3(0.0, 9.0, 0.0);
        glow = (2.4 / (0.35 + dot(a, a)) + uAway * 1.6 / (0.6 + dot(b, b)) + ${camp.s.toFixed(2)} / (0.35 + dot(c_, c_))) * uLampK;
        vec3 dd = p - uDoorPos; vec3 warm = uLampCol * 0.055 * glow + uDoorCol * 0.6 / (0.8 + dot(dd, dd));
        s += vec3(0.05, 0.95, 0.45) * uShine * 26.0 / (40.0 + dot(h, h));
        return vec4(s * dens + warm * (dens + 0.004), dens);
      }`,
  };
}
