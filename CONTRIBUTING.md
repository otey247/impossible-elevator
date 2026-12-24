# Contributing

## Set up

Follow the [quick start](README.md#quick-start), then work on a branch and open a pull request against `main`.

## Before you open a pull request

```bash
npm run build
npm run preview
```

In a second terminal, run `npm test`. If you changed a floor, also run `ONLY=<floor ids> npm run test:tour`. If you changed the elevator or floor 13, run `npm run test:playthrough`.

If you changed how something looks, capture it with `node scripts/look.mjs shots/look <floor ids>`. If you moved a lamp or a wall in the lobby, the library or either elevator, bake its light again. Both are described in [Graphics and light](docs/graphics.md).

Then copy the build to `build/impossible-elevator.html`, so the file in the repository matches the source.

## Interface and copy

The interface follows the human-centered application design standard in [design-agent-skills-marketplace](https://github.com/otey247/design-agent-skills-marketplace). In practice:

- Every action on the panel is also available from the floor list, by keyboard and by touch.
- Amber marks the current floor. Nothing else uses it.
- State is shown in words as well as color.
- Messages say what happened and what to do next. A message about something still in the way stays until it is cleared.
- Moving lights change fewer than three times a second. Anything that shakes, sways or flickers checks `settings.calm`.
- Captions match the recorded words exactly. To change a spoken line, record it again with `scripts/voice/`.

## Floors

[The floor guide](docs/FLOOR_GUIDE.md) describes what a floor module must provide.

## README images

Images in the README come from the running app. Capture new ones with `npm run screenshots` when the interface changes, convert them to WebP and check the README with:

```bash
python3 scripts/validate_readme.py README.md --check-linked-docs
```
