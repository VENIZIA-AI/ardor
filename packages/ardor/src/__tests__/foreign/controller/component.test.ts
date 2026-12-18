import 'reflect-metadata';

import { afterEach, describe, expect, mock, test } from 'bun:test';

import {
  AbstractArdorApplication,
  CoreBindings,
  type IApplicationInfo,
} from '@venizia/ardor-kernel';
import type { TClass } from '@venizia/ignis-helpers/common';
import {
  ControllerTransports,
  controller,
  type IArtifactMetadata,
  MetadataRegistry,
} from '@venizia/ignis-kernel/metadata';

import {
  DirectIPCCarrier,
  type IIPCChannel,
  type IIPCServer,
  IPCChannel,
  IPCCloseReasons,
} from '../../../foreign/ipc/index.ts';
import {
  type IIPCComponentOptions,
  IPCBindingKeys,
  IPCComponent,
  IPCControllerErrorCodes,
} from '../../../foreign/controller/index.ts';
import {
  GuardedContract,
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

/** Started for real: discovery binds the controllers and `start()` runs the component. */
class StartedApplication extends AbstractArdorApplication {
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
  /** Bound under `IPCBindingKeys.OPTIONS`; the component gets no options at registration. */
  options?: IIPCComponentOptions;
}): Promise<IIPCServer> => {
  const application = new TestApplication();

  application.bind({ key: CoreBindings.APPLICATION_INSTANCE }).toValue(application);

  if (opts.options) {
    application.bind({ key: IPCBindingKeys.OPTIONS }).toValue(opts.options);
  }

  for (const target of opts.controllers) {
    application.controller(target);
  }

  application.component(IPCComponent);
  await application.registerComponents();

  const server = application.get({ key: IPCBindingKeys.SERVER });

  servers.push(server);

  return server;
};

const connect = (opts: { server: IIPCServer; remote: string }): IIPCChannel => {
  const { parent, child } = DirectIPCCarrier.pair();
  const channel = new IPCChannel({ remote: 'host', carrier: child });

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
  test('the component reads its options from IPCBindingKeys.OPTIONS when none were passed', async () => {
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
  const { artifacts } = MetadataRegistry.getInstance();
  let saved: Array<{ target: object; metadata: IArtifactMetadata }> = [];

  /** Leaves only `targets` discoverable, so the controllers other suites decorate stay out of this start. */
  const discoverOnly = (opts: { targets: object[] }): void => {
    saved = artifacts.list().flatMap((target) => {
      const metadata = artifacts.get({ target });

      return metadata ? [{ target, metadata }] : [];
    });
    artifacts.reset();

    for (const entry of saved) {
      if (opts.targets.includes(entry.target)) {
        artifacts.register(entry);
      }
    }
  };

  afterEach(() => {
    artifacts.reset();

    for (const entry of saved) {
      artifacts.register(entry);
    }

    saved = [];
  });

  test('start() serves a controller bound with bindRoute through the server under IPCBindingKeys.SERVER', async () => {
    discoverOnly({ targets: [TokenController] });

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
