import { cloudflare } from '@cloudflare/vite-plugin';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  appType: 'mpa',
  plugins: [preact(), cloudflare()],
  environments: {
    client: {
      build: { rollupOptions: { input: { index: 'index.html', overlay: 'overlay.html' } } },
    },
    worker: { build: { sourcemap: true } },
  },
});
