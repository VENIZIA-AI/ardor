import { BillingContract } from '#src/contract';
import { BaseIPCController, controller, ControllerTransports } from '@venizia/ardor';

@controller({ transport: ControllerTransports.IPC, contract: BillingContract })
export class BillingController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: BillingContract.commands.COUNT }).to({
      handler: (context) => {
        return context.json({ count: 2 });
      },
    });
  }

  override bindEvents(): void {}
}
