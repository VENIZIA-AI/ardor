import 'reflect-metadata';

import {
  AbstractArdorApplication,
  CoreBindings,
  type IApplicationInfo,
  type TArtifactIndexInput,
} from '@venizia/ardor-kernel';
import type { TClass } from '@venizia/ignis-helpers/common';
import { controller, ControllerTransports, MetadataRegistry } from '@venizia/ignis-kernel/metadata';
import { afterEach, describe, expect, mock, test } from 'bun:test';
import {
  type IIPCComponentOptions,
  IPCBindingKeys,
  IPCComponent,
  IPCControllerErrorCodes,
} from '../../../foreign/controller/index.ts';
import {
  BaseIPCGrantProvider,
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCServer,
  IPCChannel,
  IPCCloseReasons,
  IPCContract,
  IPCErrorCodes,
} from '../../../foreign/ipc/index.ts';
import { IPCTunnelNames, IPCTunnels } from '../../../foreign/tunnel/index.ts';
import { ForeignCommands } from '../../../foreign/wire/index.ts';
import {
  GuardedContract,
  GuardedGrants,
  LooseThemeChanged,
  TestCommands,
  TestContract,
} from '../ipc/ipc.fixture.ts';
import { expectIPCError, flush, rejectionOf } from '../ipc/ipc.helper.ts';
import {
  GuardedController,
  PingController,
  received,
  RestStubController,
  TokenController,
} from './controller.fixture.ts';

/** Wires by hand, without `start()`: no discovery, only the controllers a test names. */
class TestApplication extends AbstractArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'ipc-test', version: '1.0.0', description: 'IPC component wiring' };
  }

  bindContext(): void {}
}

/** Started for real: it lists the controller and `start()` runs the component. */
class StartedApplication extends AbstractArdorApplication {
  override artifacts(): TArtifactIndexInput {
    return { controllers: [TokenController] };
  }

  getAppInfo(): IApplicationInfo {
    return { name: 'ipc-started', version: '1.0.0', description: 'IPC component on start' };
  }

  bindContext(): void {
    this.component(IPCComponent);
  }
}

const channels: IIPCChannel[] = [];

const servers: IIPCServer[] = [];

const boot = async (opts: {
  controllers: Array<TClass<unknown>>;
  /** Handed to `component()` at registration. */
  options?: IIPCComponentOptions;
}): Promise<IIPCServer> => {
  const application = new TestApplication();

  application.bind({ key: CoreBindings.APPLICATION_INSTANCE }).toValue(application);

  for (const target of opts.controllers) {
    application.controller(target);
  }

  application.component(IPCComponent, { options: opts.options });
  await application.registerComponents();

  const server = application.get({ key: IPCBindingKeys.SERVER });

  servers.push(server);

  return server;
};

