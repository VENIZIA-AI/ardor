import { type ReactElement, useEffect, useState } from 'react';

import { LoggerFactory } from '@venizia/ignis-helpers/core';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import {
  createHashRouter,
  createMemoryRouter,
  redirect,
  RouterProvider,
  useBlocker,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { ForeignFrame } from '../../../foreign/frame/index.ts';
import { ForeignHostContextProvider } from '../../../foreign/host/contexts/host.context.tsx';
import { ForeignOutlet, type IForeignNavigate } from '../../../foreign/host/index.ts';
import { ForeignHostNavigation } from '../../../foreign/host/navigation/navigation.ts';
import { ForeignRemotes } from '../../../foreign/host/remotes/remotes.ts';
import { ForeignEvents, IPCMessageTypes, IPCServer } from '../../../foreign/ipc/index.ts';
import {
  ForeignApplication,
  ForeignNavigation,
  type IForeignNavigation,
} from '../../../foreign/remote/index.ts';
import { ForeignReact } from '../../../foreign/remote/react/index.ts';
import { ForeignFrameMessageTypes, ForeignScopes } from '../../../foreign/wire/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeRemotes } from '../support/mount.helper.ts';

type TRouter = ReturnType<typeof createMemoryRouter>;

const BLOCKER = 'form';

// The shell's router takes time to open this path.
const SLOW = '/slow';

const roots: Root[] = [];

const routers: TRouter[] = [];

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

let original: PropertyDescriptor | undefined;

beforeEach(() => {
  original = Object.getOwnPropertyDescriptor(globalThis, 'navigation');
});

afterEach(async () => {
  const pending = roots.splice(0);

  for (const root of pending) {
    root.unmount();
  }

  const shells = routers.splice(0);

  for (const router of shells) {
    router.dispose();
  }

  await Bun.sleep(5);

  if (original) {
    Object.defineProperty(globalThis, 'navigation', original);
  } else {
    Reflect.deleteProperty(globalThis, 'navigation');
  }
});

const pathOf = (router: TRouter): string => {
  const { pathname, search } = router.state.location;

  return `${pathname}${search}`;
};

const entryIndex = (): number => {
  const index: unknown = Reflect.get(Object(globalThis.history.state), 'idx');

  return typeof index === 'number' ? index : 0;
};

/** The history entries the shell's router wrote. happy-dom has no Navigation API: the index comes from the router's own state. */
const recordHistory = (opts: { shell: TRouter; start: string; hasIndex: boolean }) => {
  const { shell } = opts;
  const history = { entries: [opts.start], index: 0, log: new Array<string>() };
  // The browser gives each history entry an id of its own, and a new one when the entry is replaced.
  let ids = ['entry-0'];
  let last = shell.state.location;

  if (opts.hasIndex) {
    Object.defineProperty(globalThis, 'navigation', {
      configurable: true,
      value: {
        get currentEntry() {
          return { index: entryIndex(), id: ids[entryIndex()] };
        },
        entries: () => {
          return ids.map((id, index) => {
            return { index, id };
          });
        },
      },
    });
  } else {
    Reflect.deleteProperty(globalThis, 'navigation');
  }

  shell.subscribe((state) => {
    if (state.location === last) {
      return;
    }

    last = state.location;
    const path = pathOf(shell);

    history.log.push(`${state.historyAction} ${path}`);

    if (state.historyAction === 'PUSH') {
      history.entries.splice(entryIndex());
      history.entries.push(path);
      ids = [...ids.slice(0, entryIndex()), `entry-${history.log.length}`];
    } else if (state.historyAction === 'REPLACE') {
      history.entries[entryIndex()] = path;
      ids[entryIndex()] = `entry-${history.log.length}`;
    }

    history.index = entryIndex();
  });

  return history;
};

/** A shell and a module with a real react-router data router each; `mounts` counts the mounts of the module. */
const open = async (opts: {
  basePath?: string;
  start: string;
  hasIndex?: boolean;
  isPlain?: boolean;
  hasSlowPage?: boolean;
  /** The shell's router sends `/private` of the module to the shell's `/login`; the outlet stays mounted there. */
  hasPrivatePage?: boolean;
  /** The shell's router sends `/away` of the module back to `/a`. */
  hasReturn?: boolean;
  /** The shell's router keeps its location in memory, as a shell inside a frame does. */
  isMemoryShell?: boolean;
  /** How long the shell's `navigate` takes to settle after the move, in milliseconds. */
  settleDelay?: number;
  /** The module starts its sync when the test calls `seen.startSync`. */
  isSyncLate?: boolean;
}) => {
  const { basePath = '/m/1', start, hasIndex = true, isPlain = false } = opts;
  const seen: {
    mounts: number;
    visited: string[];
    navigation?: IForeignNavigation;
    module?: TRouter;
    isShellBlocked: boolean;
    startSync?: () => void;
  } = { mounts: 0, visited: [], isShellBlocked: false };

  const Module = (props: { basePath: string; navigation?: IForeignNavigation }): ReactElement => {
    const { navigation } = props;
    const basename = props.basePath.replace(/\/$/, '');
    const [router] = useState(() => {
      return createMemoryRouter(
        [
          {
            path: '/old',
            loader: () => {
              return redirect('/new');
            },
          },
          {
            path: '/home',
            loader: () => {
              return redirect('/items');
            },
          },
          {
            path: '/wait',
            loader: async () => {
              await Bun.sleep(30);

              return null;
            },
            element: null,
          },
          {
            path: '/later',
            loader: async () => {
              await Bun.sleep(30);

              return redirect('/new');
            },
          },
          { path: '*', element: null },
        ],
        {
          basename,
          initialEntries: [`${basename}${navigation?.path ?? '/'}`],
        },
      );
    });

    useEffect(() => {
      seen.mounts += 1;
      seen.navigation = navigation;
      seen.module = router;

      const stopLog = router.subscribe(() => {
        const path = pathOf(router);

        if (seen.visited.at(-1) !== path) {
          seen.visited.push(path);
        }
      });
      let stop: (() => void) | undefined;

      const startSync = (): void => {
        stop = navigation && ForeignNavigation.syncRoute({ navigation, router });
      };

      if (opts.isSyncLate) {
        seen.startSync = startSync;
      } else {
        startSync();
      }

      return () => {
        stop?.();
        stopLog();
        router.dispose();
      };
    }, [router, navigation]);

    return <RouterProvider router={router} />;
  };

  const make = ForeignApplication.fromArdor({
    name: 'shop',
    expose: './application',
    createApplication: () => {
      return {
        start: () => {
          return Promise.resolve();
        },
      };
    },
    render: ForeignReact.render({ component: Module }),
  });
  const remotes = makeRemotes({ providers: { shop: make() } });

  const Shell = (): ReactElement => {
    const location = useLocation();
    const navigateNow = useNavigate();
    const navigate: IForeignNavigate = opts.settleDelay
      ? async (...args: [string, { replace?: boolean }?] | [number]) => {
          await (typeof args[0] === 'number'
            ? navigateNow(args[0])
            : navigateNow(args[0], args[1]));
          await Bun.sleep(opts.settleDelay ?? 0);
        }
      : navigateNow;

    useBlocker(() => {
      return seen.isShellBlocked;
    });

    return (
      <ForeignHostContextProvider remotes={remotes}>
        {isPlain ? (
          <ForeignOutlet remote="shop" basePath={basePath} />
        ) : (
          <ForeignOutlet
            remote="shop"
            basePath={basePath}
            location={location}
            navigate={navigate}
          />
        )}
      </ForeignHostContextProvider>
    );
  };

  globalThis.history.replaceState({ idx: 0 }, '', opts.isMemoryShell ? '/' : `/#${start}`);

  const shellRoutes = [
    {
      path: '*',
      element: <Shell />,
      loader:
        opts.hasSlowPage || opts.hasPrivatePage || opts.hasReturn
          ? async ({ request }: { request: Request }) => {
              if (request.url.endsWith(SLOW)) {
                await Bun.sleep(15);
              }

              if (request.url.endsWith('/private')) {
                return redirect('/login');
              }

              if (request.url.endsWith('/away')) {
                return redirect('/m/1/a');
              }

              return null;
            }
          : undefined,
    },
  ];
  const shell = opts.isMemoryShell
    ? createMemoryRouter(shellRoutes, { initialEntries: [start] })
    : createHashRouter(shellRoutes);
  const history = recordHistory({ shell, start, hasIndex });
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);

  roots.push(root);
  routers.push(shell);

  // No `act`: it holds back every render until the step ends, and the order of the renders is what is under test.
  const run = async (step?: () => unknown): Promise<void> => {
    await step?.();
    await Bun.sleep(20);
  };

  await run(() => {
    root.render(<RouterProvider router={shell} />);
  });
  await run();

  const { module } = seen;

  if (!module) {
    throw new Error('the module did not mount');
  }

  return { shell, module, history, seen, run };
};

