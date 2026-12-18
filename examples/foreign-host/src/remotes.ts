import { ForeignRemotes, ForeignRemoteTypes } from '@venizia/ardor/host';

/** The remote's dev server or preview; see the remote's README. */
export const INVENTORY_ENTRY = 'http://localhost:5174/mf-manifest.json';

export const remotes = new ForeignRemotes({
  name: 'shell',
  remotes: () => {
    return [
      {
        type: ForeignRemoteTypes.FEDERATION,
        name: 'inventory',
        entry: INVENTORY_ENTRY,
        contractVersion: '1',
      },
    ];
  },
});
