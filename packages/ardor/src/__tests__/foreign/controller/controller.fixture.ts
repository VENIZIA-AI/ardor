import { controller, ControllerTransports } from '@venizia/ignis-kernel/metadata';
import { BaseIPCController } from '../../../foreign/controller/index.ts';
import { GuardedContract, TestContract } from '../ipc/ipc.fixture.ts';

/** What the event handlers of the fixtures saw: the remote, then the data. */
export const received: unknown[] = [];

@controller({ transport: ControllerTransports.IPC, contract: TestContract })
export class TokenController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: TestContract.commands.GET_TOKEN }).to({
      handler: ({ req }) => {
        const remote = req.from;
        const args = req.valid('args');

        return { token: `${remote}:${args.scope}` };
      },
    });
  }

  override bindEvents(): void {
    this.bindEvent({ configs: TestContract.events.THEME_CHANGED }).to({
      handler: ({ req }) => {
        const remote = req.from;
        const data = req.valid('data');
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

/** Binds PING twice; undecorated, so no application discovers it. */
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
