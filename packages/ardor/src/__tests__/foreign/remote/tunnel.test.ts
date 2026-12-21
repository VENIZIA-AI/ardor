import { DurationUnits } from '@venizia/ignis-helpers/common';
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import {
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCGrantProvider,
  IPCChannel,
  IPCCloseReasons,
  IPCContract,
  IPCErrorCodes,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { ForeignApplication } from '../../../foreign/remote/application/application.ts';
import { ForeignTunnel } from '../../../foreign/remote/tunnel/index.ts';
import { IPCTunnelNames, IPCTunnels } from '../../../foreign/tunnel/index.ts';
import type { IForeignProvider } from '../../../foreign/wire/index.ts';
import { expectIPCError, schemaOf } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';

const count = schemaOf({
  check: (v): v is { count: number } => {
    return typeof Object(v).count === 'number';
  },
});

const InventoryContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'the inventory remote',
    commands: {
      COUNT: {
        command: 'inventory.count',
        description: 'counts',
        scope: { values: ['inventory.read'] },
        response: { schema: count },
      },
    },
    events: {},
  },
});

const grants: IIPCGrantProvider = {
  resolve: () => {
    return ['inventory.read'];
  },
};

const opened: IIPCChannel[] = [];

const servers: IPCServer[] = [];

const providers: Array<{ provider: IForeignProvider; dom: HTMLElement }> = [];

const mount = async (opts: { shell: IPCServer; name: string; provider?: IForeignProvider }) => {
  const { parent, child } = DirectIPCTransport.pair();
  const channel = opts.shell.connect({ remote: opts.name, transport: parent });
  const end = new IPCChannel({ remote: 'host', name: opts.name, transport: child });
  const dom = document.body.appendChild(document.createElement('div'));

  opened.push(end);

  if (opts.provider) {
    opts.shell.register({ channel, description: opts.provider.contract });
    await opts.provider.render({ dom, ipc: end });
    providers.push({ provider: opts.provider, dom });
  }

  return end;
};

const shell = (): IPCServer => {
  const server = new IPCServer({ grants, tunnel: IPCTunnels.with() });

  servers.push(server);

  return server;
};

