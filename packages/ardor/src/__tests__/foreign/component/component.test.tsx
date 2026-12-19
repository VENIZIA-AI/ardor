import { DurationUnits } from '@venizia/ignis-helpers/common';
import { rejectionOf } from '../ipc/ipc.helper.ts';
import 'reflect-metadata';

import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';

import { AbstractArdorApplication, type IApplicationInfo } from '@venizia/ardor-kernel';
import { ApplicationContext } from '@venizia/ardor-react';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import {
  ForeignComponent,
  ForeignHostProvider,
  type IForeignComponentOptions,
} from '../../../foreign/component/index.ts';
import { IPCComponent } from '../../../foreign/controller/index.ts';
import { IPCChannelStatuses } from '../../../foreign/ipc/index.ts';
import { ForeignErrorCodes, ForeignScopes } from '../../../foreign/wire/index.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeProvider, makeRemotes } from '../support/mount.helper.ts';
import { useForeignHost } from '../../../foreign/host/contexts/host.context.tsx';
import type { IForeignRemotesLike } from '../../../foreign/host/common/types.ts';
import { ForeignOutlet } from '../../../foreign/host/outlet/outlet.component.tsx';

const boot = async (opts: {
  options?: IForeignComponentOptions;
  hasIPC?: boolean;
  /** `false` leaves `ForeignComponent` out of the application. */
  hasForeign?: boolean;
}): Promise<AbstractArdorApplication> => {
  const { options, hasIPC, hasForeign = true } = opts;

  class ShellApplication extends AbstractArdorApplication {
    getAppInfo(): IApplicationInfo {
      return { name: 'shell', version: '0.0.0', description: 'A shell' };
    }

    bindContext(): void {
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

const SHOP = {
  name: 'shop',
  load: () => {
    return Promise.resolve(undefined);
  },
};

const LIST: IForeignComponentOptions['remotes'] = () => {
  return [SHOP];
};

/** Puts a stand-in under the loader the component built, so no test reaches Module Federation. */
const serve = (opts: {
  application: AbstractArdorApplication;
  stand: IForeignRemotesLike;
}): ForeignComponent => {
  const { application, stand } = opts;
  const key = application.getMetadataRegistry().getBindingKey({ target: ForeignComponent });
  const component = key ? application.get({ key }) : undefined;

  if (!(component instanceof ForeignComponent)) {
    throw new Error('ForeignComponent is not registered');
  }

  spyOn(component.host.remotes, 'get').mockImplementation(stand.get);
  spyOn(component.host.remotes, 'load').mockImplementation(stand.load);

  return component;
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
  test('the host provider gives an outlet the remotes and the channel server of the application', async () => {
    const { provider, render } = makeProvider({});
    const stand = makeRemotes({ providers: { shop: provider } });
    const application = await boot({
      options: { remotes: LIST, fallback: { loading: <i>wait</i> } },
      hasIPC: true,
    });

    serve({ application, stand });

    const host = await show({
      element: inApplication({
        application,
        children: (
          <ForeignHostProvider>
            <ForeignOutlet remote="shop" basePath="/shop" />
          </ForeignHostProvider>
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
    const stand = makeRemotes({ providers: { shop: provider } });
    const application = await boot({ options: { remotes: LIST } });

    serve({ application, stand });

    await show({
      element: inApplication({
        application,
        children: (
          <ForeignHostProvider>
            <ForeignOutlet remote="shop" basePath="/" />
          </ForeignHostProvider>
        ),
      }),
    });

    await settle();

    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[0].ipc).toBeUndefined();
  });

  test('the component builds the loader from its remotes option', async () => {
    const application = await boot({ options: { remotes: LIST } });
    const key = application.getMetadataRegistry().getBindingKey({ target: ForeignComponent });
    const component = key ? application.get({ key }) : undefined;

    if (!(component instanceof ForeignComponent)) {
      throw new Error('ForeignComponent is not registered');
    }

    const result = await component.host.remotes.list();
    expect(
      result.map((item) => {
        return item.name;
      }),
    ).toEqual(['shop']);
  });

  test('a leaveTimeout that is zero is refused when the application starts', async () => {
    const failure = await rejectionOf({
      task: boot({
        options: { remotes: LIST, leaveTimeout: { value: 0, unit: DurationUnits.SECOND } },
      }),
    });

    expect(String(failure)).toContain('leave timeout');
  });

  test('a heartbeat with a timeout shorter than its interval is refused when the application starts', async () => {
    const failure = await rejectionOf({
      task: boot({
        options: {
          remotes: LIST,
          heartbeat: {
            use: true,
            interval: { value: 60, unit: DurationUnits.SECOND },
            timeout: { value: 10, unit: DurationUnits.SECOND },
          },
        },
      }),
    });

    expect(String(failure)).toContain('heartbeat');
  });

  test('a prop of the host provider beats the option', async () => {
    const application = await boot({ options: { remotes: LIST, identity: { tenantId: 'a' } } });
    let seen: string | undefined;

    const Probe = (): ReactElement => {
      seen = useForeignHost().identity.tenantId;

      return <b>probe</b>;
    };

    await show({
      element: inApplication({
        application,
        children: (
          <ForeignHostProvider identity={{ tenantId: 'b' }}>
            <Probe />
          </ForeignHostProvider>
        ),
      }),
    });

    expect(seen).toBe('b');
  });

  test('the host provider merges identity and fallback key by key with the option', async () => {
    const loading = <i>loading</i>;
    const application = await boot({
      options: { remotes: LIST, identity: { tenantId: 'a', userId: 'u' }, fallback: { loading } },
    });
    let seen:
      | { tenantId?: string; userId?: string; hasLoading: boolean; hasError: boolean }
      | undefined;

    const Probe = (): ReactElement => {
      const host = useForeignHost();

      seen = {
        tenantId: host.identity.tenantId,
        userId: host.identity.userId,
        hasLoading: host.fallback?.loading === loading,
        hasError: host.fallback?.error !== undefined,
      };

      return <b>probe</b>;
    };

    await show({
      element: inApplication({
        application,
        children: (
          <ForeignHostProvider
            identity={{ userId: 'v' }}
            fallback={{
              error: () => {
                return <u>failed</u>;
              },
            }}
          >
            <Probe />
          </ForeignHostProvider>
        ),
      }),
    });

    expect(seen).toEqual({ tenantId: 'a', userId: 'v', hasLoading: true, hasError: true });
  });

  test('the option is used when the host provider gets no prop', async () => {
    const application = await boot({ options: { remotes: LIST, identity: { tenantId: 'a' } } });
    let seen: string | undefined;

    const Probe = (): ReactElement => {
      seen = useForeignHost().identity.tenantId;

      return <b>probe</b>;
    };

    await show({
      element: inApplication({
        application,
        children: (
          <ForeignHostProvider>
            <Probe />
          </ForeignHostProvider>
        ),
      }),
    });

    expect(seen).toBe('a');
  });

  test('a component with no options throws a clear error when the host provider reads it', async () => {
    const application = await boot({});
    let failure: unknown;

    try {
      renderToString(
        inApplication({
          application,
          children: <ForeignHostProvider />,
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

  test('without ForeignComponent the host provider throws a clear error', async () => {
    const application = await boot({ hasForeign: false });
    let failure: unknown;

    try {
      renderToString(
        inApplication({
          application,
          children: <ForeignHostProvider />,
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
});
