// Bakes the bounced light of floor -3 into src/assets/abandoned/light.bin: one grid for each lamp of the old car, one
// after another, because the moment mixes them (see src/floors/abandoned/light.js). The new car borrows the cab's grid.
// node scripts/bake/abandoned/light.mjs [shaft tube door]   env: PASSES=2 (each adds a bounce to what the file holds)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DataUtils } from 'three';
import { createServer } from 'vite';
import { launch } from '../../browser.mjs';

const ID = '-3', passes = Number(process.env.PASSES || 2);
const root = new URL('../../../', import.meta.url).pathname, file = `${root}src/assets/abandoned/light.bin`;
const server = await createServer({ root, logLevel: 'error', server: { port: 0, hmr: false } });
await server.listen();
const browser = await launch();
const wanted = process.argv.slice(2), before = existsSync(file) ? readFileSync(file) : null;
for (let i = 0; i < 3; i++) {
  const page = await browser.newPage({ viewport: { width: 64, height: 64 } }), t0 = Date.now();
  page.on('pageerror', (e) => console.log(e.message));
  page.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 800)));
  await page.goto(`${server.resolvedUrls.local[0]}?shot&frozen&q=low&only=${ID}`);
  await page.waitForFunction(() => window.__app?.app, null, { timeout: 90000 });
  const lamp = await page.evaluate((i) => window.__app.app.floors.find((f) => f.id === '-3').world.gi.lamps[i], i);
  if (!wanted.length || wanted.includes(lamp)) {
    const third = (before?.length ?? 0) / 3, start = [];
    for (let k = i * third; k < (i + 1) * third; k += 2) start.push(DataUtils.fromHalfFloat(before.readUInt16LE(k)));
    const half = await page.evaluate(async ({ lamp, passes, start }) => {
      const { startBake } = await import('/src/dev/bake-gi.js');
      const { app, renderer } = window.__app, world = app.floors.find((f) => f.id === '-3').world;
      world.gi.only = lamp;
      const bake = startBake(renderer, world);
      let half;
      if (start.length === bake.count * 27) bake.finishPass(start);
      for (let pass = 0; pass < passes; pass++) { await bake.run(0, bake.count); half = bake.finishPass(bake.take(0, bake.count)); }
      return half;
    }, { lamp, passes, start });
    const all = Buffer.alloc(half.length * 2 * 3);
    if (existsSync(file)) { const old = readFileSync(file); if (old.length === all.length) old.copy(all); }
    Buffer.from(Uint16Array.from(half).buffer).copy(all, i * half.length * 2);
    writeFileSync(file, all);
    console.log(`${lamp}: ${half.length / 27} probes, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await page.close();
}
await browser.close();
await server.close();
