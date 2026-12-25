// What the polished surfaces of an interior reflect (see src/core/room.js), photographed in the running app.
// node scripts/bake/rooms.mjs <floor id|cab> [more]   Run it again when a room, its lamps or its view change much.
// A world lists its pictures in `world.gi.pictures`: { 'lobby/room': () => ({ from, hide, width }) }, by file under src/assets.
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { launch } from '../browser.mjs';

const root = new URL('../../', import.meta.url).pathname;
const server = await createServer({ root, logLevel: 'error', server: { port: 0, hmr: false } });
await server.listen();
const browser = await launch();
for (const id of process.argv.slice(2)) {
  const page = await browser.newPage({ viewport: { width: 64, height: 64 } });
  page.on('pageerror', (e) => console.log(e.message));
  await page.goto(`${server.resolvedUrls.local[0]}?shot&frozen&q=high&only=${id === 'cab' ? 'L' : id}`);
  await page.waitForFunction(() => window.__app?.app, null, { timeout: 170000 });
  const pictures = await page.evaluate(async (id) => {
    const { photographRoom } = await import('/src/core/room.js');
    const { app, renderer } = window.__app, world = id === 'cab' ? app.cabWorld : app.floors.find((f) => f.id === id).world;
    return Object.entries(world.gi.pictures).map(([name, pose]) => ({ name, ...photographRoom(renderer, world.scene, pose()) }));
  }, id);
  for (const { name, image, peak } of pictures) {
    const file = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64');
    writeFileSync(`${root}src/assets/${name}.webp`, file);
    console.log(`${name}.webp ${(file.length / 1024).toFixed(0)} KB, brightest light ${peak.toFixed(1)}`);
  }
  await page.close();
}
await browser.close(); await server.close();
