import { BaseIPCController, controller, ControllerTransports } from '@venizia/ardor';

import { ShellContract } from '#src/contract';

@controller({ transport: ControllerTransports.IPC, contract: ShellContract })
export class ShellController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: ShellContract.commands.GET_AUTH_TOKEN }).to({
      handler: ({ remote }) => {
        return { token: `demo-token-for-${remote}` };
      },
    });
  }

  override bindEvents(): void {}
}
