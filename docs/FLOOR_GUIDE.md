# Impossible Elevator: Floor Builder Guide

You are building one or more floor environments for **The Impossible Elevator**, a first-person
Three.js experience (three r186). The player stands in a tiny luxurious elevator cab
(walnut, dark satin steel, brass). Pressing a floor button closes the doors, the cab rides, a
voice announces the floor, and the doors open onto your environment. The doorway is a real
stencil-buffer portal, so the view out of the cab is spatially continuous with your world. The
player can walk out, explore, and walk back in. **Production value is paramount**: these are
the jaw-dropping moments of the experience. Treat each floor like a shipped AAA vignette.

Run `npm run dev` for a server with hot reload. Keep the code of a floor in its own module, and split
larger floors into files under `src/floors/<yourfloor>/`.

## The floor module contract

Each floor is a module in `src/floors/<name>.js` exporting `meta`, `create(ctx)` and, if it uses baked assets, an async `load(ctx)` whose result arrives as `ctx.assets`:

```js
import * as THREE from 'three';
import { World } from '../core/world.js';
import { createLanding } from '../core/landing.js';
import { skyDome, starField, clipShader, dotTexture, envFromScene } from './common.js';
import { Simplex, mulberry32, GLSL_NOISE } from '../core/noise.js';

export const meta = { id: '2', label: '2', level: 2, name: 'The Old Growth', subtitle: 'A forest older than the building', voice: '2' };

export function create(ctx) {           // ctx = { renderer, audio, camera, pmrem, hud, quality, assets }
  const world = new World(meta.id, {
    movement: 'walk',                    // 'walk' | 'swim' | 'lowg' (low gravity)
    exposure: 1.0,                       // tone-mapping exposure while the player is here
    bounds: 120,                         // max distance from origin the player can roam (XZ)
    spill: new THREE.Color(0.7, 0.9, 0.6), spillIntensity: 1.0, // light that spills into the cab when doors open
    bloom: { strength: 0.4, radius: 0.55, threshold: 1.0 },     // optional per-floor bloom
  });
  world.surface = 'leaves';              // footsteps: stone|wood|metal|grass|leaves|snow|sand|water|carpet|ice
  world.ground = (x, z) => 0;            // ground height function used for walking (must be 0 at/near the gate)
  // ... build everything with world.add(obj) ...
  world.landing = createLanding(world, new THREE.Matrix4(), { label: meta.label /*, frameMat, trimMat, doorMat */ });
  world.onUpdate((dt, t, info) => { /* animate; info = { player, camera, elevator, isCurrent, time } */ });
  ctx.audio.registerWorld(world, { reverb: { seconds: 2, decay: 3, wet: 0.2, tone: 5000 }, setup: (audio, bus) => { /* soundscape */ } });
  return world;
}
```

Keep the `meta` exactly as given in your assignment (names, labels, ids, voice keys).

### Coordinates and the elevator gate
* Units are metres. Y is up.
* `createLanding(world, anchor)` places the floor-side elevator entrance: a freestanding black
  monolithic gate (2.2 m wide, 2.9 m tall, 0.34 m deep) with landing doors, hall indicator and a
  call button. Pass the identity matrix to put it at the origin (recommended).
* With identity anchor: the doorway is at the origin in the plane z = 0. **The floor side is -z.**
  When the doors open, the player inside the cab is looking from about (0, 1.62, +1.35) toward -z
  through a 0.9 m × 2.1 m opening. **Compose your hero view for that framing**: what you see from
  inside the cab through the doorway is the first impression of your floor, and also what the
  player sees when walking out. Put the jaw-drop straight ahead (toward -z) and also reward
  turning around once outside.
* The cab does not physically exist in your world: behind the gate (z > 0) there is nothing
  but the back of the gate. Walking around the gate shows an empty doorway. That is the point.
* You may style the gate: `createLanding(world, anchor, { frameMat, trimMat, doorMat })` (e.g.
  weathered stone, ice, station hull). It already casts shadows and has colliders.
* The ground must be at y = 0 and flat within ~3 m in front of the gate so the threshold is level.

### Floor-to-floor doorways ("each floor can contain another elevator")
If your assignment asks for a doorway to another floor, declare it:
```js
world.links = [{ to: '7', anchor: new THREE.Matrix4().makeRotationY(a).setPosition(x, 0, z) }];
```
The engine builds a freestanding doorframe (1.7 m × 2.6 m, no doors, plaque naming the
destination) at that anchor (same convention: viewer side is anchor-local -z) and links it with
the matching doorway on the other floor. Looking through it shows the other floor live; walking
through teleports seamlessly. Place it 15–40 m from the gate, on flat ground (y = 0 at the
anchor, flat within 2 m), somewhere visible and intriguing. Make its approach part of your
composition. Keep 2 m clear around it.

