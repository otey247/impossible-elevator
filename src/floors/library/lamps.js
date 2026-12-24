import * as THREE from 'three';
import { clipShader } from '../common.js';
import { AF, AO, PW, T30, BOARDS, ROWH } from './build.js';

/*
 * Lighting for an infinite, instanced library.
 *
 * Every level is the same geometry drawn many times, so real lights would only ever light one of
 * them. Instead each MeshStandardMaterial gets a small analytic lighting pass: the "per level"
 * lamps are evaluated at the level the fragment belongs to (so every gallery, up and down the
 * shaft, is lit by its own pair of globes), plus a few static lamps that exist only at the
 * player's level. Region masks stop light from passing through walls between rooms. A brass strip
 * lamp hangs in front of every bookcase and washes down the spines.
 * The fog is also patched: far above, the shaft dissolves into pale light, far below into midnight
 * blue, which sells the idea that it goes on forever in both directions.
 */

export const FOG_COLOR = new THREE.Color(0.026, 0.037, 0.06);
export const FOG_DENSITY = 0.036;

/** GLSL: vertical fog tint as a function of height difference to the camera. */
export const FOG_TINT_GLSL = /* glsl */`
  vec3 libFogTint(float dy) {
    float up = smoothstep(0.0, 42.0, dy), dn = smoothstep(0.0, 42.0, -dy);
    return vec3(1.0) + vec3(8.6, 7.6, 6.0) * up * up - vec3(0.78, 0.72, 0.6) * dn;
  }`;

/** GLSL: how far inside a gallery's open shaft a point stands, 0 at the balustrade. Both galleries, every storey. */
export const shaftGLSL = ({ radius, z0, z1 }) => /* glsl */`
  float libShaft(vec3 p, float soft) {
    vec2 q = abs(p.xz - vec2(0.0, p.z > ${((z0 + z1) / 2).toFixed(3)} ? ${z0.toFixed(3)} : ${z1.toFixed(3)}));
    return smoothstep(${radius.toFixed(3)} + soft, ${radius.toFixed(3)} - soft, max(q.y, q.y * 0.5 + q.x * 0.8660254));
  }`;
/** Pale light that falls down the shafts from somewhere far above the last gallery. */
export const SHAFT_LIGHT = new THREE.Color(0.66, 0.82, 1.0);

/** Where the strip lamps hang: distance from the gallery's centre, height above its floor. */
export const STRIP = { a: AF - 0.55, y: 3.26 };
const shelfGLSL = ({ z0, z1 }) => /* glsl */`
  // light on a point from the strip lamp of the nearest bookcase wall; xyz = direction, w = strength
  vec4 libShelf(vec3 p, float y) {
    vec2 q = p.xz - vec2(0.0, p.z > ${((z0 + z1) / 2).toFixed(3)} ? ${z0.toFixed(3)} : ${z1.toFixed(3)});
    vec3 s = vec3(q.y, 0.8660254 * q.x + 0.5 * q.y, 0.8660254 * q.x - 0.5 * q.y), m = abs(s);
    vec2 n = m.x > max(m.y, m.z) ? vec2(0.0, sign(s.x)) : m.y > m.z ? vec2(0.8660254, 0.5) * sign(s.y) : vec2(0.8660254, -0.5) * sign(s.z);
    float a = max(m.x, max(m.y, m.z)), along = abs(q.x * n.y - q.y * n.x);
    vec2 v = vec2(${STRIP.a.toFixed(3)} - a, ${STRIP.y.toFixed(3)} - y);
    float d = length(v);
    v /= d;
    float w = 1.0 - smoothstep(${(AF * T30 - PW - 0.1).toFixed(3)}, ${(AF * T30 - PW + 0.9).toFixed(3)}, along);
    w *= smoothstep(-0.1, 0.85, dot(v, vec2(-0.72, 0.69))); // the brass hood opens toward the books
    float fade = saturate(1.0 - d / 5.5);
    w *= fade * fade * step(a, ${(AO + 0.05).toFixed(3)});
    if (a > ${(AF + 0.004).toFixed(3)}) { // each shelf shades the tops of the books under it
      float at = y + (${STRIP.y.toFixed(3)} - y) * (a - ${AF.toFixed(3)}) / (a - ${STRIP.a.toFixed(3)});
      float board = ${BOARDS[0].toFixed(3)} + ceil((y - ${BOARDS[0].toFixed(3)}) / ${ROWH.toFixed(4)}) * ${ROWH.toFixed(4)} - 0.032;
      w *= smoothstep(board + 0.012, board - 0.03, at);
    }
    return vec4(n.x * v.x, v.y, n.y * v.x, w / (d + 0.45));
  }`;

export function createLampLighting({ pitch, levelLamps, staticLamps, shaft }) {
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
    uStrip: { value: new THREE.Color(1.0, 0.69, 0.38).multiplyScalar(13) },
    uShaftLight: { value: SHAFT_LIGHT.clone().multiplyScalar(shaft.light) },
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
    ${shaftGLSL(shaft)}
    ${shelfGLSL(shaft)}
    uniform vec3 uShaftLight, uStrip;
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
      vec4 shelf = libShelf(vLW, vLW.y - lvl * uPitch);
      if (shelf.w > 0.0) {
        vec3 shelfL = normalize((viewMatrix * vec4(shelf.xyz, 0.0)).xyz);
        vec3 shelfIrr = uStrip * (shelf.w * saturate(dot(geometryNormal, shelfL)));
        reflectedLight.directDiffuse += shelfIrr * BRDF_Lambert(material.diffuseContribution);
        reflectedLight.directSpecular += shelfIrr * BRDF_GGX(shelfL, geometryViewDir, geometryNormal, material);
      }
      // the shaft light rakes the rails, the newels and the first boards of every floor
      vec3 shaftL = normalize((viewMatrix * vec4(0.12, 1.0, 0.08, 0.0)).xyz);
      vec3 shaftIrr = uShaftLight * (saturate(dot(geometryNormal, shaftL)) * libShaft(vLW, 0.16));
      reflectedLight.directDiffuse += shaftIrr * BRDF_Lambert(material.diffuseContribution);
      reflectedLight.directSpecular += shaftIrr * BRDF_GGX(shaftL, geometryViewDir, geometryNormal, material);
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
