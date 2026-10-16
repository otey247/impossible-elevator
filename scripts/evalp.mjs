// node scripts/evalp.mjs "<query>" "<js expression, may be async>"
import { chromium } from 'playwright-core';
const [q, expr] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto((process.env.BASE || 'http://127.0.0.1:4173/') + '?shot&' + q, { timeout: 120000 });
await page.waitForFunction(() => window.__app && window.__app.app, null, { timeout: 300000 });
const r = await page.evaluate(expr);
console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 1));
await browser.close();
