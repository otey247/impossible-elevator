# The Impossible Elevator

A first-person Three.js (r186) experience. You stand in a small elevator cab. Each button opens the
doors onto a world that cannot physically be there, and every doorway is a live stencil portal, so
the view out of the cab is continuous with the place you walk into.

## Floors

| Button | Floor | What is there |
|---|---|---|
| L | The Lobby | Art-deco hotel lobby, rain on the street, a directory with 13 scratched out |
| 2 | The Old Growth | Redwoods, god rays, a creek; a doorway leads to 7 |
| 7 | The Deep | Sunken temple, whale, kelp, caustics; a doorway leads back to 2 |
| 9 | The Mirror Flats | Salt-flat mirror at dusk, storm clouds, a set table; a doorway leads to 12 |
| 12 | Low Orbit | Station deck over the Earth, aurora, solar wings; a doorway leads to 9 |
| 21 | The Infinite Library | Endless hexagonal galleries, a flock of flying books; a doorway leads to 44 |
| 44 | The Polar Night | Aurora over black ice, a ship frozen in place; a doorway leads to 21 |
| -3 | Decades Later | This same cab, abandoned, with a hatch open onto a 170 m shaft |
| 13 | (does not exist) | Appears after you visit three floors. The cab unfolds into an endless lattice of elevators |

Controls: drag to look around, WASD or the arrow keys to move, click a button (or aim and press E),
M to mute, H for help. Shift runs and Space jumps (a long, slow jump in orbit). Underwater, Space
and C swim up and down.

## Run, build, test

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # dist/index.html, one self-contained file (about 1.8 MB)
```

Test scripts (Playwright against `/opt/pw-browsers/chromium`; set `BASE` to a served build):

- `scripts/tour.mjs` visits every floor from the cab and from outside, and prints draw calls, triangles and console errors.
- `scripts/e2e.mjs` plays the whole thing: rides, walking out through a portal and back, the 13 reveal, the finale and the return to the lobby.
- `scripts/walk.mjs` walks out of the cab on one floor (`FLOOR=-3`).
- `scripts/shot.mjs` and `scripts/start.mjs` take single screenshots.

Debug URL flags: `?only=2,7` builds only those floors, `?at=21` starts standing in a floor,
`?floor=21` starts in the cab at that floor, and `?frozen` stops the loop so tests can step it with
`window.__advance(seconds)`.

## How it works

- `src/core/renderer.js`: recursive stencil portals. Each visible portal is masked into the
  stencil, its linked world is drawn through a virtual camera with an oblique clip plane, and this
  repeats to depth 3. Mirrors are portals linked to themselves through a reflection.
- `src/core/doorways.js` pairs the freestanding doorways between floors, and `src/core/landing.js`
  builds the elevator door on each floor's side.
- `src/finale/`: the floor 13 sequence. The cab unfolds, a second elevator arrives on its own shaft,
  and the camera zooms through a lattice of nested buildings (a Droste loop) and back into the cab.
- `src/core/audio.js`: HRTF spatial audio. Each world has its own bus, which is only connected while
  you can hear it.
- `src/floors/*`: one module per floor (see `docs/FLOOR_GUIDE.md` for the contract).
- Voice: every line in `scripts/voice/lines.json` was generated with Kokoro-82M (voice `af_heart`,
  speed 0.92) by `scripts/voice/gen_voice.py`. The lines were mastered by `proc.py` and baked
  into `src/assets/voice/`.

## Gotcha worth knowing

In three r186, `Camera.updateMatrixWorld` removes scale from the view matrix, which silently
cancels a mirror's reflection. Portal cameras set `matrixWorldAutoUpdate = false` and manage their
own matrices.
