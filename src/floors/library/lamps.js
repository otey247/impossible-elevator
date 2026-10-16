import * as THREE from 'three';
import { clipShader } from '../common.js';

/*
 * Lighting for an infinite, instanced library.
 *
 * Every level is the same geometry drawn many times, so real lights would only ever light one of
 * them. Instead each MeshStandardMaterial gets a small analytic lighting pass: the "per level"
 * lamps are evaluated at the level the fragment belongs to (so every gallery, up and down the
 * shaft, is lit by its own pair of globes), plus a few static lamps that exist only at the
 * player's level. Region masks stop light from passing through walls between rooms.
 * The fog is also patched: the haze brightens toward the top of the shaft and darkens toward
 * the abyss, which sells the idea that it goes on forever in both directions.
 */

export const FOG_COLOR = new THREE.Color(0.105, 0.06, 0.027);
export const FOG_DENSITY = 0.045;

/** GLSL: vertical fog tint as a function of height difference to the camera. */
export const FOG_TINT_GLSL = /* glsl */`
  vec3 libFogTint(float dy) {
    float up = smoothstep(0.0, 42.0, dy), dn = smoothstep(0.0, 42.0, -dy);
    return vec3(1.0) + vec3(0.42, 0.36, 0.26) * up - vec3(0.62, 0.66, 0.72) * dn;
  }`;

export function createLampLighting({ pitch, levelLamps, staticLamps }) {
  const NL = levelLamps.length, NS = staticLamps.length;
  const U = {
    uLP: { value: levelLamps.map((l) => l.pos.clone()) },
    uLC: { value: levelLamps.map((l) => l.color.clone()) },
    uLR: { value: levelLamps.map((l) => l.region.clone()) },
    uLU: { value: levelLamps.map((l) => l.up ?? 1) },
    uSP: { value: staticLamps.map((l) => l.pos.clone()) },
    uSC: { value: staticLamps.map((l) => l.color.clone()) },
    uSR: { value: staticLamps.map((l) => l.region.clone()) },
    uSU: { value: staticLamps.map((l) => l.up ?? 1) },
    uPitch: { value: pitch },
  };

  const VERT_PARS = 'varying vec3 vLW;\n';
  const VERT = /* glsl */`
    {
      vec4 lw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        lw = instanceMatrix * lw;
      #endif
      vLW = (modelMatrix * lw).xyz;
    }`;
  const FRAG_PARS = /* glsl */`
    varying vec3 vLW;
    uniform vec3 uLP[${NL}]; uniform vec3 uLC[${NL}]; uniform vec4 uLR[${NL}]; uniform float uLU[${NL}];
    uniform vec3 uSP[${NS}]; uniform vec3 uSC[${NS}]; uniform vec4 uSR[${NS}]; uniform float uSU[${NS}];
    uniform float uPitch;
    ${FOG_TINT_GLSL}
    // region: x = zmin, y = zmax, z = soft edge, w = range
    // up: fraction of the light the lamp throws upward (shaded tops)
    void libLamp(vec3 lp, vec3 lc, vec4 rg, float up, vec3 N, vec3 V, PhysicalMaterial material, inout ReflectedLight rl) {
      vec3 d = lp - vLW;
      float d2 = dot(d, d);
      float dist = sqrt(d2);
      float w = pow(saturate(1.0 - pow(dist / rg.w, 4.0)), 2.0);
      w *= mix(1.0, up, smoothstep(-0.15, 0.7, -d.y / dist));
      w *= smoothstep(rg.x - rg.z, rg.x, vLW.z) * (1.0 - smoothstep(rg.y, rg.y + rg.z, vLW.z));
      if (w <= 0.0) return;
      vec3 L = normalize((viewMatrix * vec4(d / dist, 0.0)).xyz);
      float NoL = saturate(dot(N, L));
      vec3 irr = lc * (NoL * w / max(d2, 0.09));
      rl.directDiffuse += irr * BRDF_Lambert(material.diffuseContribution);
      rl.directSpecular += irr * BRDF_GGX(L, V, N, material);
    }`;
  const FRAG = /* glsl */`
    {
      float lvl = floor((vLW.y + 0.25) / uPitch);
      vec3 off = vec3(0.0, lvl * uPitch, 0.0);
      for (int i = 0; i < ${NL}; i++) libLamp(uLP[i] + off, uLC[i], uLR[i], uLU[i], geometryNormal, geometryViewDir, material, reflectedLight);
      if (abs(lvl) < 0.5) {
        for (int i = 0; i < ${NS}; i++) libLamp(uSP[i], uSC[i], uSR[i], uSU[i], geometryNormal, geometryViewDir, material, reflectedLight);
      }
    }`;
  const FOG = /* glsl */`
    #ifdef USE_FOG
      float fogFactor = 1.0 - exp(- fogDensity * fogDensity * vFogDepth * vFogDepth);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * libFogTint(vLW.y - cameraPosition.y), fogFactor);
    #endif`;

  /** Patch a MeshStandardMaterial (or Physical). `extra(shader)` can chain more edits. */
  function patch(mat, extra = null, key = '') {
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT}`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${FRAG_PARS}`)
        .replace('#include <lights_fragment_end>', `${FRAG}\n#include <lights_fragment_end>`)
        .replace('#include <fog_fragment>', FOG);
      if (extra) extra(s);
    };
    mat.customProgramCacheKey = () => `liblamp${NL}_${NS}${key}`;
    return mat;
  }

  /** Same fog tint for materials without lighting (MeshBasic): adds the world-position varying. */
  function patchFogOnly(mat, extra = null, key = '') {
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT}`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vLW;\n${FOG_TINT_GLSL}`)
        .replace('#include <fog_fragment>', FOG);
      if (extra) extra(s);
    };
    mat.customProgramCacheKey = () => `libfog${key}`;
    return mat;
  }

  return { uniforms: U, patch, patchFogOnly };
}

