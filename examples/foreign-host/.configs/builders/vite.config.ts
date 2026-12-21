import { foreignContract } from '@venizia/ardor/vite';
import { IgnisArtifactsVitePlugin } from '@venizia/ignis-boot/vite';
import react from '@vitejs/plugin-react';
import { ShellContract } from 'foreign-host/contract';
import { defineConfig } from 'vite';

export default defineConfig({
  // Lists the decorated classes of this src only: the host registers none of a remote's.
  plugins: [
    IgnisArtifactsVitePlugin.create(),
    react(),
    foreignContract({ contract: ShellContract }),
  ],
  server: { port: 5173, strictPort: true },
  preview: { port: 5173, strictPort: true },
  build: { target: 'esnext' },
});
