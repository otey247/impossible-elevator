import * as THREE from 'three';
import { UNBEND } from './bend.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Everything that happens after the worlds are drawn.
 *
 *   scene (MSAA, colour + distance) -> contact shading + volumetric light (half size)
 *         -> composite -> bloom -> grade + tone map -> antialias, lens, grain -> screen
 *
 * Portals overwrite the depth buffer, so it cannot be used here. Every opaque surface instead
 * writes its distance to a second colour target, which stays correct through any number of
 * doorways: a wall seen through a portal carries the distance the eye would really measure.
 * Each pixel also carries the id of the world it belongs to, so volumetric light is marched
 * in the right place, starting at the doorway it is seen through.
 */

/* ---------- distance output, added to every fragment shader as it is compiled ---------- */

const NEAR = 0.03, FAR = 6000;
const OUT_DECL = 'layout(location = 0) out highp vec4 pc_fragColor;';
const AUX_DECL = `${OUT_DECL}\nlayout(location = 1) out highp vec4 pc_aux;`;
const AUX_MAIN = /* glsl */`
void main() {
  sceneMain();
  #if defined(OPAQUE) || defined(ALPHA_TO_COVERAGE) || defined(DISTANCE_ONLY)
    // view distance split over two half floats: 10 leading bits, then the remainder
    float auxZ = ${(NEAR * FAR).toFixed(4)} / (${FAR.toFixed(1)} - gl_FragCoord.z * ${(FAR - NEAR).toFixed(2)});
    float auxStep = exp2(floor(log2(max(auxZ, 1e-3))) - 9.0);
    float auxHi = floor(auxZ / auxStep) * auxStep;
    pc_aux = vec4(auxHi, auxZ - auxHi, 0.0, 1.0);
  #else
    pc_aux = vec4(0.0); // see-through surfaces leave the distance behind them alone
  #endif
}`;

/** Call once, before anything is drawn. */
export function installDistanceOutput(renderer) {
  // cutouts drawn with alpha-to-coverage would soften the doorway clip using a screen derivative that is
  // zero on surfaces parallel to the door, and vanish: clip them exactly, like everything else
  THREE.ShaderChunk.clipping_planes_fragment = THREE.ShaderChunk.clipping_planes_fragment.replace('#ifdef ALPHA_TO_COVERAGE', '#if 0');
  const gl = renderer.getContext();
  const shaderSource = gl.shaderSource.bind(gl);
  gl.shaderSource = (shader, src) => {
    if (src.includes(OUT_DECL) && !src.includes('pc_aux')) {
      src = src.replace(OUT_DECL, AUX_DECL).replace(/void\s+main\s*\(\s*(void)?\s*\)/, 'void sceneMain()') + AUX_MAIN;
    }
    shaderSource(shader, src);
  };
}

/** A mesh that leaves the picture alone but gives its pixels a distance: for a see-through surface that should count as solid. */
export function distanceOnly(geometry) {
  const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    defines: { DISTANCE_ONLY: '' }, clipping: true, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      #include <clipping_planes_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        #include <clipping_planes_vertex>
        gl_Position = projectionMatrix * mvPosition;
      }`,
    // blending works per target: alpha 0 keeps the colour that is there, alpha 1 replaces the distance
    fragmentShader: /* glsl */`
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        gl_FragColor = vec4(0.0);
      }`,
  }));
  m.name = 'distance-only';
  return m;
}

/** Writes a world id over the pixels at a stencil level. MAX blending leaves colour and distance alone. */
export function createIdMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uId: { value: 0 } },
    glslVersion: THREE.GLSL3,
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `layout(location = 0) out highp vec4 oColor; layout(location = 1) out highp vec4 oAux;
      uniform float uId; void main(){ oColor = vec4(0.0); oAux = vec4(0.0, 0.0, uId, 0.0); }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilWriteMask: 0x00, stencilFuncMask: 0xff,
  });
}

