# Graphics and light

How a frame is drawn, how each room is lit, and how to change either. For doorways and cameras, see [Architecture](architecture.md).

## A frame

`src/core/post.js` draws every frame in these steps:

1. **Scene.** All visible worlds are drawn through their doorways into one picture. Each pixel also stores its distance and the id of the world it belongs to.
2. **Contact shading.** Creases and corners are darkened from the stored distances.
3. **Air.** Mist, dust and sun shafts are marched through each world's own volume. Light stops at the doorway it is seen through, so sea haze never leaks into the car.
4. **Bloom.** Bright pixels glow. The strength follows the visitor, because it belongs to the lens and not to the place.
5. **Grade.** Each pixel is exposed and colored with the look of its own world, then mapped to the screen. The forest looks the same from the car as it does from inside.
6. **Finish.** Edges are smoothed, and a little grain hides banding in dark skies.

A world describes its look with plain fields:

```js
world.exposure = 0.9;
world.bloom = { strength: 0.3, radius: 0.6, threshold: 1.0 };
world.grade = { contrast: 1.1, saturation: 1.05, shadows: new THREE.Color(0.94, 0.99, 1.08), highlights: WHITE, ao: 1, aoRadius: 0.7 };
world.volume = { far: 42, steps: 28, light: sun, uniforms: {}, glsl: 'vec4 volumeAt(vec3 p, vec3 dir) { ... }' };
```

`volumeAt` returns light in `rgb` and density in `a`. If `light` is a directional light with shadows, `sunVisible(p)` says whether a point is lit.

## Bounced light

The lobby, the library, the elevator and the old elevator use light that was worked out ahead of time. A grid of points through the room stores the light arriving from every direction, after it has bounced between walls. `src/core/gi.js` adds it to every lit material and dims reflections where the room is dark.

Bake it again after moving a lamp, a wall or a large object in one of those rooms:

```bash
CHROME=/path/to/chrome PASSES=3 node scripts/bake/gi.mjs L      # or 21, cab
CHROME=/path/to/chrome node scripts/bake/abandoned/light.mjs    # the old elevator: one grid for each of its lamps
```

The scripts write `src/assets/<room>/light.bin`. Each pass adds one bounce. Without a GPU, the elevator takes about a minute and the lobby and library about five.

What polished surfaces in these rooms reflect is a small baked picture of the room, loaded by `src/core/room.js`. Taking those pictures while the page loads would compile every shader before the first frame. Take them again when a room changes much:

```bash
CHROME=/path/to/chrome node scripts/bake/rooms.mjs L            # or 21, -3, cab
```

## Mirrors

The lobby floor, the puddles in the old elevator and the ground of floor 13 are real reflections. Each is a doorway linked to itself just under a see-through surface. `distanceOnly` gives that surface a distance, so haze and contact shading stop at the floor.

## Worlds that bend

`src/core/bend.js` curls a floor up while it is drawn: the forest rolls into a tube, and the avenue outside the lobby folds overhead. The bend is added to every vertex shader, so ground, trees, buildings and doorways move together, and the air follows. Shadows, sound and collisions stay in the flat world. See [Bending the world](FLOOR_GUIDE.md#bending-the-world).

## Getting floors ready

`src/core/warm.js` keeps the first look at a floor from standing still:

1. While the start screen is up, shaders are compiled in the background, one floor at a time.
2. When a ride begins, the images of the destination and of its neighbor are sent to the graphics card, two a frame. Then the floor is drawn once at 8 x 8 pixels.
3. If the floor is still not ready halfway through the ride, the car slows down for up to eight seconds.
4. A floor that nobody has seen for 25 seconds gives its images back, unless the visitor is on it or next to it.

Three.js overlooks light grids when it compiles ahead of time, so `vite.config.js` patches that one line. The build stops with a message if a new version of Three.js no longer has it. Tests that use `?frozen` or `?shot` run without this step.

## Quality levels

| Level | Used for | What changes |
| --- | --- | --- |
| `high` | Computers | Everything on |
| `medium` | Touch screens | Fewer steps in the air, less planting, smaller maps |
| `light` | The last step down while running | Contact shading off, short volumes |
| `low` | `?q=low` only | No air, no contact shading, one grade for the whole picture |

When the frame rate stays below 40, the picture gives things up in three steps: resolution, then `medium`, then `light` with two doorways of depth instead of three. The steps are in `src/main.js`. A window larger than about 2560 x 1440 is drawn at that size and scaled up.

`?q=` picks a level and turns the steps off.

## Checking a change

```bash
node scripts/look.mjs shots/look L 21                   # fixed viewpoints on these floors
Q=medium SIZE=1920x1080 node scripts/look.mjs shots/look 7
```

The script also reports shader errors, draw calls and triangles. To see a floor at a given second of its impossible moment, add `MOMENT=2,8,15`.

## Rules that are easy to break

- **Skies test depth.** A sky that skips the depth test paints over doorways in front of it.
- **Alpha to coverage and clipping.** Three.js fades clipped edges when a material uses alpha to coverage, which leaves a seam in doorways. `post.js` turns that fade off for all materials.
- **Light count stays constant.** Change intensity instead of adding or removing lights.
- **View ids stop at 40.** A deep hall of mirrors shares the last few, so its far end uses one look.

## Baked assets and credits

Models, textures and skies in `src/assets/` were made for this project by the scripts in `scripts/bake/`, using Python, Blender as a Python module, and C++ for the clouds. The page loads nothing at run time.

The finished assets are in the repository, so you only need these tools to change one:

```bash
python3 -m pip install numpy scipy pillow bpy                # bpy needs the Python version it was built for
npm install --no-save three-globe globe.gl                   # Earth and Moon source maps
```

Run a script from the repository root. The comment at the top says what it writes. Intermediate files go to `scratch/`, which Git ignores.

One set starts from outside data. The Earth and Moon on floor 12 use NASA maps in the public domain (Blue Marble, Black Marble, clouds, topography and the lunar surface). They were taken from the example files of [three-globe](https://github.com/vasturiano/three-globe) and [globe.gl](https://github.com/vasturiano/globe.gl), then resampled and sharpened by `scripts/bake/orbit/`.

The doorways on floor 13 use small pictures of the other floors in `src/assets/finale/doors.webp`, captured with `scripts/look.mjs`.
