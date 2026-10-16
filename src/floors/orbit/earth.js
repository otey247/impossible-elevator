import * as THREE from 'three';
import { clipShader } from '../common.js';
import { GLSL_NOISE } from '../../core/noise.js';

/*
 * Earth, atmosphere, sun, moon and stars for the Low Orbit floor.
 *
 * Everything here is rendered "camera-relative": vertex shaders drop the camera translation
 * (mat3(viewMatrix) * worldPos), so the planet and the sky behave as if infinitely far away and
 * never show parallax while the player walks around the deck, for every camera the portal
 * renderer uses. The planet's large-scale features are baked once, at build time, into two
 * equirectangular textures on the GPU (like a PMREM bake); fine detail is added at runtime.
 */

export const EARTH_R = 2500;
export const ALT = EARTH_R * 400 / 6371; // 400 km at scale

const BAKE_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function makeRT(w, h, mip = true, wrapT = THREE.ClampToEdgeWrapping) {
  return new THREE.WebGLRenderTarget(w, h, {
    depthBuffer: false, stencilBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat,
    generateMipmaps: mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT, anisotropy: 4,
  });
}

function runBake(renderer, rt, fragmentShader, uniforms = {}) {
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: BAKE_VS, fragmentShader, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const prevRT = renderer.getRenderTarget(), prevAuto = renderer.autoClear, prevClip = renderer.clippingPlanes;
  renderer.clippingPlanes = [];
  renderer.autoClear = true;
  renderer.setRenderTarget(rt);
  renderer.render(scene, cam);
  renderer.setRenderTarget(prevRT);
  renderer.autoClear = prevAuto;
  renderer.clippingPlanes = prevClip;
  mat.dispose();
  mesh.geometry.dispose();
}

const NOISE_LIB = /* glsl */`
${GLSL_NOISE}
vec3 dirFromUv(vec2 uv){ float lon = (uv.x - 0.5) * 6.28318531; float lat = (uv.y - 0.5) * 3.14159265; return vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon)); }
float fbmN(vec3 p, int oct){ float a = 0.5, s = 0.0; for (int i = 0; i < 11; i++){ if (i >= oct) break; s += a * snoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
float ridgedN(vec3 p, int oct){ float a = 0.6, s = 0.0, w = 1.0; for (int i = 0; i < 8; i++){ if (i >= oct) break; float n = 1.0 - abs(snoise(p)); n *= n; n *= w; w = clamp(n * 1.6, 0.0, 1.0); s += a * n; p = p * 2.07 + vec3(3.3, 1.1, 7.7); a *= 0.5; } return s; }
float terrain(vec3 p, out float mtn, out vec3 w){
  w = vec3(snoise(p * 1.2 + vec3(1.3, 7.1, 3.3)), snoise(p * 1.2 + vec3(9.2, 2.8, 5.5)), snoise(p * 1.2 + vec3(4.4, 6.6, 8.8)));
  vec3 q = p * 1.05 + w * 0.26;
  float c = fbmN(q, 11);
  c += 0.26 * snoise(p * 0.45 + vec3(5.0, 1.0, 2.0));
  float e = c - 0.075;
  float belt = smoothstep(0.05, 0.55, snoise(p * 1.5 + w * 0.6 + vec3(4.0, 0.0, 9.0)));
  mtn = ridgedN(p * 3.6 + w * 0.5, 7) * belt * smoothstep(0.0, 0.07, e);
  return e;
}
`;

