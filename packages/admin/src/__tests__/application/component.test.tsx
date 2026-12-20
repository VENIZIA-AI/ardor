import React from 'react';

import { ActScreen } from '#src/__tests__/support/act-screen';
import { ArdorApplication } from '#src/application/component';
import type { TI18nSource } from '#src/common/index';
import type { TArdorRoute, TFeature } from '#src/feature/index';
import { Feature } from '#src/feature/index';
import { useFeatures } from '#src/feature/use-features';
import { DefaultI18nProvider } from '#src/i18n/provider';
import { configureStore, type Store } from '@reduxjs/toolkit';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CoreBindings, DefaultAuthService } from '@venizia/ardor-kernel';
import { FakeStorage } from '@venizia/ardor-kernel/testing';
import { SelectorHook, useApplicationLogger } from '@venizia/ardor-react';
import { type ILogger, LoggerFactory, LogLevels } from '@venizia/ignis-helpers/core';
import { BindingKey, Container } from '@venizia/ignis-inversion';
import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { type AuthProvider, useEditController, useShowController, useTranslate } from 'ra-core';
import { MemoryRouter } from 'react-router-dom';

const ReportList = () => {
  const translate = useTranslate();

  return <h1>{translate('reports.title')}</h1>;
};

const createContainer = (opts: {
  load: () => Promise<object>;
  withAuthProvider?: boolean;
  list?: () => React.ReactElement;
  i18nSources?: Record<string, TI18nSource>;
}) => {
  const reports = Feature.define({
    name: 'reports',
    resources: [{ name: 'reports', list: opts.list ?? ReportList }],
    messages: { en: opts.load },
  });

  const container = new Container();
  container
    .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.FEATURES }) })
    .toValue([reports]);
  container
    .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) })
    .toValue({});

  if (opts.withAuthProvider ?? true) {
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }) })
      .toValue({ use: true });
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }) })
      .toValue({
        checkAuth: () => {
          return Promise.resolve();
        },
        checkError: () => {
          return Promise.resolve();
        },
        login: () => {
          return Promise.resolve();
        },
        logout: () => {
          return Promise.resolve();
        },
        getPermissions: () => {
          return Promise.resolve();
        },
      });
  }

  container
    .bind({ key: CoreBindings.DEFAULT_I18N_PROVIDER })
    .toValue(
      new DefaultI18nProvider({ i18nSources: opts.i18nSources }, [reports]).value(container),
    );

  return container;
};

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('ArdorApplication with features', () => {
  test("mounts a feature's resource once its lazy messages for the initial locale are loaded", async () => {
    const load = mock(() => {
      return Promise.resolve({ reports: { title: 'Monthly reports' } });
    });

    render(
      <MemoryRouter>
        <ArdorApplication
          container={createContainer({ load })}
          reduxStore={configureStore({
            reducer: () => {
              return {};
            },
          })}
          suspense={<span>loading</span>}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('loading')).toBeDefined();
    const result = await ActScreen.findByText('Monthly reports');
    expect(result).toBeDefined();
    expect(load).toHaveBeenCalledTimes(1);
  });

  // No sign-in is a configuration, not a defect: leave the auth provider unbound.
  test('renders without an auth provider bound', async () => {
    const load = mock(() => {
      return Promise.resolve({ reports: { title: 'Monthly reports' } });
    });

    render(
      <MemoryRouter>
        <ArdorApplication
          container={createContainer({ load, withAuthProvider: false })}
          reduxStore={configureStore({
            reducer: () => {
              return {};
            },
          })}
          suspense={<span>loading</span>}
        />
      </MemoryRouter>,
    );

    const result = await ActScreen.findByText('Monthly reports');
    expect(result).toBeDefined();
  });

  test("mounts once the application's lazy messages of the initial locale are loaded", async () => {
    const loadSource = mock(() => {
      return Promise.resolve({ ra: { action: { add: 'Add it' } } });
    });

    render(
      <MemoryRouter>
        <ArdorApplication
          container={createContainer({
            load: () => {
              return Promise.resolve({ reports: { title: 'Monthly reports' } });
            },
            i18nSources: { en: loadSource },
          })}
          reduxStore={configureStore({
            reducer: () => {
              return {};
            },
          })}
          suspense={<span>loading</span>}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('loading')).toBeDefined();
    await ActScreen.findByText('Monthly reports');
    expect(loadSource).toHaveBeenCalledTimes(1);
  });

  test("mounts in English when the application's lazy messages fail to load", async () => {
    const error = spyOn(console, 'error').mockImplementation(() => {
      return undefined;
    });

    try {
      render(
        <MemoryRouter>
          <ArdorApplication
            container={createContainer({
              load: () => {
                return Promise.resolve({ reports: { title: 'Monthly reports' } });
              },
              i18nSources: {
                en: () => {
                  return Promise.reject(new Error('remote file is down'));
                },
              },
            })}
            reduxStore={configureStore({
              reducer: () => {
                return {};
              },
            })}
            suspense={<span>loading</span>}
          />
        </MemoryRouter>,
      );

      await ActScreen.findByText('Monthly reports');
      expect(
        error.mock.calls.some((call) => {
          return String(call[0]).includes('failed to load');
        }),
      ).toBe(true);
    } finally {
      error.mockRestore();
    }
  });

  test('resolves the providers once per container, however often it renders', async () => {
    const load = mock(() => {
      return Promise.resolve({ reports: { title: 'Monthly reports' } });
    });
    const container = createContainer({ load });
    const getSpy = spyOn(container, 'get');
    const reduxStore = configureStore({
      reducer: () => {
        return {};
      },
    });

    const tree = (title: string) => {
      return (
        <MemoryRouter>
          <ArdorApplication
            container={container}
            reduxStore={reduxStore}
            suspense={<span>loading</span>}
            title={title}
          />
        </MemoryRouter>
      );
    };

    const { rerender } = render(tree('one'));
    const result = await ActScreen.findByText('Monthly reports');
    expect(result).toBeDefined();
    rerender(tree('two'));
    rerender(tree('three'));

    const resolved = (key: string) => {
      return getSpy.mock.calls.filter(([opts]) => {
        return (opts as { key: string }).key === key;
      }).length;
    };

    expect(resolved(CoreBindings.DEFAULT_REST_DATA_PROVIDER)).toBe(1);
    expect(resolved(CoreBindings.DEFAULT_AUTH_PROVIDER)).toBe(1);
    expect(resolved(CoreBindings.DEFAULT_I18N_PROVIDER)).toBe(1);
  });
});

const InvoiceList = () => {
  return <h1>Open invoices</h1>;
};

const InvoiceReminders = () => {
  return <h1>Reminders</h1>;
};

const invoices = Feature.define({
  name: 'invoices',
  resources: [{ name: 'invoices', list: InvoiceList }],
  routes: [{ path: '/reminders', element: <InvoiceReminders /> }],
});

const reports = Feature.define({
  name: 'reports',
  resources: [{ name: 'reports', list: ReportList }],
  messages: { en: { reports: { title: 'Monthly reports' } } },
});

const createFeatureContainer = () => {
  const container = new Container();
  container
    .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.FEATURES }) })
    .toValue([invoices, reports]);
  container
    .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) })
    .toValue({});
  container
    .bind({ key: CoreBindings.DEFAULT_I18N_PROVIDER })
    .toValue(new DefaultI18nProvider({}, [invoices, reports]).value(container));

  return container;
};

