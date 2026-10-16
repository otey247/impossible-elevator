import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { clipShader } from './common.js';
import { Simplex, mulberry32 } from '../core/noise.js';
import * as PT from './polar/textures.js';
import { bandedEnvironment } from './forest/util.js';
import { polarSky, polarStars, auroraCurtains } from './polar/sky.js';
import { snowGround, mountainRing, icebergGeometry, ridgeBlocks, blockGeometry, mergeGeometries } from './polar/terrain.js';
import { buildShip } from './polar/ship.js';
import { spindrift, diamondDust } from './polar/fx.js';
import { polarSoundscape } from './polar/sound.js';

export const meta = { id: '44', label: '44', level: 44, name: 'The Polar Night', subtitle: 'Aurora over the frozen sea', voice: '44' };

/*
 * The Polar Night: a clear Arctic night on the frozen sea. Aurora curtains ripple across the
 * sky over a Milky Way and a low haloed moon; wind-carved snow with pressure ridges and drifts
 * opens onto patches of glossy black ice that mirror the sky. An old barque lies frozen in the
 * pack, a lamp still burning aft. A warm doorway to the Infinite Library stands on the ice.
 *
 * Reflections: every object that can be seen in the ice has a mirrored twin below y = 0 and the
 * snow surface simply opens where the ice is, so the reflection costs no extra render pass.
 */

const TAU = Math.PI * 2;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};
const polyDist = (x, z, pts) => { let d = 1e9; for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segDist(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])); return d; };

