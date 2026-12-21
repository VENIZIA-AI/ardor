import { DurationUnits } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, test } from 'bun:test';
import {
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCRequest,
  type IIPCServer,
  IPCChannel,
  IPCCloseReasons,
  IPCContract,
  IPCErrorCodes,
  IPCGrantRules,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { ForeignTunnel } from '../../../foreign/remote/tunnel/index.ts';
import { IPCTunnelNames, IPCTunnels } from '../../../foreign/tunnel/index.ts';
import { ForeignCommands } from '../../../foreign/wire/common/constants/index.ts';
import { expectIPCError, flush, schemaOf } from './ipc.helper.ts';

const count = schemaOf({
  check: (v): v is { count: number } => {
    return typeof Object(v).count === 'number';
  },
});

const sku = schemaOf({
  check: (v): v is { sku: string } => {
    return typeof Object(v).sku === 'string';
  },
});

const flag = schemaOf({
  check: (v): v is boolean => {
    return typeof v === 'boolean';
  },
});

const contractOf = <V extends string>(version: V) => {
  return IPCContract.define({
    contract: {
      version,
      description: 'what the inventory remote serves',
      commands: {
        COUNT: {
          command: 'inventory.count',
          description: 'counts a sku',
          scope: { values: ['inventory.read'] },
          request: { args: sku },
          response: { schema: count },
        },
        WRONG: {
          command: 'inventory.wrong',
          description: 'answers what its contract does not say',
          scope: { values: ['inventory.read'] },
          response: { schema: count },
        },
        OPEN: {
          command: 'inventory.open',
          description: 'asks no scope',
          response: { schema: flag },
        },
        LEAVE: {
          command: ForeignCommands.CHECK_LEAVE,
          description: 'a built-in name',
          scope: { values: ['inventory.read'] },
          response: { schema: flag },
        },
      },
      events: {},
    },
  });
};

const InventoryContract = contractOf('3');

const opened: IIPCChannel[] = [];

const servers: IIPCServer[] = [];

const stops: Array<() => void> = [];

const ports: MessagePort[] = [];

const RealMessageChannel = globalThis.MessageChannel;

afterEach(() => {
  for (const stop of stops) {
    stop();
  }

  for (const channel of opened) {
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  for (const server of servers) {
    server.close();
  }

  stops.length = 0;
  opened.length = 0;
  servers.length = 0;
  ports.length = 0;
  globalThis.MessageChannel = RealMessageChannel;
});

interface IMounted {
  end: IIPCChannel;
  seen: IIPCRequest[];
}

interface IMountOptions {
  name: string;
  contract?: typeof InventoryContract;
  isFrame?: boolean;
  accept?: () => boolean;
  serves?: boolean;
}

/** One shell with the tunnel on, and the remotes mounted on it. */
const shell = (opts: { grants?: IPCGrantRules; isOn?: boolean }) => {
  const server = new IPCServer({
    grants: opts.grants,
    tunnel: opts.isOn === false ? undefined : IPCTunnels.with(),
  });

  servers.push(server);

  const mount = (mounting: IMountOptions): IMounted => {
    const { name, contract } = mounting;
    const { parent, child } = DirectIPCTransport.pair();
    const channel = server.connect({ remote: name, transport: parent, isFrame: mounting.isFrame });
    const end = new IPCChannel({ remote: 'host', name, transport: child });
    const seen: IIPCRequest[] = [];

    opened.push(end);

    if (contract) {
      server.register({ channel, description: IPCContract.describe({ contract }) });

      if (mounting.serves !== false) {
        stops.push(
          ForeignTunnel.serve({
            accept: mounting.accept,
            onOpen: ({ channel: tunnel }) => {
              tunnel.handle({
                command: 'inventory.count',
                scope: { values: ['inventory.read'] },
                handler: ({ req }) => {
                  seen.push(req);

                  return { count: String(Object(req.valid('args')).sku).length };
                },
              });
              tunnel.handle({
                command: 'inventory.wrong',
                scope: { values: ['inventory.read'] },
                handler: () => {
                  return { count: 'many' };
                },
              });
              tunnel.handle({
                command: 'inventory.open',
                handler: () => {
                  return true;
                },
              });
            },
          })({ channel: end, contract }),
        );
      }
    }

    return { end, seen };
  };

  return { server, mount };
};

const grants = (...scope: string[]): IPCGrantRules => {
  return new IPCGrantRules({ rules: [{ from: 'shop', to: 'inventory', scope }] });
};

const open = (opts: { shop: IMounted; contract?: ReturnType<typeof contractOf> }) => {
  return ForeignTunnel.open({
    channel: opts.shop.end,
    to: 'inventory',
    contract: opts.contract ?? InventoryContract,
  });
};

const shopOf = (mount: ReturnType<typeof shell>['mount'], isFrame = false): IMounted => {
  return mount({ name: 'shop', isFrame });
};

describe('foreign.tunnel', () => {
  test('two remotes talk through a tunnel; the callee serves a scoped command and sees who called', async () => {
    const { mount } = shell({ grants: grants('inventory.read', 'unused') });
    const inventory = mount({ name: 'inventory', contract: InventoryContract });
    const tunnel = await open({ shop: shopOf(mount) });
    const result = await tunnel.invoke({ command: 'inventory.count', args: { sku: 'abc' } });

    expect(result).toEqual({ count: 3 });
    expect(inventory.seen[0]).toMatchObject({
      from: 'shop',
      to: 'inventory',
      via: 'tunnel',
      scope: ['inventory.read'],
    });
  });

  test('a tunnel refuses a command with no scope, and serves no built-in', async () => {
    const { mount } = shell({ grants: grants('inventory.read') });

    mount({ name: 'inventory', contract: InventoryContract });

    const tunnel = await open({ shop: shopOf(mount) });

    await expectIPCError({
      task: tunnel.invoke({ command: 'inventory.open' }),
      statusCode: 403,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });
    await expectIPCError({
      task: tunnel.invoke({ command: ForeignCommands.CHECK_LEAVE }),
      statusCode: 501,
      code: IPCErrorCodes.COMMAND_UNKNOWN,
    });
  });

  test('a result that breaks the callee contract rejects with 422', async () => {
    const { mount } = shell({ grants: grants('inventory.read') });

    mount({ name: 'inventory', contract: InventoryContract });

    const tunnel = await open({ shop: shopOf(mount) });

    await expectIPCError({
      task: tunnel.invoke({ command: 'inventory.wrong' }),
      statusCode: 422,
      code: IPCErrorCodes.INVALID,
    });
  });

  test('a shell with no tunnel option serves none', async () => {
    const { mount } = shell({ grants: grants('inventory.read'), isOn: false });

    mount({ name: 'inventory', contract: InventoryContract });
    await expectIPCError({
      task: open({ shop: shopOf(mount) }),
      statusCode: 501,
      code: IPCErrorCodes.COMMAND_UNKNOWN,
    });
  });

  test('no grant, or none the callee contract uses, is 403 before any MessageChannel exists', async () => {
    globalThis.MessageChannel = class extends RealMessageChannel {
      constructor() {
        super();
        ports.push(this.port1, this.port2);
      }
    };

    const held = [grants(), grants('unrelated'), undefined];

    for (const rules of held) {
      const { mount } = shell({ grants: rules });

      mount({ name: 'inventory', contract: InventoryContract });
      await expectIPCError({
        task: open({ shop: shopOf(mount) }),
        statusCode: 403,
        code: IPCErrorCodes.COMMAND_FORBIDDEN,
      });
    }

    expect(ports).toHaveLength(0);
  });

  test('a target not mounted, or with no contract, is 404; mounted twice it is 409', async () => {
    const { mount } = shell({ grants: grants('inventory.read') });
    const shop = shopOf(mount);

    await expectIPCError({
      task: open({ shop }),
      statusCode: 404,
      code: IPCErrorCodes.TUNNEL_NOT_FOUND,
    });
    mount({ name: 'inventory' });
    await expectIPCError({
      task: open({ shop }),
      statusCode: 404,
      code: IPCErrorCodes.TUNNEL_NOT_FOUND,
    });
    mount({ name: 'inventory', contract: InventoryContract });
    mount({ name: 'inventory', contract: InventoryContract });
    await expectIPCError({
      task: open({ shop }),
      statusCode: 409,
      code: IPCErrorCodes.TUNNEL_AMBIGUOUS,
    });
  });

  test('a tunnel to the caller itself or to the host is 422', async () => {
    const { mount } = shell({ grants: grants('inventory.read') });
    const shop = shopOf(mount);

    for (const to of ['shop', 'host']) {
      await expectIPCError({
        task: ForeignTunnel.open({ channel: shop.end, to, contract: InventoryContract }),
        statusCode: 422,
        code: IPCErrorCodes.INVALID,
      });
    }
  });

  test('the callee refuses with 403 when accept answers false', async () => {
    const { mount } = shell({ grants: grants('inventory.read') });

    mount({
      name: 'inventory',
      contract: InventoryContract,
      accept: () => {
        return false;
      },
    });
    await expectIPCError({
      task: open({ shop: shopOf(mount) }),
      statusCode: 403,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });
  });

  test('a frame as callee or as caller is refused with 403', async () => {
    const asCallee = shell({ grants: grants('inventory.read') });

    asCallee.mount({ name: 'inventory', contract: InventoryContract, isFrame: true });
    await expectIPCError({
      task: open({ shop: shopOf(asCallee.mount) }),
      statusCode: 403,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });

    const asCaller = shell({ grants: grants('inventory.read') });

    asCaller.mount({ name: 'inventory', contract: InventoryContract });
    await expectIPCError({
      task: open({ shop: shopOf(asCaller.mount, true) }),
      statusCode: 403,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });
  });

  test('a grant taken back refuses the next tunnel at once', async () => {
    const { mount } = shell({ grants: grants('inventory.read') });

    mount({ name: 'inventory', contract: InventoryContract });

    const shop = shopOf(mount);

    await open({ shop });

    const revoked = shell({ grants: grants() });

    revoked.mount({ name: 'inventory', contract: InventoryContract });
    await expectIPCError({
      task: open({ shop: shopOf(revoked.mount) }),
      statusCode: 403,
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
    });
  });

  test('a caller that expects another contract version is refused', async () => {
    const { mount } = shell({ grants: grants('inventory.read') });

    mount({ name: 'inventory', contract: InventoryContract });
    await expectIPCError({
      task: open({ shop: shopOf(mount), contract: contractOf('2') }),
      statusCode: 409,
      code: IPCTunnelNames.FAILED,
    });
  });

  test('when the callee unmounts, the shell tells the caller and its calls get 503', async () => {
    const { mount, server } = shell({ grants: grants('inventory.read') });

    mount({ name: 'inventory', contract: InventoryContract });

    const tunnel = await open({ shop: shopOf(mount) });

    const result2 = await tunnel.invoke({ command: 'inventory.count', args: { sku: 'a' } });
    expect(result2).toEqual({ count: 1 });
    server.disconnect({ remote: 'inventory' });
    await flush();
    await flush();
    await expectIPCError({
      task: tunnel.invoke({ command: 'inventory.count', args: { sku: 'a' } }),
      statusCode: 503,
      code: IPCErrorCodes.CHANNEL_CLOSED,
    });
  });

  test('when the caller unmounts, the callee end of the tunnel closes', async () => {
    const { mount, server } = shell({ grants: grants('inventory.read') });
    const inventory = mount({ name: 'inventory', contract: InventoryContract });
    const shop = shopOf(mount);

    await open({ shop });
    server.disconnect({ remote: 'shop' });
    await flush();
    await flush();
    expect(inventory.seen).toHaveLength(0);
  });
});

describe('the callee end of a tunnel', () => {
  const offer = async (opts: { timeout: number }) => {
    const { parent, child } = DirectIPCTransport.pair();
    const host = new IPCChannel({ remote: 'inventory', transport: parent });
    const end = new IPCChannel({ remote: 'host', name: 'inventory', transport: child });
    const { port1, port2 } = new MessageChannel();

    opened.push(host, end);
    stops.push(ForeignTunnel.serve()({ channel: end, contract: InventoryContract }));
    await host.invoke({
      command: IPCTunnelNames.OFFER,
      args: {
        from: 'shop',
        to: 'inventory',
        scope: ['inventory.read'],
        ticket: 't1',
        port: port2,
        timeout: { value: opts.timeout, unit: DurationUnits.MILLISECOND },
      },
    });

    return port1;
  };

  const hello = (opts: { port: MessagePort; from?: string; ticket?: string; version?: string }) => {
    return new Promise<unknown>((resolve) => {
      const timer = setTimeout(() => {
        resolve(undefined);
      }, 60);

      opts.port.onmessage = (event: MessageEvent) => {
        clearTimeout(timer);
        resolve(Object(event.data).type);
      };

      opts.port.postMessage({
        type: IPCTunnelNames.HELLO,
        ticket: opts.ticket ?? 't1',
        from: opts.from ?? 'shop',
        contractVersion: opts.version ?? '3',
      });
    });
  };

  test('answers READY to a valid HELLO', async () => {
    const result2 = await offer({ timeout: 1000 });
    const result = await hello({ port: result2 });
    expect(result).toBe(IPCTunnelNames.READY);
  });

  test('a HELLO with the wrong ticket, sender or version is DENIED', async () => {
    const result4 = await offer({ timeout: 1000 });
    const result3 = await hello({ port: result4, ticket: 'x' });
    expect(result3).toBe(IPCTunnelNames.DENIED);
    const result6 = await offer({ timeout: 1000 });
    const result5 = await hello({ port: result6, from: 'thief' });
    expect(result5).toBe(IPCTunnelNames.DENIED);
    const result8 = await offer({ timeout: 1000 });
    const result7 = await hello({ port: result8, version: '2' });
    expect(result7).toBe(IPCTunnelNames.DENIED);
  });

  test('a HELLO after the ticket expired gets no answer', async () => {
    const port = await offer({ timeout: 5 });

    await new Promise((resolve) => {
      setTimeout(resolve, 25);
    });
    const result9 = await hello({ port });
    expect(result9).toBeUndefined();
  });
});
