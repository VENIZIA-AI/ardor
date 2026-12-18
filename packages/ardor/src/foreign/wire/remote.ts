import type { IDuration, TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { TIPCRateLimit } from '../ipc/index.ts';

/** What the loader of a remote is told. */
export interface IForeignLoadContext {
  /** True when a redeployed build must be read, not a cached one: the host retries or the outlet retries. */
  isFresh: boolean;
}

/**
 * A remote the host can show. `load` returns the module of the remote: its default export makes the provider.
 * A module of the same build is `load: () => import('./inventory')`; one built apart is made by `ForeignFederation.remote`.
 */
export interface IForeignRemote {
  name: string;
  load: (opts: IForeignLoadContext) => TValueOrPromise<unknown>;
  contractVersion?: string;
  /** The default `invoke` timeout of this remote's channel: it beats the app's and a call's own beats it. */
  timeout?: IDuration;
  /** The limit of this remote's channel; replaces the app's. */
  rateLimit?: TIPCRateLimit;
}
