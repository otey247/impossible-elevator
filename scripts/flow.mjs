// End-to-end flow: start screen -> press floors -> check errors. Usage: node scripts/flow.mjs [floors...]
import { chromium } from 'playwright-core';
const floors = process.argv.slice(2).length ? process.argv.slice(2) : ['2'];
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto((process.env.BASE || 'http://127.0.0.1:5173/') + '?ts=' + (process.env.TS || 3), { timeout: 180000 });
await page.waitForFunction(() => window.__app && window.__app.app, null, { timeout: 240000 });
await page.waitForSelector('#start-btn:not([disabled])', { timeout: 60000 });
await page.click('#start-btn');
await page.waitForTimeout(4000);
for (const f of floors) {
  await page.evaluate((f) => window.__app.app.elevator.press(f), f);
  const t0 = Date.now();
  await page.waitForFunction(() => window.__app.app.elevator.state === 'open', null, { timeout: 240000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `shots/flow_${f}.png` });
  const st = await page.evaluate(() => ({ cur: window.__app.app.elevator.current.id, audio: window.__app.audio.ctx && window.__app.audio.ctx.state, calls: window.__app.renderer.info.render.calls }));
  console.log('arrived', f, ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(st));
}
console.log(errors.length ? 'CONSOLE:\n' + [...new Set(errors)].join('\n') : 'no console errors');
await browser.close();
