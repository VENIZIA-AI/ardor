import {
  ConstClass,
  HTTP,
  type IDuration,
  type TValueOrPromise,
} from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import {
  createContext,
  createElement,
  type ReactElement,
  type ReactNode,
  useContext,
  useMemo,
} from 'react';
import {
  type IIPCContract,
  type IIPCEmitOptions,
  type IIPCChannel,
  IPCErrorCodes,
  IPCErrorFactory,
  type TIPCContract,
} from '../ipc/index.ts';

/** The `messageCode` of an error the IPC hooks raise. */
export class IPCHookErrorCodes extends ConstClass {
  static readonly PROVIDER_MISSING = 'ipc.provider_missing';
}

type TCommands<T extends IIPCContract> =
  TIPCContract<T>['commands'][keyof TIPCContract<T>['commands']];

type TEvents<T extends IIPCContract> = TIPCContract<T>['events'][keyof TIPCContract<T>['events']];

/** The names of the commands a contract defines. */
export type TIPCCommandNames<T extends IIPCContract> = TCommands<T>['command'];

/** The names of the events a contract defines. */
export type TIPCEventNames<T extends IIPCContract> = TEvents<T>['event'];

type TCommandOf<T extends IIPCContract, N extends string> = Extract<TCommands<T>, { command: N }>;

type TEventOf<T extends IIPCContract, N extends string> = Extract<TEvents<T>, { event: N }>;

type TArgsOption<A> = [A] extends [undefined] ? { args?: undefined } : { args: A };

/** Options of `invoke` on a handle: `args` is required, and typed, only when the command takes some. */
export type TIPCInvokeOptions<T extends IIPCContract, N extends TIPCCommandNames<T>> = {
  command: N;
  signal?: AbortSignal;
  timeout?: IDuration;
} & TArgsOption<TCommandOf<T, N>['args']>;

/** Options of `listen` on a handle. */
export interface IIPCHandleListenOptions<T extends IIPCContract, N extends TIPCEventNames<T>> {
  event: N;
  handler: (opts: { remote: string; data: TEventOf<T, N>['data'] }) => TValueOrPromise<void>;
}

/** Options of `IPCChannelHandle`. */
export interface IIPCChannelHandleOptions {
  /** The remote's end of the channel; absent when the host opened none. */
  channel?: IIPCChannel;
}

const NO_OP = (): void => {};

/**
 * The channel to the host, typed by two contracts: `target` is the host's, whose commands this side calls and
 * whose events it listens to; `source` is this remote's own, whose events it emits.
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
 * The channel to the host, typed by two contracts: `target` is the host's, whose commands this side calls and
 * whose events it listens to; `source` is this remote's own, whose events it emits. Without a channel (a plain
 * Module Federation host, or the remote's own page) `invoke` rejects with `503 ipc.channel_closed`, `emit`
 * drops the event and `listen` does nothing.
 */
export class IPCChannelHandle<
  S extends IIPCContract,
  T extends IIPCContract,
> implements IIPCChannelHandle<S, T> {
  private readonly channel: IIPCChannel | undefined;

  constructor(opts: IIPCChannelHandleOptions) {
    this.channel = opts.channel;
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
          message:
            '[IPCChannelHandle] the host opened no channel | render the remote from an ARDOR host that passes ipc',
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

/** Props of `IPCChannelProvider`. */
export interface IIPCChannelProviderProps {
  /** The channel the host gave the remote's `render` (`ipc`); absent when the host opened none. */
  channel?: IIPCChannel;
  children?: ReactNode;
}

interface IChannelContextValue {
  channel: IIPCChannel | undefined;
}

const IPCChannelContext = createContext<IChannelContextValue | undefined>(undefined);

/** Holds the remote's channel to the host for every hook `IPCChannelHook.create` makes. */
export const IPCChannelProvider = (props: IIPCChannelProviderProps): ReactElement => {
  const { channel, children } = props;

  const value = useMemo((): IChannelContextValue => {
    return { channel };
  }, [channel]);

  return createElement(IPCChannelContext.Provider, { value }, children);
};

/** Makes the React hook of a remote's channel to the host. */
export class IPCChannelHook {
  /**
   * `useInventoryToShellChannel = IPCChannelHook.create<{ source: InventoryContract; target: ShellContract }>()`.
   * The hook answers the typed handle of the channel `IPCChannelProvider` holds; it throws only outside that
   * provider.
   */
  static create<
    P extends { source: IIPCContract; target: IIPCContract },
  >(): () => IIPCChannelHandle<P['source'], P['target']> {
    const useChannel = (): IIPCChannelHandle<P['source'], P['target']> => {
      const value = useContext(IPCChannelContext);
      const channel = value?.channel;

      const handle = useMemo((): IIPCChannelHandle<P['source'], P['target']> => {
        return new IPCChannelHandle<P['source'], P['target']>({ channel });
      }, [channel]);

      if (!value) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          messageCode: IPCHookErrorCodes.PROVIDER_MISSING,
          message:
            '[IPCChannelHook] the channel hook runs outside IPCChannelProvider | wrap the tree in IPCChannelProvider',
        });
      }

      return handle;
    };

    return useChannel;
  }
}
