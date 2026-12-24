import { chromium } from 'playwright-core';

/** Chrome with software WebGL, so the checks run without a GPU. Set CHROME to use a specific browser binary. */
export const launch = () => chromium.launch({
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