/* ---------- shared shader pieces ---------- */

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const AUX = /* glsl */`
  uniform sampler2D tAux; uniform vec2 uAuxSize; uniform vec2 uProj; // tan(fov/2) * (aspect, 1)
  vec4 aux(vec2 uv) { return texelFetch(tAux, ivec2(clamp(uv, vec2(0.0), vec2(0.99999)) * uAuxSize), 0); }
  float dist(vec2 uv) { vec4 a = aux(uv); float z = a.x + a.y; return z <= 0.0 ? ${FAR.toFixed(1)} : z; }
  vec3 viewPos(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uProj * z, -z); }
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

/** Ids run to 8 per level of recursion (see PortalRenderer); 0 is "unknown" and takes the visitor's own world. */
const WORLDS = 41; // view ids, 0 to 40 (see renderer.js)

const pass = (o) => new THREE.ShaderMaterial({ defines: { WORLDS }, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, vertexShader: VERT, ...o });

/* ---------- half-size distance: the nearest of each small block, so edges stay on one surface ---------- */

const shrinkMaterial = () => pass({
  uniforms: { tAux: { value: null }, uAuxSize: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector2() } },
  fragmentShader: /* glsl */`
    varying vec2 vUv;
    ${AUX}
    void main() {
      vec2 px = 0.5 / uAuxSize; vec4 best = vec4(0.0); float bz = 1e9;
      for (int i = 0; i < 4; i++) {
        vec4 a = aux(vUv + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * px);
        float z = a.x + a.y; if (z <= 0.0) z = ${FAR.toFixed(1)};
        if (z < bz) { bz = z; best = a; }
      }
      gl_FragColor = best;
    }`,
});

/* ---------- contact shading (ground-truth ambient occlusion) ---------- */

const aoMaterial = (slices, steps) => pass({
  uniforms: { tAux: { value: null }, uAuxSize: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector2() }, uRadius: { value: 0.9 }, uPixels: { value: 1 }, uFar: { value: 60 } },
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform float uRadius, uPixels, uFar;
    ${AUX}
    const float PI = 3.14159265;
    void main() {
      float z = dist(vUv);
      if (z > uFar) { gl_FragColor = vec4(1.0); return; }
      vec2 px = 1.0 / uAuxSize;
      vec3 p = viewPos(vUv, z);
      // normal from the nearer neighbour on each axis, so edges do not smear
      float zl = dist(vUv - vec2(px.x, 0.0)), zr = dist(vUv + vec2(px.x, 0.0)), zd = dist(vUv - vec2(0.0, px.y)), zu = dist(vUv + vec2(0.0, px.y));
      vec3 dx = abs(zl - z) < abs(zr - z) ? p - viewPos(vUv - vec2(px.x, 0.0), zl) : viewPos(vUv + vec2(px.x, 0.0), zr) - p;
      vec3 dy = abs(zd - z) < abs(zu - z) ? p - viewPos(vUv - vec2(0.0, px.y), zd) : viewPos(vUv + vec2(0.0, px.y), zu) - p;
      vec3 n = normalize(cross(dx, dy));
      vec3 v = normalize(-p);
      float reach = clamp(uRadius * uPixels / z, 2.0, uAuxSize.y * 0.16);
      float radius = reach * z / uPixels;
      float noise = ign(gl_FragCoord.xy), jitter = fract(noise * 7.31 + 0.37);
      float visibility = 0.0;
      for (int s = 0; s < ${slices}; s++) {
        float phi = (float(s) + noise) * PI / float(${slices});
        vec2 dir = vec2(cos(phi), sin(phi));
        vec3 d3 = vec3(dir, 0.0);
        vec3 ortho = d3 - dot(d3, v) * v;
        vec3 axis = normalize(cross(d3, v));
        vec3 pn = n - axis * dot(n, axis);
        float len = length(pn);
        float gamma = sign(dot(ortho, pn)) * acos(clamp(dot(pn, v) / max(len, 1e-4), -1.0, 1.0));
        float h1 = -1.0, h2 = -1.0;
        for (int i = 0; i < ${steps}; i++) {
          float t = (float(i) + jitter) / float(${steps}); t = t * t;
          vec2 o = dir * (reach * t + 1.0) * px;
          vec3 a = viewPos(vUv + o, dist(vUv + o)) - p, b = viewPos(vUv - o, dist(vUv - o)) - p;
          float la = length(a), lb = length(b);
          h2 = max(h2, mix(-1.0, dot(a, v) / la, clamp(2.0 - 2.0 * la / radius, 0.0, 1.0)));
          h1 = max(h1, mix(-1.0, dot(b, v) / lb, clamp(2.0 - 2.0 * lb / radius, 0.0, 1.0)));
        }
        float a1 = gamma + max(-acos(h1) - gamma, -PI * 0.5), a2 = gamma + min(acos(h2) - gamma, PI * 0.5);
        float sg = sin(gamma), cg = cos(gamma);
        visibility += len * 0.25 * ((-cos(2.0 * a1 - gamma) + cg + 2.0 * a1 * sg) + (-cos(2.0 * a2 - gamma) + cg + 2.0 * a2 * sg));
      }
      visibility = clamp(visibility / float(${slices}), 0.0, 1.0);
      gl_FragColor = vec4(mix(visibility, 1.0, smoothstep(uFar * 0.5, uFar, z)));
    }`,
});

