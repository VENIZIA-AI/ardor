import { IPCContract } from '@venizia/ardor/remote';

/** What the remote sends: nothing yet. */
export const InventoryContract = IPCContract.define({
  contract: { version: '1', commands: {}, events: {} },
});
