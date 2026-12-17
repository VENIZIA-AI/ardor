import { afterEach, describe, expect, test } from 'bun:test';

import type { TClass } from '@venizia/ignis-helpers/common';
import { ArtifactApplication } from '@venizia/ignis-kernel/application';

import {
  DirectIPCCarrier,
  IPCBindingKeys,
  IPCChannel,
  IPCChannelSides,
  IPCCloseReasons,
  IPCComponent,
  type IPCServer,
} from '../../ipc';
import { TestCommands, TestEvents } from './ipc.fixture';
import {
  GuardedContract,
  GuardedController,
  PingController,
  received,
  RestStubController,
  TokenController,
} from './ipc-controller.fixture';
import { expectIPCError, flush } from './ipc.helper';

class TestApplication extends ArtifactApplication {
  constructor() {
    super({ scope: TestApplication.name });
  }
}

const channels: IPCChannel[] = [];
const servers: IPCServer[] = [];

const boot = async (opts: { controllers: Array<TClass<unknown>> }): Promise<IPCServer> => {
  const application = new TestApplication();

  application.bind({ key: IPCBindingKeys.APPLICATION_INSTANCE }).toValue(application);

  for (const controller of opts.controllers) {
    application.controller(controller);
  }

  application.component(IPCComponent);
  await application.registerComponents();

  const server = application.get({ key: IPCBindingKeys.SERVER });

  servers.push(server);

  return server;
};

const connect = (opts: { server: IPCServer; remote: string }): IPCChannel => {
  const { parent, child } = DirectIPCCarrier.pair();
  const channel = new IPCChannel({
    remote: 'host',
    side: IPCChannelSides.CHILD,
    carrier: child,
  });

  opts.server.connect({ remote: opts.remote, carrier: parent });
  channels.push(channel);

  return channel;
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
  RestStubController.created = 0;
});

describe('IPCComponent', () => {
  test('serves an IPC controller of the application through the server it binds', async () => {
    const server = await boot({ controllers: [TokenController] });
    const remote = connect({ server, remote: 'billing' });

    const result = await remote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'write' },
    });

    remote.emit({ event: TestEvents.THEME_CHANGED, data: { mode: 'light' } });
    await flush();

    expect(result).toEqual({ token: 'billing:write' });
    expect(received).toEqual(['billing', 'light']);
  });

  test('two controllers are two sources of one server', async () => {
    const server = await boot({ controllers: [TokenController, PingController] });
    const remote = connect({ server, remote: 'billing' });

    const token = await remote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'read' },
    });
    const ping = await remote.invoke({ command: TestCommands.PING });

    expect(token).toEqual({ token: 'billing:read' });
    expect(ping).toBe(true);
  });

  test('a REST controller is skipped and never resolved', async () => {
    const server = await boot({ controllers: [RestStubController, PingController] });
    const remote = connect({ server, remote: 'billing' });

    const ping = await remote.invoke({ command: TestCommands.PING });

    expect(ping).toBe(true);
    expect(RestStubController.created).toBe(0);
  });

  test('a command no controller binds answers 501', async () => {
    const server = await boot({ controllers: [PingController] });
    const remote = connect({ server, remote: 'billing' });

    await expectIPCError({
      task: remote.invoke({ command: TestCommands.NEVER }),
      statusCode: 501,
      code: 'ipc.command_unknown',
    });
  });

  test('the authorize of a command forbids another remote with 403', async () => {
    const server = await boot({ controllers: [GuardedController] });
    const refused = connect({ server, remote: 'reports' });

    await expectIPCError({
      task: refused.invoke({ command: GuardedContract.commands.SECRET.command }),
      statusCode: 403,
      code: 'ipc.command_forbidden',
    });
  });

  test('an event whose data breaks the controller contract never reaches the handler', async () => {
    const server = await boot({ controllers: [TokenController] });
    const remote = connect({ server, remote: 'billing' });

    remote.emit({ event: TestEvents.THEME_CHANGED, data: { mode: 1 } });
    await flush();

    expect(received).toEqual([]);
  });

  test('bad args to a controller command answer 422 and the handler is not called', async () => {
    const server = await boot({ controllers: [TokenController] });
    const remote = connect({ server, remote: 'billing' });

    await expectIPCError({
      task: remote.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 1 } }),
      statusCode: 422,
      code: 'ipc.invalid',
    });
  });
});
