import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';

import { DurationUnits, HTTP } from '@venizia/ignis-helpers/common';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getError } from '@venizia/ignis-inversion';
import { ForeignHostContextProvider } from '../../../foreign/host/contexts/host.context.tsx';
import { ForeignMount } from '../../../foreign/host/mount/mount.ts';
import { ForeignOutlet } from '../../../foreign/host/outlet/outlet.component.tsx';
import {
  IPCChannelStatuses,
  IPCCloseReasons,
  IPCErrorCodes,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import {
  ForeignErrorCodes,
  type IForeignProvider,
  type IForeignRenderOptions,
} from '../../../foreign/wire/index.ts';
import { expectIPCError } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeRemotes } from '../support/mount.helper.ts';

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

const settle = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

const lostError = () => {
  return getError({
    statusCode: HTTP.ResultCodes.RS_5.GatewayTimeout,
    messageCode: ForeignErrorCodes.FRAME_UNREACHABLE,
    message: 'the frame stopped answering',
  });
};

/** A relay provider that keeps the options of each render, so a test can say the frame is lost. */
const makeRelay = () => {
  const renders: IForeignRenderOptions[] = [];
  const destroyed = mock((): void => {});
  const provider: IForeignProvider = {
    isRelay: true,
    render: (options) => {
      renders.push(options);
      options.dom.append(document.createElement('iframe'));

      return Promise.resolve();
    },
    destroy: () => {
      destroyed();
    },
  };

  return { provider, renders, destroyed };
};

describe('ForeignMount with a relay that loses its frame', () => {
  test('closes the channel with the reason, so a waiting call gets 503, and tells the caller', async () => {
    const { provider, renders } = makeRelay();
    const lost = mock((_opts: { error?: unknown }): void => {});
    const mounted = await ForeignMount.mount({
      remotes: makeRemotes({ providers: { shop: provider } }),
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
      ipc: new IPCServer(),
      onLost: lost,
    });
    const waiting = mounted.raw?.invoke({ command: 'anything' });
    const rejected = expectIPCError({
      task: waiting ?? Promise.resolve(),
      statusCode: HTTP.ResultCodes.RS_5.ServiceUnavailable,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
    const error = lostError();

    renders[0]?.onDisconnect?.({ reason: IPCCloseReasons.PING_TIMEOUT, error });
    await rejected;

    expect(mounted.raw?.status).toBe(IPCChannelStatuses.CLOSED);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(lost.mock.calls[0]?.[0]).toEqual({ error });
  });

  test('hands the app heartbeat to a relay, and not to another provider', async () => {
    const { provider, renders } = makeRelay();
    const heartbeat = { use: true, interval: { value: 5, unit: DurationUnits.SECOND } } as const;

    await ForeignMount.mount({
      remotes: makeRemotes({ providers: { shop: provider } }),
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
      ipc: new IPCServer(),
      heartbeat,
    });
    await ForeignMount.mount({
      remotes: makeRemotes({ providers: { shop: { ...provider, isRelay: false } } }),
      remote: 'shop',
      container: document.createElement('div'),
      basePath: '/',
      ipc: new IPCServer(),
      heartbeat,
    });

    expect(renders[0]?.heartbeat).toEqual(heartbeat);
    expect(renders[1]?.heartbeat).toBeUndefined();
  });
});

describe('ForeignOutlet when the frame is lost', () => {
  const host = (opts: {
    provider: IForeignProvider;
    onError: (opts: { remote: string; error: unknown }) => void;
  }): { element: ReactElement; container: HTMLElement } => {
    const container = document.createElement('div');
    const element = (
      <ForeignHostContextProvider
        remotes={makeRemotes({ providers: { shop: opts.provider } })}
        ipc={new IPCServer()}
        onError={opts.onError}
        fallback={{
          error: ({ error, retry }) => {
            return (
              <button type="button" onClick={retry}>
                {error instanceof Error ? error.message : 'unknown'}
              </button>
            );
          },
        }}
      >
        <ForeignOutlet remote="shop" basePath="/" />
      </ForeignHostContextProvider>
    );

    return { element, container };
  };

  const show = async (opts: { element: ReactElement; container: HTMLElement }): Promise<Root> => {
    const root = createRoot(opts.container);

    roots.push(root);
    await act(async () => {
      root.render(opts.element);
    });
    await settle();

    return root;
  };

  test('shows the error view with the 504, calls onError once, and retry mounts again', async () => {
    const { provider, renders } = makeRelay();
    const onError = mock((_opts: { remote: string; error: unknown }): void => {});
    const view = host({ provider, onError });

    await show(view);

    expect(view.container.querySelector('button')).toBeNull();

    await act(async () => {
      renders[0]?.onDisconnect?.({
        reason: IPCCloseReasons.PING_TIMEOUT,
        error: lostError(),
      });
    });
    await settle();

    expect(view.container.querySelector('button')?.textContent).toBe('the frame stopped answering');
    expect(onError).toHaveBeenCalledTimes(1);

    await act(async () => {
      view.container.querySelector('button')?.click();
    });
    await settle();

    expect(renders).toHaveLength(2);
  });

  test('our own unmount shows no error and calls no onError', async () => {
    const { provider } = makeRelay();
    const onError = mock((_opts: { remote: string; error: unknown }): void => {});
    const view = host({ provider, onError });
    const root = await show(view);

    await act(async () => {
      root.unmount();
    });
    roots.length = 0;

    expect(onError).not.toHaveBeenCalled();
    expect(view.container.querySelector('button')).toBeNull();
  });
});
