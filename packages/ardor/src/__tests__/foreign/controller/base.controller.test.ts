import { afterEach, describe, expect, test } from 'bun:test';
import {
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCServer,
  IPCChannel,
  IPCCloseReasons,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { GuardedContract, GuardedGrants, TestCommands, TestContract } from '../ipc/ipc.fixture.ts';
import { expectIPCError, flush } from '../ipc/ipc.helper.ts';
import {
  DuplicateController,
  GuardedController,
  received,
  TokenController,
} from './controller.fixture.ts';

const channels: IIPCChannel[] = [];

const servers: IIPCServer[] = [];

const connect = (opts: { server: IIPCServer; remote: string }): IIPCChannel => {
  const { parent, child } = DirectIPCTransport.pair();
  const channel = new IPCChannel({ remote: 'host', transport: child });

  opts.server.connect({ remote: opts.remote, transport: parent });
  channels.push(channel);

  return channel;
};

const serve = (opts: { controllers: Array<TokenController | GuardedController> }): IIPCServer => {
  const server = new IPCServer({ sources: opts.controllers, grants: GuardedGrants });

  for (const controller of opts.controllers) {
    controller.binding();
  }

  servers.push(server);

  return server;
};

afterEach(() => {
  for (const server of servers) {
    server.close();
  }

  for (const channel of channels) {
    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  servers.length = 0;
  channels.length = 0;
  received.length = 0;
});

describe('BaseIPCController', () => {
  test('a command handler gets the remote and the typed args, and its return is the result', async () => {
    const server = serve({ controllers: [new TokenController()] });
    const remote = connect({ server, remote: 'billing' });

    const result = await remote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'read' },
    });

    expect(result).toEqual({ token: 'billing:read' });
  });

  test('an event reaches the handler with the name of the remote', async () => {
    const server = serve({ controllers: [new TokenController()] });
    const remote = connect({ server, remote: 'billing' });

    remote.emit({ configs: TestContract.events.THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(received).toEqual(['billing', 'dark']);
  });

  test('a command no controller binds answers 501', async () => {
    const server = serve({ controllers: [new TokenController()] });
    const remote = connect({ server, remote: 'billing' });

    await expectIPCError({
      task: remote.invoke({ command: TestCommands.NEVER }),
      statusCode: 501,
      code: 'ipc.command_unknown',
    });
  });

  test('a scoped command serves a granted remote and forbids another with 403', async () => {
    const server = serve({ controllers: [new GuardedController()] });
    const allowed = connect({ server, remote: 'billing' });
    const refused = connect({ server, remote: 'reports' });
    const command = GuardedContract.commands.SECRET.command;

    const result = await allowed.invoke({ command });

    expect(result).toBe(true);
    await expectIPCError({
      task: refused.invoke({ command }),
      statusCode: 403,
      code: 'ipc.command_forbidden',
    });
  });

  test('binds the same command twice: binding() throws 500 ipc.command_duplicate', () => {
    const controller = new DuplicateController();
    let thrown: unknown;

    try {
      controller.binding();
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toMatchObject({
      statusCode: 500,
      normalized: { code: 'ipc.command_duplicate' },
    });
    expect(thrown instanceof Error ? thrown.message : '').toContain('bound twice');
  });
});
