import { SizeUnits } from '@venizia/ignis-helpers/common';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { ForeignMount } from '../../../foreign/host/mount/mount.ts';
import {
  type IIPCChannel,
  type IIPCContract,
  IPCChannel,
  IPCContract,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { ForeignApplication } from '../../../foreign/remote/application/application.ts';
import type { IForeignApplication } from '../../../foreign/remote/common/types.ts';
import {
  ForeignCommands,
  type IForeignProvider,
  type IForeignRenderOptions,
} from '../../../foreign/wire/index.ts';
import { expectIPCError, flush, schemaOf } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeProvider, makeRemotes } from '../support/mount.helper.ts';

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

const isString = (value: unknown): value is string => {
  return typeof value === 'string';
};

const text = schemaOf({ check: isString });

const ShellContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'what the shell serves',
    commands: {
      TOKEN: {
        command: 'shell.token',
        description: 'gives a token',
        response: { schema: text },
        authorize: { remotes: ['shop'] },
      },
      LOCALE: {
        command: 'shell.locale',
        description: 'gives the locale',
        response: { schema: text },
      },
    },
    events: { THEME: { event: 'shell.theme', description: 'the theme changed', schema: text } },
  },
});

const ShopContract = IPCContract.define({
  contract: {
    version: '7',
    description: 'what the shop serves',
    commands: {
      COUNT: {
        command: 'shop.count',
        description: 'counts items',
        response: { schema: text },
        authorize: { remotes: ['host'] },
      },
    },
    events: {},
  },
});

const CartContract = IPCContract.define({
  contract: { version: '1', description: 'what the cart serves', commands: {}, events: {} },
});

/** A remote the way an app makes it: `ForeignApplication.from` with a contract; `seen.ipc` is its end of the channel. */
const fromContract = (opts: { contract: IIPCContract }) => {
  const seen: { ipc?: IIPCChannel } = {};
  const application: IForeignApplication = {
    mount: (mounted) => {
      seen.ipc = mounted.ipc;

      return Promise.resolve();
    },
    unmount: () => {
      return Promise.resolve();
    },
  };
  const provider = ForeignApplication.from({
    name: 'remote',
    expose: './app',
    contract: opts.contract,
    create: () => {
      return application;
    },
  })();

  return { provider, seen };
};

const mountAll = async (opts: {
  server: IPCServer;
  providers: Record<string, IForeignProvider>;
  remote: string;
}) => {
  return ForeignMount.mount({
    remotes: makeRemotes({ providers: opts.providers }),
    remote: opts.remote,
    container: document.createElement('div'),
    basePath: '/',
    ipc: opts.server,
  });
};

