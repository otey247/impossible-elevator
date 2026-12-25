import * as THREE from 'three';

/**
 * Bounced light for interiors.
 *
 * A room's indirect light is baked once, offline (`node scripts/bake/gi.mjs <floor>`), into a coarse
 * 3D grid of L2 spherical harmonics and shipped as a small file. Every lit material in the room then
 * reads the light that really arrives where it stands: under a table is dark, a wall beside a red
 * carpet is a little red, a book deep in a shelf sees less than its spine.
 *
 * The same grid keeps reflections honest. The environment map is captured in the middle of the room;
 * each surface scales it by how bright its own corner is, and bends it to the walls of the room.
 *
 * A floor describes its grid with `spec`:
 *   { min, max, res }   corners (metres) and probe counts [x, y, z]
 *   repeat              storeys repeat for ever, and the grid covers one of them (min.y to max.y)
 *   from, room          where the environment map is captured, and the walls [min, max] it shows (by default the
 *                       grid's own bounds and half a metre more): reflections then line up with the room
 */
export class LightGrid extends THREE.Object3D {
  constructor(spec, bytes = null) {
    super();
    this.isLightProbeGrid = true; // what three's renderer looks for
    this.name = 'light-grid';
    this.spec = spec;
    this.boundingBox = new THREE.Box3(new THREE.Vector3(...spec.min), new THREE.Vector3(...spec.max));
    // three hands these three numbers to every shader; their fractions carry what else the shader needs to know
    this.resolution = new THREE.Vector3(...spec.res);
    if (spec.repeat) this.resolution.x += 0.5;
    this.level = 1;
    this.texture = null;
    if (bytes) this.setData(new Uint16Array(bytes));
  }

  /** Brightness of the bounced light, 0 to 7: follows lamps that flicker or fade. */
  set level(k) { this.resolution.y = this.spec.res[1] + Math.min(Math.max(k, 0), 7) / 8; }

  /** `half`: 27 half floats a probe (9 coefficients, rgb), x fastest, then y, then z. */
  setData(half) {
    const [nx, ny, nz] = this.spec.res, layers = nz + 2, out = new Uint16Array(nx * ny * layers * 7 * 4);
    for (let t = 0; t < 7; t++) for (let l = 0; l < layers; l++) {
      const z = Math.min(Math.max(l - 1, 0), nz - 1); // a spare layer at each end keeps the filter inside
      for (let i = 0; i < nx * ny; i++) for (let c = 0; c < 4; c++) {
        const k = t * 4 + c;
        if (k < 27) out[((t * layers + l) * nx * ny + i) * 4 + c] = half[(z * nx * ny + i) * 27 + k];
      }
    }
    // the last channel is spare: its first texels tell the shader about the environment map (see gridNote)
    if (this.spec.from) {
      const { min, max, from, room = [min.map((v) => v - 0.5), max.map((v) => v + 0.5)] } = this.spec;
      [1, ...from, ...room[0], ...room[1]].forEach((v, i) => { out[(6 * layers * nx * ny + i) * 4 + 3] = THREE.DataUtils.toHalfFloat(v); });
    }
    this.texture?.dispose();
    const tex = new THREE.Data3DTexture(out, nx, ny, layers * 7);
    tex.format = THREE.RGBAFormat; tex.type = THREE.HalfFloatType;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.texture = tex;
  }

  getProbePosition(ix, iy, iz, target) {
    const { min, max } = this.boundingBox, [nx, ny, nz] = this.spec.res;
    return target.set(
      min.x + (max.x - min.x) * ix / (nx - 1), min.y + (max.y - min.y) * iy / (ny - 1), min.z + (max.z - min.z) * iz / (nz - 1));
  }
}

