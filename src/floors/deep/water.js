import * as THREE from 'three';
import { clipShader } from '../common.js';
import { U, WATER_GLSL, SURFACE_Y, SUN_AIR } from './env.js';
import { mulberry32 } from '../../core/noise.js';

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
      // slope of the sea: a few long swells, then chop from the noise in the light texture
      vec2 wave(vec2 p, vec2 dir, float k, float a, float w) { return dir * k * a * cos(dot(dir, p) * k + uTime * w); }
      vec2 slope(vec2 p, float far) {
        vec2 g = wave(p, vec2(0.96, 0.28), 0.34, 0.16, 0.9) + wave(p, vec2(-0.37, 0.93), 0.62, 0.085, 1.3) + wave(p, vec2(0.75, -0.66), 1.15, 0.042, 1.8)
               + wave(p, vec2(-0.98, -0.2), 2.1, 0.02, 2.5) + wave(p, vec2(0.2, -0.98), 3.7, 0.0095, 3.3);
        vec2 e = vec2(0.004, 0.0); float lod = far * 0.05;
        for (int i = 0; i < 2; i++) {
          vec2 q = p * (i == 0 ? 0.035 : 0.093) + uTime * (i == 0 ? vec2(0.006, 0.004) : vec2(-0.010, 0.007));
          float h = texture2D(uLight, q, lod).b;
          g += vec2(texture2D(uLight, q + e.xy, lod).b - h, texture2D(uLight, q + e.yx, lod).b - h) * (i == 0 ? 3.0 : 2.1);
        }
        return g;
      }
      void main(){
        vec3 V = normalize(vWP - cameraPosition);
        float dist = length(vWP - cameraPosition);
        vec2 g = slope(vWP.xz, dist) / (1.0 + dist * 0.012);
        vec3 N = normalize(vec3(g.x, -1.0, g.y)); // faces down, toward the viewer
        vec3 T = refract(V, N, 1.333), R = reflect(V, N);
        // from below, everything outside the window mirrors the reef and the deep
        vec3 refl = deepWater(R) * 0.8 + vec3(0.02, 0.085, 0.09) * smoothstep(0.35, -0.6, R.y) * exp(-length(vWP.xz + vec2(0.0, 12.0)) * 0.018);
        vec3 col = refl;
        if (dot(T, T) > 0.001) {
          float cosI = max(dot(-V, N), 0.0);
          float F = pow(1.0 - clamp((cosI - 0.66) / 0.34, 0.0, 1.0), 6.0);
          // a clear day: deep blue overhead, pale toward the horizon, which bends into the rim of the window
          vec3 sky = mix(vec3(0.62, 0.95, 1.08), vec3(0.10, 0.36, 0.78), pow(clamp(T.y, 0.0, 1.0), 0.6));
          float cloud = smoothstep(0.52, 0.8, texture2D(uLight, T.xz / (T.y + 0.35) * 0.16 + 0.13).b);
          sky = mix(sky, vec3(1.15, 1.25, 1.3), cloud * 0.6 * smoothstep(0.05, 0.4, T.y));
          float s = max(dot(T, uSunAir), 0.0);
          sky += vec3(34.0, 31.0, 26.0) * smoothstep(0.9982, 0.9994, s) + vec3(3.4, 3.3, 2.9) * pow(s, 260.0) + vec3(0.55, 0.7, 0.7) * pow(s, 24.0);
          // crests act as lenses
          float net = texture2D(uLight, vWP.xz * 0.05 + g * 0.8 + uTime * 0.004, dist * 0.02).r;
          col = mix(sky * (0.72 + 0.9 * net * net), refl, F);
        }
        col = deepFog(col, vWP, 0.55);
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

/**
 * Sunlight scattered in the water. The waves gather it into shafts (the G channel of the light
 * texture, carried down along the refracted sun), and whatever swims through them cuts a shadow.
 */
export function shafts(sun, { steps = 30, far = 64 } = {}) {
  return {
    far, steps, light: sun, uniforms: { ...U },
    glsl: /* glsl */`${WATER_GLSL.replaceAll('cameraPosition', 'uView[3].xyz')}
      vec4 volumeAt(vec3 p, vec3 rd) {
        float depth = uSurfaceY - p.y;
        if (depth < 0.0) return vec4(0.0);
        float d = dot(p - uView[3].xyz, rd), c = dot(rd, uSunDir);
        vec2 q = deepEntry(p) * 0.021 + uTime * vec2(0.0035, -0.002);
        q += vec2(sin(q.y * 40.0 + uTime * 0.21), cos(q.x * 36.0 - uTime * 0.17)) * 0.006;
        float beam = textureLod(uLight, q, 0.0).g;
        float phase = 0.13 + 0.30 / pow(1.36 - 1.2 * c, 1.3); // looking up the beams they blaze
        vec3 sunlit = vec3(0.26, 0.86, 0.98) * exp(-depth * vec3(0.05, 0.022, 0.018)) * exp(-d * uAbsorb);
        return vec4(sunlit * (0.03 + 2.1 * beam * beam) * phase * sunVisible(p) * 0.075 * (1.0 - 0.8 * uGloom), 0.0);
      }`,
  };
}

/** Painted shafts for the lowest quality, where light is not marched (camera-facing around their own axis). */
export function godRays({ count = 30, seed = 7, centre = new THREE.Vector2(0, -12), spread = 46 } = {}) {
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
    a0[i * 4 + 2] = big ? 8 + rnd() * 7 : 2.2 + rnd() * 4; // width
    a0[i * 4 + 3] = big ? 36 : 28 + rnd() * 10; // length
    a1[i * 4] = rnd() * 100; a1[i * 4 + 1] = (big ? 0.5 : 0.6 + rnd() * 0.8); a1[i * 4 + 2] = 0.3 + rnd() * 0.6; a1[i * 4 + 3] = rnd();
  }
  geo.setAttribute('aRay', new THREE.InstancedBufferAttribute(a0, 4));
  geo.setAttribute('aRay2', new THREE.InstancedBufferAttribute(a1, 4));
  geo.instanceCount = count;
  const mat = clipShader({
    uniforms: { ...U, uStrength: { value: 0.75 } },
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
        float along = smoothstep(0.0, 0.3, 1.0 - vUv.y) * smoothstep(0.0, 0.7, vUv.y);
        float flick = 0.55 + 0.45 * sin(uTime * 0.6 + vPh) * sin(uTime * 0.37 + vPh * 1.7);
        // streaks drifting across the shaft
        float streak = 0.75 + 0.25 * sin(x * 7.0 + vPh * 3.0 + uTime * 0.4);
        vec3 V = vWP - cameraPosition; float d = length(V); V /= d;
        float near = smoothstep(1.5, 7.0, d);
        float toward = 0.7 + 1.4 * pow(max(dot(V, uSunDir), 0.0), 2.0);
        float fogT = exp(-d * 0.026);
        float I = across * along * flick * streak * near * toward * fogT * vI * uStrength;
        gl_FragColor = vec4(vec3(0.3, 0.85, 1.0) * I, 1.0);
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
        col *= exp(-d * uAbsorb);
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
        col *= exp(-d * uAbsorb);
        gl_FragColor = vec4(col * vA, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = 11;
  return p;
}
