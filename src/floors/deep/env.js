import * as THREE from 'three';
import { clipShader } from '../common.js';

/* Shared underwater look: water colour, absorption that eats red first, light patterned by the waves. */

export const SURFACE_Y = 31;
/** Direction TOWARD the (refracted) sun, underwater: ahead and to the left, so shafts lean toward the visitor. */
export const SUN_DIR = new THREE.Vector3(-0.46, 1, -0.28).normalize();
/** Direction toward the sun in air (Snell: sin(a) = 1.33 sin(w)). */
export const SUN_AIR = (() => {
  const h = Math.hypot(SUN_DIR.x, SUN_DIR.z), sa = Math.min(0.99, h * 1.33);
  return new THREE.Vector3(SUN_DIR.x / h * sa, Math.sqrt(1 - sa * sa), SUN_DIR.z / h * sa).normalize();
})();

export const U = {
  uTime: { value: 0 },
  uDoorLit: { value: 0 }, // how far the car stands open here
  uTorch: { value: new THREE.Vector4(0, 0, 0, 0) }, uTorchDir: { value: new THREE.Vector3(0, 0, -1) }, // the visitor's lamp: place, strength
  uPress: { value: new THREE.Vector4(0, 0, 0, 0) },
  uGloom: { value: 0 }, // 0 a clear day .. 1 something has come between us and the light
  uLight: { value: null }, // R caustic net, G broad shafts, B soft noise
  uSunDir: { value: SUN_DIR },
  uSurfaceY: { value: SURFACE_Y },
  uAbsorb: { value: new THREE.Vector3(0.078, 0.030, 0.0225) }, // per metre: red goes first
  uWaterUp: { value: new THREE.Color(0.05, 0.44, 0.60) },
  uWaterMid: { value: new THREE.Color(0.008, 0.125, 0.25) },
  uWaterDeep: { value: new THREE.Color(0.0012, 0.010, 0.036) },
};

