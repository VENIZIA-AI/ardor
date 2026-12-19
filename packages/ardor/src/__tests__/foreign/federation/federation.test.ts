import { beforeEach, describe, expect, mock, test } from 'bun:test';

import type { IDuration } from '@venizia/ignis-helpers/common';

interface IRegisterCall {
  remotes: unknown;
  options: unknown;
}

const registerCalls: IRegisterCall[] = [];

const loadedIds: string[] = [];

const created: unknown[] = [];

await mock.module('@module-federation/runtime', () => {
  return {
    createInstance: (opts: unknown) => {
      created.push(opts);

      return {
        registerRemotes: (remotes: unknown, options: unknown) => {
          registerCalls.push({ remotes, options });
        },
        loadRemote: (id: string) => {
          loadedIds.push(id);

          return Promise.resolve({ default: () => {} });
        },
      };
    },
  };
});

const { ForeignFederation } = await import('../../../foreign/federation/federation.ts');

const ENTRY = 'https://billing.example/mf-manifest.json';

const capture = (task: () => unknown): unknown => {
  try {
    task();
  } catch (error) {
    return error;
  }

  return undefined;
};

describe('ForeignFederation.remote', () => {
  beforeEach(() => {
    registerCalls.length = 0;
    created.length = 0;
    loadedIds.length = 0;
  });

  test('rejects an entry that is not an http or https url', () => {
    for (const entry of ['javascript:alert(1)', 'data:text/plain,x', 'not a url']) {
      const failure = capture(() => {
        return ForeignFederation.remote({ name: 'billing', entry });
      });

      expect(failure).toMatchObject({ normalized: { code: 'foreign.list_unreadable' } });
      expect(failure instanceof Error ? failure.message : '').toContain('http: or https:');
    }
  });

  test('loads the module the expose option names, written with or without ./', async () => {
    for (const expose of ['./panel', 'panel']) {
      loadedIds.length = 0;

      const remote = ForeignFederation.remote({ name: 'billing', entry: ENTRY, expose });

      await remote.load({ isFresh: false });
      expect(loadedIds).toEqual(['billing/panel']);
    }
  });

  test('loads ./application when expose is absent, and refuses an empty expose', async () => {
    await ForeignFederation.remote({ name: 'billing', entry: ENTRY }).load({ isFresh: false });
    expect(loadedIds).toEqual(['billing/application']);

    for (const expose of ['', './']) {
      expect(
        capture(() => {
          return ForeignFederation.remote({ name: 'billing', entry: ENTRY, expose });
        }),
      ).toMatchObject({ normalized: { code: 'foreign.option_invalid' } });
    }
  });

  test('returns the leaveTimeout through', () => {
    const leaveTimeout: IDuration = { unit: 'second', value: 8 };

    expect(ForeignFederation.remote({ name: 'billing', entry: ENTRY, leaveTimeout })).toMatchObject(
      {
        leaveTimeout,
      },
    );
  });

  test('returns the name, contractVersion and timeout through', () => {
    const timeout: IDuration = { unit: 'second', value: 5 };

    const remote = ForeignFederation.remote({
      name: 'billing',
      entry: ENTRY,
      contractVersion: '2',
      timeout,
    });

    expect(remote).toMatchObject({ name: 'billing', contractVersion: '2', timeout });
    expect(typeof remote.load).toBe('function');
  });

  test('returns the rateLimit through', () => {
    const rateLimit = { use: false } as const;

    expect(ForeignFederation.remote({ name: 'billing', entry: ENTRY, rateLimit })).toMatchObject({
      rateLimit,
    });
  });

  test('load registers the remote and loads its application module', async () => {
    const remote = ForeignFederation.remote({ name: 'billing', entry: ENTRY });

    const loaded = await remote.load({ isFresh: false });

    expect(loaded).toHaveProperty('default');
    expect(registerCalls).toEqual([
      {
        remotes: [{ name: 'billing', entry: ENTRY, type: 'module' }],
        options: { force: false },
      },
    ]);
    expect(loadedIds).toEqual(['billing/application']);
  });

  test('load forces the registration when isFresh is true', async () => {
    const remote = ForeignFederation.remote({ name: 'billing', entry: ENTRY });

    await remote.load({ isFresh: true });

    expect(registerCalls[0]?.options).toEqual({ force: true });
  });

  test('each remote has its own runtime instance, created on its first load', async () => {
    const first = ForeignFederation.remote({ name: 'billing', entry: ENTRY });
    const second = ForeignFederation.remote({ name: 'legacy', entry: ENTRY });

    expect(created).toHaveLength(0);

    await first.load({ isFresh: false });
    await first.load({ isFresh: true });
    await second.load({ isFresh: false });

    expect(created).toHaveLength(2);
    expect(created[0]).toMatchObject({ name: 'ardor-billing' });
    expect(created[1]).toMatchObject({ name: 'ardor-legacy' });
  });
});
