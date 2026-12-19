import { beforeEach, describe, expect, test } from 'bun:test';

import { DurationUnits } from '@venizia/ignis-helpers/common';
import {
  type IRetryBackoffOptions,
  RetryBackoffStrategies,
  RetryJitterModes,
} from '@venizia/ignis-helpers/core';

import {
  ForeignName,
  type IForeignProvider,
  type IForeignRemote,
} from '../../../foreign/wire/index.ts';

const { ForeignRemotes } = await import('../../../foreign/host/remotes/remotes.ts');

const loadedFresh: boolean[] = [];

let loadImplementation: () => Promise<unknown> = () => {
  return Promise.resolve(undefined);
};

const makeRemote = (name: string, extra: Partial<IForeignRemote> = {}): IForeignRemote => {
  return {
    name,
    load: (context) => {
      loadedFresh.push(context.isFresh);

      return loadImplementation();
    },
    ...extra,
  };
};

const BILLING_REMOTE = makeRemote('billing');

const SECOND_REMOTE = makeRemote('legacy');

const provider: IForeignProvider = {
  render: () => {},
  destroy: () => {},
};

const goodModule = {
  default: () => {
    return provider;
  },
};

const names = (list: IForeignRemote[]): string[] => {
  return list.map((item) => {
    return item.name;
  });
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
    initialDelay: { value: initialDelayMs, unit: DurationUnits.MILLISECOND },
    jitter: RetryJitterModes.NONE,
  };
};

const remotesOf = (entries: IForeignRemote[]) => {
  return () => {
    return entries;
  };
};

const unchecked = (entries: unknown): IForeignRemote[] => {
  const holder = Object.assign(JSON.parse('{}'), { entries });

  return holder.entries;
};

const listFailure = async (entries: unknown) => {
  const remotes = new ForeignRemotes({ remotes: remotesOf(unchecked(entries)) });

  return capture(() => {
    return remotes.list();
  });
};

