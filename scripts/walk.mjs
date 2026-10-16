// Ride to FLOOR, walk straight out of the cab for a few seconds, report where the player ends up.
import { chromium } from 'playwright-core';
const base = process.env.BASE || 'http://127.0.0.1:4175/';
const id = process.env.FLOOR || '-3';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
await page.goto(base + '?frozen&pdb&only=' + id, { timeout: 120000 });
await page.waitForFunction(() => window.__app && window.__app.app, null, { timeout: 600000 });
await page.waitForSelector('#start.ready', { timeout: 60000 });
await page.click('#start-btn');
await page.evaluate(() => window.__app.audio.ctx.suspend());
const adv = (s) => page.evaluate((s) => window.__advance(s), s);
await adv(2);
await page.evaluate((id) => window.__app.app.elevator.press(id), id);
for (let i = 0; i < 40; i++) { await adv(0.5); const s = await page.evaluate(() => window.__app.app.elevator.state); if (s === 'open') break; }
await adv(2);
await page.evaluate(() => { const p = window.__app.player; p.pos.set(0, 0, 1.2); p.yaw = 0; p.pitch = 0; });
await page.keyboard.down('KeyW');
for (let i = 0; i < 12; i++) { await adv(0.5); if (i % 3 === 2) console.log(JSON.stringify(await page.evaluate(() => { const p = window.__app.player; return { world: p.world.name, pos: p.pos.toArray().map((v) => +v.toFixed(2)) }; }))); }
await page.keyboard.up('KeyW');
await page.screenshot({ path: `shots/walk_${id}.png`, timeout: 120000 }).catch(() => console.log('shot failed'));
console.log(errors.length ? 'CONSOLE:\n' + [...new Set(errors)].join('\n') : 'no console errors');
await browser.close();