### The impossible moment
Every floor has one thing that cannot happen, and it starts only after the visitor has had time to believe in
the place. Declare it with `src/core/moment.js`:
```js
world.moment = new Moment(world, { after: 8, length: 30, again: 60, play: (t, dt, { calm }) => { /* pose everything for second t */ } });
```
* `play` sets the state for second `t`; the moment can be entered at any second, and `t = 0` and `t = length` must
  match the resting state of the floor, so nothing jumps.
* It has to read through the car's doorway as well as from outside: many visitors watch from inside the elevator.
* `calm` is true when the visitor asked for reduced motion: move slower, without shake, flashes or sweeping turns.
* Preview it with `MOMENT=2,8,15 node scripts/look.mjs shots/look 7`.

### Bending the world

`src/core/bend.js` curls a whole floor up while it is drawn: ground, buildings, trees and doorways together.

```js
world.bend = new Bend({ across: [1, 0], keep: 4, top: 92 }); // or from: [x, z], flat: 6 to fold at a fixed place
world.bend.ahead = world.bend.behind = 1 / 54;               // in the moment's play(): rolled round a 54 m circle; 0 is flat
```

* Only the picture bends. Collisions, light, shadows and sounds stay in the flat world, and volumetric light follows.
* The ground stays level around the visitor, or around the doorway the floor is seen through, so going in and out stays
  continuous. With `from`, everything within `flat` metres of a fixed spot stays level instead.
* Skies and stars must stay put: give their material `defines: { NO_BEND: '' }` (`skyDome` and `starField` have it).
* A card that turns to the eye should use `eyeFrom(foot)` in its vertex shader instead of `cameraPosition`.
* While a floor is bent nothing on it is skipped for being out of view, so keep an eye on the triangles.
* `world.lift` holds the visitor in the air, in metres. Move it slowly, and leave it at 0 with reduced motion.

### Rendering rules (important, the portal renderer depends on them)
1. **Never set `scene.background`** (it would wipe the screen outside the portal stencil). Use
   `skyDome()` from `common.js` or your own big BackSide sphere (radius ≤ 4000, camera far is
   6000) with `depthWrite: false`, `renderOrder` very negative, `fog: false`.
2. **Every custom ShaderMaterial must support clipping**: use `clipShader({...})` from
   `common.js` (put `// @clip` in your vertex shader right after `vec4 mvPosition = ...;`), or
   set `clipping: true` and include the four clipping chunks yourself. Built-in materials
   (MeshStandardMaterial etc.) are fine. `onBeforeCompile` on built-ins is fine.
3. `scene.fog` (Fog / FogExp2) is fine and encouraged for depth. `scene.environment` is fine (use
   `envFromScene(ctx.renderer, someScene)` or `ctx.pmrem.fromScene(...)`).
4. One `DirectionalLight` with shadows is fine (`castShadow`, mapSize ≤ 2048, tight shadow
   camera around the play area). Avoid point-light shadows. Do not create extra render targets
   or reflectors (no `Reflector`, no `CubeCamera` at runtime, no extra `renderer.render` calls):
   the portal renderer renders your scene several times per frame with a stencil and a clip
   plane, and extra passes break that. Fake reflections with mirrored geometry if needed.
5. Tone mapping, haze and color grading happen per world in `src/core/post.js`; set `world.exposure`,
   `world.grade` and `world.volume` as described in [Graphics and light](graphics.md). Bloom starts at
   about 1.0 on linear HDR. Emissive values
   above ~1.5 glow. Lights use physical units (three r155+): a DirectionalLight of 2–4 is daylight.
6. Animate with `world.onUpdate`. It only runs while your floor can be seen. Use `t` (seconds).
   Shader uniforms like `uTime` get updated there.
7. `scene.matrixWorldAutoUpdate` is managed by the engine (it calls `updateMatrixWorld()` once per
   frame for you). Just move objects normally.

### Performance budget (it must run smoothly on a laptop iGPU at 1080p, and your scene is
often rendered twice per frame, once through the doorway and once directly)
* ≤ ~200 draw calls, ≤ ~1.5 M triangles visible. Use `InstancedMesh` for vegetation, rocks,
  particles, fish, books. Merge static geometry (`BufferGeometryUtils.mergeGeometries`).