const SURF_FS = /* glsl */`
varying vec2 vUv;
${NOISE_LIB}
void main(){
  vec3 p = dirFromUv(vUv);
  float mtn; vec3 w;
  float e = terrain(p, mtn, w);
  float lat = asin(p.y);
  float alat = abs(lat) / 1.5707963;
  vec3 col;
  float elevOut;
  if (e > 0.0) {
    float h = e * 0.6 + mtn * 0.45;
    float temp = 1.0 - alat * 1.08 - mtn * 0.5 - e * 0.45 + fbmN(p * 3.0 + 11.0, 4) * 0.16;
    float moist = 0.5 + fbmN(p * 2.4 + 31.0, 6) * 0.95;
    moist += 0.40 * exp(-pow(alat / 0.12, 2.0)) - 0.55 * exp(-pow((alat - 0.27) / 0.09, 2.0)) + 0.22 * exp(-pow((alat - 0.55) / 0.12, 2.0));
    moist += 0.35 * exp(-e * 18.0) - mtn * 0.25;
    vec3 rainforest = vec3(0.09, 0.17, 0.065);
    vec3 forest = vec3(0.15, 0.22, 0.10);
    vec3 savanna = vec3(0.38, 0.37, 0.20);
    vec3 steppe = vec3(0.54, 0.49, 0.33);
    vec3 sand = vec3(0.82, 0.68, 0.47);
    vec3 redsand = vec3(0.70, 0.44, 0.26);
    vec3 rock = vec3(0.40, 0.36, 0.32);
    vec3 tundra = vec3(0.38, 0.37, 0.32);
    vec3 snow = vec3(0.90, 0.92, 0.96);
    float dn = fbmN(p * 7.0 + 5.0, 5);
    vec3 dry = mix(sand, redsand, smoothstep(-0.25, 0.35, dn));
    dry = mix(dry, vec3(0.92, 0.88, 0.76), smoothstep(0.3, 0.5, fbmN(p * 18.0 + 2.0, 4)) * 0.45);
    vec3 wet = mix(forest, rainforest, smoothstep(0.55, 0.85, temp));
    vec3 midc = mix(steppe, savanna, smoothstep(0.35, 0.65, moist));
    col = mix(dry, midc, smoothstep(0.10, 0.40, moist));
    col = mix(col, wet, smoothstep(0.50, 0.82, moist));
    col = mix(col, tundra, smoothstep(0.26, 0.08, temp));
    col = mix(col, rock, smoothstep(0.30, 0.75, mtn) * 0.75);
    col = mix(col, snow, smoothstep(0.08, -0.04, temp));
    col *= 0.84 + 0.32 * (fbmN(p * 46.0 + 9.0, 4) * 0.5 + 0.5);
    col *= 0.9 + 0.2 * (fbmN(p * 13.0 + w * 2.0, 3) * 0.5 + 0.5);
    elevOut = 0.5 + clamp(h, 0.0, 0.6) * 0.82 + 0.004;
  } else {
    float d = -e;
    vec3 shallow = vec3(0.07, 0.38, 0.44);
    vec3 shelf = vec3(0.03, 0.17, 0.26);
    vec3 deep = vec3(0.012, 0.045, 0.11);
    col = mix(shallow, shelf, smoothstep(0.0, 0.012, d));
    col = mix(col, deep, smoothstep(0.01, 0.07, d));
    col *= 0.9 + 0.2 * (fbmN(p * 9.0 + 3.0, 3) * 0.5 + 0.5);
    // polar sea ice
    float ice = smoothstep(0.80, 0.86, alat + fbmN(p * 8.0, 4) * 0.06);
    col = mix(col, vec3(0.85, 0.9, 0.95), ice);
    elevOut = 0.5 - clamp(d, 0.0, 0.6) * 0.82;
  }
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), clamp(elevOut, 0.0, 1.0));
}
`;

