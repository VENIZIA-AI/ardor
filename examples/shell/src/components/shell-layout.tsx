import { Ardor } from '@venizia/ardor';
import { LinkBase, useLocaleState, useLogout } from 'ra-core';
import type { ReactNode } from 'react';

import { Locales, ShellTestIds } from '#src/constants/shell';

export const ShellLayout = (props: { children?: ReactNode }) => {
  const entries = Ardor.useMenuEntries();
  const roles = Ardor.useRoles();
  const translate = Ardor.useTranslate();
  const translateLabel = Ardor.useUntypedTranslate();
  const [locale, setLocale] = useLocaleState();
  const logout = useLogout();
  const nextLocale = locale === Locales.ENGLISH ? Locales.VIETNAMESE : Locales.ENGLISH;

  return (
    <div>
      <header>
        <span data-testid={ShellTestIds.ROLES}>
          {translate('shell.roles')}: {[...roles].join(', ')}
        </span>{' '}
        <button
          type="button"
          onClick={() => {
            return setLocale(nextLocale);
          }}
        >
          {translate('shell.language')}
        </button>{' '}
        <button
          type="button"
          onClick={() => {
            return logout();
          }}
        >
          {translate('shell.signOut')}
        </button>
      </header>
      <nav>
        <ul data-testid={ShellTestIds.MENU}>
          {entries.map((entry) => {
            return (
              <li key={entry.to}>
                <LinkBase to={entry.to}>{translateLabel(entry.label)}</LinkBase>
              </li>
            );
          })}
        </ul>
      </nav>
      {props.children}
    </div>
  );
};
