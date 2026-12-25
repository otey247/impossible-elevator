import * as THREE from 'three';
import { MOON, WIND, DOOR, FIELD, SHIP } from './layout.js';

/*
 * Light, air and material plumbing shared by everything on the fjord.
 *
 * Three lights make the scene: the moon (cool white, low, casting shadows), the open sky (deep
 * blue) and the aurora (green, breathing with the curtains). The path-traced mattes were rendered
 * once per light, so the same three colours below drive them and the live materials alike.
 */
export const MOON_COL = new THREE.Color(0.80, 0.89, 1.0).multiplyScalar(2.15);
export const SKY_COL = new THREE.Color(0.019, 0.040, 0.084);
export const AUR_COL = new THREE.Color(0.010, 0.056, 0.038);
export const LAMP_COL = new THREE.Color(1.0, 0.50, 0.18);

/** Image-based light from a few glowing bands of sky (polar angle t0..t1 from straight up) and a cap around the moon. */
function skyEnvironment(pmrem, bands, cap) {
  const scene = new THREE.Scene();
  // the lift's own environment is lit by one point light; a dark one here reuses its compiled program
  scene.add(new THREE.PointLight(0xffffff, 0));
  const add = (geo, color) => {
    geo.scale(-1, 1, 1);   // seen from inside
    scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x000000, emissive: color })));
    return geo;
  };
  bands.forEach((b, i) => add(new THREE.SphereGeometry(100 - i * 0.5, 32, Math.max(2, Math.ceil((b.t1 - b.t0) * 8)), b.p0 ?? 0, b.pl ?? Math.PI * 2, b.t0, b.t1 - b.t0), b.color));
  add(new THREE.SphereGeometry(80, 20, 3, 0, Math.PI * 2, 0, cap.radius), cap.color)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), cap.dir));
  const { texture } = pmrem.fromScene(scene, 0.05, 0.1, 500);
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return texture;
}