const CLOUD_FS = /* glsl */`
varying vec2 vUv;
uniform sampler2D tA;
uniform vec3 uCyc[4];
${NOISE_LIB}
float cyclone(vec3 p, vec3 c, float size, float twist){
  float d = acos(clamp(dot(p, c), -1.0, 1.0));
  if (d > size * 2.2) return 0.0;
  vec3 t1 = normalize(cross(c, vec3(0.0, 1.0, 0.0) + vec3(0.001)));
  vec3 t2 = cross(c, t1);
  float a = atan(dot(p, t2), dot(p, t1));
  float r = d / size;
  float arm = sin(a * 2.0 - log(max(r, 0.02)) * twist + fbmN(p * 30.0, 3) * 1.2) * 0.5 + 0.5;
  float body = exp(-r * r * 1.6);
  float eye = smoothstep(0.04, 0.11, r);
  return clamp((arm * 0.75 + 0.45) * body, 0.0, 1.0) * eye;
}
void main(){
  vec3 p = dirFromUv(vUv);
  float lat = asin(p.y);
  float alat = abs(lat) / 1.5707963;
  vec3 w = vec3(fbmN(p * 1.6 + 1.0, 3), fbmN(p * 1.6 + 5.0, 3), fbmN(p * 1.6 + 9.0, 3));
  float band = 0.36 + 0.18 * exp(-pow(alat / 0.09, 2.0)) - 0.24 * exp(-pow((alat - 0.26) / 0.1, 2.0)) + 0.16 * exp(-pow((alat - 0.58) / 0.14, 2.0));
  // layer A: broad systems with cumulus texture
  float n1 = fbmN(p * 2.0 + w * 0.55, 7) * 0.5 + 0.5;
  float cell = fbmN(p * 16.0 + w * 1.5, 5) * 0.5 + 0.5;
  float A = smoothstep(1.0 - band - 0.06, 1.0 - band + 0.12, n1 + (cell - 0.5) * 0.12);
  // layer B: frontal bands (gently stretched along longitude)
  vec3 ps = vec3(p.x, p.y * 1.6, p.z);
  float n2 = fbmN(ps * 1.8 + w * 0.5 + 20.0, 7) * 0.5 + 0.5;
  float B = smoothstep(0.58 - band * 0.2, 0.80 - band * 0.2, n2) * (0.5 + 0.5 * smoothstep(0.12, 0.45, alat));
  // cyclones
  float cyc = 0.0;
  for (int i = 0; i < 4; i++) cyc = max(cyc, cyclone(p, normalize(uCyc[i]), 0.13 + 0.04 * float(i % 2), 2.6));
  A = max(A, cyc);
  // cities (ground frame): from elevation + albedo
  vec4 S = texture2D(tA, vUv);
  float e = (S.a - 0.5) / 0.82;
  float land = step(0.004, e);
  float green = clamp((S.g - S.r * 0.75) * 6.0 + 0.4, 0.0, 1.0);
  float desert = smoothstep(0.55, 0.75, S.r);
  float cold = smoothstep(0.75, 0.88, S.b);
  float coast = exp(-e * 28.0);
  float lowland = smoothstep(0.22, 0.03, e);
  float region = smoothstep(0.50, 0.80, fbmN(p * 5.0 + 3.0, 4) * 0.5 + 0.5 + coast * 0.12);
  float metro = smoothstep(0.62, 0.92, fbmN(p * 26.0 + 7.0, 4) * 0.5 + 0.5);
  float towns = smoothstep(0.70, 0.95, fbmN(p * 70.0 + 1.0, 3) * 0.5 + 0.5) * 0.45;
  float roads = smoothstep(0.93, 0.99, 1.0 - abs(snoise(p * 40.0 + w * 3.0))) * 0.25;
  float cities = land * lowland * (0.35 + coast) * region * (metro + towns + roads) * (0.3 + green) * (1.0 - desert * 0.75) * (1.0 - cold);
  gl_FragColor = vec4(A, B, clamp(cities * 1.6, 0.0, 1.0), 1.0);
}
`;

// Tileable detail noise (periodic value noise): R,G land detail, B cloud erosion, A city sparkle
const DETAIL_FS = /* glsl */`
varying vec2 vUv;
float hash2(vec2 p, float per){ p = mod(p, per); vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 x, float per){ vec2 i = floor(x), f = fract(x); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i, per), hash2(i + vec2(1.0, 0.0), per), u.x), mix(hash2(i + vec2(0.0, 1.0), per), hash2(i + vec2(1.0, 1.0), per), u.x), u.y); }
float pfbm(vec2 x, float per, int oct){ float a = 0.5, s = 0.0, n = 0.0; for (int i = 0; i < 8; i++){ if (i >= oct) break; s += a * vnoise(x, per); n += a; x *= 2.0; per *= 2.0; a *= 0.5; } return s / n; }
void main(){
  vec2 x = vUv * 16.0;
  float r = pfbm(x, 16.0, 6);
  float g = pfbm(x * 0.5 + 7.0, 8.0, 6);
  float b = 0.0; { float aa = 0.5, nn = 0.0; vec2 xx = x + vec2(3.0, 11.0); float per = 16.0;
    for (int i = 0; i < 6; i++) { b += aa * (1.0 - abs(vnoise(xx, per) * 2.0 - 1.0)); nn += aa; xx *= 2.0; per *= 2.0; aa *= 0.5; } b /= nn; }
  b = clamp((b - 0.62) * 2.6 + 0.5, 0.0, 1.0);
  // sparse sparkle dots for city lights
  vec2 cx = vUv * 128.0;
  vec2 ci = floor(cx); vec2 cf = fract(cx) - 0.5;
  float hh = hash2(ci, 128.0);
  vec2 off = vec2(hash2(ci + 17.0, 128.0), hash2(ci + 31.0, 128.0)) - 0.5;
  float dot1 = smoothstep(0.30, 0.0, length(cf - off * 0.5)) * step(0.45, hh) * (0.4 + hh);
  float a = clamp(dot1 + pfbm(vUv * 64.0, 64.0, 3) * 0.35, 0.0, 1.0);
  gl_FragColor = vec4(r, g, b, a);
}
`;

