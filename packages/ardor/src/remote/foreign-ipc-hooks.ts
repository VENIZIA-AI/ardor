import type { IDuration } from '@venizia/ignis-helpers/common';
import { ConstClass, HTTP, type TValueOrPromise } from '@venizia/ignis-helpers/common';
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
  type IIPCListenOptions,
  type IPCChannel,
  IPCErrorCodes,
  IPCErrors,
  type TIPCContract,
} from '../ipc';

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

/** Options of `emit` on a handle. */
export interface IIPCHandleEmitOptions<S extends IIPCContract, N extends TIPCEventNames<S>> {
  event: N;
  data: TEventOf<S, N>['data'];
}

/** Options of `listen` on a handle. */
export interface IIPCHandleListenOptions<T extends IIPCContract, N extends TIPCEventNames<T>> {
  event: N;
  handler: (opts: { remote: string; data: TEventOf<T, N>['data'] }) => TValueOrPromise<void>;
}

/** Options of `IPCChannelHandle`. */
export interface IIPCChannelHandleOptions {
  channel: IPCChannel;
}

/**
 * The channel to the host, typed by two contracts: `target` is the host's, whose commands this side calls and
 * whose events it listens to; `source` is this remote's own, whose events it emits.
 */
export class IPCChannelHandle<S extends IIPCContract, T extends IIPCContract> {
  readonly channel: IPCChannel;

  constructor(opts: IIPCChannelHandleOptions) {
    this.channel = opts.channel;
  }

  /** Calls a command of the target contract; the result is typed by it. */
  invoke<N extends TIPCCommandNames<T>>(
    opts: TIPCInvokeOptions<T, N>,
  ): Promise<TCommandOf<T, N>['result']> {
    return this.channel.invoke<TCommandOf<T, N>['result']>({
      command: opts.command,
      args: opts.args,
      signal: opts.signal,
      timeout: opts.timeout,
    });
  }

  /** Sends an event of the source contract. */
  emit<N extends TIPCEventNames<S>>(opts: IIPCHandleEmitOptions<S, N>): void {
    this.channel.emit({ event: opts.event, data: opts.data });
  }

  /** Listens to an event of the target contract; answers the function that removes the handler. */
  listen<N extends TIPCEventNames<T>>(opts: IIPCHandleListenOptions<T, N>): () => void;
  listen(opts: IIPCListenOptions): () => void {
    return this.channel.listen(opts);
  }
}

/** What `IPCChannelHooks.create` makes; read it as `const { provider: ChannelProvider, useChannel } = hooks`. */
export interface IIPCChannelHooks<S extends IIPCContract, T extends IIPCContract> {
  /** Holds the channel the host gave the remote's `render`; absent when the host opens none. */
  provider: (props: { channel?: IPCChannel; children?: ReactNode }) => ReactElement;
  /** The typed channel; throws outside `provider`, and `503 ipc.channel_closed` when the host opened no channel. */
  useChannel: () => IPCChannelHandle<S, T>;
}

interface IChannelContextValue {
  channel: IPCChannel | undefined;
}

/** Makes the React hooks of a remote's channel to the host. */
export class IPCChannelHooks {
  /** `useInventoryToShellChannel = IPCChannelHooks.create<{ source: InventoryContract; target: ShellContract }>()`. */
  static create<P extends { source: IIPCContract; target: IIPCContract }>(): IIPCChannelHooks<
    P['source'],
    P['target']
  > {
    const Context = createContext<IChannelContextValue | undefined>(undefined);

    const Provider = (props: { channel?: IPCChannel; children?: ReactNode }): ReactElement => {
      const value = useMemo(() => {
        return { channel: props.channel };
      }, [props.channel]);

      return createElement(Context.Provider, { value }, props.children);
    };

    const useChannel = (): IPCChannelHandle<P['source'], P['target']> => {
      const value = useContext(Context);
      const channel = value?.channel;

      const handle = useMemo(() => {
        return channel ? new IPCChannelHandle<P['source'], P['target']>({ channel }) : undefined;
      }, [channel]);

      if (!value) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          messageCode: IPCHookErrorCodes.PROVIDER_MISSING,
          message:
            '[IPCChannelHooks] useChannel runs outside its Provider | wrap the tree in the Provider',
        });
      }

      if (!handle) {
        throw IPCErrors.create({
          code: IPCErrorCodes.CHANNEL_CLOSED,
          message:
            '[IPCChannelHooks] the host opened no channel | the host must pass ipc to render',
        });
      }

      return handle;
    };

    return { provider: Provider, useChannel };
  }
}
