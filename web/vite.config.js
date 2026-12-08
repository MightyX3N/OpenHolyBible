import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';

const shared = fileURLToPath(new URL('../shared', import.meta.url));

export default defineConfig({
  plugins: [svelte()],
  resolve: { alias: { $shared: shared } },
  // older Android WebViews too (the app's own page runs in the phone's WebView)
  build: { outDir: '../server/public', emptyOutDir: true, chunkSizeWarningLimit: 900, target: ['es2020', 'chrome80', 'safari14'], cssTarget: ['chrome80', 'safari14'] },
  server: { fs: { allow: ['.', shared] }, proxy: { '/api': process.env.API_URL || 'http://localhost:8080' } },
});
