import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
page.on('console', (m) => console.log(`[${m.type()}] ${m.text()}`.slice(0, 300)));
page.on('pageerror', (e) => console.log(`[pageerror] ${e.message}`));
await page.goto('http://127.0.0.1:4173/?ts=3', { timeout: 180000 });
await page.waitForFunction(() => window.__app && window.__app.app, null, { timeout: 240000 });
await page.click('#start-btn');
await page.waitForTimeout(3000);
console.log(await page.evaluate(() => window.__app.app.floors.map((f) => f.id).join(',')));
await page.evaluate(() => window.__app.app.elevator.press('7'));
for (let i = 0; i < 12; i++) { await page.waitForTimeout(5000); console.log(await page.evaluate(() => { const e = window.__app.app.elevator; return `${e.state} moveT=${e.moveT.toFixed(2)}/${e.moveDur.toFixed(2)} door=${e.doorRaw.toFixed(2)} cur=${e.current.id} fps=${window.__app.fps.toFixed(1)}`; })); }
await browser.close();