* Build time ≤ ~1.5 s for your floor (procedural textures on canvas at 512–1024 px are OK).
* GPU particles (Points with a shader) rather than per-frame CPU updates of thousands of objects.
* No network assets: import baked files from `src/assets/<floor>/` with `?url` and load them in `load()`
  (see `src/core/assets.js`), or build them in code. The final build is a single self-contained HTML
  file and must stay below 16 MB.

### Collisions and movement
* `world.ground = (x, z) => height` for walkable terrain (the player snaps to it).
* `world.addCircle(x, z, r)` for trunks, rocks, pillars; `world.addBox(matrix4, sizeVec3)` for
  oriented boxes (walls, shelves). Keep colliders reasonable in number (< 400).
* `world.bounds` limits roaming radius. Make the edge feel natural (fog, terrain, water).
* `movement: 'swim'` gives 3D swimming (Space up, C down) with `world.ceiling` optional max y.
  `'lowg'` gives low gravity with floaty jumps.

### Audio (procedural, spatial, through Web Audio)
`ctx.audio.registerWorld(world, { reverb, setup })`. `setup(audio, bus)` runs once after the user
clicks Start. Helpers on `audio` (see `src/core/audio.js`):
* `audio.spatial(world, positionVec3, { refDistance, rolloff, gain })` returns `{ node, panner }`;
  connect sounds to `.node` for a positional source (HRTF). Sources are automatically
  re-projected through the elevator doorway so the player hears your floor through the open
  doors, filtered by how open they are.
* `audio.bed(world, gain)` returns a GainNode for non-positional ambience.
* `audio.noiseLoop(dest, { type:'pink'|'white'|'brown', filter, freq, Q, gain, lfoRate, lfoDepth, freqLfoRate, freqLfoDepth })` wind, surf, hiss, rumble.
* `audio.drone(dest, { freq, type, voices, detune, cutoff, gain, lfoRate })`
* `audio.bell(dest, { time, freq, dur, gain, partials })`, `audio.burst(dest, {...})`,
  `audio.chirp(dest, { time, f0, f1, dur, gain, type, fmRatio, fmDepth })`.
* `audio.every(bus, minGap, maxGap, (time) => {...})` schedules recurring events (birdsong,
  whale calls, creaks) only while the floor is audible.
* `audio.ctx` is the raw AudioContext if you need custom synthesis.
Design a rich, layered, *beautiful* soundscape (3–6 layers, several positional sources). Keep
levels moderate (beds around gain 0.05–0.2, events 0.05–0.25).

## Visual quality bar
* Think in terms of art direction: a strong palette, a clear focal point, depth layering
  (foreground / midground / background / sky), atmospheric perspective, light shafts, motion.
* Avoid primitive-looking geometry: displace, bevel, vary scale/rotation/colour per instance,
  add detail at the scale the player sees up close (the area within 5 m of the gate matters most).
* Everything should move a little: wind in foliage, particles, caustics, drifting clouds.
* Include at least one "jaw-drop" set piece per floor (something huge, alive, or impossible).
* The name/subtitle are shown on screen and announced, but the environment alone should make
  the theme instantly obvious.

## Testing (required)
A headless Chromium (software GL, slow but faithful) harness exists:
```
node scripts/shot.mjs "<query>" shots/<file>.png <waitMs>
```
`scripts/look.mjs` takes fixed viewpoints of a floor and is usually the better tool (see [Graphics and light](graphics.md)).
Query parameters:
* `floor=<id>`: player in the cab, cab at your floor, doors open (the hero view). Add `&yaw=0&pitch=0`.
* `at=<id>`: player standing on your floor 2.5 m in front of the gate, facing -z.
* `pos=x,y,z&yaw=<rad>&pitch=<rad>`: override player position/orientation in the starting world
  (yaw 0 faces -z; yaw +π/2 faces -x; yaw π faces +z).
The script prints draw calls, triangles and any console errors/warnings. **Fix every error and
warning your code causes.** Take many screenshots from different spots, look at them with the
Read tool, critique them honestly like an art director, and iterate until they look stunning.
Software rendering is slow: use waitMs 4000–8000. Use `shots/<yourfloor>_*.png` filenames.
Also verify that `npx vite build` still succeeds at the end.

When done, reply with: what you built (set pieces, sound layers), measured draw calls/triangles
from the hero view and from outside, any caveats, and the paths of your 3 best screenshots.
Do not call any `mcp__hearthbot__*` tools.
