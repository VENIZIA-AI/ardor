import { act, type ReactElement, StrictMode } from 'react';

import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import type { IForeignIdentity, IForeignRemotesLike } from '../../../foreign/host/common/types.ts';
import {
  ForeignHostContextProvider,
  useForeignHost,
} from '../../../foreign/host/contexts/host.context.tsx';
import { ForeignOutlet } from '../../../foreign/host/outlet/outlet.component.tsx';
import { ForeignErrorCodes } from '../../../foreign/wire/index.ts';
import { rejectionOf } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { described, makeProvider, makeRemotes } from '../support/mount.helper.ts';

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

const show = async (opts: {
  element: ReactElement;
}): Promise<{ host: HTMLElement; root: Root }> => {
  const host = document.createElement('div');
  const root = createRoot(host);

  roots.push(root);
  await act(async () => {
    root.render(opts.element);
  });

  return { host, root };
};

const settle = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('ForeignOutlet', () => {
  test('shows loading, then mounts the remote', async () => {
    const { provider, render } = makeProvider({});
    const gate = Promise.withResolvers<void>();
    const remotes = makeRemotes({ providers: { shop: provider }, gate: gate.promise });

    const { host } = await show({
      element: (
        <ForeignHostContextProvider remotes={remotes} fallback={{ loading: <i>wait</i> }}>
          <ForeignOutlet remote="shop" basePath="/shop" />
        </ForeignHostContextProvider>
      ),
    });

    expect(host.querySelector('i')?.textContent).toBe('wait');

    gate.resolve();
    await settle();

    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[0].basename).toBe('/shop');
    expect(host.querySelector('i')).toBeNull();
    expect(host.querySelector('span')).not.toBeNull();
  });

  test('a failure shows the error fallback and calls onError', async () => {
    const failure = new Error('boom');
    const { provider } = makeProvider({ renderError: failure });
    const remotes = makeRemotes({ providers: { shop: provider } });
    const onError = mock((_opts: { remote: string; error: unknown }): void => {});

    const { host } = await show({
      element: (
        <ForeignHostContextProvider
          remotes={remotes}
          onError={onError}
          fallback={{
            error: ({ error }) => {
              return <b>{error instanceof Error ? error.message : 'unknown'}</b>;
            },
          }}
        >
          <ForeignOutlet remote="shop" basePath="/" />
        </ForeignHostContextProvider>
      ),
    });

    await settle();

    expect(host.querySelector('b')?.textContent).toBe('boom');
    expect(onError).toHaveBeenCalledWith({ remote: 'shop', error: failure });
  });

  test('unmount destroys the remote', async () => {
    const { provider, destroy } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });

    const { root } = await show({
      element: (
        <ForeignHostContextProvider remotes={remotes}>
          <ForeignOutlet remote="shop" basePath="/" />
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

  test('a new tenant destroys the old remote and mounts a new one', async () => {
    const { provider, render, destroy } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });

    const view = (identity: IForeignIdentity): ReactElement => {
      return (
        <ForeignHostContextProvider remotes={remotes} identity={identity}>
          <ForeignOutlet remote="shop" basePath="/" />
        </ForeignHostContextProvider>
      );
    };

    const { host, root } = await show({ element: view({ tenantId: 'a', userId: 'u' }) });

    await settle();
    await act(async () => {
      root.render(view({ tenantId: 'b', userId: 'u' }));
    });
    await settle();
    await settle();

    expect(render).toHaveBeenCalledTimes(2);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll('span')).toHaveLength(1);
  });

  test('the outlet props beat the context', async () => {
    const { provider, render } = makeProvider({});
    const other = makeProvider({});
    const gate = Promise.withResolvers<void>();
    const context = makeRemotes({ providers: { shop: provider }, gate: gate.promise });

    const { host } = await show({
      element: (
        <ForeignHostContextProvider
          remotes={context}
          fallback={{
            loading: <i>context</i>,
            error: () => {
              return <b>context</b>;
            },
          }}
        >
          <ForeignOutlet
            remote="shop"
            basePath="/"
            props={{ theme: 'light' }}
            fallback={{ loading: <i>outlet</i> }}
          />
        </ForeignHostContextProvider>
      ),
    });

    expect(host.querySelector('i')?.textContent).toBe('outlet');

    gate.resolve();
    await settle();

    expect(render.mock.calls[0]?.[0].theme).toBe('light');
    expect(other.render).not.toHaveBeenCalled();
  });
});

