import { defineConfig } from 'oxlint';
import { BrowserOxlintConfigs } from '@venizia/dev-configs/linters/oxlint';

const base = BrowserOxlintConfigs.create();

export default defineConfig({
  ...base,
  overrides: [
    ...(base.overrides ?? []),
    { files: ['**/*.{ts,tsx,mts,cts}'], rules: { 'typescript/no-deprecated': 'error' } },
  ],
});