describe('a federated remote that states its contract', () => {
  /** A provider the way a remote makes it: `contract` is plain JSON. */
  const stating = (opts: { contract: unknown }): IForeignProvider => {
    return makeProvider({ contract: opts.contract }).provider;
  };

  test('takes its contract version from the contract', () => {
    const { provider } = fromContract({ contract: ShopContract });

    expect(Reflect.get(Object(provider.contract), 'version')).toBe('7');
  });

  test('the host holds its description before the first render', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const held: unknown[] = [];
    const { provider } = makeProvider({
      contract: IPCContract.describe({ contract: ShopContract }),
      onRender: () => {
        held.push(server.describe().remotes.shop);
      },
    });

    await mountAll({ server, providers: { shop: provider }, remote: 'shop' });

    expect(held).toEqual([IPCContract.describe({ contract: ShopContract })]);
    expect(server.describe()).toEqual({
      host: IPCContract.describe({ contract: ShellContract }),
      remotes: { shop: IPCContract.describe({ contract: ShopContract }) },
    });
  });

  test('keeps callers on the host and drops it when the last mount of that remote is destroyed', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const { provider } = fromContract({ contract: ShopContract });
    const second = fromContract({ contract: ShopContract });
    const first = await mountAll({ server, providers: { shop: provider }, remote: 'shop' });
    const other = await mountAll({ server, providers: { shop: second.provider }, remote: 'shop' });

    expect(JSON.stringify(server.describe().remotes.shop)).toContain('callers');
    await first.destroy();
    expect(Object.keys(server.describe().remotes)).toEqual(['shop']);
    await other.destroy();
    expect(server.describe().remotes).toEqual({});
  });

  test('a remote without a contract mounts and has no description', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const { provider } = makeProvider({});

    await mountAll({ server, providers: { plain: provider }, remote: 'plain' });

    expect(server.describe().remotes).toEqual({});
  });

  test('keeps only the known fields, as a new object', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const answer = {
      ...IPCContract.describe({ contract: ShopContract }),
      secret: 'x',
      commands: [
        { name: 'shop.count', description: 'counts', output: true, extra: 1, callers: ['host'] },
      ],
    };

    await mountAll({ server, providers: { shop: stating({ contract: answer }) }, remote: 'shop' });

    const kept = server.describe().remotes.shop;

    expect(kept).toEqual({
      version: '7',
      description: 'what the shop serves',
      commands: [{ name: 'shop.count', description: 'counts', output: true, callers: ['host'] }],
      events: [],
    });
    expect(kept).not.toBe(answer);
  });

  test('a cycle, a BigInt, a Map, a blank name, a wrong shape or a text too large renders nothing and fails with 422', async () => {
    const valid = IPCContract.describe({ contract: ShopContract });
    const cycle: Record<string, unknown> = { ...valid };

    cycle.self = cycle;

    const answers: Record<string, unknown> = {
      cycle,
      bigint: { ...valid, version: 1n },
      map: new Map([['version', '1']]),
      blank: { ...valid, commands: [{ name: ' ', description: 'x', output: true }] },
      callers: {
        ...valid,
        commands: [{ name: 'a', description: 'x', output: true, callers: [1] }],
      },
      schema: { ...valid, events: [{ name: 'a', description: 'x', data: 'text' }] },
      huge: { ...valid, description: 'x'.repeat(1_100_000) },
    };
    const server = new IPCServer({ contract: ShellContract });

    const entries = Object.entries(answers);

    for (const [name, answer] of entries) {
      const { provider, render } = makeProvider({ contract: answer });

      await expectIPCError({
        task: mountAll({ server, providers: { [name]: provider }, remote: name }),
        statusCode: 422,
        code: 'ipc.invalid',
      });
      expect(render).not.toHaveBeenCalled();
    }

    expect(server.describe().remotes).toEqual({});
    expect(server.channels).toHaveLength(0);
  });

  test('a version other than the list entry renders nothing and fails with 409', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const { provider, render } = makeProvider({
      contract: IPCContract.describe({ contract: ShopContract }),
    });

    await expect(
      ForeignMount.mount({
        remotes: makeRemotes({ providers: { shop: provider }, contractVersions: { shop: '8' } }),
        remote: 'shop',
        container: document.createElement('div'),
        basePath: '/',
        ipc: server,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      normalized: { code: 'foreign.contract_mismatch' },
    });
    expect(render).not.toHaveBeenCalled();
    expect(server.describe().remotes).toEqual({});
    expect(server.channels).toHaveLength(0);
  });

  test('a list entry that expects a version refuses a remote that states no contract', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const { provider } = makeProvider({});

    await expect(
      ForeignMount.mount({
        remotes: makeRemotes({ providers: { shop: provider }, contractVersions: { shop: '7' } }),
        remote: 'shop',
        container: document.createElement('div'),
        basePath: '/',
        ipc: server,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  test('without a server the contract is still checked', async () => {
    const { provider } = makeProvider({ contract: { version: 1 } });

    await expectIPCError({
      task: ForeignMount.mount({
        remotes: makeRemotes({ providers: { shop: provider } }),
        remote: 'shop',
        container: document.createElement('div'),
        basePath: '/',
      }),
      statusCode: 422,
      code: 'ipc.invalid',
    });
  });

  test('maxSize of the server caps the description', async () => {
    const server = new IPCServer({
      contract: ShellContract,
      describe: { use: true, maxSize: { value: 100, unit: SizeUnits.BYTE } },
    });
    const { provider } = makeProvider({
      contract: IPCContract.describe({ contract: ShopContract }),
    });

    await expectIPCError({
      task: mountAll({ server, providers: { shop: provider }, remote: 'shop' }),
      statusCode: 422,
      code: 'ipc.invalid',
    });
  });

  test('a maxSize that is not a size is refused when the server is built', () => {
    expect(() => {
      return new IPCServer({
        describe: { use: true, maxSize: { value: -1, unit: SizeUnits.BYTE } },
      });
    }).toThrow();
  });
});

describe('what the host tells a remote that asks foreign.describe', () => {
  const ask = (opts: { ipc: IIPCChannel | undefined }) => {
    return opts.ipc?.invoke({ command: ForeignCommands.DESCRIBE });
  };

  test('the shell commands this remote may call, the shell events, the other remotes, no callers', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const shop = fromContract({ contract: ShopContract });
    const cart = fromContract({ contract: CartContract });

    await mountAll({ server, providers: { cart: cart.provider }, remote: 'cart' });
    await mountAll({ server, providers: { shop: shop.provider }, remote: 'shop' });
    await flush();

    const answer = await ask({ ipc: shop.seen.ipc });
    const shell = IPCContract.describe({ contract: ShellContract });

    expect(answer).toEqual({
      host: {
        ...shell,
        commands: shell.commands.map(({ callers: _callers, ...entry }) => {
          return entry;
        }),
      },
      remotes: {
        cart: IPCContract.describe({ contract: CartContract }),
      },
    });

    const cartAnswer = await ask({ ipc: cart.seen.ipc });

    expect(JSON.stringify(cartAnswer)).not.toContain('callers');
    expect(JSON.stringify(cartAnswer)).not.toContain('shell.token');
    expect(JSON.stringify(cartAnswer)).toContain('shell.locale');
    expect(Object.keys(Reflect.get(Object(cartAnswer), 'remotes'))).toEqual(['shop']);
  });

  test('shows another remote only the commands it may call, and never who may', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const shop = fromContract({ contract: ShopContract });
    const cart = fromContract({ contract: CartContract });

    await mountAll({ server, providers: { shop: shop.provider }, remote: 'shop' });
    await mountAll({ server, providers: { cart: cart.provider }, remote: 'cart' });
    await flush();

    const result = await ask({ ipc: cart.seen.ipc });
    const seenByCart = JSON.stringify(result);

    expect(seenByCart).not.toContain('shop.count');
    expect(seenByCart).not.toContain('callers');
  });

  test('is refused when the server is told not to describe', async () => {
    const server = new IPCServer({ contract: ShellContract, describe: { use: false } });
    const shop = fromContract({ contract: ShopContract });

    await mountAll({ server, providers: { shop: shop.provider }, remote: 'shop' });
    await expectIPCError({
      task: Promise.resolve(ask({ ipc: shop.seen.ipc })),
      statusCode: 501,
      code: 'ipc.command_unknown',
    });
  });
});

