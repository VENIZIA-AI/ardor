import { BillingContract, InventoryContract } from '#src/contract';
import type { IForeignRemote } from '@venizia/ardor/host';

/** Two modules of the same build: each `load` imports the module, which the bundler puts in a chunk of its own. */
export const remotes = (): IForeignRemote[] => {
  return [
    {
      name: 'inventory',
      contractVersion: InventoryContract.version,
      load: () => {
        return import('#src/modules/inventory/expose');
      },
    },
    {
      name: 'admin',
      load: () => {
        return import('#src/modules/admin/expose');
      },
    },
    {
      name: 'billing',
      contractVersion: BillingContract.version,
      load: () => {
        return import('#src/modules/billing/expose');
      },
    },
  ];
};
