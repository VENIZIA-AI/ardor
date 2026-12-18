import type { IForeignDoMountOptions } from '@venizia/ardor/remote';
import { ShellCommands, ShellEvents, ShellThemes } from 'foreign-host/contract';
import { useEffect, useState } from 'preact/hooks';

import './counter.css';

export const Counter = (props: { ipc?: IForeignDoMountOptions['ipc'] }) => {
  const { ipc } = props;
  const [theme, setTheme] = useState<string>(ShellThemes.LIGHT);
  const [token, setToken] = useState('');

  useEffect(() => {
    return ipc?.listen({
      event: ShellEvents.THEME_CHANGED,
      handler: ({ data }) => {
        const mode = Reflect.get(Object(data), 'mode');

        if (ShellThemes.isValid(mode)) {
          setTheme(mode);
        }
      },
    });
  }, [ipc]);

  const askToken = async (): Promise<void> => {
    try {
      const result = await ipc?.invoke({ command: ShellCommands.GET_AUTH_TOKEN });

      setToken(String(Reflect.get(Object(result), 'token') ?? 'No channel is open'));
    } catch (error) {
      setToken(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <section class={theme === ShellThemes.DARK ? 'dark' : ''}>
      <div class="card">
        <h2>Counter (Preact remote)</h2>
        <p>Counter theme: {theme}</p>
        <button type="button" onClick={askToken}>
          Ask the host for a counter token
        </button>
        <p>{token}</p>
      </div>
    </section>
  );
};