describe('ForeignRemotes', () => {
  beforeEach(() => {
    loadedFresh.length = 0;

    loadImplementation = () => {
      return Promise.resolve(goodModule);
    };
  });

  test('lists the remotes a function returns', async () => {
    const remotes = new ForeignRemotes({
      remotes: remotesOf([BILLING_REMOTE, SECOND_REMOTE]),
    });

    const result = await remotes.list();
    expect(names(result)).toEqual(['billing', 'legacy']);
  });

  test('answers 404 REMOTE_UNKNOWN for a remote that is not in the list', async () => {
    const remotes = new ForeignRemotes({ remotes: remotesOf([BILLING_REMOTE]) });

    const failure = await capture(() => {
      return remotes.get({ remote: 'missing' });
    });

    expect(failure).toMatchObject({
      statusCode: 404,
      normalized: { code: 'foreign.remote_unknown' },
    });
  });

  test('loads with isFresh true when the caller asks for a fresh build', async () => {
    const remotes = new ForeignRemotes({ remotes: remotesOf([BILLING_REMOTE]) });

    await remotes.load({ remote: 'billing', isFresh: true });

    expect(loadedFresh).toEqual([true]);
  });

  test('loads with isFresh false on the first plain load', async () => {
    const remotes = new ForeignRemotes({ remotes: remotesOf([BILLING_REMOTE]) });

    await remotes.load({ remote: 'billing' });

    expect(loadedFresh).toEqual([false]);
  });

  test('loads an internal remote with no runtime at all', async () => {
    const internal: IForeignRemote = {
      name: 'inventory',
      load: async () => {
        await Promise.resolve();

        return goodModule;
      },
    };
    const remotes = new ForeignRemotes({ remotes: remotesOf([internal]) });

    const factory = await remotes.load({ remote: 'inventory' });

    expect(factory()).toBe(provider);
  });

  test('refuses an entry whose load is not a function', async () => {
    const missing = await listFailure([{ name: 'billing' }]);
    const text = await listFailure([
      { name: 'billing', load: 'https://x.example/mf-manifest.json' },
    ]);

    for (const failure of [missing, text]) {
      expect(failure).toMatchObject({
        statusCode: 502,
        normalized: { code: 'foreign.list_unreadable' },
      });
      expect(failure instanceof Error ? failure.message : '').toContain('load must be a function');
    }
  });

  test('returns a provider factory that makes the remote provider', async () => {
    const remotes = new ForeignRemotes({ remotes: remotesOf([BILLING_REMOTE]) });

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
      remotes: remotesOf([BILLING_REMOTE]),
      retry: { maxAttempts: 2, backoff: fixedBackoff(0) },
    });

    const factory = await remotes.load({ remote: 'billing' });

    expect(factory()).toBe(provider);
    expect(loadedFresh).toEqual([false, true]);
  });

  test('answers 502 LOAD_FAILED with the cause when every attempt fails', async () => {
    const cause = new Error('network');

    loadImplementation = () => {
      return Promise.reject(cause);
    };

    const remotes = new ForeignRemotes({
      remotes: remotesOf([BILLING_REMOTE]),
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
    expect(loadedFresh).toHaveLength(3);
  });

  test('answers 502 PROVIDER_INVALID without retry for a module that exports no provider', async () => {
    loadImplementation = () => {
      return Promise.resolve({ default: 'not a function' });
    };

    const remotes = new ForeignRemotes({
      remotes: remotesOf([BILLING_REMOTE]),
      retry: { maxAttempts: 3, backoff: fixedBackoff(0) },
    });

    const failure = await capture(() => {
      return remotes.load({ remote: 'billing' });
    });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.provider_invalid' },
    });
    expect(loadedFresh).toHaveLength(1);
  });

  test('answers 502 PROVIDER_INVALID when the default export makes no render and destroy', async () => {
    loadImplementation = () => {
      return Promise.resolve({
        default: () => {
          return { render: () => {} };
        },
      });
    };

    const remotes = new ForeignRemotes({ remotes: remotesOf([BILLING_REMOTE]) });

    const factory = await remotes.load({ remote: 'billing' });

    expect(() => {
      return factory();
    }).toThrow();
  });

  test('loads fresh on every try when isFresh meets a retry', async () => {
    let calls = 0;

    loadImplementation = () => {
      calls += 1;

      if (calls === 1) {
        return Promise.reject(new Error('network'));
      }

      return Promise.resolve(goodModule);
    };

    const remotes = new ForeignRemotes({
      remotes: remotesOf([BILLING_REMOTE]),
      retry: { maxAttempts: 2, backoff: fixedBackoff(0) },
    });

    await remotes.load({ remote: 'billing', isFresh: true });

    expect(loadedFresh).toEqual([true, true]);
  });

  test('counts attempts as the total number of tries with a delay between them', async () => {
    loadImplementation = () => {
      return Promise.reject(new Error('network'));
    };

    const remotes = new ForeignRemotes({
      remotes: remotesOf([BILLING_REMOTE]),
      retry: { maxAttempts: 2, backoff: fixedBackoff(1) },
    });

    const failure = await capture(() => {
      return remotes.load({ remote: 'billing' });
    });

    expect(failure).toMatchObject({ normalized: { code: 'foreign.load_failed' } });
    expect(loadedFresh).toHaveLength(2);
  });

  test('tries once when no retry is given', async () => {
    loadImplementation = () => {
      return Promise.reject(new Error('network'));
    };

    const remotes = new ForeignRemotes({ remotes: remotesOf([BILLING_REMOTE]) });

    await capture(() => {
      return remotes.load({ remote: 'billing' });
    });

    expect(loadedFresh).toHaveLength(1);
  });

  test('refuses an entry name that holds a slash', async () => {
    const failure = await listFailure([{ ...BILLING_REMOTE, name: 'bill/ing' }]);

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.list_unreadable' },
    });
  });

  test('refuses an entry name that starts with a capital or a digit', async () => {
    const capital = await listFailure([{ ...BILLING_REMOTE, name: 'Billing' }]);
    const digit = await listFailure([{ ...BILLING_REMOTE, name: '1billing' }]);

    expect(capital).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
    expect(digit).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('refuses a contractVersion that is not a string', async () => {
    const failure = await listFailure([{ ...BILLING_REMOTE, contractVersion: 1 }]);

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('names the entry and the rule in the message of a bad entry', async () => {
    const failure = await listFailure([BILLING_REMOTE, { ...SECOND_REMOTE, name: 'Bad' }]);

    const message = failure instanceof Error ? failure.message : '';

    expect(message).toContain('entry 1');
    expect(message).toContain(ForeignName.RULE);
  });

  test('accepts an entry name that holds an underscore', async () => {
    const named = { ...BILLING_REMOTE, name: 'bill_ing' };
    const remotes = new ForeignRemotes({ remotes: remotesOf([named]) });

    const result = await remotes.list();

    expect(names(result)).toEqual(['bill_ing']);
  });

  test('accepts a second entry with a contractVersion string', async () => {
    const framed = { ...SECOND_REMOTE, contractVersion: '1' };
    const remotes = new ForeignRemotes({
      remotes: remotesOf([BILLING_REMOTE, framed]),
    });

    const result = await remotes.list();

    expect(names(result)).toEqual(['billing', 'legacy']);
    expect(result[1]?.contractVersion).toBe('1');
  });

  test('accepts an entry with a timeout and keeps it', async () => {
    const timed = { ...BILLING_REMOTE, timeout: { unit: 'second', value: 5 } };
    const remotes = new ForeignRemotes({ remotes: remotesOf(unchecked([timed])) });

    const result = await remotes.list();

    expect(result[0]?.timeout).toEqual({ unit: 'second', value: 5 });
  });

  test('refuses a leaveTimeout above the timer limit when the list is read', async () => {
    const failure = await listFailure([
      { ...BILLING_REMOTE, leaveTimeout: { unit: 'day', value: 30 } },
    ]);

    expect(failure instanceof Error ? failure.message : '').toContain('2147483647');
  });

  test('keeps a leaveTimeout and refuses a bad one', async () => {
    const timed = { ...BILLING_REMOTE, leaveTimeout: { unit: 'second', value: 8 } };
    const foreignRemotes = new ForeignRemotes({ remotes: remotesOf(unchecked([timed])) });
    const kept = await foreignRemotes.list();

    expect(kept[0]?.leaveTimeout).toEqual({ unit: 'second', value: 8 });

    const failure = await listFailure([
      { ...BILLING_REMOTE, leaveTimeout: { unit: 'second', value: 0 } },
    ]);

    expect(failure instanceof Error ? failure.message : '').toContain('leaveTimeout must be');
  });

  test('refuses a timeout with an unknown unit, a value that is not positive or a shape that is not an object', async () => {
    const failures = await Promise.all([
      listFailure([{ ...BILLING_REMOTE, timeout: { unit: 'fortnight', value: 1 } }]),
      listFailure([{ ...BILLING_REMOTE, timeout: { unit: 'second', value: 0 } }]),
      listFailure([{ ...BILLING_REMOTE, timeout: { unit: 'second', value: -1 } }]),
      listFailure([{ ...BILLING_REMOTE, timeout: { unit: 'second', value: '5' } }]),
      listFailure([{ ...BILLING_REMOTE, timeout: 5000 }]),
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
    const failure = await listFailure({ name: 'billing' });

    expect(failure).toMatchObject({
      statusCode: 502,
      normalized: { code: 'foreign.list_unreadable' },
    });
  });

  test('refuses two entries with the same name', async () => {
    const failure = await listFailure([BILLING_REMOTE, { ...SECOND_REMOTE, name: 'billing' }]);

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
  });

  test('reads the list from a function that returns an array', async () => {
    const remotes = new ForeignRemotes({
      remotes: () => {
        return [BILLING_REMOTE];
      },
    });

    const result = await remotes.list();

    expect(names(result)).toEqual(['billing']);
  });

  test('reads the list from a function that returns a promise', async () => {
    const remotes = new ForeignRemotes({
      remotes: async () => {
        await Promise.resolve();

        return [BILLING_REMOTE, SECOND_REMOTE];
      },
    });

    const result = await remotes.list();

    expect(names(result)).toEqual(['billing', 'legacy']);
  });

  test('answers 502 LIST_UNREADABLE with the cause when the function throws', async () => {
    const cause = new Error('down');
    const remotes = new ForeignRemotes({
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
      remotes: async () => {
        calls += 1;
        await Promise.resolve();

        return [BILLING_REMOTE];
      },
    });

    const results = await Promise.all([remotes.list(), remotes.list()]);

    expect(names(results[0])).toEqual(['billing']);
    expect(names(results[1])).toEqual(['billing']);
    expect(calls).toBe(1);
  });

  test('calls the function once for two loads', async () => {
    let calls = 0;
    const remotes = new ForeignRemotes({
      remotes: () => {
        calls += 1;

        return [BILLING_REMOTE];
      },
    });

    await remotes.load({ remote: 'billing' });
    await remotes.load({ remote: 'billing' });

    expect(calls).toBe(1);
  });

  test('reads the list again on the next call after a failed read', async () => {
    let calls = 0;
    const remotes = new ForeignRemotes({
      remotes: () => {
        calls += 1;

        if (calls === 1) {
          throw new Error('down');
        }

        return [BILLING_REMOTE];
      },
    });

    const failure = await capture(() => {
      return remotes.list();
    });
    const result = await remotes.list();

    expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
    expect(names(result)).toEqual(['billing']);
    expect(calls).toBe(2);
  });

  test('does not retry the function call, even when retry is given', async () => {
    let calls = 0;
    const remotes = new ForeignRemotes({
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