describe('ArdorApplication features prop', () => {
  const renderAt = (opts: { path: string; features?: Array<TFeature> }) => {
    return render(
      <MemoryRouter initialEntries={[opts.path]}>
        <ArdorApplication
          container={createFeatureContainer()}
          reduxStore={configureStore({
            reducer: () => {
              return {};
            },
          })}
          suspense={<span>loading</span>}
          {...(opts.features ? { features: opts.features } : {})}
        />
      </MemoryRouter>,
    );
  };

  test('mounts every bound feature when no list is passed', async () => {
    renderAt({ path: '/reports' });
    const result = await ActScreen.findByText('Monthly reports');
    expect(result).toBeDefined();
    cleanup();

    renderAt({ path: '/invoices' });
    const result2 = await ActScreen.findByText('Open invoices');
    expect(result2).toBeDefined();
    cleanup();

    renderAt({ path: '/reminders' });
    const result3 = await ActScreen.findByText('Reminders');
    expect(result3).toBeDefined();
  });

  test("mounts only the passed list's resources and routes", async () => {
    renderAt({ path: '/invoices', features: [invoices] });
    const result = await ActScreen.findByText('Open invoices');
    expect(result).toBeDefined();
    cleanup();

    renderAt({ path: '/reminders', features: [invoices] });
    const result2 = await ActScreen.findByText('Reminders');
    expect(result2).toBeDefined();
    cleanup();

    // The container still binds `reports`; the list left it out, so its page is not mounted.
    const { container } = renderAt({ path: '/reports', features: [invoices] });
    await ActScreen.settle();

    expect(screen.queryByText('Monthly reports')).toBeNull();
    expect(container.textContent).toBe('');
  });

  test('an empty list mounts no feature', async () => {
    const { container } = renderAt({ path: '/invoices', features: [] });
    await ActScreen.settle();

    expect(screen.queryByText('Open invoices')).toBeNull();
    expect(container.textContent).toBe('');
  });

  test('useFeatures returns the mounted features, not every bound one', async () => {
    const MountedNames = () => {
      const features = useFeatures();

      return (
        <p>{`mounted: ${features
          .map((feature) => {
            return feature.name;
          })
          .join(',')}`}</p>
      );
    };

    const names = Feature.define({
      name: 'names',
      routes: [{ path: '/names', element: <MountedNames /> }],
    });
    const container = createFeatureContainer();
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.FEATURES }) })
      .toValue([invoices, reports, names]);

    render(
      <MemoryRouter initialEntries={['/names']}>
        <ArdorApplication
          container={container}
          suspense={<span>loading</span>}
          features={[invoices, names]}
        />
      </MemoryRouter>,
    );

    const result = await ActScreen.findByText('mounted: invoices,names');
    expect(result).toBeDefined();
  });
});

// The default logger of an ArdorApplication is built like every other one, from a BaseHelper, so the
// resolver an application installs at startup (the debugging page shows it) silences its debug lines too.
// The default logger of an ArdorApplication comes from LoggerFactory like every other one, so the level an
// application sets at startup (the debugging page shows it) decides its debug lines too.
describe('ArdorApplication logger', () => {
  const LoggingList = () => {
    const logger = useApplicationLogger();
    logger.debug('[LoggingList] debug');
    logger.info('[LoggingList] info');

    return <h1>Logged</h1>;
  };

  const mountAndRead = async (opts: { level: typeof LogLevels.DEBUG | typeof LogLevels.INFO }) => {
    const debug = spyOn(console, 'debug').mockImplementation(() => {
      return undefined;
    });
    const info = spyOn(console, 'log').mockImplementation(() => {
      return undefined;
    });

    try {
      // oxlint-disable-next-line react-hooks/rules-of-hooks -- LoggerFactory.use sets a level; it is not a React hook
      LoggerFactory.use({ level: opts.level });

      render(
        <MemoryRouter>
          <ArdorApplication
            container={createContainer({
              load: () => {
                return Promise.resolve({ reports: { title: 'Monthly reports' } });
              },
              list: LoggingList,
            })}
            reduxStore={configureStore({
              reducer: () => {
                return {};
              },
            })}
            suspense={<span>loading</span>}
          />
        </MemoryRouter>,
      );

      await ActScreen.findByText('Logged');

      return { debug: debug.mock.calls.length, info: info.mock.calls.length };
    } finally {
      LoggerFactory.reset();
      debug.mockRestore();
      info.mockRestore();
    }
  };

  /** The logger the loading fallback and the mounted page each read, on every render. */
  const readLoggers = async (opts: { logger?: ILogger }) => {
    const loading: unknown[] = [];
    const mounted: unknown[] = [];

    const Loading = () => {
      loading.push(useApplicationLogger());

      return <span>loading</span>;
    };

    const Page = () => {
      mounted.push(useApplicationLogger());

      return <h1>Mounted</h1>;
    };

    render(
      <MemoryRouter>
        <ArdorApplication
          container={createContainer({
            load: () => {
              return Promise.resolve({ reports: { title: 'Monthly reports' } });
            },
            list: Page,
          })}
          logger={opts.logger}
          suspense={<Loading />}
        />
      </MemoryRouter>,
    );

    await ActScreen.findByText('Mounted');

    return { loading, mounted };
  };

  test('gives the loading fallback and the mounted pages the logger the application passes', async () => {
    const logger = LoggerFactory.getLogger(['passed']);

    const { loading, mounted } = await readLoggers({ logger });

    expect(loading.length).toBeGreaterThan(0);
    expect(mounted.length).toBeGreaterThan(0);
    expect(
      [...loading, ...mounted].every((read) => {
        return read === logger;
      }),
    ).toBe(true);
  });

  test('builds its default logger once, for the loading fallback and the mounted pages', async () => {
    const build = spyOn(LoggerFactory, 'getLogger');

    try {
      const { loading, mounted } = await readLoggers({});
      const reads = [...loading, ...mounted];
      const built = build.mock.calls.filter(([scopes]) => {
        return scopes.includes('ArdorApplication');
      });

      expect(loading.length).toBeGreaterThan(0);
      expect(mounted.length).toBeGreaterThan(0);
      expect(
        reads.every((read) => {
          return read === reads[0];
        }),
      ).toBe(true);
      expect(built).toHaveLength(1);
    } finally {
      build.mockRestore();
    }
  });

  test('drops its debug lines under LoggerFactory.use({ level: LogLevels.INFO }) and keeps the others', async () => {
    const calls = await mountAndRead({ level: LogLevels.INFO });

    expect(calls.debug).toBe(0);
    expect(calls.info).toBeGreaterThan(0);
  });

  test('writes its debug lines under LoggerFactory.use({ level: LogLevels.DEBUG })', async () => {
    const calls = await mountAndRead({ level: LogLevels.DEBUG });

    expect(calls.debug).toBeGreaterThan(0);
  });
});

