import { ControllerTransports, controller } from '@venizia/ignis-kernel/metadata';

import { BaseIPCController, IPCContracts } from '../../ipc';
import { TestContract } from './ipc.fixture';
import { schemaOf } from './ipc.helper';

const isBoolean = (value: unknown): value is boolean => {
  return typeof value === 'boolean';
};

/** A contract whose only command may be called by `billing` alone. */
export const GuardedContract = IPCContracts.define({
  version: '1',
  commands: {
    SECRET: {
      command: 'guarded.secret',
      authorize: { remotes: ['billing'] },
      response: { schema: schemaOf({ check: isBoolean }) },
    },
  },
  events: {},
});

/** What the event handlers of the fixtures saw: the remote, then the data. */
export const received: unknown[] = [];

@controller({ transport: ControllerTransports.IPC, contract: TestContract })
export class TokenController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: TestContract.commands.GET_TOKEN }).to({
      handler: ({ remote, args }) => {
        return { token: `${remote}:${args.scope}` };
      },
    });
  }

  override bindEvents(): void {
    this.bindEvent({ configs: TestContract.events.THEME_CHANGED }).to({
      handler: ({ remote, data }) => {
        received.push(remote, data.mode);
      },
    });
  }
}

@controller({ transport: ControllerTransports.IPC, contract: TestContract })
export class PingController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: TestContract.commands.PING }).to({
      handler: () => {
        return true;
      },
    });
  }

  override bindEvents(): void {}
}

@controller({ transport: ControllerTransports.IPC, contract: GuardedContract })
export class GuardedController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: GuardedContract.commands.SECRET }).to({
      handler: () => {
        return true;
      },
    });
  }

  override bindEvents(): void {}
}

@controller({ transport: ControllerTransports.IPC, contract: TestContract })
export class DuplicateController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: TestContract.commands.PING }).to({
      handler: () => {
        return true;
      },
    });
    this.bindRoute({ configs: TestContract.commands.PING }).to({
      handler: () => {
        return false;
      },
    });
  }

  override bindEvents(): void {}
}

/** A REST controller: the component must neither resolve nor bind it. */
@controller({ path: '/rest' })
export class RestStubController {
  static created = 0;

  constructor() {
    RestStubController.created += 1;
  }
}
