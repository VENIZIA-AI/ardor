import { BrowserOxlintConfig } from '@venizia/dev-configs/linters/oxlint';
import { defineConfig } from 'oxlint';

// What `next build` writes.
const GENERATED = ['.next/**', 'next-env.d.ts'];

export default defineConfig(BrowserOxlintConfig.create({ ignore: GENERATED }));