describe('ArdorApplication and the data cache of a signed-out user', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const renderWithSession = () => {
    const authService = new DefaultAuthService();
    const container = createContainer({
      load: () => {
        return Promise.resolve({ reports: { title: 'R' } });
      },
    });
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_SERVICE }) })
      .toValue(authService);
    const queryClient = new QueryClient();
    queryClient.setQueryData(['reports', 'getList'], [{ id: 1, title: 'private' }]);

    render(
      <MemoryRouter>
        <ArdorApplication
          container={container}
          reduxStore={configureStore({
            reducer: () => {
              return {};
            },
          })}
          suspense={<span>loading</span>}
          queryClient={queryClient}
        />
      </MemoryRouter>,
    );

    return { authService, queryClient };
  };

  const settle = () => {
    return act(() => {
      return new Promise<void>((resolve) => {
        return setTimeout(resolve, 20);
      });
    });
  };

  test('a page that is open shows the data of the user signed in now, not the one that left', async () => {
    const authService = new DefaultAuthService();
    const container = createContainer({
      load: () => {
        return Promise.resolve({ reports: { title: 'R' } });
      },
    });
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_SERVICE }) })
      .toValue(authService);
    authService.saveAuth({
      userId: 7,
      username: 'alice',
      token: { value: 'jwt-alice', type: 'Bearer' },
    });

    const Probe = () => {
      const { data } = useQuery({
        queryKey: ['probe'],
        queryFn: () => {
          return Promise.resolve(authService.getAuth()?.value ?? 'nobody');
        },
      });

      return <p>{`data: ${data}`}</p>;
    };

    render(
      <MemoryRouter initialEntries={['/probe']}>
        <ArdorApplication
          container={container}
          reduxStore={configureStore({
            reducer: () => {
              return {};
            },
          })}
          suspense={<span>loading</span>}
          routes={[{ path: '/probe', element: <Probe /> }]}
        />
      </MemoryRouter>,
    );
    await ActScreen.findByText('data: jwt-alice');

    act(() => {
      authService.saveAuth({
        userId: 8,
        username: 'bob',
        token: { value: 'jwt-bob', type: 'Bearer' },
      });
    });

    await ActScreen.findByText('data: jwt-bob');
    expect(screen.queryByText('data: jwt-alice')).toBeNull();
  });

  test('is emptied when the session ends by any route', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
    });
    await settle();
    expect(queryClient.getQueryData(['reports', 'getList'])).toBeDefined();

    act(() => {
      authService.cleanUp();
    });
    await settle();

    expect(queryClient.getQueryData(['reports', 'getList'])).toBeUndefined();
  });

  test('is emptied after the redirect, not at once, when the session ends', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
    });
    await settle();
    const clear = spyOn(queryClient, 'resetQueries');

    act(() => {
      authService.cleanUp();
    });
    expect(clear).not.toHaveBeenCalled();
    await settle();

    expect(clear).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['reports', 'getList'])).toBeUndefined();
  });

  test('is emptied at once when another user signs in over the first, canAccess answers included', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
    });
    await settle();
    queryClient.setQueryData(['auth', 'canAccess', { resource: 'orders', action: 'list' }], true);

    act(() => {
      authService.saveAuth({ userId: 8, token: { value: 'bob', type: 'Bearer' } });
    });

    expect(queryClient.getQueryData(['reports', 'getList'])).toBeUndefined();
    expect(
      queryClient.getQueryData(['auth', 'canAccess', { resource: 'orders', action: 'list' }]),
    ).toBeUndefined();

    await settle();
  });

  test('is emptied when the next user signs in within the same tick as the sign-out', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
    });
    await settle();
    queryClient.setQueryData(['auth', 'canAccess', { resource: 'orders', action: 'list' }], true);

    act(() => {
      authService.cleanUp();
      authService.saveAuth({ userId: 8, token: { value: 'bob', type: 'Bearer' } });
    });
    await settle();

    expect(queryClient.getQueryData(['reports', 'getList'])).toBeUndefined();
    expect(
      queryClient.getQueryData(['auth', 'canAccess', { resource: 'orders', action: 'list' }]),
    ).toBeUndefined();
  });

  test('is kept when the token of the same user is refreshed', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
    });
    await settle();
    queryClient.setQueryData(['auth', 'canAccess', { resource: 'orders', action: 'list' }], true);
    const clear = spyOn(queryClient, 'resetQueries');

    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt-2', type: 'Bearer' } });
    });
    await settle();

    expect(clear).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(['reports', 'getList'])).toBeDefined();
    expect(
      queryClient.getQueryData(['auth', 'canAccess', { resource: 'orders', action: 'list' }]),
    ).toBe(true);
  });

  test('is kept by the first sign-in of a visitor who had no session', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    const clear = spyOn(queryClient, 'resetQueries');

    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
    });
    await settle();

    expect(clear).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(['reports', 'getList'])).toBeDefined();
  });

  test('is emptied when another user signs in over a session that was stored before the page loaded', async () => {
    const authService = new DefaultAuthService();
    authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
    const container = createContainer({
      load: () => {
        return Promise.resolve({ reports: { title: 'R' } });
      },
    });
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_SERVICE }) })
      .toValue(authService);
    const queryClient = new QueryClient();
    queryClient.setQueryData(['reports', 'getList'], [{ id: 1, title: 'private' }]);
    render(
      <MemoryRouter>
        <ArdorApplication
          container={container}
          reduxStore={configureStore({
            reducer: () => {
              return {};
            },
          })}
          suspense={<span>loading</span>}
          queryClient={queryClient}
        />
      </MemoryRouter>,
    );
    await ActScreen.findByText('R');

    act(() => {
      authService.saveAuth({ userId: 8, token: { value: 'bob', type: 'Bearer' } });
    });

    expect(queryClient.getQueryData(['reports', 'getList'])).toBeUndefined();

    await settle();
  });

  test('is emptied when another tab signs in another user', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
    });
    await settle();
    queryClient.setQueryData(['auth', 'canAccess', { resource: 'orders', action: 'list' }], true);

    // What another tab does: it writes the keys, and this tab hears the `storage` events.
    act(() => {
      new DefaultAuthService().saveAuth({ userId: 8, token: { value: 'bob', type: 'Bearer' } });

      for (const key of ['@app/auth/token', '@app/auth/identity']) {
        globalThis.dispatchEvent(
          Object.assign(new Event('storage'), { key, storageArea: localStorage }),
        );
      }
    });

    expect(queryClient.getQueryData(['reports', 'getList'])).toBeUndefined();
    expect(
      queryClient.getQueryData(['auth', 'canAccess', { resource: 'orders', action: 'list' }]),
    ).toBeUndefined();

    await settle();
  });

  test('is emptied once, with the token of the new user, when another tab writes its session key by key', async () => {
    class EventPerWriteStorage extends FakeStorage {
      override setItem(key: string, value: string): void {
        super.setItem(key, value);
        globalThis.dispatchEvent(
          Object.assign(new Event('storage'), { key, storageArea: localStorage }),
        );
      }
    }

    const restoreStorage = new EventPerWriteStorage().install();
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt-alice', type: 'Bearer' } });
    });
    await settle();
    const seen: Array<string | undefined> = [];
    const reset = spyOn(queryClient, 'resetQueries').mockImplementation(() => {
      seen.push(authService.getAuth()?.value);

      return Promise.resolve();
    });

    act(() => {
      new DefaultAuthService().saveAuth({ userId: 8, token: { value: 'jwt-bob', type: 'Bearer' } });
    });
    await settle();
    restoreStorage();

    expect(reset).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['jwt-bob']);
  });

  test('is emptied once, for the last of two switches close together, and ends with the token of the last user', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt-carol', type: 'Bearer' } });
    });
    await settle();
    const seen: Array<string | undefined> = [];
    const reset = spyOn(queryClient, 'resetQueries').mockImplementation(() => {
      seen.push(`${authService.getUser().userId}|${authService.getAuth()?.value}`);

      return Promise.resolve();
    });
    const otherTab = new DefaultAuthService();

    const tokenEvent = () => {
      globalThis.dispatchEvent(
        Object.assign(new Event('storage'), { key: '@app/auth/token', storageArea: localStorage }),
      );
    };

    act(() => {
      otherTab.saveAuth({ userId: 8, token: { value: 'jwt-alice', type: 'Bearer' } });
      // The second switch has stored its identity when this tab handles the event of the first token.
      localStorage.setItem('@app/auth/identity', JSON.stringify({ userId: 9 }));
      tokenEvent();
    });
    await settle();
    act(() => {
      otherTab.saveAuth({ userId: 9, token: { value: 'jwt-bob', type: 'Bearer' } });
      tokenEvent();
    });
    await settle();

    expect(reset).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['9|jwt-bob']);
  });

  test('stops listening when the application unmounts', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');
    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
    });
    await settle();
    const clear = spyOn(queryClient, 'resetQueries');

    cleanup();
    act(() => {
      authService.cleanUp();
    });
    await settle();

    expect(clear).not.toHaveBeenCalled();
  });

  test('is kept while the session lives', async () => {
    const { authService, queryClient } = renderWithSession();
    await ActScreen.findByText('R');

    act(() => {
      authService.saveAuth({ userId: 7, token: { value: 'jwt', type: 'Bearer' } });
      authService.saveAuth({ userId: 7, token: { value: 'jwt2', type: 'Bearer' } });
    });
    await settle();

    expect(queryClient.getQueryData(['reports', 'getList'])).toBeDefined();
  });
});

