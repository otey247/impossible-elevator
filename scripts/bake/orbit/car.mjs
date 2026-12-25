// Floor 12: writes the visitor's own car (shapes, materials, pictures) to scratch/orbit/car for car.py, which lights it.
// Start a server on a build first:  BASE=http://127.0.0.1:4173/ CHROME=/path/to/chrome node scripts/bake/orbit/car.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch } from '../../browser.mjs';

const out = `${process.env.BAKE_TMP || 'scratch/orbit'}/car`;
mkdirSync(out, { recursive: true });
const browser = await launch(), page = await browser.newPage({ viewport: { width: 320, height: 200 } });
await page.goto(`${process.env.BASE || 'http://127.0.0.1:4173/'}?shot&frozen&only=12`);
await page.waitForFunction(() => window.__app?.app, null, { timeout: 100000 });
const car = await page.evaluate(async () => {
  const { app } = window.__app, { cab } = app, floor = app.floors[0];
  app.elevator.linkTo(floor); app.elevator.doorRaw = 1; app.elevator.state = 'open';
  cab.display.set({ floor: '12', name: 'LOW ORBIT', dir: 0 });
  await window.__advance(0.2);
  cab.root.updateMatrixWorld(true);
  const pictures = {}, materials = {}, meshes = [];
  const picture = (t) => {
    if (!t?.image) return null;
    const image = t.image, c = document.createElement('canvas'); c.width = image.width; c.height = image.height; c.getContext('2d').drawImage(image, 0, 0);
    pictures[t.uuid] ??= c.toDataURL('image/png');
    return { id: t.uuid, repeat: t.repeat.toArray(), srgb: t.colorSpace === 'srgb' };
  };
  cab.root.traverse((o) => {
    if (!o.isMesh || !o.visible || o.material.visible === false || o.name === 'mirror-tint') return;
    const m = o.material, g = o.geometry;
    materials[m.uuid] ??= { basic: !!m.isMeshBasicMaterial, color: m.color.toArray(), emissive: m.emissive?.clone().multiplyScalar(m.emissiveIntensity).toArray() ?? [0, 0, 0], roughness: m.roughness ?? 1, metalness: m.metalness ?? 0, coat: m.clearcoat ?? 0, transparent: m.transparent, opacity: m.opacity, map: picture(m.map), rough: picture(m.roughnessMap) };
    const at = (n) => g.attributes[n] ? Array.from(g.attributes[n].array) : null;
    meshes.push({ name: o.name, material: m.uuid, matrix: o.matrixWorld.toArray(), position: at('position'), normal: at('normal'), uv: at('uv'), index: g.index ? Array.from(g.index.array) : null });
  });
  return { pictures, materials, meshes };
});
for (const [id, url] of Object.entries(car.pictures)) writeFileSync(`${out}/${id}.png`, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
delete car.pictures;
writeFileSync(`${out}/car.json`, JSON.stringify(car));
console.log(car.meshes.length, 'meshes,', Object.keys(car.materials).length, 'materials');
await browser.close();
