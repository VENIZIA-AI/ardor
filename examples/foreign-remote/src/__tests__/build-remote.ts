import { join } from 'node:path';

import { build, type Plugin } from 'vite';

// Builds the remote with its own Vite config into the folder given first. The second argument
// `changed` edits one string of the source on the way in, so the output differs; no file is touched.
const ROOT = join(import.meta.dir, '..', '..');

const [outDir, variant] = process.argv.slice(2);

const changeSource: Plugin = {
  name: 'test:change-source',
  transform(code, id) {
    return id.endsWith('/src/inventory.tsx')
      ? code.replace('Inventory (ARDOR remote)', 'Inventory (ARDOR remote, changed)')
      : undefined;
  },
};

await build({
  root: ROOT,
  configFile: join(ROOT, '.configs', 'builders', 'vite.config.ts'),
  logLevel: 'silent',
  plugins: variant === 'changed' ? [changeSource] : [],
  build: { outDir, emptyOutDir: true },
});
