import { defineConfig } from 'oxlint';
import { BrowserOxlintConfig } from '@venizia/dev-configs/linters/oxlint';

const base = BrowserOxlintConfig.create();

// The example is a script whose output is what it shows.
export default defineConfig({
  ...base,
  overrides: [
    ...(base.overrides ?? []),
    { files: ['**/src/index.ts'], rules: { 'no-console': 'off' } },
  ],
});
