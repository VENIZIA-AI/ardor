import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { BindingKeys, Container, getError } from '@venizia/ignis-inversion';

import type { IAuthProvider, IAuthRejection } from '#src/common/index';
import {
  DefaultAuthProvider,
  SessionClearReasons,
  type TSessionClearReason,
} from '#src/auth/provider';
import {
  CoreBindings,
  DefaultAuthService,
  type IAuthTokenRecord,
  type IStoredAuthUser,
  type ISignInSession,
  LocalStorageKeys,
  SESSION_CHANGED_CODE,
} from '@venizia/ardor-kernel';
import { RejectionUtility } from '@venizia/dev-configs/testing';

interface IStartedCall {
  readonly token: IAuthTokenRecord;
  readonly user: IStoredAuthUser;
}

interface IHooks {
  events: Array<string>;
  started: Array<IStartedCall>;
  cleared: Array<TSessionClearReason>;
  storedAtClear: Array<string | null>;
  rejectionReasons: Array<TSessionClearReason>;
  onStarted: () => void | Promise<void>;
  onCleared: () => void | Promise<void>;
  timeout: number;
}

interface IAPI {
  signIn: unknown;
  whoamiHasData: boolean;
  checkCalls: number;
  refreshed: boolean;
  refreshResult: boolean;
  whoamiDelay: number;
  /** The check is answered as a 401 of a session that ended, with the stored one gone. */
  whoamiIsStale: boolean;
}

/** What the subclass below records, and how its hooks behave in the test at hand. */
const hooks: IHooks = {
  events: [],
  started: [],
  cleared: [],
  storedAtClear: [],
  rejectionReasons: [],
  onStarted: () => {
    return undefined;
  },
  onCleared: () => {
    return undefined;
  },
  timeout: 1000,
};

const api: IAPI = {
  signIn: { userId: 7, token: { value: 'jwt-1', type: 'Bearer' }, roles: ['admin'] },
  whoamiHasData: true,
  checkCalls: 0,
  refreshed: false,
  refreshResult: true,
  whoamiDelay: 0,
  whoamiIsStale: false,
};

class RecordingAuthProvider extends DefaultAuthProvider {
  protected override unauthenticatedRejection(opts: {
    reason: TSessionClearReason;
  }): IAuthRejection {
    hooks.events.push('rejection:built');
    hooks.rejectionReasons.push(opts.reason);

    return super.unauthenticatedRejection(opts);
  }

  protected override get sessionHookTimeout(): number {
    return hooks.timeout;
  }

  protected override async onSessionStarted(opts: IStartedCall): Promise<void> {
    hooks.events.push('started:begin');
    hooks.started.push(opts);
    await hooks.onStarted();
    hooks.events.push('started:end');
  }

  protected override async onSessionCleared(opts: { reason: TSessionClearReason }): Promise<void> {
    hooks.events.push(`cleared:${opts.reason}`);
    hooks.cleared.push(opts.reason);
    hooks.storedAtClear.push(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN));
    await hooks.onCleared();
  }
}

/** A guest app: no login page, and a 401 keeps the user. */
class GuestAuthProvider extends RecordingAuthProvider {
  protected override unauthenticatedRejection(opts: {
    reason: TSessionClearReason;
  }): IAuthRejection {
    hooks.rejectionReasons.push(opts.reason);

    return opts.reason === SessionClearReasons.UNAUTHORIZED
      ? { logoutUser: false, message: false }
      : { redirectTo: false, message: false };
  }
}

/** The same provider with `saveSession` doing nothing: an app that keeps the session elsewhere. */
class SessionKeptElsewhereProvider extends RecordingAuthProvider {
  protected override saveSession(_opts: { session: ISignInSession; username: string }): void {
    // The session is not kept here.
  }
}

let service = new DefaultAuthService();

