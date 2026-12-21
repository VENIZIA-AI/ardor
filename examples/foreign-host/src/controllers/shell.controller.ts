import { ShellContract } from '#src/contract';
import { BaseIPCController, controller, ControllerTransports } from '@venizia/ardor';

@controller({ transport: ControllerTransports.IPC, contract: ShellContract })
export class ShellController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: ShellContract.commands.GET_AUTH_TOKEN }).to({
      handler: ({ req }) => {
        const remote = req.from;

        return { token: `demo-token-for-${remote}` };
      },
    });
  }

  override bindEvents(): void {}
}
