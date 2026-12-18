import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ForeignHostContextProvider } from '../../../foreign/host/contexts/host.context.tsx';
import { ForeignOutlet } from '../../../foreign/host/components/outlet.component.tsx';
import { type IIPCChannel, IPCChannelStatuses, IPCServer } from '../../../foreign/ipc/index.ts';
import { ForeignStylesheets } from '../../../foreign/remote/stylesheet/stylesheet.ts';
import type { IForeignProvider } from '../../../foreign/wire/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeRemotes } from '../support/mount.helper.ts';

const NAME = 'cycle';

const EXPOSE = './app';

const CYCLES = 100;

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  Reflect.set(window, `css__${NAME}__${EXPOSE}`, ['/cycle.css']);
});

afterAll(async () => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  await unregisterDom();
});

const held = new Map<HTMLElement, ForeignStylesheets>();

const children: IIPCChannel[] = [];

/** A remote that owns its stylesheets the way an ARDOR remote does: one `ForeignStylesheets` per mount. */
const makeStyledProvider = (): IForeignProvider => {
  return {
    render: async (opts) => {
      if (opts.ipc) {
        children.push(opts.ipc);
      }

      const sheets = new ForeignStylesheets({ name: NAME, expose: opts.moduleName ?? EXPOSE });

      held.set(opts.dom, sheets);

      const { mountElement } = await sheets.attach({ container: opts.dom });

      mountElement.append(document.createElement('span'));
    },
    destroy: (opts) => {
      held.get(opts.dom)?.detach();
      held.delete(opts.dom);
    },
  };
};

/** Live listeners and observers: every add counts, every matching remove or disconnect takes one away. */
const live = new Map<string, number>();

const observers = new Set<MutationObserver>();

const watchListeners = (opts: { label: string; target: EventTarget }): void => {
  const { label, target } = opts;
  const add = target.addEventListener.bind(target);
  const remove = target.removeEventListener.bind(target);
  const keys = new Map<unknown, string>();
  let next = 0;

  const keyOf = (listener: unknown, type: string, options: unknown): string => {
    const known = keys.get(listener) ?? `l${(next += 1)}`;
    const capture =
      typeof options === 'boolean' ? options : Reflect.get(Object(options), 'capture');

    keys.set(listener, known);

    return `${label}:${type}:${known}:${capture === true}`;
  };

  Reflect.set(target, 'addEventListener', (type: string, listener: unknown, options?: unknown) => {
    const key = keyOf(listener, type, options);

    if (!live.has(key)) {
      live.set(key, 1);
    }

    Reflect.apply(add, target, [type, listener, options]);
  });
  Reflect.set(
    target,
    'removeEventListener',
    (type: string, listener: unknown, options?: unknown) => {
      live.delete(keyOf(listener, type, options));
      Reflect.apply(remove, target, [type, listener, options]);
    },
  );
};

const watchObservers = (): void => {
  const Original = globalThis.MutationObserver;

  class Counting extends Original {
    constructor(callback: MutationCallback) {
      super(callback);
      observers.add(this);
    }

    override disconnect(): void {
      observers.delete(this);
      super.disconnect();
    }
  }

  Reflect.set(globalThis, 'MutationObserver', Counting);
  Reflect.set(window, 'MutationObserver', Counting);
};

const countLive = (): number => {
  return live.size + observers.size;
};

const countNodes = (): number => {
  return document.querySelectorAll('*').length;
};

const countLinks = (): number => {
  return document.querySelectorAll('link').length;
};

/** Lets timers and queued work run until `check` holds; fails after a few rounds. */
const waitFor = async (opts: { check: () => boolean }): Promise<void> => {
  for (let round = 0; round < 20; round += 1) {
    if (opts.check()) {
      return;
    }

    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
  }

  expect(opts.check()).toBe(true);
};

describe('ForeignOutlet mount cycles', () => {
  test('100 mount and destroy cycles leave no channel, no link and a flat node count', async () => {
    const remotes = makeRemotes({ providers: { [NAME]: makeStyledProvider() } });
    const server = new IPCServer();
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);

    const view = (opts: { isShown: boolean }): ReactElement => {
      return (
        <ForeignHostContextProvider remotes={remotes} ipc={server}>
          {opts.isShown ? <ForeignOutlet remote={NAME} basePath="/" /> : null}
        </ForeignHostContextProvider>
      );
    };

    await act(async () => {
      root.render(view({ isShown: false }));
    });

    watchListeners({ label: 'window', target: window });
    watchListeners({ label: 'document', target: document });
    watchListeners({ label: 'html', target: document.documentElement });
    watchObservers();

    const baseline = countNodes();
    const baselineLive = countLive();

    for (let cycle = 0; cycle < CYCLES; cycle += 1) {
      await act(async () => {
        root.render(view({ isShown: true }));
      });
      await waitFor({
        check: () => {
          return host.querySelector('span') !== null;
        },
      });

      expect(server.channels).toHaveLength(1);
      expect(countLinks()).toBe(1);

      await act(async () => {
        root.render(view({ isShown: false }));
      });
      await waitFor({
        check: () => {
          return server.channels.length === 0 && countLinks() === 0;
        },
      });
    }

    expect(server.channels).toHaveLength(0);
    expect(countLinks()).toBe(0);
    expect(countNodes()).toBe(baseline);
    expect(countLive()).toBe(baselineLive);
    expect(held.size).toBe(0);
    expect(children).toHaveLength(CYCLES);
    expect(
      children.every((child) => {
        return child.status !== IPCChannelStatuses.CONNECTED;
      }),
    ).toBe(true);

    await act(async () => {
      root.unmount();
    });
    host.remove();
  });
});
