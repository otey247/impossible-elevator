import * as THREE from 'three';

/*
 * What brass, glass and lacquer in a room reflect. Taking this picture at start meant drawing the whole room six
 * times over before anything could be seen, so it is taken once (scripts/bake/rooms.mjs) and kept as a world map of
 * light on a logarithmic scale.
 */
const SCALE = 24, STOPS = 13; // light c is stored as log2(1 + SCALE c) / STOPS

/** The picture, ready to become an environment map: call the result with a PMREMGenerator. */
export async function loadRoom(url) {
  const img = new Image(); img.src = url; await img.decode();
  const WIDTH = img.width, HEIGHT = img.height;
  return (pmrem) => {
    const c = document.createElement('canvas'); c.width = WIDTH; c.height = HEIGHT;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, WIDTH, HEIGHT).data, half = Uint16Array.from({ length: 256 }, (_, i) => THREE.DataUtils.toHalfFloat((2 ** (i / 255 * STOPS) - 1) / SCALE)), data = new Uint16Array(px.length).fill(0x3c00);
    for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) { const i = (y * WIDTH + x) * 4, o = ((HEIGHT - 1 - y) * WIDTH + x) * 4; for (let k = 0; k < 3; k++) data[o + k] = half[px[i + k]]; }
    const t = new THREE.DataTexture(data, WIDTH, HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    const env = pmrem.fromEquirectangular(t).texture; t.dispose();
    return env;
  };
}

/** Takes the picture (only used by the bake script, so it is not part of the page). `hide`: things too small or too restless to reflect. */
export function photographRoom(renderer, scene, { from, hide = [], width: WIDTH = 1024 }) {
  const HEIGHT = WIDTH / 2, intensity = scene.environmentIntensity, shown = hide.filter((o) => o.visible);
  const cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType }), camera = new THREE.CubeCamera(0.05, 200, cube);
  camera.position.set(...from);
  for (const o of shown) o.visible = false;
  scene.environmentIntensity = 0; // light from the lamps and the walls, not reflections of reflections
  scene.updateMatrixWorld(true); renderer.autoClear = true; renderer.shadowMap.needsUpdate = true;
  camera.update(renderer, scene);
  scene.environmentIntensity = intensity;
  for (const o of shown) o.visible = true;
  const flat = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.FloatType }), sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ // unroll the cube
    uniforms: { t: { value: cube.texture } }, depthTest: false, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'varying vec2 vUv; uniform samplerCube t; void main() { float a = (vUv.x - 0.5) * 6.2831853, e = (vUv.y - 0.5) * 3.14159265; gl_FragColor = textureCube(t, vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a))); }',
  }));
  sheet.frustumCulled = false;
  renderer.setRenderTarget(flat); renderer.render(new THREE.Scene().add(sheet), new THREE.Camera());
  const light = new Float32Array(WIDTH * HEIGHT * 4), out = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255); let peak = 0;
  renderer.readRenderTargetPixels(flat, 0, 0, WIDTH, HEIGHT, light); renderer.setRenderTarget(null);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) for (let k = 0; k < 3; k++) { const v = Math.max(0, light[(y * WIDTH + x) * 4 + k]); peak = Math.max(peak, v); out[((HEIGHT - 1 - y) * WIDTH + x) * 4 + k] = Math.log2(1 + SCALE * v) / STOPS * 255 + Math.random(); }
  const c = document.createElement('canvas'); c.width = WIDTH; c.height = HEIGHT; c.getContext('2d').putImageData(new ImageData(out, WIDTH, HEIGHT), 0, 0);
  return { image: c.toDataURL('image/webp', 0.8), peak };
}
