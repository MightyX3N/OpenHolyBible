import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';

const shared = fileURLToPath(new URL('../shared', import.meta.url));

export default defineConfig({
  plugins: [svelte()],
  resolve: { alias: { $shared: shared } },
  build: { outDir: '../server/public', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { fs: { allow: ['.', shared] }, proxy: { '/api': process.env.API_URL || 'http://localhost:8080' } },
});