const connect = (opts: { server: IIPCServer; remote: string }): IIPCChannel => {
  const { parent, child } = DirectIPCTransport.pair();
  const channel = new IPCChannel({ remote: 'host', transport: child });

  opts.server.connect({ remote: opts.remote, transport: parent });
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

    remote.emit({ configs: TestContract.events.THEME_CHANGED, data: { mode: 'light' } });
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

  test('the scope of a command serves a granted remote and forbids another with 403', async () => {
    const server = await boot({
      controllers: [GuardedController],
      options: { grants: GuardedGrants },
    });
    const allowed = connect({ server, remote: 'billing' });
    const refused = connect({ server, remote: 'reports' });

    const result2 = await allowed.invoke({ command: GuardedContract.commands.SECRET.command });
    expect(result2).toBe(true);

    await expectIPCError({
      task: refused.invoke({ command: GuardedContract.commands.SECRET.command }),
      statusCode: 403,
      code: 'ipc.command_forbidden',
    });
  });

  test('a BaseIPCGrantProvider class is built by the container and decides the grants', async () => {
    class BillingGrants extends BaseIPCGrantProvider {
      resolve(opts: { from: string }): readonly string[] {
        return opts.from === 'billing' ? ['secret.read'] : [];
      }
    }

    const server = await boot({
      controllers: [GuardedController],
      options: { grants: BillingGrants },
    });
    const allowed = connect({ server, remote: 'billing' });
    const refused = connect({ server, remote: 'reports' });
    const command = GuardedContract.commands.SECRET.command;

    const result3 = await allowed.invoke({ command });
    expect(result3).toBe(true);
    await expectIPCError({
      task: refused.invoke({ command }),
      statusCode: 403,
      code: 'ipc.command_forbidden',
    });
  });

  test('the tunnel option turns foreign.tunnel on; without it the command is unknown', async () => {
    const on = await boot({
      controllers: [TokenController],
      options: { tunnel: IPCTunnels.with() },
    });
    const off = await boot({ controllers: [TokenController] });

    await expectIPCError({
      task: connect({ server: on, remote: 'billing' }).invoke({
        command: IPCTunnelNames.TUNNEL,
        args: { to: 'reports' },
      }),
      statusCode: 404,
      code: IPCErrorCodes.TUNNEL_NOT_FOUND,
    });
    await expectIPCError({
      task: connect({ server: off, remote: 'billing' }).invoke({
        command: IPCTunnelNames.TUNNEL,
        args: { to: 'reports' },
      }),
      statusCode: 501,
      code: 'ipc.command_unknown',
    });
  });

  test('an event whose data breaks the controller contract never reaches the handler', async () => {
    const server = await boot({ controllers: [TokenController] });
    const remote = connect({ server, remote: 'billing' });

    remote.emit({ configs: LooseThemeChanged, data: { mode: 1 } });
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

describe('IPCComponent options and invalid controllers', () => {
  test('the component hands its options to the server', async () => {
    const onError = mock(() => {});
    const server = await boot({ controllers: [TokenController], options: { onError } });
    const remote = connect({ server, remote: 'billing' });

    remote.emit({ configs: LooseThemeChanged, data: { mode: 1 } });
    await flush();

    expect(received).toEqual([]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]).toMatchObject([
      { remote: 'billing', event: LooseThemeChanged.event },
    ]);
  });

  test('the component hands its contract to the server, which describes it and serves it to a remote', async () => {
    const server = await boot({
      controllers: [TokenController],
      options: { contract: TestContract },
    });
    const remote = connect({ server, remote: 'billing' });
    const answer = await remote.invoke({ command: ForeignCommands.DESCRIBE });

    expect(server.describe().host).toEqual(IPCContract.describe({ contract: TestContract }));
    expect(Reflect.get(Object(answer), 'host')).toMatchObject({ version: '1' });
  });

  test('describe: { use: false } turns foreign.describe off', async () => {
    const server = await boot({
      controllers: [TokenController],
      options: { contract: TestContract, describe: { use: false } },
    });
    const remote = connect({ server, remote: 'billing' });

    await expectIPCError({
      task: Promise.resolve(remote.invoke({ command: ForeignCommands.DESCRIBE })),
      statusCode: 501,
      code: 'ipc.command_unknown',
    });
  });

  test('a controller that names the IPC transport but does not extend BaseIPCController throws 500', async () => {
    const { artifacts } = MetadataRegistry.getInstance();
    const saved = artifacts.list().flatMap((target) => {
      const metadata = artifacts.get({ target });

      return metadata ? [{ target, metadata }] : [];
    });

    try {
      @controller({ transport: ControllerTransports.IPC, contract: TestContract })
      class PlainController {}

      const application = new TestApplication();

      application.bind({ key: CoreBindings.APPLICATION_INSTANCE }).toValue(application);
      application.controller(PlainController);
      application.component(IPCComponent);

      const error = await rejectionOf({ task: application.registerComponents() });

      expect(error).toMatchObject({
        statusCode: 500,
        normalized: { code: IPCControllerErrorCodes.CONTROLLER_INVALID },
      });
    } finally {
      artifacts.reset();

      for (const entry of saved) {
        artifacts.register(entry);
      }
    }
  });
});

describe('IPCComponent on a started ARDOR application', () => {
  test('start() serves a controller bound with bindRoute through the server under IPCBindingKeys.SERVER', async () => {
    const application = new StartedApplication();

    await application.start();

    const server = application.get({ key: IPCBindingKeys.SERVER });

    servers.push(server);

    const remote = connect({ server, remote: 'billing' });
    const result = await remote.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'read' },
    });

    expect(result).toEqual({ token: 'billing:read' });
    expect(application.get({ key: CoreBindings.APPLICATION_INSTANCE })).toBe(application);
  });
});
