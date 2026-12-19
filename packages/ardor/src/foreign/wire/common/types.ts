import type { IIPCChannel, TIPCCloseReason, TIPCRateLimit } from '../../ipc/common/types.ts';
import type { IIPCTransport } from '../../ipc/transports/transport.ts';
import type { ForeignFrameMessageTypes } from './constants/index.ts';
import type { IDuration, TToggle, TValueOrPromise } from '@venizia/ignis-helpers/common';

/** Keep-alive of a framed page: the host pings, the page answers; `{ use: false }` is the default and sends nothing. */
export type TForeignHeartbeat = TToggle<{ interval?: IDuration; timeout?: IDuration }>;

/** What a remote answers to `CHECK_LEAVE`. */
export interface IForeignLeaveAnswer {
  isAllowed: boolean;
}

/** Frame to host. */
export interface IForeignFrameConnectMessage {
  type: typeof ForeignFrameMessageTypes.CONNECT;
  contractVersion?: string;
}

/** Host to frame. */
export interface IForeignFrameConnectedMessage {
  type: typeof ForeignFrameMessageTypes.CONNECTED;
}

/** Host to frame. */
export interface IForeignFrameConnectErrorMessage {
  type: typeof ForeignFrameMessageTypes.CONNECT_ERROR;
  code: string;
  message: string;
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
  /** The version of the contract the remote was built against; the host compares it with the list entry. */
  contractVersion?: string;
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