const createContainer = (opts?: {
  providerClass?: typeof DefaultAuthProvider;
  withCheckPath?: boolean;
}): Container => {
  const container = new Container();
  service = new DefaultAuthService();
  container
    .bind({ key: BindingKeys.build<unknown>({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) })
    .toValue({
      send: (request: { resource: string }) => {
        if (request.resource === '/auth/whoami') {
          api.checkCalls += 1;

          if (api.whoamiIsStale) {
            // Cleared with no notice to this tab's service, so the check itself ends the session.
            localStorage.clear();

            return Promise.reject(
              getError({ statusCode: 401, messageCode: SESSION_CHANGED_CODE, message: 'ended' }),
            );
          }

          const answer = { data: api.whoamiHasData ? { id: 7 } : null };

          return new Promise((resolve) => {
            return setTimeout(() => {
              return resolve(answer);
            }, api.whoamiDelay);
          });
        }

        return Promise.resolve({ data: api.signIn });
      },
      getNetworkService: () => {
        return {
          refresh: () => {
            api.refreshed = true;

            return Promise.resolve(api.refreshResult);
          },
        };
      },
    });
  container
    .bind({ key: BindingKeys.build<unknown>({ key: CoreBindings.AUTH_PROVIDER_OPTIONS }) })
    .toValue(
      opts?.withCheckPath === false
        ? { use: true }
        : { use: true, paths: { checkAuth: '/auth/whoami' } },
    );
  container
    .bind({ key: BindingKeys.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_SERVICE }) })
    .toValue(service);
  container
    .bind({ key: BindingKeys.build<unknown>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER }) })
    .toProvider(opts?.providerClass ?? RecordingAuthProvider);

  return container;
};

const buildProvider = (opts?: {
  providerClass?: typeof DefaultAuthProvider;
  withCheckPath?: boolean;
}): IAuthProvider => {
  return createContainer(opts).get<IAuthProvider>({ key: CoreBindings.DEFAULT_AUTH_PROVIDER });
};

const storeSession = (opts: { token: string; userId: number }) => {
  new DefaultAuthService().saveAuth({
    token: { value: opts.token, type: 'Bearer' },
    userId: opts.userId,
    username: 'alice',
  });
};

const settle = (): Promise<void> => {
  return new Promise((resolve) => {
    return setTimeout(resolve, 5);
  });
};

const signIn = (provider: IAuthProvider) => {
  return provider.login({ username: 'alice', password: 'secret' });
};

beforeEach(() => {
  localStorage.clear();
  hooks.events = [];
  hooks.started = [];
  hooks.cleared = [];
  hooks.storedAtClear = [];
  hooks.rejectionReasons = [];

  hooks.onStarted = () => {
    return undefined;
  };

  hooks.onCleared = () => {
    return undefined;
  };

  api.signIn = { userId: 7, token: { value: 'jwt-1', type: 'Bearer' }, roles: ['admin'] };
  api.whoamiHasData = true;
  api.checkCalls = 0;
  api.refreshed = false;
  api.refreshResult = true;
  api.whoamiDelay = 0;
  api.whoamiIsStale = false;
  hooks.timeout = 1000;
});

