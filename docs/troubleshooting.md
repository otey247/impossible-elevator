# Troubleshooting

## "This browser can't show the elevator"

The browser did not provide WebGL 2. Turn on hardware acceleration in the browser settings and restart it. On Linux and in virtual machines, check `chrome://gpu` for the reason.

## "The 3D view stopped"

The browser closed its graphics connection, usually because the device ran low on memory or the graphics driver restarted. Reload the page. Closing other 3D tabs helps on phones.

## The picture is soft or slow

Resolution drops in steps when the frame rate stays below 40. To start at the lowest resolution, add `?q=low` to the address. A smaller window also helps.

## There is no sound

Check the sound button at the top right and the browser tab. Browsers start sound only after a click, so `?autostart` is always silent. If the browser blocks audio, the app says so and shows captions.

## Floor 13 is not on the panel

It appears about nine seconds after you arrive at your third floor, not counting the lobby. **Clear visited floors** in the menu hides it again.

## `npm test` cannot find a browser

The scripts look for Google Chrome. To use another Chromium build, run `CHROME=/path/to/chrome npm test`.

## `npm test` reports `ERR_CONNECTION_REFUSED`

The tests need the built app to be running. Start `npm run build` and `npm run preview` first. For a different address, set `BASE`.
