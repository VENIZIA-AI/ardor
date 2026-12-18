import { ForeignFederation } from '@venizia/ardor/federation';
import type { IForeignRemote } from '@venizia/ardor/host';

/** The remote's dev server or preview; see the remote's README. */
const INVENTORY_ENTRY = 'http://localhost:5174/mf-manifest.json';

export const remotes = (): IForeignRemote[] => {
  return [
    ForeignFederation.remote({ name: 'inventory', entry: INVENTORY_ENTRY, contractVersion: '1' }),
  ];
};
