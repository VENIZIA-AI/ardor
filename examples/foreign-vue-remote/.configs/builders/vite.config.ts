import { federation } from '@module-federation/vite';
import { foreignScope } from '@venizia/ardor/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const PORT = 5175;

// Chunks load from the remote's origin, not the host's page: the base is absolute.
const ORIGIN = `http://localhost:${PORT}`;

export default defineConfig({
  base: `${ORIGIN}/`,
  server: { port: PORT, strictPort: true, origin: ORIGIN, cors: true },
  preview: { port: PORT, strictPort: true, cors: true },
  build: {
    target: 'esnext',
    rollupOptions: { input: { main: 'index.html', framed: 'framed.html' } },
  },
  plugins: [
    foreignScope({ name: 'stock' }),
    vue(),
    federation({
      name: 'stock',
      manifest: true,
      dts: false,
      shared: {},
      exposes: { './application': { import: './src/expose.ts', cssInjection: 'manual' } },
    }),
  ],
});
