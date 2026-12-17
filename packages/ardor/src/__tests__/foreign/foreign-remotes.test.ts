import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';

import {
  type IRetryBackoffOptions,
  RetryBackoffStrategies,
  RetryJitterModes,
} from '@venizia/ignis-helpers/core';

import type { IForeignProvider, TForeignRemote } from '../../wire';

interface IRegisterCall {
  remotes: unknown;
  options: unknown;
}

const registerCalls: IRegisterCall[] = [];
const loadedIds: string[] = [];

let loadImplementation: (id: string) => Promise<unknown> = () => {
  return Promise.resolve(undefined);
};

await mock.module('@module-federation/runtime', () => {
  return {
    createInstance: () => {
      return {
        registerRemotes: (remotes: unknown, options: unknown) => {
          registerCalls.push({ remotes, options });
        },
        loadRemote: (id: string) => {
          loadedIds.push(id);

          return loadImplementation(id);
        },
      };
    },
  };
});

const { ForeignRemotes } = await import('../../host');

const FEDERATION_REMOTE: TForeignRemote = {
  type: 'FEDERATION',
  name: 'billing',
  entry: 'https://billing.example/mf-manifest.json',
};

const FRAME_REMOTE: TForeignRemote = {
  type: 'FRAME',
  name: 'legacy',
  url: 'https://legacy.example/app',
  origin: 'https://legacy.example',
};

const provider: IForeignProvider = {
  render: () => {},
  destroy: () => {},
};

const goodModule = {
  default: () => {
    return provider;
  },
};

const capture = async (task: () => Promise<unknown>): Promise<unknown> => {
  try {
    await task();
  } catch (error) {
    return error;
  }

  return undefined;
};

const fixedBackoff = (initialDelayMs: number): IRetryBackoffOptions => {
  return {
    strategy: RetryBackoffStrategies.FIXED,
    initialDelayMs,
    jitter: RetryJitterModes.NONE,
  };
};

const originalFetch = globalThis.fetch;
const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');

const setLocation = (href: string | undefined) => {
  Object.defineProperty(globalThis, 'location', {
    value: href === undefined ? undefined : { href },
    configurable: true,
    writable: true,
  });
};

const urlOf = (input: Parameters<typeof fetch>[0]): string => {
  return input instanceof Request ? input.url : String(input);
};

const LIST_URL = 'https://host.example/remotes.json';

const stubFetch = (handler: (input: Parameters<typeof fetch>[0]) => Promise<Response>) => {
  const stub = mock(handler);

  globalThis.fetch = Object.assign(stub, { preconnect: () => {} });

  return stub;
};

const listFailure = async (entries: unknown) => {
  stubFetch(() => {
    return Promise.resolve(Response.json(entries));
  });
  const remotes = new ForeignRemotes({ name: 'host', remotes: { url: LIST_URL } });

  return capture(() => {
    return remotes.list();
  });
};