describe('ArdorApplication reduxStore', () => {
  const { useAppSelector } = SelectorHook.create<{ greeting: string }>();

  const Greeting = () => {
    return (
      <p>
        {useAppSelector((state) => {
          return state.greeting;
        })}
      </p>
    );
  };

  const renderApplication = (opts: { reduxStore?: Store; element: React.ReactElement }) => {
    return render(
      <MemoryRouter initialEntries={['/greeting']}>
        <ArdorApplication
          container={createContainer({
            load: () => {
              return Promise.resolve({});
            },
            withAuthProvider: false,
          })}
          suspense={<span>loading</span>}
          routes={[{ path: '/greeting', element: opts.element }]}
          {...(opts.reduxStore ? { reduxStore: opts.reduxStore } : {})}
        />
      </MemoryRouter>,
    );
  };

  test('is not needed: an application without one mounts and renders a route', async () => {
    renderApplication({ element: <p>Hello without a store</p> });

    const result = await ActScreen.findByText('Hello without a store');
    expect(result).toBeDefined();
  });

  test('is provided to the routes when passed', async () => {
    renderApplication({
      reduxStore: configureStore({
        reducer: () => {
          return { greeting: 'Hello from the store' };
        },
      }),
      element: <Greeting />,
    });

    const result2 = await ActScreen.findByText('Hello from the store');
    expect(result2).toBeDefined();
  });
});

// react-admin does not check a custom route: `checkAuth` and `canAccess` run only for a route that
// declares `access`.
describe('ArdorApplication route access', () => {
  const AdminPage = () => {
    return <h1>Admin only</h1>;
  };

  const createGuardedContainer = (opts: {
    checkAuth: () => Promise<void>;
    canAccess: (params: { resource: string; action: string }) => Promise<boolean>;
    features?: Array<TFeature>;
    logout?: () => Promise<void>;
  }) => {
    const features = opts.features ?? [];
    const container = new Container();
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.FEATURES }) })
      .toValue(features);
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) })
      .toValue({});
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }) })
      .toValue({ use: true });
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }) })
      .toValue({
        checkAuth: opts.checkAuth,
        checkError: () => {
          return Promise.resolve();
        },
        login: () => {
          return Promise.resolve();
        },
        logout:
          opts.logout ??
          (() => {
            return Promise.resolve();
          }),
        getPermissions: () => {
          return Promise.resolve();
        },
        canAccess: opts.canAccess,
      });
    container
      .bind({ key: CoreBindings.DEFAULT_I18N_PROVIDER })
      .toValue(new DefaultI18nProvider({}, features).value(container));

    return container;
  };

  const renderRoute = (opts: {
    container: Container;
    routes?: Array<TArdorRoute>;
    path?: string;
    authProvider?: AuthProvider;
  }) => {
    return render(
      <MemoryRouter initialEntries={[opts.path ?? '/admin-only']}>
        <ArdorApplication
          container={opts.container}
          reduxStore={configureStore({
            reducer: () => {
              return {};
            },
          })}
          suspense={<span>loading</span>}
          {...(opts.routes ? { routes: opts.routes } : {})}
          {...(opts.authProvider ? { authProvider: opts.authProvider } : {})}
        />
      </MemoryRouter>,
    );
  };

  const denied = () => {
    return Promise.resolve(false);
  };

  const allowed = () => {
    return Promise.resolve(true);
  };

  test('a route without access renders for a user who is signed out and denied everything', async () => {
    const canAccess = mock(denied);
    const checkAuth = mock(() => {
      return Promise.reject(new Error('signed out'));
    });

    renderRoute({
      container: createGuardedContainer({ checkAuth, canAccess }),
      routes: [{ path: '/admin-only', element: <AdminPage /> }],
    });

    const result = await ActScreen.findByText('Admin only');
    expect(result).toBeDefined();
    expect(canAccess).toHaveBeenCalledTimes(0);
  });

  test('a route with access does not render when canAccess says no, and asks for its resource and action', async () => {
    const canAccess = mock((_params: { resource: string; action: string }) => {
      return denied();
    });

    renderRoute({
      container: createGuardedContainer({
        checkAuth: () => {
          return Promise.resolve();
        },
        canAccess,
      }),
      routes: [
        {
          path: '/admin-only',
          element: <AdminPage />,
          access: { resource: 'settings', action: 'edit' },
        },
      ],
    });

    await ActScreen.until(() => {
      return canAccess.mock.calls.length >= 1;
    });
    expect(canAccess).toHaveBeenCalledTimes(1);
    await ActScreen.settle();

    expect(canAccess.mock.calls[0]?.[0]).toMatchObject({ resource: 'settings', action: 'edit' });
    expect(screen.queryByText('Admin only')).toBeNull();
    // The one default page holds here too, not a blank layout.
    const title = await ActScreen.findByRole('heading', { name: 'Access denied' });
    expect(title).toBeDefined();
  });

  test('a route with access renders when canAccess says yes', async () => {
    renderRoute({
      container: createGuardedContainer({
        checkAuth: () => {
          return Promise.resolve();
        },
        canAccess: allowed,
      }),
      routes: [
        {
          path: '/admin-only',
          element: <AdminPage />,
          access: { resource: 'settings', action: 'edit' },
        },
      ],
    });

    const result2 = await ActScreen.findByText('Admin only');
    expect(result2).toBeDefined();
  });

  test('a route with access does not render, and asks nothing, while checkAuth rejects', async () => {
    const canAccess = mock(allowed);
    const logout = mock(() => {
      return Promise.resolve();
    });

    renderRoute({
      container: createGuardedContainer({
        checkAuth: () => {
          return Promise.reject(new Error('signed out'));
        },
        canAccess,
        logout,
      }),
      routes: [
        {
          path: '/admin-only',
          element: <AdminPage />,
          access: { resource: 'settings', action: 'edit' },
        },
      ],
    });

    // react-admin logs the user out, then redirects on a timer: the turn after the call applies it.
    await ActScreen.until(() => {
      return logout.mock.calls.length > 0;
    });

    expect(logout).toHaveBeenCalled();
    expect(screen.queryByText('Admin only')).toBeNull();
    expect(canAccess).toHaveBeenCalledTimes(0);
  });

  test('a route with access fails at mount when sign-in is off, naming the route', () => {
    expect(() => {
      return renderRoute({
        container: createContainer({
          load: () => {
            return Promise.resolve({});
          },
          withAuthProvider: false,
        }),
        routes: [
          {
            path: '/admin-only',
            element: <AdminPage />,
            access: { resource: 'settings', action: 'edit' },
          },
        ],
      });
    }).toThrow(/'\/admin-only'.*sign-in/);
  });

  const signInOffContainers: Array<[string, () => Container]> = [
    [
      'unbound',
      () => {
        return createContainer({
          load: () => {
            return Promise.resolve({});
          },
          withAuthProvider: false,
        });
      },
    ],
    [
      'bound to use false',
      () => {
        const container = createContainer({
          load: () => {
            return Promise.resolve({});
          },
          withAuthProvider: false,
        });
        container
          .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }) })
          .toValue({ use: false });

        return container;
      },
    ],
  ];

  const publicRoute: TArdorRoute = { path: '/open', element: <AdminPage /> };

  for (const [label, makeContainer] of signInOffContainers) {
    test(`a route with auth use true fails at mount when sign-in is off (${label}), after a public route`, () => {
      expect(() => {
        return renderRoute({
          container: makeContainer(),
          path: '/members',
          routes: [publicRoute, { path: '/members', element: <AdminPage />, auth: { use: true } }],
        });
      }).toThrow(/'\/members'.*auth.*sign-in/);
    });
  }

  test('a route outside the layout and a route of a feature with auth use true fail the same way, after a public route', () => {
    expect(() => {
      return renderRoute({
        container: signInOffContainers[0]![1](),
        path: '/kiosk',
        routes: [
          publicRoute,
          { path: '/kiosk', element: <AdminPage />, auth: { use: true }, layout: { use: false } },
        ],
      });
    }).toThrow(/'\/kiosk'.*sign-in/);

    const feature = Feature.define({
      name: 'members',
      routes: [
        { path: '/feature-open', element: <AdminPage /> },
        { path: '/feature-members', element: <AdminPage />, auth: { use: true } },
      ],
    });
    const withFeature = signInOffContainers[0]![1]();
    withFeature
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.FEATURES }) })
      .toValue([feature]);

    expect(() => {
      return renderRoute({ container: withFeature, path: '/feature-members' });
    }).toThrow(/'\/feature-members'.*sign-in/);
  });

  const openRoutes: Array<TArdorRoute> = [
    { path: '/public-a', element: <h1>Page A</h1> },
    { path: '/public-b', element: <h1>Page B</h1>, auth: { use: false } },
    { path: '/public-c', element: <h1>Page C</h1>, layout: { use: false }, auth: { use: false } },
  ];

  for (const route of openRoutes) {
    test(`the route ${route.path} mounts with sign-in off and is open`, async () => {
      renderRoute({
        container: signInOffContainers[0]![1](),
        path: route.path,
        routes: openRoutes,
      });

      const result = await ActScreen.findByText(`Page ${route.path?.slice(-1).toUpperCase()}`);
      expect(result).toBeDefined();
    });
  }

  test('a route with access fails at mount when no permission provider is bound, naming the route', () => {
    expect(() => {
      return renderRoute({
        container: createContainer({
          load: () => {
            return Promise.resolve({});
          },
        }),
        routes: [
          {
            path: '/admin-only',
            element: <AdminPage />,
            access: { resource: 'settings', action: 'edit' },
          },
        ],
      });
    }).toThrow(/'\/admin-only'.*PERMISSION_PROVIDER/);
  });

  const guardedRoutes: Array<TArdorRoute> = [
    {
      path: '/admin-only',
      element: <AdminPage />,
      access: { resource: 'settings', action: 'edit' },
    },
  ];

  const propProvider = (opts: { canAccess?: AuthProvider['canAccess'] }): AuthProvider => {
    return {
      checkAuth: () => {
        return Promise.resolve();
      },
      checkError: () => {
        return Promise.resolve();
      },
      login: () => {
        return Promise.resolve();
      },
      logout: () => {
        return Promise.resolve();
      },
      getPermissions: () => {
        return Promise.resolve();
      },
      ...(opts.canAccess ? { canAccess: opts.canAccess } : {}),
    };
  };

  test('the check reads the authProvider prop of the shell: a prop without canAccess fails at mount although the container provider has one', () => {
    expect(() => {
      return renderRoute({
        container: createGuardedContainer({
          checkAuth: () => {
            return Promise.resolve();
          },
          canAccess: denied,
        }),
        authProvider: propProvider({}),
        routes: guardedRoutes,
      });
    }).toThrow(/'\/admin-only'.*PERMISSION_PROVIDER/);
  });

  test('a route with auth use true needs no permission provider when sign-in is on', async () => {
    renderRoute({
      container: createContainer({
        load: () => {
          return Promise.resolve({});
        },
      }),
      path: '/members',
      routes: [{ path: '/members', element: <AdminPage />, auth: { use: true } }],
    });

    await ActScreen.until(() => {
      return screen.queryByText('Admin only') !== null;
    });
    expect(screen.getByText('Admin only')).toBeTruthy();
  });

  test('the check reads the authProvider prop of the shell: a prop with canAccess mounts although sign-in is off in the container, and is asked', async () => {
    const canAccess = mock((_params: { resource: string; action: string }) => {
      return denied();
    });

    renderRoute({
      container: createContainer({
        load: () => {
          return Promise.resolve({});
        },
        withAuthProvider: false,
      }),
      authProvider: propProvider({ canAccess }),
      routes: guardedRoutes,
    });

    await ActScreen.until(() => {
      return canAccess.mock.calls.length >= 1;
    });
    expect(canAccess).toHaveBeenCalledTimes(1);
    await ActScreen.settle();
    expect(screen.queryByText('Admin only')).toBeNull();
  });

  test('guards a route that gives a Component, and a route of a feature', async () => {
    const canAccess = mock((_params: { resource: string; action: string }) => {
      return denied();
    });
    const access = { resource: 'settings', action: 'edit' };
    const feature = Feature.define({
      name: 'settings',
      routes: [{ path: '/from-feature', element: <AdminPage />, access }],
    });

    renderRoute({
      path: '/from-component',
      container: createGuardedContainer({
        checkAuth: () => {
          return Promise.resolve();
        },
        canAccess,
        features: [feature],
      }),
      routes: [{ path: '/from-component', Component: AdminPage, access }],
    });

    await ActScreen.until(() => {
      return canAccess.mock.calls.length >= 1;
    });
    expect(canAccess).toHaveBeenCalledTimes(1);
    await ActScreen.settle();
    expect(screen.queryByText('Admin only')).toBeNull();
    cleanup();

    renderRoute({
      path: '/from-feature',
      container: createGuardedContainer({
        checkAuth: () => {
          return Promise.resolve();
        },
        canAccess,
        features: [feature],
      }),
    });

    await ActScreen.until(() => {
      return canAccess.mock.calls.length >= 2;
    });
    expect(canAccess).toHaveBeenCalledTimes(2);
    await ActScreen.settle();
    expect(screen.queryByText('Admin only')).toBeNull();
  });
});

