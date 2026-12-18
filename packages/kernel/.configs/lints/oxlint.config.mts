import { defineConfig } from 'oxlint';
import { BrowserOxlintConfig } from '@venizia/dev-configs/linters/oxlint';

const base = BrowserOxlintConfig.create();

export default defineConfig({
  ...base,
  overrides: [
    ...(base.overrides ?? []),
    { files: ['**/*.{ts,tsx,mts,cts}'], rules: { 'typescript/no-deprecated': 'error' } },
  ],
});
