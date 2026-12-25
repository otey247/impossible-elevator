import * as THREE from 'three';

/* What visitors and floors leave on the floor of the car, as its shader draws it. The marks themselves come from traces.js. */

export const traceUniforms = () => ({
  tTrace: { value: null }, uTrace: { value: 0 }, uDry: { value: new THREE.Vector4() }, uSill: { value: new THREE.Vector4() },
  uPool: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uGrit: { value: new THREE.Color(0.50, 0.39, 0.25) },
});

/* For the floor's finish (finish.js): runs where P is the point of the floor in metres. */
export const TRACES = {
  pars: /* glsl */`
uniform sampler2D tTrace; uniform float uTrace; uniform vec4 uDry, uSill; uniform vec3 uPool[2], uGrit;
float trWet, trDust, trHigh; // film of water, powder on it, and how high both stand
float grain(vec2 c) { vec3 p = fract(vec3(c.xyx) * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
vec3 raised(vec3 n, float h) { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1); return normalize(abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2)); }`,
  map: /* glsl */`
      trWet = trDust = trHigh = 0.0;
      if (uTrace > 0.0) {
        float n = texture2D(tWear, P * 1.7 + 0.21).b, m = texture2D(tWear, P * 6.1 + 0.7).b;
        vec4 print = smoothstep(uDry, uDry + 0.22, texture2D(tTrace, vec2(P.x / 1.9 + 0.5, P.y / 2.2) + (vec2(n, m) - 0.5) * 0.007) * (0.86 + 0.28 * m));
        float off = P.y - 0.12 + 0.8 * P.x * P.x + (n - 0.5) * 0.42 + (m - 0.5) * 0.12; // how far in from the sill, by a ragged edge
        vec4 in4 = uSill * vec4(0.62, 0.52, 0.58, 0.80) - off, fan = smoothstep(vec4(0.0), vec4(0.02, 0.22, 0.12, 0.34), in4) * smoothstep(0.0, 0.10, uSill);
        float pool = 0.0;
        for (int i = 0; i < 2; i++) { vec2 q = P - uPool[i].xy; float d = length(q) * (0.86 + 0.30 * n + 0.08 * sin(atan(q.y, q.x) * 3.0 + float(i) * 2.0)); pool = max(pool, smoothstep(0.0, 0.012, uPool[i].z - d) * step(0.001, uPool[i].z)); }
        trWet = max(max(print.r, fan.r), pool);
        float g = grain(floor(P * 620.0)), far = smoothstep(0.35, 1.3, fwidth(P.x) * 620.0 + fwidth(P.y) * 310.0); // single grains up close, their average from further away
        float sand = max(print.g * 0.75, fan.g * (0.35 + 0.6 * m)), salt = max(print.b, fan.b * (0.3 + 0.5 * m)) * (1.0 - 0.8 * trWet), snow = max(print.a, 0.9 * fan.a);
        sand = mix(step(g, sand), sand, far); salt = mix(step(g, salt * 0.9), salt * 0.9, far); snow = mix(step(g, snow), snow, far);
        diffuseColor.rgb *= 1.0 - 0.52 * trWet;
        diffuseColor.rgb = mix(diffuseColor.rgb, uGrit * (0.7 + 0.6 * mix(g, 0.5, far)) * (1.0 - 0.45 * trWet), sand);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.59, 0.55), 0.95 * salt);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.53, 0.58) * (0.86 + 0.14 * m) + 0.4 * step(0.985, g) * (1.0 - far), snow);
        trDust = max(max(sand, 0.8 * salt), snow); trHigh = 0.0012 * trWet + 0.004 * snow * m;
        finDull *= 1.0 - max(trWet, trDust);
      }`,
  rough: 'roughnessFactor = mix(mix(roughnessFactor, 0.10, trWet), 0.95, trDust);',
  late: 'material.clearcoatF0 = mix(material.clearcoatF0, vec3(0.075), trWet); material.clearcoat = mix(material.clearcoat, 1.0, trWet) * (1.0 - trDust); material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.03, trWet);',
  coat: 'if (uTrace > 0.0 && trHigh > 0.0) { normal = raised(normal, trHigh * trDust); clearcoatNormal = raised(clearcoatNormal, trHigh); }',
};

