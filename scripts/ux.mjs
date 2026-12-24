// Checks what a visitor can do and what they are told, on desktop, phone and by keyboard alone.
// Usage: npm run preview (in another terminal), then: node scripts/ux.mjs [check names...]
import { devices } from 'playwright-core';
import assert from 'node:assert/strict';
import { launch } from './browser.mjs';

const BASE = process.env.BASE || 'http://127.0.0.1:4173/';
const only = process.argv.slice(2);
const browser = await launch();

async function open({ floors = 'L,9', phone, init, context, ...opts } = {}) {
  const ctx = context || await browser.newContext({ viewport: { width: 800, height: 500 }, ...(phone ? { ...devices['iPhone 13'], deviceScaleFactor: 1 } : {}), ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  if (init) await page.addInitScript(init);
  await page.goto(`${BASE}?frozen&q=low&only=${floors}`);
  return page;
}
const advance = (page, sec) => page.evaluate((s) => window.__advance(s, 1 / 15), sec);
/** Advance, then read a message at once: it clears by real time, which a slow renderer can use up in one frame. */
const advanceAndRead = (page, sec, sel) => page.evaluate(async ([s, q]) => { await window.__advance(s, 1 / 15); return document.querySelector(q).innerText; }, [sec, sel]);
const text = (page, sel) => page.locator(sel).innerText();
const world = (page) => page.evaluate(() => window.__app.player.world.name);
const state = (page) => page.evaluate(() => window.__app.app.elevator.state);
const focused = (page) => page.evaluate(() => document.activeElement.id || document.activeElement.innerText);
async function enter(page) {
  await page.waitForSelector('#start.ready', { timeout: 60000 });
  await page.click('#start-btn');
  await page.waitForFunction(() => window.__app);
  await advance(page, 0.1);
}

const checks = {
  async 'keyboard only: enter, choose a floor, walk out, come back'() {
    const p = await open();
    await p.waitForSelector('#start.ready', { timeout: 60000 });
    await p.keyboard.press('Tab');
    assert.equal(await focused(p), 'start-btn');
    await p.keyboard.press('Enter');
    await advance(p, 0.1);
    await p.keyboard.press('f');
    assert.match(await focused(p), /The Lobby/);
    await p.keyboard.press('Shift+Tab');
    assert.match(await focused(p), /The Mirror Flats/);
    await p.keyboard.press('Enter');
    await advance(p, 1);
    assert.equal(await text(p, '#loc .count'), 'Riding to floor 9');
    await advance(p, 8);
    assert.equal(await state(p), 'open');
    assert.equal(await text(p, '#coach'), 'Click through the doorway to walk out, or hold W.');
    await p.keyboard.down('ArrowUp');
    await advance(p, 2);
    await p.keyboard.up('ArrowUp');
    assert.notEqual(await world(p), 'cab');
    const yaw = () => p.evaluate(() => window.__app.player.yaw);
    const before = await yaw();
    await p.keyboard.down('ArrowLeft'); await advance(p, 0.5); await p.keyboard.up('ArrowLeft');
    assert.ok(await yaw() > before + 0.5, 'left arrow turns left');
    await p.keyboard.press('r');
    await p.waitForTimeout(500);
    await advance(p, 0.1);
    assert.equal(await world(p), 'cab');
    return p;
  },

  async 'dialogs: focus goes in, Esc closes, the world waits'() {
    const p = await open();
    await enter(p);
    await p.click('#btn-menu');
    assert.equal(await p.evaluate(() => document.activeElement.closest('dialog')?.id), 'menu');
    assert.equal(await p.evaluate(() => window.__app.hud.paused), true);
    await p.keyboard.press('Space'); // activates Close, not a jump
    assert.equal(await p.locator('#menu').isVisible(), false);
    await p.keyboard.press('h');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#menu').isVisible(), false);
    // the browser reports the close, which hands focus back, a moment after the dialog hides
    await p.waitForFunction(() => document.activeElement?.id === 'gl', null, { timeout: 5000 });
    return p;
  },

  async 'mouse: walk by clicking, without dragging'() {
    const p = await open();
    await enter(p);
    await p.evaluate(() => window.__app.app.elevator.press('OPEN'));
    await advance(p, 2.5);
    await p.mouse.click(400, 270);
    await advance(p, 4);
    assert.notEqual(await world(p), 'cab');
    const at = () => p.evaluate(() => window.__app.player.pos.toArray());
    const a = await at();
    await p.mouse.click(520, 400);
    await advance(p, 3);
    const b = await at();
    assert.ok(Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.8, 'moved to the clicked spot');
    return p;
  },

  async 'a second button changes course mid-ride'() {
    const p = await open({ floors: 'L,9,12' });
    await enter(p);
    await p.evaluate(() => window.__app.app.elevator.press('12'));
    await advance(p, 1.5);
    await p.evaluate(() => window.__app.app.elevator.press('9'));
    await advance(p, 0.1);
    assert.equal(await text(p, '#loc .count'), 'Riding to floor 9');
    await advance(p, 6);
    assert.equal(await text(p, '#loc .name'), 'The Mirror Flats');
    return p;
  },

  async 'standing in the doorway: told why, then the ride continues'() {
    const p = await open();
    await enter(p);
    await p.evaluate(() => window.__app.app.elevator.press('OPEN'));
    await advance(p, 2.5);
    await p.evaluate(() => { window.__app.player.pos.z = 0.3; window.__app.app.elevator.press('9'); });
    await advance(p, 0.5);
    assert.equal(await text(p, '#toast'), 'Step back from the doorway so the doors can close.');
    await advance(p, 2);
    await p.evaluate(() => { window.__app.player.pos.z = 1.3; });
    await advance(p, 0.2);
    assert.equal(await p.locator('#toast').textContent(), '');
    await advance(p, 9);
    assert.equal(await text(p, '#loc .name'), 'The Mirror Flats');
    return p;
  },

  async 'choosing a floor while away returns you to the elevator first'() {
    const p = await open({ floors: 'L,9,12' });
    await enter(p);
    await p.evaluate(() => { const { app, player } = window.__app; const f = app.floors.find((x) => x.id === '12'); app.elevator.recall(); player.setWorld(f.world, player.pos.clone().set(0, 0, -3), 0); });
    await advance(p, 0.1);
    assert.equal(await p.locator('#btn-return').isVisible(), true);
    await p.click('#btn-floors');
    await p.click('#floor-list button:has-text("The Mirror Flats")');
    await p.waitForTimeout(500);
    await advance(p, 9);
    assert.equal(await text(p, '#loc .name'), 'The Mirror Flats');
    assert.equal(await world(p), 'cab');
    return p;
  },

  async 'the call button works after taking a doorway between floors'() {
    const p = await open({ floors: 'L,9,12' });
    await enter(p);
    await p.evaluate(() => {
      const { app, player } = window.__app;
      const [nine, twelve] = ['9', '12'].map((id) => app.floors.find((f) => f.id === id));
      app.elevator.linkTo(twelve); app.elevator.state = 'open'; app.elevator.doorRaw = 1; // the car waits, open, at 12
      player.setWorld(nine.world, player.pos.clone().set(0, 0, -3), 0);
      app.elevator.call(nine);
    });
    await advance(p, 8);
    assert.deepEqual([await state(p), await p.evaluate(() => window.__app.app.elevator.current.id)], ['open', '9']);
    return p;
  },

  async 'progress and settings survive a reload'() {
    const context = await browser.newContext({ viewport: { width: 800, height: 500 } });
    let p = await open({ context });
    await enter(p);
    await p.click('#btn-floors');
    await p.click('#floor-list button:has-text("The Mirror Flats")');
    await advance(p, 6);
    await p.keyboard.press('m');
    await p.close();
    p = await open({ context });
    await enter(p);
    assert.equal(await text(p, '#loc .count'), '2 of 2 floors visited');
    assert.equal(await p.getAttribute('#btn-sound', 'aria-pressed'), 'false');
    await p.click('#btn-menu');
    await p.click('#btn-reset');
    await advance(p, 0.1);
    assert.equal(await text(p, '#loc .count'), '1 of 2 floors visited');
    return p;
  },

  async 'floor 13 can be skipped at every stage'() {
    const p = await open();
    await enter(p);
    for (const sec of [1, 7, 14, 30, 48, 62]) {
      await p.evaluate(() => { window.__app.app.elevator.revealThirteen(); window.__app.app.elevator.press('13'); });
      await advance(p, sec);
      assert.equal(await state(p), 'finale', `running at ${sec}s`);
      await p.click('#btn-skip');
      await p.waitForTimeout(450);
      await advance(p, 3);
      assert.equal(await state(p), 'open', `lobby after skipping at ${sec}s`);
      const left = await p.evaluate(() => { const { app, post } = window.__app; return [app.finale.root.visible, app.cab.unfold, app.cab.root.parent === app.cabWorld.scene, app.cab.root.scale.x, app.cabWorld.scene.fog.density, post.uniforms.uGlitch.value, app.finale.tweens.length, app.elevator.cabPortal.maxDepth]; });
      assert.deepEqual(left, [false, 0, true, 1, 0, 0, 0, 3], `nothing left over after ${sec}s`);
      await p.evaluate(() => window.__app.app.elevator.press('CLOSE'));
      await advance(p, 2);
    }
    assert.equal(await p.locator('#btn-floors').isVisible(), true);
    return p;
  },

  async 'floor 13 plays to the end by itself'() {
    const p = await open();
    await enter(p);
    await p.evaluate(() => { window.__app.app.elevator.revealThirteen(); window.__app.app.elevator.press('13'); });
    await advance(p, 80);
    assert.equal(await state(p), 'finale');
    const said = await advanceAndRead(p, 32, '#toast');
    assert.equal(await state(p), 'open');
    assert.equal(await text(p, '#loc .name'), 'The Lobby');
    assert.match(said, /^You found floor 13\./);
    return p;
  },

  async 'reduced motion: from the system setting, with no shake, glitch or long camera move'() {
    const p = await open({ reducedMotion: 'reduce' });
    await enter(p);
    assert.equal(await p.locator('#menu [data-setting="calm"]').isChecked(), true);
    await p.evaluate(() => { window.__app.app.elevator.revealThirteen(); window.__app.app.elevator.press('13'); });
    let max = 0;
    for (let i = 0; i < 12; i++) { await advance(p, 0.6); max = Math.max(max, await p.evaluate(() => window.__app.post.uniforms.uGlitch.value)); }
    assert.equal(max, 0);
    const said = await advanceAndRead(p, 55, '#toast');
    assert.equal(await state(p), 'open', 'the calm version ends by itself');
    assert.match(said, /^You found floor 13\. 1 floor left to visit\.$/);
    return p;
  },

  async 'no audio: the elevator still works and announcements are captions'() {
    const p = await open({ init: () => { delete window.AudioContext; delete window.webkitAudioContext; } });
    await enter(p);
    assert.equal(await text(p, '#toast'), 'Sound is not available here. Announcements appear as captions.');
    await p.evaluate(() => window.__app.app.elevator.press('9'));
    await advance(p, 6);
    await p.waitForFunction(() => document.querySelector('#caption').textContent === 'Floor nine. The Mirror Flats.');
    p.errors = p.errors.filter((e) => !/^audio/.test(e)); // the one we caused
    return p;
  },

  async 'no WebGL: says what is wrong and what to do'() {
    const p = await open({ init: () => { HTMLCanvasElement.prototype.getContext = () => null; } });
    await p.waitForSelector('#fail:not([hidden])');
    assert.equal(await text(p, '#fail h1'), "This browser can't show the elevator");
    assert.equal(await p.locator('#fail-btn').isVisible(), true);
    p.errors = [];
    return p;
  },

  async 'lost graphics connection: offers a reload'() {
    const p = await open();
    await enter(p);
    await p.evaluate(() => document.getElementById('gl').dispatchEvent(new Event('webglcontextlost')));
    assert.equal(await text(p, '#fail h1'), 'The 3D view stopped');
    p.errors = [];
    return p;
  },

  async 'phone: targets are large enough and messages never overlap'() {
    const p = await open({ phone: true });
    await p.waitForSelector('#start.ready', { timeout: 60000 });
    await p.tap('#start-btn');
    await advance(p, 0.2);
    await p.evaluate(() => { const h = window.__app.hud; h.toast('A button for floor 13 has appeared.'); h.caption('Floor twelve. Low Orbit. Gravity is not included.', 9); });
    const r = await p.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const rows = ['#toast', '#caption', '#coach', '#dock-row'].map((s) => box(document.querySelector(s))).filter((b) => b.height);
      const overlap = rows.some((b, i) => i && b.top < rows[i - 1].bottom - 0.5);
      const small = [...document.querySelectorAll('#hud button')].filter((b) => box(b).width && (box(b).width < 44 || box(b).height < 44)).map((b) => b.id);
      return { overlap, small, n: rows.length, wide: document.documentElement.scrollWidth > innerWidth, zoom: document.querySelector('meta[name=viewport]').content };
    });
    assert.deepEqual([r.overlap, r.small, r.n, r.wide], [false, [], 4, false]);
    assert.doesNotMatch(r.zoom, /user-scalable=no/);
    await p.tap('#btn-floors');
    await p.tap('#floor-list button:has-text("The Mirror Flats")');
    await advance(p, 0.2);
    assert.equal(await text(p, '#loc .count'), 'Riding to floor 9');
    return p;
  },
};

let failed = 0;
const queue = Object.entries(checks).filter(([name]) => !only.length || only.some((o) => name.includes(o)));
await Promise.all(Array.from({ length: Number(process.env.JOBS || 3) }, async () => {
  for (let c; (c = queue.shift());) {
    const [name, run] = c;
    const t0 = Date.now();
    try {
      const page = await run();
      assert.deepEqual(page.errors, [], 'console errors');
      await page.context().close();
      console.log(`pass  ${name}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message.split('\n').slice(0, 8).join('\n      ')}`); }
  }
}));
await browser.close();
process.exit(failed ? 1 : 0);
