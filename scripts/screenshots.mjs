// Captures the README images from the running app: node scripts/screenshots.mjs [names...]
// Writes PNGs to shots/readme/. Needs `npm run preview`.
import { mkdirSync } from 'node:fs';
import { devices } from 'playwright-core';
import { launch } from './browser.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:4173/';
const OUT = 'shots/readme';
mkdirSync(OUT, { recursive: true });
const names = process.argv.slice(2);
const HERO = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.25 };
const WIDE = { viewport: { width: 1120, height: 632 }, deviceScaleFactor: 1.25 };
const PHONE = devices['iPhone 13'];
const AT = process.env.AT && Number(process.env.AT); // another second of the moment, to try

const browser = await launch();
/** Start as a returning visitor, so first-use hints and captions stay out of the picture. */
async function open(options, visited = []) {
  const page = await (await browser.newContext(options)).newPage();
  page.on('pageerror', (e) => console.log('error', e.message));
  await page.addInitScript((v) => localStorage.setItem('impossible-elevator', JSON.stringify({ coached: true, visited: v })), visited);
  await page.goto(`${BASE}?frozen&pdb${process.env.ONLY ? `&only=${process.env.ONLY}` : ''}`);
  await page.waitForSelector('#start.ready', { timeout: 90000 });
  await (options.hasTouch ? page.tap('#start-btn') : page.click('#start-btn'));
  await page.waitForTimeout(1500);
  return page;
}
const advance = (page, sec) => page.evaluate((s) => window.__advance(s, 1 / 20), sec);
const press = (page, id) => page.evaluate((i) => window.__app.app.elevator.press(i), id);
const seek = (page, t) => page.evaluate((s) => window.__app.app.elevator.current.world.moment.seek(s), t);
/** Show the large floor title again: it fades by the clock, and software rendering is slow. */
const card = (page) => page.evaluate(() => { const { app, hud } = window.__app; hud.floorCard(app.elevator.current); });
async function save(page, name) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('saved', name);
}
/** Ride to a floor and step out to a spot in front of its doors, `moment` seconds into the impossible thing that happens there. */
async function visit(page, id, out, moment) {
  await press(page, id);
  await advance(page, 11);
  await page.evaluate(([x, z, yaw, pitch]) => {
    const { app, player } = window.__app;
    const f = app.elevator.current;
    player.setWorld(f.world, player.pos.clone().set(x, 0, z).applyMatrix4(f.landing.anchor), yaw);
    player.pitch = pitch;
  }, out);
  if (moment !== undefined) await seek(page, moment - 1.2);
  await advance(page, 1.2);
  await page.waitForTimeout(6000); // let the caption clear
}

const shots = {
  async hero() {
    const p = await open(HERO, ['L', '2', '9']);
    await press(p, '7');
    await advance(p, 11);
    await seek(p, AT ?? 21); // something very large looks in
    await advance(p, 0.6);
    await card(p);
    await save(p, 'hero');
  },
  async 'feature-floor-list'() {
    const p = await open(WIDE, ['L', '2', '7', '12']);
    await advance(p, 0.2);
    await p.waitForTimeout(6000);
    await p.click('#btn-floors');
    await save(p, 'feature-floor-list');
  },
  async 'feature-old-growth'() { const p = await open(WIDE, ['L', '2', '7']); await visit(p, '2', [0, -20, 0, 0.08], AT ?? 30); await save(p, 'feature-old-growth'); },
  async 'feature-lobby'() { const p = await open(WIDE, ['L', '2', '7']); await visit(p, 'L', [6.9, -19.6, 0.3, 0.5], AT ?? 24); await save(p, 'feature-lobby'); },
  async 'feature-mirror-flats'() { const p = await open(WIDE, ['L', '2', '7']); await visit(p, '9', [0, -2.5, 0, 0.06], AT ?? 38); await save(p, 'feature-mirror-flats'); },
  async 'feature-low-orbit'() { const p = await open(WIDE, ['L', '2', '7']); await visit(p, '12', [0, -2.6, 0, 0.02], AT ?? 24); await save(p, 'feature-low-orbit'); },
  async 'feature-library'() { const p = await open(WIDE, ['L', '2', '7']); await visit(p, '21', [0, -2.6, 0, 0.1], AT ?? 24.5); await save(p, 'feature-library'); },
  async 'feature-floor-13'() {
    const p = await open(WIDE, ['L', '2', '7', '12']);
    await press(p, '13');
    await advance(p, AT ?? 36);
    await save(p, 'feature-floor-13');
  },
  async 'phone-start'() {
    const p = await (await browser.newContext(PHONE)).newPage();
    await p.goto(`${BASE}?frozen&pdb&only=L`);
    await p.waitForSelector('#start.ready', { timeout: 90000 });
    await save(p, 'phone-start');
  },
  async 'phone-cab'() { const p = await open(PHONE, ['L']); await press(p, '2'); await advance(p, 10); await p.waitForTimeout(7000); await card(p); await save(p, 'phone-cab'); },
  async 'phone-floors'() { const p = await open(PHONE, ['L', '2', '7']); await advance(p, 0.2); await p.waitForTimeout(6000); await p.tap('#btn-floors'); await save(p, 'phone-floors'); },
};
for (const [name, run] of Object.entries(shots)) if (!names.length || names.includes(name)) await run();
await browser.close();
