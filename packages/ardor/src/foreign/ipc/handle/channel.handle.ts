import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { IPCErrorCodes } from '../common/constants/index.ts';
import { IPCErrorFactory } from '../common/errors.ts';
import type {
  IIPCChannel,
  IIPCEmitOptions,
  TCommandOf,
  TEventOf,
  TIPCCommandNames,
  TIPCEventNames,
  TIPCInvokeOptions,
} from '../common/types.ts';
import type { IIPCContract } from '../contracts/contract.ts';
import type { IIPCEventRequest } from '../server/server.ts';

/** Options of `listen` on a handle. */
export interface IIPCHandleListenOptions<T extends IIPCContract, N extends TIPCEventNames<T>> {
  event: N;
  handler: (context: {
    req: Omit<IIPCEventRequest, 'valid'> & { valid(target: 'data'): TEventOf<T, N>['data'] };
  }) => TValueOrPromise<void>;
}

/** Options of `IPCChannelHandle`. */
export interface IIPCChannelHandleOptions {
  /** This side's end of the channel; absent when there is none. */
  channel?: IIPCChannel;
  /** The text of the rejection of `invoke` without a channel; it names what the side can do about it. */
  closedMessage?: string;
}

const NO_OP = (): void => {};

/**
 * The channel to the other side, typed by two contracts: `target` is the other side's, whose commands this side
 * calls and whose events it listens to; `source` is this side's own, whose events it emits. A remote's hook and a
 * host's hook both answer it.
 */
export interface IIPCChannelHandle<S extends IIPCContract, T extends IIPCContract> {
  /** Calls a command of the target contract; the result is typed by it. */
  invoke<N extends TIPCCommandNames<T>>(
    opts: TIPCInvokeOptions<T, N>,
  ): Promise<TCommandOf<T, N>['result']>;
  /** Sends an event of the source contract, given as its entry (`InventoryContract.events.X`). */
  emit<E extends S['events'][keyof S['events']]>(opts: IIPCEmitOptions<E>): void;
  /** Listens to an event of the target contract; answers the function that removes the handler. */
  listen<N extends TIPCEventNames<T>>(opts: IIPCHandleListenOptions<T, N>): () => void;
}

/**
 * The channel to the other side, typed by two contracts as `IIPCChannelHandle`. Without a channel (a plain
 * Module Federation host, the remote's own page, or a host whose remote is not mounted) `invoke` rejects with `503 ipc.channel_closed`, `emit`
 * drops the event and `listen` does nothing.
 */
export class IPCChannelHandle<
  S extends IIPCContract,
  T extends IIPCContract,
> implements IIPCChannelHandle<S, T> {
  protected readonly channel: IIPCChannel | undefined;
  private readonly closedMessage: string;

  constructor(opts: IIPCChannelHandleOptions) {
    this.channel = opts.channel;
    this.closedMessage =
      opts.closedMessage ??
      '[IPCChannelHandle] the host opened no channel | render the remote from an ARDOR host that passes ipc';
  }

  /** Calls a command of the target contract; the result is typed by it. */
  invoke<N extends TIPCCommandNames<T>>(
    opts: TIPCInvokeOptions<T, N>,
  ): Promise<TCommandOf<T, N>['result']> {
    const { channel } = this;

    if (!channel) {
      return Promise.reject(
        IPCErrorFactory.create({
          code: IPCErrorCodes.CHANNEL_CLOSED,
          message: this.closedMessage,
        }),
      );
    }

    return channel.invoke<TCommandOf<T, N>['result']>({
      command: opts.command,
      args: opts.args,
      signal: opts.signal,
      timeout: opts.timeout,
    });
  }

  /** Sends an event of the source contract, given as its entry (`InventoryContract.events.X`); dropped when there is no channel. */
  emit<E extends S['events'][keyof S['events']]>(opts: IIPCEmitOptions<E>): void {
    this.channel?.emit(opts);
  }

  /**
   * Listens to an event of the target contract; answers the function that removes the handler. `data` is typed
   * by the target contract but not checked here: only the host validates, so a remote trusts what its host
   * sends.
   */
  listen<N extends TIPCEventNames<T>>(opts: IIPCHandleListenOptions<T, N>): () => void {
    const { channel } = this;

    if (!channel) {
      return NO_OP;
    }

    return channel.listen({ event: opts.event, handler: opts.handler });
  }
}
