import { type ReactElement, useEffect, useState } from 'react';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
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
import { ForeignHostContextProvider } from '../../../foreign/host/contexts/host.context.tsx';
import { ForeignOutlet } from '../../../foreign/host/index.ts';
import {
  ForeignApplication,
  ForeignNavigation,
  type IForeignNavigation,
} from '../../../foreign/remote/index.ts';
import { ForeignReact } from '../../../foreign/remote/react/index.ts';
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
  let last = shell.state.location;

  if (opts.hasIndex) {
    Object.defineProperty(globalThis, 'navigation', {
      configurable: true,
      value: {
        get currentEntry() {
          return { index: entryIndex() };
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
    } else if (state.historyAction === 'REPLACE') {
      history.entries[entryIndex()] = path;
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
}) => {
  const { basePath = '/m/1', start, hasIndex = true, isPlain = false } = opts;
  const seen: {
    mounts: number;
    visited: string[];
    navigation?: IForeignNavigation;
    module?: TRouter;
    isShellBlocked: boolean;
  } = { mounts: 0, visited: [], isShellBlocked: false };

  const Module = (props: { basePath: string; navigation?: IForeignNavigation }): ReactElement => {
    const { navigation } = props;
    const [router] = useState(() => {
      return createMemoryRouter(
        [
          {
            path: '/old',
            loader: () => {
              return redirect('/new');
            },
          },
          { path: '*', element: null },
        ],
        {
          basename: props.basePath,
          initialEntries: [`${props.basePath.replace(/\/$/, '')}${navigation?.path ?? '/'}`],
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
      const stop = navigation && ForeignNavigation.syncRoute({ navigation, router });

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
    const navigate = useNavigate();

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

  globalThis.history.replaceState({ idx: 0 }, '', `/#${start}`);

  const shell = createHashRouter([
    {
      path: '*',
      element: <Shell />,
      loader: opts.hasSlowPage
        ? async ({ request }) => {
            if (request.url.endsWith(SLOW)) {
              await Bun.sleep(15);
            }

            return null;
          }
        : undefined,
    },
  ]);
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

  test('an outlet without them gives the module no navigation', async () => {
    const { shell, module, seen, run } = await open({ start: '/m/1/items', isPlain: true });

    await run(() => {
      return module.navigate('/items/1');
    });

    expect(seen.navigation).toBeUndefined();
    expect(pathOf(shell)).toBe('/m/1/items');
  });
});