const blurMaterial = () => pass({
  uniforms: { tMap: { value: null }, tAux: { value: null }, uAuxSize: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector2() }, uTexel: { value: new THREE.Vector2() } },
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel;
    ${AUX}
    void main() {
      float z = dist(vUv), w = 0.0; vec4 sum = vec4(0.0);
      for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
        vec2 uv = vUv + (vec2(x, y) + 0.5) * uTexel;
        float k = max(1.0 - abs(dist(uv) - z) / (z * 0.06 + 0.02), 0.0) + 1e-4;
        sum += texture2D(tMap, uv) * k; w += k;
      }
      gl_FragColor = sum / w;
    }`,
});

/* ---------- volumetric light ---------- */

/**
 * A world opts in with
 *   world.volume = { uniforms, glsl, far, steps, light }
 * where `glsl` defines `vec4 volumeAt(vec3 p, vec3 rayDir)` returning light scattered toward the
 * eye per metre (rgb) and extinction per metre (a). With `light` (a shadow-casting directional
 * light) the snippet can call `sunVisible(p)`.
 */
function volumeMaterial(v, steps) {
  return pass({
    uniforms: {
      tAux: { value: null }, uAuxSize: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector2() },
      uId: { value: 0 }, uView: { value: new THREE.Matrix4() }, uPlane: { value: new THREE.Vector4() }, bendK: { value: new THREE.Vector4() }, bendFrom: { value: new THREE.Vector4() }, bendTall: { value: new THREE.Vector4() }, uFarV: { value: v.far ?? 60 },
      uShadowMap: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() },
      ...v.uniforms,
    },
    fragmentShader: /* glsl */`
      varying vec2 vUv; uniform float uId, uFarV; uniform mat4 uView; uniform vec4 uPlane;
      ${AUX}
      ${v.light ? /* glsl */`uniform highp sampler2DShadow uShadowMap; uniform mat4 uShadowMatrix;
      float sunVisible(vec3 p) {
        vec4 c = uShadowMatrix * vec4(p, 1.0); c.xyz /= c.w;
        if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
        return texture(uShadowMap, vec3(c.xy, c.z - 0.0008));
      }` : ''}
      ${v.glsl}
      ${UNBEND}
      void main() {
        vec4 a = aux(vUv);
        if (abs(a.z - uId) > 0.5) discard;
        float z = a.x + a.y; if (z <= 0.0) z = ${FAR.toFixed(1)};
        vec3 local = vec3((vUv * 2.0 - 1.0) * uProj, -1.0);
        float scale = length(local);
        vec3 eye = uView[3].xyz, dir = normalize(mat3(uView) * local);
        // light is only gathered on this side of the doorway it is seen through
        float start = 0.0;
        if (dot(uPlane.xyz, uPlane.xyz) > 0.0) { float dn = dot(uPlane.xyz, dir), side = dot(uPlane.xyz, eye) + uPlane.w; if (side < 0.0 && dn > 0.0) start = -side / dn; }
        float end = min(z * scale, start + uFarV);
        vec3 light = vec3(0.0); float through = 1.0;
        float n = ign(gl_FragCoord.xy), last = start;
        for (int i = 0; i < ${steps}; i++) {
          float f = (float(i) + n) / float(${steps});
          float t = start + (end - start) * f * mix(f, 1.0, 0.35); // closer samples near the eye
          float f2 = (float(i) + 1.0) / float(${steps});
          float next = start + (end - start) * f2 * mix(f2, 1.0, 0.35);
          float ds = next - last; last = next;
          vec4 s = volumeAt(unbend(eye + dir * t), dir);
          float k = exp(-s.a * ds);
          light += through * s.rgb * (s.a > 1e-5 ? (1.0 - k) / s.a : ds);
          through *= k;
        }
        gl_FragColor = vec4(light, through);
      }`,
  });
}

/* ---------- composite, bloom, finish ---------- */

const compositeMaterial = () => pass({
  uniforms: {
    tColor: { value: null }, tAo: { value: null }, tVol: { value: null }, tHalf: { value: null }, tAux: { value: null }, uAuxSize: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector2() },
    uHalf: { value: new THREE.Vector2() }, uLook: { value: null }, uUseAo: { value: 1 }, uUseVol: { value: 0 },
  },
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tColor, tAo, tVol, tHalf; uniform vec2 uHalf; uniform float uUseAo, uUseVol; uniform vec4 uLook[WORLDS];
    ${AUX}
    void main() {
      vec3 col = max(texture2D(tColor, vUv).rgb, 0.0);
      if (uUseAo + uUseVol > 0.0) {
        // pick the four half-size neighbours that lie at the same distance as this pixel
        float z = dist(vUv), w = 0.0, ao = 0.0, match = 0.0, zn = 1e9, zf = -1.0; vec4 vol = vec4(0.0), vn = vol, vf = vol;
        vec2 b = floor(vUv * uHalf - 0.5), f = vUv * uHalf - 0.5 - b;
        for (int i = 0; i < 4; i++) {
          vec2 o = vec2(i & 1, i >> 1), uv = (b + o + 0.5) / uHalf;
          float k = (i == 0 ? (1.0 - f.x) * (1.0 - f.y) : i == 1 ? f.x * (1.0 - f.y) : i == 2 ? (1.0 - f.x) * f.y : f.x * f.y) + 0.01;
          vec4 ha = texture2D(tHalf, uv);
          float hz = ha.x + ha.y; if (hz <= 0.0) hz = 6000.0;
          float same = max(1.0 - abs(hz - z) / (z * 0.05 + 0.02), 0.0);
          match = max(match, same); k *= same + 1e-3;
          if (uUseAo > 0.0) ao += texture2D(tAo, uv).r * k;
          if (uUseVol > 0.0) { vec4 v = texture2D(tVol, uv); vol += v * k; if (hz < zn) { zn = hz; vn = v; } if (hz > zf) { zf = hz; vf = v; } }
          w += k;
        }
        // an edge pixel holds a blend of two surfaces, and its distance is the same blend: mix their light to suit
        if (match < 0.05 && uUseVol > 0.0) { vol = mix(vn, vf, clamp((z - zn) / max(zf - zn, 1e-3), 0.0, 1.0)); w = 1.0; ao = 1.0; }
        if (uUseAo > 0.0) {
          ao = mix(1.0, ao / w, uLook[int(aux(vUv).z + 0.5)].w);
          float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
          ao = mix(ao, 1.0, smoothstep(0.8, 3.0, lum)); // lamps and hot highlights are not in shade
          // light bounces around in bright, colourful corners instead of going grey
          vec3 albedo = clamp(col * 1.4, 0.0, 0.85);
          vec3 a = 2.0404 * albedo - 0.3324, bb = -4.7951 * albedo + 0.6417, c = 2.7552 * albedo + 0.6903;
          col *= max(vec3(ao), ((ao * a + bb) * ao + c) * ao);
        }
        if (uUseVol > 0.0) { vol /= w; col = col * vol.a + vol.rgb; }
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
});

const downMaterial = () => pass({
  uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: -1 } },
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold;
    vec3 tap(vec2 o) { return min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(60.0)); }
    float karis(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
    void main() {
      vec3 a = tap(vec2(-2, 2)), b = tap(vec2(0, 2)), c = tap(vec2(2, 2)), d = tap(vec2(-2, 0)), e = tap(vec2(0)), f = tap(vec2(2, 0)), g = tap(vec2(-2, -2)), h = tap(vec2(0, -2)), i = tap(vec2(2, -2));
      vec3 j = tap(vec2(-1, 1)), k = tap(vec2(1, 1)), l = tap(vec2(-1, -1)), m = tap(vec2(1, -1));
      vec3 col;
      if (uThreshold >= 0.0) {
        // first step: keep only light above the threshold, weighted so single hot pixels do not flicker
        vec3 g0 = (j + k + l + m) * 0.25, g1 = (a + b + d + e) * 0.25, g2 = (b + c + e + f) * 0.25, g3 = (d + e + g + h) * 0.25, g4 = (e + f + h + i) * 0.25;
        float w0 = karis(g0) * 0.5, w1 = karis(g1) * 0.125, w2 = karis(g2) * 0.125, w3 = karis(g3) * 0.125, w4 = karis(g4) * 0.125;
        col = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
        float br = max(col.r, max(col.g, col.b)), soft = clamp(br - uThreshold * 0.5, 0.0, uThreshold);
        soft = soft * soft / (2.0 * uThreshold + 1e-4);
        col *= max(soft, br - uThreshold) / max(br, 1e-4);
      } else col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
      gl_FragColor = vec4(col, 1.0);
    }`,
});

