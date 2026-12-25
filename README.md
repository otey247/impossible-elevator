# The Impossible Elevator

**Ride a small elevator to places that could not fit inside the building.**

Press a floor button and the doors open on a redwood forest, a sunken temple or a station deck above the Earth. Each doorway is a live view of the place behind it, so you can walk straight through without a loading screen or a cut. Stay for a while and each place does something it should not be able to do. After you visit three floors, a button for floor 13 appears.

**Built for:** anyone with a browser and a few minutes, and developers interested in portal rendering with Three.js.

[Report an issue](https://github.com/otey247/impossible-elevator/issues) · [Architecture](docs/architecture.md) · [How to add a floor](docs/FLOOR_GUIDE.md)

## See it in action

![Inside the elevator at floor 7. The doors are open on the sea floor, and an amber eye as tall as the doorway looks in, with the lit elevator mirrored in its pupil](docs/readme/assets/hero.webp)

| Choose a floor | Floor 2, The Old Growth |
| --- | --- |
| ![The floor list with nine floors from 44 to -3, showing which are visited, which is new and where you are](docs/readme/assets/feature-floor-list.webp) | ![Floating in the middle of a forest that has rolled into a tube, with treetops pointing inward on every side and the sun at the far end](docs/readme/assets/feature-old-growth.webp) |
| **The Lobby** | **Floor 9, The Mirror Flats** |
| ![A rainy avenue seen through a tall lobby window. The street curves up and runs overhead with its traffic and neon signs](docs/readme/assets/feature-lobby.webp) | ![A night city standing on the horizon of a flooded salt flat that still mirrors a sunset, with a table, two chairs and a flamingo upside down in the water](docs/readme/assets/feature-mirror-flats.webp) |
| **Floor 12, Low Orbit** | **Floor 21, The Infinite Library** |
| ![Space seen from a station deck on floor 12. A lit elevator car hangs among the stars, and the Earth floats inside it like a ball](docs/readme/assets/feature-low-orbit.webp) | ![A whale made of books swims through the library atrium on floor 21, close enough to look the visitor in the eye](docs/readme/assets/feature-library.webp) |
| **Floor 13, after three floors** | **On a phone** |
| ![The unfolded elevator on floor 13, surrounded by a city of steel elevator shafts with lit doorways and a mirror-like ground](docs/readme/assets/feature-floor-13.webp) | ![Three phone screens: the start screen, the doors open on floor 2, and the floor list](docs/readme/assets/feature-phone.webp) |

A complete visit:

1. Select **Enter the elevator**, then a button on the wall or **Choose a floor**.
2. When the doors open, walk out and look around. Wait: the impossible part starts a few seconds after you arrive.
3. Select **Return to the elevator** from anywhere to continue.
4. After three floors, ride to floor 13. The sequence runs for about 85 seconds and can be skipped.

## Key capabilities

- **Eight floors and a hidden ninth:** a lobby, forest, sea floor, salt flat, orbit, library, polar night, the same elevator decades later, and floor 13.
- **An impossible moment on every floor:** the forest rolls up into a tube around you, the city folds over the lobby, the library's books become a whale, and the old elevator grows new again.
- **Continuous doorways:** the view through every door is the real place behind it, seen from where you stand. Six floors also connect directly to each other.
- **A way to play for each input:** mouse, keyboard alone, touch, or single clicks without dragging.
- **Light that behaves like light:** sun shafts, sea haze and lamplight fill each place, floors reflect the room above them, and every world keeps its own exposure when seen through a door.
- **Sound that follows the doors:** each floor is heard through the doorway before you walk in. Recorded announcements have captions.
- **Comfort settings:** reduce motion and flicker, captions, sound and look speed. The first follows your system setting until you change it.
- **One file to share:** the build is a single HTML page of about 13 MB with all code, sound, models and textures inside.

## Quick start

To play without installing anything, download [build/impossible-elevator.html](build/impossible-elevator.html) and open it in a browser.

To run it from source:

```bash
git clone https://github.com/otey247/impossible-elevator.git
cd impossible-elevator
npm install
npm run dev
```

**Expected result:** the terminal prints `Local: http://127.0.0.1:5173/`. Open that address, wait for the floors to load, and **Enter the elevator** appears.

For versions and browser requirements, see [Prerequisites and compatibility](#prerequisites-and-compatibility).

## Prerequisites and compatibility

| Requirement | Supported version or configuration |
| --- | --- |
| Node.js | 20.19 or later, or 22.12 or later (required by Vite 8). Checked with 22.23 |
| Package manager | npm, using the included `package-lock.json` |
| Browser | WebGL 2 with a stencil buffer. Checked in Chromium. Firefox and Safari have not been checked |
| Graphics | A dedicated or recent integrated GPU is recommended. Resolution, then detail, drops automatically when the frame rate stays below 40 |
| Services | None |

Three.js is held to version 0.186 because the portal cameras depend on how that version builds view matrices. See [Portal cameras](docs/architecture.md#portal-cameras) before upgrading.

## Architecture

![Architecture diagram: the interface and the player drive the elevator, which links the car door to one of eight floors. The portal renderer draws the car and the linked floor, and audio follows the same link](docs/readme/assets/architecture.svg)

The elevator is a state machine that decides which floor sits behind the car door. The renderer masks each visible doorway into the stencil buffer and draws the linked world through a matching camera, up to three doorways deep. The player moves between worlds by crossing a doorway plane, so there is nothing to load on the way. Light, haze and color are worked out per pixel for the world each pixel belongs to.

For component responsibilities and decisions, see [Architecture](docs/architecture.md). For lighting and image quality, see [Graphics and light](docs/graphics.md).

## Development and testing

```bash
npm run build              # writes dist/index.html
npm run preview            # serves the build at http://127.0.0.1:4173
```

With the preview running, use a second terminal:

```bash
npm test                   # what a visitor can do, on desktop, phone and by keyboard
npm run test:tour          # every floor from the car and from outside, with draw calls
npm run test:playthrough   # one full visit, including floor 13
```

**Tests:** the scripts in `scripts/` drive the real app in Google Chrome with software rendering, so they do not need a GPU. Set `CHROME=/path/to/chrome` to use another Chromium build. They check behavior and console errors. They do not measure frame rate on real hardware.

**README images:** `npm run screenshots` captures them from the running app into `shots/readme/`.

**Development conventions:** read [Contributing](CONTRIBUTING.md) before submitting a change.

## Configuration and security

There are no environment variables, accounts or servers. URL flags change what loads, which is useful during development:

| Flag | Required | Purpose |
| --- | --- | --- |
| `?only=2,7` | No | Load only these floors |
| `?floor=21` | No | Start in the elevator at this floor with the doors open |
| `?at=21` | No | Start standing on this floor |
| `?q=low` | No | Simplest lighting, at one pixel per CSS pixel. Also `medium` and `high` |

**Stored data:** settings and visited floors are kept in this browser's local storage. **Clear visited floors** in the menu resets the visits. The app does not send them anywhere.

**Outside requests:** the page asks Google Fonts for two typefaces. Without them it uses system fonts and works the same.

See [Configuration](docs/configuration.md) for every flag and setting.

## Documentation and support

- [Architecture and technical decisions](docs/architecture.md)
- [Graphics, light and asset credits](docs/graphics.md)
- [Configuration reference](docs/configuration.md)
- [Troubleshooting](docs/troubleshooting.md)
- [How to add a floor](docs/FLOOR_GUIDE.md)
- [UX review](docs/ux/review.md) and [copy changes](docs/ux/copy-changes.md)
- [Issue tracker](https://github.com/otey247/impossible-elevator/issues)

## Contributing

This is a private repository. Collaborators can open a pull request against `main`. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, conventions and checks.

## License

No license file has been added, so reuse outside this repository needs the owner's permission. The `license` field in `package.json` is npm's default value.
