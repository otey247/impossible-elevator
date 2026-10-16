import * as THREE from 'three';
import { clipShader } from '../common.js';

/* Shared underwater look: water colour, per-channel extinction fog, projected caustics. */

export const SURFACE_Y = 25;
/** Direction TOWARD the (refracted) sun, underwater. */
export const SUN_DIR = new THREE.Vector3(0.3, 1, 0.2).normalize();
/** Direction toward the sun in air (Snell: sin(a) = 1.33 sin(w)). */
export const SUN_AIR = (() => {
  const h = Math.hypot(SUN_DIR.x, SUN_DIR.z), sw = h; // SUN_DIR normalised: sin(theta_w) = horizontal len
  const sa = Math.min(0.99, sw * 1.33);
  const ca = Math.sqrt(1 - sa * sa);
  return new THREE.Vector3(SUN_DIR.x / h * sa, ca, SUN_DIR.z / h * sa).normalize();
})();

export const U = {
  uTime: { value: 0 },
  uCaustic: { value: null },
  uSunDir: { value: SUN_DIR },
  uSurfaceY: { value: SURFACE_Y },
  uFogDensity: { value: 0.033 },
  uWaterUp: { value: new THREE.Color(0.17, 0.6, 0.8) },
  uWaterMid: { value: new THREE.Color(0.008, 0.105, 0.21) },
  uWaterDeep: { value: new THREE.Color(0.002, 0.018, 0.055) },
  uCausticStrength: { value: 1.0 },
};

export const WATER_GLSL = /* glsl */`
uniform float uTime;
uniform sampler2D uCaustic;
uniform vec3 uSunDir;
uniform float uSurfaceY, uFogDensity, uCausticStrength;
uniform vec3 uWaterUp, uWaterMid, uWaterDeep;

vec3 deepWater(vec3 dir) {
  float y = dir.y;
  vec3 c = y > 0.0 ? mix(uWaterMid, uWaterUp, pow(clamp(y, 0.0, 1.0), 1.35)) : mix(uWaterMid, uWaterDeep, pow(clamp(-y, 0.0, 1.0), 0.6));
  float s = max(dot(dir, uSunDir), 0.0);
  c += uWaterUp * (0.18 * pow(s, 3.0) + 0.45 * pow(s, 22.0));
  // brighter the shallower the eye
  c *= 0.85 + 0.3 * clamp(cameraPosition.y / uSurfaceY, 0.0, 1.0);
  return c;
}
// the ambient light field of the water (what a PMREM of the water would give, analytically)
vec3 deepEnv(vec3 dir) {
  float y = dir.y;
  return y > 0.0 ? mix(uWaterMid, uWaterUp, pow(y, 1.1)) * (1.0 + pow(y, 6.0) * 3.0) : mix(uWaterMid, uWaterDeep, pow(-y, 0.6));
}
vec3 deepEnvDiffuse(vec3 n) {
  vec3 top = uWaterUp * 1.3 + uWaterMid * 0.35, bot = uWaterMid * 0.6 + uWaterDeep * 0.4;
  float k = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
  return mix(bot, top, k * k * (1.5 - 0.5 * k));
}
vec3 deepFog(vec3 col, vec3 wp, float scale) {
  vec3 v = wp - cameraPosition; float d = length(v);
  vec3 dir = v / max(d, 1e-4);
  vec3 tr = exp(-d * uFogDensity * scale * vec3(2.1, 1.0, 0.8));
  return col * tr + deepWater(dir) * (1.0 - tr);
}
vec3 deepCaustics(vec3 wp) {
  vec2 p = wp.xz + uSunDir.xz / uSunDir.y * (uSurfaceY - wp.y);
  float t = uTime;
  vec2 w = vec2(sin(p.y * 0.7 + t * 0.55), cos(p.x * 0.6 - t * 0.5)) * 0.03 + vec2(sin(p.x * 1.9 - t * 0.9), cos(p.y * 1.7 + t * 0.8)) * 0.012;
  vec2 uv1 = p * 0.16 + vec2(t * 0.012, t * 0.007) + w;
  vec2 uv2 = mat2(0.8, 0.6, -0.6, 0.8) * p * 0.13 - vec2(t * 0.009, -t * 0.012) - w * 0.8;
  vec2 o = vec2(0.0025, 0.0015);
  vec3 a = vec3(texture2D(uCaustic, uv1 + o).r, texture2D(uCaustic, uv1).r, texture2D(uCaustic, uv1 - o).r);
  vec3 b = vec3(texture2D(uCaustic, uv2 + o).r, texture2D(uCaustic, uv2).r, texture2D(uCaustic, uv2 - o).r);
  vec3 c = a * 0.4 + min(a, b) * 0.9;
  float depthK = clamp((uSurfaceY - wp.y) / 30.0, 0.0, 1.0);
  return vec3(0.3) + c * 3.4 * uCausticStrength * (1.0 - 0.35 * depthK);
}
`;

