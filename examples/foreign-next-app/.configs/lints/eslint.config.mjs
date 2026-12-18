import { ConstClassValuesRule, LintIgnore, reactHouseConfigs } from '@venizia/dev-configs/linters';

// oxlint runs the shared rules; ESLint runs what oxlint cannot: the naming convention, the house rules,
// `no-leaked-render` and the async style (`no-inline-await`, `no-return-await`, and for hooks
// `no-async-hook-callback` and `effect-cleanup-consistency`).
export default [
  LintIgnore.eslint({ patterns: ['.next/**', 'next-env.d.ts'] }),
  ...reactHouseConfigs,
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    ignores: ['**/__tests__/**', '**/*.test.{ts,tsx}'],
    rules: {
      [ConstClassValuesRule.NAME]: ConstClassValuesRule.build(),
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
    },
  },
];
