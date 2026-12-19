import { ForeignFederation } from '@venizia/ardor/federation';
import { ForeignFrame } from '@venizia/ardor/frame';
import type { IForeignRemote } from '@venizia/ardor/host';

import { DurationUnits } from '@venizia/ignis-helpers/common';

import { InventoryContract } from '#src/contract';

/** The remote's dev server or preview; see the remote's README. */
const INVENTORY_ENTRY = 'http://localhost:5174/mf-manifest.json';

/** A Vue remote, written without a bridge: its dev server or preview on its own port. */
const STOCK_ENTRY = 'http://localhost:5175/mf-manifest.json';

/** A Svelte remote and a Preact remote, loaded the same way, each on its own port. */
const TALLY_ENTRY = 'http://localhost:5176/mf-manifest.json';

const COUNTER_ENTRY = 'http://localhost:5177/mf-manifest.json';

/** A page of the Vue remote's server, in an iframe: its origin differs from the host's. */
const LEDGER_URL = 'http://localhost:5175/framed.html';

/** A page of the Vue remote's server with no origin of its own (`isFullyIsolated`). */
const SEALED_URL = 'http://localhost:5175/sealed.html';

/** A page of the Vue remote's server that the host pings: it is lost when the page moves to one without a connection. */
const BEAT_URL = 'http://localhost:5175/beat.html';

/** The admin app of the remote's server (the ARDOR shell in a memory router), in an iframe: its origin (the port) differs from the host's. */
const ADMIN_URL = 'http://localhost:5174/admin-framed.html';

/** A standalone Next.js app, in an iframe: its origin differs from the host's. */
const CONSOLE_URL = 'http://localhost:5178/';

/** A page of the same server, in an iframe: its origin (the port) differs from the host's. */
const NOTES_URL = 'http://localhost:5174/framed.html';

export const remotes = (): IForeignRemote[] => {
  return [
    ForeignFederation.remote({
      name: 'inventory',
      entry: INVENTORY_ENTRY,
      contractVersion: InventoryContract.version,
    }),
    ForeignFederation.remote({
      name: 'stock',
      entry: STOCK_ENTRY,
      contractVersion: InventoryContract.version,
    }),
    ForeignFederation.remote({
      name: 'tally',
      entry: TALLY_ENTRY,
      contractVersion: InventoryContract.version,
    }),
    ForeignFederation.remote({
      name: 'counter',
      entry: COUNTER_ENTRY,
      contractVersion: InventoryContract.version,
    }),
    ForeignFrame.remote({
      name: 'console',
      url: CONSOLE_URL,
      contractVersion: InventoryContract.version,
    }),
    ForeignFrame.remote({
      name: 'ledger',
      url: LEDGER_URL,
      contractVersion: InventoryContract.version,
    }),
    ForeignFrame.remote({
      name: 'sealed',
      url: SEALED_URL,
      contractVersion: InventoryContract.version,
      isFullyIsolated: true,
    }),
    ForeignFrame.remote({
      name: 'beat',
      url: BEAT_URL,
      contractVersion: InventoryContract.version,
      heartbeat: {
        use: true,
        interval: { value: 200, unit: DurationUnits.MILLISECOND },
        timeout: { value: 600, unit: DurationUnits.MILLISECOND },
      },
    }),
    ForeignFrame.remote({
      name: 'admin',
      url: ADMIN_URL,
      contractVersion: InventoryContract.version,
      iframe: { className: 'admin-frame', allow: 'clipboard-write', style: { minHeight: '240px' } },
    }),
    ForeignFrame.remote({
      name: 'admin-quiet',
      url: ADMIN_URL,
      contractVersion: InventoryContract.version,
      history: { use: false },
    }),
    ForeignFrame.remote({
      name: 'admin-fast',
      url: ADMIN_URL,
      contractVersion: InventoryContract.version,
      history: { use: true, pushInterval: { value: 0, unit: DurationUnits.MILLISECOND } },
    }),
    ForeignFrame.remote({
      name: 'admin-lazy',
      url: ADMIN_URL,
      contractVersion: InventoryContract.version,
      connectTimeout: { value: 2, unit: DurationUnits.MINUTE },
      iframe: { loading: 'lazy' },
    }),
    ForeignFrame.remote({
      name: 'notes',
      url: NOTES_URL,
      contractVersion: InventoryContract.version,
    }),
  ];
};