describe('onSessionStarted', () => {
  test('login hands the saved token and the stored identity to the hook, once', async () => {
    const provider = buildProvider();

    await signIn(provider);

    expect(hooks.started).toHaveLength(1);
    expect(hooks.started[0].token.value).toBe('jwt-1');
    expect(hooks.started[0].token.type).toBe('Bearer');
    expect(hooks.started[0].user).toEqual({
      userId: 7,
      username: 'alice',
      referenceId: '',
      provider: '',
    });
    expect(hooks.cleared).toEqual([]);
  });

  test('login still announces the session when saveSession keeps nothing in the store', async () => {
    const provider = buildProvider({ providerClass: SessionKeptElsewhereProvider });

    await signIn(provider);

    expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).toBeNull();
    expect(hooks.started).toHaveLength(1);
    expect(hooks.started[0].token.value).toBe('jwt-1');
    expect(hooks.started[0].user).toEqual({ userId: 7, username: 'alice' });
  });

  test('the first checkAuth of a page that finds a stored session announces it', async () => {
    storeSession({ token: 'stored', userId: 3 });
    const provider = buildProvider();

    await provider.checkAuth({});

    expect(hooks.started).toHaveLength(1);
    expect(hooks.started[0].token.value).toBe('stored');
    expect(hooks.started[0].user.userId).toBe(3);
  });

  test('a checkAuth that leaves the session unchanged does not announce it again', async () => {
    storeSession({ token: 'stored', userId: 3 });
    const provider = buildProvider();

    await provider.checkAuth({});
    await provider.checkAuth({});
    await provider.checkAuth({});

    expect(api.checkCalls).toBe(3);
    expect(hooks.started).toHaveLength(1);
  });

  test('a login after a checkAuth of the same session does not announce it again', async () => {
    const provider = buildProvider();
    await signIn(provider);

    await provider.checkAuth({});

    expect(hooks.started).toHaveLength(1);
  });

  test('parallel checkAuth calls announce the session once', async () => {
    storeSession({ token: 'stored', userId: 3 });
    const provider = buildProvider();

    hooks.onStarted = () => {
      return new Promise((resolve) => {
        return setTimeout(resolve, 5);
      });
    };

    await Promise.all([provider.checkAuth({}), provider.checkAuth({}), provider.checkAuth({})]);

    expect(hooks.started).toHaveLength(1);
  });

  test('a refresh that swaps the token announces the new token, and a refresh that does not swap it stays silent', async () => {
    const provider = buildProvider();
    await signIn(provider);

    await provider.refreshToken();
    expect(hooks.started).toHaveLength(1);

    storeSession({ token: 'jwt-2', userId: 7 });
    const isRefreshed = await provider.refreshToken();

    expect(isRefreshed).toBe(true);
    expect(
      hooks.started.map((call) => {
        return call.token.value;
      }),
    ).toEqual(['jwt-1', 'jwt-2']);
  });

  test('a refresh that made none announces nothing', async () => {
    storeSession({ token: 'stored', userId: 3 });
    api.refreshResult = false;
    const provider = buildProvider();

    const isRefreshed = await provider.refreshToken();

    expect(isRefreshed).toBe(false);
    expect(hooks.started).toEqual([]);
  });

  test('a checkAuth with no session stored announces nothing', async () => {
    const provider = buildProvider();

    await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });

    expect(hooks.started).toEqual([]);
  });

  test('a session that signs in again after it was cleared is announced again', async () => {
    const provider = buildProvider();
    await signIn(provider);
    await provider.logout({});

    await signIn(provider);

    expect(
      hooks.events.filter((event) => {
        return event.endsWith(':begin') || event.startsWith('cleared');
      }),
    ).toEqual(['started:begin', 'cleared:logout', 'started:begin']);
  });
});

describe('another user who signs in over the one signed in', () => {
  test('the first session ends before the second starts, and what the first stored is removed', async () => {
    const provider = buildProvider();
    await signIn(provider);
    localStorage.setItem('@app/store/draft', 'alice draft');
    sessionStorage.setItem('@app/store/tab', 'alice tab');
    hooks.events = [];
    api.signIn = { userId: 8, token: { value: 'jwt-bob', type: 'Bearer' }, roles: [] };

    await signIn(provider);

    expect(
      hooks.events.filter((event) => {
        return event.endsWith(':begin') || event.startsWith('cleared');
      }),
    ).toEqual(['cleared:external', 'started:begin']);
    expect(localStorage.getItem('@app/store/draft')).toBeNull();
    expect(sessionStorage.getItem('@app/store/tab')).toBeNull();
  });

  test('the same user who signs in again keeps what was stored', async () => {
    const provider = buildProvider();
    await signIn(provider);
    localStorage.setItem('@app/store/draft', 'alice draft');
    api.signIn = { userId: 7, token: { value: 'jwt-2', type: 'Bearer' }, roles: [] };

    await signIn(provider);

    expect(hooks.cleared).toEqual([]);
    expect(localStorage.getItem('@app/store/draft')).toBe('alice draft');
  });
});