/** The snow that has blown in over the sill: a low drift, scooped by the wind, with the visitor's shoes pressed into it. */
export function driftMaterial(uniforms) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x8f99a8, roughness: 0.88 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', /* glsl */`#include <common>
      uniform vec4 uSill, uDry; uniform sampler2D tTrace; varying float vDeep; varying vec2 vAt;
      float drift(vec2 p) {
        float a = uSill.a, y = p.y - 0.12, reach = a * (0.60 + 0.10 * sin(p.x * 5.1 + 1.0) + 0.07 * sin(p.x * 11.3 + 2.2) + 0.035 * sin(p.x * 23.0 + y * 9.0)) - 0.42 * p.x * p.x;
        float up = clamp(1.0 - y / max(reach, 0.01), 0.0, 1.0) * step(0.01, reach); up *= smoothstep(0.0, 0.10, reach);
        float h = a * (0.075 * pow(up, 1.25) + up * (0.010 * sin(p.x * 7.0 + y * 13.0 + 2.0 * sin(p.x * 3.0)) + 0.005 * sin(p.x * 19.0 - y * 23.0)));
        vec2 q = vec2(p.x / 1.9 + 0.5, p.y / 2.2); const vec2 o = vec2(0.009, 0.008);
        float foot = textureLod(tTrace, q + o, 0.0).r + textureLod(tTrace, q - o, 0.0).r + textureLod(tTrace, q + vec2(o.x, -o.y), 0.0).r + textureLod(tTrace, q + vec2(-o.x, o.y), 0.0).r;
        return mix(h, min(h, 0.22 * h + 0.0095), smoothstep(0.5, 1.7, foot - uDry.r * 4.0)) - 0.0015; // trodden snow stays, packed
      }`)
      .replace('#include <beginnormal_vertex>', 'vAt = position.xz; float dh = drift(vAt); vDeep = dh; vec3 objectNormal = normalize(vec3(dh - drift(vAt + vec2(0.012, 0.0)), 0.012, dh - drift(vAt + vec2(0.0, 0.012))));')
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position.x, max(dh, 0.0) + 0.0012, position.z);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      varying float vDeep; varying vec2 vAt;
      float grain(vec2 c) { vec3 p = fract(vec3(c.xyx) * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
      float lumps(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(grain(i), grain(i + vec2(1.0, 0.0)), f.x), mix(grain(i + vec2(0.0, 1.0)), grain(i + 1.0), f.x), f.y); }`)
      .replace('#include <map_fragment>', /* glsl */`#include <map_fragment>
        float fine = grain(floor(vAt * 700.0)), lump = grain(floor(vAt * 190.0)), far = smoothstep(0.35, 1.4, (fwidth(vAt.x) + fwidth(vAt.y)) * 500.0);
        if (vDeep < 0.0006 + 0.0075 * mix(fine * 0.6 + lump * 0.4, 0.45, far * 0.5)) discard;
        diffuseColor.rgb *= 0.90 + 0.16 * mix(fine, 0.5, far) - 0.10 * smoothstep(0.012, 0.0, vDeep);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.80, 0.90, 1.06), smoothstep(0.05, 0.0, vDeep) * 0.5); // thin snow is bluer`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        { // crumbs and wind ripples
          vec2 q = mat2(0.80, 0.60, -0.60, 0.80) * vAt; q += 0.02 * vec2(sin(vAt.y * 31.0), sin(vAt.x * 27.0));
          float h = 0.0060 * lumps(q * vec2(11.0, 19.0)) + 0.0030 * lumps(vAt.yx * 41.0 + q * 9.0) + 0.0014 * lumps(q * 97.0 + 5.0) + 0.0008 * lumps(vAt * 260.0) * (1.0 - far);
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * 1.3);
          diffuseColor.rgb *= 0.90 + 0.24 * smoothstep(0.002, 0.0085, h);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.75, 0.85, 1.0) * 0.55 * step(0.994, fine) * (1.0 - far) * step(0.5, fract(lump * 7.0 + dot(normalize(vViewPosition), vec3(9.0, 5.0, 3.0)))); // single crystals catch the lamps as you move');
  };
  mat.customProgramCacheKey = () => 'cab-drift';
  return mat;
}