const upMaterial = () => pass({
  uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } },
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true,
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTexel; uniform float uGain;
    vec3 tap(float x, float y) { return texture2D(tMap, vUv + vec2(x, y) * uTexel).rgb; }
    void main() {
      vec3 c = tap(0., 0.) * 4.0 + (tap(-1., 0.) + tap(1., 0.) + tap(0., -1.) + tap(0., 1.)) * 2.0 + tap(-1., -1.) + tap(1., -1.) + tap(-1., 1.) + tap(1., 1.);
      gl_FragColor = vec4(c * uGain / 16.0, 1.0);
    }`,
});

const gradeMaterial = () => pass({
  uniforms: {
    tColor: { value: null }, tBloom: { value: null }, uBloom: { value: 0.3 }, tAux: { value: null }, uAuxSize: { value: new THREE.Vector2() }, uProj: { value: new THREE.Vector2() },
    uLook: { value: null }, uShadows: { value: null }, uHighlights: { value: null }, uUseIds: { value: 1 },
  },
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tColor, tBloom; uniform float uBloom, uUseIds;
    uniform vec4 uLook[WORLDS]; uniform vec3 uShadows[WORLDS], uHighlights[WORLDS]; // exposure, contrast, saturation, contact shading
    ${AUX}
    vec3 aces(vec3 c) {
      const mat3 I = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
      const mat3 O = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
      c = I * (c / 0.6);
      c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
      return clamp(O * c, 0.0, 1.0);
    }
    void main() {
      // each world keeps its own look, even seen through a doorway, so stepping through changes nothing
      int id = uUseIds > 0.5 ? int(aux(vUv).z + 0.5) : 0;
      vec4 look = uLook[id];
      vec3 col = (texture2D(tColor, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom) * look.x;
      // grade in stops around middle grey, so contrast never crushes or clips on its own
      vec3 stops = (log2(max(col, 1e-5)) - log2(0.18)) * look.y;
      col = 0.18 * exp2(stops);
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(mix(vec3(lum), col, look.z), 0.0);
      float hi = smoothstep(-3.0, 2.5, log2(max(lum, 1e-5) / 0.18));
      col *= mix(uShadows[id], uHighlights[id], hi);
      col = aces(col);
      col = mix(col * 12.92, 1.055 * pow(max(col, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
      gl_FragColor = vec4(col, dot(col, vec3(0.299, 0.587, 0.114)));
    }`,
});