export const WATER_GLSL = /* glsl */`
uniform float uTime, uSurfaceY, uGloom;
uniform sampler2D uLight;
uniform vec3 uSunDir, uAbsorb, uWaterUp, uWaterMid, uWaterDeep;

// what the open water looks like in a direction, without the shafts (those are marched, see water.js)
vec3 deepWater(vec3 dir) {
  float y = dir.y;
  vec3 c = y > 0.0 ? mix(uWaterMid, uWaterUp, pow(y, 1.15)) : mix(uWaterMid, uWaterDeep, pow(min(-y * 1.5, 1.0), 0.55));
  float s = max(dot(dir, uSunDir), 0.0);
  c += vec3(0.03, 0.3, 0.36) * (0.16 * s * s * s + 0.7 * pow(s, 14.0));
  // the eye itself may sink into the dark
  return c * (0.55 + 0.6 * clamp(cameraPosition.y / uSurfaceY, -0.8, 1.0)) * (1.0 - 0.5 * uGloom);
}
// daylight left at a depth: dims and turns blue below the shelf
vec3 deepDaylight(float y) { return exp(min(y - 6.0, 0.0) * vec3(0.085, 0.042, 0.03)) ; }
// the ambient light field: bright from above, blue from the sides, warm sand bounce from below
vec3 deepEnv(vec3 dir) {
  float y = dir.y;
  return y > 0.0 ? mix(uWaterMid * 1.6, vec3(0.42, 0.74, 0.8), pow(y, 1.5)) * (1.0 + 2.5 * pow(y, 8.0)) : mix(uWaterMid * 1.6, vec3(0.09, 0.12, 0.11), -y);
}
vec3 deepEnvDiffuse(vec3 n) {
  float k = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
  // the eye has adapted to the blue: close to, colours read almost true
  vec3 c = mix(vec3(0.125, 0.128, 0.108), vec3(0.30, 0.43, 0.47), k * k * (1.6 - 0.6 * k));
  return c + vec3(0.07, 0.09, 0.085) * max(dot(n, uSunDir), 0.0);
}
vec3 deepFog(vec3 col, vec3 wp, float scale) {
  vec3 v = wp - cameraPosition; float d = length(v);
  vec3 tr = exp(-d * d / (d + 3.0) * scale * uAbsorb); // the first metres are glass clear: colours keep their warmth in reach
  return col * tr + deepWater(v / max(d, 1e-4)) * (1.0 - tr);
}
// lamps: the open doorway, a tall warm window at the origin that faces the reef, and what the visitor carries. Direction and strength
uniform float uDoorLit; uniform vec4 uTorch; uniform vec3 uTorchDir;
const vec3 DOOR_WARM = vec3(1.0, 0.70, 0.42), TORCH_WHITE = vec3(1.0, 0.95, 0.86);
vec4 doorLight(vec3 P) { vec3 q = vec3(clamp(P.x, -0.40, 0.40), clamp(P.y, 0.25, 2.0), -0.02) - P; float d2 = dot(q, q), d = sqrt(d2); q /= d; return vec4(q, uDoorLit * smoothstep(0.0, 0.35, q.z) * 30.0 / (d2 + 3.0)); }
vec4 torchLight(vec3 P) { vec3 q = uTorch.xyz - P; float d2 = dot(q, q), d = sqrt(d2); q /= d; return vec4(q, uTorch.w * smoothstep(0.55, 0.95, dot(-q, uTorchDir)) * 19.0 / (d2 + 3.0)); }
vec3 throughWater(vec3 P, vec3 from) { return exp(-(distance(P, from)) * uAbsorb * 0.8); }
// where the ray of sunlight through p entered the water
vec2 deepEntry(vec3 p) { return p.xz + uSunDir.xz / uSunDir.y * (uSurfaceY - p.y); }
vec3 deepCaustics(vec3 wp) {
  vec2 p = deepEntry(wp);
  float t = uTime;
  vec2 w = vec2(sin(p.y * 0.7 + t * 0.55), cos(p.x * 0.6 - t * 0.5)) * 0.02 + vec2(sin(p.x * 1.9 - t * 0.9), cos(p.y * 1.7 + t * 0.8)) * 0.008;
  vec2 uv1 = p * 0.115 + vec2(t * 0.011, t * 0.006) + w;
  vec2 uv2 = mat2(0.8, 0.6, -0.6, 0.8) * p * 0.093 - vec2(t * 0.008, -t * 0.010) - w * 0.8;
  float blur = clamp((uSurfaceY - wp.y - 20.0) * 0.09, 0.0, 4.0); // the net softens with depth
  vec2 o = vec2(0.0022, 0.0014);
  vec3 a = vec3(texture2D(uLight, uv1 + o, blur).r, texture2D(uLight, uv1, blur).r, texture2D(uLight, uv1 - o, blur).r);
  vec3 b = vec3(texture2D(uLight, uv2 + o, blur).r, texture2D(uLight, uv2, blur).r, texture2D(uLight, uv2 - o, blur).r);
  // stored as a square root: a * b is the mean of the two layers with crossings lit up
  vec3 c = a * b * 5.0;
  // broad swells focus the light too, and line the bright patches up with the shafts
  float swell = texture2D(uLight, p * 0.021 + vec2(t * 0.0035, -t * 0.002)).g;
  return (0.20 + c * c * 0.62) * (0.62 + 1.7 * swell);
}
`;

/** Bend a view-space normal by a height known only per pixel (screen-space derivatives). */
export const BUMP_GLSL = /* glsl */`
vec3 deepBump(vec3 P, vec3 N, float h, float scale) {
  vec3 sx = dFdx(P), sy = dFdy(P), r1 = cross(sy, N), r2 = cross(N, sx);
  float det = dot(sx, r1);
  return normalize(abs(det) * N - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * scale);
}
`;

/** Tangent-space detail on a view-space normal, with the frame taken from the uv derivatives. */
export const TANGENT_GLSL = /* glsl */`
vec3 deepTangent(vec3 P, vec3 N, vec2 uv, vec2 t) {
  vec3 px = dFdx(P), py = dFdy(P), a = cross(py, N), b = cross(N, px); vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 T = a * ux.x + b * uy.x, B = a * ux.y + b * uy.y;
  float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  return normalize(T * k * t.x + B * k * t.y + N * sqrt(max(1.0 - dot(t, t), 0.05)));
}
`;

/** Whatever grows where the visitor of visit.js lies down is pressed flat for as long as it is there: 1 standing .. 0 flat. */
export const PRESS_GLSL = /* glsl */`
uniform vec4 uPress; // where its snout and tail are, the line of its near flank, which way it faces (0: not here)
float standing(vec3 p) {
  float s = uPress.w; if (s == 0.0) return 1.0;
  float along = s * (uPress.x - p.x), past = s * (uPress.y - p.x), across = s * (uPress.z - p.z);
  return 1.0 - 0.97 * smoothstep(-0.8, 1.6, along) * (1.0 - smoothstep(-6.0, 14.0, past)) * smoothstep(-1.3, -0.5, across) * (1.0 - smoothstep(8.0, 11.0, across));
}`;

let _key = 0;
const keyOf = new Map();
function cacheKey(s) { if (!keyOf.has(s)) keyOf.set(s, 'deep' + (_key++)); return keyOf.get(s); }