describe('onSessionCleared', () => {
  test('logout clears the store first, then calls the hook with the reason logout, once', async () => {
    const provider = buildProvider();
    await signIn(provider);

    await provider.logout({});
    await provider.logout({});

    expect(hooks.cleared).toEqual([SessionClearReasons.LOGOUT]);
    expect(hooks.storedAtClear).toEqual([null]);
  });

  test('the 401 branch of checkError clears the store, calls the hook with unauthorized and rejects', async () => {
    const provider = buildProvider();
    await signIn(provider);

    const rejection = await RejectionUtility.rejectionOf({
      task: provider.checkError({ status: 401 }),
    });

    expect(rejection).toEqual({ redirectTo: '/login' });
    expect(hooks.cleared).toEqual([SessionClearReasons.UNAUTHORIZED]);
    expect(hooks.storedAtClear).toEqual([null]);
  });

  test('a 403 and any other status leave the session and call no hook', async () => {
    const provider = buildProvider();
    await signIn(provider);

    await RejectionUtility.rejectionOf({ task: provider.checkError({ status: 403 }) });
    await provider.checkError({ status: 500 });

    expect(hooks.cleared).toEqual([]);
    expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).not.toBeNull();
  });

  test('a checkAuth whose server answer has no data calls the hook with rejected, once, and leaves the stored token', async () => {
    const provider = buildProvider();
    await signIn(provider);
    api.whoamiHasData = false;

    await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
    await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });

    expect(hooks.cleared).toEqual([SessionClearReasons.REJECTED]);
    expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).not.toBeNull();
  });

  test('a checkAuth with the token gone calls the hook with rejected once for a session that was announced', async () => {
    const provider = buildProvider();
    await signIn(provider);
    localStorage.clear();

    await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
    await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });

    expect(hooks.cleared).toEqual([SessionClearReasons.REJECTED]);
  });

  test('a clear for a session that was never announced calls no hook', async () => {
    const provider = buildProvider();

    await provider.logout({});
    await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
    await RejectionUtility.rejectionOf({ task: provider.checkError({ status: 401 }) });

    expect(hooks.cleared).toEqual([]);
  });

  test('a sign-in is not announced as started when the same session is confirmed after a rejected check', async () => {
    const provider = buildProvider();
    await signIn(provider);
    api.whoamiHasData = false;
    await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
    api.whoamiHasData = true;

    await provider.checkAuth({});

    expect(
      hooks.events.filter((event) => {
        return event.endsWith(':begin') || event.startsWith('cleared');
      }),
    ).toEqual(['started:begin', 'cleared:rejected', 'started:begin']);
  });
});

