import * as THREE from 'three';

/**
 * Forest light environment shared by every material on the floor:
 *  - a canopy "gobo": sunlight is projected through a canopy-gap texture lying on a plane at
 *    canopy height, so pools of sun on the ground, lit stripes on trunks, glowing dust and the
 *    volumetric shafts all line up;
 *  - an analytic height fog with warm forward scattering toward the sun (atmospheric perspective);
 *  - wind sway + leaf translucency for foliage.
 */
export function createForestEnv({ sunDir, sunColor, canopyH, goboTex, goboCenter, goboSize, fogCol, fogSun, fog, noiseTex, trunks }) {
  const U = {
    uTime: { value: 0 },
    uRoll: { value: 0 }, // 1 while the land is rolled into a tube (see roll.js)
    uWind: { value: 0.3 },
    uSunDir: { value: sunDir.clone() },
    uSunCol: { value: sunColor.clone() },
    uGobo: { value: goboTex },
    uGoboXf: { value: new THREE.Vector4(canopyH, 1 / goboSize, goboCenter.x, goboCenter.y) },
    uFogCol: { value: fogCol.clone() },
    uFogSun: { value: fogSun.clone() },
    uNoiseT: { value: noiseTex },
    uTrunk: { value: trunks.map((t) => new THREE.Vector3(t.x, t.z, t.R)) }, // big trunks that water should mirror
    uFogP: { value: new THREE.Vector4(fog.density, fog.falloff, fog.sunPow, fog.sunAmt) },
  };

  const GLSL = /* glsl */`
uniform float uTime;
uniform float uRoll;
uniform float uWind;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform sampler2D uGobo;
uniform vec4 uGoboXf;
uniform vec3 uFogCol;
uniform vec3 uFogSun;
uniform vec4 uFogP;
uniform sampler2D uNoiseT;
uniform vec3 uTrunk[${trunks.length}];
const vec3 ROLL_END = vec3(-0.080, 0.105, -0.991);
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
/** What still water shows: bright haze low down, black canopy with holes of sky above, the nearest great trunks. */
vec3 mirrored(vec3 p, vec3 r){
  r.y = abs(r.y);
  float gap = smoothstep(0.52, 0.70, texture2D(uNoiseT, (p.xz + r.xz / max(r.y, 0.1) * 40.0) * 0.011).r);
  vec3 c = mix(fogColorFor(r) * 2.2, mix(vec3(0.030, 0.048, 0.042), vec3(0.80, 0.95, 1.02), gap), smoothstep(0.18, 0.5, r.y));
  vec2 d = normalize(r.xz + 1e-5);
  // the rows of trunks beyond, as dark upright bars that end where the crowns begin
  float bars = texture2D(uNoiseT, vec2(atan(d.x, d.y) * 3.7, 0.13 + r.y * 0.03)).g;
  c = mix(c, c * vec3(0.13, 0.15, 0.17), smoothstep(0.46, 0.54, bars) * smoothstep(0.75, 0.3, r.y));
  float shiver = (texture2D(uNoiseT, p.xz * vec2(1.1, 2.7) + uTime * 0.006).g - 0.5) * 1.6;
  for (int i = 0; i < ${trunks.length}; i++) {
    vec2 o = uTrunk[i].xy - p.xz; float along = dot(o, d), off = abs(o.x * d.y - o.y * d.x) + shiver;
    float R = uTrunk[i].z * (0.92 + 0.8 * exp(-max(along, 0.0) * r.y / max(length(r.xz), 0.2) * 0.4)); // wider at the foot
    if (along > 0.0) c = mix(c, vec3(0.03, 0.024, 0.02) + uFogCol * min(along * 0.012, 0.8), smoothstep(R * 1.2, R * 0.85, off));
  }
  return c;
}
`;

  const DIR_MARK = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
  const RE_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

  function lightsChunk(gobo, trans) {
    const src = THREE.ShaderChunk.lights_fragment_begin;
    const i = src.indexOf(DIR_MARK);
    let tail = src.slice(i);
    if (gobo) tail = tail.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= canopyGobo(vWPos);');
    // light that enters the far side of a leaf, on its way through
    if (trans) tail = tail.replace(RE_CALL, `${RE_CALL}\n\t\tfThrough += directLight.color * clamp(0.3 - 0.9 * dot(geometryNormal, directLight.direction), 0.0, 1.0);`);
    return `vec3 fThrough = vec3(0.0);\n${src.slice(0, i)}${tail}`;
  }

  const SWAY = {
    // whole boughs breathe slowly; ferns and leaves tremble
    bough: 'float amp = s * (0.05 + 0.12 * gust); transformed += vec3(sin(uTime * 0.9 + ph), sin(uTime * 1.3 + ph * 1.3) * 0.5, cos(uTime * 0.8 + ph)) * amp;',
    leaf: 'float amp = s * (0.012 + 0.045 * gust); transformed += vec3(sin(uTime * 1.6 + ph) * 0.7 + sin(uTime * 3.7 + ph * 2.1) * 0.3, sin(uTime * 2.3 + ph) * 0.3, cos(uTime * 1.3 + ph * 1.7) * 0.7) * amp;',
  };

  /**
   * Patch a built-in Standard material with the forest's light.
   *  sway      'bough' | 'leaf' (needs the attribute aSway = [how far it may move, phase])
   *  leaf      strength of light shining through; the material's normalMap must be an atlas data sheet
   *            (rg = normal, b = thinness) and its map must have alpha
   *  billboard the instance turns to face the eye about its trunk
   *  extra     { key, uniforms, pars, map, normal, surface, post }: shader snippets, in the order they run.
   *            `map` replaces the colour lookup and `normal` the normal lookup
   */
  function patch(mat, { gobo = true, fog = true, sway = null, leaf = 0, billboard = false, extra = {} } = {}) {
    const key = `forest|${gobo}|${fog}|${sway}|${leaf}|${billboard}|${extra.key || ''}`;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, extra.uniforms);
      let vs = sh.vertexShader, fs = sh.fragmentShader;
      vs = vs.replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform float uWind;\nvarying vec3 vWPos;\n${sway ? 'attribute vec2 aSway;\n' : ''}${extra.vpars || ''}`);
      if (billboard) {
        vs = vs.replace('#include <beginnormal_vertex>', `vec2 toEye = normalize(eyeFrom(instanceMatrix[3].xyz).xz - instanceMatrix[3].xz);
          vec3 objectNormal = vec3(toEye.x, 0.0, toEye.y);`);
      }
      vs = vs.replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        ${billboard ? 'transformed = vec3(toEye.y * position.x, position.y, -toEye.x * position.x);' : ''}
        ${sway ? `{
          vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = instanceMatrix[3].xyz;
          #endif
          float ph = dot(ip.xz, vec2(0.37, 0.23)) + aSway.y * 6.2831;
          float s = aSway.x * aSway.x;
          float gust = 0.35 + uWind * 0.9 + 0.35 * sin(uTime * 0.31 + ip.x * 0.05) * sin(uTime * 0.17 + ip.z * 0.04);
          ${SWAY[sway]}
        }` : ''}
        ${extra.vmain || ''}`);
      vs = vs.replace('#include <fog_vertex>', /* glsl */`#include <fog_vertex>
        {
          vec4 wp_ = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp_ = instanceMatrix * wp_;
          #endif
          vWPos = (modelMatrix * wp_).xyz;
        }`);
      fs = fs.replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nfloat fThin = 0.0;\n${GLSL}\n${extra.pars || ''}`);
      if (extra.map) fs = fs.replace('#include <map_fragment>', extra.map).replace('#include <color_fragment>', '');
      if (extra.surface) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${extra.surface}`);
      if (extra.normal) fs = fs.replace('#include <normal_fragment_maps>', extra.normal);
      if (leaf) {
        // three softens the portal clip under alphaToCoverage by dividing by the slope of the distance to
        // the plane. Core parks the unused plane 10,000 km away, where that slope rounds to nothing and
        // every leaf is thrown away: take the plain cut instead
        fs = fs.replace('#include <clipping_planes_fragment>', THREE.ShaderChunk.clipping_planes_fragment.replaceAll('ALPHA_TO_COVERAGE', 'SOFT_CLIP'));
        // averaged alpha thins out with distance: give small copies of a leaf their share back
        fs = fs.replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
          {
            vec2 tx = vMapUv * vec2(textureSize(map, 0)), dx = dFdx(tx), dy = dFdy(tx);
            diffuseColor.a *= 1.0 + 0.16 * clamp(0.5 * log2(min(max(dot(dx, dx), dot(dy, dy)), 4.0 * min(dot(dx, dx), dot(dy, dy)) + 1.0)), 0.0, 4.0);
          }`);
        // afloat among the crowns (see roll.js), boughs right in front of the eye draw back
        if (sway === 'bough') fs = fs.replace('#include <alphatest_fragment>', 'diffuseColor.a *= mix(1.0, smoothstep(3.0, 9.0, 1.0 / gl_FragCoord.w), uRoll);\n#include <alphatest_fragment>');
        // one pixel of soft edge for the multisampling. (three's own version divides by the slope of
        // alpha, which is zero inside a leaf: some drivers then drop the pixel)
        fs = fs.replace('#include <alphatest_fragment>', /* glsl */`
          diffuseColor.a = clamp((diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), 1e-3) + 0.5, 0.0, 1.0);
          if (diffuseColor.a <= 0.0) discard;`);
        fs = fs.replace('#include <normal_fragment_maps>', /* glsl */`{
            vec3 a = texture2D(normalMap, vNormalMapUv).xyz;
            fThin = a.b;
            vec2 b = (a.xy * 2.0 - 1.0) * normalScale;
            normal = normalize(tbn * vec3(b, sqrt(max(1.0 - dot(b, b), 0.05))));
            // a leaf seen from below still takes most of its light from the sky above
            vec3 up = viewMatrix[1].xyz; float rise = dot(normal, up);
            normal = normalize(normal + up * (0.5 * (abs(rise) - rise)));
          }`);
        fs = fs.replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
          {
            vec3 vd = normalize(vWPos - cameraPosition);
            float fwd = pow(max(dot(vd, uSunDir), 0.0), 3.0);
            // light through a leaf comes out greener and purer than the leaf looks from the front
            vec3 through = diffuseColor.rgb * vec3(0.95, 1.45, 0.45) * fThin;
            reflectedLight.indirectDiffuse += reflectedLight.indirectDiffuse * vec3(0.55, 0.85, 0.25) * fThin;
            reflectedLight.directDiffuse += through * fThrough * (${leaf.toFixed(3)} * (0.45 + 0.9 * fwd)) * RECIPROCAL_PI;
          }`);
      }
      fs = fs.replace('#include <lights_fragment_begin>', lightsChunk(gobo, leaf > 0));
      if (extra.post) fs = fs.replace('#include <opaque_fragment>', `${extra.post}\n#include <opaque_fragment>`);
      if (fog) fs = fs.replace('#include <fog_fragment>', 'gl_FragColor.rgb = forestFog(gl_FragColor.rgb, vWPos);');
      sh.vertexShader = vs;
      sh.fragmentShader = fs;
    };
    mat.needsUpdate = true;
    return mat;
  }

  return { U, GLSL, patch };
}
