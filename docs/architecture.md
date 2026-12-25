# Architecture

The app is one page with no server. Vite bundles the source, recorded sound, models and textures into a single HTML file.

![Architecture diagram: the interface and the player drive the elevator, which links the car door to one of eight floors. The portal renderer draws the car and the linked floor, and audio follows the same link](readme/assets/architecture.svg)

## Components

| Component | Source | Responsibility |
| --- | --- | --- |
| Main loop | `src/main.js` | Loads the floors, steps the simulation, draws, adapts quality, reports failures |
| Interface | `src/ui/` | Start screen, floor list, menu, captions, messages. Plain HTML over the canvas |
| Settings | `src/core/settings.js` | Preferences and visited floors, saved in the browser |
| Player | `src/core/player.js` | Look, walk, swim and low gravity, collisions, pressing, crossing doorways |
| Elevator | `src/cab/elevator.js` | Buttons, doors, rides, announcements, the reveal of floor 13 |
| Car | `src/cab/cab.js` | The elevator model, button panel and floor indicator. `traces.js` leaves a little of each visited floor behind |
| Shaft | `src/cab/shaft.js` | What goes by outside the door windows during a ride |
| Portals | `src/core/portal.js`, `renderer.js` | Doorway geometry and stencil passes |
| Image | `src/core/post.js` | Contact shading, volumetric light, bloom and per-world color. See [Graphics and light](graphics.md) |
| Bounced light | `src/core/gi.js`, `room.js` | Baked light grids and reflections for the interiors |
| Impossible moments | `src/core/moment.js`, `bend.js` | When the strange thing on each floor happens, and the bending of whole worlds |
| Preparation | `src/core/warm.js` | Compiles floors ahead of time, sends their images during the ride and gives them back later |
| Floors | `src/floors/` | One module per floor. See the [floor guide](FLOOR_GUIDE.md) |
| Doorways | `src/core/doorways.js`, `landing.js` | Doors between floors (2 and 7, 9 and 12, 21 and 44) and the elevator door on each floor |
| Floor 13 | `src/finale/` | The unfolding car, the endless building, and the way out of the sequence |
| Audio | `src/core/audio.js`, `voice.js` | Spatial sound per world, routed through open doors. Recorded lines with captions |

## How a ride works

1. A press on the panel or in the floor list calls `requestFloor`. Pressing a different button during the ride changes the destination.
2. The doors close and the car rides for three to seven seconds, depending on distance. The destination is made ready meanwhile, and the car slows down if that takes longer.
3. On arrival, `linkTo` connects the car's door portal to the landing portal of the new floor.
4. The doors open. The renderer now draws that floor through the doorway, and its sound fades up with the opening.
5. When the player's eye crosses the doorway plane, position, view and velocity are carried into the other world in the same frame.

`recall` puts the player back in the car at the floor they are on. The floor list uses it when a floor is chosen from outside.

## Portal rendering

For each visible doorway the renderer writes its shape into the stencil buffer, clears depth inside it and draws the linked world with a camera moved through the doorway. An oblique near plane removes anything between that camera and the opening. The steps repeat for doorways seen through doorways, to a depth of three. Floor 13 raises the limit to seven. Mirrors use the same path with a reflected camera.

## Portal cameras

In Three.js r186, `Camera.updateMatrixWorld` removes scale from the view matrix. That cancels the reflection of a mirror. Portal cameras therefore set `matrixWorldAutoUpdate = false` and manage their own matrices. Check mirrors and the car's back wall after any Three.js upgrade.

## Light count

Adding or removing a light makes Three.js recompile every material, which shows as a pause. Lights stay in their scene and change intensity. To hide a group that holds lights, hide its meshes.

## Floor 13

The sequence is a list of waits and tweens on the simulation clock. `skip` drops whatever is pending, calls `_restore` to undo every change to the car, lights, fog and sound, and opens the doors at the lobby. The normal ending and the reduced-motion version use the same two functions.

## Voice

The lines in `scripts/voice/lines.json` were generated with Kokoro-82M (voice `af_heart`, speed 0.92) by `scripts/voice/gen_voice.py`, processed by `proc.py` and stored in `src/assets/voice/`.
