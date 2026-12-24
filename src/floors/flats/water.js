import * as THREE from 'three';
import { clipShader } from '../common.js';
import { SKY_GLSL, SKY_U } from './sky.js';

export const RIPPLES = 12;
export const MIRROR_LAYER = 1; // things drawn into the reflection
const FLIP_Y = new THREE.Matrix4().makeScale(1, -1, 1), FLIP_X = new THREE.Matrix4().makeScale(-1, 1, 1);

/**
 * The world upside down, as the water shows it: only the things standing in it (the sky is asked for
 * directly by the water shader). Drawn from whichever camera is looking, so it is right through any doorway.
 */
class Reflection {
  constructor(scale) {
    this.scale = scale;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.camera = new THREE.PerspectiveCamera();
    this.camera.matrixAutoUpdate = this.camera.matrixWorldAutoUpdate = false;
    this.camera.layers.set(MIRROR_LAYER);
    this.matrix = new THREE.Matrix4();
    this.size = new THREE.Vector2();
    this.clear = new THREE.Color();
  }

  draw(renderer, scene, camera) {
    const c = this.camera, { size, target } = this;
    renderer.getDrawingBufferSize(size).multiplyScalar(this.scale).floor();
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    // one flip for the water, one across the picture so that triangles keep facing the right way
    c.matrixWorld.multiplyMatrices(FLIP_Y, camera.matrixWorld);
    c.matrixWorldInverse.copy(c.matrixWorld).invert();
    c.projectionMatrix.multiplyMatrices(FLIP_X, camera.projectionMatrix);
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const before = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), auto = renderer.shadowMap.autoUpdate;
    renderer.getClearColor(this.clear);
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    renderer.render(scene, c);
    renderer.setClearColor(this.clear, alpha);
    renderer.shadowMap.autoUpdate = auto;
    renderer.setRenderTarget(before);
  }
}

/**
 * A few millimetres of water over salt. Far off it is an exact mirror; near the feet the crust shows
 * through, its ridges standing clear of the water; here and there a breath of wind roughens it.
 */
