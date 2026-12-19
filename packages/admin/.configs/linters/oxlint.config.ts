import { NamingConventionRule, ReactLintConfig } from '@venizia/dev-configs/linters';

export default ReactLintConfig.create({
  rules: { 'typescript/no-deprecated': 'error' },
  overrides: [
    {
      // ra-core names the keys of its messages (`ra.action.add_filter`, `ra.page.not_found`, ...), so a
      // locale bundle spells them in snake_case. Every other name in these files follows the house rule.
      files: ['**/src/i18n/locales/**/*.ts'],
      rules: {
        [NamingConventionRule.NAME]: NamingConventionRule.build({
          extraSelectors: [
            {
              selector: 'objectLiteralProperty',
              filter: { regex: '^[a-z0-9]+(_[a-z0-9]+)+$', match: true },
              format: ['snake_case'],
            },
          ],
        }),
      },
    },
  ],
});
