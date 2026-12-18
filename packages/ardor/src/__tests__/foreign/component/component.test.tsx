import 'reflect-metadata';

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';

import { AbstractArdorApplication, type IApplicationInfo } from '@venizia/ardor-kernel';
import { ApplicationContext } from '@venizia/ardor-react';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import {
  ForeignComponent,
  ForeignComponentBindings,
  type IForeignComponentOptions,
  ForeignShellProvider,
} from '../../../foreign/component/index.ts';
import { IPCComponent } from '../../../foreign/controller/index.ts';
import { IPCChannelStatuses } from '../../../foreign/ipc/index.ts';
import { ForeignErrorCodes, ForeignScopes } from '../../../foreign/wire/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeProvider, makeRemotes } from '../support/mount.helper.ts';
import { ArdorHost } from '../../../foreign/host/context.tsx';
import { ForeignOutlet } from '../../../foreign/host/outlet.tsx';

const boot = async (opts: {
  options?: IForeignComponentOptions;
  /** Bound under `ForeignComponentBindings.OPTIONS` instead of handed to `component()`. */
  boundOptions?: IForeignComponentOptions;
  hasIPC?: boolean;
  /** `false` leaves `ForeignComponent` out of the application. */
  hasForeign?: boolean;
}): Promise<AbstractArdorApplication> => {
  const { options, boundOptions, hasIPC, hasForeign = true } = opts;

  class ShellApplication extends AbstractArdorApplication {
    getAppInfo(): IApplicationInfo {
      return { name: 'shell', version: '0.0.0', description: 'A shell' };
    }

    bindContext(): void {
      if (boundOptions) {
        this.bind({ key: ForeignComponentBindings.OPTIONS }).toValue(boundOptions);
      }

      if (options) {
        this.component(ForeignComponent, { options });
      } else if (hasForeign) {
        this.component(ForeignComponent);
      }

      if (hasIPC) {
        this.component(IPCComponent);
      }
    }
  }

  const application = new ShellApplication();

  await application.start();

  return application;
};

const inApplication = (opts: {
  application: AbstractArdorApplication;
  children: ReactElement;
}): ReactElement => {
  return (
    <ApplicationContext.Provider value={{ container: opts.application, logger: null }}>
      {opts.children}
    </ApplicationContext.Provider>
  );
};

const roots: Root[] = [];

const show = async (opts: { element: ReactElement }): Promise<HTMLElement> => {
  const host = document.createElement('div');
  const root = createRoot(host);

  roots.push(root);
  await act(async () => {
    root.render(opts.element);
  });

  return host;
};

const settle = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
});

afterAll(async () => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  await unregisterDom();
});

afterEach(async () => {
  const pending = roots.splice(0);

  for (const root of pending) {
    await act(async () => {
      root.unmount();
    });
  }
});

describe('ForeignComponent', () => {
  test('the shell provider gives an outlet the remotes and the channel server of the application', async () => {
    const { provider, render } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const application = await boot({
      options: { remotes, fallback: { loading: <i>wait</i> } },
      hasIPC: true,
    });

    const host = await show({
      element: inApplication({
        application,
        children: (
          <ForeignShellProvider>
            <ForeignOutlet remote="shop" basePath="/shop" />
          </ForeignShellProvider>
        ),
      }),
    });

    await settle();

    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[0].basename).toBe('/shop');
    expect(render.mock.calls[0]?.[0].ipc?.status).toBe(IPCChannelStatuses.CONNECTED);
    expect(render.mock.calls[0]?.[0].ipc?.remote).toBe(ForeignScopes.HOST);
    expect(host.querySelector('span')).not.toBeNull();
  });

  test('without IPCComponent the outlet mounts with no channel', async () => {
    const { provider, render } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const application = await boot({ options: { remotes } });

    await show({
      element: inApplication({
        application,
        children: (
          <ForeignShellProvider>
            <ForeignOutlet remote="shop" basePath="/" />
          </ForeignShellProvider>
        ),
      }),
    });

    await settle();

    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[0].ipc).toBeUndefined();
  });

  test('a prop of the shell provider beats the option', async () => {
    const remotes = makeRemotes({ providers: {} });
    const application = await boot({ options: { remotes, identity: { tenantId: 'a' } } });
    let seen: string | undefined;

    const Probe = (): ReactElement => {
      seen = ArdorHost.useForeignHost().identity.tenantId;

      return <b>probe</b>;
    };

    await show({
      element: inApplication({
        application,
        children: (
          <ForeignShellProvider identity={{ tenantId: 'b' }}>
            <Probe />
          </ForeignShellProvider>
        ),
      }),
    });

    expect(seen).toBe('b');
  });

  test('a component with no options throws a clear error when the shell provider reads it', async () => {
    const application = await boot({});
    let failure: unknown;

    try {
      renderToString(
        inApplication({
          application,
          children: <ForeignShellProvider />,
        }),
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      statusCode: 500,
      normalized: { code: ForeignErrorCodes.COMPONENT_UNCONFIGURED },
    });
  });

  test('the shell provider works from its props alone when ForeignComponent is not registered', async () => {
    const { provider, render } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const application = await boot({ hasForeign: false });
    let seen: string | undefined;

    const Probe = (): ReactElement => {
      seen = ArdorHost.useForeignHost().identity.tenantId;

      return <b>probe</b>;
    };

    await show({
      element: inApplication({
        application,
        children: (
          <ForeignShellProvider remotes={remotes} identity={{ tenantId: 'a' }}>
            <Probe />
            <ForeignOutlet remote="shop" basePath="/" />
          </ForeignShellProvider>
        ),
      }),
    });

    await settle();

    expect(seen).toBe('a');
    expect(render).toHaveBeenCalledTimes(1);
  });

  test('without ForeignComponent and without a remotes prop the shell provider throws a clear error', async () => {
    const application = await boot({ hasForeign: false });
    let failure: unknown;

    try {
      renderToString(
        inApplication({
          application,
          children: <ForeignShellProvider />,
        }),
      );
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({
      statusCode: 500,
      normalized: { code: ForeignErrorCodes.COMPONENT_UNCONFIGURED },
    });
  });

  test('the component reads its options from ForeignComponentBindings.OPTIONS when none were passed', async () => {
    const remotes = makeRemotes({ providers: {} });
    const application = await boot({ boundOptions: { remotes, identity: { tenantId: 'bound' } } });
    let seen: string | undefined;

    const Probe = (): ReactElement => {
      seen = ArdorHost.useForeignHost().identity.tenantId;

      return <b>probe</b>;
    };

    await show({
      element: inApplication({
        application,
        children: (
          <ForeignShellProvider>
            <Probe />
          </ForeignShellProvider>
        ),
      }),
    });

    expect(seen).toBe('bound');
  });

  test('a registered component with no options does not stop a shell provider given remotes', async () => {
    const { provider, render } = makeProvider({});
    const remotes = makeRemotes({ providers: { shop: provider } });
    const application = await boot({});

    await show({
      element: inApplication({
        application,
        children: (
          <ForeignShellProvider remotes={remotes}>
            <ForeignOutlet remote="shop" basePath="/" />
          </ForeignShellProvider>
        ),
      }),
    });

    await settle();

    expect(render).toHaveBeenCalledTimes(1);
  });
});