/** Tileable caustic net: photons refracted through a periodic wavy surface, splatted onto a plane. */
export function causticTexture(size = 256, strength = 0.0078, seed = 7) {
  const SS = 2, N = size * SS, TAU = Math.PI * 2;
  let sd = seed; const rnd = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
  const K = [[1, 2], [3, -1], [2, 3], [-4, 1], [5, 2], [-2, 5], [6, -3], [1, -6], [7, 4]];
  const W = K.map(([kx, ky]) => ({ kx, ky, a: TAU / Math.pow(Math.hypot(kx, ky), 1.5), ph: rnd() * TAU }));
  const acc = new Float32Array(size * size);
  const floor = Math.floor, NK = W.length;
  // cos(A + B) = cosA cosB - sinA sinB with A depending on x only and B on y only: no trig in the loop
  const cA = new Float32Array(NK * N), sA = new Float32Array(NK * N), cB = new Float32Array(NK * N), sB = new Float32Array(NK * N);
  for (let k = 0; k < NK; k++) for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N;
    const a = TAU * W[k].kx * t + W[k].ph, b = TAU * W[k].ky * t;
    cA[k * N + i] = Math.cos(a); sA[k * N + i] = Math.sin(a); cB[k * N + i] = Math.cos(b); sB[k * N + i] = Math.sin(b);
  }
  for (let j = 0; j < N; j++) {
    const y = (j + 0.5) / N;
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N;
      let gx = 0, gy = 0;
      for (let k = 0; k < NK; k++) { const w = W[k]; const c = (cA[k * N + i] * cB[k * N + j] - sA[k * N + i] * sB[k * N + j]) * w.a; gx += c * w.kx; gy += c * w.ky; }
      let u = (x - gx * strength) * size, v = (y - gy * strength) * size;
      u -= floor(u / size) * size; v -= floor(v / size) * size;
      const iu = floor(u), iv = floor(v), fu = u - iu, fv = v - iv;
      const i1 = (iu + 1) % size, j1 = (iv + 1) % size;
      acc[iv * size + iu] += (1 - fu) * (1 - fv); acc[iv * size + i1] += fu * (1 - fv);
      acc[j1 * size + iu] += (1 - fu) * fv; acc[j1 * size + i1] += fu * fv;
    }
  }
  const mean = (N * N) / (size * size);
  const data = new Uint8Array(size * size * 4);
  for (let k = 0; k < size * size; k++) {
    const b = Math.round(Math.pow(Math.min(1, acc[k] / mean / 3.2), 0.85) * 255);
    data[k * 4] = data[k * 4 + 1] = data[k * 4 + 2] = b; data[k * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Cheap environment for image-based ambient: a gradient sphere (fast to compile everywhere). */
export function envGradientScene() {
  const scene = new THREE.Scene();
  const g = new THREE.SphereGeometry(100, 32, 16);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const up = U.uWaterUp.value, mid = U.uWaterMid.value, deep = U.uWaterDeep.value;
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 100;
    if (y > 0) c.copy(mid).lerp(up, Math.pow(y, 1.1)).multiplyScalar(1 + Math.pow(Math.max(0, y), 6) * 3);
    else c.copy(mid).lerp(deep, Math.pow(-y, 0.6));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  return scene;
}

let _key = 0;
const keyOf = new Map();
function cacheKey(s) { if (!keyOf.has(s)) keyOf.set(s, 'deep' + (_key++)); return keyOf.get(s); }

/**
 * Patch a built-in lit material for the underwater look.
 * Hooks (GLSL strings): vertexPars, normalBegin (edit objectNormal), vertexBegin (edit transformed),
 * fragPars, fragColor (after map/color: edit diffuseColor), fragNormal (after normal maps: edit normal),
 * fragEmissive (edit totalEmissiveRadiance), fragRough (edit roughnessFactor / metalnessFactor).
 */
export function patchUnderwater(mat, opts = {}) {
  const {
    caustics = true, fog = true, fogScale = 1, causticScale = 1, envIntensity = 0.55,
    vertexPars = '', normalBegin = '', vertexBegin = '', vertexEnd = '',
    fragPars = '', fragColor = '', fragNormal = '', fragEmissive = '', fragRough = '', uniforms = {},
  } = opts;
  const sig = JSON.stringify([caustics, fog, fogScale, causticScale, envIntensity, vertexPars, normalBegin, vertexBegin, vertexEnd, fragPars, fragColor, fragNormal, fragEmissive, fragRough, mat.type]);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDeepWP;\nvarying vec3 vDeepWN;\nuniform float uTime;\n${vertexPars}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${normalBegin}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexBegin}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n{ vec4 dwp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n dwp = instanceMatrix * dwp;\n#endif\n vDeepWP = (modelMatrix * dwp).xyz;\n vec3 dwn = objectNormal;\n#ifdef USE_INSTANCING\n dwn = mat3(instanceMatrix) * dwn;\n#endif\n vDeepWN = normalize(mat3(modelMatrix) * dwn); }\n${vertexEnd}`);
    let fs = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDeepWP;\nvarying vec3 vDeepWN;\n${WATER_GLSL}\n${fragPars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${fragColor}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${fragNormal}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${fragEmissive}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${fragRough}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
#if defined( STANDARD ) && !defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
      {
        vec3 dwN = inverseTransformDirection( geometryNormal, viewMatrix );
        vec3 dwV = inverseTransformDirection( geometryViewDir, viewMatrix );
        vec3 dwR = reflect( -dwV, dwN );
        iblIrradiance += PI * deepEnvDiffuse( dwN ) * ${envIntensity.toFixed(3)};
        radiance += mix( deepEnv( dwR ), deepEnvDiffuse( dwR ), sqrt( material.roughness ) ) * ${envIntensity.toFixed(3)};
      }
#endif`);
    if (caustics) {
      fs = fs.replace('#include <lights_fragment_begin>', `vec3 deepC = mix(vec3(1.0), deepCaustics(vDeepWP), ${causticScale.toFixed(3)});\n` +
        THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n directLight.color *= deepC;'));
    }
    if (fog) fs = fs.replace('#include <fog_fragment>', `gl_FragColor.rgb = deepFog(gl_FragColor.rgb, vDeepWP, ${fogScale.toFixed(3)});`);
    shader.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => cacheKey(sig);
  return mat;
}

/** Depth material for shadows that shares a vertex animation hook. */
export function animatedDepthMaterial({ vertexPars = '', vertexBegin = '', uniforms = {}, alphaMap = null, alphaTest = 0 } = {}) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap, alphaTest });
  const sig = JSON.stringify([vertexPars, vertexBegin, !!alphaMap]);
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\n${vertexPars}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexBegin}`);
  };
  m.customProgramCacheKey = () => cacheKey('depth' + sig);
  return m;
}

/** The ambient water "sky": a camera-relative sphere showing the water colour in every direction. */
export function waterDome() {
  const mat = clipShader({
    uniforms: U,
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
      varying vec3 vWP;
      void main(){
        vec3 d = normalize(vWP - cameraPosition);
        gl_FragColor = vec4(deepWater(d), 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(2400, 48, 24), mat);
  m.renderOrder = -1000;
  m.frustumCulled = false;
  m.name = 'water-dome';
  return m;
}
