// Load the app once, then visit every floor: cab view (doors open) + outside view.
// Outside means a few steps out; on floor -3 that is the middle of the old car.
// node scripts/tour.mjs [outPrefix] [w] [h]   env: BASE, ONLY (comma ids), VIEWS (hero,out)
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

mkdirSync('shots', { recursive: true });
const [prefix = 'shots/tour', w = '1280', h = '720'] = process.argv.slice(2);
const base = process.env.BASE || 'http://127.0.0.1:4173/';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const errors = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${t}`); else if (/built in/.test(t)) console.log(t); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
const t0 = Date.now();
await page.goto(base + '?shot&frozen' + (process.env.ONLY ? '&only=' + process.env.ONLY : ''), { timeout: 120000 });
await page.waitForFunction(() => window.__app && window.__app.app, null, { timeout: 600000 });
console.log('loaded in', ((Date.now() - t0) / 1000).toFixed(1), 's');
const ids = await page.evaluate(() => window.__app.app.floors.map((f) => f.id));
const views = (process.env.VIEWS || 'hero,out').split(',');
for (const id of ids) {
  for (const v of views) {
    const info = await page.evaluate(async ({ id, v }) => {
      const { app, player } = window.__app;
      const f = app.floors.find((x) => x.id === id);
      const E = app.elevator;
      E.linkTo(f); E.doorRaw = 1; E.state = 'open';
      app.cab.display.set({ floor: f.label, name: f.name.toUpperCase(), dir: 0 });
      const V = player.pos.constructor;
      if (v === 'hero') { player.setWorld(app.cabWorld, new V(0, 0, 1.6), 0); player.pitch = 0; }
      else { const p = new V(0, 0, id === '-3' ? -1.2 : -3.2).applyMatrix4(f.landing.anchor); player.setWorld(f.world, p, 0); player.yaw = Math.atan2(-f.landing.anchor.elements[8], -f.landing.anchor.elements[10]) + Math.PI; player.pitch = 0.04; }
      const t = performance.now();
      await window.__advance(0.6);
      const r = window.__app.renderer.info.render;
      return { calls: r.calls, tris: r.triangles, ms: Math.round(performance.now() - t), world: player.world.name };
    }, { id, v });
    const out = `${prefix}_${id}_${v}.png`;
    await page.screenshot({ path: out });
    console.log(out, JSON.stringify(info));
  }
}
if (errors.length) console.log('CONSOLE:\n' + [...new Set(errors)].slice(0, 40).join('\n'));
await browser.close();
