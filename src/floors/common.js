import * as THREE from 'three';

/**
 * Shared helpers for floor environments.
 *
 * IMPORTANT for custom ShaderMaterials: portal rendering uses a global clipping plane,
 * so every ShaderMaterial must set `clipping: true` and include the clipping chunks:
 *   vertex:   #include <clipping_planes_pars_vertex>   (top)
 *             vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
 *             #include <clipping_planes_vertex>         (after mvPosition is computed)
 *   fragment: #include <clipping_planes_pars_fragment> (top)
 *             #include <clipping_planes_fragment>      (first line of main)
 * Use `clipShader()` below to get these wired automatically.
 */

export const CLIP_VERT_PARS = '#include <clipping_planes_pars_vertex>';
export const CLIP_VERT = '#include <clipping_planes_vertex>';
export const CLIP_FRAG_PARS = '#include <clipping_planes_pars_fragment>';
export const CLIP_FRAG = '#include <clipping_planes_fragment>';

/** ShaderMaterial with portal clipping wired in. Vertex shader must declare `vec4 mvPosition`. */
export function clipShader(params) {
  const vs = params.vertexShader;
  const fs = params.fragmentShader;
  const m = new THREE.ShaderMaterial({
    ...params,
    clipping: true,
    vertexShader: `${CLIP_VERT_PARS}\n${vs.replace(/\/\/\s*@clip/g, CLIP_VERT)}`,
    fragmentShader: `${CLIP_FRAG_PARS}\n${fs.replace(/void\s+main\s*\(\s*\)\s*\{/, (s) => `${s}\n${CLIP_FRAG}\n`)}`,
  });
  return m;
}

/**
 * Gradient sky dome with an optional sun disc + halo. Renders first, never writes depth.
 * colors are THREE.Color (linear). sunDir: normalized Vector3.
 */
export function skyDome({ radius = 2500, top = new THREE.Color(0.05, 0.15, 0.4), horizon = new THREE.Color(0.6, 0.7, 0.85), bottom = new THREE.Color(0.2, 0.2, 0.22), sunDir = null, sunColor = new THREE.Color(10, 9, 7), sunSize = 0.9996, haloColor = new THREE.Color(1, 0.8, 0.5), haloPower = 8, haloStrength = 0.6, exponent = 0.6, mirror = false } = {}) {
  const mat = clipShader({
    defines: { NO_BEND: '' },
    uniforms: {
      uTop: { value: top }, uHorizon: { value: horizon }, uBottom: { value: bottom },
      uSunDir: { value: sunDir || new THREE.Vector3(0, -1, 0) }, uSunColor: { value: sunColor }, uSunSize: { value: sunSize },
      uHalo: { value: haloColor }, uHaloPower: { value: haloPower }, uHaloStrength: { value: sunDir ? haloStrength : 0 },
      uExp: { value: exponent }, uMirror: { value: mirror ? 1 : 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vDir = normalize(position);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHorizon, uBottom, uSunColor, uHalo;
      uniform vec3 uSunDir; uniform float uSunSize, uHaloPower, uHaloStrength, uExp, uMirror;
      varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float y = d.y;
        if (uMirror > 0.5) y = abs(y);
        vec3 col = y > 0.0 ? mix(uHorizon, uTop, pow(clamp(y, 0.0, 1.0), uExp)) : mix(uHorizon, uBottom, pow(clamp(-y, 0.0, 1.0), 0.4));
        vec3 sd = uSunDir; vec3 dd = d; if (uMirror > 0.5) dd.y = abs(dd.y);
        float c = dot(dd, sd);
        col += uHalo * pow(max(c, 0.0), uHaloPower) * uHaloStrength;
        col += uSunColor * smoothstep(uSunSize, uSunSize + 0.00025, c);
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  m.renderOrder = -1000;
  m.frustumCulled = false;
  m.name = 'sky';
  return m;
}

/** Point star field on a sphere. */
export function starField({ count = 6000, radius = 2200, size = 2.2, seed = 1, minY = -1, color = new THREE.Color(1, 1, 1), twinkle = true } = {}) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const pos = new Float32Array(count * 3), mag = new Float32Array(count), tint = new Float32Array(count * 3);
  let i = 0;
  while (i < count) {
    const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const x = r * Math.cos(th), y = u, z = r * Math.sin(th);
    if (y < minY) continue;
    pos[i * 3] = x * radius; pos[i * 3 + 1] = y * radius; pos[i * 3 + 2] = z * radius;
    mag[i] = Math.pow(rnd(), 6) * 3 + 0.3;
    const t = rnd();
    const c = t < 0.15 ? [0.75, 0.85, 1.25] : t > 0.88 ? [1.25, 0.95, 0.7] : [1, 1, 1];
    tint[i * 3] = c[0] * color.r; tint[i * 3 + 1] = c[1] * color.g; tint[i * 3 + 2] = c[2] * color.b;
    i++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  const mat = clipShader({
    defines: { NO_BEND: '' },
    uniforms: { uTime: { value: 0 }, uSize: { value: size }, uTwinkle: { value: twinkle ? 1 : 0 }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } },
    vertexShader: /* glsl */`
      attribute float aMag; attribute vec3 aTint;
      uniform float uTime, uSize, uTwinkle, uPixelRatio;
      varying vec3 vCol;
      void main(){
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        // @clip
        gl_Position = projectionMatrix * mvPosition;
        float tw = 1.0 + uTwinkle * 0.35 * sin(uTime * (1.5 + aMag) + position.x * 0.13 + position.z * 0.07);
        vCol = aTint * aMag * tw;
        gl_PointSize = uSize * uPixelRatio * (0.6 + aMag * 0.5);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(vCol * a * a, 1.0);
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const p = new THREE.Points(g, mat);
  p.renderOrder = -999;
  p.frustumCulled = false;
  p.name = 'stars';
  return p;
}

/** Soft round sprite texture for particles. */
let _dot = null;
export function dotTexture() {
  if (_dot) return _dot;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  _dot = new THREE.CanvasTexture(c);
  return _dot;
}

/** PMREM environment from a scene (call once at build time). */
export function envFromScene(renderer, scene, sigma = 0.04) {
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, sigma, 0.1, 5000);
  pm.dispose();
  return rt.texture;
}
