import 'reflect-metadata';

import { ApplicationContext, ForeignShellProvider, IPCBindingKeys } from '@venizia/ardor';
import { ForeignOutlet } from '@venizia/ardor/host';
import { getError } from '@venizia/ignis-inversion';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { Application } from '#src/application';
import { ShellContract, ShellThemes, type TShellTheme } from '#src/contract';

const application = new Application();
await application.start();

const server = application.get({ key: IPCBindingKeys.SERVER });

const Shell = () => {
  const [theme, setTheme] = useState<TShellTheme>(ShellThemes.LIGHT);
  const [isShown, setIsShown] = useState(true);

  const toggle = (): void => {
    const next = theme === ShellThemes.LIGHT ? ShellThemes.DARK : ShellThemes.LIGHT;

    setTheme(next);
    server.broadcast({ configs: ShellContract.events.THEME_CHANGED, data: { mode: next } });
  };

  return (
    <main className="shell">
      <h1>ARDOR host</h1>
      <p className="shell-text">Host text: 16px, the remote&apos;s CSS does not reach it.</p>
      <button type="button" onClick={toggle}>
        Theme: {theme}
      </button>
      <button
        type="button"
        onClick={() => {
          setIsShown((shown) => {
            return !shown;
          });
        }}
      >
        {isShown ? 'Hide the remote' : 'Show the remote'}
      </button>
      <ForeignShellProvider identity={{ tenantId: 'demo', userId: 'admin' }}>
        {isShown ? <ForeignOutlet remote="inventory" basePath="/inventory" /> : null}
      </ForeignShellProvider>
    </main>
  );
};

const root = document.getElementById('root');

if (!root) {
  throw getError({ message: '[main] The page has no #root element' });
}

createRoot(root).render(
  <ApplicationContext.Provider value={{ container: application, logger: null }}>
    <Shell />
  </ApplicationContext.Provider>,
);
