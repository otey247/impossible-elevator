import * as THREE from 'three';
import { clipShader } from '../common.js';
import { U, WATER_GLSL, SURFACE_Y, SUN_AIR } from './env.js';
import { mulberry32, GLSL_NOISE } from '../../core/noise.js';

/** The underside of the sea surface: Snell's window, total internal reflection, moving waves. */
export function seaSurface() {
  const mat = clipShader({
    uniforms: { ...U, uSunAir: { value: SUN_AIR } },
    vertexShader: /* glsl */`
      varying vec3 vWP;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${WATER_GLSL}
      uniform vec3 uSunAir;
      varying vec3 vWP;
      // sum of travelling waves -> gradient
      vec2 waveGrad(vec2 p, float t){
        vec2 g = vec2(0.0);
        vec2 d; float k, a, ph;
        d = normalize(vec2(1.0, 0.3));  k = 0.55; a = 0.10; ph = dot(d, p) * k + t * 1.1; g += d * k * a * cos(ph);
        d = normalize(vec2(-0.4, 1.0)); k = 0.9;  a = 0.06; ph = dot(d, p) * k + t * 1.5; g += d * k * a * cos(ph);
        d = normalize(vec2(0.8, -0.7)); k = 1.7;  a = 0.03; ph = dot(d, p) * k + t * 2.1; g += d * k * a * cos(ph);
        d = normalize(vec2(-0.9, -0.2)); k = 2.9; a = 0.016; ph = dot(d, p) * k + t * 2.9; g += d * k * a * cos(ph);
        d = normalize(vec2(0.2, -1.0)); k = 4.7;  a = 0.009; ph = dot(d, p) * k + t * 3.7; g += d * k * a * cos(ph);
        d = normalize(vec2(0.6, 0.8)); k = 7.3;   a = 0.005; ph = dot(d, p) * k + t * 4.6; g += d * k * a * cos(ph);
        return g;
      }
      ${GLSL_NOISE}
      void main(){
        vec3 V = normalize(vWP - cameraPosition);
        float dist = length(vWP - cameraPosition);
        vec2 g = waveGrad(vWP.xz, uTime) * 0.6;
        // irregular chop on top of the swell (finite-difference gradient of moving noise)
        {
          vec2 q = vWP.xz * 0.22; float tt = uTime * 0.18; float e = 0.35;
          float h0 = snoise(vec3(q, tt));
          float hx = snoise(vec3(q + vec2(e, 0.0), tt));
          float hz = snoise(vec3(q + vec2(0.0, e), tt));
          g += vec2(hx - h0, hz - h0) / e * 0.22 * 0.11;
        }
        // fade wave strength with distance (mip-like) to avoid aliasing
        g *= 1.0 / (1.0 + dist * 0.035);
        vec3 N = normalize(vec3(g.x, -1.0, g.y)); // faces down, toward the viewer
        vec3 T = refract(V, N, 1.333);
        vec3 R = reflect(V, N);
        vec3 refl = deepWater(R) * 0.85;
        vec3 col;
        // focusing net of the refracted light (same photon pattern that paints the sea floor)
        vec2 cu = vWP.xz * 0.045 + g * 0.6;
        float net = min(texture2D(uCaustic, cu + vec2(uTime * 0.012, uTime * 0.007)).r, texture2D(uCaustic, cu * 1.31 + vec2(-uTime * 0.009, uTime * 0.011) + 0.37).r);
        float fadeNet = 1.0 / (1.0 + dist * 0.03);
        float shim = 0.66 + net * 1.5 * fadeNet + (1.0 - fadeNet) * 0.3;
        if (dot(T, T) < 0.001) {
          col = refl * (0.85 + 0.25 * net * fadeNet);
        } else {
          float cosI = max(dot(-V, N), 0.0);
          float F = 0.02 + 0.98 * pow(1.0 - clamp((cosI - 0.66) / 0.34, 0.0, 1.0), 5.0);
          vec3 sky = mix(vec3(0.34, 0.66, 0.86), vec3(0.12, 0.36, 0.72), clamp(T.y, 0.0, 1.0));
          float s = max(dot(T, uSunAir), 0.0);
          sky += vec3(14.0, 13.0, 11.0) * pow(s, 1400.0) + vec3(1.1, 1.05, 0.85) * pow(s, 70.0) + vec3(0.2, 0.25, 0.25) * pow(s, 6.0);
          col = mix(sky * shim, refl, F);
          // bright rim at the edge of Snell's window
          col += vec3(0.25, 0.48, 0.58) * smoothstep(0.1, 0.0, cosI - 0.66) * (1.0 - F);
        }
        col = deepFog(col, vWP, 0.6);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.DoubleSide, depthWrite: true, fog: false,
  });
  const geo = new THREE.CircleGeometry(420, 64);
  geo.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.y = SURFACE_Y;
  m.renderOrder = -900;
  m.frustumCulled = false;
  m.name = 'sea-surface';
  return m;
}

/** Slanted light shafts from the surface (camera-facing around their own axis). */
export function godRays({ count = 34, seed = 7, centre = new THREE.Vector2(0, -12), spread = 46 } = {}) {
  const rnd = mulberry32(seed);
  const base = new THREE.PlaneGeometry(1, 1, 1, 8);
  base.translate(0, -0.5, 0); // top at y=0, extends to y=-1
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.getAttribute('position'));
  geo.setAttribute('uv', base.getAttribute('uv'));
  const a0 = new Float32Array(count * 4), a1 = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const big = i < 6;
    const ang = rnd() * Math.PI * 2, rr = big ? 35 + rnd() * 30 : Math.sqrt(rnd()) * spread;
    a0[i * 4] = centre.x + Math.cos(ang) * rr; a0[i * 4 + 1] = centre.y + Math.sin(ang) * rr;
    a0[i * 4 + 2] = big ? 6 + rnd() * 6 : 0.8 + rnd() * 3.2; // width
    a0[i * 4 + 3] = big ? 34 : 18 + rnd() * 14; // length
    a1[i * 4] = rnd() * 100; a1[i * 4 + 1] = (big ? 0.5 : 0.6 + rnd() * 0.8); a1[i * 4 + 2] = 0.3 + rnd() * 0.6; a1[i * 4 + 3] = rnd();
  }
  geo.setAttribute('aRay', new THREE.InstancedBufferAttribute(a0, 4));
  geo.setAttribute('aRay2', new THREE.InstancedBufferAttribute(a1, 4));
  geo.instanceCount = count;
  const mat = clipShader({
    uniforms: { ...U, uStrength: { value: 1.6 } },
    vertexShader: /* glsl */`
      attribute vec4 aRay, aRay2;
      uniform vec3 uSunDir; uniform float uSurfaceY, uTime;
      varying vec2 vUv; varying float vI; varying vec3 vWP; varying float vPh;
      void main(){
        vec3 axis = -uSunDir;
        float drift = sin(uTime * 0.05 + aRay2.x) * 1.5;
        vec3 top = vec3(aRay.x + drift, uSurfaceY, aRay.y + drift * 0.6);
        vec3 mid = top + axis * aRay.w * 0.5;
        vec3 toCam = normalize(cameraPosition - mid);
        vec3 right = normalize(cross(axis, toCam));
        float w = aRay.z * (1.0 + 0.6 * (-position.y)); // widen with depth
        vec3 wp = top + axis * (-position.y) * aRay.w + right * position.x * w;
        vUv = uv; vI = aRay2.z; vPh = aRay2.x; vWP = wp;
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${WATER_GLSL}
      uniform float uStrength;
      varying vec2 vUv; varying float vI; varying vec3 vWP; varying float vPh;
      void main(){
        float x = vUv.x * 2.0 - 1.0;
        float across = exp(-x * x * 3.2);
        float along = smoothstep(0.0, 0.08, 1.0 - vUv.y) * pow(vUv.y, 1.6);
        float flick = 0.55 + 0.45 * sin(uTime * 0.6 + vPh) * sin(uTime * 0.37 + vPh * 1.7);
        // streaks drifting across the shaft
        float streak = 0.75 + 0.25 * sin(x * 7.0 + vPh * 3.0 + uTime * 0.4);
        vec3 V = vWP - cameraPosition; float d = length(V); V /= d;
        float near = smoothstep(1.5, 7.0, d);
        float toward = 0.7 + 1.4 * pow(max(dot(V, uSunDir), 0.0), 2.0);
        float fogT = exp(-d * uFogDensity * 0.75);
        float I = across * along * flick * streak * near * toward * fogT * vI * uStrength;
        gl_FragColor = vec4(vec3(0.62, 0.95, 1.0) * I, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  m.renderOrder = 10;
  m.name = 'god-rays';
  return m;
}

/** Marine snow: particles wrapped in a box around the camera, sinking and drifting. */
export function marineSnow({ count = 2600, box = 28, seed = 11 } = {}) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), att = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rnd() * box; pos[i * 3 + 1] = rnd() * box; pos[i * 3 + 2] = rnd() * box;
    att[i * 2] = Math.pow(rnd(), 3) * 1.6 + 0.4; att[i * 2 + 1] = rnd() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aAtt', new THREE.BufferAttribute(att, 2));
  const mat = clipShader({
    uniforms: { ...U, uBox: { value: box }, uScale: { value: 1000 } },
    vertexShader: /* glsl */`
      attribute vec2 aAtt;
      uniform float uTime, uBox, uScale;
      varying float vA; varying vec3 vWP;
      void main(){
        vec3 p = position;
        p += vec3(sin(uTime * 0.11 + aAtt.y) * 0.6 + uTime * 0.05, -uTime * 0.06 * (0.5 + aAtt.x * 0.3), cos(uTime * 0.09 + aAtt.y * 1.3) * 0.6 + uTime * 0.02);
        vec3 c = cameraPosition - uBox * 0.5;
        p = mod(p - c, uBox) + c;
        vWP = p;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float d = -mvPosition.z;
        gl_PointSize = clamp(uScale * 0.010 * aAtt.x / (max(d, 0.1) * 1.4), 1.0, 9.0);
        float edge = 1.0 - smoothstep(uBox * 0.32, uBox * 0.5, length(p - cameraPosition));
        vA = edge * smoothstep(0.25, 1.2, d) * (0.5 + 0.5 * sin(uTime * 1.3 + aAtt.y));
      }`,
    fragmentShader: /* glsl */`
      ${WATER_GLSL}
      varying float vA; varying vec3 vWP;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.05, length(c));
        float h = clamp(vWP.y / uSurfaceY, 0.0, 1.0);
        vec3 col = mix(vec3(0.35, 0.6, 0.62), vec3(0.85, 1.0, 1.0), h) * 0.9;
        float d = length(vWP - cameraPosition);
        col *= exp(-d * uFogDensity * 0.8);
        gl_FragColor = vec4(col * a * vA, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = 12;
  p.name = 'marine-snow';
  return { points: p, mat };
}

/** A stream of bubbles rising from a vent. */
export function bubbleStream(origin, { count = 140, seed = 5, height = SURFACE_Y } = {}) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), att = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rnd() - 0.5) * 0.25; pos[i * 3 + 1] = 0; pos[i * 3 + 2] = (rnd() - 0.5) * 0.25;
    att[i * 3] = rnd(); att[i * 3 + 1] = 0.5 + rnd(); att[i * 3 + 2] = rnd() * 6.28;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aAtt', new THREE.BufferAttribute(att, 3));
  const mat = clipShader({
    uniforms: { ...U, uOrigin: { value: origin.clone() }, uHeight: { value: height - origin.y }, uScale: { value: 1000 } },
    vertexShader: /* glsl */`
      attribute vec3 aAtt;
      uniform float uTime, uHeight, uScale; uniform vec3 uOrigin;
      varying float vA; varying vec3 vWP;
      void main(){
        float speed = 0.9 + aAtt.y * 0.6;
        float life = uHeight / speed;
        float tt = mod(uTime + aAtt.x * life, life);
        float y = tt * speed;
        float wob = sin(uTime * 6.0 * aAtt.y + aAtt.z) * 0.04 * (1.0 + y * 0.05);
        vec3 p = uOrigin + vec3(position.x * (1.0 + y * 0.08) + wob, y, position.z * (1.0 + y * 0.08) + cos(uTime * 5.0 + aAtt.z) * 0.04);
        vWP = p;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(uScale * 0.03 * (0.5 + aAtt.y * 0.8) * (1.0 + y * 0.03) / (max(-mvPosition.z, 0.1) * 1.4), 1.0, 16.0);
        vA = smoothstep(0.0, 0.3, y) * (1.0 - smoothstep(uHeight - 1.0, uHeight, y));
      }`,
    fragmentShader: /* glsl */`
      ${WATER_GLSL}
      varying float vA; varying vec3 vWP;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        float ring = smoothstep(0.5, 0.38, r) * (0.35 + 0.65 * smoothstep(0.2, 0.45, r));
        float hi = smoothstep(0.12, 0.0, length(c - vec2(-0.14, -0.14)));
        vec3 col = vec3(0.7, 0.95, 1.0) * ring * 0.9 + vec3(1.5) * hi;
        float d = length(vWP - cameraPosition);
        col *= exp(-d * uFogDensity * 0.7);
        gl_FragColor = vec4(col * vA, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = 11;
  return p;
}