/** The warm void beyond the last gallery: same tint as the fog, by view direction. */
export function voidDome() {
  const mat = clipShader({
    uniforms: { uC: { value: FOG_COLOR } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vDir = position;
        vec4 mvPosition = vec4(mat3(viewMatrix) * position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uC; varying vec3 vDir;
      ${FOG_TINT_GLSL}
      void main(){
        vec3 d = normalize(vDir);
        gl_FragColor = vec4(uC * libFogTint(d.y * 60.0), 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
  m.frustumCulled = false;
  m.renderOrder = -1000;
  m.name = 'library-void';
  return m;
}

/**
 * Environment for reflections (brass, polished wood, the parquet): a dim warm room with a bright
 * band of lamps around the horizon and a glowing haze up the shaft. CPU half-float equirect
 * (no render passes at build time).
 */
export function buildEnvironment() {
  const W = 256, H = 128;
  const data = new Uint16Array(W * H * 4);
  const toH = THREE.DataUtils.toHalfFloat;
  const lamps = [];
  for (let i = 0; i < 9; i++) lamps.push({ az: i / 9 * Math.PI * 2 + 0.3, el: 0.12 + (i % 3) * 0.05, s: i % 2 ? 0.05 : 0.08 });
  for (let j = 0; j < H; j++) {
    const v = (j + 0.5) / H;
    const el = (v - 0.5) * Math.PI;
    const y = Math.sin(el);
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W;
      const az = (u - 0.5) * Math.PI * 2;
      // walls: dark walnut and leather, warmer around eye level; haze up the shaft, dark below
      const band = Math.exp(-Math.pow(y / 0.35, 2));
      let r = 0.025 + 0.06 * band, g = 0.014 + 0.034 * band, b = 0.007 + 0.016 * band;
      if (y > 0) { const k = Math.pow(y, 3); r += 0.16 * k; g += 0.095 * k; b += 0.045 * k; }
      else { const k = Math.pow(-y, 2); r *= 1 - 0.6 * k; g *= 1 - 0.6 * k; b *= 1 - 0.6 * k; }
      // shelving rhythm: vertical banding (books vs. pilasters)
      const rib = 0.75 + 0.25 * Math.cos(az * 18);
      r *= rib; g *= rib; b *= rib;
      for (const l of lamps) {
        let da = Math.abs(az - (l.az - Math.PI)); da = Math.min(da, Math.PI * 2 - da);
        const dd = Math.hypot(da * Math.cos(el), el - l.el);
        const k = Math.exp(-Math.pow(dd / l.s, 2));
        r += 6.0 * k; g += 3.6 * k; b += 1.6 * k;
      }
      const o = (j * W + i) * 4;
      data[o] = toH(r); data[o + 1] = toH(g); data[o + 2] = toH(b); data[o + 3] = toH(1);
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}
