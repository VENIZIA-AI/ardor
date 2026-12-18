import type { IForeignRemote } from '@venizia/ardor/host';

/** The remote's dev server or preview; see the remote's README. */
const INVENTORY_ENTRY = 'http://localhost:5174/mf-manifest.json';

export const remotes = (): IForeignRemote[] => {
  return [{ name: 'inventory', entry: INVENTORY_ENTRY, contractVersion: '1' }];
};
