import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';

/** Sky seen through canopy gaps: bright, warm toward the low sun, fogged at the horizon. */
export function forestSky(env) {
  const mat = clipShader({
    uniforms: { ...env.U },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vDir = normalize(position);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${env.GLSL}
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        vec3 top = vec3(0.22, 0.42, 0.85) * 1.45;
        vec3 hor = vec3(0.86, 0.88, 0.84) * 1.4;
        vec3 col = mix(hor, top, pow(y, 0.6));
        float s = max(dot(d, uSunDir), 0.0);
        col += vec3(1.0, 0.82, 0.56) * (pow(s, 14.0) * 0.9 + pow(s, 120.0) * 4.0);
        col += vec3(30.0, 26.0, 20.0) * smoothstep(0.9996, 0.99975, s);
        vec3 wp = cameraPosition + d * 1800.0;
        float f = fogAmount(vec3(wp.x, cameraPosition.y + d.y * 1800.0, wp.z)) * 0.6;
        // below ~35 degrees there is only more forest: deep blue-green haze
        f = max(f, 1.0 - smoothstep(0.25, 0.75, d.y));
        col = mix(col, fogColorFor(d), f);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(2400, 48, 24), mat);
  m.renderOrder = -1000;
  m.frustumCulled = false;
  return m;
}

/**
 * Volumetric light shafts: instanced cylindrical billboards aligned with the sun direction,
 * starting at each pool on the ground. Additive, Mie-boosted toward the sun, fading in fog.
 */
export function lightShafts(env, shafts, noiseTex) {
  const base = new THREE.PlaneGeometry(2, 1, 1, 12);
  base.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  const start = new Float32Array(shafts.length * 3), par = new Float32Array(shafts.length * 4);
  shafts.forEach((s, i) => {
    start.set([s.x, s.y, s.z], i * 3);
    par.set([s.len, s.w, s.k, s.ph], i * 4);
  });
  g.setAttribute('aStart', new THREE.InstancedBufferAttribute(start, 3));
  g.setAttribute('aPar', new THREE.InstancedBufferAttribute(par, 4));
  g.instanceCount = shafts.length;
  const mat = clipShader({
    uniforms: { ...env.U, uNoise: { value: noiseTex }, uGain: { value: 1.0 } },
    vertexShader: /* glsl */`
      ${env.GLSL}
      attribute vec3 aStart; attribute vec4 aPar;
      varying vec2 vUv; varying vec3 vW; varying float vFace; varying vec4 vPar;
      void main(){
        vec3 axis = uSunDir;
        vec3 p = aStart + axis * (position.y * aPar.x);
        vec3 toCam = normalize(cameraPosition - p);
        vec3 side = normalize(cross(axis, toCam));
        float w = aPar.y * (1.25 - 0.35 * position.y);
        p += side * position.x * w;
        vUv = position.xy; vW = p; vPar = aPar;
        vFace = 1.0 - abs(dot(toCam, axis));
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${env.GLSL}
      uniform sampler2D uNoise; uniform float uGain;
      varying vec2 vUv; varying vec3 vW; varying float vFace; varying vec4 vPar;
      void main(){
        float x = vUv.x, y = vUv.y;
        float core = exp(-x * x * 4.0) - 0.02;
        float vf = smoothstep(0.0, 0.05, y) * (1.0 - smoothstep(0.35, 1.0, y));
        float dens = 0.12 + 0.88 * exp(-max(vW.y, 0.0) * 0.075);
        float n = texture2D(uNoise, vec2(x * 0.12 + vPar.w, y * 2.2 * vPar.x / 60.0 - uTime * 0.012)).g;
        float n2 = texture2D(uNoise, vec2(x * 0.07 - vPar.w, y * 0.6 + uTime * 0.006)).r;
        float streak = 0.35 + 1.1 * n * (0.6 + 0.8 * n2);
        vec3 vd = normalize(vW - cameraPosition);
        float cs = max(dot(vd, uSunDir), 0.0);
        float mie = 0.5 + 0.8 * pow(cs, 8.0) + 0.3 * pow(cs, 2.0);
        float dist = length(vW - cameraPosition);
        float near = smoothstep(0.5, 5.0, dist);
        float a = max(core, 0.0) * vf * dens * streak * mie * vPar.z * pow(vFace, 0.5) * near * uGain;
        a *= 1.0 - fogAmount(vW) * 0.95;
        gl_FragColor = vec4(uSunCol * a * 0.042, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  return m;
}

/** Dust / pollen motes wrapping around the viewer, glowing where they cross sunlight. */
export function dustMotes(env, { count = 2600, box = 26, height = 16, seed = 5 } = {}) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), rd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rnd() * box; pos[i * 3 + 1] = rnd() * height; pos[i * 3 + 2] = rnd() * box;
    rd[i * 4] = rnd(); rd[i * 4 + 1] = rnd(); rd[i * 4 + 2] = rnd(); rd[i * 4 + 3] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aRnd', new THREE.BufferAttribute(rd, 4));
  const mat = clipShader({
    uniforms: { ...env.U, uBox: { value: box }, uHeight: { value: height }, uScale: { value: 600 } },
    vertexShader: /* glsl */`
      ${env.GLSL}
      attribute vec4 aRnd;
      uniform float uBox, uHeight, uScale;
      varying vec3 vCol; varying float vA;
      void main(){
        vec3 p = position;
        float t = uTime;
        p += vec3(0.18, 0.03, 0.08) * t * (0.4 + aRnd.x);
        p += vec3(sin(t * (0.2 + aRnd.y * 0.3) + aRnd.z * 30.0), sin(t * (0.15 + aRnd.x * 0.2) + aRnd.w * 20.0) * 0.6, cos(t * (0.18 + aRnd.z * 0.25) + aRnd.y * 25.0)) * 0.6;
        vec3 c = cameraPosition;
        p.xz = mod(p.xz - c.xz + uBox * 0.5, uBox) + c.xz - uBox * 0.5;
        p.y = mod(p.y - c.y + uHeight * 0.35, uHeight) + c.y - uHeight * 0.35;
        p.y = max(p.y, 0.05);
        float g = canopyGobo(p);
        vec3 vd = normalize(p - c);
        float cs = max(dot(vd, uSunDir), 0.0);
        float mie = 0.4 + 2.5 * pow(cs, 6.0);
        float tw = 0.45 + 0.55 * sin(t * (2.0 + aRnd.w * 5.0) + aRnd.x * 40.0);
        float edge = smoothstep(uBox * 0.5, uBox * 0.5 - 4.0, length(p.xz - c.xz));
        vCol = (uSunCol * g * mie * tw * 0.09 + uFogCol * 0.25) * edge;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float sz = (0.012 + aRnd.y * 0.022);
        gl_PointSize = clamp(sz * uScale / max(-mvPosition.z, 0.1), 1.0, 9.0);
        vA = smoothstep(0.3, 1.2, -mvPosition.z);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying float vA;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float d = dot(c, c) * 4.0;
        float a = exp(-d * 3.0) * vA;
        gl_FragColor = vec4(vCol * a, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = 6;
  return p;
}

/** Low drifting mist banks: vertical soft billboards, lit by the canopy gobo. */
export function mistBanks(env, items, noiseTex) {
  const base = new THREE.PlaneGeometry(1, 1, 1, 1);
  base.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.attributes.position);
  g.setAttribute('uv', base.attributes.uv);
  const c = new Float32Array(items.length * 3), s = new Float32Array(items.length * 4);
  items.forEach((m, i) => { c.set([m.x, m.y, m.z], i * 3); s.set([m.w, m.h, m.ph, m.a], i * 4); });
  g.setAttribute('aC', new THREE.InstancedBufferAttribute(c, 3));
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = items.length;
  const mat = clipShader({
    uniforms: { ...env.U, uNoise: { value: noiseTex } },
    vertexShader: /* glsl */`
      ${env.GLSL}
      attribute vec3 aC; attribute vec4 aS;
      varying vec2 vUv; varying vec3 vW; varying vec4 vS; varying float vLit;
      void main(){
        vec3 toCam = cameraPosition - aC; toCam.y = 0.0;
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), normalize(toCam + vec3(1e-4))));
        vec3 drift = vec3(sin(uTime * 0.03 + aS.z) * 2.0, 0.0, cos(uTime * 0.025 + aS.z) * 1.5);
        vec3 p = aC + drift + right * position.x * aS.x + vec3(0.0, position.y * aS.y, 0.0);
        vUv = uv; vW = p; vS = aS;
        vLit = canopyGobo(aC + vec3(0.0, aS.y * 0.4, 0.0));
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${env.GLSL}
      uniform sampler2D uNoise;
      varying vec2 vUv; varying vec3 vW; varying vec4 vS; varying float vLit;
      void main(){
        float n = texture2D(uNoise, vUv * vec2(0.55, 0.3) + vec2(vS.z + uTime * 0.006, vS.z * 0.7)).r;
        float n2 = texture2D(uNoise, vUv * vec2(1.3, 0.7) + vec2(-uTime * 0.01, vS.z)).g;
        float shape = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x) * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        float d = clamp((n * 0.75 + n2 * 0.45) * 1.6 - 0.55, 0.0, 1.0) * shape;
        float dist = length(vW - cameraPosition);
        d *= smoothstep(1.5, 9.0, dist) * smoothstep(0.0, 0.6, vW.y);
        float lit = canopyGobo(vW);
        vec3 vd = normalize(vW - cameraPosition);
        float cs = max(dot(vd, uSunDir), 0.0);
        vec3 col = fogColorFor(vd) * 0.95 + uSunCol * lit * (0.03 + 0.12 * pow(cs, 4.0));
        float f = fogAmount(vW);
        gl_FragColor = vec4(col, d * vS.w * (1.0 - f * 0.6));
      }`,
    transparent: true, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 4;
  return m;
}

/** Tiger swallowtails fluttering in the sun pools. */
export function butterflies(env, items, wingTex) {
  const base = new THREE.BufferGeometry();
  // two wings, x = side (+/-), local x outward, z forward; uv from texture (wing drawn for +x)
  const P = [], UV = [], I = [];
  for (const side of [-1, 1]) {
    const b = P.length / 3;
    P.push(0, 0, 0.5, side, 0, 0.5, side, 0, -0.5, 0, 0, -0.5);
    UV.push(0, 1, 1, 1, 1, 0, 0, 0);
    if (side > 0) I.push(b, b + 1, b + 2, b, b + 2, b + 3); else I.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setIndex(I);
  const c = new Float32Array(items.length * 3), pr = new Float32Array(items.length * 4);
  items.forEach((b, i) => { c.set([b.x, b.y, b.z], i * 3); pr.set([b.r, b.sp, b.ph, b.s], i * 4); });
  g.setAttribute('aC', new THREE.InstancedBufferAttribute(c, 3));
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(pr, 4));
  g.instanceCount = items.length;
  const mat = clipShader({
    uniforms: { ...env.U, uMap: { value: wingTex } },
    vertexShader: /* glsl */`
      ${env.GLSL}
      attribute vec3 aC; attribute vec4 aP;
      varying vec2 vUv; varying vec3 vW;
      vec3 path(float t){
        return aC + vec3(sin(t * aP.y + aP.z) * aP.x, sin(t * aP.y * 1.7 + aP.z * 2.0) * 0.5 + sin(t * 2.3 + aP.z) * 0.15, sin(t * aP.y * 0.73 + aP.z * 1.3) * aP.x * 0.8);
      }
      void main(){
        float t = uTime;
        vec3 c = path(t);
        vec3 fwd = normalize(path(t + 0.1) - c + vec3(0.0, 0.0, 1e-4));
        vec3 rgt = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
        vec3 up = cross(rgt, fwd);
        float flap = sin(t * 14.0 + aP.z * 10.0) * 0.95 + 0.25;
        float side = sign(position.x);
        float ax = abs(position.x);
        vec3 local = vec3(side * ax * cos(flap), ax * sin(flap), position.z);
        vec3 p = c + (rgt * local.x + up * local.y + fwd * local.z) * aP.w;
        vUv = vec2(uv.x, uv.y); vW = p;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${env.GLSL}
      uniform sampler2D uMap;
      varying vec2 vUv; varying vec3 vW;
      void main(){
        vec4 tx = texture2D(uMap, vUv);
        if (tx.a < 0.5) discard;
        float g = canopyGobo(vW);
        vec3 col = tx.rgb * (uFogCol * 0.9 + uSunCol * g * 0.16);
        col = forestFog(col, vW);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide, fog: false,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

/**
 * Creek water: a flowing ribbon with fake reflections (hazy forest at grazing angles, dark canopy
 * with sky gaps when looking down), sun glints in the canopy gaps, tea-dark body showing the lit
 * bed, drifting foam and soft edges that melt into the banks. uv.x across (0..1), uv.y = metres / 3.
 */
export function creekWater(env, geometry, noiseTex) {
  const mat = clipShader({
    uniforms: { ...env.U, uNoise: { value: noiseTex } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vW;
      void main(){
        vUv = uv;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${env.GLSL}
      uniform sampler2D uNoise;
      varying vec2 vUv; varying vec3 vW;
      float hgt(vec2 p){
        float a = texture2D(uNoise, vec2(p.x * 0.35, p.y * 0.55 - uTime * 0.22)).g;
        float b = texture2D(uNoise, vec2(p.x * 0.8 + 0.37, p.y * 1.3 - uTime * 0.41)).g;
        float c = texture2D(uNoise, vec2(p.x * 1.9 + 0.11, p.y * 2.9 - uTime * 0.7)).g;
        return a * 0.55 + b * 0.3 + c * 0.15;
      }
      void main(){
        vec2 p = vec2(vUv.x * 1.2, vUv.y);
        float h = hgt(p);
        float hx = hgt(p + vec2(0.02, 0.0)), hy = hgt(p + vec2(0.0, 0.02));
        vec3 N = normalize(vec3((h - hx) * 3.2, 1.0, (h - hy) * 4.5));
        vec3 V = normalize(cameraPosition - vW);
        vec3 R = reflect(-V, N);
        float fres = 0.025 + 0.975 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        // reflected world: hazy forest near the horizon, dark canopy with sky gaps overhead
        vec2 cp = vW.xz + R.xz / max(R.y, 0.08) * 40.0;
        float gap = smoothstep(0.64, 0.86, texture2D(uNoise, cp * 0.006).r);
        vec3 canopy = mix(vec3(0.012, 0.018, 0.012), vec3(0.3, 0.36, 0.42), gap);
        vec3 refl = mix(fogColorFor(R) * 0.95, canopy, smoothstep(0.12, 0.55, R.y));
        // the banks (ferns, duff, roots) mirror dark along both edges; the open corridor shows the haze
        float bank = smoothstep(0.02, 0.36, min(vUv.x, 1.0 - vUv.x) + (h - 0.5) * 0.12);
        refl *= mix(0.12, 1.0, bank);
        float lit = canopyGobo(vW);
        // tea-coloured body; where a sun pool reaches the water the bed glows through
        vec3 body = vec3(0.012, 0.02, 0.014) + vec3(0.16, 0.12, 0.06) * lit * (0.6 + 0.4 * h);
        vec3 col = mix(body, refl, fres);
        float spec = pow(max(dot(R, uSunDir), 0.0), 220.0) * 60.0 + pow(max(dot(R, uSunDir), 0.0), 24.0) * 0.6;
        col += uSunCol * spec * lit * 0.1;
        // drifting foam flecks and riffle lines
        float f = texture2D(uNoise, vec2(vUv.x * 1.7 + 0.5, vUv.y * 3.5 - uTime * 0.55)).g;
        float foam = smoothstep(0.74, 0.86, f * (0.7 + 0.6 * h)) * (0.35 + 0.65 * smoothstep(0.4, 0.0, abs(vUv.x - 0.5) - 0.1));
        col = mix(col, vec3(0.5, 0.52, 0.48) * (0.25 + lit * 1.5), foam * 0.32);
        float edge = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
        float alpha = clamp(edge * (0.72 + 0.28 * fres) + foam * 0.2 * edge, 0.0, 1.0);
        col = forestFog(col, vW);
        gl_FragColor = vec4(col, alpha);
      }`,
    transparent: true, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(geometry, mat);
  m.renderOrder = 2;
  return m;
}
