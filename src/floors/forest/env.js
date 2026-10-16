import * as THREE from 'three';

/**
 * Forest light environment shared by every material on the floor:
 *  - a canopy "gobo": sunlight is projected through a canopy-gap texture lying on a plane at
 *    canopy height, so pools of sun on the ground, lit stripes on trunks, glowing dust and the
 *    volumetric shafts all line up;
 *  - an analytic height fog with warm forward scattering toward the sun (atmospheric perspective);
 *  - wind sway + leaf translucency for foliage.
 */
export function createForestEnv({ sunDir, sunColor, canopyH, goboTex, goboCenter, goboSize, fogCol, fogSun, fog }) {
  const U = {
    uTime: { value: 0 },
    uWind: { value: 0.3 },
    uSunDir: { value: sunDir.clone() },
    uSunCol: { value: sunColor.clone() },
    uGobo: { value: goboTex },
    uGoboXf: { value: new THREE.Vector4(canopyH, 1 / goboSize, goboCenter.x, goboCenter.y) },
    uFogCol: { value: fogCol.clone() },
    uFogSun: { value: fogSun.clone() },
    uFogP: { value: new THREE.Vector4(fog.density, fog.falloff, fog.sunPow, fog.sunAmt) },
  };

  const GLSL = /* glsl */`
uniform float uTime;
uniform float uWind;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform sampler2D uGobo;
uniform vec4 uGoboXf;
uniform vec3 uFogCol;
uniform vec3 uFogSun;
uniform vec4 uFogP;
vec2 goboUV(vec3 wp){
  float t = (uGoboXf.x - wp.y) / uSunDir.y;
  vec2 p = wp.xz + uSunDir.xz * t;
  vec2 sway = vec2(sin(uTime * 0.53 + p.y * 0.031), cos(uTime * 0.47 + p.x * 0.027)) * (0.12 + uWind * 0.35);
  return (p + sway - uGoboXf.zw) * uGoboXf.y + 0.5;
}
float canopyGobo(vec3 wp){
  float g = texture2D(uGobo, goboUV(wp)).r;
  return mix(g, 1.0, smoothstep(uGoboXf.x - 6.0, uGoboXf.x + 20.0, wp.y));
}
float fogAmount(vec3 wp){
  vec3 d = wp - cameraPosition;
  float dist = length(d);
  float a = uFogP.y;
  float h0 = cameraPosition.y;
  float dy = d.y;
  float k = abs(dy) > 0.05 ? (exp(-a * h0) - exp(-a * (h0 + dy))) / (a * dy) : exp(-a * (h0 + dy * 0.5));
  return 1.0 - exp(-uFogP.x * dist * k);
}
vec3 fogColorFor(vec3 rd){
  float s = max(dot(rd, uSunDir), 0.0);
  return uFogCol + uFogSun * (pow(s, uFogP.z) * uFogP.w + pow(s, 2.0) * 0.18);
}
vec3 forestFog(vec3 col, vec3 wp){
  vec3 rd = normalize(wp - cameraPosition);
  return mix(col, fogColorFor(rd), fogAmount(wp));
}
`;

  const DIR_MARK = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
  const RE_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

  function lightsChunk(gobo, trans) {
    let src = THREE.ShaderChunk.lights_fragment_begin;
    const i = src.indexOf(DIR_MARK);
    let head = src.slice(0, i), tail = src.slice(i);
    if (gobo) tail = tail.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= canopyGobo(vWPos);');
    if (trans) tail = tail.replace(RE_CALL, `${RE_CALL}\n\t\tfTransAcc += directLight.color;`);
    return `vec3 fTransAcc = vec3(0.0);\n${head}${tail}`;
  }

  /**
   * Patch a built-in (Standard/Physical) material.
   * opts: gobo (bool), fog (bool), sway ('fern' | 'foliage' | 'grass' | null), trans (translucency 0..1),
   *       extraFrag: { pars, main } (inserted before lights), key: cache key suffix
   */
  function patch(mat, opts = {}) {
    const { gobo = true, fog = true, sway = null, trans = 0, transBase = 0.25, extra = null, vextra = null } = opts;
    const key = `forest|${gobo}|${fog}|${sway}|${trans}|${transBase}|${extra ? extra.key : ''}|${vextra ? vextra.key : ''}`;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      if (extra && extra.uniforms) Object.assign(sh.uniforms, extra.uniforms);
      if (vextra && vextra.uniforms) Object.assign(sh.uniforms, vextra.uniforms);
      let vs = sh.vertexShader, fs = sh.fragmentShader;
      vs = vs.replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform float uWind;\nvarying vec3 vWPos;\n${sway ? 'attribute vec2 aSway;\n' : ''}${vextra ? vextra.pars : ''}`);
      let swayCode = '';
      if (sway) {
        swayCode = /* glsl */`
        {
          vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #endif
          float ph = dot(ip.xz, vec2(0.37, 0.23)) + aSway.y * 6.2831;
          float s = aSway.x * aSway.x;
          float gust = 0.35 + uWind * 0.9 + 0.35 * sin(uTime * 0.31 + ip.x * 0.05) * sin(uTime * 0.17 + ip.z * 0.04);
          ${sway === 'foliage'
            ? 'float amp = s * (0.06 + 0.14 * gust); transformed += vec3(sin(uTime * 0.9 + ph), sin(uTime * 1.3 + ph * 1.3) * 0.4, cos(uTime * 0.8 + ph)) * amp;'
            : 'float amp = s * (0.025 + 0.06 * gust); transformed.x += (sin(uTime * 1.6 + ph) * 0.7 + sin(uTime * 3.7 + ph * 2.1) * 0.3) * amp; transformed.z += cos(uTime * 1.3 + ph * 1.7) * amp * 0.7; transformed.y += sin(uTime * 2.3 + ph) * amp * 0.25;'}
        }`;
      }
      vs = vs.replace('#include <begin_vertex>', `#include <begin_vertex>\n${swayCode}\n${vextra ? vextra.main : ''}`);
      vs = vs.replace('#include <fog_vertex>', /* glsl */`#include <fog_vertex>
        {
          vec4 wp_ = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp_ = instanceMatrix * wp_;
          #endif
          vWPos = (modelMatrix * wp_).xyz;
        }`);
      fs = fs.replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${GLSL}\n${extra ? extra.pars : ''}`);
      if (extra && extra.main) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${extra.main}`);
      if (extra && extra.normal) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${extra.normal}`);
      if (extra && extra.color) fs = fs.replace('#include <color_fragment>', `#include <color_fragment>\n${extra.color}`);
      fs = fs.replace('#include <lights_fragment_begin>', lightsChunk(gobo, trans > 0));
      if (trans > 0) {
        fs = fs.replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
          {
            vec3 vd = normalize(vWPos - cameraPosition);
            float fwd = pow(max(dot(vd, uSunDir), 0.0), 4.0);
            reflectedLight.directDiffuse += diffuseColor.rgb * fTransAcc * (${trans.toFixed(3)} * (${transBase.toFixed(3)} + 1.5 * fwd)) * RECIPROCAL_PI;
          }`);
      }
      if (extra && extra.post) fs = fs.replace('#include <opaque_fragment>', `${extra.post}\n#include <opaque_fragment>`);
      if (fog) fs = fs.replace('#include <fog_fragment>', 'gl_FragColor.rgb = forestFog(gl_FragColor.rgb, vWPos);');
      sh.vertexShader = vs;
      sh.fragmentShader = fs;
    };
    mat.needsUpdate = true;
    return mat;
  }

  return { U, GLSL, patch };
}
