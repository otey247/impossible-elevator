import * as THREE from 'three';
import { clipShader } from '../common.js';
import { AF, AO, PW, T30, BOARDS, ROWH, P, HC, ZC, Z1 } from './build.js';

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

/** GLSL: the globes hang on rods and may swing. uSway: metres at the globe, seconds. Lamps of one gallery swing out of step. */
export const SWAY_GLSL = /* glsl */`
  uniform vec2 uSway;
  vec3 sway(vec3 p) { // p: from the gallery's centre and floor
    if (uSway.x == 0.0 || abs(length(p.xz) - 4.2) > 0.35 || p.y < 2.2) return vec3(0.0);
    float ph = dot(sign(p.xz), vec2(1.3, 2.1)), k = uSway.x * (${HC.toFixed(2)} - p.y) / 0.88;
    return vec3(sin(uSway.y * 2.9 + ph), 0.0, 0.6 * cos(uSway.y * 2.6 + ph * 1.7)) * k;
  }
  vec3 swayWorld(vec3 w) {
    bool here = w.z > ${((ZC + Z1) / 2).toFixed(3)}; float s = here ? 1.0 : -1.0, y = mod(w.y + 0.25, ${P.toFixed(2)}) - 0.25;
    return sway(vec3(s * w.x, y, s * (w.z - (here ? ${ZC.toFixed(3)} : ${Z1.toFixed(3)})))) * vec3(s, 1.0, s);
  }`;
