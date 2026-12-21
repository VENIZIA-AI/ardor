import { useEffect, useState } from 'react';

import { useInventoryToShellChannel } from '#src/channel';
import { ShellCommands, ShellEvents, ShellThemes, type TShellTheme } from 'foreign-host/contract';

export const Notes = () => {
  const channel = useInventoryToShellChannel();
  const [theme, setTheme] = useState<TShellTheme>(ShellThemes.LIGHT);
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
    </section>
  );
};
