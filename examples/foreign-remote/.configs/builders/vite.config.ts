import { federation } from '@module-federation/vite';
import tailwindcss from '@tailwindcss/vite';
import { foreignScope } from '@venizia/ardor/vite';
import { IgnisArtifactsVitePlugin } from '@venizia/ignis-boot/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const PORT = 5174;

// Chunks load from the remote's origin, not the host's page: the base is absolute.
const ORIGIN = `http://localhost:${PORT}`;

export default defineConfig({
  base: `${ORIGIN}/`,
  server: { port: PORT, strictPort: true, origin: ORIGIN, cors: true },
  preview: { port: PORT, strictPort: true, cors: true },
  build: {
    target: 'esnext',
    rollupOptions: {
      input: { main: 'index.html', framed: 'framed.html', adminFramed: 'admin-framed.html', local: 'local.html', shared: 'shared.html', mixedAuto: 'mixed-auto.html', mixedGroups: 'mixed-groups.html' },
    },
  },
  plugins: [
    // The probe builds once without the scope plugin to see what a local remote's CSS does in the host's own build.
    ...(process.env.LOCAL_PROBE_UNSCOPED ? [] : [foreignScope({ name: 'inventory' })]),
    IgnisArtifactsVitePlugin.create(),
    tailwindcss(),
    react(),
    federation({
      name: 'inventory',
      manifest: true,
      dts: false,
      shared: {},
      exposes: { './application': { import: './src/expose.tsx', cssInjection: 'manual' } },
    }),
  ],
});
