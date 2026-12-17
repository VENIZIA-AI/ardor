import { defineConfig } from 'oxlint';
import { ReactOxlintConfigs } from '@venizia/dev-configs/linters/oxlint';

const base = ReactOxlintConfigs.create();

export default defineConfig({
  ...base,
  overrides: [
    ...(base.overrides ?? []),
    { files: ['**/*.{ts,tsx,mts,cts}'], rules: { 'typescript/no-deprecated': 'error' } },
  ],
});
