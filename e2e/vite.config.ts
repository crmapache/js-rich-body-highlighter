import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { libraryAlias } from '../vite.shared';

// Real framework apps consume the package through the same aliases as the demo.
export default defineConfig(({ mode }) => ({
  root: 'e2e',
  // Running the playground alongside these tests must not invalidate our deps.
  cacheDir: '../node_modules/.vite-e2e',
  plugins: [react(), svelte()],
  // This fixture uses Vue's render function, without @vitejs/plugin-vue.
  define: {
    __VUE_OPTIONS_API__: true,
    __VUE_PROD_DEVTOOLS__: false,
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
  },
  resolve: { alias: libraryAlias },
  // Svelte 5 is ESM. Pre-bundling it drops the mount named export.
  optimizeDeps: { exclude: ['svelte'] },
  server: { port: 5180, fs: { allow: ['..'] }, hmr: mode !== 'test' },
}));
