# Configuration

The app has no environment variables and no configuration file. Visitors change settings in the menu. Developers use URL flags.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| Sound | On | Mutes everything, including announcements. Shortcut: M |
| Captions | On | Shows announcements as text. Screen readers receive them either way |
| Reduce motion and flicker | The system setting | Removes head bob, shake, sway, flicker and image tearing. The impossible moments lose their shake and sway, and the visitor stays on the ground. Floor 13 shows a still view in place of the long camera move |
| Look speed | 100% | Scales mouse, touch and keyboard turning, from 40% to 200% |

Settings and visited floors are stored in `localStorage` under the key `impossible-elevator`. If storage is blocked, they last until the page closes. The code is in `src/core/settings.js`.

## URL flags

Combine flags with `&`, for example `?only=L,7&floor=7`.

| Flag | Purpose |
| --- | --- |
| `only=2,7` | Build only these floors. Ids are `L`, `2`, `7`, `9`, `12`, `21`, `44` and `-3` |
| `floor=21` | Start in the elevator at this floor with the doors open |
| `at=21` | Start standing on this floor |
| `pos=x,y,z`, `yaw=`, `pitch=` | Set the starting position and view, in meters and radians |
| `q=low`, `q=medium`, `q=high` | Fix the [quality level](graphics.md#quality-levels). `low` also renders at one pixel per CSS pixel |
| `ts=2` | Run time faster or slower |
| `finale` | Ride to floor 13 as soon as the elevator is entered |
| `autostart` | Skip the start screen. Sound stays off, because browsers need a click first |
| `shot` | Skip the start screen and hide the interface |
| `frozen` | Stop the clock. Tests step it with `window.__advance(seconds)` |
| `pdb` | Keep the last frame readable, for screenshots |