export function flatsWater({ salt, ambient, side, quality, lamps }) {
  const reflection = new Reflection(quality === 'high' ? 0.6 : 0.4);
  const ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0));
  const uniforms = {
    ...SKY_U,
    uSalt: { value: salt }, uRip: { value: ripples }, uAmbient: { value: ambient }, uSide: { value: side },
    uProps: { value: reflection.target.texture }, uPropsMatrix: { value: reflection.matrix },
    uCandle: { value: lamps.candle }, uCandleLight: { value: lamps.candleLight }, uDoor: { value: 0 },
  };
  const mat = clipShader({
    defines: quality === 'high' ? { FINE: '' } : {},
    uniforms,
    vertexShader: /* glsl */`
      varying vec3 vWP;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWP = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        // @clip
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */`
      ${SKY_GLSL}
      uniform sampler2D uSalt, uProps; uniform mat4 uPropsMatrix;
      uniform vec4 uRip[${RIPPLES}]; uniform vec3 uAmbient, uSide, uCandle, uCandleLight; uniform float uDoor;
      varying vec3 vWP;

      /** Slopes of small wind waves; only where the wind touches the water. */
      vec2 wavelets(vec2 p, float fade) {
        vec2 s = vec2(0.0); float k = 9.0, a = 0.75; vec2 dir = vec2(0.28, 0.96);
        for (int i = 0; i < 6; i++) {
          float ph = dot(p, dir) * k - uTime * sqrt(9.8 * k) * 0.55 + float(i) * 2.1 + 1.6 * sin(dot(p, vec2(-dir.y, dir.x)) * k * 0.37 + float(i) * 1.3);
          s += dir * cos(ph) * a * smoothstep(0.0, 1.0, fade * 44.0 / k);
          k *= 1.63; a *= 0.86; dir = mat2(0.80, -0.60, 0.60, 0.80) * dir; if (i == 2) dir = vec2(-0.45, 0.89);
        }
        return s;
      }

      void main() {
        vec3 toP = vWP - cameraPosition; float dist = length(toP); vec3 V = toP / dist; vec2 p = vWP.xz;
        float near = 1.0 - smoothstep(4.0, 15.0, dist), px = max(length(dFdx(p)), length(dFdy(p)));

        // ---- rings spreading from footsteps, drips and wading birds ----
        vec2 g = vec2(0.0);
        if (dist < 70.0) for (int i = 0; i < ${RIPPLES}; i++) {
          vec4 r = uRip[i]; float age = uTime - r.z; if (age < 0.0 || age > 9.0 || r.w <= 0.0) continue;
          vec2 dv = p - r.xy; float rr = length(dv) + 1e-4, x = rr - 0.04 - age * 0.34, w = 0.09 + age * 0.13;
          float k = 44.0 / (1.0 + age * 0.35);
          g -= dv / rr * sin(x * k) * exp(-x * x / (w * w)) * r.w * exp(-age * 0.42) / (1.0 + rr * 0.8) * 0.27 * smoothstep(0.35, 0.06, px * k * 0.16);
        }

        // ---- the crust: height, and how deep the water stands over it ----
        const float TILE = 0.1; vec2 q = mat2(0.921, 0.389, -0.389, 0.921) * p * TILE;
        float h = texture2D(uSalt, q).r, e = max(px * TILE, 1.0 / 2048.0);
        vec2 dh = vec2(texture2D(uSalt, q + vec2(e, 0.0)).r - h, texture2D(uSalt, q + vec2(0.0, e)).r - h) / e * TILE * 0.055; // ridges stand about 5 cm
        dh = vec2(dot(dh, vec2(0.921, 0.389)), dot(dh, vec2(-0.389, 0.921)));
        float swell = texture2D(uSalt, p * 0.0113 + 0.31, 3.0).r + texture2D(uSalt, p * 0.0041 + 0.62, 4.0).r;
        float level = 0.52 + smoothstep(0.40, 0.60, swell) * 0.55; // shallows and pools
        level = mix(level, 1.15, smoothstep(5.0, 17.0, dist));
        float dry = smoothstep(level - 0.015, level + 0.07, h) * near, shore = exp(-pow((h - level) / 0.075, 2.0)) * near;

        // ---- wind ----
        float gust = texture2D(uSalt, p * vec2(0.0031, 0.0052) + uTime * vec2(0.0007, 0.0016), 5.0).r;
        float rough = smoothstep(0.27, 0.36, gust) * smoothstep(3.0, 16.0, dist);
        vec2 waves = wavelets(p, 0.02 / max(px, 1e-4)), slope = g * 0.32 + waves * 0.0075 * rough;
        slope -= dh * shore * 0.30;                             // the water climbs the foot of every ridge
        vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

        // ---- the mirror ----
        vec3 R = reflect(V, N); R.y = abs(R.y) + 0.0004; R = normalize(R);
        float c = clamp(-V.y, 0.0, 1.0), F = 0.52 + 0.48 * pow(1.0 - c, 3.0); // more mirror than physics allows at the feet
        vec3 sky = flSky(R, rough, 0.75, 1.0 - 0.7 * rough) * vec3(0.90, 0.915, 0.95);
        vec4 pc = uPropsMatrix * vec4(vWP + R * 2.4, 1.0);
        vec2 uv = pc.xy / pc.w;
        vec4 props = textureLod(uProps, clamp(uv, 0.001, 0.999), rough * 1.5);
        vec3 mirror = sky * (1.0 - min(props.a, 1.0));

        // ---- the sun's path: a hot thread of true reflection, and around it the light that wet salt scatters to the feet ----
        vec3 H = normalize(FL_SUN - V); vec2 s = H.xz / H.y + slope;
        float across = abs(s.x * FL_SUNXZ.y - s.y * FL_SUNXZ.x), len = abs(dot(s, FL_SUNXZ));
        float path = exp(-across / (0.022 + 0.040 * rough + 0.16 * len)) * exp(-len / (0.080 + 0.05 * rough));
        vec2 vh = normalize(V.xz); float off = abs(vh.x * FL_SUNXZ.y - vh.y * FL_SUNXZ.x) / (0.017 + 0.24 * c);
        float glow = dot(vh, FL_SUNXZ) > 0.0 ? exp(-pow(off, 1.4)) * exp(-c * 3.4) * (0.35 + 1.1 * smoothstep(0.1, 1.6, dot(waves, FL_SUNXZ) + 0.45)) : 0.0;
        float glint = 0.0;
        #ifdef FINE
        { // salt crystals that happen to face the right way
          float lod = floor(log2(max(px * 260.0, 1.0))); vec2 cell = floor(p * 230.0 / exp2(lod)); float r1 = flHash(vec3(cell, 1.0)), r2 = flHash(vec3(cell, 2.0));
          glint = step(0.93, r1) * smoothstep(0.10, 0.0, abs(r2 - fract(dot(V.xz, vec2(3.1, 5.3)) + uTime * 0.02))) * near;
        }
        #endif
        vec3 sunPath = vec3(1.9, 0.66, 0.15) * (path * (0.26 + 0.5 * rough) + glow * (0.55 + 0.3 * rough) + (path + glow) * 7.0 * glint * (0.3 + h)) * (1.0 - 0.9 * min(props.a, 1.0));

        // ---- salt under water, and dry on the ridges ----
        float under = smoothstep(level, level - 0.12, h); // seen through moving water, the crust is softer
        vec3 n = normalize(vec3(-dh.x, mix(1.0, 7.0, under), -dh.y));
        float grain = 0.86 + 0.28 * h;
        vec3 salt = vec3(0.86, 0.835, 0.81) * grain;
        vec3 light = uAmbient * (0.55 + 0.45 * n.y) + uSide * max(dot(n.xz, FL_SUNXZ) * 0.9 + 0.25, 0.0);
        light += vec3(1.9, 0.62, 0.15) * clamp(dot(n, normalize(FL_SUN + vec3(0.0, 0.03, 0.0))), 0.0, 1.0);
        vec3 lc = uCandle - vWP; float l2 = dot(lc, lc);
        light += uCandleLight * max(dot(n, lc / sqrt(l2)), 0.0) / (l2 + 0.05);
        // lamplight from the open elevator falls out across the crust
        float gz = max(-p.y, 0.0), gx = p.x * 0.9 / (0.9 + gz);
        light += vec3(1.1, 0.62, 0.28) * uDoor * smoothstep(0.62, 0.36, abs(gx)) * smoothstep(0.0, 0.25, gz) / (1.0 + gz * gz * 0.55);
        vec3 crust = salt * light;
        vec3 wet = crust * mix(vec3(0.46, 0.56, 0.68), vec3(0.85), smoothstep(level - 0.4, level, h));
        vec3 col = mix(wet, mirror, F) + sunPath * (1.0 - 0.6 * dry);
        col = mix(col, crust * 1.12 + mirror * 0.06 + sunPath * 0.25, dry * near);
        gl_FragColor = vec4(flLook(col) + props.rgb * 0.93 * F * (1.0 - dry), 1.0); // what stands in the water already has its look
      }`,
    fog: false,
  });
  const geo = new THREE.CircleGeometry(3800, 96);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 10; // after the things that stand in it, so hidden water costs nothing
  mesh.frustumCulled = false;
  mesh.name = 'flats-water';
  mesh.onBeforeRender = (renderer, scene, camera) => reflection.draw(renderer, scene, camera);
  return { mesh, uniforms, ripples };
}

/** Let an object, or a whole group, be seen in the water. */
export const reflected = (o) => { o.traverse((x) => x.layers.enable(MIRROR_LAYER)); return o; };
/** Something that exists only in the reflection. */
export const onlyReflected = (o) => { o.traverse((x) => x.layers.set(MIRROR_LAYER)); return o; };