/* ------------------------------------------------------------------ */
/* shared camera-relative vertex code                                  */
/* ------------------------------------------------------------------ */
const CAMREL_VS = /* glsl */`
varying vec3 vDir;
void main(){
  vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
  vDir = wp;
  vec4 mvPosition = vec4(mat3(viewMatrix) * wp, 1.0);
  // @clip
  gl_Position = projectionMatrix * mvPosition;
}`;

// shared atmosphere helpers (GLSL) used by the planet and the sky
const ATMO_GLSL = /* glsl */`
uniform vec3 uBeta, uBetaExt;
uniform float uAtmI, uScaleH;
vec3 skyTint(float ndl){
  vec3 dusk = vec3(1.0, 0.36, 0.10);
  vec3 gold = vec3(1.0, 0.72, 0.42);
  vec3 blue = vec3(0.74, 0.88, 1.0);
  vec3 c = mix(dusk, gold, smoothstep(-0.08, 0.03, ndl));
  return mix(c, blue, smoothstep(0.0, 0.16, ndl));
}
`;

export function buildEarth(renderer, { cyclones = null } = {}) {
  // ---- bakes: the render targets exist now; bake() fills them (once) on the GPU ----
  const surfRT = makeRT(2048, 1024);
  const cloudRT = makeRT(2048, 1024);
  const detailRT = makeRT(512, 512, true, THREE.RepeatWrapping);
  const cyc = [
    new THREE.Vector3(0.72, 0.33, -0.61), new THREE.Vector3(-0.45, -0.3, 0.84),
    new THREE.Vector3(0.2, 0.42, 0.88), new THREE.Vector3(-0.8, 0.25, -0.5),
  ];
  if (cyclones) cyclones.forEach((c, i) => cyc[i].copy(c));
  let baked = false, bakeMs = 0;
  const bakeAll = () => {
    if (baked) return;
    baked = true;
    const t0 = performance.now();
    runBake(renderer, surfRT, SURF_FS);
    runBake(renderer, cloudRT, CLOUD_FS, { tA: { value: surfRT.texture }, uCyc: { value: cyc } });
    runBake(renderer, detailRT, DETAIL_FS);
    // wait for the GPU here (this runs off the build path) so the work is not left queued for whoever syncs next
    renderer.readRenderTargetPixels(cloudRT, 0, 0, 1, 1, new Uint8Array(4));
    bakeMs = performance.now() - t0;
  };

  const uniforms = {
    tSurf: { value: surfRT.texture }, tCloud: { value: cloudRT.texture }, tDetail: { value: detailRT.texture },
    uEarthRot: { value: new THREE.Matrix3() }, uCloudRot: { value: new THREE.Matrix3() }, uCloudRot2: { value: new THREE.Matrix3() },
    uLd: { value: new THREE.Vector3(1, 0, 0) }, uSun: { value: new THREE.Vector3(0, 0, -1) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
    uSunVis: { value: 1 }, uDayI: { value: 1.45 }, uTime: { value: 0 },
    uFlash: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uBeta: { value: new THREE.Vector3(0.034, 0.072, 0.165) }, uBetaExt: { value: new THREE.Vector3(0.016, 0.026, 0.048) }, uAtmI: { value: 0.5 }, uScaleH: { value: 11.0 },
    uC: { value: new THREE.Vector3() }, uR: { value: EARTH_R },
  };

  // ---- the planet: a cap of a sphere facing the camera (pole at the sub-satellite point) ----
  const capAngle = Math.asin(EARTH_R / (EARTH_R + ALT)) ;
  const geo = new THREE.SphereGeometry(EARTH_R, 320, 72, 0, Math.PI * 2, 0, Math.PI / 2 - capAngle + 0.012);
  const planetMat = clipShader({
    uniforms,
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vP;
      void main(){
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vP = wp;
        vec4 mvPosition = vec4(mat3(viewMatrix) * wp, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tSurf, tCloud, tDetail;
      uniform mat3 uEarthRot, uCloudRot, uCloudRot2;
      uniform vec3 uLd, uSun, uSunCol;
      uniform float uSunVis, uDayI, uTime;
      uniform vec4 uFlash[3];
      varying vec3 vN; varying vec3 vP;
      ${ATMO_GLSL}
      vec2 equiUV(vec3 p){ return vec2(atan(p.z, p.x) * 0.15915494 + 0.5, asin(clamp(p.y, -1.0, 1.0)) * 0.31830989 + 0.5); }
      vec4 samp(sampler2D t, vec2 uv, vec2 sc){ vec2 dx = dFdx(uv), dy = dFdy(uv); dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5); return textureGrad(t, uv * sc, dx * sc, dy * sc); }
      vec4 tri(sampler2D t, vec3 p, float k){
        vec3 w = abs(p); w = w * w; w = w * w; w /= (w.x + w.y + w.z);
        return texture2D(t, p.yz * k) * w.x + texture2D(t, p.zx * k + 0.37) * w.y + texture2D(t, p.xy * k + 0.71) * w.z;
      }
      void main(){
        vec3 N = normalize(vN);
        vec3 V = normalize(-vP);
        float NdV = clamp(dot(N, V), 0.0, 1.0);
        float NdL = dot(N, uLd);
        vec3 P = uEarthRot * N;
        vec2 uv = equiUV(P);
        vec4 S = samp(tSurf, uv, vec2(1.0));
        vec4 G = samp(tCloud, uv, vec2(1.0));
        vec4 D1 = tri(tDetail, P, 160.0);
        vec4 D2 = tri(tDetail, P, 38.0);
        vec3 alb = pow(S.rgb, vec3(2.2));
        float coastN = (D2.g - 0.5) * 0.010 + (D1.r - 0.5) * 0.004;
        float land = smoothstep(0.499, 0.503, S.a + coastN);
        alb *= mix(1.0, (0.70 + 0.6 * D1.r) * (0.80 + 0.4 * D2.g), land);
        // shallow water near coasts picks up a turquoise shelf from the detail too
        alb = mix(alb, pow(vec3(0.06, 0.30, 0.36), vec3(2.2)), (1.0 - land) * smoothstep(0.488, 0.4995, S.a + coastN) * 0.6);

        // relief shading from the elevation gradient along the light direction
        vec3 Lt = uLd - dot(uLd, N) * N;
        vec3 Pl = uEarthRot * normalize(N + Lt * 0.0016);
        float eL = samp(tSurf, equiUV(Pl), vec2(1.0)).a;
        float relief = clamp(1.0 + (eL - S.a) * 22.0 * land + (D2.r - 0.5) * 0.35 * land, 0.5, 1.6);

        // clouds: two baked layers drifting differently, made crisp by multi-scale detail
        vec3 Pc = uCloudRot * N;
        vec2 uc1 = equiUV(Pc);
        vec2 uc2 = equiUV(uCloudRot2 * N);
        vec4 C1 = samp(tCloud, uc1, vec2(1.0));
        vec4 C2 = samp(tCloud, uc2, vec2(1.0));
        vec4 Dc1 = tri(tDetail, Pc, 24.0);
        vec4 Dc2 = tri(tDetail, Pc, 95.0);
        float base = max(C1.r, C2.g * 0.75);
        float det = (Dc1.b - 0.5) * 0.42 + (Dc2.b - 0.5) * 0.22;
        float thin = 1.0 - smoothstep(0.55, 0.95, base);
        float cl = smoothstep(0.30, 0.72, base + det * (0.25 + 0.75 * thin));
        cl *= 1.0 - 0.35 * thin * (1.0 - Dc2.b);
        float thick = smoothstep(0.45, 1.0, base + det * 0.2);
        // cloud shadow
        vec3 Ns = normalize(N + Lt * 0.0022 / max(NdL, 0.12));
        vec3 Pcs = uCloudRot * Ns;
        float shb = samp(tCloud, equiUV(Pcs), vec2(1.0)).r;
        float sh = smoothstep(0.40, 0.62, shb + ((tri(tDetail, Pcs, 24.0).b - 0.5) * 0.55));

        float day = smoothstep(-0.04, 0.10, NdL);
        float diff = smoothstep(-0.015, 0.16, NdL) * (0.85 + 0.15 * clamp(NdL * 2.0, 0.0, 1.0));
        vec3 tint = mix(vec3(1.0, 0.42, 0.20), vec3(1.0, 0.97, 0.94), smoothstep(0.0, 0.08, NdL));
        vec3 E = tint * uDayI;
        vec3 ground = alb * E * diff * relief * (1.0 - 0.65 * sh);

        // ocean: sky reflection + sun glint (true sun)
        float water = 1.0 - land;
        vec3 H = normalize(uSun + V);
        float NdH = clamp(dot(N, H), 0.0, 1.0);
        float NdLs = dot(N, uSun);
        float rough = mix(0.07, 0.17, D2.b);
        float a2 = pow(rough, 4.0);
        float dd = NdH * NdH * (a2 - 1.0) + 1.0;
        float Dggx = a2 / (3.14159 * dd * dd);
        float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, H), 0.0, 1.0), 5.0);
        float spec = Dggx * F / (4.0 * max(NdV, 0.06)) * smoothstep(-0.01, 0.06, NdLs);
        float Fv = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
        ground += water * Fv * vec3(0.10, 0.20, 0.38) * day * uDayI * 0.25;
        vec3 glint = uSunCol * spec * water * (1.0 - cl) * (1.0 - sh * 0.8) * smoothstep(-0.02, 0.06, NdL) * uSunVis;

        // clouds lit: wrap lighting, bumpy tops from detail, darker thin edges
        float bump = (Dc2.r - 0.5) * 0.5 + (Dc1.r - 0.5) * 0.5;
        float cdiff = clamp(smoothstep(-0.035, 0.14, NdL) + bump * 0.2, 0.0, 1.0);
        vec3 cloudCol = vec3(0.93, 0.95, 0.98) * E * cdiff * (0.62 + 0.38 * thick) * (0.85 + bump * 0.35);
        vec3 col = mix(ground, cloudCol, cl);
        col += glint;

        // night side: city lights, moonlit clouds, lightning
        float nightF = 1.0 - smoothstep(-0.10, 0.03, NdL);
        vec4 Ds = tri(tDetail, P, 60.0);
        float lod = clamp(1.6 - length(fwidth(P * 60.0)) * 6.0, 0.0, 1.0);
        float sparkle = mix(0.6, 0.12 + 2.4 * Ds.a, lod);
        float city = G.b * sparkle * land;
        vec3 cityCol = mix(vec3(1.0, 0.48, 0.15), vec3(1.0, 0.80, 0.52), Ds.r) * city * 1.4;
        col += cityCol * nightF * (1.0 - cl * 0.92);
        col += vec3(0.016, 0.021, 0.036) * cl * nightF * (0.55 + bump);
        col += alb * vec3(0.003, 0.005, 0.009) * nightF;
        for (int i = 0; i < 3; i++) {
          float fd = 1.0 - dot(N, uFlash[i].xyz);
          col += vec3(0.65, 0.72, 1.0) * uFlash[i].w * exp(-fd * 1.4e5) * (0.2 + cl) * 2.0;
        }

        // atmosphere: extinction + in-scattering along the view ray
        float m = 1.0 / (NdV + 0.035 * exp(-NdV * 12.0));
        vec3 T = exp(-uBetaExt * m);
        vec3 Ts = exp(-uBeta * m);
        float dayA = smoothstep(-0.08, 0.10, NdL);
        float mu = clamp(dot(-V, uSun), 0.0, 1.0);
        vec3 insc = (1.0 - Ts) * skyTint(NdL) * dayA * uAtmI;
        insc += (1.0 - Ts) * vec3(1.0, 0.62, 0.32) * (pow(mu, 18.0) * 0.38 + pow(mu, 90.0) * 1.3) * uSunVis;
        col = col * T + insc;
        gl_FragColor = vec4(col, 1.0);
      }`,
    fog: false,
  });
  const planet = new THREE.Mesh(geo, planetMat);
  planet.frustumCulled = false;
  planet.name = 'earth';
  planet.renderOrder = -900;

  // ---- sky: atmosphere limb, airglow, sun disc ----
  const skyMat = clipShader({
    uniforms: Object.assign({
      uSunRad: { value: 0.0075 }, uSunT: { value: new THREE.Color(1, 1, 1) }, uSunDisc: { value: 80 },
    }, uniforms),
    vertexShader: CAMREL_VS,
    fragmentShader: /* glsl */`
      uniform vec3 uC, uLd, uSun, uSunT;
      uniform float uR, uSunRad, uSunVis, uSunDisc, uTime;
      varying vec3 vDir;
      ${ATMO_GLSL}
      void main(){
        vec3 D = normalize(vDir);
        vec3 col = vec3(0.0);
        float tca = dot(uC, D);
        if (tca > 0.0) {
          float b = sqrt(max(dot(uC, uC) - tca * tca, 0.0));
          float hk = (b - uR) / uR * 6371.0;
          vec3 Nt = normalize(D * tca - uC);
          float ndl = dot(Nt, uLd);
          float h = max(hk, 0.0);
          float dens = exp(-h / uScaleH);
          float m0 = 1.0 / 0.035;
          vec3 sc = 1.0 - exp(-uBeta * m0 * dens);
          float dayA = smoothstep(-0.14 - h * 0.003, 0.14, ndl);
          vec3 c = sc * skyTint(ndl - h * 0.002) * dayA * uAtmI;
          // a faint extended blue halo above the dense limb
          c += vec3(0.05, 0.12, 0.42) * exp(-h / (uScaleH * 3.5)) * 0.18 * dayA * uAtmI;
          // forward (Mie) scattering around the sun
          float mu = max(dot(D, uSun), 0.0);
          c += vec3(1.0, 0.66, 0.36) * (pow(mu, 14.0) * 0.9 + pow(mu, 220.0) * 5.0) * exp(-h / (uScaleH * 1.4)) * uSunVis;
          // airglow line on the night side
          c += vec3(0.25, 0.95, 0.40) * 0.025 * exp(-pow((hk - 95.0) / 4.0, 2.0)) * (1.0 - dayA);
          c += vec3(0.02, 0.05, 0.16) * exp(-h / uScaleH) * 0.12 * (1.0 - dayA);
          col += c;
        }
        // sun disc with limb darkening, reddened by the atmosphere it shines through
        float d = dot(D, uSun);
        float ang = acos(clamp(d, -1.0, 1.0));
        float r = clamp(ang / uSunRad, 0.0, 1.0);
        float disc = 1.0 - smoothstep(0.86, 1.0, ang / uSunRad);
        float ld = 1.0 - 0.55 * (1.0 - sqrt(max(1.0 - r * r, 0.0)));
        col += uSunT * uSunDisc * disc * ld;
        col += uSunT * (1.4 * exp(-ang * 160.0) + 0.12 * exp(-ang * 22.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 96, 48), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  sky.name = 'orbit-sky';

  return { planet, sky, uniforms, skyUniforms: skyMat.uniforms, bake: bakeAll, get bakeMs() { return bakeMs; }, get baked() { return baked; }, textures: [surfRT, cloudRT, detailRT] };
}

/* ------------------------------------------------------------------ */
/* stars (camera-relative points)                                      */
/* ------------------------------------------------------------------ */
export function buildStars({ count = 9000, seed = 7 } = {}) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const pos = new Float32Array(count * 3), mag = new Float32Array(count), tint = new Float32Array(count * 3);
  // a faint galactic band
  const band = new THREE.Vector3(0.3, 0.8, -0.5).normalize();
  for (let i = 0; i < count; i++) {
    let x, y, z;
    for (;;) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      x = r * Math.cos(th); y = u; z = r * Math.sin(th);
      const g = Math.abs(x * band.x + y * band.y + z * band.z);
      if (rnd() < 0.35 + 0.65 * Math.exp(-g * g * 40)) break;
    }
    pos[i * 3] = x * 2800; pos[i * 3 + 1] = y * 2800; pos[i * 3 + 2] = z * 2800;
    mag[i] = Math.pow(rnd(), 9) * 3.4 + 0.12;
    const t = rnd();
    const c = t < 0.18 ? [0.72, 0.84, 1.3] : t > 0.86 ? [1.3, 0.92, 0.66] : [1, 0.98, 0.95];
    tint.set(c, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  const mat = clipShader({
    uniforms: { uTime: { value: 0 }, uPR: { value: Math.min(window.devicePixelRatio, 2) }, uI: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float aMag; attribute vec3 aTint;
      uniform float uTime, uPR, uI;
      varying vec3 vCol;
      void main(){
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 mvPosition = vec4(mat3(viewMatrix) * wp, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        vCol = aTint * aMag * uI * 0.55;
        gl_PointSize = uPR * (1.1 + aMag * 0.9);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.0, length(c));
        gl_FragColor = vec4(vCol * a * a, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.frustumCulled = false;
  p.renderOrder = -999;
  p.name = 'orbit-stars';
  return p;
}

/* ------------------------------------------------------------------ */
/* sun starburst (screen-aligned billboard, drawn over everything)     */
/* ------------------------------------------------------------------ */
export function buildFlare() {
  const mat = clipShader({
    uniforms: { uDir: { value: new THREE.Vector3(0, 0, -1) }, uSize: { value: 0.34 }, uI: { value: 1 }, uCol: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: /* glsl */`
      uniform vec3 uDir; uniform float uSize;
      varying vec2 vUv;
      void main(){
        vUv = position.xy * 2.0;
        vec4 mvPosition = vec4(mat3(viewMatrix) * (uDir * 2000.0), 1.0);
        mvPosition.xy += position.xy * uSize * 2000.0;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform float uI; uniform vec3 uCol;
      varying vec2 vUv;
      float spike(vec2 p, float ang, float w){
        vec2 d = vec2(cos(ang), sin(ang));
        float along = abs(dot(p, d));
        float across = abs(dot(p, vec2(-d.y, d.x)));
        return exp(-across / (w * (0.25 + along * 1.5))) * exp(-along * 3.2);
      }
      void main(){
        vec2 p = vUv;
        float r = length(p);
        float core = exp(-r * r * 260.0) * 3.0 + exp(-r * 14.0) * 0.5 + exp(-r * 4.0) * 0.06;
        float s = 0.0;
        for (int i = 0; i < 3; i++) s += spike(p, 0.42 + float(i) * 1.0471976, 0.010);
        s += 0.3 * spike(p, 0.42 + 0.5236, 0.006) + 0.3 * spike(p, 0.42 + 1.5708, 0.006) + 0.3 * spike(p, 0.42 + 2.618, 0.006);
        vec3 ring = vec3(exp(-pow((r - 0.50) / 0.022, 2.0)), exp(-pow((r - 0.515) / 0.022, 2.0)), exp(-pow((r - 0.53) / 0.022, 2.0))) * 0.035;
        vec3 c = uCol * (core + s * 0.9) + ring * uCol;
        float fade = smoothstep(1.0, 0.7, r);
        gl_FragColor = vec4(c * uI * fade, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.frustumCulled = false;
  m.renderOrder = 1000;
  m.name = 'sun-flare';
  return m;
}

/* ------------------------------------------------------------------ */
/* the Moon (camera-relative, lit by the true sun)                     */
/* ------------------------------------------------------------------ */
export function buildMoon() {
  const mat = clipShader({
    uniforms: { uSun: { value: new THREE.Vector3(0, 0, -1) }, uDir: { value: new THREE.Vector3(0, 0.4, 1).normalize() }, uSize: { value: 0.012 } },
    vertexShader: /* glsl */`
      uniform vec3 uDir; uniform float uSize;
      varying vec3 vN; varying vec3 vLocal;
      void main(){
        vLocal = position;
        vN = normalize(position);
        vec3 wp = uDir * 2500.0 + position * uSize * 2500.0;
        vec4 mvPosition = vec4(mat3(viewMatrix) * wp, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSun;
      varying vec3 vN; varying vec3 vLocal;
      ${GLSL_NOISE}
      void main(){
        vec3 n = normalize(vN);
        float maria = smoothstep(0.05, 0.35, snoise(n * 1.6 + 2.0) * 0.6 + snoise(n * 3.1) * 0.4);
        float crat = snoise(n * 9.0) * 0.5 + snoise(n * 23.0) * 0.25;
        vec3 alb = mix(vec3(0.62, 0.60, 0.57), vec3(0.30, 0.30, 0.31), maria) * (0.9 + crat * 0.18);
        float ndl = dot(n, uSun);
        float lit = smoothstep(-0.02, 0.12, ndl) * (0.25 + 0.75 * clamp(ndl, 0.0, 1.0));
        vec3 col = alb * lit * 1.35 + alb * vec3(0.012, 0.016, 0.024);
        gl_FragColor = vec4(col, 1.0);
      }`,
    fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  m.frustumCulled = false;
  m.renderOrder = -950;
  m.name = 'moon';
  return m;
}
