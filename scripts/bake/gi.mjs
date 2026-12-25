// Bakes the bounced light of one or more interiors into src/assets/<floor>/light.bin (see src/core/gi.js).
// node scripts/bake/gi.mjs <floor id|cab> [more]   env: PASSES=4, PAGES=3 (browser pages sharing the work)
import { writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'vite';
import { launch } from '../browser.mjs';

const DIRS = { L: 'lobby', 21: 'library', cab: 'cab' };
if (process.argv.includes('-3')) throw new Error('Floor -3 has three lamps that fail one by one, each baked by itself: use scripts/bake/abandoned/light.mjs');
const passes = Number(process.env.PASSES || 4), pageCount = Number(process.env.PAGES || 3);
const root = new URL('../../', import.meta.url).pathname;
const server = await createServer({ root, logLevel: 'error', server: { port: 0, hmr: false } });
await server.listen();
const base = server.resolvedUrls.local[0];
for (const id of process.argv.slice(2)) {
  const t0 = Date.now(), browsers = [], pages = [];
  for (let i = 0; i < pageCount; i++) {
    const b = await launch(), p = await b.newPage({ viewport: { width: 64, height: 64 } });
    p.on('pageerror', (e) => console.log(e.message));
    p.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 800)));
    browsers.push(b); pages.push(p);
  }
  await Promise.all(pages.map(async (p) => {
    await p.goto(`${base}?shot&frozen&q=low&only=${id === 'cab' ? 'L' : id}`);
    await p.waitForFunction(() => window.__app?.app, null, { timeout: 170000 });
    await p.evaluate(async (id) => {
      const { startBake } = await import('/src/dev/bake-gi.js');
      const { app, renderer } = window.__app;
      window.__bake = startBake(renderer, id === 'cab' ? app.cabWorld : app.floors.find((f) => f.id === id).world);
    }, id);
  }));
  const count = await pages[0].evaluate(() => window.__bake.count);
  let half;
  for (let pass = 0; pass < passes; pass++) {
    const parts = await Promise.all(pages.map((p, i) => p.evaluate(async ([a, b]) => { await window.__bake.run(a, b); return window.__bake.take(a, b); },
      [Math.floor((count * i) / pageCount), Math.floor((count * (i + 1)) / pageCount)])));
    const all = parts.flat();
    [half] = await Promise.all(pages.map((p) => p.evaluate((all) => window.__bake.finishPass(all), all)));
    console.log(`${id}: pass ${pass + 1} of ${passes}, ${count} probes, mean light ${(all.filter((_, i) => i % 27 === 1).reduce((a, b) => a + b, 0) / count).toFixed(4)}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  mkdirSync(`${root}src/assets/${DIRS[id]}`, { recursive: true });
  writeFileSync(`${root}src/assets/${DIRS[id]}/light.bin`, Buffer.from(Uint16Array.from(half).buffer));
  await Promise.all(browsers.map((b) => b.close()));
}
await server.close();