describe('a frame remote', () => {
  /** A relay provider: the page's end of the wire; it states `contract` in its handshake, which the host hands to `onContract`. */
  const frameOf = (opts: { contract: IIPCContract }) => {
    const seen: { channel?: IPCChannel } = {};
    const provider: IForeignProvider = {
      isRelay: true,
      render: (render: IForeignRenderOptions) => {
        if (!render.transport) {
          return;
        }

        seen.channel = new IPCChannel({ remote: 'host', transport: render.transport });
        render.onContract?.({ contract: IPCContract.describe({ contract: opts.contract }) });
      },
      destroy: () => {},
    };

    return { provider, seen };
  };

  test('is held by the host like a direct one, from its handshake', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const shop = frameOf({ contract: ShopContract });

    await mountAll({ server, providers: { shop: shop.provider }, remote: 'shop' });

    expect(server.describe().remotes).toEqual({
      shop: IPCContract.describe({ contract: ShopContract }),
    });
  });

  test('a handshake without a contract drops the one the frame stated before it reloaded', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const state: { render?: IForeignRenderOptions } = {};
    const provider: IForeignProvider = {
      isRelay: true,
      render: (render: IForeignRenderOptions) => {
        state.render = render;
        render.onContract?.({ contract: IPCContract.describe({ contract: ShopContract }) });
      },
      destroy: () => {},
    };

    await mountAll({ server, providers: { shop: provider }, remote: 'shop' });
    expect(Object.keys(server.describe().remotes)).toEqual(['shop']);

    state.render?.onContract?.({ contract: undefined });

    expect(server.describe().remotes).toEqual({});
  });

  test('a handshake with a wrong shape is refused by onContract with 422', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const refused: unknown[] = [];
    const provider: IForeignProvider = {
      isRelay: true,
      render: (render: IForeignRenderOptions) => {
        try {
          render.onContract?.({ contract: { version: 1 } });
        } catch (error) {
          refused.push(error);
        }
      },
      destroy: () => {},
    };

    await mountAll({ server, providers: { shop: provider }, remote: 'shop' });

    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ statusCode: 422, normalized: { code: 'ipc.invalid' } });
    expect(server.describe().remotes).toEqual({});
  });

  test('reads only the shell by default', async () => {
    const server = new IPCServer({ contract: ShellContract });
    const cart = fromContract({ contract: CartContract });
    const shop = frameOf({ contract: ShopContract });

    await mountAll({ server, providers: { cart: cart.provider }, remote: 'cart' });
    await mountAll({ server, providers: { shop: shop.provider }, remote: 'shop' });
    await flush();

    const answer = await shop.seen.channel?.invoke({ command: ForeignCommands.DESCRIBE });

    expect(Reflect.get(Object(answer), 'remotes')).toEqual({});
    expect(JSON.stringify(answer)).toContain('shell.token');
  });

  test('reads the other remotes when the server allows it', async () => {
    const server = new IPCServer({
      contract: ShellContract,
      describe: { use: true, canFrameSeeRemotes: true },
    });
    const cart = fromContract({ contract: CartContract });
    const shop = frameOf({ contract: ShopContract });

    await mountAll({ server, providers: { cart: cart.provider }, remote: 'cart' });
    await mountAll({ server, providers: { shop: shop.provider }, remote: 'shop' });
    await flush();

    const answer = await shop.seen.channel?.invoke({ command: ForeignCommands.DESCRIBE });

    expect(Object.keys(Reflect.get(Object(answer), 'remotes'))).toEqual(['cart']);
  });
});
