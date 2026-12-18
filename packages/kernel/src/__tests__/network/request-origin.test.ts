import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { RejectionUtility } from '@venizia/dev-configs/testing';
import { HttpDataSource } from '@venizia/ignis-connectors/http';
import { ApplicationError, getError } from '@venizia/ignis-inversion';

import { DefaultAuthService } from '#src/auth/service';
import { DefaultNetworkRequestService, SESSION_CHANGED_CODE } from '#src/network/request.service';
import { RequestTypes } from '#src/common/index';
import { FakeStorage } from '#src/testing/index';
import { LogWatch } from '#src/__tests__/support/log-watch';

const OWN = 'https://api.a.test';
const OTHER = 'https://b.test';
const PAGE = 'https://page.a.test';
const REFRESH_PATH = '/auth/refresh';
const OLD = 'Bearer fake-old';
const NEW = 'Bearer fake-new';
const CALLER = 'Bearer fake-caller';
const NO_ORIGIN_WARNING = '[isSame] No origin to compare, not the same origin';

const OTHER_ORIGINS = [
  OTHER,
  'http://api.a.test',
  'https://api.a.test:8443',
  'https://files.api.a.test',
  'https://api.a.test.b.test',
  'https://api.a.test@b.test',
  '//b.test/api',
];

const originals = ['fetch', 'localStorage', 'location'].map((name) => {
  return {
    name,
    descriptor: Object.getOwnPropertyDescriptor(globalThis, name),
  };
});

const define = (opts: { name: string; value: unknown }) => {
  Object.defineProperty(globalThis, opts.name, {
    value: opts.value,
    configurable: true,
    writable: true,
  });
};

const sent: Array<{ url: string; authorization: string | null }> = [];
let isRefreshRefused = false;
/** Runs when a target receives a request; a returned promise holds the answer back until it settles. */
let onTargetSend: (() => void | Promise<void>) | undefined;

/** Stands for every host: nothing leaves the process. A request passes only with the new token. */
const fakeFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const request = new Request(input, init);
  const url = new URL(request.url);

  if (!url.hostname.endsWith('.test')) {
    return Promise.reject(getError({ message: `Unexpected host: ${url.host}` }));
  }

  const authorization = request.headers.get('authorization');
  sent.push({ url: request.url, authorization });

  if (url.pathname.endsWith(REFRESH_PATH)) {
    return Promise.resolve(
      isRefreshRefused
        ? Response.json({ error: 'refused' }, { status: 500 })
        : Response.json({ token: 'fake-new' }),
    );
  }

  await onTargetSend?.();

  return Promise.resolve(
    authorization === NEW
      ? Response.json({ data: 'ok' })
      : Response.json({ error: 'expired' }, { status: 401 }),
  );
};

class CountingService extends DefaultNetworkRequestService {
  failures = 0;
  refreshes = 0;

  protected override refreshToken(): Promise<boolean> {
    this.refreshes += 1;

    return super.refreshToken();
  }

  protected override onAuthFailure(): Promise<void> {
    this.failures += 1;

    return Promise.resolve();
  }
}

let authService: DefaultAuthService;

const signIn = (opts: { userId?: string; token?: string } = {}) => {
  const { userId = 'u1', token = 'fake-old' } = opts;
  authService.saveAuth({ userId, username: userId, token: { value: token, type: 'Bearer' } });
};

const createService = (opts: { baseURL?: string } = {}) => {
  return new CountingService({
    name: 'origin-test',
    baseURL: opts.baseURL ?? OWN,
    authRecovery: { refreshTokenPath: REFRESH_PATH },
    authService,
  });
};

const getItems = (opts: {
  service: DefaultNetworkRequestService;
  baseURL?: string;
  headers?: HeadersInit;
}) => {
  return opts.service.doRequest({
    baseURL: opts.baseURL,
    paths: ['items'],
    method: 'GET',
    type: RequestTypes.GET_ONE,
    headers: opts.headers,
  });
};

const expectRefused = async (task: Promise<unknown>) => {
  const error = await RejectionUtility.rejectionOf({ task });

  expect(error).toMatchObject({ statusCode: 401 });
};

const codeOf = (error: unknown): string | undefined => {
  return ApplicationError.isApplicationError(error) ? error.normalized.code : undefined;
};

const expectSessionChanged = async (task: Promise<unknown>) => {
  const error = await RejectionUtility.rejectionOf({ task });

  expect(error).toMatchObject({ statusCode: 401 });
  expect(codeOf(error)).toBe(SESSION_CHANGED_CODE);
};

/** A token held in memory and no auth service: no user id to tell whose it is. */
class HeldTokenService extends CountingService {
  token = 'fake-old';