const finishMaterial = () => pass({
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.3 }, uGrain: { value: 0.022 }, uFade: { value: 0 }, uFadeColor: { value: new THREE.Color(0, 0, 0) },
    uAberration: { value: 0.0011 }, uGlitch: { value: 0 }, uFlash: { value: 0 }, uResolution: { value: new THREE.Vector2(1, 1) }, uTint: { value: new THREE.Color(1, 1, 1) },
  },
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uVignette, uGrain, uFade, uAberration, uGlitch, uFlash;
    uniform vec3 uFadeColor, uTint;
    uniform vec2 uResolution;
    varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    // smooths stair-steps that survive multisampling around very bright edges, then restores crispness
    vec3 antialiased(vec2 uv) {
      vec2 px = 1.0 / uResolution;
      vec4 m = texture2D(tDiffuse, uv);
      float n = texture2D(tDiffuse, uv + vec2(0.0, px.y)).a, s = texture2D(tDiffuse, uv - vec2(0.0, px.y)).a, e = texture2D(tDiffuse, uv + vec2(px.x, 0.0)).a, w = texture2D(tDiffuse, uv - vec2(px.x, 0.0)).a;
      float hi = max(m.a, max(max(n, s), max(e, w))), lo = min(m.a, min(min(n, s), min(e, w))), range = hi - lo;
      vec3 crisp = m.rgb + clamp((m.a - (n + s + e + w) * 0.25) * 0.35, -0.04, 0.04);
      if (range < max(0.05, hi * 0.14)) return crisp;
      float nw = texture2D(tDiffuse, uv + vec2(-px.x, px.y)).a, ne = texture2D(tDiffuse, uv + px).a, sw = texture2D(tDiffuse, uv - px).a, se = texture2D(tDiffuse, uv + vec2(px.x, -px.y)).a;
      vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
      float reduce = max((nw + ne + sw + se) * 0.03125, 0.0078);
      dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -6.0, 6.0) * px;
      vec3 a = 0.5 * (texture2D(tDiffuse, uv - dir / 6.0).rgb + texture2D(tDiffuse, uv + dir / 6.0).rgb);
      vec3 b = a * 0.5 + 0.25 * (texture2D(tDiffuse, uv - dir * 0.5).rgb + texture2D(tDiffuse, uv + dir * 0.5).rgb);
      float l = dot(b, vec3(0.299, 0.587, 0.114));
      return l < lo || l > hi ? a : b;
    }
    void main(){
      vec2 uv = vUv;
      // glitch: horizontal tearing bands
      if (uGlitch > 0.0) {
        float band = floor(uv.y * 38.0 + floor(uTime * 24.0) * 7.0);
        float h = hash(vec2(band, floor(uTime * 24.0)));
        if (h < uGlitch * 0.45) uv.x += (hash(vec2(band, 3.1)) - 0.5) * 0.12 * uGlitch;
        float block = hash(floor(uv * vec2(14.0, 9.0)) + floor(uTime * 12.0));
        if (block < uGlitch * 0.08) uv = fract(uv + vec2(0.07, -0.03) * block * 10.0);
      }
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      float ab = uAberration * r2 * 4.0 + uGlitch * 0.012;
      vec3 col = antialiased(uv);
      col.r += texture2D(tDiffuse, uv + c * ab).r - texture2D(tDiffuse, uv).r;
      col.b += texture2D(tDiffuse, uv - c * ab).b - texture2D(tDiffuse, uv).b;
      col *= uTint;
      float vig = smoothstep(0.85, 0.15, r2 * (1.0 + uVignette * 1.6));
      col *= mix(1.0, vig, uVignette * 1.6);
      // grain sits in the mid tones, as it does on film; it also hides banding in dark skies
      float g = hash(uv * uResolution + fract(uTime * 13.7) * 100.0) + hash(uv * uResolution + 17.0 + fract(uTime * 7.3) * 100.0) - 1.0;
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col += g * uGrain * (0.35 + 1.3 * sqrt(max(lum, 0.0)) * (1.0 - lum));
      if (uGlitch > 0.0) {
        float scan = sin(uv.y * uResolution.y * 1.4 + uTime * 60.0) * 0.5 + 0.5;
        col *= 1.0 - uGlitch * 0.25 * scan;
      }
      col = mix(col, vec3(1.0), uFlash);
      col = mix(col, uFadeColor, uFade);
      gl_FragColor = vec4(col, 1.0);
    }`,
});

/* ------------------------------------------------------------------ */

export const QUALITY = {
  high: { samples: 4, distance: true, ao: [2, 5], volume: 1, half: 0.5 },
  medium: { samples: 4, distance: true, ao: [1, 5], volume: 0.6, half: 0.4 },
  light: { samples: 2, distance: true, ao: null, volume: 0.4, half: 0.33 }, // stepped down to while running (see main.js)
  low: { samples: 2, distance: false, ao: null, volume: 0, half: 0.5 },
};

const target = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });

export class PostFX {
  constructor(renderer, portalRenderer, getView, quality = 'high') {
    this.renderer = renderer;
    this.portals = portalRenderer;
    this.getView = getView;
    this.quad = new FullScreenQuad();
    this.blur = blurMaterial();
    this.shrink = shrinkMaterial();
    this.composite = compositeMaterial();
    this.down = downMaterial();
    this.up = upMaterial();
    this.gradeMat = gradeMaterial();
    this.finish = finishMaterial();
    this.uniforms = this.finish.uniforms;
    this.volumes = new Map();
    this.bloomTarget = { strength: 0.38, radius: 0.55, threshold: 1.0 };
    this.bloom = { ...this.bloomTarget };
    this.aoRadius = 0.9;
    this.look = Array.from({ length: WORLDS }, () => new THREE.Vector4(1, 1, 1, 1));
    this.shadows = Array.from({ length: WORLDS }, () => new THREE.Color(1, 1, 1));
    this.highlights = Array.from({ length: WORLDS }, () => new THREE.Color(1, 1, 1));
    this.size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.setQuality(quality);
  }

  setQuality(name) {
    this.quality = name;
    const q = this.q = QUALITY[name];
    this.ao?.dispose();
    this.ao = q.ao ? aoMaterial(...q.ao) : null;
    this.volumes.forEach((m) => m.dispose());
    this.volumes.clear();
    this.portals.recordIds = q.distance;
    this._allocate();
  }

  setSize(w, h, pr) {
    this.size.set(Math.floor(w * pr), Math.floor(h * pr));
    this._allocate();
  }

  _allocate() {
    const { x: w, y: h } = this.size, q = this.q;
    for (const t of [this.scene, this.lit, this.graded, this.near, this.aoA, this.aoB, this.volA, this.volB, ...(this.mips || [])]) t?.dispose();
    this.scene = target(w, h, { depthBuffer: true, stencilBuffer: true, samples: q.samples, count: q.distance ? 2 : 1 });
    if (q.distance) { const a = this.scene.textures[1]; a.minFilter = a.magFilter = THREE.NearestFilter; }
    this.lit = target(w, h);
    this.graded = target(w, h, { type: THREE.UnsignedByteType });
    const hw = Math.ceil(w * q.half), hh = Math.ceil(h * q.half);
    this.half = new THREE.Vector2(hw, hh);
    this.near = q.distance ? target(hw, hh, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }) : null;
    const r8 = { type: THREE.UnsignedByteType, format: THREE.RedFormat };
    this.aoA = q.ao ? target(hw, hh, r8) : null; this.aoB = q.ao ? target(hw, hh, r8) : null;
    this.volA = this.volB = null; // made the first time a world with volumetric light is in view
    this.mips = [];
    for (let i = 0, mw = w >> 1, mh = h >> 1; i < 7 && Math.min(mw, mh) > 3; i++, mw >>= 1, mh >>= 1) this.mips.push(target(mw, mh, { type: THREE.HalfFloatType }));
    this.uniforms.uResolution.value.set(w, h);
  }

  _draw(material, to, clear = false) {
    this.renderer.setRenderTarget(to);
    if (clear) this.renderer.clear(true, false, false);
    this.quad.material = material;
    this.quad.render(this.renderer);
  }

  _aux(m, camera, half = true) {
    const u = m.uniforms;
    u.tAux.value = half ? this.near?.texture ?? null : this.scene.textures[1] ?? null;
    u.uAuxSize.value.copy(half ? this.half : this.size);
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    u.uProj.value.set(t * camera.aspect, t);
    return u;
  }

  _volumes(camera) {
    if (!this.q.volume) return false;
    const records = this.portals.records.filter((r) => r.world.volume);
    if (!records.length) return false;
    if (!this.volA) { this.volA = target(this.half.x, this.half.y); this.volB = target(this.half.x, this.half.y); }
    const r = this.renderer;
    r.setRenderTarget(this.volA);
    r.getClearColor(_c); const alpha = r.getClearAlpha();
    r.setClearColor(0x000000, 1); r.clear(true, false, false); r.setClearColor(_c, alpha);
    for (const rec of records) {
      const v = rec.world.volume;
      let m = this.volumes.get(v);
      if (!m) { m = volumeMaterial(v, Math.max(6, Math.round((v.steps ?? 24) * this.q.volume))); this.volumes.set(v, m); }
      const u = this._aux(m, camera);
      u.uId.value = rec.id;
      u.uView.value.copy(rec.matrixWorld);
      u.uPlane.value.copy(rec.plane);
      u.uFarV.value = v.far ?? 60;
      if (rec.bend) for (const [name, value] of [['bendK', rec.bend.k], ['bendFrom', rec.bend.from], ['bendTall', rec.bend.tall]]) u[name].value.copy(value);
      else u.bendK.value.w = 0;
      if (v.light) { if (!v.light.shadow.map) continue; u.uShadowMap.value = v.light.shadow.map.depthTexture; u.uShadowMatrix.value.copy(v.light.shadow.matrix); }
      this._draw(m, this.volA);
    }
    this.blur.uniforms.tMap.value = this.volA.texture;
    this._draw(this.blur, this.volB);
    return true;
  }

  _follow(dt, world) {
    const k = 1 - Math.exp(-dt * 3), b = this.bloom, bt = this.bloomTarget;
    for (const key of ['strength', 'radius', 'threshold']) b[key] += (bt[key] - b[key]) * k;
    this.aoRadius += ((world.grade?.aoRadius ?? 0.9) - this.aoRadius) * k;
  }

  /** The looks of this frame's worlds, by id. A world sets `exposure` and `grade` (contrast, saturation, shadows, highlights, ao). */
  _looks(world) {
    const put = (i, w) => {
      const g = w.grade ?? {};
      this.look[i].set(w.exposure, g.contrast ?? 1, g.saturation ?? 1, g.ao ?? 1);
      this.shadows[i].copy(g.shadows ?? WHITE);
      this.highlights[i].copy(g.highlights ?? WHITE);
    };
    for (let i = 0; i < WORLDS; i++) put(i, world);
    for (const r of this.portals.records) put(r.id, r.world);
  }

  render(dt, t) {
    const r = this.renderer, { world, camera } = this.getView(), autoClear = r.autoClear;
    this._follow(dt, world);
    r.setRenderTarget(this.scene);
    this.portals.render(world, camera);
    this._looks(world);
    r.autoClear = false;

    // contact shading and volumetric light, at reduced size
    const c = this._aux(this.composite, camera, false);
    c.uUseAo.value = c.uUseVol.value = 0;
    if (this.q.distance) {
      this._aux(this.shrink, camera, false);
      this._draw(this.shrink, this.near);
      c.tHalf.value = this.near.texture;
      this._aux(this.blur, camera).uTexel.value.set(1 / this.half.x, 1 / this.half.y);
      if (this.ao) {
        const u = this._aux(this.ao, camera);
        u.uRadius.value = this.aoRadius;
        u.uPixels.value = this.half.y / (2 * u.uProj.value.y);
        this._draw(this.ao, this.aoA);
        this.blur.uniforms.tMap.value = this.aoA.texture;
        this._draw(this.blur, this.aoB);
        c.tAo.value = this.aoB.texture; c.uUseAo.value = 1;
      }
      if (this._volumes(camera)) { c.tVol.value = this.volB.texture; c.uUseVol.value = 1; }
    }
    c.tColor.value = this.scene.textures[0];
    c.uHalf.value.copy(this.half);
    c.uLook.value = this.look;
    this._draw(this.composite, this.lit);

    // bloom: halve repeatedly, then add each size back into the one above it
    const d = this.down.uniforms, m = this.mips;
    m.forEach((mip, i) => {
      const src = i ? m[i - 1] : this.lit;
      d.tMap.value = src.texture; d.uTexel.value.set(1 / src.width, 1 / src.height); d.uThreshold.value = i ? -1 : this.bloom.threshold;
      this._draw(this.down, mip);
    });
    const u = this.up.uniforms;
    u.uGain.value = 0.55 + this.bloom.radius * 0.5;
    for (let i = m.length - 1; i > 0; i--) { u.tMap.value = m[i].texture; u.uTexel.value.set(1 / m[i].width, 1 / m[i].height); this._draw(this.up, m[i - 1]); }

    const g = this._aux(this.gradeMat, camera, false);
    g.tColor.value = this.lit.texture; g.tBloom.value = m[0].texture; g.uBloom.value = this.bloom.strength;
    g.uUseIds.value = this.q.distance ? 1 : 0;
    g.uLook.value = this.look; g.uShadows.value = this.shadows; g.uHighlights.value = this.highlights;
    this._draw(this.gradeMat, this.graded);

    this.uniforms.uTime.value = t;
    this.uniforms.tDiffuse.value = this.graded.texture;
    this._draw(this.finish, null);
    r.autoClear = autoClear;
  }

  /** Read pixels of an intermediate target (dev/test). */
  get targets() { return { scene: this.scene, ao: this.aoB, volume: this.volB, lit: this.lit }; }
}
const WHITE = new THREE.Color(1, 1, 1);
const _c = new THREE.Color();
