// Usage: node scripts/shot.mjs "<query>" out.png [waitMs] [w] [h]
// e.g.   node scripts/shot.mjs "at=2&yaw=0" shots/forest.png 6000
// Optional env: BASE (default http://127.0.0.1:5173/), ACTIONS (JS evaluated in page after load, may be async)
import { chromium } from 'playwright-core';
const [query = '', out = 'shots/out.png', wait = '5000', w = '1280', h = '720'] = process.argv.slice(2);
const base = process.env.BASE || 'http://127.0.0.1:5173/';
const browser = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); else if (process.env.LOG) console.log('[log]', m.text()); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}\n${e.stack}`));
const url = base + (process.env.NOSHOT ? '?' : '?shot&') + query;
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__app && window.__app.app, null, { timeout: 180000 });
if (process.env.CLICK) { await page.waitForTimeout(500); await page.click(process.env.CLICK); }
if (process.env.ACTIONS) await page.evaluate(process.env.ACTIONS);
if (process.env.ADV) {
  // ADV="s1,s2,..." absolute simulation seconds (use with &frozen): writes out_<s>.png for each
  let last = 0;
  for (const t of process.env.ADV.split(',').map(Number)) {
    await page.evaluate((d) => window.__advance(d), t - last); last = t;
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const p = out.replace(/\.png$/, `_${t}.png`);
    await page.screenshot({ path: p });
    const st = await page.evaluate(() => ({ calls: window.__app.renderer.info.render.calls, tris: window.__app.renderer.info.render.triangles }));
    console.log('shot', p, JSON.stringify(st));
  }
} else if (process.env.SEQ) {
  // SEQ="t1,t2,..." absolute ms after load: writes out_<t>.png for each
  let last = 0;
  for (const t of process.env.SEQ.split(',').map(Number)) {
    await page.waitForTimeout(Math.max(0, t - last)); last = t;
    const p = out.replace(/\.png$/, `_${t}.png`);
    await page.screenshot({ path: p });
    const st = await page.evaluate(() => ({ fps: window.__app.fps.toFixed(1), calls: window.__app.renderer.info.render.calls }));
    console.log('shot', p, JSON.stringify(st));
  }
} else {
  await page.waitForTimeout(+wait);
  await page.screenshot({ path: out });
}
const info = await page.evaluate(() => ({ fps: window.__app.fps, calls: window.__app.renderer.info.render.calls, tris: window.__app.renderer.info.render.triangles, world: window.__app.player.world.name, stats: window.__app.portals.stats }));
console.log(JSON.stringify(info));
if (errors.length) console.log('CONSOLE:\n' + [...new Set(errors)].slice(0, 30).join('\n'));
await browser.close();
