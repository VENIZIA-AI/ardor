import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';

import type { IDuration } from '@venizia/ignis-helpers/common';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ForeignHostContextProvider } from '../../../foreign/host/contexts/host.context.tsx';
import { ForeignOutlet } from '../../../foreign/host/components/outlet.component.tsx';
import { IPCServer } from '../../../foreign/ipc/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { ForeignCommands, type IForeignLeaveAnswer } from '../../../foreign/wire/index.ts';
import { makeProvider, makeRemotes } from '../support/mount.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
});

afterAll(async () => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  await unregisterDom();
});

const roots: Root[] = [];

afterEach(async () => {
  const pending = roots.splice(0);

  for (const root of pending) {
    await act(async () => {
      root.unmount();
    });
  }
});

const show = async (opts: { element: ReactElement }): Promise<Root> => {
  const root = createRoot(document.createElement('div'));

  roots.push(root);
  await act(async () => {
    root.render(opts.element);
  });

  return root;
};

const settle = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

type TCheck = (opts?: {
  timeout?: IDuration;
  signal?: AbortSignal;
}) => Promise<IForeignLeaveAnswer>;

const mountWith = async (opts: {
  isServed: boolean;
  answer?: boolean;
  onRoot?: (root: Root) => void;
}): Promise<TCheck> => {
  let check: TCheck | undefined;
  const { provider } = makeProvider({
    onRender: (options) => {
      if (opts.isServed) {
        options.ipc?.handle({
          command: ForeignCommands.CHECK_LEAVE,
          handler: () => {
            return { isAllowed: opts.answer };
          },
        });
      }
    },
  });
  const remotes = makeRemotes({ providers: { shop: provider } });

  const root = await show({
    element: (
      <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
        <ForeignOutlet
          remote="shop"
          basePath="/"
          onBeforeLeave={(leave) => {
            check = leave.check;
          }}
        />
      </ForeignHostContextProvider>
    ),
  });
  opts.onRoot?.(root);
  await settle();

  if (!check) {
    throw new Error('onBeforeLeave was not called');
  }

  return check;
};

describe('ForeignOutlet onBeforeLeave', () => {
  test('a remote that answers isAllowed false blocks the leave', async () => {
    const check = await mountWith({ isServed: true, answer: false });

    const result = await check();
    expect(result).toEqual({ isAllowed: false });
  });

  test('a remote that answers isAllowed true lets the user leave', async () => {
    const check = await mountWith({ isServed: true, answer: true });

    const result2 = await check();
    expect(result2).toEqual({ isAllowed: true });
  });

  test('a remote that does not serve the command lets the user leave', async () => {
    const check = await mountWith({ isServed: false });

    const result3 = await check();
    expect(result3).toEqual({ isAllowed: true });
  });

  test('a check kept from a remote that has unmounted lets the user leave', async () => {
    let mountedRoot: Root | undefined;
    const check = await mountWith({
      isServed: true,
      answer: false,
      onRoot: (root) => {
        mountedRoot = root;
      },
    });

    await act(async () => {
      mountedRoot?.unmount();
    });
    await settle();

    const stale = await check();
    expect(stale).toEqual({ isAllowed: true });
  });

  test('an onBeforeLeave that throws still lets unmount destroy the remote', async () => {
    const { provider, destroy } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const root = await show({
      element: (
        <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet
            remote="shop"
            basePath="/"
            onBeforeLeave={() => {
              throw new Error('guard failed');
            }}
          />
        </ForeignHostContextProvider>
      ),
    });

    await settle();
    await act(async () => {
      root.unmount();
    });
    await settle();

    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
