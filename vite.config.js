import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** three.js compiles shaders ahead of time as if no room had baked light (it overlooks light grids there): teach it. */
const compileWithLightGrids = {
  name: 'compile-with-light-grids',
  transform(code, id) {
    if (!/three\.module\.js/.test(id)) return null;
    const at = 'targetScene.traverseVisible( function ( object ) {';
    if (!code.includes(at)) throw new Error('three.js has changed: check WebGLRenderer.compile() and vite.config.js');
    return { code: code.replace(at, `${at} if ( object.isLightProbeGrid ) currentRenderState.pushLightProbeGrid( object );`), map: null };
  },
};

export default defineConfig({
  plugins: [compileWithLightGrids, viteSingleFile()],
  optimizeDeps: { exclude: ['three'] }, // so that the change above also reaches the development server
  build: { target: 'es2020', assetsInlineLimit: 100000000, chunkSizeWarningLimit: 100000 },
  server: { host: '127.0.0.1', port: 5173 },
});
