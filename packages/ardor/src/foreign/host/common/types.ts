import type { ReactNode } from 'react';

import type { IDuration } from '@venizia/ignis-helpers/common';
import type { IIPCTypedChannel, ILooseIPCContract } from '../../ipc/common/types.ts';
import type { IIPCContract } from '../../ipc/contracts/contract.ts';
import type { IIPCServer } from '../../ipc/server/server.ts';
import type {
  IForeignRemote,
  TForeignHeartbeat,
  TForeignProvider,
} from '../../wire/common/types.ts';
import type { IForeignChannelHandle } from '../channel/channel.hook.ts';
import type { IForeignGetOptions, IForeignLoadOptions } from '../remotes/remotes.ts';

/** What the host needs of `ForeignRemotes`; the class satisfies it, a test can stand in. */
export interface IForeignRemotesLike {
  get(opts: IForeignGetOptions): Promise<IForeignRemote>;
  load(opts: IForeignLoadOptions): Promise<TForeignProvider>;
}

/** What `ForeignOutlet` takes as `channel`: the handle of any `ForeignChannelHook`. */
export type TForeignChannelHandleLike = Pick<
  IForeignChannelHandle<IIPCContract, IIPCContract>,
  'checkLeave'
>;

/** Who the host runs for; a change of either remounts the remote. */
export interface IForeignIdentity {
  tenantId?: string;
  userId?: string;
}

/** What an outlet shows while a remote loads and when it fails. */
export interface IForeignFallback {
  loading?: ReactNode;
  error?: (opts: { error: unknown; retry(): void }) => ReactNode;
}

/** What `ForeignHostProvider` hands to every outlet below it. */
export interface IForeignHostContextValue {
  remotes: IForeignRemotesLike;
  /** The host's channel server; without it a remote gets no channel. */
  ipc?: IIPCServer;
  identity: IForeignIdentity;
  fallback?: IForeignFallback;
  /** How long a remote has to answer the leave check; the remote's own entry beats it. @default 3 seconds */
  leaveTimeout?: IDuration;
  /** Notices a framed remote that stopped answering; off unless `use` is true. A remote's own `heartbeat` beats it. */
  heartbeat?: TForeignHeartbeat;
  onError?(opts: { remote: string; error: unknown }): void;
}

/** Props of `ForeignHostProvider`. */
export interface IForeignHostContextProviderProps extends Omit<
  IForeignHostContextValue,
  'identity'
> {
  identity?: IForeignIdentity;
  children?: ReactNode;
}

/** What `onMounted` of `ForeignOutlet` receives. */
export interface IForeignOutletMountedOptions<T extends IIPCContract = ILooseIPCContract> {
  /**
   * The host's end of the remote's channel, closed when the outlet unmounts; absent without a channel server.
   * Call it through this argument, not through a channel hook's handle: the handle is filled after this
   * callback returns.
   */
  channel?: IIPCTypedChannel<T>;
}

/** The part of a router's location the outlet reads; react-router's `useLocation()` fits. */
export interface IForeignLocation {
  readonly pathname: string;
  readonly search: string;
}

/**
 * What the outlet moves the shell's router with; react-router's `useNavigate()` fits. When the move takes time, it
 * answers a promise that settles after the address bar changed, or after the router refused the move.
 */
export interface IForeignNavigate {
  (to: string, opts?: { replace?: boolean }): unknown;
  /** Goes that many history entries forward, or back when it is negative. */
  (delta: number): unknown;
}

/** Props of `ForeignOutlet`; `fallback` and `identity` beat the context's. */
export interface IForeignOutletProps<T extends IIPCContract = ILooseIPCContract> {
  remote: string;
  basePath: string;
  props?: Record<string, unknown>;
  /** The shell router's location: with `navigate`, the remote gets `navigation`. A new value does not remount. */
  location?: IForeignLocation;
  /** The shell router's navigate function, given together with `location`. */
  navigate?: IForeignNavigate;
  /** Merged with the context's fallback, key by key. */
  fallback?: IForeignFallback;
  /** Merged with the context's identity, key by key. */
  identity?: IForeignIdentity;
  /** Called once each time the remote mounts; read from the latest render, so a new function does not remount. */
  onMounted?(opts: IForeignOutletMountedOptions<T>): void;
  /**
   * The handle a `ForeignChannelHook` made: the outlet puts the channel of each mount into it and takes it out
   * when the remote unmounts. One handle serves one outlet.
   */
  channel?: TForeignChannelHandleLike;
}
