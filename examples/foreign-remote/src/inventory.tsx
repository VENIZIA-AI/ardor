import { useEffect, useState } from 'react';

import { useInventoryToShellChannel } from '#src/channel';
import { ShellCommands, ShellContract, ShellThemes, type TShellTheme } from 'foreign-host/contract';
import { createPortal } from 'react-dom';

export const Inventory = (props: { portalContainer: HTMLElement }) => {
  const channel = useInventoryToShellChannel();
  const [theme, setTheme] = useState<TShellTheme>(ShellThemes.LIGHT);
  const [token, setToken] = useState('');
  const [isOpen, setIsOpen] = useState(false);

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

  return (
    <section className={theme === ShellThemes.DARK ? 'dark' : undefined}>
      <div className="rounded-lg border-2 border-red-600 p-4 text-red-600 dark:bg-black dark:text-white">
        <h2 className="font-bold">Inventory (ARDOR remote)</h2>
        <p className="postcss-marker">Theme from the host: {theme}</p>
        <button
          type="button"
          className="underline"
          onClick={() => {
            return askToken();
          }}
        >
          Ask the host for a token
        </button>
        <p>{token}</p>
        <button
          type="button"
          className="underline"
          onClick={() => {
            setIsOpen(true);
          }}
        >
          Open dialog
        </button>
      </div>
      {isOpen
        ? createPortal(
            <div className="fixed inset-0 flex items-center justify-center bg-black/50">
              <div
                role="dialog"
                aria-label="Inventory dialog"
                className="rounded-lg bg-white p-4 text-red-600"
              >
                <p>Rendered in the portal container, styled by the remote.</p>
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    setIsOpen(false);
                  }}
                >
                  Close
                </button>
              </div>
            </div>,
            props.portalContainer,
          )
        : null}
    </section>
  );
};