describe('ForeignRemotes', () => {
  beforeEach(() => {
    registerCalls.length = 0;
    loadedIds.length = 0;

    loadImplementation = () => {
      return Promise.resolve(goodModule);
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;

    if (originalLocation) {
      Object.defineProperty(globalThis, 'location', originalLocation);
    } else {
      Reflect.deleteProperty(globalThis, 'location');
    }
  });

  test('lists the remotes given as an array', async () => {
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: [FEDERATION_REMOTE, FRAME_REMOTE],
    });

    const result = await remotes.list();
    expect(result).toEqual([FEDERATION_REMOTE, FRAME_REMOTE]);
  });

  test('lists the remotes read from the url', async () => {
    stubFetch(() => {
      return Promise.resolve(Response.json([FEDERATION_REMOTE]));
    });
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: { url: 'https://host.example/remotes.json' },
    });

    const result2 = await remotes.list();
    expect(result2).toEqual([FEDERATION_REMOTE]);
  });

  test('reads the list once for two loads', async () => {
    const fetchMock = stubFetch(() => {
      return Promise.resolve(Response.json([FEDERATION_REMOTE]));
    });
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: { url: 'https://host.example/remotes.json' },
    });

    await remotes.load({ remote: 'billing' });
    await remotes.load({ remote: 'billing' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('reads the list again after a failed read', async () => {
    let calls = 0;
    stubFetch(() => {
      calls += 1;

      if (calls === 1) {
        return Promise.resolve(new Response('down', { status: 503 }));
      }

      return Promise.resolve(Response.json([FEDERATION_REMOTE]));
    });
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: { url: 'https://host.example/remotes.json' },
    });

    const failure = await capture(() => {
      return remotes.list();
    });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.list_unreadable' },
    });
    const result3 = await remotes.list();
    expect(result3).toEqual([FEDERATION_REMOTE]);
    expect(calls).toBe(2);
  });

  test('refuses a file that is not a list of remotes with LIST_UNREADABLE', async () => {
    stubFetch(() => {
      return Promise.resolve(Response.json([{ type: 'FEDERATION', name: 'billing' }]));
    });
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: { url: 'https://host.example/remotes.json' },
    });

    const failure = await capture(() => {
      return remotes.list();
    });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.list_unreadable' },
    });
  });

  test('answers 404 REMOTE_UNKNOWN for a remote that is not in the list', async () => {
    const remotes = new ForeignRemotes({ name: 'host', remotes: [FEDERATION_REMOTE] });

    const failure = await capture(() => {
      return remotes.get({ remote: 'missing' });
    });

    expect(failure).toMatchObject({
      statusCode: 404,
      normalized: { code: 'foreign.remote_unknown' },
    });
  });

  test('registers the remote with force when isFresh is true', async () => {
    const remotes = new ForeignRemotes({ name: 'host', remotes: [FEDERATION_REMOTE] });

    await remotes.load({ remote: 'billing', isFresh: true });

    expect(registerCalls).toEqual([
      {
        remotes: [
          {
            name: 'billing',
            entry: FEDERATION_REMOTE.type === 'FEDERATION' ? FEDERATION_REMOTE.entry : '',
            type: 'module',
          },
        ],
        options: { force: true },
      },
    ]);
    expect(loadedIds).toEqual(['billing/application']);
  });

  test('registers the remote without force on the first plain load and loads the given expose', async () => {
    const remotes = new ForeignRemotes({ name: 'host', remotes: [FEDERATION_REMOTE] });

    await remotes.load({ remote: 'billing', expose: 'invoices' });

    expect(registerCalls[0]?.options).toEqual({ force: false });
    expect(loadedIds).toEqual(['billing/invoices']);
  });

  test('returns a provider factory that makes the remote provider', async () => {
    const remotes = new ForeignRemotes({ name: 'host', remotes: [FEDERATION_REMOTE] });

    const factory = await remotes.load({ remote: 'billing' });

    expect(factory()).toBe(provider);
  });

  test('retries a failed load with force and then succeeds', async () => {
    let calls = 0;

    loadImplementation = () => {
      calls += 1;

      if (calls === 1) {
        return Promise.reject(new Error('network'));
      }

      return Promise.resolve(goodModule);
    };

    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: [FEDERATION_REMOTE],
      retry: { maxAttempts: 2, backoff: fixedBackoff(0) },
    });

    const factory = await remotes.load({ remote: 'billing' });

    expect(factory()).toBe(provider);
    expect(
      registerCalls.map((call) => {
        return call.options;
      }),
    ).toEqual([{ force: false }, { force: true }]);
  });

  test('answers 502 LOAD_FAILED with the cause when every attempt fails', async () => {
    const cause = new Error('network');

    loadImplementation = () => {
      return Promise.reject(cause);
    };

    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: [FEDERATION_REMOTE],
      retry: { maxAttempts: 3, backoff: fixedBackoff(0) },
    });

    const failure = await capture(() => {
      return remotes.load({ remote: 'billing' });
    });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.load_failed' },
      cause,
    });
    expect(loadedIds).toHaveLength(3);
  });

  test('answers 502 PROVIDER_INVALID without retry for a module that exports no provider', async () => {
    loadImplementation = () => {
      return Promise.resolve({ default: 'not a function' });
    };

    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: [FEDERATION_REMOTE],
      retry: { maxAttempts: 3, backoff: fixedBackoff(0) },
    });

    const failure = await capture(() => {
      return remotes.load({ remote: 'billing' });
    });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.provider_invalid' },
    });
    expect(loadedIds).toHaveLength(1);
  });

  test('answers 502 PROVIDER_INVALID when the default export makes no render and destroy', async () => {
    loadImplementation = () => {
      return Promise.resolve({
        default: () => {
          return { render: () => {} };
        },
      });
    };

    const remotes = new ForeignRemotes({ name: 'host', remotes: [FEDERATION_REMOTE] });

    const factory = await remotes.load({ remote: 'billing' });

    expect(() => {
      return factory();
    }).toThrow();
  });

  test('refuses to load a FRAME remote as federation', async () => {
    const remotes = new ForeignRemotes({ name: 'host', remotes: [FRAME_REMOTE] });

    const failure = await capture(() => {
      return remotes.load({ remote: 'legacy' });
    });

    expect(failure).toMatchObject({
      statusCode: 400,
      normalized: { code: 'foreign.remote_not_federation' },
    });
    expect(registerCalls).toHaveLength(0);
  });

  test('resolves a relative list url against the page location', async () => {
    setLocation('https://host.example/app/index.html');
    const seen: string[] = [];
    stubFetch((input) => {
      seen.push(urlOf(input));

      return Promise.resolve(Response.json([FEDERATION_REMOTE]));
    });
    const remotes = new ForeignRemotes({ name: 'host', remotes: { url: '/remotes.json' } });

    const result = await remotes.list();

    expect(result).toEqual([FEDERATION_REMOTE]);
    expect(seen).toEqual(['https://host.example/remotes.json']);
  });

  test('refuses a relative list url when there is no page location with LIST_UNREADABLE', async () => {
    setLocation(undefined);
    const fetchMock = stubFetch(() => {
      return Promise.resolve(Response.json([FEDERATION_REMOTE]));
    });
    const remotes = new ForeignRemotes({ name: 'host', remotes: { url: '/remotes.json' } });

    const failure = await capture(() => {
      return remotes.list();
    });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.list_unreadable' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });

  test('reads an absolute list url when there is no page location', async () => {
    setLocation(undefined);
    stubFetch(() => {
      return Promise.resolve(Response.json([FEDERATION_REMOTE]));
    });
    const remotes = new ForeignRemotes({ name: 'host', remotes: { url: LIST_URL } });

    const result = await remotes.list();

    expect(result).toEqual([FEDERATION_REMOTE]);
  });

  test('reads the list once for two list calls at once', async () => {
    const fetchMock = stubFetch(() => {
      return Promise.resolve(Response.json([FEDERATION_REMOTE]));
    });
    const remotes = new ForeignRemotes({ name: 'host', remotes: { url: LIST_URL } });

    const results = await Promise.all([remotes.list(), remotes.list()]);

    expect(results[0]).toEqual([FEDERATION_REMOTE]);
    expect(results[1]).toEqual([FEDERATION_REMOTE]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('registers with force on every try when isFresh meets a retry', async () => {
    let calls = 0;

    loadImplementation = () => {
      calls += 1;

      if (calls === 1) {
        return Promise.reject(new Error('network'));
      }

      return Promise.resolve(goodModule);
    };

    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: [FEDERATION_REMOTE],
      retry: { maxAttempts: 2, backoff: fixedBackoff(0) },
    });

    await remotes.load({ remote: 'billing', isFresh: true });

    expect(
      registerCalls.map((call) => {
        return call.options;
      }),
    ).toEqual([{ force: true }, { force: true }]);
  });

  test('counts attempts as the total number of tries with a delay between them', async () => {
    loadImplementation = () => {
      return Promise.reject(new Error('network'));
    };

    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: [FEDERATION_REMOTE],
      retry: { maxAttempts: 2, backoff: fixedBackoff(1) },
    });

    const failure = await capture(() => {
      return remotes.load({ remote: 'billing' });
    });

    expect(failure).toMatchObject({ normalized: { code: 'foreign.load_failed' } });
    expect(loadedIds).toHaveLength(2);
  });

  test('tries once when no retry is given', async () => {
    loadImplementation = () => {
      return Promise.reject(new Error('network'));
    };

    const remotes = new ForeignRemotes({ name: 'host', remotes: [FEDERATION_REMOTE] });

    await capture(() => {
      return remotes.load({ remote: 'billing' });
    });

    expect(loadedIds).toHaveLength(1);
  });

  test('refuses an entry name that holds a slash', async () => {
    const failure = await listFailure([{ ...FEDERATION_REMOTE, name: 'bill/ing' }]);

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.list_unreadable' },
    });
  });

  test('refuses an entry name that starts with a capital or a digit', async () => {
    const capital = await listFailure([{ ...FEDERATION_REMOTE, name: 'Billing' }]);
    const digit = await listFailure([{ ...FEDERATION_REMOTE, name: '1billing' }]);

    expect(capital).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
    expect(digit).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('accepts an entry name that holds an underscore', async () => {
    const named = { ...FEDERATION_REMOTE, name: 'bill_ing' };
    stubFetch(() => {
      return Promise.resolve(Response.json([named]));
    });
    const remotes = new ForeignRemotes({ name: 'host', remotes: { url: LIST_URL } });

    const result = await remotes.list();

    expect(result).toEqual([named]);
  });

  test('refuses a FEDERATION entry that is not an http or https url', async () => {
    const script = await listFailure([{ ...FEDERATION_REMOTE, entry: 'javascript:alert(1)' }]);
    const data = await listFailure([{ ...FEDERATION_REMOTE, entry: 'data:text/plain,x' }]);
    const text = await listFailure([{ ...FEDERATION_REMOTE, entry: 'not a url' }]);

    expect(script).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
    expect(data).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
    expect(text).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('refuses a FRAME entry whose url is not an http or https url', async () => {
    const failure = await listFailure([{ ...FRAME_REMOTE, url: 'javascript:alert(1)' }]);

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('refuses a FRAME entry whose origin differs from the origin of its url', async () => {
    const failure = await listFailure([{ ...FRAME_REMOTE, origin: 'https://other.example' }]);

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('refuses a contractVersion that is not a string', async () => {
    const failure = await listFailure([{ ...FEDERATION_REMOTE, contractVersion: 1 }]);

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('refuses an entry with an unknown type', async () => {
    const failure = await listFailure([{ ...FEDERATION_REMOTE, type: 'OTHER' }]);

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('names the entry and the rule in the message of a bad entry', async () => {
    const failure = await listFailure([FEDERATION_REMOTE, { ...FRAME_REMOTE, origin: 'x' }]);

    const message = failure instanceof Error ? failure.message : '';

    expect(message).toContain('entry 1');
    expect(message).toContain('origin must equal');
  });

  test('accepts a FRAME entry and a contractVersion string', async () => {
    const framed = { ...FRAME_REMOTE, contractVersion: '1' };
    stubFetch(() => {
      return Promise.resolve(Response.json([FEDERATION_REMOTE, framed]));
    });
    const remotes = new ForeignRemotes({ name: 'host', remotes: { url: LIST_URL } });

    const result = await remotes.list();

    expect(result).toEqual([FEDERATION_REMOTE, framed]);
  });

  test('checks an array given to the constructor by the same rules', async () => {
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: [{ ...FEDERATION_REMOTE, name: 'bill/ing' }],
    });

    const failure = await capture(() => {
      return remotes.list();
    });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.list_unreadable' },
    });
  });
});