describe('a hook that throws or is async', () => {
  const logged = {
    error: spyOn(LoggerFactory.getLogger(['DefaultAuthProvider']), 'error'),
  };

  beforeEach(() => {
    logged.error.mockReset();
    logged.error.mockImplementation(() => {
      return undefined;
    });
  });

  afterAll(() => {
    logged.error.mockRestore();
  });

  test('a throwing onSessionStarted does not break login', async () => {
    hooks.onStarted = () => {
      throw new Error('socket is down');
    };

    const provider = buildProvider();

    const result = await signIn(provider);

    expect(result).toEqual(expect.objectContaining({ redirectTo: '/' }));
    expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).not.toBeNull();
  });

  test('a hook that throws is logged with its name', async () => {
    hooks.onStarted = () => {
      throw new Error('socket is down');
    };

    const provider = buildProvider();

    await signIn(provider);

    expect(logged.error).toHaveBeenCalledTimes(1);
    expect(logged.error.mock.calls[0][1]).toBe('onSessionStarted');
  });

  test('a rejecting onSessionCleared does not break logout or the 401 rejection', async () => {
    hooks.onCleared = () => {
      return Promise.reject(new Error('socket is down'));
    };

    const provider = buildProvider();
    await signIn(provider);
    await provider.logout({});
    expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).toBeNull();

    await signIn(provider);
    const rejection = await RejectionUtility.rejectionOf({
      task: provider.checkError({ status: 401 }),
    });

    expect(rejection).toEqual({ redirectTo: '/login' });
  });

  test('a hook that never settles is released by the timeout, and logged', async () => {
    hooks.timeout = 20;

    hooks.onStarted = () => {
      return new Promise(() => {
        return undefined;
      });
    };

    const provider = buildProvider();

    const result = await signIn(provider);

    expect(result).toEqual(expect.objectContaining({ redirectTo: '/' }));
    expect(logged.error).toHaveBeenCalledTimes(1);
    expect(logged.error.mock.calls[0][1]).toBe('onSessionStarted');
  });

  test('the logged failure names the limit, and logout still ends the session', async () => {
    hooks.timeout = 20;

    hooks.onCleared = () => {
      return new Promise(() => {
        return undefined;
      });
    };

    const provider = buildProvider();
    await signIn(provider);

    await provider.logout({});

    expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).toBeNull();
    expect(logged.error).toHaveBeenCalledTimes(1);
    expect(logged.error.mock.calls[0][1]).toBe('onSessionCleared');
    expect(logged.error.mock.calls[0][2]).toEqual(
      expect.objectContaining({ message: 'did not settle in 20 ms' }),
    );
  });

  test('a limit a subclass keeps in a field of its own is the one used', async () => {
    class FieldLimitProvider extends RecordingAuthProvider {
      private readonly limit = 15;

      protected override get sessionHookTimeout(): number {
        return this.limit;
      }
    }

    hooks.onStarted = () => {
      return new Promise(() => {
        return undefined;
      });
    };

    await signIn(buildProvider({ providerClass: FieldLimitProvider }));

    expect(logged.error.mock.calls[0][2]).toEqual(
      expect.objectContaining({ message: 'did not settle in 15 ms' }),
    );
  });

  test.each([1, 2_147_483_647])('a limit of %d ms runs the hook', async (limit) => {
    hooks.timeout = limit;

    await signIn(buildProvider());

    expect(hooks.events).toEqual(['started:begin', 'started:end']);
    expect(logged.error).not.toHaveBeenCalled();
  });

  test('a hook that calls a provider method waits behind itself only until the timeout', async () => {
    hooks.timeout = 20;
    const provider = buildProvider();

    hooks.onStarted = async () => {
      await provider.logout({});
    };

    const result = await signIn(provider);
    await new Promise((resolve) => {
      return setTimeout(resolve, 60);
    });

    expect(result).toEqual(expect.objectContaining({ redirectTo: '/' }));
    expect(hooks.cleared).toEqual([SessionClearReasons.LOGOUT]);
    expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).toBeNull();
  });

  test('login resolves after an async onSessionStarted has finished', async () => {
    let finished = false;

    hooks.onStarted = async () => {
      await new Promise((resolve) => {
        return setTimeout(resolve, 10);
      });
      finished = true;
    };

    const provider = buildProvider();

    await signIn(provider);

    expect(finished).toBe(true);
  });

  test('a slow onSessionStarted finishes before a later onSessionCleared begins', async () => {
    storeSession({ token: 'stored', userId: 3 });

    hooks.onStarted = () => {
      return new Promise((resolve) => {
        return setTimeout(resolve, 15);
      });
    };

    const provider = buildProvider();

    const checking = provider.checkAuth({});

    while (!hooks.events.includes('started:begin')) {
      await new Promise((resolve) => {
        return setTimeout(resolve, 1);
      });
    }

    const loggingOut = provider.logout({});
    await Promise.all([checking, loggingOut]);

    expect(hooks.events).toEqual(['started:begin', 'started:end', 'cleared:logout']);
  });
});

describe('the order react-admin and the network can produce', () => {
  test('a checkAuth that loses to an announced session resolves after the hook of the one that won', async () => {
    storeSession({ token: 'stored', userId: 3 });

    hooks.onStarted = () => {
      return new Promise((resolve) => {
        return setTimeout(resolve, 15);
      });
    };

    const provider = buildProvider();

    const first = provider.checkAuth({}).then(() => {
      return hooks.events.push('first');
    });
    const second = provider.checkAuth({}).then(() => {
      return hooks.events.push('second');
    });
    await Promise.all([first, second]);

    expect(hooks.events.indexOf('started:end')).toBeLessThan(hooks.events.indexOf('first'));
    expect(hooks.events.indexOf('started:end')).toBeLessThan(hooks.events.indexOf('second'));
  });

  test('a slow rejected checkAuth does not clear a session that started while it was out', async () => {
    const provider = buildProvider();
    await signIn(provider);
    api.whoamiHasData = false;
    api.whoamiDelay = 30;

    const checking = RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
    storeSession({ token: 'jwt-2', userId: 7 });
    await provider.refreshToken();
    const rejection = await checking;

    expect(rejection).toEqual({ redirectTo: '/login' });
    expect(
      hooks.started.map((call) => {
        return call.token.value;
      }),
    ).toEqual(['jwt-1', 'jwt-2']);
    expect(hooks.cleared).toEqual([]);
  });

  test('a 401 followed by logout, the order of react-admin, clears the session once', async () => {
    const provider = buildProvider();
    await signIn(provider);

    await RejectionUtility.rejectionOf({ task: provider.checkError({ status: 401 }) });
    await provider.logout({});

    expect(hooks.cleared).toEqual([SessionClearReasons.UNAUTHORIZED]);
  });
});

