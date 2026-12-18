import { AbstractForeignApplication, type IForeignDoMountOptions } from '@venizia/ardor/remote';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { InventoryCommands } from 'foreign-host/contract';
import { mount, unmount } from 'svelte';

import Tally from '#src/tally.svelte';

const TALLY: Record<string, number> = { 'A-100': 5, 'S-300': 12 };

/** A remote written by hand: `mount` and `unmount` are the two framework calls, and the channel is plain. */
export class TallyApplication extends AbstractForeignApplication {
  private instance: ReturnType<typeof mount> | undefined;

  protected doMount(opts: IForeignDoMountOptions): Promise<void> {
    opts.ipc?.handle({
      command: InventoryCommands.COUNT_ITEMS,
      handler: ({ args }) => {
        const sku = Reflect.get(Object(args), 'sku');

        if (typeof sku !== 'string') {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_4.UnprocessableEntity,
            message: '[TallyApplication] COUNT_ITEMS needs a sku',
          });
        }

        return { sku, count: TALLY[sku] ?? 0 };
      },
    });

    this.instance = mount(Tally, { target: opts.mountElement, props: { ipc: opts.ipc } });

    return Promise.resolve();
  }

  protected async doUnmount(): Promise<void> {
    const instance = this.instance;

    this.instance = undefined;

    if (instance) {
      await unmount(instance);
    }
  }
}
