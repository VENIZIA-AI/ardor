import Tally from '#src/tally.svelte';
import { AbstractForeignApplication, type IForeignDoMountOptions } from '@venizia/ardor/remote';
import { getError } from '@venizia/ignis-inversion';
import { InventoryCommands, InventoryContract, isCountArgs } from 'foreign-host/contract';
import { mount, unmount } from 'svelte';

const TALLY: Record<string, number> = { 'A-100': 5, 'S-300': 12 };

/** A remote written by hand: `mount` and `unmount` are the two framework calls, and the channel is plain. */
export class TallyApplication extends AbstractForeignApplication {
  private instance: ReturnType<typeof mount> | undefined;

  protected doMount(opts: IForeignDoMountOptions): Promise<void> {
    opts.ipc?.bind({
      command: InventoryCommands.COUNT_ITEMS,
      schema: InventoryContract.commands.COUNT_ITEMS,
      handler: ({ req }) => {
        const args = req.valid('args');

        // `bind` has checked the args against the contract; this only narrows `unknown`.
        if (!isCountArgs(args)) {
          throw getError({ message: '[TallyApplication] COUNT_ITEMS got args that are not a sku' });
        }

        return { sku: args.sku, count: TALLY[args.sku] ?? 0 };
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