describe('a sessionHookTimeout no timer takes', () => {
  const messageFor = (opts: { limit: unknown; provider: string }) => {
    return `[${opts.provider}] sessionHookTimeout must be above 0 and at most 2147483647 | got: ${opts.limit}`;
  };

  /** The listeners the provider holds on the service the container hands it. */
  const watchListeners = () => {
    const active = new Set<object>();
    const subscribe = service.subscribe.bind(service);

    spyOn(service, 'subscribe').mockImplementation((opts) => {
      const stop = subscribe(opts);
      active.add(opts);

      return () => {
        active.delete(opts);
        stop();
      };
    });

    return active;
  };

  // A string is what a JavaScript subclass can answer; a timer would not take it.
  test.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648, '5'])(
    '%p fails the build of the provider, naming it',
    (limit) => {
      Reflect.set(hooks, 'timeout', limit);

      expect(() => {
        return buildProvider();
      }).toThrow(messageFor({ limit, provider: 'RecordingAuthProvider' }));
    },
  );

  test('a field of a subclass is read after it is assigned, and refused there too', () => {
    class FieldLimitProvider extends RecordingAuthProvider {
      private readonly limit = 0;

      protected override get sessionHookTimeout(): number {
        return this.limit;
      }
    }

    expect(() => {
      return buildProvider({ providerClass: FieldLimitProvider });
    }).toThrow(messageFor({ limit: 0, provider: 'FieldLimitProvider' }));
  });

  test('each build throws the same error, leaves no listener and keeps the stored session', () => {
    storeSession({ token: 'stored', userId: 3 });
    const stored = localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN);
    const container = createContainer();
    const active = watchListeners();
    hooks.timeout = 0;

    const build = () => {
      return container.get({ key: CoreBindings.DEFAULT_AUTH_PROVIDER });
    };

    for (const _ of [1, 2, 3]) {
      expect(build).toThrow(messageFor({ limit: 0, provider: 'RecordingAuthProvider' }));
    }

    expect(active.size).toBe(0);
    expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).toBe(stored);
    expect(hooks.events).toEqual([]);
  });

  test('value() called again on one instance throws the same error', () => {
    const container = createContainer();
    const active = watchListeners();
    hooks.timeout = -1;
    const instance = container.instantiate(RecordingAuthProvider);
    expect(active.size).toBe(1);

    for (const _ of [1, 2]) {
      expect(() => {
        return instance.value(container);
      }).toThrow('got: -1');
    }

    expect(active.size).toBe(0);
  });

  test('a getter that throws leaves its own error and no listener', () => {
    const failure = getError({ message: 'no limit configured' });

    class ThrowingLimitProvider extends RecordingAuthProvider {
      protected override get sessionHookTimeout(): number {
        throw failure;
      }
    }

    const container = createContainer({ providerClass: ThrowingLimitProvider });
    const active = watchListeners();
    let thrown: unknown;

    try {
      container.get({ key: CoreBindings.DEFAULT_AUTH_PROVIDER });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBe(failure);
    expect(active.size).toBe(0);
  });

  test('a good limit keeps the one listener', () => {
    const container = createContainer();
    const active = watchListeners();

    container.get({ key: CoreBindings.DEFAULT_AUTH_PROVIDER });

    expect(active.size).toBe(1);
  });

  test('a limit that turns bad after the build skips the hook, logs it, and logout still completes', async () => {
    const logged = spyOn(
      LoggerFactory.getLogger(['DefaultAuthProvider']),
      'error',
    ).mockImplementation(() => {
      return undefined;
    });

    try {
      const provider = buildProvider();
      await signIn(provider);
      hooks.events = [];
      hooks.timeout = 0;

      await provider.logout({});

      expect(hooks.events).toEqual([]);
      expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).toBeNull();
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0][1]).toBe('onSessionCleared');
    } finally {
      logged.mockRestore();
    }
  });
});

