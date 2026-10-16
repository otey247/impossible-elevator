import * as THREE from 'three';
import { clipShader } from '../common.js';
import { GLSL_NOISE } from '../../core/noise.js';
import { SKY_GLSL, SKY_U } from './sky.js';

export const RIPPLES = 12;

/**
 * The film of water over the salt. Drawn after everything (mirrored copies of the world sit under it):
 * premultiplied output = salt crust seen through the water * (1 - Fresnel) + rippled sky reflection,
 * while the untouched mirror (the mirrored scene and sky below) shows through with weight Fresnel.
 */
export function flatsWater({ radius = 3700 } = {}) {
  const rip = [];
  for (let i = 0; i < RIPPLES; i++) rip.push(new THREE.Vector4(0, 0, -100, 0));
  const uniforms = {
    ...SKY_U,
    uRip: { value: rip },
    uAmbient: { value: new THREE.Color(0.06, 0.072, 0.15) },
    uWarm: { value: new THREE.Color(0.08, 0.04, 0.03) },
  };
  const mat = clipShader({
    uniforms,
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
      #define FL_NO_DERIV
      ${GLSL_NOISE}
      ${SKY_GLSL}
      uniform vec4 uRip[${RIPPLES}];
      uniform vec3 uAmbient, uWarm;
      varying vec3 vWP;
      vec2 fl_hash2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
      // irregular salt polygons: distance to the nearest cell border (two-pass Voronoi) + cell id
      vec2 flSaltCells(vec2 x){
        vec2 n = floor(x), f = fract(x), mg = vec2(0.0), mr = vec2(0.0);
        float md = 8.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 gg = vec2(float(i), float(j));
          vec2 r = gg + fl_hash2(n + gg) * 0.8 + 0.1 - f;
          float d = dot(r, r);
          if (d < md) { md = d; mr = r; mg = gg; }
        }
        md = 8.0;
        for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
          vec2 gg = mg + vec2(float(i), float(j));
          vec2 r = gg + fl_hash2(n + gg) * 0.8 + 0.1 - f;
          vec2 dr = r - mr;
          if (dot(dr, dr) > 1e-5) md = min(md, dot(0.5 * (mr + r), normalize(dr)));
        }
        return vec2(md, fl_hash3(vec3(n + mg, 3.0)));
      }
      void main(){
        vec3 V = normalize(vWP - cameraPosition);
        float dist = length(vWP - cameraPosition);
        vec2 p = vWP.xz;
        // ---- ripple rings ----
        vec2 g = vec2(0.0);
        if (dist < 60.0) {
          for (int i = 0; i < ${RIPPLES}; i++) {
            vec4 r = uRip[i];
            float age = uTime - r.z;
            if (age < 0.0 || age > 7.0 || r.w <= 0.0) continue;
            vec2 dv = p - r.xy; float rr = length(dv) + 1e-4;
            float front = 0.05 + age * 0.36;
            float x = rr - front;
            float wdt = 0.1 + age * 0.12;
            float env = exp(-x * x / (wdt * wdt)) * r.w * exp(-age * 0.38) / (1.0 + rr * 0.9);
            float k = 46.0 / (1.0 + age * 0.3);
            g += dv / rr * (-sin(x * k)) * k * env * 0.01;
          }
        }
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        float cosI = clamp(dot(-V, N), 0.0, 1.0);
        float F = 0.02 + 0.98 * pow(1.0 - cosI, 5.0);
        // art-directed: the film reads as a mirror even at your feet (the stars are down there too)
        F = max(F, mix(0.6, 0.94, smoothstep(1.5, 26.0, dist)));
        float rwgt = clamp(length(g) * 14.0, 0.0, 0.9) * (1.0 - smoothstep(30.0, 60.0, dist));
        // ---- the salt crust under the film (refracted a little by the ripples) ----
        vec2 pc = p + g * 0.35;
        float fine = snoise(vec3(pc * 7.0, 2.0)) * 0.6 + snoise(vec3(pc * 19.0, 5.0)) * 0.4;
        float detail = 1.0 - smoothstep(4.0, 22.0, dist);
        float ridge = 0.0, cid = 0.5, e = 0.5;
        if (dist < 40.0) {
          vec2 w = vec2(snoise(vec3(pc * 0.33, 1.0)), snoise(vec3(pc * 0.33, 7.0)));
          vec2 sc = flSaltCells(pc * 1.3 + w * 0.3);
          e = sc.x; cid = sc.y;
          float rw = 0.03 + 0.02 * snoise(vec3(pc * 1.7, 4.0)) + 0.01 * fine;
          ridge = smoothstep(rw, rw * 0.15, e) * (1.0 - smoothstep(8.0, 40.0, dist));
        }
        vec3 salt = mix(vec3(0.5, 0.5, 0.53), vec3(0.66, 0.65, 0.66), cid) * (0.9 + 0.1 * fine * detail);
        salt *= 0.86 + 0.14 * smoothstep(0.0, 0.2, e); // slight dip toward the cell borders
        salt = mix(salt, vec3(0.9, 0.89, 0.87) * (0.92 + 0.08 * fine), ridge * 0.6);
        // a few ridges poke through the film: dry, matte, no reflection
        float dry = ridge * smoothstep(0.62, 0.85, snoise(vec3(pc * 0.4, 9.0)) * 0.5 + 0.5 + fine * 0.06) * detail;
        // light on the salt: twilight sky from above, warm afterglow from the west, wetness darkens
        float sunSide = clamp(dot(normalize(uSun.xz), normalize(p - cameraPosition.xz + 1e-4)) * 0.5 + 0.5, 0.0, 1.0);
        vec3 crust = salt * (uAmbient + uWarm * (0.35 + 0.3 * sunSide)) * mix(0.62, 1.0, dry);
        // ---- rippled reflection (analytic sky in the perturbed direction) ----
        vec3 skyR = vec3(0.0);
        F = max(F, rwgt * 0.55);
        if (rwgt > 0.01) {
          // (slopes exaggerated for the reflection so the rings pick up the bright horizon and the clouds)
          vec3 R = reflect(V, normalize(vec3(-g.x * 3.5, 1.0, -g.y * 3.5)));
          R.y = max(R.y, 0.002);
          skyR = flSky(normalize(R)) * 0.93;
        }
        float keep = F * (1.0 - rwgt);           // fraction of the true mirror (scene below) kept
        vec3 src = crust * (1.0 - F) + skyR * F * rwgt;
        float a = 1.0 - keep;
        // dry ridges replace everything
        src = mix(src, crust * 1.15, dry * 0.9);
        a = mix(a, 1.0, dry * 0.9);
        gl_FragColor = vec4(src, a);
      }`,
    transparent: true, depthWrite: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const geo = new THREE.CircleGeometry(radius, 128);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -10;
  m.frustumCulled = false;
  m.name = 'flats-water';
  return { mesh: m, uniforms, ripples: rip };
}