describe('a remote as the callee of a tunnel', () => {
  beforeAll(() => {
    registerDom({ stylesheetsLoad: true });
  });

  afterAll(async () => {
    await unregisterDom();
  });

  afterEach(async () => {
    for (const { provider, dom } of providers) {
      await provider.destroy({ dom });
    }

    for (const channel of opened) {
      channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
    }

    for (const server of servers) {
      server.close();
    }

    providers.length = 0;
    opened.length = 0;
    servers.length = 0;
    document.body.replaceChildren();
  });

  test('ForeignApplication.from serves the commands tunnel.onOpen handles', async () => {
    const server = shell();
    const provider = ForeignApplication.from({
      name: 'inventory',
      expose: './inventory',
      contract: InventoryContract,
      tunnel: ForeignTunnel.serve({
        onOpen: ({ channel }) => {
          channel.handle({
            command: 'inventory.count',
            scope: { values: ['inventory.read'] },
            handler: () => {
              return { count: 7 };
            },
          });
        },
      }),
      create: (opts) => {
        return {
          mount: () => {
            return Promise.resolve();
          },
          unmount: () => {
            return Promise.resolve();
          },
          ...opts,
        };
      },
    })();

    await mount({ shell: server, name: 'inventory', provider });

    const shop = await mount({ shell: server, name: 'shop' });
    const tunnel = await ForeignTunnel.open({
      channel: shop,
      to: 'inventory',
      contract: InventoryContract,
    });

    const result = await tunnel.invoke({ command: 'inventory.count' });
    expect(result).toEqual({ count: 7 });
  });

  test('ForeignApplication.from with no onOpen opens a tunnel that serves nothing', async () => {
    const server = shell();
    const provider = ForeignApplication.from({
      name: 'inventory',
      expose: './inventory',
      contract: InventoryContract,
      tunnel: ForeignTunnel.serve(),
      create: (opts) => {
        return {
          mount: () => {
            return Promise.resolve();
          },
          unmount: () => {
            return Promise.resolve();
          },
          ...opts,
        };
      },
    })();

    await mount({ shell: server, name: 'inventory', provider });

    const shop = await mount({ shell: server, name: 'shop' });
    const tunnel = await ForeignTunnel.open({
      channel: shop,
      to: 'inventory',
      contract: InventoryContract,
    });

    await expectIPCError({
      task: tunnel.invoke({ command: 'inventory.count' }),
      statusCode: 501,
      code: IPCErrorCodes.COMMAND_UNKNOWN,
    });
  });

  test('ForeignApplication.fromArdor serves the commands of its IPC controllers, each checked by its scope', async () => {
    const server = shell();
    const own = new IPCServer({});

    own.addSource({
      source: {
        events: new Map(),
        commands: new Map([
          [
            'inventory.count',
            {
              command: 'inventory.count',
              scope: { values: ['inventory.read'] },
              handler: () => {
                return { count: 9 };
              },
            },
          ],
        ]),
      },
    });
    servers.push(own);

    const provider = ForeignApplication.fromArdor({
      name: 'inventory',
      expose: './inventory',
      contract: InventoryContract,
      tunnel: ForeignTunnel.serve(),
      createApplication: () => {
        return {
          start: () => {
            return Promise.resolve();
          },
          get: () => {
            return own;
          },
        };
      },
      render: () => {
        return () => {};
      },
    })();

    await mount({ shell: server, name: 'inventory', provider });

    const shop = await mount({ shell: server, name: 'shop' });
    const tunnel = await ForeignTunnel.open({
      channel: shop,
      to: 'inventory',
      contract: InventoryContract,
    });

    const result2 = await tunnel.invoke({ command: 'inventory.count' });
    expect(result2).toEqual({ count: 9 });
  });

  test('a remote given no tunnel option takes none: the callee does not answer the offer', async () => {
    const server = shell();
    const provider = ForeignApplication.from({
      name: 'inventory',
      expose: './inventory',
      contract: InventoryContract,
      create: (opts) => {
        return {
          mount: () => {
            return Promise.resolve();
          },
          unmount: () => {
            return Promise.resolve();
          },
          ...opts,
        };
      },
    })();

    await mount({ shell: server, name: 'inventory', provider });

    const shop = await mount({ shell: server, name: 'shop' });

    await expectIPCError({
      task: ForeignTunnel.open({ channel: shop, to: 'inventory', contract: InventoryContract }),
      statusCode: 403,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });
  });

  test('a tunnel asked for while fromArdor still starts is refused, and served once it has started', async () => {
    const server = shell();
    const own = new IPCServer({});

    let release: () => void = () => {};

    const starting = new Promise<void>((resolve) => {
      release = resolve;
    });

    own.addSource({
      source: {
        events: new Map(),
        commands: new Map([
          [
            'inventory.count',
            {
              command: 'inventory.count',
              scope: { values: ['inventory.read'] },
              handler: () => {
                return { count: 9 };
              },
            },
          ],
        ]),
      },
    });
    servers.push(own);

    const provider = ForeignApplication.fromArdor({
      name: 'inventory',
      expose: './inventory',
      contract: InventoryContract,
      tunnel: ForeignTunnel.serve(),
      createApplication: () => {
        return {
          start: () => {
            return starting;
          },
          get: () => {
            return own;
          },
        };
      },
      render: () => {
        return () => {};
      },
    })();
    const mounting = mount({ shell: server, name: 'inventory', provider });
    const shop = await mount({ shell: server, name: 'shop' });

    await expectIPCError({
      task: ForeignTunnel.open({ channel: shop, to: 'inventory', contract: InventoryContract }),
      statusCode: 403,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });
    release();
    await mounting;

    const tunnel = await ForeignTunnel.open({
      channel: shop,
      to: 'inventory',
      contract: InventoryContract,
    });

    const result3 = await tunnel.invoke({ command: 'inventory.count' });
    expect(result3).toEqual({ count: 9 });
  });

  test('stop clears the timers of the tickets still waiting', async () => {
    const spy = spyOn(globalThis, 'clearTimeout');

    try {
      const { parent, child } = DirectIPCTransport.pair();
      const host = new IPCChannel({ remote: 'inventory', transport: parent });
      const end = new IPCChannel({ remote: 'host', name: 'inventory', transport: child });
      const { port2 } = new MessageChannel();

      opened.push(host, end);

      const stop = ForeignTunnel.serve()({ channel: end, contract: InventoryContract });

      await host.invoke({
        command: IPCTunnelNames.OFFER,
        args: {
          from: 'shop',
          to: 'inventory',
          scope: ['inventory.read'],
          ticket: 't',
          port: port2,
          timeout: { value: 5, unit: DurationUnits.SECOND },
        },
      });

      const before = spy.mock.calls.length;

      stop();
      expect(spy.mock.calls.length).toBeGreaterThan(before);
    } finally {
      spy.mockRestore();
    }
  });

  test('a caller keeps nothing of a shell channel that is gone', async () => {
    const server = shell();

    await mount({
      shell: server,
      name: 'inventory',
      provider: ForeignApplication.from({
        name: 'inventory',
        expose: './inventory',
        contract: InventoryContract,
        tunnel: ForeignTunnel.serve({ onOpen: () => {} }),
        create: (opts) => {
          return {
            mount: () => {
              return Promise.resolve();
            },
            unmount: () => {
              return Promise.resolve();
            },
            ...opts,
          };
        },
      })(),
    });

    const refs: WeakRef<IIPCChannel>[] = [];

    const run = async () => {
      const shop = await mount({ shell: server, name: 'shop' });

      refs.push(new WeakRef(shop));
      await ForeignTunnel.open({ channel: shop, to: 'inventory', contract: InventoryContract });
      shop.close({ reason: IPCCloseReasons.HOST_CLOSED });
    };

    await run();
    opened.length = 0;
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    Bun.gc(true);
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    Bun.gc(true);
    expect(refs[0]?.deref()).toBeUndefined();
  });

  test('a remote that is unmounted no longer takes a tunnel', async () => {
    const server = shell();
    const provider = ForeignApplication.from({
      name: 'inventory',
      expose: './inventory',
      contract: InventoryContract,
      tunnel: ForeignTunnel.serve(),
      create: (opts) => {
        return {
          mount: () => {
            return Promise.resolve();
          },
          unmount: () => {
            return Promise.resolve();
          },
          ...opts,
        };
      },
    })();
    const dom = document.body.appendChild(document.createElement('div'));
    const { parent, child } = DirectIPCTransport.pair();
    const channel = server.connect({ remote: 'inventory', transport: parent });
    const end = new IPCChannel({ remote: 'host', name: 'inventory', transport: child });

    opened.push(end);
    server.register({ channel, description: provider.contract });
    await provider.render({ dom, ipc: end });
    await provider.destroy({ dom });

    const shop = await mount({ shell: server, name: 'shop' });

    await expectIPCError({
      task: ForeignTunnel.open({ channel: shop, to: 'inventory', contract: InventoryContract }),
      statusCode: 403,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });
  });
});