describe('a checkAuth that ends the session', () => {
  const slowClear = () => {
    hooks.onCleared = async () => {
      await new Promise((resolve) => {
        return setTimeout(resolve, 15);
      });
      hooks.events.push('cleared:end');
    };
  };

  const rejectedAfterTheHook = async (provider: IAuthProvider) => {
    const rejection = await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
    hooks.events.push('rejected');

    expect(rejection).toEqual({ redirectTo: '/login' });
    // `unauthenticatedRejection` is asked only once the hook is done: an override may read what it left.
    expect(hooks.events.slice(-4)).toEqual([
      'cleared:rejected',
      'cleared:end',
      'rejection:built',
      'rejected',
    ]);
    expect(hooks.rejectionReasons).toEqual([SessionClearReasons.REJECTED]);
  };

  test('with the token gone, rejects only after onSessionCleared has finished', async () => {
    const provider = buildProvider();
    await signIn(provider);
    localStorage.clear();
    slowClear();

    await rejectedAfterTheHook(provider);
    expect(api.checkCalls).toBe(0);
  });

  test('with a stale answer and nobody signed in, rejects only after onSessionCleared has finished', async () => {
    const provider = buildProvider();
    await signIn(provider);
    slowClear();
    api.whoamiIsStale = true;

    await rejectedAfterTheHook(provider);
  });

  test('parallel calls with the token gone each reject, and the hook runs once', async () => {
    const provider = buildProvider();
    await signIn(provider);
    localStorage.clear();

    const rejections = await Promise.all(
      [1, 2, 3].map(() => {
        return RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
      }),
    );

    expect(rejections).toEqual(
      [1, 2, 3].map(() => {
        return { redirectTo: '/login' };
      }),
    );
    expect(hooks.cleared).toEqual([SessionClearReasons.REJECTED]);
  });
});

describe('without paths.checkAuth', () => {
  test('checkAuth announces the stored session once, and rejects as rejected when the token is gone', async () => {
    storeSession({ token: 'stored', userId: 3 });
    const provider = buildProvider({ withCheckPath: false });

    await provider.checkAuth({});
    await provider.checkAuth({});
    expect(api.checkCalls).toBe(0);
    expect(hooks.started).toHaveLength(1);

    localStorage.clear();
    await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });

    expect(hooks.cleared).toEqual([SessionClearReasons.REJECTED]);
  });
});

describe('a change of the session made outside the provider', () => {
  test('a token saved by the network service refresh is announced, once per token', async () => {
    const provider = buildProvider();
    await signIn(provider);

    service.saveAuth({ userId: 7, token: { value: 'jwt-2', type: 'Bearer' } });
    service.saveAuth({ userId: 7, token: { value: 'jwt-2', type: 'Bearer' } });
    service.saveAuth({ userId: 7, token: { value: 'jwt-3', type: 'Bearer' } });
    await settle();

    expect(
      hooks.started.map((call) => {
        return call.token.value;
      }),
    ).toEqual(['jwt-1', 'jwt-2', 'jwt-3']);
    expect(hooks.started[1]?.user.userId).toBe(7);
  });

  test('a session saved by the app itself is announced', async () => {
    buildProvider();

    service.saveAuth({ userId: 3, username: 'bob', token: { value: 'app-token', type: 'Bearer' } });
    await settle();

    expect(hooks.started).toHaveLength(1);
    expect(hooks.started[0]?.user).toEqual(expect.objectContaining({ userId: 3, username: 'bob' }));
  });

  test('a cleanUp made outside the provider calls the hook with external, once', async () => {
    const provider = buildProvider();
    await signIn(provider);

    service.cleanUp();
    service.cleanUp();
    await RejectionUtility.rejectionOf({ task: provider.checkError({ status: 401 }) });

    expect(hooks.cleared).toEqual([SessionClearReasons.EXTERNAL]);
  });

  test("the provider's own logout and 401 keep their reasons", async () => {
    const provider = buildProvider();
    await signIn(provider);
    await provider.logout({});
    await signIn(provider);
    await RejectionUtility.rejectionOf({ task: provider.checkError({ status: 401 }) });

    expect(hooks.cleared).toEqual([SessionClearReasons.LOGOUT, SessionClearReasons.UNAUTHORIZED]);
  });

  test('a slow onSessionStarted ends before the hook of a later outside change begins', async () => {
    hooks.onStarted = () => {
      return new Promise((resolve) => {
        return setTimeout(resolve, 15);
      });
    };

    const provider = buildProvider();

    const signingIn = signIn(provider);

    while (!hooks.events.includes('started:begin')) {
      await new Promise((resolve) => {
        return setTimeout(resolve, 1);
      });
    }

    service.cleanUp();
    await signingIn;
    await new Promise((resolve) => {
      return setTimeout(resolve, 30);
    });

    expect(hooks.events).toEqual(['started:begin', 'started:end', 'cleared:external']);
  });
});

