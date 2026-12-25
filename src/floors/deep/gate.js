import * as THREE from 'three';
import { GLSL_NOISE } from '../../core/noise.js';
import { patchUnderwater, BUMP_GLSL } from './env.js';

const WORLEY = /* glsl */`
vec2 hash22(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// returns (F1 distance, cell id hash)
vec2 worley2(vec2 x){
  vec2 n = floor(x), f = fract(x);
  float md = 8.0; float id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 o = hash22(n + g);
    vec2 r = g + o * 0.8 + 0.1 - f;
    float d = dot(r, r);
    if (d < md) { md = d; id = o.x; }
  }
  return vec2(sqrt(md), id);
}
`;

/**
 * Sea-worn bronze with verdigris, calcareous crust and barnacle clusters (procedural, world-space).
 * kind: 0 = gate body, 1 = trim (more polished), 2 = doors (streaked patina)
 */
export function bronzeMaterial(kind = 0) {
  const k = kind.toFixed(1);
  return patchUnderwater(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.5 }), {
    fragPars: GLSL_NOISE + WORLEY + BUMP_GLSL + 'float bzH; float bzMetal; float bzRough;',
    fragColor: /* glsl */`
      {
        float kind = ${k};
        vec3 p = vDeepWP;
        vec3 n = normalize(vDeepWN);
        vec3 an = abs(n);
        vec2 q = an.x > an.z ? p.zy : p.xy;
        if (an.y > max(an.x, an.z)) q = p.xz;
        float n1 = snoise(p * 1.3), n2 = snoise(p * 4.2 + 5.0), n3 = snoise(p * 14.0 - 2.0);
        vec3 bronze = vec3(0.34, 0.2, 0.08) * (0.8 + 0.3 * n3);
        vec3 verd = mix(vec3(0.06, 0.22, 0.17), vec3(0.16, 0.4, 0.3), n2 * 0.5 + 0.5);
        vec3 crust = vec3(0.3, 0.29, 0.25) * (0.85 + 0.2 * n3);
        float low = clamp(1.0 - p.y / 2.9, 0.0, 1.0);
        float pat = smoothstep(-0.45, 0.3, n1 * 0.8 + n2 * 0.45 + low * 0.3 - (kind > 0.5 && kind < 1.5 ? 0.6 : 0.0));
        // vertical patina runs on the doors
        if (kind > 1.5) pat = max(pat * 0.8, smoothstep(0.25, 0.75, snoise(vec3(p.x * 7.0, p.y * 0.5, p.z * 7.0)) + 0.15) * 0.85);
        vec3 c = mix(bronze, verd, pat);
        float m = mix(0.85, 0.0, pat);
        float rgh = mix(0.42, 0.88, pat);
        // dark mineral stains streaming down
        float st = smoothstep(0.3, 0.8, snoise(vec3(p.x * 3.0, p.y * 0.35, p.z * 3.0) + 2.0));
        c *= 1.0 - st * 0.4;
        // calcareous crust, thicker low down
        float cr = smoothstep(0.45, 0.85, snoise(p * 2.0 + 9.0) + low * 0.35 - 0.15);
        c = mix(c, crust, cr * 0.75); m *= 1.0 - cr; rgh = mix(rgh, 0.95, cr);
        float pink = smoothstep(0.5, 0.75, snoise(p * 2.7 - 4.0) + low * 0.2);
        c = mix(c, vec3(0.42, 0.19, 0.27), pink * 0.65); m *= 1.0 - pink;
        // barnacle clusters: small volcano cones, mostly low down and in patches
        float mask = smoothstep(0.15, 0.55, snoise(p * 0.8 + 3.0) * 0.7 + low * 0.75 - 0.25);
        vec2 w = worley2(q * 15.0);
        float rad = 0.32 + 0.16 * fract(w.y * 13.0);
        float occ = step(0.3, w.y) * mask, far = smoothstep(1.4, 4.2, length(vDeepWP - cameraPosition)); // from afar only their mean colour is left
        c = mix(c, vec3(0.27, 0.26, 0.21), mask * far * 0.45); occ *= 1.0 - far;
        float cone = smoothstep(rad, rad * 0.25, w.x) * occ;
        float pit = smoothstep(rad * 0.3, rad * 0.12, w.x) * occ;
        vec3 bc = mix(vec3(0.44, 0.41, 0.33), vec3(0.17, 0.19, 0.12), smoothstep(0.35, 0.9, fract(w.y * 7.0) * 0.7 + n3 * 0.3));
        c = mix(c, bc * (0.75 + 0.35 * cone), smoothstep(0.0, 0.25, cone));
        c = mix(c, vec3(0.05, 0.05, 0.045), pit * 0.85);
        m *= 1.0 - smoothstep(0.0, 0.2, cone); rgh = mix(rgh, 0.9, smoothstep(0.0, 0.2, cone));
        diffuseColor.rgb = c;
        bzMetal = m; bzRough = rgh;
        bzH = cone * 0.9 - pit * 1.4 + cr * n3 * 0.35 + n2 * 0.06 + n3 * 0.03;
      }`,
    fragRough: 'metalnessFactor = bzMetal; roughnessFactor = bzRough;',
    fragNormal: 'normal = deepBump(-vViewPosition, normal, bzH, 0.006);',
  });
}
