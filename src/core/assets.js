import * as THREE from 'three';

/**
 * Baked assets. Import files with `?url`; the build inlines them, so nothing is fetched at run
 * time. A floor loads what it needs in an exported `async load(ctx)`, whose result reaches
 * `create(ctx)` as `ctx.assets`.
 */

/** An image as a texture, decoded and ready to upload. `srgb: false` for normals, masks and other data. */
export async function loadTexture(url, { srgb = true, repeat = false, aniso = 8, flipY = true, mips = true } = {}) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const t = new THREE.Texture(img);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.flipY = flipY;
  t.generateMipmaps = mips;
  if (!mips) t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Load a whole { name: [url, options] } map at once. */
export async function loadTextures(map) {
  return Object.fromEntries(await Promise.all(Object.entries(map).map(async ([k, v]) => [k, await loadTexture(...[].concat(v))])));
}

/** The bytes of an inlined file (a page may not be allowed to fetch data: links). */
export async function loadBytes(url) {
  if (!url.startsWith('data:')) return (await fetch(url)).arrayBuffer();
  const s = atob(url.slice(url.indexOf(',') + 1)), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}