/**
 * Patch a built-in lit material for the underwater look.
 * Hooks (GLSL strings): vertexPars, normalBegin (edit objectNormal), vertexBegin (edit transformed),
 * fragPars, fragColor (after map/color: edit diffuseColor), fragNormal (after normal maps: edit normal),
 * fragEmissive (edit totalEmissiveRadiance), fragRough (edit roughnessFactor / metalnessFactor).
 * Fragment hooks may also set deepAO (0..1, how much of the open water a point sees) and deepTrans
 * (0..1, how much sunlight passes through from behind).
 */
export function patchUnderwater(mat, opts = {}) {
  const {
    caustics = true, fog = true, fogScale = 1, causticScale = 1, envIntensity = 1, lamplight = 1,
    vertexPars = '', normalBegin = '', vertexBegin = '', vertexEnd = '',
    fragPars = '', fragColor = '', fragNormal = '', fragEmissive = '', fragRough = '', uniforms = {},
  } = opts;
  const sig = JSON.stringify([caustics, fog, fogScale, causticScale, envIntensity, lamplight, vertexPars, normalBegin, vertexBegin, vertexEnd, fragPars, fragColor, fragNormal, fragEmissive, fragRough, mat.type]);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDeepWP;\nvarying vec3 vDeepWN;\nuniform float uTime;\n${vertexPars}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${normalBegin}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexBegin}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n{ vec4 dwp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n dwp = instanceMatrix * dwp;\n#endif\n#ifdef USE_BATCHING\n dwp = batchingMatrix * dwp;\n#endif\n vDeepWP = (modelMatrix * dwp).xyz;\n vec3 dwn = objectNormal;\n#ifdef USE_INSTANCING\n dwn = mat3(instanceMatrix) * dwn;\n#endif\n#ifdef USE_BATCHING\n dwn = mat3(batchingMatrix) * dwn;\n#endif\n vDeepWN = normalize(mat3(modelMatrix) * dwn); }\n${vertexEnd}`);
    let fs = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vDeepWP;\nvarying vec3 vDeepWN;\nfloat deepAO = 1.0, deepTrans = 0.0;\n${WATER_GLSL}\n${fragPars}`)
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
        vec3 dwK = deepDaylight( vDeepWP.y ) * ${envIntensity.toFixed(3)} * ( 1.0 - 0.6 * uGloom );
        dwK *= deepAO * mix( vec3( 1.5, 1.06, 0.86 ), vec3( 1.0 ), smoothstep( 2.0, 16.0, length( vDeepWP - cameraPosition ) ) ); // the eye adapts: colours in reach look almost true
        iblIrradiance += PI * deepEnvDiffuse( dwN ) * dwK;
        radiance += mix( deepEnv( dwR ), deepEnvDiffuse( dwR ), sqrt( material.roughness ) ) * dwK;${lamplight ? `
        vec4 dwA = doorLight( vDeepWP ), dwB = torchLight( vDeepWP );
        iblIrradiance += ( DOOR_WARM * dwA.w * 0.27 * smoothstep( 0.4, 1.8, -vDeepWP.z ) * max( dot( dwN, dwA.xyz ) + 0.1, 0.0 ) * throughWater( vDeepWP, vec3( 0.0, 1.2, 0.0 ) )
          + TORCH_WHITE * dwB.w * max( dot( dwN, dwB.xyz ) + 0.1, 0.0 ) * throughWater( vDeepWP, uTorch.xyz ) ) * ( 0.35 + 0.65 * deepAO );` : ''}
      }
#endif`);
    if (caustics) {
      const [before, sunPart] = THREE.ShaderChunk.lights_fragment_begin.split('#if ( NUM_DIR_LIGHTS > 0 )');
      fs = fs.replace('#include <lights_fragment_begin>', `vec3 deepC = mix(vec3(1.0), deepCaustics(vDeepWP), ${causticScale.toFixed(3)}) * deepDaylight(vDeepWP.y);\n` +
        `${before}#if ( NUM_DIR_LIGHTS > 0 )${sunPart
          .replace('getDirectionalLightInfo( directionalLight, directLight );', '$&\n directLight.color *= deepC;')
          // sunlight that comes through thin tissue from behind
          .replace(/RE_Direct\( directLight[^;]*;/, `$&
            if (deepTrans > 0.0) reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * deepTrans * (0.35 + 0.65 * pow(max(dot(-geometryViewDir, directLight.direction), 0.0), 2.0)) * clamp(0.35 - dot(geometryNormal, directLight.direction), 0.0, 1.0);`)}`);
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
