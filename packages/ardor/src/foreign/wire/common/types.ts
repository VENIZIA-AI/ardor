import type { IDuration, TToggle, TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IIPCChannel, TIPCCloseReason, TIPCRateLimit } from '../../ipc/common/types.ts';
import type { IIPCContractDescription } from '../../ipc/contracts/contract.ts';
import type { IIPCTransport } from '../../ipc/transports/transport.ts';
import type { ForeignFrameMessageTypes } from './constants/index.ts';

/** Keep-alive of a framed page: the host pings, the page answers; `{ use: false }` is the default and sends nothing. */
export type TForeignHeartbeat = TToggle<{ interval?: IDuration; timeout?: IDuration }>;

/** What a remote answers to `CHECK_LEAVE`. */
export interface IForeignLeaveAnswer {
  isAllowed: boolean;
}

/** Host to frame. */
export interface IForeignFrameConnectErrorMessage {
  type: typeof ForeignFrameMessageTypes.CONNECT_ERROR;
  code: string;
  message: string;
}

/**
 * The route of the shell as a remote sees it, for `ForeignNavigation.syncRoute`. A path is relative to the remote's
 * `basePath` and holds the query string. The shell is the only writer of the address bar.
 */
export interface IForeignNavigation {
  /** The path the shell shows now. */
  readonly path: string;
  /** Calls `listener` when the remote must move to another path; answers the function that stops it. */
  subscribe(listener: (opts: { path: string }) => void): () => void;
  /**
   * Tells the shell the path the remote is on, also after a move the shell asked for. The shell moves when it shows
   * another one; for the path the remote refused to leave, it goes back to that history entry.
   */
  navigate(opts: { path: string; isReplace?: boolean }): void;
}

/** What a Module Federation bridge provider's `render` receives. `dom` and `basename` are the bridge's own names. */
export interface IForeignRenderOptions {
  dom: HTMLElement;
  moduleName?: string;
  basename?: string;
  memoryRoute?: { entryPath: string; initialState?: Record<string, unknown> };
  /** The remote's end of the channel to the host. Absent when the host opens none. */
  ipc?: IIPCChannel;
  /** The raw end of the wire to the host, given instead of `ipc` to a provider that sets `isRelay`. */
  transport?: IIPCTransport;
  /** The limit the host resolved for this remote's channel, given with `transport`. */
  rateLimit?: TIPCRateLimit;
  /** The app's heartbeat, given with `transport`; the provider's own option beats it. */
  heartbeat?: TForeignHeartbeat;
  /** Given with `transport`: the provider calls it once when the remote is lost for good, before it closes `transport`. */
  onDisconnect?: (opts: { reason: TIPCCloseReason; error?: unknown }) => void;
  /**
   * Given with `transport`: the provider calls it with the contract its page stated in the handshake (`undefined` when it
   * stated none). It keeps the contract in the host's server and throws when its shape is wrong or its text too large; the provider then refuses the page.
   */
  onContract?: (opts: { contract: unknown }) => IIPCContractDescription | undefined;
  /** The route of the shell, given when the outlet has the shell's `location` and `navigate`. */
  hostNavigation?: IForeignNavigation;
  /** Aborts when the host no longer wants this render (the outlet unmounted or its remote changed); a provider may stop waiting. */
  signal?: AbortSignal;
  [key: string]: unknown;
}

/** What the host passes to `destroy`. */
export interface IForeignDestroyOptions {
  dom: HTMLElement;
  moduleName?: string;
}

/** The wire of the ecosystem: what every remote exposes, built with the bridge or not. */
export interface IForeignProvider {
  /**
   * The contract the remote states, as `IPCContract.describe` writes it (callers included). Before it renders, the host
   * reads it (`IPCDescription.parse`), compares its version with the list entry's and keeps it in its server. A relay provider
   * leaves it out: its page states the contract in its handshake.
   */
  contract?: unknown;
  /** Asks the host for the raw transport in place of a channel: the provider passes the wire on to a frame. */
  isRelay?: boolean;
  render(opts: IForeignRenderOptions): TValueOrPromise<void>;
  destroy(opts: IForeignDestroyOptions): TValueOrPromise<void>;
}

/** What a remote exports: a function that makes the provider. */
export type TForeignProvider = () => IForeignProvider;

/** ARDOR's own names for the same fields. */
export interface IForeignMountOptions {
  container: HTMLElement;
  basePath: string;
  moduleName?: string;
  props?: Record<string, unknown>;
  /** The remote's end of the channel to the host. */
  ipc?: IIPCChannel;
  /** The route of the shell; absent when the outlet has no `location` and `navigate`. */
  navigation?: IForeignNavigation;
}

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
  /** How long this remote has to answer the leave check: it beats the app's, and a call's own beats it. @default 3 seconds */
  leaveTimeout?: IDuration;
}
