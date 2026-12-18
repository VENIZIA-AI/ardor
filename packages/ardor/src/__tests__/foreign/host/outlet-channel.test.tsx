import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';

import { act, type ReactElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ForeignHostProvider } from '../../../foreign/host/context.tsx';
import type { IForeignOutletMountedOptions } from '../../../foreign/host/types.ts';
import { ForeignOutlet } from '../../../foreign/host/outlet.tsx';
import { IPCChannelStatuses, IPCServer } from '../../../foreign/ipc/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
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
        <ForeignHostProvider remotes={remotes} ipc={new IPCServer()}>
          <ForeignOutlet remote="shop" basePath="/" onMounted={onMounted} />
        </ForeignHostProvider>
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

  test('a new onMounted on each render does not remount', async () => {
    const { provider, render } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const calls: string[] = [];

    const view = (label: string): ReactElement => {
      return (
        <ForeignHostProvider remotes={remotes}>
          <ForeignOutlet
            remote="shop"
            basePath="/"
            onMounted={() => {
              calls.push(label);
            }}
          />
        </ForeignHostProvider>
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
        <ForeignHostProvider remotes={remotes}>
          <ForeignOutlet remote="shop" basePath="/" onMounted={onMounted} />
        </ForeignHostProvider>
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
          <ForeignHostProvider remotes={remotes} ipc={new IPCServer()}>
            <ForeignOutlet remote="shop" basePath="/" onMounted={onMounted} />
          </ForeignHostProvider>
        </StrictMode>
      ),
    });
    await settle();
    await settle();

    expect(onMounted).toHaveBeenCalledTimes(1);
  });
});
