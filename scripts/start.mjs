import { chromium, devices } from 'playwright-core';
const base = process.env.BASE || 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
for (const [name, opts] of [['desk', { viewport: { width: 1440, height: 900 } }], ['short', { viewport: { width: 1280, height: 640 } }], ['phone', { ...devices['iPhone 13'] }]]) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${name}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${name}] pageerror ${e.message}`));
  await page.goto(base + '?' + (process.env.Q || 'only=L'));
  await page.waitForFunction(() => window.__app && window.__app.app, null, { timeout: 300000 });
  await page.evaluate(() => window.__advance(0.05));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `shots/start_${name}.png` });
  if (process.env.CLICK) {
    await page.click('#start-btn');
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.__advance(0.2));
    await page.screenshot({ path: `shots/started_${name}.png` });
  }
  await ctx.close();
}
console.log(errors.length ? errors.join('\n') : 'no console errors');
await browser.close();