export function createEnv(ctx, assets) {
  const U = {
    uTime: { value: 0 },
    uAur: { value: 1 },                                   // how strong the aurora is right now
    uWind: { value: 0.3 },
    uWindDir: { value: new THREE.Vector3(...WIND).normalize() },
    uMoonDir: { value: new THREE.Vector3(...MOON) },
    uMoonCol: { value: MOON_COL },
    uSkyCol: { value: SKY_COL },
    uAurCol: { value: AUR_COL },
    uLampCol: { value: LAMP_COL.clone().multiplyScalar(6.5) }, // brightness of the baked lantern light
    uDoorPos: { value: new THREE.Vector3(DOOR.x - 0.6, 1.4, DOOR.z + 1.0) },
    uDoorCol: { value: new THREE.Color(1.0, 0.56, 0.26) },
    uFieldT: { value: assets.field.tex },
    uField: { value: new THREE.Vector4(FIELD.x, FIELD.z, FIELD.size, FIELD.n) },
    uSnowT: { value: assets.snow },
    uIceT: { value: assets.ice },
    uWoodT: { value: assets.wood },
    uLampK: { value: 1 },                                 // her lanterns, turned up
    uLampA: { value: new THREE.Vector3(0, -99, 0) }, uLampB: { value: new THREE.Vector3(0, -99, 0) }, // where they are: over the stern, on deck
    uAway: { value: 0 },                                  // 0 she lies in her berth .. 1 she is under sail
    uBreak: { value: 0 },                                 // how far the ice round the berth is broken up
    uHull: { value: new THREE.Vector4() },                // her place in the air, and the height of her keel
    uHead: { value: new THREE.Vector2(1, 0) },            // the way she points
    uShine: { value: 0 },                                 // light of the aurora she carries
    uBow: { value: new THREE.Vector4(0, 1, 0, 0) },       // where in the sky she is seen, and how far she parts the curtains there
    uAurA: { value: null }, uAurB: { value: null }, uAurMix: { value: 0 },
  };

  const GLSL = /* glsl */`
    uniform float uTime, uAur, uWind, uAurMix, uLampK, uAway, uBreak, uShine;
    uniform vec3 uMoonDir, uMoonCol, uSkyCol, uAurCol, uLampCol, uWindDir, uDoorPos, uDoorCol;
    uniform vec4 uField, uHull, uBow;
    uniform vec3 uLampA, uLampB; uniform vec2 uHead;
    uniform sampler2D uFieldT, uSnowT, uIceT, uAurA, uAurB;
    float pHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float pH2(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float pN2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(pH2(i), pH2(i + vec2(1, 0)), f.x), mix(pH2(i + vec2(0, 1)), pH2(i + vec2(1, 1)), f.x), f.y); }
    // the aurora is painted once into a picture of the whole sky (see aurora.js); below the horizon is its reflection
    vec2 auroraUv(vec3 d){ float r = 1.0 - asin(clamp(abs(d.y), 0.0, 1.0)) / 1.5707963; return normalize(d.xz + vec2(1e-5, 0.0)) * r * 0.492 + 0.5; }
    vec3 aurora(vec3 d, float lod){ vec2 uv = auroraUv(d); vec3 c = mix(textureLod(uAurA, uv, lod).rgb, textureLod(uAurB, uv, lod).rgb, uAurMix); return c * c * 3.0; }
    vec4 fieldAt(vec2 xz){ return texture2D(uFieldT, ((xz - uField.xy) / uField.z + 0.5) * ((uField.w - 1.0) / uField.w) + 0.5 / uField.w); }
    bool onField(vec2 xz){ vec2 a = abs(xz - uField.xy); return max(a.x, a.y) < uField.z * 0.5; }
    // her berth: distance to the edge of the open water under her hull, which widens with ragged edges when she breaks out
    float berth(vec2 xz){
      vec2 d = xz - vec2(${SHIP.x.toFixed(1)}, ${SHIP.z.toFixed(1)}), q = vec2(d.x * ${Math.cos(SHIP.yaw).toFixed(5)} - d.y * ${Math.sin(SHIP.yaw).toFixed(5)}, d.x * ${Math.sin(SHIP.yaw).toFixed(5)} + d.y * ${Math.cos(SHIP.yaw).toFixed(5)});
      if (abs(q.x) > 24.0 || abs(q.y) > 13.0) return 9.0;
      float a = abs(q.x) / (q.x > 0.0 ? 16.6 : 15.2), w = q.x > 0.0 ? 3.7 * pow(max(1.0 - pow(min(a, 1.0), 2.4), 0.0), 0.72) : 3.7 * (1.0 - 0.5 * smoothstep(0.45, 1.0, a));
      float e = max(abs(q.y) - w, (a - 1.0) * 12.0) + 0.3;
      return uBreak > 0.0 ? e - uBreak * (0.4 + 2.6 * pN2(xz * 0.42) * pN2(xz * 0.42 + 9.0) + 0.9 * pN2(xz * 1.6) + 0.25 * pN2(xz * 6.0)) : e;
    }
    // how much snow lies here: below zero the ice is bare. Fine noise frays the edge.
    float snowDepth(vec2 xz){
      if (!onField(xz)) return 0.15;
      float hole = berth(xz); if (hole < 0.0) return max(hole, -0.2);
      float h = (fieldAt(xz).a - 0.5) * 0.4;
      vec2 w = vec2(dot(xz, uWindDir.xz), dot(xz, vec2(-uWindDir.z, uWindDir.x)));
      return h + ((pN2(w * vec2(0.9, 3.4)) - 0.5) * 0.034 + (pN2(w * vec2(3.0, 11.0)) - 0.5) * 0.016) * smoothstep(0.09, 0.0, abs(h));
    }
    // air: thin haze that glows toward the moon and takes the colour of the aurora behind it
    vec3 airGlow(vec3 rd){
      vec3 f = normalize(vec3(rd.x, abs(rd.y) * 0.5 + 0.10, rd.z));
      float c = max(dot(normalize(vec3(rd.x, abs(rd.y), rd.z)), uMoonDir), 0.0);
      return uSkyCol * 0.95 + aurora(f, 7.0) * 0.13 + uAurCol * uAur * 0.10 + uMoonCol * vec3(0.62, 0.80, 1.0) * (0.008 * pow(c, 5.0) + 0.020 * pow(c, 40.0));
    }
    vec3 polarAir(vec3 col, vec3 wp){
      vec3 d = wp - cameraPosition; float dist = length(d); d /= dist;
      float y = max(abs(wp.y), 0.0);
      float f = 1.0 - exp(-dist * (0.000050 + 0.00020 * exp(-y * 0.010) + 0.00016 * exp(-y * 0.045)));
      return mix(col, airGlow(d), f);
    }
    vec3 toWorld(vec3 v){ return normalize((vec4(v, 0.0) * viewMatrix).xyz); }
    vec3 toView(vec3 w){ return normalize((viewMatrix * vec4(w, 0.0)).xyz); }
  `;

  // crystals in the snow, each a tiny mirror: they flare when moon, lantern or aurora lines up with the eye
  const GLINT = /* glsl */`
    vec3 glintAt(vec3 P, vec3 V, float cs, float vis){
      vec2 q = P.xz / cs, cell = floor(q);
      float r1 = pH2(cell), r2 = pH2(cell + 17.3), r3 = pH2(cell + 41.1);
      if (r3 < 0.72) return vec3(0.0);
      float grain = smoothstep(0.30, 0.08, length(fract(q) - 0.25 - 0.5 * vec2(r2, r1)));
      vec3 fn = normalize(vec3((r1 - 0.5) * 1.5, 1.0, (r2 - 0.5) * 1.5));
      float g = pow(max(dot(fn, normalize(uMoonDir + V)), 0.0), 900.0) * vis;
      vec3 wl = uDoorPos - P; float wd = length(wl);
      float gw = pow(max(dot(fn, normalize(wl / wd + V)), 0.0), 700.0) * smoothstep(18.0, 3.0, wd);
      float ga = pow(max(dot(fn, normalize(vec3(-0.15, 0.5, -0.85) + V)), 0.0), 700.0) * step(0.93, r3);
      return (uMoonCol * g * 5.0 + vec3(0.25, 1.0, 0.6) * ga * 1.4 * uAur + uDoorCol * gw * 7.0) * grain;
    }
    vec3 glitter(vec3 P, float vis){
      vec3 V = cameraPosition - P; float dist = length(V); V /= dist;
      float lod = log2(max(dist, 1.2) / 1.2), l0 = floor(lod), cs = 0.007 * exp2(l0);
      return mix(glintAt(P, V, cs, vis), glintAt(P, V, cs * 2.0, vis), lod - l0) * smoothstep(70.0, 5.0, dist);
    }
  `;

  /**
   * Patch a standard material: fragment hooks run in world space. `vWPos` is the world position.
   *   side: 'above' | 'below'   keep only the real thing, or only its reflection under the ice
   *   attrs, vertex: extra attribute/varying declarations and code after `transformed` is final
   *   pars, cut, surface, normal, light, final: GLSL inserted at that stage
   *     surface: diffuseColor, roughnessFactor, metalnessFactor    normal: `normal` (view space)
   *     move: `transformed`, before anything reads it          light: after lighting, reflectedLight.*                    final: outgoingLight
   *   moon: expression multiplying direct moonlight                uniforms
   */
  const patch = (mat, o = {}) => {
    mat.customProgramCacheKey = () => `polar|${o.key || ''}|${o.side || ''}`;
    mat.userData.polar = o;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, o.uniforms || {});
      const V = (at, code) => { sh.vertexShader = sh.vertexShader.replace(at, `${at}\n${code}`); };
      const F = (at, code) => { if (code) sh.fragmentShader = sh.fragmentShader.replace(at, `${at}\n${code}`); };
      V('#include <common>', `varying vec3 vWPos;\nuniform float uTime, uWind;\n${o.attrs || ''}`);
      if (o.move) V('#include <begin_vertex>', o.move);
      V('#include <fog_vertex>', `{ vec4 wp_ = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wp_ = instanceMatrix * wp_;
        #endif
        vWPos = (modelMatrix * wp_).xyz; } ${o.vertex || ''}`);
      F('#include <common>', `varying vec3 vWPos;\n${GLSL}\n${o.glint ? GLINT : ''}\nfloat fMoon = 1.0;\n${o.pars || ''}`);
      F('#include <clipping_planes_fragment>', `${o.pars && o.pars.includes('litAt') ? 'litAt = vWPos;' : ''}
${o.side === 'below' ? 'if (vWPos.y > 0.0) discard;' : o.side === 'above' ? 'if (vWPos.y < -0.03) discard;' : ''}\n${o.cut || ''}`);
      F('#include <metalnessmap_fragment>', o.surface);
      F('#include <normal_fragment_maps>', o.normal);
      F('#include <aomap_fragment>', o.light);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <opaque_fragment>', `${o.final || ''}\n#include <opaque_fragment>`)
        .replace('#include <fog_fragment>', o.far === false ? '' : 'gl_FragColor.rgb = polarAir(gl_FragColor.rgb, vWPos);')
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap', 'directLight.color *= fMoon * ( ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap').replace('vDirectionalShadowCoord[ i ] ) : 1.0;', 'vDirectionalShadowCoord[ i ] ) : 1.0 );'));
    };
    mat.needsUpdate = true;
    return mat;
  };

  /** The same mesh seen in the ice: geometry shared, turned upside down, drawn only below the surface. */
  const twins = new Map();
  const reflect = (mesh) => {
    let mm = twins.get(mesh.material);
    if (!mm) {
      mm = mesh.material.clone();
      if (mesh.material.userData.polar) patch(mm, { ...mesh.material.userData.polar, side: 'below', glint: false, key: `${mesh.material.userData.polar.key}r` });
      twins.set(mesh.material, mm);
    }
    const m = mesh.isInstancedMesh ? new THREE.InstancedMesh(mesh.geometry, mm, mesh.count) : new THREE.Mesh(mesh.geometry, mm);
    if (mesh.isInstancedMesh) { m.instanceMatrix = mesh.instanceMatrix; m.instanceColor = mesh.instanceColor; m.boundingSphere = mesh.boundingSphere; }
    mesh.updateWorldMatrix(true, false);
    m.matrixAutoUpdate = false; m.matrix.copy(mesh.matrixWorld); m.visible = mesh.visible;
    const g = new THREE.Group(); g.scale.set(1, -1, 1); g.add(m); g.name = `${mesh.name}-reflection`;
    mesh.userData.twin = m;
    return g;
  };

  /** Move a mesh with a matrix of its own, and whatever mirrors it. */
  const place = (mesh, matrix) => {
    mesh.matrix.copy(matrix); mesh.matrixWorldNeedsUpdate = true;
    const t = mesh.userData.twin; if (t) { t.matrix.copy(matrix); t.matrixWorldNeedsUpdate = true; t.visible = mesh.visible; }
  };

  /* ---------- lights ---------- */
  const lights = new THREE.Group();
  const moon = new THREE.DirectionalLight(new THREE.Color().copy(MOON_COL), 1);
  moon.castShadow = true;
  moon.target.position.set(-6, 0, -42);
  moon.position.copy(moon.target.position).addScaledVector(U.uMoonDir.value, 260);
  // the moon is low, so the walkable field is a thin band seen from up there: a wide, short map is sharp
  moon.shadow.mapSize.set(ctx.quality === 'high' ? 3072 : 2048, ctx.quality === 'high' ? 1024 : 768);
  Object.assign(moon.shadow.camera, { left: -74, right: 70, top: 34, bottom: -20, near: 90, far: 420 }).updateProjectionMatrix();
  moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.05; moon.shadow.radius = 1.6;
  const door = new THREE.PointLight(U.uDoorCol.value, 9, 20, 1.7);
  door.position.copy(U.uDoorPos.value);
  lights.add(moon, moon.target, door);
  const PI = Math.PI, c = (sky, aur) => SKY_COL.clone().multiplyScalar(sky).add(AUR_COL.clone().multiplyScalar(aur));
  const environment = skyEnvironment(ctx.pmrem, [
    { t0: 0, t1: PI * 0.22, color: c(0.85, 0.15) },
    { t0: PI * 0.22, t1: PI * 0.38, color: c(1.0, 0.15) },
    { t0: PI * 0.38, t1: PI * 0.5, color: c(1.35, 0.2) },
    { t0: PI * 0.5, t1: PI, color: c(0.9, 0.5).add(new THREE.Color(0.02, 0.024, 0.03)) },
    { t0: PI * 0.24, t1: PI * 0.46, p0: PI * 1.1, pl: PI * 0.8, color: c(1.0, 0.6) },
  ], { dir: U.uMoonDir.value, radius: 0.3, color: new THREE.Color(0.07, 0.085, 0.11) });
  return { quality: ctx.quality, U, GLSL, GLINT, patch, reflect, place, lights, moon, door, environment };
}
