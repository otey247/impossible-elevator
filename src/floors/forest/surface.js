import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Turns a baked height image into the data map the floor's materials read:
 * rg = surface slope as a normal, b = height, a = how open the spot is to the sky.
 * Shipping only the height saves most of the bytes, and the graphics card does this in a blink.
 */
export function surfaceMap(renderer, height, { metres = [1, 1], depth = 0.05, open = 1, aniso = 8, size = null } = {}) {
  const w = size ?? height.image.width, h = size ?? height.image.height;
  height.wrapS = height.wrapT = THREE.RepeatWrapping;
  height.needsUpdate = true;
  const rt = new THREE.WebGLRenderTarget(w, h, {
    depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: aniso, colorSpace: THREE.NoColorSpace,
  });
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { tH: { value: height }, uPx: { value: new THREE.Vector2(1 / w, 1 / h) }, uSlope: { value: new THREE.Vector2(depth * w / metres[0], depth * h / metres[1]) }, uOpen: { value: open } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec2 vUv; uniform sampler2D tH; uniform vec2 uPx, uSlope; uniform float uOpen;
      float H(float x, float y) { return texture2D(tH, vUv + vec2(x, y) * uPx).r; }
      void main() {
        float a = H(-1., 1.), b = H(0., 1.), c = H(1., 1.), d = H(-1., 0.), e = H(1., 0.), f = H(-1., -1.), g = H(0., -1.), i = H(1., -1.);
        vec2 slope = vec2((c + 2. * e + i) - (a + 2. * d + f), (a + 2. * b + c) - (f + 2. * g + i)) / 8.0 * uSlope;
        vec3 n = normalize(vec3(-slope, 1.0));
        float h = H(0., 0.);
        // how far the spot lies below its surroundings, near and far
        float o = 1.0 - uOpen * (1.7 * max(textureLod(tH, vUv, 3.0).r - h, 0.0) + 1.5 * max(textureLod(tH, vUv, 4.5).r - h, 0.0) + 0.7 * max(textureLod(tH, vUv, 6.0).r - h, 0.0));
        gl_FragColor = vec4(n.xy * 0.5 + 0.5, h, clamp(o, 0.05, 1.0));
      }`,
  }));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  quad.render(renderer);
  renderer.setRenderTarget(before);
  quad.material.dispose(); quad.dispose(); height.dispose();
  return rt.texture;
}