/** What a form with unsaved changes does: it blocks each move of the module and then gives the answer of the user. */
const makeDirty = (opts: { module: TRouter; isLeaving: boolean }) => {
  const { module, isLeaving } = opts;
  const form = { isDirty: true, asks: 0 };
  let isAsking = false;

  module.getBlocker(BLOCKER, () => {
    return form.isDirty;
  });
  module.subscribe((state) => {
    if (state.blockers.get(BLOCKER)?.state !== 'blocked' || isAsking) {
      return;
    }

    isAsking = true;
    form.asks += 1;
    setTimeout(() => {
      const blocker = module.state.blockers.get(BLOCKER);

      isAsking = false;

      if (isLeaving) {
        form.isDirty = false;
        blocker?.proceed?.();
      } else {
        blocker?.reset?.();
      }
    }, 1);
  });

  return form;
};

describe('ForeignOutlet with the location and navigate of the shell', () => {
  test('a shell link moves the mounted module, with its query string', async () => {
    const { shell, module, history, seen, run } = await open({ start: '/m/1/items' });

    expect(seen.navigation?.path).toBe('/items');
    await run(() => {
      return shell.navigate('/m/1/items/2?tab=a');
    });

    expect(pathOf(module)).toBe('/m/1/items/2?tab=a');
    expect(history.log).toEqual(['PUSH /m/1/items/2?tab=a']);
    expect(seen.mounts).toBe(1);
  });

  test('a link of the module moves the shell once, and Back brings both back with the query string', async () => {
    const { shell, module, history, seen, run } = await open({ start: '/m/1/items?filter=red' });

    await run(() => {
      return module.navigate('/items/1');
    });
    expect(pathOf(shell)).toBe('/m/1/items/1');

    await run(() => {
      return shell.navigate(-1);
    });

    expect(pathOf(module)).toBe('/m/1/items?filter=red');
    expect(history.log).toEqual(['PUSH /m/1/items/1', 'POP /m/1/items?filter=red']);
    expect(seen.mounts).toBe(1);
  });

  test('a redirect of the module replaces the entry', async () => {
    const { shell, module, history, run } = await open({ start: '/m/1' });

    await run(() => {
      return module.navigate('/items', { replace: true });
    });

    expect(pathOf(shell)).toBe('/m/1/items');
    expect(history.entries).toEqual(['/m/1/items']);
  });

  test('a module that redirects the page a shell link opened replaces that entry', async () => {
    const { shell, module, history, run } = await open({ start: '/m/1/items' });

    await run(() => {
      return shell.navigate('/m/1/old');
    });

    expect(pathOf(module)).toBe('/m/1/new');
    expect(history.entries).toEqual(['/m/1/items', '/m/1/new']);
  });

  test('the shell renders an earlier move while it still opens the last one: the module stays on the last one', async () => {
    const { shell, seen, run } = await open({ start: '/m/1/items', hasSlowPage: true });

    await run(async () => {
      await seen.module?.navigate('/a');
      await Bun.sleep(0);
      await seen.module?.navigate(SLOW);
    });

    expect(pathOf(shell)).toBe(`/m/1${SLOW}`);
    expect(seen.visited).toEqual(['/m/1/a', `/m/1${SLOW}`]);
  });

  test('the shell refuses the second of two moves in a row: the module goes back to the first', async () => {
    const { shell, module, seen, run } = await open({ start: '/m/1/items' });

    await run(async () => {
      await module.navigate('/a');
      seen.isShellBlocked = true;
      await module.navigate('/b');
    });

    expect(pathOf(shell)).toBe('/m/1/a');
    expect(pathOf(module)).toBe('/m/1/a');
  });

  test('moves that follow each other at once end on the last one, and the module never goes back in between', async () => {
    const { shell, module, history, seen, run } = await open({ start: '/m/1/items' });

    await run(async () => {
      await module.navigate('/a');
      await module.navigate('/b');
      await module.navigate('/c');
    });

    expect(pathOf(shell)).toBe('/m/1/c');
    expect(seen.visited).toEqual(['/m/1/a', '/m/1/b', '/m/1/c']);
    expect(history.entries).toEqual(['/m/1/items', '/m/1/a', '/m/1/b', '/m/1/c']);
  });

  test.each([
    { move: 'a shell link', isLeaving: false, ends: '/m/1/items/1', index: 1, forward: true },
    { move: 'a shell link', isLeaving: true, ends: '/m/1/other', index: 2, forward: true },
    { move: 'Back', isLeaving: false, ends: '/m/1/items/1', index: 1, forward: false },
    { move: 'Back', isLeaving: true, ends: '/m/1/items', index: 0, forward: false },
  ])(
    'unsaved changes, $move, leaving $isLeaving: both on $ends and no entry added',
    async ({ move, isLeaving, ends, index, forward }) => {
      const { shell, module, history, run } = await open({ start: '/m/1/items' });

      await run(() => {
        return module.navigate('/items/1');
      });
      const form = makeDirty({ module, isLeaving });

      await run(async () => {
        await (move === 'Back' ? shell.navigate(-1) : shell.navigate('/m/1/other'));
        await Bun.sleep(20);
      });

      expect(form.asks).toBe(1);
      expect(pathOf(shell)).toBe(ends);
      expect(pathOf(module)).toBe(ends);
      expect(history.index).toBe(index);
      expect(history.entries).toEqual([
        '/m/1/items',
        '/m/1/items/1',
        ...(forward ? ['/m/1/other'] : []),
      ]);
    },
  );

  test('after a refused move, a link of the module to the page the shell had tried is a new entry', async () => {
    const { shell, module, history, run } = await open({ start: '/m/1/items' });

    await run(() => {
      return module.navigate('/items/1');
    });
    const form = makeDirty({ module, isLeaving: false });

    await run(async () => {
      await shell.navigate(-1);
      await Bun.sleep(20);
    });
    form.isDirty = false;
    await run(() => {
      return module.navigate('/items');
    });

    expect(pathOf(shell)).toBe('/m/1/items');
    expect(history.entries).toEqual(['/m/1/items', '/m/1/items/1', '/m/1/items']);
  });

  test('without the Navigation API a refused shell move still ends on one route', async () => {
    const { shell, module, run } = await open({ start: '/m/1/items', hasIndex: false });

    await run(() => {
      return module.navigate('/items/1');
    });
    makeDirty({ module, isLeaving: false });
    await run(async () => {
      await shell.navigate('/m/1/other');
      await Bun.sleep(20);
    });

    expect(pathOf(shell)).toBe('/m/1/items/1');
    expect(pathOf(module)).toBe('/m/1/items/1');
  });

  test.each([{ answer: 'proceed' }, { answer: 'reset' }])(
    'the shell asks before a move of the module: the module waits on its old page, then $answer',
    async ({ answer }) => {
      const { shell, module, seen, run } = await open({ start: '/m/1/items/1' });

      seen.isShellBlocked = true;
      await run(() => {
        return module.navigate('/items/2');
      });

      // The shell is still asking.
      expect(pathOf(shell)).toBe('/m/1/items/1');
      expect(pathOf(module)).toBe('/m/1/items/1');

      seen.isShellBlocked = false;
      await run(() => {
        const [blocker] = shell.state.blockers.values();

        return answer === 'proceed' ? blocker?.proceed?.() : blocker?.reset?.();
      });

      const ends = answer === 'proceed' ? '/m/1/items/2' : '/m/1/items/1';

      expect(pathOf(shell)).toBe(ends);
      expect(pathOf(module)).toBe(ends);

      // The path the shell refused is not remembered: a shell link opens it.
      await run(() => {
        return shell.navigate('/m/1/items/3');
      });
      await run(() => {
        return shell.navigate('/m/1/items/2');
      });
      expect(pathOf(module)).toBe('/m/1/items/2');
      expect(seen.mounts).toBe(1);
    },
  );

  test.each([
    { basePath: '/m/1', start: '/m/1/x', to: '/m/10/x', follows: '/m/1/x' },
    { basePath: '/m/1/', start: '/m/1/x', to: '/m/1/y', follows: '/m/1/y' },
    { basePath: '/m/1', start: '/m/1/x', to: '/m/1/', follows: '/m/1' },
    { basePath: '/', start: '/x', to: '/y', follows: '/y' },
  ])('basePath $basePath: a shell move to $to leaves the module on $follows', async (row) => {
    const { shell, module, history, run } = await open(row);

    await run(() => {
      return shell.navigate(row.to);
    });

    expect(pathOf(module)).toBe(row.follows);
    expect(history.log).toEqual([`PUSH ${row.to}`]);
  });

  test.each([
    { order: 'before', settleDelay: 60 },
    { order: 'after', settleDelay: undefined },
  ])(
    'a shell link during a slow move of the module wins, rendered $order that move settles',
    async ({ settleDelay }) => {
      const { shell, module, seen, run } = await open({
        start: '/m/1/items',
        hasSlowPage: true,
        settleDelay,
      });

      await run(async () => {
        await module.navigate(SLOW);
        await Bun.sleep(2);
        await shell.navigate('/m/1/other');
        await Bun.sleep(100);
      });

      expect(pathOf(shell)).toBe('/m/1/other');
      expect(pathOf(module)).toBe('/m/1/other');
      expect(seen.mounts).toBe(1);
    },
  );

  test('the module goes to /b and back at once: a shell link to /b still moves the module', async () => {
    const { shell, module, run } = await open({ start: '/m/1/items' });

    await run(async () => {
      await module.navigate('/b');
      await module.navigate('/items');
    });
    await run(() => {
      return shell.navigate('/m/1/b');
    });

    expect(pathOf(shell)).toBe('/m/1/b');
    expect(pathOf(module)).toBe('/m/1/b');
  });

  test('the module redirects the page a shell link opened to the page it is on: the shell comes back', async () => {
    const { shell, module, seen, run } = await open({ start: '/m/1/items' });

    for (const _ of [1, 2]) {
      await run(() => {
        return shell.navigate('/m/1/home');
      });
      await run();

      expect(pathOf(shell)).toBe('/m/1/items');
      expect(pathOf(module)).toBe('/m/1/items');
    }

    expect(seen.mounts).toBe(1);
  });

  test('a link of the module to its current page stops a slow page a shell link opened: both stay', async () => {
    const { shell, module, run } = await open({ start: '/m/1/items' });

    await run(async () => {
      await shell.navigate('/m/1/wait');
      await Bun.sleep(5);
      await module.navigate('/items');
      await Bun.sleep(50);
    });

    expect(pathOf(shell)).toBe('/m/1/items');
    expect(pathOf(module)).toBe('/m/1/items');
  });

  test('the shell opens a slow page of the module and goes back before it is there: both are back', async () => {
    const { shell, module, run } = await open({ start: '/m/1/items' });

    await run(async () => {
      await shell.navigate('/m/1/wait');
      await Bun.sleep(5);
      await shell.navigate(-1);
      await Bun.sleep(60);
    });

    expect(pathOf(shell)).toBe('/m/1/items');
    expect(pathOf(module)).toBe('/m/1/items');
  });

  test('the shell opened the page it is on again: "stay" goes back to the last of these entries', async () => {
    const { shell, module, history, run } = await open({ start: '/m/1/items' });

    await run(() => {
      return module.navigate('/form');
    });
    await run(() => {
      return shell.navigate('/m/1/form');
    });
    makeDirty({ module, isLeaving: false });
    await run(async () => {
      await shell.navigate('/m/1/other');
      await Bun.sleep(20);
    });

    expect(pathOf(shell)).toBe('/m/1/form');
    expect(history.index).toBe(2);
  });

  test('the shell sends a move of the module to a page outside the base path and returns: both are on one route', async () => {
    const { shell, module, run } = await open({ start: '/m/1/items', hasPrivatePage: true });

    await run(() => {
      return module.navigate('/private');
    });
    expect(pathOf(shell)).toBe('/login');

    await run(() => {
      return shell.navigate('/m/1/items');
    });

    expect(pathOf(shell)).toBe('/m/1/items');
    expect(pathOf(module)).toBe('/m/1/items');
  });

  test('the shell leaves the base path while the module still opens a slow page: the shell stays where it is', async () => {
    const { shell, module, run } = await open({ start: '/m/1/items' });

    await run(async () => {
      await shell.navigate('/m/1/wait');
      await Bun.sleep(5);
      await shell.navigate('/login');
      await Bun.sleep(60);
    });
    expect(pathOf(shell)).toBe('/login');

    await run(() => {
      return shell.navigate('/m/1/items');
    });

    expect(pathOf(shell)).toBe('/m/1/items');
    expect(pathOf(module)).toBe('/m/1/items');
  });

  test('a slow page of the module opens while the shell is outside the base path: a later "stay" goes back to it', async () => {
    const { shell, module, history, run } = await open({ start: '/m/1/a' });

    await run(async () => {
      await shell.navigate('/m/1/wait');
      await Bun.sleep(5);
      await shell.navigate('/other');
      await Bun.sleep(40);
    });
    expect(pathOf(shell)).toBe('/other');
    expect(pathOf(module)).toBe('/m/1/wait');

    const form = makeDirty({ module, isLeaving: false });

    await run(async () => {
      await shell.navigate('/m/1/c');
      await Bun.sleep(20);
    });

    expect(form.asks).toBe(1);
    expect(pathOf(shell)).toBe('/m/1/wait');
    expect(pathOf(module)).toBe('/m/1/wait');
    expect(history.index).toBe(1);
  });

  test('the module redirects or moves while the shell is outside the base path: the shell stays, and a later "stay" ends on one route', async () => {
    const { shell, module, history, run } = await open({ start: '/m/1/a' });

    await run(async () => {
      await shell.navigate('/m/1/later');
      await Bun.sleep(5);
      await shell.navigate('/other');
      await Bun.sleep(40);
    });
    expect(pathOf(module)).toBe('/m/1/new');

    await run(() => {
      return module.navigate('/link');
    });
    expect(pathOf(shell)).toBe('/other');
    expect(history.log).toEqual(['PUSH /m/1/later', 'PUSH /other']);

    makeDirty({ module, isLeaving: false });
    await run(async () => {
      await shell.navigate('/m/1/c');
      await Bun.sleep(20);
    });

    expect(pathOf(shell)).toBe('/m/1/link');
    expect(pathOf(module)).toBe('/m/1/link');
    expect(history.entries.at(-1)).toBe('/m/1/link');
    expect(history.index).toBe(3);
  });

  test('a page the module opened while the shell was outside the base path is told nothing when the shell opens it', async () => {
    const { shell, module, seen, run } = await open({ start: '/m/1/a' });

    await run(() => {
      return shell.navigate('/other');
    });
    await run(() => {
      return module.navigate('/b');
    });
    seen.visited.length = 0;
    await run(() => {
      return shell.navigate('/m/1/b');
    });
    expect(seen.visited).toEqual([]);

    await run(() => {
      return module.navigate('/c');
    });
    expect(pathOf(shell)).toBe('/m/1/c');
  });

  test('the module mounts while the shell is outside the base path: "stay" does not go back to that page', async () => {
    const { shell, module, history, run } = await open({ start: '/other' });

    makeDirty({ module, isLeaving: false });
    await run(async () => {
      await shell.navigate('/m/1/c');
      await Bun.sleep(20);
    });

    expect(pathOf(shell)).toBe('/m/1');
    expect(pathOf(module)).toBe('/m/1/');
    expect(history.entries).toEqual(['/other', '/m/1']);
  });

  test('"stay" on a page the shell sent outside the base path replaces the entry of the refused page', async () => {
    const { shell, module, history, run } = await open({
      start: '/m/1/items',
      hasPrivatePage: true,
    });

    await run(() => {
      return module.navigate('/private');
    });
    makeDirty({ module, isLeaving: false });
    await run(async () => {
      await shell.navigate('/m/1/c');
      await Bun.sleep(20);
    });

    expect(pathOf(module)).toBe('/m/1/private');
    expect(pathOf(shell)).toBe('/login');
    expect(history.entries).toEqual(['/m/1/items', '/login', '/login']);
  });

  test.each([{ to: '/m/1/x' }, { to: '/other' }])(
    '"stay" when the shell replaced the entry of the form by $to: both are on the form, asked once a move',
    async ({ to }) => {
      const { shell, module, history, run } = await open({ start: '/m/1/form' });
      let asks = 0;

      module.subscribe((state) => {
        asks += state.blockers.get(BLOCKER)?.state === 'blocked' ? 1 : 0;
      });
      module.getBlocker(BLOCKER, () => {
        return true;
      });
      await run(() => {
        return shell.navigate(to, { replace: true });
      });
      await run(() => {
        return shell.navigate('/m/1/b');
      });
      const asked = asks;

      await run(() => {
        module.state.blockers.get(BLOCKER)?.reset?.();
      });

      expect(asks).toBe(asked);
      expect(pathOf(shell)).toBe('/m/1/form');
      expect(pathOf(module)).toBe('/m/1/form');
      expect(history.entries).toEqual([to, '/m/1/form']);
    },
  );

  test('the shell opens the page it is on again by replace: "stay" still goes back to that entry', async () => {
    const { shell, module, history, run } = await open({ start: '/m/1/form' });

    await run(() => {
      return shell.navigate('/m/1/form', { replace: true });
    });
    makeDirty({ module, isLeaving: false });
    await run(async () => {
      await shell.navigate('/m/1/other');
      await Bun.sleep(20);
    });

    expect(pathOf(shell)).toBe('/m/1/form');
    expect(history.index).toBe(0);
  });

  test.each([{ settleDelay: 0 }, { settleDelay: 30 }])(
    'the shell redirects a move of the module back to where it was (navigate settles after $settleDelay ms): both are there',
    async ({ settleDelay }) => {
      const { shell, module, run } = await open({ start: '/m/1/a', hasReturn: true, settleDelay });

      await run(async () => {
        await module.navigate('/away');
        await Bun.sleep(settleDelay + 10);
      });
      expect(pathOf(shell)).toBe('/m/1/a');
      expect(pathOf(module)).toBe('/m/1/a');

      await run(() => {
        return module.navigate('/c');
      });
      expect(pathOf(shell)).toBe('/m/1/c');
    },
  );

  test('"stay" when the history entry of the form is gone replaces the entry of the refused page', async () => {
    const { shell, module, history, run } = await open({ start: '/m/1/a' });

    await run(() => {
      return module.navigate('/b');
    });
    await run(() => {
      return module.navigate('/form');
    });
    module.getBlocker(BLOCKER, () => {
      return true;
    });

    for (const move of [-1, -1]) {
      await run(() => {
        return shell.navigate(move);
      });
    }

    await run(() => {
      return shell.navigate('/m/1/other');
    });
    await run(() => {
      module.state.blockers.get(BLOCKER)?.reset?.();
    });

    expect(pathOf(module)).toBe('/m/1/form');
    expect(pathOf(shell)).toBe('/m/1/form');
    expect(history.entries).toEqual(['/m/1/a', '/m/1/form']);
  });

  test('the shell moved and came back before the module started its sync: the shell wins', async () => {
    const { shell, module, seen, run } = await open({ start: '/m/1/a', isSyncLate: true });

    await run(() => {
      return shell.navigate('/m/1/b');
    });
    // What a router made at `navigation.path` just then shows.
    await run(() => {
      return module.navigate('/b', { replace: true });
    });
    await run(() => {
      return shell.navigate('/m/1/a');
    });
    await run(() => {
      seen.startSync?.();
    });

    expect(pathOf(shell)).toBe('/m/1/a');
    expect(pathOf(module)).toBe('/m/1/a');
  });

  test.each([{ basePath: '/' }, { basePath: '/m/1/' }])(
    'base path $basePath ends in a slash: the module starts on its route and both move together',
    async ({ basePath }) => {
      const { shell, module, run } = await open({ basePath, start: `${basePath}items` });

      expect(pathOf(module)).toBe(`${basePath}items`);
      await run(() => {
        return module.navigate('/a');
      });

      expect(pathOf(shell)).toBe(`${basePath}a`);
    },
  );

  test('a base path that is not encoded, as useParams gives it, still matches the address bar', async () => {
    const { shell, module, seen, run } = await open({
      basePath: '/m/café 1',
      start: '/m/caf%C3%A9%201/items',
    });

    expect(seen.navigation?.path).toBe('/items');
    await run(() => {
      return shell.navigate('/m/caf%C3%A9%201/items/2');
    });
    expect(decodeURI(pathOf(module))).toBe('/m/café 1/items/2');

    await run(() => {
      return module.navigate('/thé?q=lait froid');
    });
    expect(decodeURI(pathOf(shell))).toBe('/m/café 1/thé?q=lait froid');
    expect(decodeURI(pathOf(module))).toBe('/m/café 1/thé?q=lait froid');
  });

  test.each([
    { basePath: '/', start: '/' },
    { basePath: '/m/1', start: '/m/1' },
  ])(
    'a shell with a memory router at $start: a link of the module is not taken for a refused move',
    async ({ basePath, start }) => {
      const { shell, module, seen, run } = await open({ basePath, start, isMemoryShell: true });
      const base = basePath === '/' ? '' : basePath;

      await run(() => {
        return module.navigate('/a');
      });
      const count = seen.visited.length;

      await run(() => {
        return module.navigate('/b');
      });

      expect(pathOf(shell)).toBe(`${base}/b`);
      expect(pathOf(module)).toBe(`${base}/b`);
      // The first move of a shell at the page's own path cannot tell yet that the address bar never follows.
      expect(seen.visited.slice(count)).toEqual([`${base}/b`]);
    },
  );

  test('the shell moved before the module started its sync: the module goes to the shell', async () => {
    const { shell, module, seen, history, run } = await open({
      start: '/m/1/items',
      isSyncLate: true,
    });

    await run(() => {
      return shell.navigate('/m/1/other');
    });
    await run(() => {
      seen.startSync?.();
    });

    expect(pathOf(module)).toBe('/m/1/other');
    expect(pathOf(shell)).toBe('/m/1/other');
    expect(history.log).toEqual(['PUSH /m/1/other']);
  });

  test('a framed remote writes the address bar once, and never through navigate', async () => {
    globalThis.history.replaceState(null, '', '/shop');

    const remotes = new ForeignRemotes({
      remotes: () => {
        return [ForeignFrame.remote({ name: 'shop', url: 'https://shop.example/app' })];
      },
    });
    const push = spyOn(globalThis.history, 'pushState');
    const navigate = mock((_to: string | number): void => {});
    const host = document.createElement('div');
    const root = createRoot(host);

    const show = (pathname: string): Promise<void> => {
      root.render(
        <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet
            remote="shop"
            basePath="/shop"
            location={{ pathname, search: '' }}
            navigate={navigate}
          />
        </ForeignHostContextProvider>,
      );

      return Bun.sleep(30);
    };

    roots.push(root);
    await show('/shop');

    const ports: MessagePort[] = [];
    const frame = {
      postMessage: (_data: unknown, _origin: string, sent?: MessagePort[]): void => {
        ports.push(...(sent ?? []));
      },
    };

    Object.defineProperty(host.querySelector('iframe'), 'contentWindow', { value: frame });

    const connect = new MessageEvent('message', {
      data: { type: ForeignFrameMessageTypes.CONNECT },
      origin: 'https://shop.example',
    });

    Object.defineProperty(connect, 'source', { value: frame });
    globalThis.dispatchEvent(connect);
    await Bun.sleep(30);
    ports[0]?.postMessage({
      type: IPCMessageTypes.EMIT,
      event: ForeignEvents.ROUTE,
      data: { path: '/orders' },
    });
    await Bun.sleep(50);
    // The shell's router renders the location the frame's host wrote.
    await show('/shop/orders');

    expect(globalThis.location.pathname).toBe('/shop/orders');
    expect(push).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    push.mockRestore();
  });

  test('the module moved before it started its sync: the shell follows without a new entry', async () => {
    const { shell, module, seen, history, run } = await open({
      start: '/m/1/items',
      isSyncLate: true,
    });

    await run(() => {
      return module.navigate('/new', { replace: true });
    });
    await run(() => {
      seen.startSync?.();
    });

    expect(pathOf(module)).toBe('/m/1/new');
    expect(pathOf(shell)).toBe('/m/1/new');
    expect(history.log).toEqual(['REPLACE /m/1/new']);
  });

  test('both moved before the module started its sync: the shell wins', async () => {
    const { shell, module, seen, history, run } = await open({
      start: '/m/1/items',
      isSyncLate: true,
    });

    await run(async () => {
      await module.navigate('/new', { replace: true });
      await shell.navigate('/m/1/other');
    });
    await run(() => {
      seen.startSync?.();
    });

    expect(pathOf(module)).toBe('/m/1/other');
    expect(pathOf(shell)).toBe('/m/1/other');
    expect(history.log).toEqual(['PUSH /m/1/other']);
  });

  test('a shell link back to a page the module just passed wins over the slow move of the module', async () => {
    const { shell, module, run } = await open({ start: '/m/1/items', hasSlowPage: true });

    await run(async () => {
      await module.navigate('/a');
      await module.navigate('/b');
      await module.navigate(SLOW);
      await Bun.sleep(5);
      await shell.navigate('/m/1/a');
      await Bun.sleep(40);
    });

    expect(pathOf(shell)).toBe('/m/1/a');
    expect(pathOf(module)).toBe('/m/1/a');
  });

  test.each([
    { basePath: '/m/a@b', start: '/m/a%40b/items', to: '/m/a%40b/x' },
    { basePath: '/m/50%', start: '/m/50%25/items', to: '/m/50%25/x' },
  ])(
    'base path $basePath: a move of the module keeps the spelling of the address bar',
    async ({ basePath, start, to }) => {
      const { shell, seen, run } = await open({ basePath, start, isSyncLate: true });

      expect(seen.navigation?.path).toBe('/items');
      await run(() => {
        seen.navigation?.navigate({ path: '/x' });
      });

      expect(pathOf(shell)).toBe(to);
    },
  );

  test('a shell page outside the base path is reported in the log', async () => {
    const warn = spyOn(LoggerFactory.getLogger([ForeignScopes.OUTLET]), 'warn');

    await open({ basePath: '/m/2', start: '/m/1/items' });

    expect(warn.mock.calls.length).toBeGreaterThan(0);
    warn.mockRestore();
  });

  test('a module router that starts outside its basename is reported in the log', () => {
    const warn = spyOn(LoggerFactory.getLogger(['ForeignNavigation']), 'warn');
    const router = createMemoryRouter([{ path: '*', element: null }], {
      basename: '/m/1',
      initialEntries: ['/items'],
    });

    routers.push(router);
    ForeignNavigation.syncRoute({
      router,
      navigation: {
        path: '/items',
        subscribe: () => {
          return () => {};
        },
        navigate: () => {},
      },
    })();

    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('an outlet without them gives the module no navigation', async () => {
    const { shell, module, seen, run } = await open({ start: '/m/1/items', isPlain: true });

    await run(() => {
      return module.navigate('/items/1');
    });

    expect(seen.navigation).toBeUndefined();
    expect(pathOf(shell)).toBe('/m/1/items');
  });
});

describe('ForeignHostNavigation: moves in an exact order', () => {
  const at = (path: string) => {
    return { pathname: `/m/1${path}`, search: '' };
  };

  /** A shell that writes the address bar at once and renders when the test calls `render`. */
  const start = () => {
    globalThis.history.replaceState(null, '', '/m/1/items');

    const shell = {
      isBlocked: false,
      moves: new Array<string | number>(),
      told: new Array<string>(),
    };

    const navigate = (to: string | number): void => {
      shell.moves.push(to);

      if (typeof to === 'string' && !shell.isBlocked) {
        globalThis.history.replaceState(null, '', to);
      }
    };

    const location = at('/items');
    const host = new ForeignHostNavigation({ basePath: '/m/1', location, navigate });

    return {
      shell,
      navigation: host.navigation,
      listen: () => {
        host.navigation.subscribe(({ path }) => {
          shell.told.push(path);
        });
      },
      render: (path: string) => {
        host.update({ location: at(path), navigate });
      },
      leave: () => {
        host.update({ location: { pathname: '/login', search: '' }, navigate });
      },
      /** The browser goes back to an entry before the shell renders it. */
      back: (path: string) => {
        globalThis.history.replaceState(null, '', `/m/1${path}`);
        globalThis.dispatchEvent(new PopStateEvent('popstate'));
      },
      close: () => {
        host.close();
      },
      renderAgain: () => {
        host.update({ location, navigate });
      },
    };
  };

  test('a page the shell passed is told again when the shell goes back to it', () => {
    const { shell, navigation, listen, render } = start();

    listen();
    navigation.navigate({ path: '/a' });
    navigation.navigate({ path: '/b' });
    navigation.navigate({ path: '/c' });
    render('/a');
    render('/b');
    expect(shell.told).toEqual([]);

    render('/a');
    expect(shell.told).toEqual(['/a']);
  });

  test('the shell renders only the last of the moves /a, /b, /a: a later link to /b is told', () => {
    const { shell, navigation, listen, render } = start();

    listen();
    navigation.navigate({ path: '/a' });
    navigation.navigate({ path: '/b' });
    navigation.navigate({ path: '/a' });
    render('/a');
    render('/b');

    expect(shell.told).toEqual(['/b']);
  });

  test('the module goes /b and back at once and the shell renders only the end: a later link to /b is told', () => {
    const { shell, navigation, listen, render } = start();

    listen();
    navigation.navigate({ path: '/b' });
    navigation.navigate({ path: '/items' });
    render('/items');
    render('/b');

    expect(shell.told).toEqual(['/b']);
  });

  test('the module goes /b and back at once: a refused shell link goes back to the last of the two entries', () => {
    const entry = { index: 0 };

    Object.defineProperty(globalThis, 'navigation', {
      configurable: true,
      value: {
        get currentEntry() {
          return { index: entry.index, id: `entry-${entry.index}` };
        },
        entries: () => {
          return [0, 1, 2, 3].map((index) => {
            return { index, id: `entry-${index}` };
          });
        },
      },
    });

    const { shell, navigation, listen, render } = start();

    listen();
    entry.index = 1;
    navigation.navigate({ path: '/b' });
    entry.index = 2;
    navigation.navigate({ path: '/items' });
    render('/items');
    entry.index = 3;
    render('/c');
    navigation.navigate({ path: '/items', isReplace: true });

    expect(shell.moves.at(-1)).toBe(-1);
  });

  test('the module goes /b, back and /c, and the shell refuses /c: the module is told where the shell is', async () => {
    const { shell, navigation, listen, render } = start();

    listen();
    navigation.navigate({ path: '/b' });
    navigation.navigate({ path: '/items' });
    shell.isBlocked = true;
    navigation.navigate({ path: '/c' });
    await Bun.sleep(0);
    render('/items');

    expect(shell.told).toEqual(['/items']);
  });

  test('the shell leaves the base path during the moves of the module: a later link to one of them is told', () => {
    const { shell, navigation, listen, render, leave } = start();

    listen();
    navigation.navigate({ path: '/a' });
    navigation.navigate({ path: '/b' });
    leave();
    render('/a');

    expect(shell.told).toEqual(['/a']);
  });

  test('a module that did not answer yet is not told the same path twice', () => {
    const { shell, listen, render } = start();

    listen();
    render('/x');
    render('/items');
    render('/items');

    expect(shell.told).toEqual(['/x', '/items']);
  });

  test('the shell moves back before it renders the move of the module: the module is told', () => {
    const { shell, navigation, listen, render } = start();

    listen();
    navigation.navigate({ path: '/a' });
    render('/items');
    expect(shell.told).toEqual(['/items']);

    navigation.navigate({ path: '/items' });
    render('/a');
    expect(shell.told).toEqual(['/items', '/a']);
  });

  test('Back takes away a move the shell never rendered: the module is told, also without a render', () => {
    const { shell, navigation, listen, renderAgain, back } = start();

    listen();
    navigation.navigate({ path: '/a' });
    back('/items');
    expect(shell.told).toEqual(['/items']);

    navigation.navigate({ path: '/items' });
    renderAgain();
    expect(shell.told).toEqual(['/items']);
    expect(shell.moves).toEqual(['/m/1/a']);
  });

  test('Back takes away the last of two moves the shell did not render: the module goes to the first', () => {
    const { shell, navigation, listen, render, back } = start();

    listen();
    navigation.navigate({ path: '/a' });
    navigation.navigate({ path: '/b' });
    back('/a');
    expect(shell.told).toEqual([]);

    render('/a');
    expect(shell.told).toEqual(['/a']);
  });

  test('Back after the outlet closed tells the module nothing', () => {
    const { shell, navigation, listen, back, close } = start();

    listen();
    navigation.navigate({ path: '/a' });
    close();
    back('/items');

    expect(shell.told).toEqual([]);
  });

  test('a render with the old location says nothing about the moves on their way', () => {
    const { shell, navigation, listen, render, renderAgain } = start();

    listen();
    navigation.navigate({ path: '/b' });
    navigation.navigate({ path: '/items' });
    renderAgain();
    render('/b');

    expect(shell.told).toEqual([]);
  });

  test('a refused move after one the shell still renders sends the module to that one only', async () => {
    const { shell, navigation, listen, render } = start();

    listen();
    navigation.navigate({ path: '/a' });
    shell.isBlocked = true;
    navigation.navigate({ path: '/b' });
    await Bun.sleep(0);
    render('/a');

    expect(shell.told).toEqual(['/a']);
  });

  test('a refused move that proceeds later does not switch off the next refusal', async () => {
    const { shell, navigation, listen, render } = start();

    listen();
    shell.isBlocked = true;
    navigation.navigate({ path: '/a' });
    await Bun.sleep(0);
    navigation.navigate({ path: '/items' });
    globalThis.history.replaceState(null, '', '/m/1/a');
    render('/a');
    navigation.navigate({ path: '/a' });
    shell.told.length = 0;
    navigation.navigate({ path: '/b' });
    await Bun.sleep(0);

    expect(shell.told).toEqual(['/a']);
  });

  test('a module that never listens still moves the shell after the shell moved', () => {
    const { shell, navigation, render } = start();

    render('/other');
    navigation.navigate({ path: '/x' });

    expect(shell.moves).toEqual(['/m/1/x']);
  });

  test('a module that starts on the page the shell moved to is not behind', () => {
    const { shell, navigation, listen, render } = start();

    render('/other');
    navigation.navigate({ path: '/other' });
    listen();
    navigation.navigate({ path: '/x' });

    expect(shell.told).toEqual([]);
    expect(shell.moves).toEqual(['/m/1/x']);
  });

  test('a path the module did not encode is the path the shell renders encoded', () => {
    const { shell, navigation, listen, render } = start();

    listen();
    navigation.navigate({ path: '/thé' });
    render('/th%C3%A9');

    expect(shell.told).toEqual([]);
  });
});
