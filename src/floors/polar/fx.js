import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';

/**
 * Spindrift: snow grains streaming low over the surface in gusty ribbons, wrapped around the
 * viewer. Diamond dust: sparse ice crystals hanging in the air that flash when they catch the
 * moon. Both are GPU points.
 */
export function spindrift(U, { count = 5000, box = 44, seed = 3, ground = null } = {}) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), rd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rnd() * box; pos[i * 3 + 1] = Math.pow(rnd(), 2.2) * 1.6; pos[i * 3 + 2] = rnd() * box;
    rd[i * 4] = rnd(); rd[i * 4 + 1] = rnd(); rd[i * 4 + 2] = rnd(); rd[i * 4 + 3] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aR', new THREE.BufferAttribute(rd, 4));
  const mat = clipShader({
    uniforms: { ...U, uBox: { value: box } },
    vertexShader: /* glsl */`
      attribute vec4 aR;
      uniform float uTime, uWind, uBox;
      uniform vec3 uWindDir, uMoonDir;
      varying float vA; varying float vG;
      float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        float sp = (2.5 + aR.x * 3.5) * (0.4 + uWind);
        vec3 p = position;
        p.xz += uWindDir.xz * uTime * sp;
        p.y += sin(uTime * (1.5 + aR.y * 2.0) + aR.z * 40.0) * 0.08 + abs(sin(uTime * 0.7 + aR.w * 20.0)) * 0.25 * aR.y;
        p.xz += vec2(sin(uTime * 0.9 + aR.w * 30.0), cos(uTime * 1.1 + aR.z * 30.0)) * 0.3;
        vec3 c = cameraPosition;
        p.xz = mod(p.xz - c.xz + uBox * 0.5, uBox) + c.xz - uBox * 0.5;
        // streamers: density bands that travel with the wind
        vec2 wq = vec2(dot(p.xz, uWindDir.xz), dot(p.xz, vec2(-uWindDir.z, uWindDir.x)));
        float band = vn(vec2(wq.x * 0.05 - uTime * sp * 0.05, wq.y * 0.35)) * vn(vec2(wq.x * 0.13 - uTime * 0.4, wq.y * 0.9 + 3.0));
        float dens = smoothstep(0.16, 0.45, band) * (0.35 + uWind);
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float d = -mvPosition.z;
        vA = dens * smoothstep(0.4, 2.0, d) * smoothstep(uBox * 0.5, uBox * 0.3, length(p.xz - c.xz)) * (1.0 - smoothstep(0.8, 1.8, p.y));
        vG = 0.6 + 0.4 * aR.z;
        gl_PointSize = clamp((0.008 + aR.y * 0.012) * 900.0 / d, 1.0, 4.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uMoonCol;
      varying float vA; varying float vG;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.1, d) * vA * 0.38;
        if (a < 0.003) discard;
        gl_FragColor = vec4(vec3(0.62, 0.72, 0.85) * vG, a);
      }`,
    transparent: true, depthWrite: false, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = 6;
  p.name = 'spindrift';
  return p;
}

export function diamondDust(U, { count = 2200, box = 36, height = 18, seed = 9 } = {}) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), rd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rnd() * box; pos[i * 3 + 1] = rnd() * height; pos[i * 3 + 2] = rnd() * box;
    rd[i * 4] = rnd(); rd[i * 4 + 1] = rnd(); rd[i * 4 + 2] = rnd(); rd[i * 4 + 3] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aR', new THREE.BufferAttribute(rd, 4));
  const mat = clipShader({
    uniforms: { ...U, uBox: { value: box }, uH: { value: height } },
    vertexShader: /* glsl */`
      attribute vec4 aR;
      uniform float uTime, uBox, uH, uWind;
      uniform vec3 uWindDir, uMoonDir;
      varying float vB;
      void main(){
        vec3 p = position;
        p.xz += uWindDir.xz * uTime * (0.25 + 0.4 * uWind);
        p.y -= uTime * (0.05 + aR.x * 0.08);
        p += vec3(sin(uTime * 0.3 + aR.y * 30.0), 0.0, cos(uTime * 0.27 + aR.z * 30.0)) * 0.4;
        vec3 c = cameraPosition;
        p.xz = mod(p.xz - c.xz + uBox * 0.5, uBox) + c.xz - uBox * 0.5;
        p.y = mod(p.y - c.y + uH * 0.3, uH) + c.y - uH * 0.3;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        // plate crystals tumble: brief flashes when a face mirrors the moon toward the eye
        vec3 vd = normalize(p - c);
        float facing = max(dot(vd, uMoonDir), 0.0);
        float flash = pow(max(0.0, sin(uTime * (0.6 + aR.w * 1.6) + aR.y * 60.0)), 40.0);
        float d = -mvPosition.z;
        vB = (0.03 + flash * 1.8 * (0.3 + 0.7 * pow(facing, 3.0))) * smoothstep(0.5, 3.0, d) * smoothstep(uBox * 0.5, uBox * 0.25, length(p.xz - c.xz));
        gl_PointSize = clamp(0.018 * 700.0 / d, 1.0, 3.0) * (1.0 + flash * 0.8);
      }`,
    fragmentShader: /* glsl */`
      varying float vB;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        if (vB * a < 0.004) discard;
        gl_FragColor = vec4(vec3(0.8, 0.9, 1.0) * vB * a, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = 7;
  p.name = 'diamond-dust';
  return p;
}
