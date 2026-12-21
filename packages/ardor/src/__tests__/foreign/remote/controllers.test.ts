import 'reflect-metadata';

import {
  AbstractArdorApplication,
  CoreBindings,
  type IApplicationInfo,
} from '@venizia/ardor-kernel';
import type { TClass } from '@venizia/ignis-helpers/common';
import { controller, ControllerTransports } from '@venizia/ignis-kernel/metadata';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { BaseIPCController, IPCComponent } from '../../../foreign/controller/index.ts';
import { ForeignMount, type IForeignMounted } from '../../../foreign/host/mount/mount.ts';
import {
  DirectIPCTransport,
  type IIPCChannel,
  type IIPCCommandContext,
  IPCChannel,
  IPCCloseReasons,
  IPCContract,
  IPCServer,
} from '../../../foreign/ipc/index.ts';
import { ForeignApplication } from '../../../foreign/remote/index.ts';
import { received, TokenController } from '../controller/controller.fixture.ts';
import { TestCommands, TestContract } from '../ipc/ipc.fixture.ts';
import { expectIPCError, flush, schemaOf } from '../ipc/ipc.helper.ts';
import { registerDom, unregisterDom } from '../support/dom.helper.ts';
import { makeRemotes } from '../support/mount.helper.ts';

const isBoolean = (value: unknown): value is boolean => {
  return typeof value === 'boolean';
};

const OtherOnlyContract = IPCContract.define({
  contract: {
    version: '1',
    description: 'A contract whose command only another remote may call.',
    commands: {
      OTHER_ONLY: {
        command: 'test.other_only',
        description: 'Only the remote named other may call it.',
        response: { schema: schemaOf({ check: isBoolean }) },
        scope: { values: ['other.only'] },
      },
    },
    events: {},
  },
});

@controller({ transport: ControllerTransports.IPC, contract: OtherOnlyContract })
class OtherOnlyController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: OtherOnlyContract.commands.OTHER_ONLY }).to({
      handler: () => {
        return true;
      },
    });
  }

  override bindEvents(): void {}
}

/** A remote ARDOR application wired by hand: `start()` registers only the controllers it is given. */
class RemoteApplication extends AbstractArdorApplication {
  private readonly targets: Array<TClass<unknown>>;

  constructor(opts: { controllers: Array<TClass<unknown>> }) {
    super();
    this.targets = opts.controllers;
  }

  getAppInfo(): IApplicationInfo {
    return { name: 'inventory', version: '1.0.0', description: 'remote with IPC controllers' };
  }

  bindContext(): void {}

  override async start(): Promise<void> {
    this.bind({ key: CoreBindings.APPLICATION_INSTANCE }).toValue(this);

    for (const target of this.targets) {
      this.controller(target);
    }

    this.component(IPCComponent);
    await this.registerComponents();
  }
}

const mounted: IForeignMounted[] = [];

/** Mounts a fromArdor remote into a host server and answers the host's end of the channel. */
const mountRemote = async (opts: { controllers: Array<TClass<unknown>> }): Promise<IIPCChannel> => {
  const provider = ForeignApplication.fromArdor({
    name: 'inventory',
    expose: './application',
    createApplication: () => {
      return new RemoteApplication({ controllers: opts.controllers });
    },
    render: () => {
      return () => {};
    },
  });
  const server = new IPCServer();
  const remotes = makeRemotes({ providers: { inventory: provider() } });
  const container = document.body.appendChild(document.createElement('div'));

  const result = await ForeignMount.mount({
    remotes,
    remote: 'inventory',
    container,
    basePath: '/',
    ipc: server,
  });
  mounted.push(result);

  const [parent] = server.channels;

  if (!parent) {
    throw new Error('the host opened no channel');
  }

  return parent;
};

beforeAll(() => {
  registerDom({ stylesheetsLoad: true });
});

afterAll(async () => {
  await unregisterDom();
});

afterEach(async () => {
  for (const mount of mounted) {
    await mount.destroy();
  }

  mounted.length = 0;
  received.length = 0;
  document.body.replaceChildren();
});

describe('the IPC controllers of an ARDOR remote', () => {
  test('a remote controller answers a host invoke, seeing the host as its remote', async () => {
    const parent = await mountRemote({ controllers: [TokenController] });

    const result = await parent.invoke({
      command: TestCommands.GET_TOKEN,
      args: { scope: 'write' },
    });

    expect(result).toEqual({ token: 'host:write' });
  });

  test('bad args answer 422 ipc.invalid on the remote side, as on the host', async () => {
    const parent = await mountRemote({ controllers: [TokenController] });

    await expectIPCError({
      task: parent.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 1 } }),
      statusCode: 422,
      code: 'ipc.invalid',
    });
  });

  test('a remote event handler receives a host broadcast', async () => {
    const parent = await mountRemote({ controllers: [TokenController] });

    parent.emit({ configs: TestContract.events.THEME_CHANGED, data: { mode: 'dark' } });
    await flush();

    expect(received).toEqual(['host', 'dark']);
  });

  test('a scoped command answers 403 to the host: a remote end grants nothing', async () => {
    const parent = await mountRemote({ controllers: [OtherOnlyController] });

    await expectIPCError({
      task: parent.invoke({ command: OtherOnlyContract.commands.OTHER_ONLY.command }),
      statusCode: 403,
      code: 'ipc.command_forbidden',
    });
  });

  test('a command no remote controller binds answers 501', async () => {
    const parent = await mountRemote({ controllers: [TokenController] });

    await expectIPCError({
      task: parent.invoke({ command: TestCommands.NEVER }),
      statusCode: 501,
      code: 'ipc.command_unknown',
    });
  });
});

describe('a remote that serves with ipc.handle', () => {
  test('a schema smuggled into handle options validates nothing', async () => {
    const { parent, child } = DirectIPCTransport.pair();
    const hostEnd = new IPCChannel({ remote: 'inventory', transport: parent });
    const remoteEnd = new IPCChannel({ remote: 'host', transport: child });
    const options = {
      command: TestCommands.GET_TOKEN,
      schema: TestContract.commands.GET_TOKEN,
      handler: ({ req }: IIPCCommandContext) => {
        const args = req.valid('args');

        return args;
      },
    };

    remoteEnd.handle(options);

    const result = await hostEnd.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 1 } });

    expect(result).toEqual({ scope: 1 });

    hostEnd.close({ reason: IPCCloseReasons.HOST_CLOSED });
  });

  test('a handler without a schema gets the args as sent, unvalidated', async () => {
    const { parent, child } = DirectIPCTransport.pair();
    const hostEnd = new IPCChannel({ remote: 'inventory', transport: parent, isValidating: true });
    const remoteEnd = new IPCChannel({ remote: 'host', transport: child });

    remoteEnd.handle({
      command: TestCommands.GET_TOKEN,
      handler: ({ req }) => {
        const args = req.valid('args');

        return args;
      },
    });

    const result = await hostEnd.invoke({ command: TestCommands.GET_TOKEN, args: { scope: 1 } });

    expect(result).toEqual({ scope: 1 });

    hostEnd.close({ reason: IPCCloseReasons.HOST_CLOSED });
  });
});
