import { chromium } from 'playwright-core';
const q = process.argv[2] || '';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const t0 = Date.now();
page.on('console', (m) => console.log(((Date.now() - t0) / 1000).toFixed(1), m.type(), m.text().slice(0, 300)));
page.on('pageerror', (e) => console.log('PAGEERROR', e.message, e.stack?.slice(0, 500)));
await page.goto((process.env.BASE || 'http://127.0.0.1:5173/') + '?shot&' + q, { timeout: 120000 });
try { await page.waitForFunction(() => window.__app && window.__app.app, null, { timeout: +(process.env.T || 240000) }); console.log('READY', (Date.now() - t0) / 1000); } catch (e) { console.log('TIMEOUT'); }
await browser.close();
