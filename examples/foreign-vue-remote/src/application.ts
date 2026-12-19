import { AbstractForeignApplication, type IForeignDoMountOptions } from '@venizia/ardor/remote';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { InventoryCommands, InventoryContract, isCountArgs } from 'foreign-host/contract';
import { type App, createApp } from 'vue';

import Stock from '#src/stock.vue';

const STOCK: Record<string, number> = { 'A-100': 8, 'V-200': 21 };

/** A remote written by hand: `mount` and `unmount` are the two framework calls, and the channel is plain. */
export class StockApplication extends AbstractForeignApplication {
  private app: App | undefined;

  protected doMount(opts: IForeignDoMountOptions): Promise<void> {
    opts.ipc?.bind({
      command: InventoryCommands.COUNT_ITEMS,
      schema: InventoryContract.commands.COUNT_ITEMS,
      handler: ({ args }) => {
        if (!isCountArgs(args)) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity,
            message: '[StockApplication] COUNT_ITEMS needs a sku',
          });
        }

        return { sku: args.sku, count: STOCK[args.sku] ?? 0 };
      },
    });

    const app = createApp(Stock, { ipc: opts.ipc });

    app.mount(opts.mountElement);
    this.app = app;

    return Promise.resolve();
  }

  protected doUnmount(): Promise<void> {
    this.app?.unmount();
    this.app = undefined;

    return Promise.resolve();
  }
}
