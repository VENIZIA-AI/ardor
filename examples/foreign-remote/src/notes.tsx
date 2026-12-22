import { useEffect, useState } from 'react';

import { useInventoryToShellChannel } from '#src/channel';
import type { ForeignFrame } from '@venizia/ardor/remote';
import { ForeignTunnel } from '@venizia/ardor/remote/tunnel';
import {
  InventoryCommands,
  InventoryContract,
  ShellCommands,
  ShellContract,
  ShellThemes,
  type TShellTheme,
} from 'foreign-host/contract';

export const Notes = (props: { channel: Awaited<ReturnType<typeof ForeignFrame.connect>> }) => {
  const channel = useInventoryToShellChannel();
  const [theme, setTheme] = useState<TShellTheme>(ShellThemes.LIGHT);
  const [token, setToken] = useState('');
  const [levels, setLevels] = useState<Record<string, string>>({});

  useEffect(() => {
    return channel.listen({
      configs: ShellContract.events.THEME_CHANGED,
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

  // The tunnel goes straight to the other remote: the host only allocates it.
  const peek = async (to: string): Promise<void> => {
    try {
      const tunnel = await ForeignTunnel.open({
        channel: props.channel,
        to,
        contract: InventoryContract,
      });
      const result = await tunnel.invoke({ command: InventoryCommands.PEEK_STOCK });

      tunnel.close();
      setLevels((current) => {
        return { ...current, [to]: `Tunnel to ${to}: level ${result.level}` };
      });
    } catch (error) {
      setLevels((current) => {
        return { ...current, [to]: error instanceof Error ? error.message : String(error) };
      });
    }
  };

  return (
    <section>
      <h2>Notes (framed ARDOR remote)</h2>
      <p>Frame theme from the host: {theme}</p>
      <button
        type="button"
        onClick={() => {
          return askToken();
        }}
      >
        Ask the host for a frame token
      </button>
      <p>{token}</p>
      {['inventory', 'ledger'].map((to) => {
        return (
          <div key={to}>
            <button
              type="button"
              onClick={() => {
                return peek(to);
              }}
            >
              Open a tunnel to {to}
            </button>
            <p>{levels[to]}</p>
          </div>
        );
      })}
    </section>
  );
};