describe('ArdorApplication route toggles', () => {
  const Page = (props: { text: string }) => {
    return <h1>{props.text}</h1>;
  };

  const TestLayout = (props: { children?: React.ReactNode }) => {
    return (
      <div>
        <nav>the layout</nav>
        {props.children}
      </div>
    );
  };

  const createToggleContainer = (opts: {
    checkAuth: () => Promise<void>;
    canAccess?: (params: { resource: string; action: string }) => Promise<boolean>;
  }) => {
    const container = new Container();
    container.bind({ key: BindingKey.build<unknown>({ key: CoreBindings.FEATURES }) }).toValue([]);
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) })
      .toValue({});
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }) })
      .toValue({ use: true });
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }) })
      .toValue({
        checkAuth: opts.checkAuth,
        checkError: () => {
          return Promise.resolve();
        },
        login: () => {
          return Promise.resolve();
        },
        logout: () => {
          return Promise.resolve();
        },
        getPermissions: () => {
          return Promise.resolve();
        },
        ...(opts.canAccess ? { canAccess: opts.canAccess } : {}),
      });
    container
      .bind({ key: CoreBindings.DEFAULT_I18N_PROVIDER })
      .toValue(new DefaultI18nProvider({}, []).value(container));

    return container;
  };

  const renderAt = (opts: {
    path: string;
    container: Container;
    routes: Array<TArdorRoute>;
    requireAuth?: boolean;
  }) => {
    return render(
      <MemoryRouter initialEntries={[opts.path]}>
        <ArdorApplication
          container={opts.container}
          suspense={<span>loading</span>}
          layout={TestLayout}
          routes={opts.routes}
          requireAuth={opts.requireAuth ?? false}
        />
      </MemoryRouter>,
    );
  };

  const loginRoute: TArdorRoute = {
    path: '/login',
    element: <Page text="Login page" />,
    layout: { use: false },
    auth: { use: false },
  };

  test('a route outside the layout with auth: { use: false } renders without the layout and without sign-in, also under requireAuth', async () => {
    const checkAuth = mock(() => {
      return Promise.reject(new Error('signed out'));
    });

    renderAt({
      path: '/accept-invite',
      container: createToggleContainer({ checkAuth }),
      requireAuth: true,
      routes: [
        {
          path: '/accept-invite',
          element: <Page text="Accept invite" />,
          layout: { use: false },
          auth: { use: false },
        },
      ],
    });

    const result = await ActScreen.findByText('Accept invite');
    expect(result).toBeDefined();
    expect(screen.queryByText('the layout')).toBeNull();
  });

  test('under requireAuth a route outside the layout that says nothing about auth redirects a signed-out user', async () => {
    renderAt({
      path: '/print/invoice',
      container: createToggleContainer({
        checkAuth: () => {
          return Promise.reject(new Error('signed out'));
        },
      }),
      requireAuth: true,
      routes: [
        { path: '/print/invoice', element: <Page text="Invoice" />, layout: { use: false } },
        loginRoute,
      ],
    });

    const result = await ActScreen.findByText('Login page');
    expect(result).toBeDefined();
    expect(screen.queryByText('Invoice')).toBeNull();
  });

  test('without requireAuth a route outside the layout that says nothing about auth is open, as before', async () => {
    renderAt({
      path: '/print/invoice',
      container: createToggleContainer({
        checkAuth: () => {
          return Promise.reject(new Error('signed out'));
        },
      }),
      routes: [
        { path: '/print/invoice', element: <Page text="Invoice" />, layout: { use: false } },
      ],
    });

    const result = await ActScreen.findByText('Invoice');
    expect(result).toBeDefined();
  });

  test('under requireAuth a route inside the layout that says nothing about auth redirects a signed-out user', async () => {
    renderAt({
      path: '/reports',
      container: createToggleContainer({
        checkAuth: () => {
          return Promise.reject(new Error('signed out'));
        },
      }),
      requireAuth: true,
      routes: [{ path: '/reports', element: <Page text="Reports" /> }, loginRoute],
    });

    const result = await ActScreen.findByText('Login page');
    expect(result).toBeDefined();
    expect(screen.queryByText('Reports')).toBeNull();
  });

  test('under requireAuth a route inside the layout with auth: { use: false } redirects a signed-out user too', async () => {
    renderAt({
      path: '/reports',
      container: createToggleContainer({
        checkAuth: () => {
          return Promise.reject(new Error('signed out'));
        },
      }),
      requireAuth: true,
      routes: [
        { path: '/reports', element: <Page text="Reports" />, auth: { use: false } },
        loginRoute,
      ],
    });

    const result = await ActScreen.findByText('Login page');
    expect(result).toBeDefined();
    expect(screen.queryByText('Reports')).toBeNull();
  });

  test('a route inside the layout renders inside it', async () => {
    renderAt({
      path: '/inside',
      container: createToggleContainer({
        checkAuth: () => {
          return Promise.resolve();
        },
      }),
      routes: [{ path: '/inside', element: <Page text="Inside" /> }],
    });

    const result = await ActScreen.findByText('Inside');
    expect(result).toBeDefined();
    expect(screen.getByText('the layout')).toBeDefined();
  });

  test('auth: { use: true } redirects to the login page when checkAuth rejects, and asks no permission', async () => {
    const canAccess = mock(() => {
      return Promise.resolve(true);
    });

    renderAt({
      path: '/profile',
      container: createToggleContainer({
        checkAuth: () => {
          return Promise.reject(new Error('signed out'));
        },
        canAccess,
      }),
      routes: [
        { path: '/profile', element: <Page text="My profile" />, auth: { use: true } },
        loginRoute,
      ],
    });

    const result = await ActScreen.findByText('Login page');
    expect(result).toBeDefined();
    expect(screen.queryByText('My profile')).toBeNull();
    expect(canAccess).toHaveBeenCalledTimes(0);
  });

  test('auth: { use: true } renders for a signed-in user, with no permission check', async () => {
    const canAccess = mock(() => {
      return Promise.resolve(false);
    });

    renderAt({
      path: '/profile',
      container: createToggleContainer({
        checkAuth: () => {
          return Promise.resolve();
        },
        canAccess,
      }),
      routes: [{ path: '/profile', element: <Page text="My profile" />, auth: { use: true } }],
    });

    const result = await ActScreen.findByText('My profile');
    expect(result).toBeDefined();
    expect(canAccess).toHaveBeenCalledTimes(0);
  });

  test('a route outside the layout with auth: { use: true } still redirects a signed-out user', async () => {
    renderAt({
      path: '/kiosk',
      container: createToggleContainer({
        checkAuth: () => {
          return Promise.reject(new Error('signed out'));
        },
      }),
      routes: [
        {
          path: '/kiosk',
          element: <Page text="Kiosk" />,
          layout: { use: false },
          auth: { use: true },
        },
        loginRoute,
      ],
    });

    const result = await ActScreen.findByText('Login page');
    expect(result).toBeDefined();
    expect(screen.queryByText('Kiosk')).toBeNull();
  });

  test('auth: { use: false } renders for a signed-out user, and checkAuth is not called', async () => {
    const checkAuth = mock(() => {
      return Promise.reject(new Error('signed out'));
    });

    renderAt({
      path: '/status',
      container: createToggleContainer({ checkAuth }),
      routes: [{ path: '/status', element: <Page text="Status" />, auth: { use: false } }],
    });

    const result = await ActScreen.findByText('Status');
    expect(result).toBeDefined();
    expect(checkAuth).toHaveBeenCalledTimes(0);
  });

  test('a lazy page shows the fallback inside the layout, and the layout stays mounted', async () => {
    let resolvePage: (value: { default: React.ComponentType }) => void = () => {
      return undefined;
    };

    const LazyPage = React.lazy(() => {
      return new Promise<{ default: React.ComponentType }>((resolve) => {
        resolvePage = resolve;
      });
    });

    renderAt({
      path: '/lazy',
      container: createToggleContainer({
        checkAuth: () => {
          return Promise.resolve();
        },
      }),
      routes: [{ path: '/lazy', element: <LazyPage /> }],
    });

    const fallback = await ActScreen.findByText('loading');
    expect(fallback).toBeDefined();
    expect(screen.getByText('the layout')).toBeDefined();

    await act(async () => {
      resolvePage({
        default: () => {
          return <Page text="Lazy page" />;
        },
      });
    });

    const result = await ActScreen.findByText('Lazy page');
    expect(result).toBeDefined();
    expect(screen.getByText('the layout')).toBeDefined();
  });

  test('throws when a route of the application has the path of a feature route', () => {
    const error = spyOn(console, 'error').mockImplementation(() => {
      return undefined;
    });
    const reminders = Feature.define({
      name: 'reminders',
      routes: [{ path: '/reminders', element: null }],
    });
    const container = createToggleContainer({
      checkAuth: () => {
        return Promise.resolve();
      },
    });

    try {
      expect(() => {
        return render(
          <MemoryRouter initialEntries={['/']}>
            <ArdorApplication
              container={container}
              suspense={<span>loading</span>}
              features={[reminders]}
              routes={[{ path: '/reminders', element: null }]}
            />
          </MemoryRouter>,
        );
      }).toThrow("Route '/reminders' is mounted by both 'the application' and 'reminders'");
    } finally {
      error.mockRestore();
    }
  });
});

