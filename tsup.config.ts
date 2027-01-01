import { defineConfig } from 'tsup';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assetDir, readBodies, themes } from './scripts/bodies.mjs';

const ASSET_OUT = 'dist/bodies';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    lazy: 'src/lazy.ts',
    'react/index': 'src/react/index.tsx',
    'vue/index': 'src/vue/index.ts',
    'svelte/index': 'src/svelte/index.ts',
    'web-component/index': 'src/web-component/index.ts',
    'web-component/define': 'src/web-component/define.ts',
  },
  format: ['esm'],
  target: 'es2021',
  dts: true,
  clean: true,
  splitting: true,
  treeshake: true,
  sourcemap: true,
  // Framework runtimes stay (peer) dependencies of the consumer, never bundled in.
  external: ['react', 'react-dom', 'react/jsx-runtime', 'vue'],
  esbuildOptions(options) {
    options.jsx = 'automatic';
  },
  // Body images are referenced with `new URL('./bodies/<file>', import.meta.url)`,
  // which downstream bundlers (Vite/webpack5/Rollup) understand and re-emit. esbuild
  // leaves the string verbatim but does not copy the file, so we copy the bodies
  // into dist/bodies next to the chunk that resolves them. Keeps the JS engine light.
  async onSuccess() {
    // Bundling drops the directive that lets React Server Components import the
    // wrapper. Same line, so the source map still fits.
    const react = 'dist/react/index.js';
    writeFileSync(react, `'use client';${readFileSync(react, 'utf8')}`);

    mkdirSync(ASSET_OUT, { recursive: true });
    for (const body of readBodies()) {
      if (!body.ready) continue;
      for (const theme of themes) {
        const file = `${body.name}-${theme}.webp`;
        cpSync(join(assetDir, file), join(ASSET_OUT, file));
      }
    }
  },
});
