import 'reflect-metadata';

import { useState } from 'react';

import { Application } from '#src/application';
import {
  InventoryCommands,
  type InventoryContract,
  ShellContract,
  ShellThemes,
  type TShellTheme,
} from '#src/contract';
import { ApplicationContext, ForeignHostProvider, IPCBindingKeys } from '@venizia/ardor';
import { ForeignChannelHook, ForeignOutlet, type IForeignChannelHandle } from '@venizia/ardor/host';
import { getError } from '@venizia/ignis-inversion';
import { createRoot } from 'react-dom/client';

const application = new Application();

await application.start();

const server = application.get({ key: IPCBindingKeys.SERVER });

/** The host's channel to one remote: each outlet takes the handle of its own call of this hook. */
const useShellToInventoryChannel = ForeignChannelHook.create<{
  source: typeof ShellContract;
  target: typeof InventoryContract;
}>();

type TInventoryChannel = IForeignChannelHandle<typeof ShellContract, typeof InventoryContract>;

/** Remotes written in another framework, loaded over federation: the remote's name in remotes.ts and its label. */
const FRAMEWORK_REMOTES = [
  { remote: 'stock', label: 'Vue' },
  { remote: 'tally', label: 'Svelte' },
  { remote: 'counter', label: 'Preact' },
];

const FrameworkRemote = (props: {
  remote: string;
  label: string;
  countItems: (opts: { from: TInventoryChannel }) => Promise<void>;
}) => {
  const [isShown, setIsShown] = useState(false);
  const channel = useShellToInventoryChannel();

  return (
    <>
      <button
        type="button"
        onClick={() => {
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
        <ForeignOutlet remote={props.remote} basePath={`/${props.remote}`} channel={channel} />
      ) : null}
    </>
  );
};

/** Pages in an iframe, from remotes.ts: the remote's name, its path in the address bar and its label. */
const FRAMED_REMOTES = [
  { remote: 'ledger', label: 'Vue' },
  { remote: 'console', label: 'Next' },
  { remote: 'sealed', label: 'sealed' },
  { remote: 'beat', label: 'beat' },
  { remote: 'admin', label: 'admin', isCounting: false },
  { remote: 'admin-quiet', label: 'quiet admin', isCounting: false },
  { remote: 'admin-fast', label: 'fast admin', isCounting: false },
  { remote: 'admin-lazy', label: 'lazy admin', gap: 6000, isCounting: false },
];

const FramedPage = (props: {
  remote: string;
  label: string;
  /** Pixels of empty space above the frame, so a lazy frame starts below the visible part. */
  gap?: number;
  /** `false` for a page that binds no `COUNT_ITEMS` command: the button would only get a 501. */
  isCounting?: boolean;
  countItems: (opts: { from: TInventoryChannel }) => Promise<void>;
}) => {
  const [isShown, setIsShown] = useState(false);
  const channel = useShellToInventoryChannel();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (!isShown) {
            history.pushState(null, '', `/${props.remote}`);
          }

          setIsShown((shown) => {
            return !shown;
          });
        }}
      >
        {isShown ? `Hide the ${props.label} frame` : `Show the ${props.label} frame`}
      </button>
      {props.isCounting === false ? null : (
        <button
          type="button"
          onClick={() => {
            return props.countItems({ from: channel });
          }}
        >
          Count the items of the {props.label} frame
        </button>
      )}
      {isShown && props.gap ? <div style={{ height: props.gap }} /> : null}
      {isShown ? (
        <ForeignOutlet remote={props.remote} basePath={`/${props.remote}`} channel={channel} />
      ) : null}
    </>
  );
};

const Shell = () => {
  const [theme, setTheme] = useState<TShellTheme>(ShellThemes.LIGHT);
  const [isShown, setIsShown] = useState(true);
  const [isNotesShown, setIsNotesShown] = useState(false);
  const [count, setCount] = useState('');
  const channel = useShellToInventoryChannel();
  const notesChannel = useShellToInventoryChannel();

  const countItems = async (opts: { from: TInventoryChannel }): Promise<void> => {
    try {
      const result = await opts.from.invoke({
        command: InventoryCommands.COUNT_ITEMS,
        args: { sku: 'A-100' },
      });

      setCount(`Stock of ${result.sku}: ${result.count}`);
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
      <ForeignHostProvider
        identity={{ tenantId: 'demo', userId: 'admin' }}
        fallback={{
          error: ({ error, retry }) => {
            return (
              <div role="alert">
                <span>{error instanceof Error ? error.message : String(error)}</span>
                <button type="button" onClick={retry}>
                  Retry the frame
                </button>
              </div>
            );
          },
        }}
      >
        {isShown ? (
          <ForeignOutlet remote="inventory" basePath="/inventory" channel={channel} />
        ) : null}
        {FRAMEWORK_REMOTES.map((entry) => {
          return <FrameworkRemote key={entry.remote} {...entry} countItems={countItems} />;
        })}
        {FRAMED_REMOTES.map((entry) => {
          return <FramedPage key={entry.remote} {...entry} countItems={countItems} />;
        })}
        {isNotesShown ? (
          <ForeignOutlet remote="notes" basePath="/notes" channel={notesChannel} />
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