describe('ArdorApplication access-denied page', () => {
  const createDeniedContainer = () => {
    const container = new Container();
    container.bind({ key: BindingKey.build<unknown>({ key: CoreBindings.FEATURES }) }).toValue([]);
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) })
      .toValue({});
    container
      .bind({ key: CoreBindings.DEFAULT_I18N_PROVIDER })
      .toValue(new DefaultI18nProvider({}, []).value(container));

    return container;
  };

  test('mounts a default page at /access-denied, with a title, a sentence and a link home', async () => {
    render(
      <MemoryRouter initialEntries={['/access-denied']}>
        <ArdorApplication container={createDeniedContainer()} suspense={<span>loading</span>} />
      </MemoryRouter>,
    );

    const title = await ActScreen.findByRole('heading', { name: 'Access denied' });
    expect(title).toBeDefined();
    expect(screen.getByText("You don't have permission to open this page.")).toBeDefined();
    expect(screen.getByRole('link', { name: 'Go to the home page' }).getAttribute('href')).toBe(
      '/',
    );
  });

  test('mounts the accessDenied the application passes instead', async () => {
    const OwnPage = () => {
      return <h1>Ask your administrator</h1>;
    };

    render(
      <MemoryRouter initialEntries={['/access-denied']}>
        <ArdorApplication
          container={createDeniedContainer()}
          suspense={<span>loading</span>}
          accessDenied={OwnPage}
        />
      </MemoryRouter>,
    );

    const result = await ActScreen.findByText('Ask your administrator');
    expect(result).toBeDefined();
    expect(screen.queryByText('Access denied')).toBeNull();
  });
});

