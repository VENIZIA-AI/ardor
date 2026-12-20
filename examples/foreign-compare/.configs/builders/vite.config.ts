import { IgnisArtifactsVitePlugin } from '@venizia/ignis-boot/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const PORT = 5180;

export default defineConfig({
  server: { port: PORT, strictPort: true },
  preview: { port: PORT, strictPort: true },
  build: {
    target: 'esnext',
    rollupOptions: {
      input: {
        base: 'base.html',
        feature: 'feature.html',
        local: 'local.html',
        localAuto: 'local-auto.html',
        package: 'package.html',
      },
    },
  },
  plugins: [IgnisArtifactsVitePlugin.create(), react()],
});
