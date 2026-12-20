import { federation } from '@module-federation/vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { foreignScope } from '@venizia/ardor/vite';
import { defineConfig } from 'vite';

const PORT = 5176;

// Chunks load from the remote's origin, not the host's page: the base is absolute.
const ORIGIN = `http://localhost:${PORT}`;

export default defineConfig({
  base: `${ORIGIN}/`,
  server: { port: PORT, strictPort: true, origin: ORIGIN, cors: true },
  preview: { port: PORT, strictPort: true, cors: true },
  build: { target: 'esnext' },
  plugins: [
    foreignScope({ name: 'tally' }),
    svelte(),
    federation({
      name: 'tally',
      manifest: true,
      dts: false,
      shared: {},
      exposes: { './application': { import: './src/expose.ts', cssInjection: 'manual' } },
    }),
  ],
});