/** The same on this side: moves `out` from the resting place `p` of a globe, in the frame of its gallery. */
export function swayed(p, amp, t, out) {
  const ph = Math.sign(p.x) * 1.3 + Math.sign(p.z) * 2.1;
  return out.set(p.x + Math.sin(t * 2.9 + ph) * amp, p.y, p.z + 0.6 * Math.cos(t * 2.6 + ph * 1.7) * amp);
}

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
    uBeast: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, -99, 0, 0.001)) }, uBeastOn: { value: 0 }, // something large between the lamps and the shelves: balls, centre and radius
    uSway: { value: new THREE.Vector2() },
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
    uniform vec3 uShaftLight, uStrip; uniform vec4 uBeast[6]; uniform float uBeastOn;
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
    float beastLit = 1.0;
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
      if (uBeastOn > 0.5) {
        vec3 nw = (vec4(geometryNormal, 0.0) * viewMatrix).xyz;
        for (int i = 0; i < 6; i++) { vec3 d = uBeast[i].xyz - vLW; float l2 = dot(d, d), r2 = uBeast[i].w * uBeast[i].w; beastLit *= 1.0 - 0.8 * min(1.0, 1.25 * r2 / max(l2, r2)) * saturate(dot(nw, d) * inversesqrt(l2) * 0.85 + 0.15); }
        reflectedLight.directDiffuse *= beastLit; reflectedLight.directSpecular *= beastLit;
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
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n\treflectedLight.indirectDiffuse *= beastLit; reflectedLight.indirectSpecular *= beastLit;')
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

const AGE = /* glsl */`
  float ag21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float an21(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(ag21(i), ag21(i + vec2(1, 0)), f.x), mix(ag21(i + vec2(0, 1)), ag21(i + vec2(1, 1)), f.x), f.y); }
  float ago(vec3 p) { vec2 q = abs(p.xz - vec2(0.0, p.z > ${((ZC + Z1) / 2).toFixed(3)} ? ${ZC.toFixed(3)} : ${Z1.toFixed(3)})); return max(q.y, q.y * 0.5 + q.x * 0.8660254); } // metres from the middle of the gallery, to the wall it lies before
`;
/**
 * A few hundred years of readers, laid over a material by where it is. floor: polish walked off along the balustrade and
 * before the shelves, rings and ink; rug: the pile trodden flat down the middle; wood: dust on whatever faces up behind the shelf edge.
 */
export const aged = (kind) => (s) => {
  const colour = {
    floor: /* glsl */`
      vec2 g = vLW.xz + floor((vLW.y + 0.25) / uPitch) * 7.3; float a = ago(vLW), dull = an21(g * 1.7) * 0.55 + an21(g * 7.0) * 0.3 + an21(g * 31.0) * 0.15;
      float walked = smoothstep(0.55, 0.0, abs(a - 3.75)) + smoothstep(0.4, 0.0, abs(a - 6.65)); worn = saturate(walked * 0.7 * smoothstep(0.25, 0.7, dull) + 0.35 * smoothstep(0.55, 0.8, dull));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.72 + vec3(0.050, 0.036, 0.022), worn);
      vec2 c = floor(g / 1.3), o = (vec2(ag21(c), ag21(c + 17.0)) * 0.7 + 0.15) * 1.3 + c * 1.3; float d = length(g - o) + (an21(g * 9.0) - 0.5) * 0.03, pick = ag21(c + 5.0);
      if (pick < 0.16) diffuseColor.rgb *= 1.0 - 0.38 * smoothstep(0.009, 0.002, abs(d - 0.045)) * smoothstep(0.2, 0.6, an21(g * 21.0)); // where a cup stood
      else if (pick < 0.24) { float blot = smoothstep(0.075, 0.055, d + (an21(g * 26.0) - 0.5) * 0.07); diffuseColor.rgb *= 1.0 - 0.75 * blot; worn *= 1.0 - blot; } // ink
      else if (pick < 0.38) diffuseColor.rgb *= 1.0 - 0.22 * smoothstep(0.42, 0.1, d + (an21(g * 5.0) - 0.5) * 0.4); // water, long ago
      float scratch = smoothstep(0.90, 0.97, an21(vec2(dot(g, vec2(0.8, 0.6)) * 3.0, dot(g, vec2(-0.6, 0.8)) * 130.0))) + smoothstep(0.92, 0.98, an21(vec2(dot(g, vec2(0.3, -0.95)) * 2.0, dot(g, vec2(0.95, 0.3)) * 110.0)));
      diffuseColor.rgb *= 1.0 + 0.45 * scratch * worn; diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(6.93, 7.12, a);`,
    rug: /* glsl */`
      float a = ago(vLW), n = an21(vLW.xz * 3.1) * 0.6 + an21(vLW.xz * 13.0) * 0.4, tread = smoothstep(0.75, 0.0, abs(a - 5.2 - 0.25 * sin(vLW.x * 0.9))) * smoothstep(0.25, 0.75, n); worn = tread;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.75 + vec3(0.060, 0.040, 0.028), tread * 0.55); diffuseColor.rgb *= 0.80 + 0.36 * an21(vLW.xz * 160.0) * (0.6 + 0.4 * n);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.14, 0.12), 0.5 * smoothstep(0.93, 0.97, an21(vLW.xz * 47.0)));`,
  }[kind];
  s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', `${AGE}\n#include <lights_physical_pars_fragment>`);
  if (kind === 'wood') s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
      { vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz; float a = ago(vLW), storey = mod(vLW.y + 0.25, uPitch) - 0.25, settled = smoothstep(0.75, 0.95, dot(normalize(vNormal), up)) * step(${(AF - 0.03).toFixed(3)}, a);
        float dust = settled * (0.35 + 0.65 * an21(vLW.xz * 24.0)) * smoothstep(0.0, 0.02, a - ${AF.toFixed(3)} + 0.03 * an21(vLW.xz * 60.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.175, 0.145), dust * 0.62); roughnessFactor = mix(roughnessFactor, 0.95, dust);
        float edge = smoothstep(0.02, 0.0, abs(a - ${AF.toFixed(3)})) * smoothstep(0.45, 0.8, an21(vec2(vLW.x - vLW.z, storey) * vec2(11.0, 60.0))); diffuseColor.rgb *= 1.0 + 0.5 * edge; } // the shelf edges are rubbed pale by sleeves and spines`);
  else s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n\tfloat worn = 0.0; {${colour}}`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n\troughnessFactor = mix(roughnessFactor, ${kind === 'floor' ? '0.62' : '0.85'}, worn);`);
};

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
