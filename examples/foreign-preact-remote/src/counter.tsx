import { type IForeignDoMountOptions, IPCChannelHandle } from '@venizia/ardor/remote';
import {
  type InventoryContract,
  ShellCommands,
  type ShellContract,
  ShellEvents,
  ShellThemes,
} from 'foreign-host/contract';
import { useEffect, useMemo, useState } from 'preact/hooks';

import './counter.css';

export const Counter = (props: { ipc?: IForeignDoMountOptions['ipc'] }) => {
  const { ipc } = props;
  const channel = useMemo(() => {
    return new IPCChannelHandle<typeof InventoryContract, typeof ShellContract>({ channel: ipc });
  }, [ipc]);
  const [theme, setTheme] = useState<string>(ShellThemes.LIGHT);
  const [token, setToken] = useState('');

  useEffect(() => {
    return channel.listen({
      event: ShellEvents.THEME_CHANGED,
      handler: ({ req }) => {
        const data = req.valid('data');
        setTheme(data.mode);
      },
    });
  }, [channel]);

  const askToken = async (): Promise<void> => {
    try {
      const result = await channel.invoke({ command: ShellCommands.GET_AUTH_TOKEN });

      setToken(result.token);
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