const GRID = /* glsl */`
#if defined(USE_LIGHT_PROBES_GRID) && !defined(LIGHT_GRID)
#define LIGHT_GRID
uniform highp sampler3D probesSH;
uniform vec3 probesMin, probesMax, probesResolution;
vec3 gridC[9]; // light arriving at this fragment

vec3 gridIrradiance(vec3 n) {
  vec3 e = gridC[0] * 0.886227 + 2.0 * 0.511664 * (gridC[1] * n.y + gridC[2] * n.z + gridC[3] * n.x)
    + 2.0 * 0.429043 * (gridC[4] * n.x * n.y + gridC[5] * n.y * n.z + gridC[7] * n.x * n.z)
    + gridC[6] * (0.743125 * n.z * n.z - 0.247708) + gridC[8] * 0.429043 * (n.x * n.x - n.y * n.y);
  return max(e, vec3(0.0)) * fract(probesResolution.y) * 8.0;
}

vec3 getLightProbeGridIrradiance(vec3 p, vec3 n) {
  vec3 res = floor(probesResolution), range = probesMax - probesMin;
  vec3 uvw = (p + n * 0.5 * range / (res - 1.0) - probesMin) / range;
  if (fract(probesResolution.x) > 0.4) uvw.y = fract(uvw.y);
  uvw = clamp(uvw, 0.0, 1.0) * (res - 1.0) / res + 0.5 / res;
  float pad = res.z + 2.0, depth = 7.0 * pad, z = uvw.z * res.z + 1.0;
  vec4 s0 = texture(probesSH, vec3(uvw.xy, z / depth)), s1 = texture(probesSH, vec3(uvw.xy, (z + pad) / depth));
  vec4 s2 = texture(probesSH, vec3(uvw.xy, (z + 2.0 * pad) / depth)), s3 = texture(probesSH, vec3(uvw.xy, (z + 3.0 * pad) / depth));
  vec4 s4 = texture(probesSH, vec3(uvw.xy, (z + 4.0 * pad) / depth)), s5 = texture(probesSH, vec3(uvw.xy, (z + 5.0 * pad) / depth));
  vec4 s6 = texture(probesSH, vec3(uvw.xy, (z + 6.0 * pad) / depth));
  gridC[0] = s0.xyz; gridC[1] = vec3(s0.w, s1.xy); gridC[2] = vec3(s1.zw, s2.x); gridC[3] = s2.yzw;
  gridC[4] = s3.xyz; gridC[5] = vec3(s3.w, s4.xy); gridC[6] = vec3(s4.zw, s5.x); gridC[7] = s5.yzw; gridC[8] = s6.xyz;
  return gridIrradiance(n);
}

float gridNote(int i) { int nx = int(probesResolution.x); return texelFetch(probesSH, ivec3(i % nx, i / nx, 6 * (int(probesResolution.z) + 2)), 0).w; }
vec3 gridNote3(int i) { return vec3(gridNote(i), gridNote(i + 1), gridNote(i + 2)); }

/** A reflection leaving p toward r meets the room's walls: the direction to that spot from where the map was captured. */
vec3 gridParallax(vec3 p, vec3 r) {
  if (gridNote(0) < 0.5) return r;
  vec3 lo = gridNote3(4), hi = gridNote3(7);
  if (fract(probesResolution.x) > 0.4) p.y = lo.y + mod(p.y - lo.y, probesMax.y - probesMin.y);
  if (any(lessThan(p, lo)) || any(greaterThan(p, hi))) return r;
  vec3 t = max((hi - p) / r, (lo - p) / r);
  return p + r * min(t.x, min(t.y, t.z)) - gridNote3(1);
}
#endif
`;

/** Teach three's materials to read a LightGrid. Call once, before any material compiles. */
export function installLightGrid() {
  const C = THREE.ShaderChunk;
  const edit = (chunk, from, to) => {
    if (!C[chunk].includes(from)) throw new Error(`gi: three's ${chunk} has changed`);
    C[chunk] = C[chunk].replaceAll(from, to);
  };
  C.lightprobes_pars_fragment = GRID;
  C.envmap_physical_pars_fragment = GRID + C.envmap_physical_pars_fragment;
  edit('envmap_physical_pars_fragment', 'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );', /* glsl */`
    reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
    #if defined( LIGHT_GRID ) && defined( STANDARD )
      reflectVec = normalize( gridParallax( ( ( vec4( - vViewPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz, reflectVec ) );
    #endif`);
  // the grid replaces the diffuse half of the environment, and dims or lifts its reflections to suit the spot
  edit('lights_fragment_maps', 'iblIrradiance += getIBLIrradiance( geometryNormal );', /* glsl */`
    #ifndef LIGHT_GRID
      iblIrradiance += getIBLIrradiance( geometryNormal );
    #endif`);
  edit('lights_fragment_maps', 'radiance += iblRadiance;', /* glsl */`
    #if defined( LIGHT_GRID ) && defined( ENVMAP_TYPE_CUBE_UV )
      vec3 gridR = reflect( - geometryViewDir, geometryNormal );
      const vec3 gridLum = vec3( 0.2126, 0.7152, 0.0722 );
      float gridHere = dot( gridIrradiance( transformDirectionByInverseViewMatrix( gridR, viewMatrix ) ), gridLum );
      float gridThere = dot( getIBLIrradiance( gridR ), gridLum ) / max( envMapIntensity, 1e-4 );
      float gridScale = clamp( gridHere / max( gridThere, 1e-4 ), 0.0, 2.0 );
      iblRadiance *= gridScale;
    #endif
    radiance += iblRadiance;`);
  edit('lights_fragment_maps', 'clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );', /* glsl */`
    vec3 coatRadiance = getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
    #if defined( LIGHT_GRID ) && defined( ENVMAP_TYPE_CUBE_UV )
      coatRadiance *= gridScale;
    #endif
    clearcoatRadiance += coatRadiance;`);
}

/**
 * The room as its own environment map: what polished brass and marble in it reflect.
 * `hide` is a list of things left out (halos, dust, sprites that would smear).
 */
export function captureEnvironment(renderer, pmrem, scene, from, { size = 256, near = 0.05, far = 200, hide = [], sigma = 0 } = {}) {
  const shown = hide.filter((o) => o.visible);
  shown.forEach((o) => { o.visible = false; });
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
  const cam = new THREE.CubeCamera(near, far, rt);
  cam.position.set(...from);
  const auto = scene.matrixWorldAutoUpdate, clear = renderer.autoClear;
  scene.updateMatrixWorld(true);
  scene.matrixWorldAutoUpdate = false;
  renderer.autoClear = true;
  renderer.shadowMap.needsUpdate = true;
  cam.update(renderer, scene);
  const env = pmrem.fromCubemap(rt.texture).texture;
  renderer.autoClear = clear;
  scene.matrixWorldAutoUpdate = auto;
  shown.forEach((o) => { o.visible = true; });
  rt.dispose();
  return env;
}