describe('ArdorApplication show and edit pages of a resource', () => {
  const OrderList = () => {
    return <h1>Orders list</h1>;
  };

  interface IPageCounters {
    shown: number;
    edited: number;
  }

  const createCounters = (): IPageCounters => {
    return { shown: 0, edited: 0 };
  };

  const createPages = (counters: IPageCounters) => {
    const OrderShow = () => {
      const { record } = useShowController();
      React.useEffect(() => {
        counters.shown += 1;
      }, []);

      return <h1>{record ? `Order ${record.id}` : 'Loading order'}</h1>;
    };

    const OrderEdit = () => {
      const { record } = useEditController();
      React.useEffect(() => {
        counters.edited += 1;
      }, []);

      return (
        <>
          <h1>{record ? `Editing ${record.id}` : 'Loading edit'}</h1>
          <input aria-label="Note" defaultValue="" />
        </>
      );
    };

    return { OrderShow, OrderEdit };
  };

  const createOrdersContainer = (opts: {
    getOne: () => Promise<{ data: { id: string } }>;
    canAccess?: (params: { resource: string; action: string }) => Promise<boolean>;
  }) => {
    const container = new Container();
    container.bind({ key: BindingKey.build<unknown>({ key: CoreBindings.FEATURES }) }).toValue([]);
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) })
      .toValue({
        getOne: opts.getOne,
        getList: () => {
          return Promise.resolve({ data: [], total: 0 });
        },
        getMany: () => {
          return Promise.resolve({ data: [] });
        },
        getManyReference: () => {
          return Promise.resolve({ data: [], total: 0 });
        },
        create: () => {
          return Promise.resolve({ data: { id: '1' } });
        },
        update: () => {
          return Promise.resolve({ data: { id: '1' } });
        },
        updateMany: () => {
          return Promise.resolve({ data: [] });
        },
        delete: () => {
          return Promise.resolve({ data: { id: '1' } });
        },
        deleteMany: () => {
          return Promise.resolve({ data: [] });
        },
      });
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }) })
      .toValue({ use: true });
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }) })
      .toValue({
        checkAuth: () => {
          return Promise.resolve();
        },
        checkError: () => {
          return Promise.resolve();
        },
        login: () => {
          return Promise.resolve();
        },
        logout: () => {
          return Promise.resolve();
        },
        getPermissions: () => {
          return Promise.resolve();
        },
        ...(opts.canAccess ? { canAccess: opts.canAccess } : {}),
      });
    container
      .bind({ key: CoreBindings.DEFAULT_I18N_PROVIDER })
      .toValue(new DefaultI18nProvider({}, []).value(container));

    return container;
  };

  const renderOrders = (opts: { container: Container; counters: IPageCounters; path: string }) => {
    const { OrderShow, OrderEdit } = createPages(opts.counters);
    const resources = [{ name: 'orders', list: OrderList, show: OrderShow, edit: OrderEdit }];
    const tree = (
      <MemoryRouter initialEntries={[opts.path]}>
        <ArdorApplication
          container={opts.container}
          reduxStore={configureStore({
            reducer: () => {
              return {};
            },
          })}
          suspense={<span>loading</span>}
          resources={resources}
        />
      </MemoryRouter>
    );

    return { ...render(tree), tree };
  };

  const refused = () => {
    return Promise.reject(new Error('connection refused'));
  };

  const found = () => {
    return Promise.resolve({ data: { id: '1' } });
  };

  const denied = () => {
    return Promise.resolve(false);
  };

  const allowed = () => {
    return Promise.resolve(true);
  };

  test.each([
    ['show', '/orders/1/show'],
    ['edit', '/orders/1'],
  ])(
    'a denied user who opens %s lands on the access-denied page and no getOne is sent, over 10 runs',
    async (_action, path) => {
      for (let run = 0; run < 10; run++) {
        const getOne = mock(refused);
        renderOrders({
          container: createOrdersContainer({ getOne, canAccess: denied }),
          counters: createCounters(),
          path,
        });

        const title = await ActScreen.findByRole('heading', { name: 'Access denied' });
        expect(title).toBeDefined();
        expect(screen.queryByText('Orders list')).toBeNull();
        expect(getOne).toHaveBeenCalledTimes(0);
        cleanup();
      }
    },
  );

  test('a user who may open the pages sees them, with one getOne each', async () => {
    const showGetOne = mock(found);
    const counters = createCounters();
    renderOrders({
      container: createOrdersContainer({ getOne: showGetOne, canAccess: allowed }),
      counters,
      path: '/orders/1/show',
    });

    const title = await ActScreen.findByText('Order 1');
    expect(title).toBeDefined();
    expect(showGetOne).toHaveBeenCalledTimes(1);
    cleanup();

    const editGetOne = mock(found);
    renderOrders({
      container: createOrdersContainer({ getOne: editGetOne, canAccess: allowed }),
      counters,
      path: '/orders/1',
    });

    const editing = await ActScreen.findByText('Editing 1');
    expect(editing).toBeDefined();
    expect(editGetOne).toHaveBeenCalledTimes(1);
  });

  test('an application with no permission provider shows the page with one getOne and no flash of its own', async () => {
    const getOne = mock(found);
    const counters = createCounters();
    renderOrders({
      container: createOrdersContainer({ getOne }),
      counters,
      path: '/orders/1/show',
    });

    const title = await ActScreen.findByText('Order 1');
    expect(title).toBeDefined();
    expect(getOne).toHaveBeenCalledTimes(1);
    expect(counters.shown).toBe(1);
    expect(screen.queryByText('loading')).toBeNull();
  });

  test('a parent that renders again neither remounts the page nor fetches again', async () => {
    const getOne = mock(found);
    const counters = createCounters();
    const { rerender, tree } = renderOrders({
      container: createOrdersContainer({ getOne, canAccess: allowed }),
      counters,
      path: '/orders/1/show',
    });

    await ActScreen.findByText('Order 1');
    rerender(tree);
    rerender(tree);
    await ActScreen.settle();

    expect(screen.getByText('Order 1')).toBeDefined();
    expect(counters.shown).toBe(1);
    expect(getOne).toHaveBeenCalledTimes(1);
  });

  test('a new resources array on every render does not remount the page, refetch or lose what was typed', async () => {
    const getOne = mock(found);
    const counters = createCounters();
    const { OrderShow, OrderEdit } = createPages(counters);
    const container = createOrdersContainer({ getOne, canAccess: allowed });
    const reduxStore = configureStore({
      reducer: () => {
        return {};
      },
    });

    const App = () => {
      return (
        <MemoryRouter initialEntries={['/orders/1']}>
          <ArdorApplication
            container={container}
            reduxStore={reduxStore}
            suspense={<span>loading</span>}
            resources={[{ name: 'orders', list: OrderList, show: OrderShow, edit: OrderEdit }]}
          />
        </MemoryRouter>
      );
    };

    const { rerender } = render(<App />);

    await ActScreen.findByText('Editing 1');
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'draft' } });
    rerender(<App />);
    rerender(<App />);
    await ActScreen.settle();

    expect(screen.getByLabelText('Note')).toHaveProperty('value', 'draft');
    expect(counters.edited).toBe(1);
    expect(getOne).toHaveBeenCalledTimes(1);
  });
});

