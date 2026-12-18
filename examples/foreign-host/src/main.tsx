import 'reflect-metadata';

import { ApplicationContext, ForeignHostProvider, IPCBindingKeys } from '@venizia/ardor';
import { ForeignOutlet, type IIPCTypedChannel } from '@venizia/ardor/host';
import { getError } from '@venizia/ignis-inversion';
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { Application } from '#src/application';
import {
  InventoryCommands,
  type InventoryContract,
  ShellContract,
  ShellThemes,
  type TShellTheme,
} from '#src/contract';

const application = new Application();

await application.start();

const server = application.get({ key: IPCBindingKeys.SERVER });

/** Remotes written in another framework, loaded over federation: the remote's name in remotes.ts and its label. */
const FRAMEWORK_REMOTES = [
  { remote: 'stock', label: 'Vue' },
  { remote: 'tally', label: 'Svelte' },
  { remote: 'counter', label: 'Preact' },
];

const FrameworkRemote = (props: {
  remote: string;
  label: string;
  countItems: (opts: {
    from: { current: IIPCTypedChannel<typeof InventoryContract> | undefined };
  }) => Promise<void>;
}) => {
  const [isShown, setIsShown] = useState(false);
  const channel = useRef<IIPCTypedChannel<typeof InventoryContract> | undefined>(undefined);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isShown) {
            channel.current = undefined;
          }

          setIsShown((shown) => {
            return !shown;
          });
        }}
      >
        {isShown ? `Hide the ${props.label} remote` : `Show the ${props.label} remote`}
      </button>
      <button
        type="button"
        onClick={() => {
          return props.countItems({ from: channel });
        }}
      >
        Count the items of the {props.label} remote
      </button>
      {isShown ? (
        <ForeignOutlet<typeof InventoryContract>
          remote={props.remote}
          basePath={`/${props.remote}`}
          onMounted={(mounted) => {
            channel.current = mounted.channel;
          }}
        />
      ) : null}
    </>
  );
};

/** Pages in an iframe, from remotes.ts: the remote's name, its path in the address bar and its label. */
const FRAMED_REMOTES = [
  { remote: 'ledger', label: 'Vue' },
  { remote: 'console', label: 'Next' },
];

const FramedPage = (props: {
  remote: string;
  label: string;
  countItems: (opts: {
    from: { current: IIPCTypedChannel<typeof InventoryContract> | undefined };
  }) => Promise<void>;
}) => {
  const [isShown, setIsShown] = useState(false);
  const channel = useRef<IIPCTypedChannel<typeof InventoryContract> | undefined>(undefined);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isShown) {
            channel.current = undefined;
          } else {
            history.pushState(null, '', `/${props.remote}`);
          }

          setIsShown((shown) => {
            return !shown;
          });
        }}
      >
        {isShown ? `Hide the ${props.label} frame` : `Show the ${props.label} frame`}
      </button>
      <button
        type="button"
        onClick={() => {
          return props.countItems({ from: channel });
        }}
      >
        Count the items of the {props.label} frame
      </button>
      {isShown ? (
        <ForeignOutlet<typeof InventoryContract>
          remote={props.remote}
          basePath={`/${props.remote}`}
          onMounted={(mounted) => {
            channel.current = mounted.channel;
          }}
        />
      ) : null}
    </>
  );
};

const Shell = () => {
  const [theme, setTheme] = useState<TShellTheme>(ShellThemes.LIGHT);
  const [isShown, setIsShown] = useState(true);
  const [isNotesShown, setIsNotesShown] = useState(false);
  const [count, setCount] = useState('');
  const channel = useRef<IIPCTypedChannel<typeof InventoryContract> | undefined>(undefined);
  const notesChannel = useRef<IIPCTypedChannel<typeof InventoryContract> | undefined>(undefined);

  const countItems = async (opts: { from: typeof channel }): Promise<void> => {
    try {
      const result = await opts.from.current?.invoke({
        command: InventoryCommands.COUNT_ITEMS,
        args: { sku: 'A-100' },
      });

      setCount(result ? `Stock of ${result.sku}: ${result.count}` : 'No remote is mounted');
    } catch (error) {
      setCount(error instanceof Error ? error.message : String(error));
    }
  };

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
      <button
        type="button"
        onClick={() => {
          return countItems({ from: channel });
        }}
      >
        Count the items of the remote
      </button>
      <button
        type="button"
        onClick={() => {
          return countItems({ from: notesChannel });
        }}
      >
        Count the items of the framed remote
      </button>
      <button
        type="button"
        onClick={() => {
          if (!isNotesShown) {
            history.pushState(null, '', '/notes');
          }

          setIsNotesShown((shown) => {
            return !shown;
          });
        }}
      >
        {isNotesShown ? 'Hide the framed remote' : 'Show the framed remote'}
      </button>
      <p className="shell-text">{count}</p>
      <ForeignHostProvider identity={{ tenantId: 'demo', userId: 'admin' }}>
        {isShown ? (
          <ForeignOutlet<typeof InventoryContract>
            remote="inventory"
            basePath="/inventory"
            onMounted={(mounted) => {
              channel.current = mounted.channel;
            }}
          />
        ) : null}
        {FRAMEWORK_REMOTES.map((entry) => {
          return <FrameworkRemote key={entry.remote} {...entry} countItems={countItems} />;
        })}
        {FRAMED_REMOTES.map((entry) => {
          return <FramedPage key={entry.remote} {...entry} countItems={countItems} />;
        })}
        {isNotesShown ? (
          <ForeignOutlet<typeof InventoryContract>
            remote="notes"
            basePath="/notes"
            onMounted={(mounted) => {
              notesChannel.current = mounted.channel;
            }}
          />
        ) : null}
      </ForeignHostProvider>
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
