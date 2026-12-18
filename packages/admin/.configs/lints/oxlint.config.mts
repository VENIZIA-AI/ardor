import { defineConfig } from 'oxlint';
import { ReactOxlintConfig } from '@venizia/dev-configs/linters/oxlint';

const base = ReactOxlintConfig.create();

export default defineConfig({
  ...base,
  overrides: [
    ...(base.overrides ?? []),
    { files: ['**/*.{ts,tsx,mts,cts}'], rules: { 'typescript/no-deprecated': 'error' } },
  ],
});