describe('ArdorApplication requireAuth', () => {
  const Page = (props: { text: string }) => {
    return <h1>{props.text}</h1>;
  };

  const TestLayout = (props: { children?: React.ReactNode }) => {
    return <div>{props.children}</div>;
  };

  const makeContainer = (opts: { isSignInOn: boolean; checkAuth?: () => Promise<void> }) => {
    const container = new Container();
    container.bind({ key: BindingKey.build<unknown>({ key: CoreBindings.FEATURES }) }).toValue([]);
    container
      .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) })
      .toValue({});

    if (opts.isSignInOn) {
      container
        .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }) })
        .toValue({ use: true });
      container
        .bind({ key: BindingKey.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }) })
        .toValue({
          checkAuth:
            opts.checkAuth ??
            (() => {
              return Promise.resolve();
            }),
          checkError: () => {
            return Promise.resolve();
          },
          login: () => {
            return Promise.resolve();
          },
          logout: () => {
            return Promise.resolve();
          },
          getPermissions: () => {
            return Promise.resolve();
          },
        });
    }

    container
      .bind({ key: CoreBindings.DEFAULT_I18N_PROVIDER })
      .toValue(new DefaultI18nProvider({}, []).value(container));

    return container;
  };

  const renderAt = (opts: {
    path: string;
    container: Container;
    routes?: Array<TArdorRoute>;
    resources?: React.ComponentProps<typeof ArdorApplication>['resources'];
    isRequireAuth?: boolean;
    authProvider?: AuthProvider | undefined;
  }) => {
    return render(
      <MemoryRouter initialEntries={[opts.path]}>
        <ArdorApplication
          container={opts.container}
          suspense={<span>loading</span>}
          layout={TestLayout}
          {...(opts.isRequireAuth !== undefined ? { requireAuth: opts.isRequireAuth } : {})}
          {...(opts.routes ? { routes: opts.routes } : {})}
          {...(opts.resources ? { resources: opts.resources } : {})}
          {...('authProvider' in opts ? { authProvider: opts.authProvider } : {})}
        />
      </MemoryRouter>,
    );
  };

  const loginRoute: TArdorRoute = {
    path: '/login',
    element: <Page text="Login page" />,
    layout: { use: false },
    auth: { use: false },
  };

  const signedOut = () => {
    return Promise.reject(new Error('signed out'));
  };

  const throwsRequireAuth = /requireAuth.*sign-in/;

  test('requireAuth with sign-in off fails at mount, with a route inside the layout', () => {
    expect(() => {
      return renderAt({
        path: '/reports',
        container: makeContainer({ isSignInOn: false }),
        routes: [{ path: '/reports', element: <Page text="Reports" /> }],
        isRequireAuth: true,
      });
    }).toThrow(throwsRequireAuth);
  });

  test('requireAuth with sign-in off fails at mount, with a route outside the layout', () => {
    expect(() => {
      return renderAt({
        path: '/secret',
        container: makeContainer({ isSignInOn: false }),
        routes: [{ path: '/secret', element: <Page text="Secret" />, layout: { use: false } }],
        isRequireAuth: true,
      });
    }).toThrow(throwsRequireAuth);
  });

  test('requireAuth with sign-in off fails at mount, with resources and no route', () => {
    expect(() => {
      return renderAt({
        path: '/orders',
        container: makeContainer({ isSignInOn: false }),
        resources: [
          {
            name: 'orders',
            list: () => {
              return <Page text="Orders" />;
            },
          },
        ],
        isRequireAuth: true,
      });
    }).toThrow(throwsRequireAuth);
  });

  test('an authProvider prop counts as sign-in for requireAuth', async () => {
    renderAt({
      path: '/reports',
      container: makeContainer({ isSignInOn: false }),
      routes: [{ path: '/reports', element: <Page text="Reports" /> }],
      isRequireAuth: true,
      authProvider: {
        checkAuth: () => {
          return Promise.resolve();
        },
        checkError: () => {
          return Promise.resolve();
        },
        login: () => {
          return Promise.resolve();
        },
        logout: () => {
          return Promise.resolve();
        },
        getPermissions: () => {
          return Promise.resolve();
        },
      },
    });

    const result = await ActScreen.findByText('Reports');
    expect(result).toBeDefined();
  });

  test('sign-in on in the container and authProvider undefined as a prop fails under requireAuth', () => {
    expect(() => {
      return renderAt({
        path: '/reports',
        container: makeContainer({ isSignInOn: true }),
        routes: [{ path: '/reports', element: <Page text="Reports" /> }],
        isRequireAuth: true,
        authProvider: undefined,
      });
    }).toThrow(throwsRequireAuth);
  });

  test('sign-in off without requireAuth leaves every page open', async () => {
    const routes: Array<TArdorRoute> = [
      { path: '/reports', element: <Page text="Reports" /> },
      { path: '/print', element: <Page text="Print" />, layout: { use: false } },
    ];

    renderAt({ path: '/reports', container: makeContainer({ isSignInOn: false }), routes });

    const result2 = await ActScreen.findByText('Reports');
    expect(result2).toBeDefined();
    cleanup();

    renderAt({ path: '/print', container: makeContainer({ isSignInOn: false }), routes });

    const result7 = await ActScreen.findByText('Print');
    expect(result7).toBeDefined();
  });

  test('sign-in on under requireAuth: a signed-out visitor reaches the public page outside the layout, and not the signed-in page', async () => {
    const routes: Array<TArdorRoute> = [
      { path: '/reports', element: <Page text="Reports" /> },
      {
        path: '/status',
        element: <Page text="Status" />,
        layout: { use: false },
        auth: { use: false },
      },
      loginRoute,
    ];

    renderAt({
      path: '/status',
      container: makeContainer({ isSignInOn: true, checkAuth: signedOut }),
      routes,
      isRequireAuth: true,
    });

    const result3 = await ActScreen.findByText('Status');
    expect(result3).toBeDefined();
    cleanup();

    renderAt({
      path: '/reports',
      container: makeContainer({ isSignInOn: true, checkAuth: signedOut }),
      routes,
      isRequireAuth: true,
    });

    const result4 = await ActScreen.findByText('Login page');
    expect(result4).toBeDefined();
    expect(screen.queryByText('Reports')).toBeNull();
  });

  test('sign-in on without requireAuth: each page chooses with auth', async () => {
    const routes: Array<TArdorRoute> = [
      { path: '/reports', element: <Page text="Reports" />, auth: { use: true } },
      { path: '/help', element: <Page text="Help" /> },
      loginRoute,
    ];

    renderAt({
      path: '/help',
      container: makeContainer({ isSignInOn: true, checkAuth: signedOut }),
      routes,
    });

    const result5 = await ActScreen.findByText('Help');
    expect(result5).toBeDefined();
    cleanup();

    renderAt({
      path: '/reports',
      container: makeContainer({ isSignInOn: true, checkAuth: signedOut }),
      routes,
    });

    const result6 = await ActScreen.findByText('Login page');
    expect(result6).toBeDefined();
    expect(screen.queryByText('Reports')).toBeNull();
  });
});
