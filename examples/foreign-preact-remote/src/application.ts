import { AbstractForeignApplication, type IForeignDoMountOptions } from '@venizia/ardor/remote';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { InventoryCommands, InventoryContract, isCountArgs } from 'foreign-host/contract';
import { h, render } from 'preact';

import { Counter } from '#src/counter';

const COUNTER: Record<string, number> = { 'A-100': 11, 'P-400': 2 };

/** A remote written by hand: `render` mounts and `render(null)` unmounts, and the channel is plain. */
export class CounterApplication extends AbstractForeignApplication {
  private element: HTMLElement | undefined;

  protected doMount(opts: IForeignDoMountOptions): Promise<void> {
    opts.ipc?.bind({
      command: InventoryCommands.COUNT_ITEMS,
      schema: InventoryContract.commands.COUNT_ITEMS,
      handler: ({ args }) => {
        if (!isCountArgs(args)) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity,
            message: '[CounterApplication] COUNT_ITEMS needs a sku',
          });
        }

        return { sku: args.sku, count: COUNTER[args.sku] ?? 0 };
      },
    });

    render(h(Counter, { ipc: opts.ipc }), opts.mountElement);
    this.element = opts.mountElement;

    return Promise.resolve();
  }

  protected doUnmount(): Promise<void> {
    if (this.element) {
      render(null, this.element);
    }

    this.element = undefined;

    return Promise.resolve();
  }
}