  protected override resolveAuthToken() {
    return { value: this.token, type: 'Bearer' };
  }
}

/** Each makes a service and the change of session that happens while its request is in flight. */
const SESSION_SWITCHES = [
  {
    name: 'another user signed in',
    arrange: () => {
      return {
        service: createService(),
        change: () => {
          return signIn({ userId: 'u2', token: 'fake-new' });
        },
      };
    },
  },
  {
    name: 'the user signed out',
    arrange: () => {
      return {
        service: createService(),
        change: () => {
          return authService.cleanUp();
        },
      };
    },
  },
  {
    name: 'no user id is known and the token changed',
    arrange: () => {
      const service = new HeldTokenService({
        name: 'held-token',
        baseURL: OWN,
        authRecovery: { refreshTokenPath: REFRESH_PATH },
      });

      return {
        service,
        change: () => {
          service.token = 'fake-new';
        },
      };
    },
  },
];

beforeEach(() => {
  sent.length = 0;
  isRefreshRefused = false;
  onTargetSend = undefined;
  define({ name: 'fetch', value: fakeFetch });
  define({ name: 'localStorage', value: new FakeStorage() });
  authService = new DefaultAuthService();
  signIn();
});

afterEach(() => {
  LogWatch.restore();

  for (const { name, descriptor } of originals) {
    if (descriptor) {
      Object.defineProperty(globalThis, name, descriptor);
      continue;
    }

    Reflect.deleteProperty(globalThis, name);
  }
});

describe('doRequest, a 401 from another origin than the baseURL of the service', () => {
  test.each(OTHER_ORIGINS)('%s: no refresh, no retry, the 401 rejects', async (baseURL) => {
    define({ name: 'location', value: new URL(PAGE) });
    const service = createService();

    await expectRefused(getItems({ service, baseURL }));

    expect(sent).toHaveLength(1);
    expect(sent[0].authorization).toBeNull();
    expect(service.refreshes).toBe(0);
    expect(authService.getAuth()?.value).toBe('fake-old');
  });

  test('the authorization of the caller is neither replaced nor removed', async () => {
    const service = createService();

    await expectRefused(getItems({ service, baseURL: OTHER, headers: { authorization: CALLER } }));

    expect(sent).toEqual([{ url: `${OTHER}/items`, authorization: CALLER }]);
    expect(service.refreshes).toBe(0);
  });

  test('onAuthFailure does not run, also when a refresh would fail', async () => {
    isRefreshRefused = true;
    const service = createService();

    await expectRefused(getItems({ service, baseURL: OTHER }));

    expect(sent).toHaveLength(1);
    expect(service.failures).toBe(0);
    expect(authService.getAuth()?.value).toBe('fake-old');
  });

  test('the same user holds a new token meanwhile: the plain 401 rejects, nothing more is sent', async () => {
    onTargetSend = () => {
      return signIn({ token: 'fake-new' });
    };

    const service = createService();

    const error = await RejectionUtility.rejectionOf({
      task: getItems({ service, baseURL: OTHER }),
    });

    expect(error).toMatchObject({ statusCode: 401 });
    expect(codeOf(error)).not.toBe(SESSION_CHANGED_CODE);
    expect(sent).toEqual([{ url: `${OTHER}/items`, authorization: null }]);
    expect(service.refreshes).toBe(0);
    expect(service.failures).toBe(0);
  });

  test.each(SESSION_SWITCHES)(
    '$name meanwhile: the session-changed 401, nothing more is sent',
    async ({ arrange }) => {
      isRefreshRefused = true;
      const { service, change } = arrange();
      onTargetSend = change;

      await expectSessionChanged(getItems({ service, baseURL: OTHER }));

      expect(sent).toHaveLength(1);
      expect(service.refreshes).toBe(0);
      expect(service.failures).toBe(0);
    },
  );

  test('an own refreshToken that answers true is not asked', async () => {
    let asked = 0;

    class MemoryService extends DefaultNetworkRequestService {
      protected override resolveAuthToken() {
        return { value: 'fake-new', type: 'Bearer' };
      }

      protected override refreshToken(): Promise<boolean> {
        asked += 1;

        return Promise.resolve(true);
      }
    }

    const service = new MemoryService({ name: 'memory', baseURL: OWN });

    await expectRefused(getItems({ service, baseURL: OTHER }));

    expect(sent).toEqual([{ url: `${OTHER}/items`, authorization: null }]);
    expect(asked).toBe(0);
  });

  test('a service with no baseURL of its own does not recover', async () => {
    const logged = LogWatch.on({ scope: 'URLOrigin', method: 'warn' });
    const service = createService({ baseURL: '' });

    await expectRefused(getItems({ service, baseURL: OWN }));

    expect(sent).toHaveLength(1);
    expect(service.refreshes).toBe(0);
    expect(logged.mock.calls).toEqual([[NO_ORIGIN_WARNING]]);
  });

  test('a relative baseURL with no page to resolve it against does not recover', async () => {
    const logged = LogWatch.on({ scope: 'URLOrigin', method: 'warn' });
    Reflect.deleteProperty(globalThis, 'location');
    const service = createService({ baseURL: '/api' });

    await expectRefused(getItems({ service, baseURL: OWN }));

    expect(sent).toHaveLength(1);
    expect(service.refreshes).toBe(0);
    expect(logged.mock.calls).toEqual([[NO_ORIGIN_WARNING]]);
  });

  test.each(['fake-secret.a.test/api', 'https://user:fake-secret@[api.a.test'])(
    'a malformed baseURL (%s): the 401 stands, and the warning quotes no URL',
    async (baseURL) => {
      const logged = LogWatch.on({ scope: 'URLOrigin', method: 'warn' });
      const service = createService({ baseURL });

      await expectRefused(getItems({ service, baseURL: OWN }));

      expect(sent).toHaveLength(1);
      expect(service.refreshes).toBe(0);
      expect(logged.mock.calls).toEqual([[NO_ORIGIN_WARNING]]);
    },
  );

  test.each(['app://one.test', 'app://two.test'])(
    '%s under a scheme that has no origin does not recover',
    async (baseURL) => {
      const service = createService({ baseURL: 'app://one.test' });

      await expectRefused(getItems({ service, baseURL }));

      expect(sent).toHaveLength(1);
      expect(service.refreshes).toBe(0);
    },
  );
});

