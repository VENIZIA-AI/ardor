import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ForeignHostProvider } from '../../../foreign/host/context.tsx';
import { ForeignOutlet } from '../../../foreign/host/outlet.tsx';
import { IPCServer } from '../../../foreign/ipc/index.ts';
import { ForeignStylesheets } from '../../../foreign/remote/index.ts';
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

/** A remote that owns its stylesheets the way an ARDOR remote does: one `ForeignStylesheets` per mount. */
const makeStyledProvider = (): IForeignProvider => {
  const held = new Map<HTMLElement, ForeignStylesheets>();

  return {
    render: async (opts) => {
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
        <ForeignHostProvider remotes={remotes} ipc={server}>
          {opts.isShown ? <ForeignOutlet remote={NAME} expose={EXPOSE} basePath="/" /> : null}
        </ForeignHostProvider>
      );
    };

    await act(async () => {
      root.render(view({ isShown: false }));
    });

    const baseline = countNodes();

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

    await act(async () => {
      root.unmount();
    });
    host.remove();
  });
});
