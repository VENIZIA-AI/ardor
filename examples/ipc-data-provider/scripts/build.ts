import { IgnisArtifactsPlugin } from '@venizia/ignis-boot/bun';

// The plugin serves `ignis:artifacts`: without it the built file cannot list `IPCConfiguration`.
const result = await Bun.build({
  entrypoints: ['src/index.ts'],
  outdir: 'dist',
  target: 'bun',
  plugins: [IgnisArtifactsPlugin.create()],
});

if (!result.success) {
  throw new AggregateError(result.logs, '[build] The bundle failed');
}
