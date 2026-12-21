import { ShellContract } from '#src/contract';
import { currentMerchant, router } from '#src/shell/router';
import { BaseIPCController, controller, ControllerTransports } from '@venizia/ardor';

@controller({ transport: ControllerTransports.IPC, contract: ShellContract })
export class ShellController extends BaseIPCController {
  override bindRoutes(): void {
    // The shell owns the address bar, so a module asks it to open a screen instead of writing the hash itself.
    this.bindRoute({ configs: ShellContract.commands.NAVIGATE }).to({
      handler: async (context) => {
        const { module, path } = context.req.valid('args');

        await router.navigate(`/merchant/${currentMerchant()}/${module}${path}`);

        return context.json({ isOpened: true });
      },
    });
  }

  override bindEvents(): void {}
}