describe('doRequest, a 401 from the origin of the baseURL of the service', () => {
  test.each([
    { own: OWN, target: undefined },
    { own: OWN, target: `${OWN}/v2` },
    { own: OWN, target: 'https://API.A.TEST:443/v2' },
    { own: 'https://api.a.test:443/api', target: OWN },
    { own: 'http://api.a.test', target: 'http://api.a.test:80/v2' },
    { own: '/api', target: undefined },
    { own: '/api', target: `${PAGE}/other` },
    { own: `${PAGE}/api`, target: '/other' },
  ])('$own to $target: one refresh, one retry with the new token', async ({ own, target }) => {
    define({ name: 'location', value: new URL(PAGE) });
    const service = createService({ baseURL: own });
    const headers = service.getRequestHeader({ resource: 'items' });

    const response = await getItems({ service, baseURL: target, headers });

    expect(response.data).toEqual({ data: 'ok' });
    expect(
      sent.map((request) => {
        return request.authorization;
      }),
    ).toEqual([OLD, OLD, NEW]);
    expect(service.refreshes).toBe(1);
  });
});

describe('getDataSourceAuth, a 401 from another origin than the baseURL of the service', () => {
  const createSource = (opts: { service: DefaultNetworkRequestService; baseURL: string }) => {
    return new HttpDataSource({
      name: 'origin-source',
      baseUrl: opts.baseURL,
      ...opts.service.getDataSourceAuth(),
    });
  };

  test.each(OTHER_ORIGINS)('%s: no refresh, no retry, the 401 stands', async (baseURL) => {
    define({ name: 'location', value: new URL(PAGE) });
    const service = createService();
    const source = createSource({ service, baseURL });

    const response = await source.request({ paths: ['items'], method: 'GET' });

    expect(response.status).toBe(401);
    expect(sent).toHaveLength(1);
    expect(service.refreshes).toBe(0);
  });

  test('the same user holds a new token meanwhile: the plain 401 stands, nothing more is sent', async () => {
    onTargetSend = () => {
      return signIn({ token: 'fake-new' });
    };

    const service = createService();
    const source = createSource({ service, baseURL: OTHER });

    const response = await source.request({ paths: ['items'], method: 'GET' });

    expect(response.status).toBe(401);
    expect(sent).toHaveLength(1);
    expect(sent[0].authorization).not.toBe(NEW);
    expect(service.refreshes).toBe(0);
    expect(service.failures).toBe(0);
  });

  test('another user signed in meanwhile: the session-changed 401, nothing more is sent', async () => {
    isRefreshRefused = true;

    onTargetSend = () => {
      return signIn({ userId: 'u2', token: 'fake-new' });
    };

    const service = createService();
    const source = createSource({ service, baseURL: OTHER });

    await expectSessionChanged(source.request({ paths: ['items'], method: 'GET' }));

    expect(sent).toHaveLength(1);
    expect(sent[0].authorization).not.toBe(NEW);
    expect(service.refreshes).toBe(0);
    expect(service.failures).toBe(0);
  });

  describe.each([1, 2])('the hook itself, attempt %i', (attempt) => {
    const ask = (opts: { onSent?: () => void } = {}) => {
      const service = createService();
      const auth = service.getDataSourceAuth();
      const context = { paths: ['items'], url: `${OTHER}/items` };

      auth.resolvers.authToken(context);
      opts.onSent?.();

      return { service, task: auth.onUnauthorized(context, { attempt }) };
    };

    test.each([
      { name: 'an unchanged session', onSent: undefined },
      {
        name: 'a new token of the same user',
        onSent: () => {
          return signIn({ token: 'fake-new' });
        },
      },
    ])('$name: the 401 stands', async ({ onSent }) => {
      const { service, task } = ask({ onSent });

      const isRetried = await task;

      expect(isRetried).toBe(false);
      expect(sent).toEqual([]);
      expect(service.refreshes).toBe(0);
      expect(service.failures).toBe(0);
    });

    test.each(SESSION_SWITCHES)('$name meanwhile: the session-changed 401', async ({ arrange }) => {
      const { service, change } = arrange();
      const auth = service.getDataSourceAuth();
      const context = { paths: ['items'], url: `${OTHER}/items` };

      auth.resolvers.authToken(context);
      change();

      await expectSessionChanged(auth.onUnauthorized(context, { attempt }));

      expect(sent).toEqual([]);
      expect(service.refreshes).toBe(0);
      expect(service.failures).toBe(0);
    });
  });

  test('a valid URL of another origin logs no warning', async () => {
    const logged = LogWatch.on({ scope: 'URLOrigin', method: 'warn' });
    const service = createService();
    const source = createSource({ service, baseURL: OTHER });

    const response = await source.request({ paths: ['items'], method: 'GET' });

    expect(response.status).toBe(401);
    expect(logged.mock.calls).toEqual([]);
  });

  test('a hook called without a url: the 401 stands, no refresh, and the fixed warning', async () => {
    const logged = LogWatch.on({ scope: 'URLOrigin', method: 'warn' });
    const service = createService();
    const auth = service.getDataSourceAuth();
    const context = { paths: ['items'], url: `${OWN}/items` };
    Reflect.deleteProperty(context, 'url');

    const isRetried = await auth.onUnauthorized(context, { attempt: 1 });

    expect(isRetried).toBe(false);
    expect(sent).toEqual([]);
    expect(service.refreshes).toBe(0);
    expect(logged.mock.calls).toEqual([[NO_ORIGIN_WARNING]]);
  });

  test('own and other origin 401s at once: only the own origin requests are sent again', async () => {
    let release = () => {};

    const allSent = new Promise<void>((resolve) => {
      release = resolve;
    });

    onTargetSend = () => {
      if (sent.length === 4) {
        release();
      }

      return allSent;
    };

    const service = createService();
    const ownSource = createSource({ service, baseURL: OWN });
    const otherSource = createSource({ service, baseURL: OTHER });

    const results = await Promise.allSettled([
      getItems({ service, headers: service.getRequestHeader({ resource: 'items' }) }),
      getItems({ service, baseURL: OTHER }),
      ownSource.request({ paths: ['items'], method: 'GET' }),
      otherSource.request({ paths: ['items'], method: 'GET' }),
    ]);

    expect(
      results.map((result) => {
        return result.status;
      }),
    ).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
    const targets = sent.filter((request) => {
      return !request.url.endsWith(REFRESH_PATH);
    });
    const toOwn = targets.filter((request) => {
      return request.url.startsWith(OWN);
    });
    const toOther = targets.filter((request) => {
      return request.url.startsWith(OTHER);
    });
    expect(
      toOwn.map((request) => {
        return request.authorization;
      }),
    ).toEqual([OLD, OLD, NEW, NEW]);
    expect(toOther).toHaveLength(2);
    expect(
      toOther.map((request) => {
        return request.authorization;
      }),
    ).not.toContain(NEW);
    expect(service.refreshes).toBe(1);
  });

  test.each([
    { own: OWN, target: `${OWN}/v2` },
    { own: '/api', target: '/api' },
  ])('$own to $target: the data source still refreshes and retries', async ({ own, target }) => {
    define({ name: 'location', value: new URL(PAGE) });
    const service = createService({ baseURL: own });
    const source = createSource({ service, baseURL: target });

    const response = await source.request({ paths: ['items'], method: 'GET' });

    expect(response.status).toBe(200);
    expect(
      sent.map((request) => {
        return request.authorization;
      }),
    ).toEqual([OLD, OLD, NEW]);
  });
});
