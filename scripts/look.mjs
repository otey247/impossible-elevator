// Fixed viewpoints on one or more floors, for judging and comparing the look of a change.
// node scripts/look.mjs <outDir> <floorId> [more ids]   env: BASE, SIZE=1280x720, Q=high|medium|low, T=seconds, MOMENT=seconds, VIEWS=json
// MOMENT jumps to that second of the floor's impossible moment (several: MOMENT=2,8,15). VIEWS adds or replaces viewpoints: '{"2":{"creek":[x,z,yaw,pitch]}}' (yaw 0 looks along -z; a fifth value sets height)
import { mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';

const VIEWS = {
  L: { arrive: [0, -3, 0, 0.05], hall: [3.5, -9, 0.5, 0.1], back: [0, -16, 3.14, 0.08] },
  2: { arrive: [0, -2.5, 0, 0.12], up: [-3.5, -8, -0.5, 0.75], floor: [2, -7, -0.9, -0.25], doorway: [-6, -15, 0.65, 0.05] },
  7: { arrive: [0, -2.5, 0, 0.1], up: [0, -6, 0.3, 0.7], ruins: [2, -14, -0.3, 0.05] },
  9: { arrive: [0, -2.5, 0, 0.06], left: [0, -4, 1.3, 0.12], right: [0, -4, -1.3, 0.12], back: [0, -10, 3.14, 0.1] },
  12: { arrive: [0, -2.2, 0, -0.1], left: [0, -2.5, 1.1, -0.15], right: [0, -2.5, -1.1, -0.1], back: [0, -3, 3.14, 0.1] },
  21: { arrive: [0, -2.5, 0, 0.05], up: [0, -3, 0, 0.7], down: [0, -3.4, 0, -0.6], stacks: [2.5, -2.5, -1.2, 0] },
  44: { arrive: [0, -2.5, 0, 0.12], ship: [4, -14, -0.2, 0.08], left: [0, -5, 1.2, 0.15], back: [0, -12, 3.14, 0.12] },
  '-3': { cab: [0, -1.2, 0, -0.05], floor: [0, -1.0, 0.4, -0.5], back: [0, -2.2, 3.14, 0] },
};
if (process.env.VIEWS) for (const [id, v] of Object.entries(JSON.parse(process.env.VIEWS))) VIEWS[id] = { ...(process.env.ONLYVIEWS ? {} : VIEWS[id]), ...v };

const [out, ...ids] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const [width, height] = (process.env.SIZE || '1280x720').split('x').map(Number);
const browser = await launch();
const page = await browser.newPage({ viewport: { width, height } });
const noise = /GPU stall|swiftshader|Automatic fallback/i, problems = new Set();
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !noise.test(m.text())) problems.add(m.text().slice(0, 1500)); });
page.on('pageerror', (e) => problems.add(e.message));
await page.goto(`${process.env.BASE || 'http://127.0.0.1:4173/'}?shot&frozen&only=${ids.join(',')}&q=${process.env.Q || 'high'}`);
await page.waitForFunction(() => window.__app?.app, null, { timeout: 100000 }).catch((e) => problems.add(e.message));
const shoot = async (name, id, view, moment) => {
  const info = await page.evaluate(async ({ id, view, T, moment }) => {
    const { app, player, post, renderer } = window.__app;
    const f = app.floors.find((x) => x.id === id), E = app.elevator;
    E.linkTo(f); E.doorRaw = 1; E.state = 'open';
    app.cab.display.set({ floor: f.label, name: f.name.toUpperCase(), dir: 0 });
    const V = player.pos.constructor;
    if (!view) { player.setWorld(app.cabWorld, new V(0, 0, 1.6), 0); player.pitch = 0; } else {
      const [x, z, yaw, pitch, y] = view, a = f.landing.anchor;
      const p = new V(x, 0, z).applyMatrix4(a);
      player.setWorld(f.world, p, 0);
      player.pos.y = y ?? (f.world.ground ? f.world.ground(p.x, p.z) : p.y);
      player.yaw = Math.atan2(a.elements[8], a.elements[10]) + yaw; player.pitch = pitch;
    }
    for (let i = 0; i < 40; i++) post._follow(0.1, player.world); // let the lens settle
    if (moment !== undefined) f.world.moment.seek(Math.max(0, moment - T));
    await window.__advance(T, 0.1);
    const r = renderer.info.render;
    return `${r.calls} calls ${(r.triangles / 1e6).toFixed(2)}M tris`;
  }, { id, view, moment, T: Number(process.env.T || 0.6) });
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92 });
  console.log(name, info);
};
const moments = process.env.MOMENT ? process.env.MOMENT.split(',').map(Number) : [undefined];
for (const id of ids) for (const m of moments) {
  const at = m === undefined ? '' : `_${m}s`;
  if (!process.env.NOCAB) await shoot(`${id}_cab${at}`, id, null, m);
  for (const [name, view] of Object.entries(VIEWS[id] || {})) await shoot(`${id}_${name}${at}`, id, view, m);
}
if (problems.size) console.log('PROBLEMS\n' + [...problems].join('\n'));
await browser.close();
