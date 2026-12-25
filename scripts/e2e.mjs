// End-to-end: start, ride floors, walk out and back through the portal, reveal 13, run the finale.
// It checks what happens, not how it looks, so it draws small and at low quality. env: BASE, ONLY, NOAUDIO, Q
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

mkdirSync('shots', { recursive: true });
const base = process.env.BASE || 'http://127.0.0.1:4173/';
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(base + '?frozen&pdb&q=' + (process.env.Q || 'low') + (process.env.ONLY ? '&only=' + process.env.ONLY : ''), { timeout: 120000 });
await page.waitForFunction(() => window.__app && window.__app.app, null, { timeout: 600000 });
await page.waitForSelector('#start.ready', { timeout: 60000 });
await page.click('#start-btn');
await page.waitForTimeout(2500); // voice decode
if (process.env.NOAUDIO) await page.evaluate(() => window.__app.audio.ctx.suspend());
const adv = (s) => page.evaluate((s) => window.__advance(s), s);
const st = () => page.evaluate(() => { const a = window.__app; return { world: a.player.world.name, state: a.app.elevator.state, floor: a.app.elevator.current && a.app.elevator.current.id, audio: a.audio.ready, ctx: a.audio.ctx && a.audio.ctx.state, b13: !!(a.app.elevator.thirteenRevealed) }; });
const shot = (n) => page.screenshot({ path: `shots/e2e_${n}.png`, timeout: 120000 }).catch((e) => console.log('screenshot failed', n));
async function ride(id) {
  await page.evaluate((id) => window.__app.app.elevator.press(id), id);
  for (let i = 0; i < 40; i++) { await adv(0.5); const s = await st(); if (s.state === 'open' && s.floor === id) break; }
  await adv(1.5);
  const s = await st(); console.log('ride', id, JSON.stringify(s)); await shot('ride_' + id);
}
console.log('start', JSON.stringify(await st()));
await adv(3);
await ride('2');
// walk out through the doors into the forest, then turn around and walk back in
await page.evaluate(() => { const p = window.__app.player; p.pos.set(0, 0, 1.2); p.yaw = 0; p.pitch = 0; });
await page.keyboard.down('KeyW'); for (let i = 0; i < 8; i++) await adv(0.5); await page.keyboard.up('KeyW');
console.log('walked out ->', JSON.stringify(await st())); await shot('walk_out');
await page.evaluate(() => { window.__app.player.yaw += Math.PI; });
await adv(0.3); await shot('look_back');
await page.keyboard.down('KeyW'); for (let i = 0; i < 8; i++) await adv(0.5); await page.keyboard.up('KeyW');
console.log('walked back ->', JSON.stringify(await st()));
await page.evaluate(() => { const p = window.__app.player; p.yaw = 0; p.pos.set(0, 0, 1.3); });
await ride('7');
await ride('-3');
await ride('44');
await adv(11);
console.log('13 revealed?', JSON.stringify(await st()));
await page.evaluate(() => window.__app.app.elevator.press('13'));
const t = [4, 9, 14, 20, 26, 34, 46, 60, 76, 90];
let last = 0;
for (const s of t) { await adv(s - last); last = s; const x = await st(); console.log('finale t=' + s, JSON.stringify(x)); await shot('fin_' + s); }
console.log('final', JSON.stringify(await st()));
console.log(errors.length ? 'CONSOLE:\n' + [...new Set(errors)].slice(0, 30).join('\n') : 'no console errors');
await browser.close();
