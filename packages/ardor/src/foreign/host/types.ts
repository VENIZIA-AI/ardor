import type { IDuration } from '@venizia/ignis-helpers/common';
import type { ReactNode } from 'react';
import type { IIPCChannel, IIPCServer } from '../ipc/index.ts';
import type { IForeignGetOptions, IForeignLoadOptions } from './remotes.ts';
import type { IForeignLeaveAnswer, TForeignProvider, TForeignRemote } from '../wire/index.ts';

/** What the host needs of `ForeignRemotes`; the class satisfies it, a test can stand in. */
export interface IForeignRemotesLike {
  get(opts: IForeignGetOptions): Promise<TForeignRemote>;
  load(opts: IForeignLoadOptions): Promise<TForeignProvider>;
}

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
  onError?(opts: { remote: string; error: unknown }): void;
}

/** Props of `ForeignHostProvider`. */
export interface IForeignHostProviderProps extends Omit<IForeignHostContextValue, 'identity'> {
  identity?: IForeignIdentity;
  children?: ReactNode;
}

/** What `onMounted` of `ForeignOutlet` receives. */
export interface IForeignOutletMountedOptions {
  /** The host's end of the remote's channel, closed when the outlet unmounts; absent without a channel server. */
  channel?: IIPCChannel;
}

/** Props of `ForeignOutlet`; each one beats the context's. */
export interface IForeignOutletProps {
  remote: string;
  expose?: string;
  basePath: string;
  isFresh?: boolean;
  props?: Record<string, unknown>;
  ipc?: IIPCServer;
  /** Merged with the context's fallback, key by key. */
  fallback?: IForeignFallback;
  /** Merged with the context's identity, key by key. */
  identity?: IForeignIdentity;
  /** Called once each time the remote mounts; read from the latest render, so a new function does not remount. */
  onMounted?(opts: IForeignOutletMountedOptions): void;
  /**
   * Called each time the remote mounts with `check`, which asks the remote whether the user may leave (3 s by
   * default; a timeout, an unserved command or a closed channel mean yes). The host's router guard calls it.
   */
  onBeforeLeave?(opts: {
    check(opts?: { timeout?: IDuration }): Promise<IForeignLeaveAnswer>;
  }): void;
}
