import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';

import { act, type ReactElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ForeignHostContextProvider } from '../../../foreign/host/contexts/host.context.tsx';
import type { IForeignOutletMountedOptions } from '../../../foreign/host/common/types.ts';
import { ForeignOutlet } from '../../../foreign/host/components/outlet.component.tsx';
import { IPCChannelStatuses, IPCServer } from '../../../foreign/ipc/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { TestCommands, type TestContract } from '../ipc/ipc.fixture.ts';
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

describe('ForeignOutlet onMounted', () => {
  test('hands the channel once, and unmount closes it', async () => {
    const { provider } = makeProvider({
      onRender: (options) => {
        options.ipc?.handle({
          command: 'ping',
          handler: () => {
            return 'pong';
          },
        });
      },
    });
    const remotes = makeRemotes({ providers: { shop: provider } });
    const onMounted = mock((_opts: IForeignOutletMountedOptions): void => {});

    const root = await show({
      element: (
        <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet remote="shop" basePath="/" onMounted={onMounted} />
        </ForeignHostContextProvider>
      ),
    });

    await settle();

    expect(onMounted).toHaveBeenCalledTimes(1);

    const channel = onMounted.mock.calls[0]?.[0].channel;

    const result = await channel?.invoke({ command: 'ping' });
    expect(result).toBe('pong');

    await act(async () => {
      root.unmount();
    });
    await settle();

    expect(onMounted).toHaveBeenCalledTimes(1);
    expect(channel?.status).toBe(IPCChannelStatuses.CLOSED);
  });

  test('an onMounted that throws still lets unmount destroy the remote', async () => {
    const { provider, destroy } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });

    const root = await show({
      element: (
        <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet
            remote="shop"
            basePath="/"
            onMounted={() => {
              throw new Error('store dispatch failed');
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

  test('a contract on the outlet types the channel of onMounted', () => {
    const typed = (): ReactElement => {
      return (
        <ForeignOutlet<typeof TestContract>
          remote="shop"
          basePath="/"
          onMounted={({ channel }) => {
            const pending: Promise<boolean> | undefined = channel?.invoke({
              command: TestCommands.PING,
            });

            expect(pending === undefined || pending instanceof Promise).toBe(true);
          }}
        />
      );
    };

    expect(typeof typed).toBe('function');
  });

  test('a new onMounted on each render does not remount', async () => {
    const { provider, render } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const calls: string[] = [];

    const view = (label: string): ReactElement => {
      return (
        <ForeignHostContextProvider remotes={remotes}>
          <ForeignOutlet
            remote="shop"
            basePath="/"
            onMounted={() => {
              calls.push(label);
            }}
          />
        </ForeignHostContextProvider>
      );
    };

    const root = await show({ element: view('first') });

    await settle();
    await act(async () => {
      root.render(view('second'));
    });
    await settle();

    expect(render).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['first']);
  });

  test('without a channel server onMounted gets no channel', async () => {
    const { provider } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const onMounted = mock((_opts: IForeignOutletMountedOptions): void => {});

    await show({
      element: (
        <ForeignHostContextProvider remotes={remotes}>
          <ForeignOutlet remote="shop" basePath="/" onMounted={onMounted} />
        </ForeignHostContextProvider>
      ),
    });
    await settle();

    expect(onMounted).toHaveBeenCalledTimes(1);
    expect(onMounted.mock.calls[0]?.[0].channel).toBeUndefined();
  });

  test('in StrictMode onMounted still runs once', async () => {
    const { provider } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const onMounted = mock((_opts: IForeignOutletMountedOptions): void => {});

    await show({
      element: (
        <StrictMode>
          <ForeignHostContextProvider remotes={remotes} ipc={new IPCServer()}>
            <ForeignOutlet remote="shop" basePath="/" onMounted={onMounted} />
          </ForeignHostContextProvider>
        </StrictMode>
      ),
    });
    await settle();
    await settle();

    expect(onMounted).toHaveBeenCalledTimes(1);
  });
});
