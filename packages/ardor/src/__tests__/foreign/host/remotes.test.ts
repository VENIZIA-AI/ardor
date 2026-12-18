import { beforeEach, describe, expect, mock, test } from 'bun:test';

import {
  type IRetryBackoffOptions,
  RetryBackoffStrategies,
  RetryJitterModes,
} from '@venizia/ignis-helpers/core';

import type { IForeignProvider, TForeignRemote } from '../../../foreign/wire/index.ts';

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

const { ForeignRemotes } = await import('../../../foreign/host/index.ts');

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

const remotesOf = (entries: TForeignRemote[]) => {
  return () => {
    return entries;
  };
};

const unchecked = (entries: unknown): TForeignRemote[] => {
  return JSON.parse(JSON.stringify(entries));
};

const listFailure = async (entries: unknown) => {
  const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf(unchecked(entries)) });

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

  test('lists the remotes a function returns', async () => {
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: remotesOf([FEDERATION_REMOTE, FRAME_REMOTE]),
    });

    const result = await remotes.list();
    expect(result).toEqual([FEDERATION_REMOTE, FRAME_REMOTE]);
  });

  test('answers 404 REMOTE_UNKNOWN for a remote that is not in the list', async () => {
    const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf([FEDERATION_REMOTE]) });

    const failure = await capture(() => {
      return remotes.get({ remote: 'missing' });
    });

    expect(failure).toMatchObject({
      statusCode: 404,
      normalized: { code: 'foreign.remote_unknown' },
    });
  });

  test('registers the remote with force when isFresh is true', async () => {
    const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf([FEDERATION_REMOTE]) });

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
    const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf([FEDERATION_REMOTE]) });

    await remotes.load({ remote: 'billing', expose: 'invoices' });

    expect(registerCalls[0]?.options).toEqual({ force: false });
    expect(loadedIds).toEqual(['billing/invoices']);
  });

  test('returns a provider factory that makes the remote provider', async () => {
    const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf([FEDERATION_REMOTE]) });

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
      remotes: remotesOf([FEDERATION_REMOTE]),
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
      remotes: remotesOf([FEDERATION_REMOTE]),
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
      remotes: remotesOf([FEDERATION_REMOTE]),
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

    const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf([FEDERATION_REMOTE]) });

    const factory = await remotes.load({ remote: 'billing' });

    expect(() => {
      return factory();
    }).toThrow();
  });

  test('refuses to load a FRAME remote as federation', async () => {
    const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf([FRAME_REMOTE]) });

    const failure = await capture(() => {
      return remotes.load({ remote: 'legacy' });
    });

    expect(failure).toMatchObject({
      statusCode: 400,
      normalized: { code: 'foreign.remote_not_federation' },
    });
    expect(registerCalls).toHaveLength(0);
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
      remotes: remotesOf([FEDERATION_REMOTE]),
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
      remotes: remotesOf([FEDERATION_REMOTE]),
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

    const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf([FEDERATION_REMOTE]) });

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

  test('accepts an entry name that holds an underscore', async () => {
    const named = { ...FEDERATION_REMOTE, name: 'bill_ing' };
    const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf([named]) });

    const result = await remotes.list();

    expect(result).toEqual([named]);
  });

  test('accepts a FRAME entry and a contractVersion string', async () => {
    const framed = { ...FRAME_REMOTE, contractVersion: '1' };
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: remotesOf([FEDERATION_REMOTE, framed]),
    });

    const result = await remotes.list();

    expect(result).toEqual([FEDERATION_REMOTE, framed]);
  });

  test('accepts a FEDERATION entry with a timeout and keeps it', async () => {
    const timed = { ...FEDERATION_REMOTE, timeout: { unit: 'second', value: 5 } };
    const remotes = new ForeignRemotes({ name: 'host', remotes: remotesOf(unchecked([timed])) });

    const result = await remotes.list();

    expect(result).toEqual([{ ...FEDERATION_REMOTE, timeout: { unit: 'second', value: 5 } }]);
  });

  test('refuses a timeout with an unknown unit, a value that is not positive or a shape that is not an object', async () => {
    const failures = await Promise.all([
      listFailure([{ ...FEDERATION_REMOTE, timeout: { unit: 'fortnight', value: 1 } }]),
      listFailure([{ ...FEDERATION_REMOTE, timeout: { unit: 'second', value: 0 } }]),
      listFailure([{ ...FEDERATION_REMOTE, timeout: { unit: 'second', value: -1 } }]),
      listFailure([{ ...FEDERATION_REMOTE, timeout: { unit: 'second', value: '5' } }]),
      listFailure([{ ...FEDERATION_REMOTE, timeout: 5000 }]),
    ]);

    for (const failure of failures) {
      expect(failure).toMatchObject({
        statusCode: 502,
        normalized: { code: 'foreign.list_unreadable' },
      });
      expect(failure instanceof Error ? failure.message : '').toContain('timeout must be');
    }
  });

  test('refuses a list that is not an array with LIST_UNREADABLE', async () => {
    const failure = await listFailure({ type: 'FEDERATION' });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.list_unreadable' },
    });
  });

  test('refuses two entries with the same name', async () => {
    const failure = await listFailure([FEDERATION_REMOTE, { ...FRAME_REMOTE, name: 'billing' }]);

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('reads the list from a function that returns an array', async () => {
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: () => {
        return [FEDERATION_REMOTE];
      },
    });

    const result = await remotes.list();

    expect(result).toEqual([FEDERATION_REMOTE]);
  });

  test('reads the list from a function that returns a promise', async () => {
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: async () => {
        await Promise.resolve();

        return [FEDERATION_REMOTE, FRAME_REMOTE];
      },
    });

    const result = await remotes.list();

    expect(result).toEqual([FEDERATION_REMOTE, FRAME_REMOTE]);
  });

  test('answers 502 LIST_UNREADABLE with the cause when the function throws', async () => {
    const cause = new Error('down');
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: () => {
        throw cause;
      },
    });

    const failure = await capture(() => {
      return remotes.list();
    });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.list_unreadable' },
      cause,
    });
  });

  test('answers 502 LIST_UNREADABLE with the cause when the function rejects', async () => {
    const cause = new Error('down');
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: () => {
        return Promise.reject(cause);
      },
    });

    const failure = await capture(() => {
      return remotes.list();
    });

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' }, cause });
  });

  test('calls the function once for two list calls at once', async () => {
    let calls = 0;
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: async () => {
        calls += 1;
        await Promise.resolve();

        return [FEDERATION_REMOTE];
      },
    });

    const results = await Promise.all([remotes.list(), remotes.list()]);

    expect(results[0]).toEqual([FEDERATION_REMOTE]);
    expect(results[1]).toEqual([FEDERATION_REMOTE]);
    expect(calls).toBe(1);
  });

  test('calls the function once for two loads', async () => {
    let calls = 0;
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: () => {
        calls += 1;

        return [FEDERATION_REMOTE];
      },
    });

    await remotes.load({ remote: 'billing' });
    await remotes.load({ remote: 'billing' });

    expect(calls).toBe(1);
  });

  test('reads the list again on the next call after a failed read', async () => {
    let calls = 0;
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: () => {
        calls += 1;

        if (calls === 1) {
          throw new Error('down');
        }

        return [FEDERATION_REMOTE];
      },
    });

    const failure = await capture(() => {
      return remotes.list();
    });
    const result = await remotes.list();

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
    expect(result).toEqual([FEDERATION_REMOTE]);
    expect(calls).toBe(2);
  });

  test('does not retry the function call, even when retry is given', async () => {
    let calls = 0;
    const remotes = new ForeignRemotes({
      name: 'host',
      remotes: () => {
        calls += 1;

        throw new Error('down');
      },
      retry: { maxAttempts: 3, backoff: fixedBackoff(0) },
    });

    let failure: unknown;

    try {
      await remotes.list();
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
    expect(calls).toBe(1);
  });
});
