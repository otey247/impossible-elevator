import * as THREE from 'three';

/**
 * The four maps of the strip under the station (brightness of the ground, relief, cloud, city lights) as the four
 * channels of one image: a quarter of the memory, and one lookup where there were four. Half the size on lighter settings.
 */
export function packStrip(renderer, { ground, relief, clouds, lights }, quality) {
  const k = quality === 'high' ? 1 : 2, w = ground.image.width / k, h = ground.image.height / k, maps = [ground, relief, clouds, lights];
  const target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 16 });
  const material = new THREE.ShaderMaterial({
    uniforms: Object.fromEntries(['tA', 'tB', 'tC', 'tD'].map((n, i) => [n, { value: maps[i] }])),
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D tA, tB, tC, tD; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(tA, vUv).r, texture2D(tB, vUv).r, texture2D(tC, vUv).r, texture2D(tD, vUv).r); }',
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material), scene = new THREE.Scene(), before = renderer.getRenderTarget();
  quad.frustumCulled = false; scene.add(quad);
  renderer.setRenderTarget(target); renderer.render(scene, new THREE.Camera()); renderer.setRenderTarget(before);
  for (const t of maps) t.dispose();
  material.dispose(); quad.geometry.dispose();
  return target.texture;
}