describe('unauthenticatedRejection', () => {
  test('by default every place rejects with a redirect to the login page, and names its reason', async () => {
    const provider = buildProvider();
    const noToken = await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
    storeSession({ token: 'stored', userId: 3 });
    api.whoamiHasData = false;
    const noData = await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
    const unauthorized = await RejectionUtility.rejectionOf({
      task: provider.checkError({ status: 401 }),
    });

    expect([noToken, noData, unauthorized]).toEqual([
      { redirectTo: '/login' },
      { redirectTo: '/login' },
      { redirectTo: '/login' },
    ]);
    expect(hooks.rejectionReasons).toEqual([
      SessionClearReasons.REJECTED,
      SessionClearReasons.REJECTED,
      SessionClearReasons.UNAUTHORIZED,
    ]);
  });

  test('a guest app rejects checkAuth with no redirect and no message', async () => {
    const provider = buildProvider({ providerClass: GuestAuthProvider });
    const noToken = await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });
    storeSession({ token: 'stored', userId: 3 });
    api.whoamiHasData = false;
    const noData = await RejectionUtility.rejectionOf({ task: provider.checkAuth({}) });

    expect(noToken).toEqual({ redirectTo: false, message: false });
    expect(noData).toEqual({ redirectTo: false, message: false });
  });

  test('a 401 rejection with logoutUser false keeps the stored session and calls no clear hook', async () => {
    const provider = buildProvider({ providerClass: GuestAuthProvider });
    await signIn(provider);

    const rejection = await RejectionUtility.rejectionOf({
      task: provider.checkError({ status: 401 }),
    });

    expect(rejection).toEqual({ logoutUser: false, message: false });
    expect(localStorage.getItem(LocalStorageKeys.KEY_AUTH_TOKEN)).not.toBeNull();
    expect(hooks.cleared).toEqual([]);
  });

  test('a 403 and any other status are not affected', async () => {
    const provider = buildProvider({ providerClass: GuestAuthProvider });

    const forbidden = await RejectionUtility.rejectionOf({
      task: provider.checkError({ status: 403 }),
    });
    await provider.checkError({ status: 500 });

    expect(forbidden).toEqual({ redirectTo: '/access-denied', logoutUser: false });
    expect(hooks.rejectionReasons).toEqual([]);
  });
});

describe('dispose', () => {
  test('stops a provider from listening to the service, and a second call does nothing', async () => {
    const instance = createContainer().instantiate(RecordingAuthProvider);
    service.saveAuth({ userId: 7, token: { value: 'jwt-1', type: 'Bearer' } });
    await settle();
    expect(hooks.started).toHaveLength(1);

    instance.dispose();
    instance.dispose();
    service.saveAuth({ userId: 7, token: { value: 'jwt-2', type: 'Bearer' } });
    service.cleanUp();
    await settle();

    expect(hooks.started).toHaveLength(1);
    expect(hooks.cleared).toEqual([]);
  });

  test('a second provider on the same service fires every hook twice, which is why there is one per service', async () => {
    const container = createContainer();
    container.instantiate(RecordingAuthProvider);
    container.instantiate(RecordingAuthProvider);

    service.saveAuth({ userId: 7, token: { value: 'jwt-1', type: 'Bearer' } });
    await settle();

    expect(hooks.started).toHaveLength(2);
  });
});
