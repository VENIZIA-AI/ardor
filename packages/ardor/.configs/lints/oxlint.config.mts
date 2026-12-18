import { defineConfig } from 'oxlint';
import { BrowserOxlintConfigs } from '@venizia/dev-configs/linters/oxlint';

const base = BrowserOxlintConfigs.create();

// A command line prints to the terminal: that output is what the user runs it for.
export default defineConfig({
  ...base,
  overrides: [
    ...(base.overrides ?? []),
    { files: ['**/*.{ts,tsx,mts,cts}'], rules: { 'typescript/no-deprecated': 'error' } },
    {
      files: ['**/src/codemod/cli/ardor.cli.ts', '**/src/codemod/cli/command.ts'],
      rules: { 'no-console': 'off' },
    },
  ],
});
