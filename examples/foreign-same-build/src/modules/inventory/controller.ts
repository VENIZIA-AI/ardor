import { InventoryContract } from '#src/contract';
import { BaseIPCController, controller, ControllerTransports } from '@venizia/ardor';

@controller({ transport: ControllerTransports.IPC, contract: InventoryContract })
export class InventoryController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: InventoryContract.commands.COUNT }).to({
      handler: (context) => {
        return context.json({ count: 3 });
      },
    });
  }

  override bindEvents(): void {}
}
