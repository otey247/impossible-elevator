// The lobby as its polished surfaces reflect it, seen from the middle of the hall: src/assets/lobby/room.webp.
// node scripts/bake/lobby/room.mjs   Run it again when the hall, its lamps or the street change much.
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { launch } from '../../browser.mjs';

const root = new URL('../../../', import.meta.url).pathname;
const server = await createServer({ root, logLevel: 'error', server: { port: 0, hmr: false } });
await server.listen();
const browser = await launch(), page = await browser.newPage({ viewport: { width: 64, height: 64 } });
page.on('pageerror', (e) => console.log(e.message));
await page.goto(`${server.resolvedUrls.local[0]}?shot&frozen&q=high&only=L`);
await page.waitForFunction(() => window.__app?.app, null, { timeout: 170000 });
const { image, peak } = await page.evaluate(async () => {
  const { photographRoom } = await import('/src/floors/lobby/room.js');
  return photographRoom(window.__app.renderer, window.__app.app.floors.find((f) => f.id === 'L').world);
});
const file = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64');
writeFileSync(`${root}src/assets/lobby/room.webp`, file);
console.log(`room.webp ${(file.length / 1024).toFixed(0)} KB, brightest light ${peak.toFixed(1)}`);
await browser.close(); await server.close();