describe('ForeignOutlet edge cases', () => {
  test('an undefined prop keeps the value of the context', async () => {
    const { provider } = makeProvider({});
    const gate = Promise.withResolvers<void>();
    const remotes = makeRemotes({ providers: { shop: provider }, gate: gate.promise });

    const { host } = await show({
      element: (
        <ForeignHostContextProvider remotes={remotes} fallback={{ loading: <i>context</i> }}>
          <ForeignOutlet remote="shop" basePath="/" fallback={{ loading: undefined }} />
        </ForeignHostContextProvider>
      ),
    });

    expect(host.querySelector('i')?.textContent).toBe('context');

    gate.resolve();
    await settle();
  });

  test('an undefined identity key does not wipe the context identity', async () => {
    const { provider, render } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });

    const view = (identity: IForeignIdentity): ReactElement => {
      return (
        <ForeignHostContextProvider remotes={remotes} identity={identity}>
          <ForeignOutlet remote="shop" basePath="/" identity={{ tenantId: undefined }} />
        </ForeignHostContextProvider>
      );
    };

    const { root } = await show({ element: view({ tenantId: 'a' }) });

    await settle();
    await act(async () => {
      root.render(view({ tenantId: 'b' }));
    });
    await settle();
    await settle();

    expect(render).toHaveBeenCalledTimes(2);
  });

  test('an onError that throws does not lock the outlet: retry still mounts', async () => {
    let attempts = 0;
    const { provider, render } = makeProvider({
      onRender: () => {
        attempts += 1;

        if (attempts === 1) {
          throw new Error('first try fails');
        }
      },
    });
    const remotes = makeRemotes({ providers: { shop: provider } });
    const onError = mock((_opts: { remote: string; error: unknown }): void => {
      throw new Error('the host callback failed');
    });

    const { host } = await show({
      element: (
        <ForeignHostContextProvider
          remotes={remotes}
          onError={onError}
          fallback={{
            error: ({ retry }) => {
              return <button onClick={retry}>retry</button>;
            },
          }}
        >
          <ForeignOutlet remote="shop" basePath="/" />
        </ForeignHostContextProvider>
      ),
    });

    await settle();
    await act(async () => {
      host.querySelector('button')?.click();
    });
    await settle();
    await settle();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(2);
    expect(host.querySelectorAll('span')).toHaveLength(1);
  });

  test('retry loads the remote again with isFresh', async () => {
    let attempts = 0;
    const { provider, render } = makeProvider({
      onRender: () => {
        attempts += 1;

        if (attempts === 1) {
          throw new Error('first try fails');
        }
      },
    });
    const base = makeRemotes({ providers: { shop: provider } });
    const fresh: (boolean | undefined)[] = [];
    const remotes: IForeignRemotesLike = {
      get: base.get,
      load: (loadOptions) => {
        fresh.push(loadOptions.isFresh);

        return base.load(loadOptions);
      },
    };

    const { host } = await show({
      element: (
        <ForeignHostContextProvider
          remotes={remotes}
          fallback={{
            error: ({ retry }) => {
              return <button onClick={retry}>retry</button>;
            },
          }}
        >
          <ForeignOutlet remote="shop" basePath="/" />
        </ForeignHostContextProvider>
      ),
    });

    await settle();

    const button = host.querySelector('button');

    expect(button).not.toBeNull();

    await act(async () => {
      button?.click();
    });
    await settle();
    await settle();

    expect(fresh).toEqual([false, true]);
    expect(render).toHaveBeenCalledTimes(2);
    expect(host.querySelector('button')).toBeNull();
    expect(host.querySelectorAll('span')).toHaveLength(1);
  });

  test('unmount while the remote renders aborts the signal it was given', async () => {
    const seen: AbortSignal[] = [];
    const { provider } = makeProvider({
      onRender: (options) => {
        const { signal } = options;

        if (!signal) {
          return undefined;
        }

        seen.push(signal);

        return new Promise<void>((resolve) => {
          signal.addEventListener('abort', () => {
            resolve();
          });
        });
      },
    });
    const remotes = makeRemotes({ providers: { shop: provider } });
    const { root } = await show({
      element: (
        <ForeignHostContextProvider remotes={remotes}>
          <ForeignOutlet remote="shop" basePath="/" />
        </ForeignHostContextProvider>
      ),
    });

    await settle();
    expect(seen).toHaveLength(1);
    expect(seen[0]?.aborted).toBe(false);

    await act(async () => {
      root.unmount();
    });
    await settle();

    expect(seen[0]?.aborted).toBe(true);
  });

  test('unmount while loading leaves no live remote', async () => {
    const { provider, render, destroy } = makeProvider({});
    const gate = Promise.withResolvers<void>();
    const remotes = makeRemotes({ providers: { shop: provider }, gate: gate.promise });

    const { host, root } = await show({
      element: (
        <ForeignHostContextProvider remotes={remotes}>
          <ForeignOutlet remote="shop" basePath="/" />
        </ForeignHostContextProvider>
      ),
    });

    await act(async () => {
      root.unmount();
    });

    gate.resolve();
    await settle();
    await settle();

    expect(render.mock.calls.length).toBe(destroy.mock.calls.length);
    expect(host.querySelectorAll('span')).toHaveLength(0);

    for (const call of render.mock.calls) {
      expect(call[0].dom.childElementCount).toBe(0);
    }
  });

  test('a contract mismatch reaches the error fallback', async () => {
    const { provider, render } = makeProvider({ contract: described('1') });
    const remotes = makeRemotes({
      providers: { shop: provider },
      contractVersions: { shop: '2' },
    });
    const onError = mock((_opts: { remote: string; error: unknown }): void => {});

    const { host } = await show({
      element: (
        <ForeignHostContextProvider
          remotes={remotes}
          onError={onError}
          fallback={{
            error: ({ error }) => {
              return <b>{Reflect.get(Reflect.get(error ?? {}, 'normalized') ?? {}, 'code')}</b>;
            },
          }}
        >
          <ForeignOutlet remote="shop" basePath="/" />
        </ForeignHostContextProvider>
      ),
    });

    await settle();

    expect(host.querySelector('b')?.textContent).toBe(ForeignErrorCodes.CONTRACT_MISMATCH);
    expect(render).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  test('StrictMode ends with one live remote', async () => {
    const { provider, render, destroy } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });

    const { host } = await show({
      element: (
        <StrictMode>
          <ForeignHostContextProvider remotes={remotes}>
            <ForeignOutlet remote="shop" basePath="/" />
          </ForeignHostContextProvider>
        </StrictMode>
      ),
    });

    await settle();
    await settle();
    await settle();

    expect(host.querySelectorAll('span')).toHaveLength(1);
    expect(render.mock.calls.length - destroy.mock.calls.length).toBe(1);
  });
});

describe('useForeignHost', () => {
  test('throws outside a provider', async () => {
    const Probe = (): ReactElement => {
      useForeignHost();

      return <span />;
    };

    const original = console.error;

    console.error = () => {};

    try {
      const error = await rejectionOf({ task: show({ element: <Probe /> }) });

      expect(error).toMatchObject({ normalized: { code: ForeignErrorCodes.HOST_MISSING } });
    } finally {
      console.error = original;
    }
  });
});
