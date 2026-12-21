import { BaseIPCController, controller, ControllerTransports } from '@venizia/ardor';
import { InventoryContract } from 'foreign-host/contract';

const STOCK: Record<string, number> = { 'A-100': 3, 'B-200': 12 };

/** Serves the host's calls: the channel checks the args against the contract and answers 422 `ipc.invalid` when they do not match. */
@controller({ transport: ControllerTransports.IPC, contract: InventoryContract })
export class InventoryController extends BaseIPCController {
  override bindRoutes(): void {
    this.bindRoute({ configs: InventoryContract.commands.COUNT_ITEMS }).to({
      handler: ({ req }) => {
        const args = req.valid('args');

        return { sku: args.sku, count: STOCK[args.sku] ?? 0 };
      },
    });
    // Served on a tunnel only: a remote that holds `inventory.read` here asks for it.
    this.bindRoute({ configs: InventoryContract.commands.PEEK_STOCK }).to({
      handler: () => {
        return { level: STOCK['A-100'] ?? 0 };
      },
    });
  }

  override bindEvents(): void {}
}
