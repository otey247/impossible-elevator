import * as THREE from 'three';
import { clipShader } from '../common.js';
import { mulberry32 } from '../../core/noise.js';
import { U, WATER_GLSL } from './env.js';
import { groundHeight } from './layout.js';

/* What a very large animal does to a sandy floor: grains dance before it comes, silt rolls up where it has been. */

/** Grains that hop off the sand near the gate while the ground shakes. */
export function dancingSand({ count = 1100, seed = 23 } = {}) {
  const rnd = mulberry32(seed), pos = new Float32Array(count * 3), att = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2, r = 0.5 + Math.sqrt(rnd()) * 6.5, x = Math.cos(a) * r * 0.75, z = -3.4 + Math.sin(a) * r * 0.85;
    pos.set([x, groundHeight(x, z) + 0.006, z], i * 3); att.set([rnd(), rnd(), rnd()], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aR', new THREE.BufferAttribute(att, 3));
  const uniforms = { ...U, uTremble: { value: 0 }, uScale: { value: 1000 } };
  const p = new THREE.Points(g, clipShader({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec3 aR; uniform float uTime, uTremble, uScale; varying vec3 vWP; varying float vA;
      void main() {
        float beat = 2.4 + aR.x * 2.2, k = fract(uTime * beat + aR.y), throwK = pow(fract(sin(floor(uTime * beat + aR.y) * 12.9 + aR.z * 78.2) * 43758.5), 2.0);
        vec3 w = position; w.y += k * (1.0 - k) * 4.0 * (0.03 + 0.24 * throwK) * uTremble; w.xz += (aR.xz - 0.5) * k * 0.10 * uTremble;
        vWP = w; vA = smoothstep(0.02, 0.15, uTremble) * (0.35 + 0.65 * aR.z);
        vec4 mvPosition = viewMatrix * vec4(w, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition; gl_PointSize = clamp(uScale * (0.006 + 0.008 * aR.x * aR.x) / max(-mvPosition.z * 1.4, 0.1), 1.0, 9.0);
      }`,
    fragmentShader: /* glsl */`
      ${WATER_GLSL} varying vec3 vWP; varying float vA;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(deepFog(vec3(0.42, 0.37, 0.27) * (1.0 - 0.5 * uGloom), vWP, 1.0), smoothstep(1.0, 0.5, r) * vA); }`,
    transparent: true, depthWrite: false, fog: false,
  }));
  p.frustumCulled = false; p.renderOrder = 8; p.visible = false; p.name = 'dancing-sand';
  return { points: p, uniforms };
}

/** Silt along the line the belly takes. `lay(matrix)` puts it down along the x axis of a frame. */
export function silt({ count = 54, seed = 29 } = {}) {
  const rnd = mulberry32(seed), at = new Float32Array(count * 4), look = new Float32Array(count * 4), v = new THREE.Vector3();
  const spots = Array.from({ length: count }, (_, i) => { const x = -19 + 38 * (i + rnd()) / count; return { x, z: 0.3 - rnd() * 2.6 }; });
  spots.forEach((s, i) => look.set([1.1 + rnd() * 1.6, rnd(), rnd(), s.x], i * 4));
  const quad = new THREE.PlaneGeometry(2, 2), g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position);
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 4)); g.instanceCount = count;
  const uniforms = { ...U, uWake: { value: new THREE.Vector3(-1e3, -1e3, 0) } }; // where the snout and the tail are, and strength
  const mesh = new THREE.Mesh(g, clipShader({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 aAt, aLook; uniform float uTime; uniform vec3 uWake; varying vec2 vQ; varying vec3 vWP; varying float vA, vSeed, vLow;
      void main() {
        float since = uWake.x - aLook.w, after = uWake.y - aLook.w, up_ = smoothstep(0.0, 9.0, since), gone = smoothstep(-4.0, 26.0, after);
        float size = aLook.x * (0.35 + 0.85 * up_ + 0.8 * gone); vSeed = aLook.y; vQ = position.xy; vA = up_ * (1.0 - gone) * uWake.z * (0.45 + 0.55 * aLook.z);
        vec3 c = aAt.xyz + vec3(sin(uTime * 0.31 + aLook.y * 20.0) * 0.25, size * 0.10 + 0.25 * up_ * aLook.z + gone * 0.7, cos(uTime * 0.27 + aLook.z * 20.0) * 0.25);
        vec4 mvPosition = viewMatrix * vec4(c, 1.0); mvPosition.xy += position.xy * size * vec2(1.5, 0.62); mvPosition.z += size * 0.25;
        vWP = (inverse(viewMatrix) * mvPosition).xyz; vA *= smoothstep(0.6, 2.4, -mvPosition.z);
        vLow = (vWP.y - aAt.y - 0.15) * (1.0 - 0.9 * gone); // it creeps along the floor until the tail lets it go
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${WATER_GLSL} varying vec2 vQ; varying vec3 vWP; varying float vA, vSeed, vLow;
      void main() {
        vec2 q = vQ * 0.16 + vSeed * 7.0; q += (texture2D(uLight, q * 0.7 + uTime * 0.006).b - 0.5) * 0.10;
        float n = texture2D(uLight, q + vec2(uTime * 0.008, 0.0)).b * 0.65 + texture2D(uLight, q * 2.7 - vec2(0.0, uTime * 0.012)).b * 0.35, r = length(vQ);
        float a = smoothstep(1.0, 0.25, r + (0.5 - n) * 1.1) * smoothstep(0.22, 0.62, n + 0.25 * (1.0 - r)) * smoothstep(0.95, 0.0, vLow + (n - 0.5) * 0.6) * vA; if (a < 0.004) discard;
        vec3 c = vec3(0.34, 0.30, 0.215) * (0.45 + 0.75 * n) * (0.8 + 0.35 * vQ.y) * deepEnvDiffuse(vec3(0.0, 0.8, 0.6)) * 2.0 * (1.0 - 0.45 * uGloom);
        gl_FragColor = vec4(deepFog(c, vWP, 1.0), a * mix(0.22, 0.34, vSeed));
      }`,
    transparent: true, depthWrite: false, fog: false,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 9; mesh.visible = false; mesh.name = 'silt';
  const lay = (matrix) => { spots.forEach((s, i) => { v.set(s.x, 0, s.z).applyMatrix4(matrix); at.set([v.x, groundHeight(v.x, v.z), v.z, 0], i * 4); }); g.attributes.aAt.needsUpdate = true; };
  return { mesh, uniforms, lay };
}