export function create(ctx) {
  const T0 = performance.now();
  const world = new World(meta.id, {
    movement: 'walk',
    exposure: 1.35,
    bounds: 80,
    spill: new THREE.Color(0.35, 0.95, 0.78),
    spillIntensity: 0.55,
    bloom: { strength: 0.42, radius: 0.6, threshold: 0.85 },
  });
  world.surface = 'snow';
  world.userData = world.userData || {};
  const scene = world.scene;

  /* ---------------------------------------------------------------- */
  /* Layout                                                            */
  /* ---------------------------------------------------------------- */
  const MOON = new THREE.Vector3(0.55, 0.16, -0.82).normalize();
  const AUR_DIR = new THREE.Vector3(-0.1, 0.5, -1).normalize();
  const WIND = new THREE.Vector3(0.82, 0, 0.57).normalize();
  const FOG_COL = new THREE.Color(0.011, 0.02, 0.034);
  const DOOR = { x: 15.5, z: -19.5 };
  const SHIP = { x: -8, z: -67, yaw: -0.53, roll: 0.13, pitch: -0.035, sink: 1.9 };
  // ship-local (x along the keel, bow +x; z to starboard) to world xz
  const shipW = (lx, lz) => [SHIP.x + lx * Math.cos(SHIP.yaw) + lz * Math.sin(SHIP.yaw), SHIP.z - lx * Math.sin(SHIP.yaw) + lz * Math.cos(SHIP.yaw)];
  const RIDGES = [
    { pts: [[-80, -82], [-48, -92], [-20, -97], [12, -94], [40, -103], [80, -97]], step: 0.85, width: 6, size: 1.4 },
    { pts: [[42, 34], [35, 6], [40, -26], [33, -58]], step: 0.9, width: 5, size: 1.2 },
    { pts: [[-44, 30], [-33, -4], [-40, -36]], step: 0.9, width: 4.5, size: 1.1 },
    { pts: [[-30, 40], [-4, 46], [24, 41]], step: 1.0, width: 4, size: 1.0 },
    // pack ice shoved up against the bow
    { pts: [shipW(13, -7.5), shipW(18.5, -3.5), shipW(19.5, 1.0), shipW(16.5, 6.5)], step: 0.7, width: 4, size: 1.05, bow: true },
  ];
  const ICE_PATCHES = [
    { x: -1.5, z: -21, rx: 11.5, rz: 19, a: 0.08 },           // the black ice in front of the gate
    { x: shipW(4, 11.5)[0], z: shipW(4, 11.5)[1], rx: 26, rz: 3.2, a: -0.53, lead: true, ph: 0.7 }, // a refrozen lead along the ship
    { x: 19.5, z: -25, rx: 6.5, rz: 9, a: -0.3 },              // beside the library doorway
    { x: 31, z: -44, rx: 9, rz: 13, a: 0.4 },                  // toward the moon
    { x: -22, z: 12, rx: 9, rz: 6, a: 0.6 },                   // behind, left
  ];
  const ice = PT.iceMask(ICE_PATCHES, 240, 23);
  const sx = new Simplex(4401);
  const gateD = (x, z) => Math.hypot(x, (z + 0.6) * 1.2);
  const doorD = (x, z) => Math.hypot(x - DOOR.x, z - DOOR.z);
  // ship footprint in world space (for drifts and colliders)
  const shipC = Math.cos(SHIP.yaw), shipS = Math.sin(SHIP.yaw);
  const shipLocal = (x, z) => { const dx = x - SHIP.x, dz = z - SHIP.z; return [dx * shipC - dz * shipS, dx * shipS + dz * shipC]; };
  const iceAt = (x, z) => {
    let m = ice.sample(x, z);
    // the threshold in front of the gate and the doorway stays snow
    m = Math.min(m, 0.5 + (gateD(x, z) - 2.6) * 0.25, 0.5 + (doorD(x, z) - 2.4) * 0.25);
    return m;
  };
  function ground(x, z) {
    const r = Math.hypot(x, z);
    if (r > 260) return 0;
    const m = iceAt(x, z);
    // drifts: long dunes elongated along the wind, sastrugi on top
    const wx = x * WIND.x + z * WIND.z, wz = -x * WIND.z + z * WIND.x;
    let h = (sx.noise2(wx * 0.018, wz * 0.05) * 0.5 + 0.5) * 0.55 + Math.max(0, sx.noise2(wx * 0.06 + 7, wz * 0.16)) * 0.32;
    h += Math.max(0, sx.noise2(wx * 0.22, wz * 0.75 + 3)) * 0.12;
    // pressure ridge rubble is buried in snow banks
    for (const rd of RIDGES) { const d = polyDist(x, z, rd.pts); if (d < 9) h += 1.3 * smooth(9, 1.5, d) * (0.7 + 0.3 * sx.noise2(x * 0.1, z * 0.1)); }
    // snow piled against the ship's windward side
    const [lx, lz] = shipLocal(x, z);
    if (Math.abs(lx) < 22 && Math.abs(lz) < 12) {
      const hb = 3.8 * Math.sqrt(Math.max(0, 1 - Math.pow(lx / 16.5, 2)));
      const dd = Math.abs(lz) - hb;
      h += 1.6 * smooth(7, 0, dd) * smooth(-0.5, 0.6, dd + 0.4) * smooth(20, 12, Math.abs(lx));
    }
    h *= smooth(2.4, 6.5, gateD(x, z)) * smooth(2.0, 4.5, doorD(x, z));
    h *= 1 - smooth(0.36, 0.5, m);
    if (r > 120) h *= smooth(260, 150, r);
    return Math.max(0, h);
  }
  world.ground = ground;

  /* ---------------------------------------------------------------- */
  /* Shared uniforms + material patching                               */
  /* ---------------------------------------------------------------- */
  const U = {
    uTime: { value: 0 },
    uAur: { value: 1 },
    uWind: { value: 0.4 },
    uWindDir: { value: WIND.clone() },
    uMoonDir: { value: MOON.clone() },
    uMoonCol: { value: new THREE.Color(0.6, 0.7, 1.0) },
    uFogCol: { value: FOG_COL.clone() },
    uFogD: { value: 0.00072 },
    uIceMask: { value: ice.tex },
    uIceSize: { value: ice.size },
    uWarmPos: { value: new THREE.Vector3(DOOR.x - 0.6, 1.4, DOOR.z + 1.2) },
    uWarmCol: { value: new THREE.Color(1.0, 0.58, 0.28) },
  };
  const GLSL = /* glsl */`
    uniform float uTime, uAur, uWind, uFogD, uIceSize;
    uniform vec3 uMoonDir, uMoonCol, uFogCol, uWindDir, uWarmPos, uWarmCol;
    uniform sampler2D uIceMask;
    float pHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float pN2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      float a = pHash(vec3(i, 1.0)), b = pHash(vec3(i + vec2(1, 0), 1.0)), c = pHash(vec3(i + vec2(0, 1), 1.0)), d = pHash(vec3(i + vec2(1, 1), 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
    float iceField(vec2 xz){
      vec2 uv = (xz / uIceSize + 0.5) * (511.0 / 512.0) + 0.5 / 512.0;
      if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
      float m = texture2D(uIceMask, uv).r;
      m += (pN2(xz * 1.7) - 0.5) * 0.05 + (pN2(xz * 6.0) - 0.5) * 0.02;
      return m;
    }
    vec3 fogColFor(vec3 rd){
      float mg = pow(max(dot(rd, uMoonDir), 0.0), 6.0);
      float ag = smoothstep(0.2, 1.0, -rd.z) * 0.6;
      return uFogCol + vec3(0.03, 0.035, 0.05) * mg + vec3(0.0, 0.012, 0.007) * ag * uAur;
    }
    vec3 polarFog(vec3 col, vec3 wp){
      vec3 d = wp - cameraPosition;
      float dist = length(d);
      // denser haze low over the ice, thinner up on the summits
      float hk = 0.55 + 1.7 * exp(-max(wp.y, 0.0) * 0.011);
      float f = 1.0 - exp(-dist * uFogD * hk);
      return mix(col, fogColFor(d / dist), f);
    }
  `;
  const GLINT = /* glsl */`
    vec3 glintAt(vec3 P, vec3 V, float cs){
      vec3 q = P / cs;
      vec3 cell = floor(q);
      float r1 = pHash(cell), r2 = pHash(cell + 17.3), r3 = pHash(cell + 41.1);
      // each facet is a small round grain inside its cell, not the whole cell
      float dot_ = smoothstep(0.32, 0.12, length(fract(q.xz) - 0.25 - 0.5 * vec2(r2, r1)));
      vec3 fn = normalize(vec3(r1 - 0.5, 1.6, r2 - 0.5));
      float g = pow(max(dot(fn, normalize(uMoonDir + V)), 0.0), 700.0) * step(0.86, r3);
      vec3 wl = uWarmPos - P; float wd = length(wl);
      float gw = pow(max(dot(fn, normalize(wl / wd + V)), 0.0), 600.0) * step(0.8, r3) * smoothstep(18.0, 4.0, wd);
      float ga = pow(max(dot(fn, normalize(vec3(-0.088, 0.44, -0.88) + V)), 0.0), 900.0) * step(0.94, r3);
      return (uMoonCol * g * 9.0 + vec3(0.25, 1.0, 0.6) * ga * 2.5 * uAur + uWarmCol * gw * 7.0) * dot_;
    }
  `;
  /**
   * opts: fog, cut ('above' | 'below' : discard fragments below / above y=0 for real / mirrored
   * twins), ice (discard where black ice), snow (blend snow onto up-facing surfaces: strength),
   * sparkle (glitter), frost (frost texture overlay strength), extra: { key, uniforms, pars, color, post }
   */
  const patch = (mat, opts = {}) => {
    const { fog = true, cut = null, ice: iceCut = false, snow = 0, sparkle = 0, frost = 0, flutter = false, extra = null } = opts;
    const key = `polar|${fog}|${cut}|${iceCut}|${snow}|${sparkle}|${frost}|${flutter}|${extra ? extra.key : ''}`;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      if (extra && extra.uniforms) Object.assign(sh.uniforms, extra.uniforms);
      let vs = sh.vertexShader, fs = sh.fragmentShader;
      vs = vs.replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nuniform float uTime, uWind;\n${flutter ? 'attribute vec2 aSway;' : ''}`);
      if (flutter) {
        vs = vs.replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
          { float k = aSway.x * aSway.x; float ph = aSway.y * 6.0;
            transformed.x += (sin(uTime * 2.3 + ph) * 0.35 + sin(uTime * 5.1 + ph * 2.0) * 0.12) * k * (0.5 + uWind);
            transformed.z += sin(uTime * 1.7 + ph * 1.3) * 0.2 * k; }`);
      }
      vs = vs.replace('#include <fog_vertex>', /* glsl */`#include <fog_vertex>
        { vec4 wp_ = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp_ = instanceMatrix * wp_;
          #endif
          vWPos = (modelMatrix * wp_).xyz; }`);
      fs = fs.replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${GLSL}\n${sparkle > 0 ? GLINT : ''}\n${frost ? 'uniform sampler2D uFrost;' : ''}\n${extra && extra.pars ? extra.pars : ''}\nfloat fSnow = 0.0; float fFrost = 0.0;`);
      let pre = '';
      if (cut === 'above') pre += 'if (vWPos.y < -0.02) discard;\n';
      if (cut === 'below') pre += 'if (vWPos.y > 0.02) discard;\n';
      if (iceCut) pre += 'if (iceField(vWPos.xz) > 0.5) discard;\n';
      fs = fs.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${pre}`);
      let col = '';
      if (snow > 0) col += /* glsl */`{
        vec3 nW = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
        float n = pN2(vWPos.xz * 2.3 + vWPos.y) * 0.5 + pN2(vWPos.xz * 9.0) * 0.25;
        fSnow = smoothstep(0.35, 0.75, nW.y + (n - 0.4) * 0.6) * ${snow.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.98), fSnow);
      }`;
      if (frost > 0) col += /* glsl */`{
        vec3 nW = abs(normalize((vec4(vNormal, 0.0) * viewMatrix).xyz));
        vec2 fu = nW.x > nW.z ? vWPos.zy : vWPos.xy;
        vec4 ft = texture2D(uFrost, fu * 1.3);
        fFrost = clamp(ft.r * 1.25, 0.0, 1.0) * ${frost.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.62, 0.7), fFrost);
      }`;
      if (extra && extra.color) col += extra.color;
      if (col) fs = fs.replace('#include <color_fragment>', `#include <color_fragment>\n${col}`);
      const rough = [];
      if (snow > 0) rough.push('roughnessFactor = mix(roughnessFactor, 0.9, fSnow);');
      if (frost > 0) rough.push('roughnessFactor = mix(roughnessFactor, 0.95, fFrost);');
      if (rough.length) fs = fs.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough.join('\n')}`);
      if (frost > 0 || snow > 0) fs = fs.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - max(fFrost, fSnow);`);
      let post = '';
      if (sparkle > 0) post += /* glsl */`{
        // glitter: two LOD levels of cells, crossfaded, so cell size tracks distance without streaks
        vec3 V = normalize(cameraPosition - vWPos);
        float dist = length(cameraPosition - vWPos);
        float lod = log2(max(dist, 1.5) / 1.5);
        float l0 = floor(lod), fr = lod - l0;
        float cs0 = 0.011 * exp2(l0);
        vec3 G = glintAt(vWPos, V, cs0) * (1.0 - fr) + glintAt(vWPos, V, cs0 * 2.0) * fr;
        outgoingLight += G * smoothstep(55.0, 6.0, dist) * ${sparkle.toFixed(2)};
      }`;
      if (extra && extra.post) post += extra.post;
      if (post) fs = fs.replace('#include <opaque_fragment>', `${post}\n#include <opaque_fragment>`);
      if (fog) fs = fs.replace('#include <fog_fragment>', 'gl_FragColor.rgb = polarFog(gl_FragColor.rgb, vWPos);');
      sh.vertexShader = vs; sh.fragmentShader = fs;
    };
    mat.needsUpdate = true;
    return mat;
  };
  /** A mirrored twin of a mesh (shares geometry; material clone that keeps only y < 0). */
  const mirrorMats = new Map();
  const mirrorOf = (mesh, flip = true) => {
    let mm = mirrorMats.get(mesh.material);
    if (!mm) {
      mm = mesh.material.clone();
      patch(mm, { ...(mesh.material.userData.patchOpts || {}), cut: 'below', ice: false, sparkle: 0 });
      mirrorMats.set(mesh.material, mm);
    }
    const m = mesh.isInstancedMesh ? new THREE.InstancedMesh(mesh.geometry, mm, mesh.count) : (mesh.isLineSegments ? new THREE.LineSegments(mesh.geometry, mm) : new THREE.Mesh(mesh.geometry, mm));
    if (mesh.isInstancedMesh) { m.instanceMatrix = mesh.instanceMatrix; if (mesh.instanceColor) m.instanceColor = mesh.instanceColor; }
    m.position.copy(mesh.position); m.quaternion.copy(mesh.quaternion); m.scale.copy(mesh.scale);
    if (flip) {
      // reflect about y = 0: wrap in a flipped parent so the child's own transform is untouched
      const g = new THREE.Group();
      g.scale.set(1, -1, 1);
      g.add(m);
      g.name = (mesh.name || 'mesh') + '-mirror';
      m.castShadow = false; m.receiveShadow = false;
      return g;
    }
    m.castShadow = false; m.receiveShadow = false;
    m.name = (mesh.name || 'mesh') + '-mirror';
    return m;
  };
  const P = (mat, opts) => { mat.userData.patchOpts = opts; return patch(mat, opts); };

  /* ---------------------------------------------------------------- */
  /* Lights + environment                                              */
  /* ---------------------------------------------------------------- */
  const moon = new THREE.DirectionalLight(new THREE.Color(0.62, 0.72, 1.0), 2.3);
  const moonTarget = new THREE.Object3D();
  moonTarget.position.set(0, 0, -24);
  moon.target = moonTarget;
  moon.position.copy(moonTarget.position).addScaledVector(MOON, 260);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  sc.left = -62; sc.right = 62; sc.top = 62; sc.bottom = -62; sc.near = 150; sc.far = 380;
  sc.updateProjectionMatrix();
  moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.05;
  const aurLight = new THREE.DirectionalLight(new THREE.Color(0.25, 1.0, 0.6), 0.35);
  aurLight.position.copy(AUR_DIR).multiplyScalar(100);
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.11, 0.17, 0.28), new THREE.Color(0.05, 0.06, 0.085), 0.7);
  const warm = new THREE.PointLight(U.uWarmCol.value, 14, 18, 1.5);
  warm.position.copy(U.uWarmPos.value);
  scene.add(moon, moonTarget, aurLight, hemi, warm);
  {
    // dim night-sky IBL: dark zenith, paler horizon, the aurora's glow ahead, the moon's glow, snow below
    const PI = Math.PI;
    scene.environment = bandedEnvironment(ctx.pmrem, {
      bands: [
        { t0: 0, t1: PI * 0.3, color: new THREE.Color(0.006, 0.01, 0.024) },
        { t0: PI * 0.3, t1: PI * 0.44, color: new THREE.Color(0.012, 0.02, 0.04) },
        { t0: PI * 0.44, t1: PI * 0.5, color: new THREE.Color(0.02, 0.032, 0.056) },
        { t0: PI * 0.5, t1: PI, color: new THREE.Color(0.026, 0.032, 0.048) },
        { t0: PI * 0.3, t1: PI * 0.47, p0: PI * 1.18, pl: PI * 0.64, color: new THREE.Color(0.008, 0.05, 0.03) },
      ],
      patches: [
        { dir: MOON, radius: 0.32, color: new THREE.Color(0.1, 0.11, 0.14) },
        { dir: MOON, radius: 0.1, color: new THREE.Color(0.6, 0.65, 0.8) },
      ],
      sigma: 0.04,
    });
    scene.environmentIntensity = 1.0;
  }
  scene.fog = new THREE.FogExp2(FOG_COL.getHex(), 0.0007);

  /* ---------------------------------------------------------------- */
  /* Sky: gradient, Milky Way, moon + halo, stars, aurora              */
  /* ---------------------------------------------------------------- */
  world.add(polarSky(U));
  world.add(polarStars(U, { count: 7000 }));
  const arcPts = (az0, az1, R, n = 14, wob = 0) => Array.from({ length: n }, (_, i) => {
    const az = az0 + (az1 - az0) * (i / (n - 1));
    const r = R + Math.sin(i * 1.7 + az0) * wob;
    return [Math.sin(az) * r, -Math.cos(az) * r];
  });
  const curtains = [
    // the main arc: low over the open sea ahead, the ship silhouetted against it
    { pts: arcPts(-1.6, 1.45, 3450, 16, 120), y0: (u) => 190 + 400 * Math.pow(Math.sin(Math.PI * u), 1.2), h: (u) => 560 + 460 * Math.sin(Math.PI * u), k: 1.0, seed: 1.3 },
    // a fainter, higher arc with more of the magenta tops
    { pts: arcPts(-1.05, 1.25, 3700, 14, 160), y0: (u) => 640 + 720 * Math.sin(Math.PI * u), h: () => 1000, k: 0.6, seed: 4.1 },
    // a faint band overhead for those who look up
    { pts: [[-2900, -900], [-1500, -1300], [0, -1050], [1400, -700], [2800, -1100]], y0: () => 2300, h: () => 900, k: 0.32, seed: 7.7 },
    // behind the gate, low over the ridges
    { pts: arcPts(2.5, 3.9, 3500, 10, 80), y0: (u) => 240 + 300 * Math.sin(Math.PI * u), h: () => 760, k: 0.75, seed: 9.2 },
  ];
  world.add(auroraCurtains(U, curtains));

  /* ---------------------------------------------------------------- */
  /* Textures + materials                                              */
  /* ---------------------------------------------------------------- */
  const snowN = PT.snowNormal(3, 8);
  snowN.repeat.set(1 / 4.6, 1 / 4.6);
  const iceT = PT.iceDetail(9);
  const frostT = PT.frostTexture(13);
  U.uFrost = { value: frostT };
  const wood = PT.woodTextures(17);

  const snowMat = P(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.86, 0.97), roughness: 0.82, normalMap: snowN, normalScale: new THREE.Vector2(0.55, 0.55) }), { ice: true, sparkle: 1 });
  U.uIceT = { value: iceT };
  const iceBlockMat = P(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.42, 0.6, 0.72), roughness: 0.3, metalness: 0.0, emissive: new THREE.Color(0.0, 0.008, 0.014) }), {
    snow: 1, cut: 'above',
    extra: { key: 'blk', pars: 'uniform sampler2D uIceT;', color: /* glsl */`{
      // cracks and trapped bubbles inside the slabs, mapped on the dominant axis
      vec3 an = abs(normalize((vec4(vNormal, 0.0) * viewMatrix).xyz));
      vec2 bu = an.y > max(an.x, an.z) ? vWPos.xz : (an.x > an.z ? vWPos.zy : vWPos.xy);
      vec4 d = texture2D(uIceT, bu / 2.6);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.88, 0.95), (d.r * 0.55 + d.g * 0.3 + d.b * 0.2) * (1.0 - fSnow));
    }` },
  });
  const bergMat = P(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.4, 0.6, 0.76), roughness: 0.45, emissive: new THREE.Color(0.0, 0.006, 0.012) }), {
    snow: 1, cut: 'above',
    extra: { key: 'berg', color: /* glsl */`{
      // melt striations and blue bands in the walls, brighter snow-rimed ledges
      float az = atan(vWPos.z, vWPos.x) * 260.0;
      float st = pN2(vec2(az * 0.35, vWPos.y * 0.06)) * 0.6 + pN2(vec2(az * 1.3, vWPos.y * 0.25)) * 0.4;
      float band = smoothstep(0.62, 0.8, pN2(vec2(az * 0.05, vWPos.y * 0.4)));
      diffuseColor.rgb *= (0.7 + 0.55 * st) * (1.0 - fSnow * 0.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.32, 0.5), band * 0.5 * (1.0 - fSnow));
    }` },
  });
  const rockMat = P(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), {
    cut: 'above',
    extra: { key: 'mtn', color: /* glsl */`{
      // break up the big faces: gully streaks running down the slopes, mottled snow cover
      float n1 = pN2(vec2(vWPos.x * 0.7 + vWPos.z * 0.7, vWPos.y * 3.0) / 14.0);
      float n2 = pN2(vWPos.xz / 90.0 + vWPos.y / 120.0);
      float sn = smoothstep(0.35, 0.6, diffuseColor.g);
      diffuseColor.rgb *= 0.82 + 0.3 * n2;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.56, 0.66), smoothstep(0.55, 0.85, n1) * (1.0 - sn) * 0.3);
    }` },
  });

  /* ---------------------------------------------------------------- */
  /* Ground: snow (opens onto black ice), the ice itself               */
  /* ---------------------------------------------------------------- */
  const groundMesh = new THREE.Mesh(snowGround(ground, { radius: 1900, rings: 170, seg: 256 }), snowMat);
  groundMesh.receiveShadow = true;
  groundMesh.name = 'snow';
  world.add(groundMesh);
  {
    const g = new THREE.PlaneGeometry(240, 240, 1, 1);
    g.rotateX(-Math.PI / 2);
    const iceMat = clipShader({
      uniforms: { ...U, uDetail: { value: iceT } },
      vertexShader: /* glsl */`
        varying vec3 vW;
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          vec4 mvPosition = viewMatrix * w;
          // @clip
          gl_Position = projectionMatrix * mvPosition;
        }`,
      fragmentShader: /* glsl */`
        ${GLSL}
        uniform sampler2D uDetail;
        varying vec3 vW;
        void main(){
          float m = iceField(vW.xz);
          if (m < 0.46) discard;
          vec3 V = normalize(cameraPosition - vW);
          float dist = length(cameraPosition - vW);
          vec4 dt = texture2D(uDetail, vW.xz / 7.0);
          vec4 dt2 = texture2D(uDetail, vW.xz / 23.0 + 0.37);
          // slight undulation of the ice surface for the specular terms
          vec3 N = normalize(vec3((dt2.b - 0.5) * 0.06, 1.0, (dt.b - 0.5) * 0.06));
          float cosV = max(dot(N, V), 0.0);
          float R = 0.035 + 0.965 * pow(1.0 - cosV, 4.0);
          float milky = smoothstep(0.5, 0.85, dt2.b) * 0.22;
          float edgeFrost = smoothstep(0.62, 0.5, m);
          // lit frost features: cracks, frost flowers, bubbles, a dusting near the snow edge
          // deeper cracks and bubbles sit a few cm under the surface: parallax-shifted second sample
          vec2 deep = (vW.xz - V.xz / max(V.y, 0.08) * 0.07) / 7.0;
          vec4 dd = texture2D(uDetail, deep + 0.5);
          float feat = clamp(dt.r * 0.4 + dd.r * 0.2 + dt.g * 0.22 + dd.g * 0.1 + dt2.r * 0.08 + edgeFrost * (0.6 + 0.4 * pN2(vW.xz * 3.0)), 0.0, 1.0);
          feat *= smoothstep(70.0, 6.0, dist) * 0.85 + 0.08;
          vec3 L = uMoonDir;
          float lamb = max(L.y, 0.0) * 0.9 + 0.25;
          vec3 frostCol = vec3(0.7, 0.8, 0.95) * (uMoonCol * 2.3 * lamb * 0.2 + vec3(0.02, 0.035, 0.06) + vec3(0.008, 0.03, 0.018) * uAur);
          vec3 wl = uWarmPos - vW; float wd = length(wl); wl /= wd;
          float warmAtt = 9.0 / (1.0 + wd * wd * 0.35) * smoothstep(17.0, 6.0, wd);
          frostCol += uWarmCol * warmAtt * max(wl.y, 0.0) * 0.25;
          vec3 body = vec3(0.004, 0.009, 0.016) + vec3(0.01, 0.025, 0.035) * milky;
          // specular glints of the warm doorway light on the glossy ice
          vec3 Hw = normalize(wl + V);
          float sw = pow(max(dot(N, Hw), 0.0), 260.0) * 30.0 * warmAtt;
          vec3 col = body + uWarmCol * sw * 0.08;
          float alpha = 1.0 - R * (1.0 - milky);
          col = mix(col, frostCol, feat);
          alpha = mix(alpha, 1.0, feat);
          col = polarFog(col, vW);
          gl_FragColor = vec4(col, alpha);
        }`,
      transparent: true, depthWrite: true, fog: false,
    });
    const im = new THREE.Mesh(g, iceMat);
    im.position.y = -0.003;
    im.renderOrder = 10;
    im.name = 'black-ice';
    world.add(im);
  }

  /* ---------------------------------------------------------------- */
  /* Pressure ridges (and their reflections)                           */
  /* ---------------------------------------------------------------- */
  const blocks = ridgeBlocks(RIDGES, 7);
  {
    const bg = blockGeometry();
    const im = new THREE.InstancedMesh(bg, iceBlockMat, blocks.length);
    im.name = 'ridges';
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    blocks.forEach((b, i) => {
      e.set(b.rx, b.ry, b.rz); q.setFromEuler(e);
      s.set(b.sx, b.sy, b.sz);
      p.set(b.x, ground(b.x, b.z) * 0.55 + b.y - b.sy * 0.2, b.z);
      im.setMatrixAt(i, m4.compose(p, q, s));
    });
    im.castShadow = true; im.receiveShadow = true;
    im.computeBoundingSphere();
    world.add(im, mirrorOf(im));
    for (const rd of RIDGES) for (let i = 0; i < rd.pts.length - 1; i++) {
      // a few colliders keep walkers on this side of the rubble
      const [x0, z0] = rd.pts[i], [x1, z1] = rd.pts[i + 1];
      const L = Math.hypot(x1 - x0, z1 - z0);
      const mid = new THREE.Matrix4().compose(new THREE.Vector3((x0 + x1) / 2, 1, (z0 + z1) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(-(z1 - z0), x1 - x0), 0)), new THREE.Vector3(1, 1, 1));
      world.addBox(mid, new THREE.Vector3(L, 3, rd.width * 0.7));
    }
  }

  /* ---------------------------------------------------------------- */
  /* Icebergs + mountains on the horizon (and reflections)             */
  /* ---------------------------------------------------------------- */
  {
    const bergs = [
      [-230, -260, 0.3, true, 120, 55, 24], [-140, -310, 1.1, false, 70, 50, 58], [185, -420, -0.4, true, 90, 40, 18],
      [-45, -540, 0.2, false, 40, 30, 32], [300, -260, 0.8, false, 34, 26, 22], [-270, -150, -0.2, true, 64, 30, 15],
      [120, 270, 0.5, true, 120, 50, 22], [-210, 330, 1.4, false, 50, 40, 42], [-420, -620, 0.0, true, 160, 70, 30],
    ];
    const geos = bergs.map(([x, z, ry, tab, w, d, h], i) => {
      const g = icebergGeometry(300 + i * 7, { tabular: tab, w, d, h });
      g.rotateY(ry); g.translate(x, 0, z);
      return g;
    });
    const bm = new THREE.Mesh(mergeGeometries(geos), bergMat);
    bm.name = 'icebergs';
    world.add(bm, mirrorOf(bm));
    const profile = (az) => {
      const left = smooth(-2.2, -1.5, az) * smooth(-0.15, -0.5, az);
      const right = smooth(0.3, 0.75, az) * smooth(1.9, 1.3, az);
      const back = smooth(1.6, 2.4, Math.abs(az));
      return 0.12 + left * 1.05 + right * 0.62 + back * 0.4;
    };
    const mg = mountainRing({ seed: 77, profile, height: 470, seg: 600, rings: 40 });
    const mm = new THREE.Mesh(mg, rockMat);
    mm.name = 'mountains';
    world.add(mm, mirrorOf(mm));
  }

  /* ---------------------------------------------------------------- */
  /* The frozen ship                                                   */
  /* ---------------------------------------------------------------- */
  const shipMats = {
    hull: P(new THREE.MeshStandardMaterial({ map: wood.map, normalMap: wood.normalMap, roughness: 0.85, color: new THREE.Color(0.95, 0.93, 0.9), side: THREE.DoubleSide }), { snow: 0.8, cut: 'above' }),
    snow: P(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.86, 0.97), roughness: 0.85, normalMap: snowN }), { cut: 'above', sparkle: 0.6 }),
    spar: P(new THREE.MeshStandardMaterial({ map: wood.map, color: new THREE.Color(0.42, 0.36, 0.32), roughness: 0.8 }), { snow: 1, cut: 'above' }),
    sail: P(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.55, 0.53, 0.5), roughness: 0.95 }), { snow: 1, cut: 'above' }),
    torn: P(new THREE.MeshStandardMaterial({ map: PT.tornSailTex(5), color: new THREE.Color(0.62, 0.62, 0.64), roughness: 0.95, side: THREE.DoubleSide, alphaTest: 0.5 }), { cut: 'above', flutter: true }),
    rig: new THREE.LineBasicMaterial({ color: new THREE.Color(0.06, 0.068, 0.085), fog: true }),
    ice: P(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.6, 0.78, 0.95), roughness: 0.08, metalness: 0.0, emissive: new THREE.Color(0.01, 0.025, 0.04) }), { cut: 'above' }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 2.2, 0.9), fog: false }),
  };
  const ship = buildShip(shipMats);
  {
    const g = ship.group;
    g.position.set(SHIP.x, -SHIP.sink, SHIP.z);
    g.rotation.set(SHIP.roll, SHIP.yaw, SHIP.pitch, 'YXZ');
    world.add(g);
    g.updateMatrixWorld(true);
    // mirrored twin: same parts under a y-flipped parent
    const mg = new THREE.Group();
    mg.scale.set(1, -1, 1);
    const inner = new THREE.Group();
    inner.position.copy(g.position); inner.quaternion.copy(g.quaternion);
    mg.add(inner);
    for (const p of ship.parts) {
      if (p.material === shipMats.lamp || p.material === shipMats.rig) {
        const c = p.isLineSegments ? new THREE.LineSegments(p.geometry, p.material) : new THREE.Mesh(p.geometry, p.material);
        inner.add(c);
      } else inner.add(mirrorOf(p, false));
    }
    world.add(mg);
    // collider: the hull as an oriented box
    const cm = new THREE.Matrix4().compose(new THREE.Vector3(SHIP.x, 2, SHIP.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, SHIP.yaw, 0)), new THREE.Vector3(1, 1, 1));
    world.addBox(cm, new THREE.Vector3(31, 6, 8.4));
    // warm lamp light spilling from the deckhouse
    const lampW = ship.lampLocal.clone().applyMatrix4(g.matrixWorld);
    const lampLight = new THREE.PointLight(new THREE.Color(1.0, 0.55, 0.25), 2.5, 11, 1.6);
    lampLight.position.copy(lampW);
    world.add(lampLight);
    // snow banked up under the raised bow and stern, so the hull sits in the pack instead of on it
    const md = [];
    const mound = (lx, lz, rx, ry, rz) => {
      const d = new THREE.SphereGeometry(1, 22, 9, 0, TAU, 0, Math.PI / 2);
      const p = d.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setY(i, y * (1 + 0.25 * sx.noise2(p.getX(i) * 2.1 + lx, p.getZ(i) * 2.1))); }
      d.scale(rx, ry, rz); d.rotateY(SHIP.yaw);
      const [wx, wz] = shipW(lx, lz);
      d.translate(wx, -0.05, wz);
      md.push(d);
    };
    mound(15.6, 0.2, 3.6, 1.55, 3.0); mound(13.5, 2.6, 3.0, 0.9, 2.4); mound(-15.4, 0.4, 3.0, 1.45, 4.0); mound(-12.5, 3.4, 3.4, 0.8, 2.0);
    const mg2 = mergeGeometries(md); mg2.computeVertexNormals();
    const mm2 = new THREE.Mesh(mg2, shipMats.snow);
    mm2.receiveShadow = true; mm2.castShadow = true;
    mm2.name = 'ship-drifts';
    world.add(mm2, mirrorOf(mm2));
    ship.hullW = new THREE.Vector3(SHIP.x, 1.5, SHIP.z);
    ship.rigW = new THREE.Vector3(SHIP.x, 14, SHIP.z);
  }

  /* ---------------------------------------------------------------- */
  /* The gate, frosted and iced                                        */
  /* ---------------------------------------------------------------- */
  const gateIce = P(new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.2, 0.27, 0.34), roughness: 0.34, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.42, emissive: new THREE.Color(0.0, 0.006, 0.012) }), { frost: 0.5, snow: 0.9 });
  const gateTrim = P(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.78, 0.62, 0.4), metalness: 1, roughness: 0.32 }), { frost: 0.55 });
  const gateDoor = P(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.17, 0.2, 0.24), metalness: 0.5, roughness: 0.7 }), { frost: 0.45 });
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label, frameMat: gateIce, trimMat: gateTrim, doorMat: gateDoor });
  {
    // snow cap, drifts at the foot, icicles along the header and the lintel
    const parts = [];
    const cap = new THREE.SphereGeometry(1, 20, 8, 0, TAU, 0, Math.PI / 2);
    cap.scale(1.18, 0.16, 0.24); cap.translate(0, 2.9, -0.17);
    parts.push(cap);
    const drift = (x, z, sx2, sy, sz, ry = 0) => { const d = new THREE.SphereGeometry(1, 16, 8, 0, TAU, 0, Math.PI / 2); d.scale(sx2, sy, sz); d.rotateY(ry); d.translate(x, -0.02, z); parts.push(d); };
    drift(-1.15, -0.25, 0.75, 0.32, 0.55, 0.3); drift(1.2, -0.2, 0.9, 0.42, 0.6, -0.2); drift(0.9, 0.35, 1.2, 0.55, 0.7, 0.4); drift(-1.0, 0.4, 1.0, 0.4, 0.6);
    const sg = mergeGeometries(parts);
    const sp = sg.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      // wind-carved, lumpy drifts instead of clean domes
      const x = sp.getX(i), y = sp.getY(i), z = sp.getZ(i);
      if (y < 2.5) {
        const lump = sx.noise2(x * 1.7 + 3, z * 1.7) * 0.5 + sx.noise2(x * 4.1, z * 4.1 + 7) * 0.25;
        sp.setY(i, y * (1 + lump * 0.55) + (y > 0.05 ? sx.noise2(x * 9, z * 9) * 0.02 : 0));
        sp.setX(i, x + sx.noise2(z * 2.3, y * 3 + 1) * 0.08 * (y > 0.05 ? 1 : 0));
      } else sp.setY(i, y + sx.noise2(x * 3, z * 3) * 0.03 * (y > 2.92 ? 1 : 0));
    }
    sg.computeVertexNormals();
    const sm = new THREE.Mesh(sg, shipMats.snow);
    sm.castShadow = true; sm.receiveShadow = true;
    world.add(sm);
    const cone = new THREE.ConeGeometry(1, 1, 6, 1); cone.rotateX(Math.PI); cone.translate(0, -0.5, 0);
    const irnd = mulberry32(31);
    const ic = [];
    for (let x = -1.1; x <= 1.1; x += 0.07) { if (irnd() < 0.3) continue; const mid = Math.abs(x) < 0.5 ? 0.35 : 1; ic.push([x, 2.86, -0.36, (0.06 + Math.pow(irnd(), 2) * 0.32) * mid, 0.012 + irnd() * 0.012]); }
    for (let x = -0.5; x <= 0.5; x += 0.06) { if (irnd() < 0.35) continue; ic.push([x, 2.1, -0.36, 0.04 + Math.pow(irnd(), 2.5) * 0.22, 0.008 + irnd() * 0.01]); }
    for (let x = -1.1; x <= 1.1; x += 0.09) { if (irnd() < 0.4) continue; ic.push([x, 2.86, 0.02, 0.05 + Math.pow(irnd(), 2) * 0.25, 0.012 + irnd() * 0.01]); }
    const im = new THREE.InstancedMesh(cone, shipMats.ice, ic.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    ic.forEach(([x, y, z, l, r], i) => { p.set(x, y, z); s.set(r, l, r); im.setMatrixAt(i, m4.compose(p, q, s)); });
    im.name = 'gate-icicles';
    world.add(im);
  }

  /* ---------------------------------------------------------------- */
  /* Doorway to the Infinite Library: a warm glow on the ice           */
  /* ---------------------------------------------------------------- */
  {
    const len = Math.hypot(DOOR.x, DOOR.z);
    const ang = Math.atan2(DOOR.x / len, DOOR.z / len);
    world.links = [{
      to: '21',
      anchor: new THREE.Matrix4().makeRotationY(ang).setPosition(DOOR.x, 0, DOOR.z),
      style: { frameMat: gateIce, trimMat: gateTrim },
    }];
    // a soft pool of warm light thrown onto the snow in front of the opening
    const pool = clipShader({
      uniforms: { ...U },
      vertexShader: /* glsl */`
        varying vec2 vUv; varying vec3 vW;
        void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w;
          // @clip
          gl_Position = projectionMatrix * mvPosition; }`,
      fragmentShader: /* glsl */`
        uniform vec3 uWarmCol; uniform float uTime;
        varying vec2 vUv; varying vec3 vW;
        void main(){
          vec2 c = vUv - vec2(0.5, 0.62);
          float a = exp(-dot(c * vec2(1.6, 1.0), c * vec2(1.6, 1.0)) * 9.0);
          a *= 0.92 + 0.08 * sin(uTime * 7.0 + sin(uTime * 3.1) * 2.0);
          gl_FragColor = vec4(uWarmCol * a * 0.34, 1.0);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const pg = new THREE.PlaneGeometry(7, 9);
    pg.rotateX(-Math.PI / 2);
    const pm = new THREE.Mesh(pg, pool);
    pm.position.set(DOOR.x, 0.03, DOOR.z);
    pm.rotation.y = ang + Math.PI;
    pm.renderOrder = 11;
    world.add(pm);
  }

  /* ---------------------------------------------------------------- */
  /* Blowing spindrift + diamond dust                                  */
  /* ---------------------------------------------------------------- */
  const drift = spindrift(U, { count: 5200 });
  const dust = diamondDust(U, { count: 2200 });
  drift.renderOrder = 12; dust.renderOrder = 13;
  world.add(drift, dust);

  /* ---------------------------------------------------------------- */
  /* Animation                                                         */
  /* ---------------------------------------------------------------- */
  world.userData.aurora = 1;
  world.onUpdate((dt, t) => {
    U.uTime.value = t;
    // aurora activity: slow breathing plus occasional surges
    const surge = Math.pow(Math.max(0, Math.sin(t * 0.021 + 1.1) * Math.sin(t * 0.0137 + 0.4)), 2.0) * 0.9;
    const a = 0.82 + 0.16 * Math.sin(t * 0.07) + 0.08 * Math.sin(t * 0.23 + 1.7) + surge;
    U.uAur.value = a;
    world.userData.aurora = a;
    aurLight.intensity = 0.28 * a;
    const g = world.userData.gust || 0;
    U.uWind.value += ((0.35 + g * 0.9) - U.uWind.value) * Math.min(1, dt * 0.8);
  });

  ctx.audio.registerWorld(world, {
    reverb: { seconds: 3.6, decay: 2.6, wet: 0.2, tone: 5200 },
    setup: (audio, bus) => polarSoundscape(audio, bus, world, {
      ship: { hull: ship.hullW, rig: ship.rigW },
      door: new THREE.Vector3(DOOR.x, 1.2, DOOR.z),
      ridges: RIDGES.map((r) => r.pts[Math.floor(r.pts.length / 2)]),
      aurora: U.uAur,
    }),
  });
  world.userData.buildMs = performance.now() - T0;
  return world;
}
