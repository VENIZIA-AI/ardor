import type { IDuration, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { ForeignDurations } from '../../wire/durations.ts';
import { IPCChannel } from '../channel/channel.ts';
import { IPCChannelStatuses, IPCCloseReasons, IPCErrorCodes } from '../common/constants/index.ts';
import { IPCErrorFactory } from '../common/errors.ts';
import type {
  IIPCChannel,
  IIPCEmitOptions,
  TIPCCloseReason,
  TIPCErrorHandler,
  TIPCRateLimit,
} from '../common/types.ts';
import type { IIPCCommand, IIPCContract, IIPCEvent } from '../contracts/contract.ts';
import type { IIPCTransport } from '../transports/transport.ts';

/** What a command handler receives. On the validating side `args` has passed the contract's schema. */
export interface IIPCCommandContext {
  /** The name of the side that called. */
  remote: string;
  args: unknown;
  /** Aborts when the channel closes. */
  signal: AbortSignal;
}

/** Serves one command; what it answers is the call's result. */
export type TIPCCommandHandler = (opts: IIPCCommandContext) => TValueOrPromise<unknown>;

/** What an event handler receives. On the validating side `data` has passed the contract's schema. */
export interface IIPCEventContext {
  remote: string;
  data: unknown;
}

/** Handles one event. */
export type TIPCEventHandler = (opts: IIPCEventContext) => TValueOrPromise<void>;

/** Which remotes may call a command; any other remote gets `403 ipc.command_forbidden`. */
export interface IIPCAuthorize {
  remotes: readonly string[];
}

/** One command handler as a source feeds it to a channel. */
export interface IIPCCommandBinding {
  command: string;
  handler: TIPCCommandHandler;
  authorize?: IIPCAuthorize;
  /** The contract entry of the command; without it the channel looks the command up in its contract. */
  schema?: IIPCCommand;
}

/** One event handler as a source feeds it to a channel. */
export interface IIPCEventBinding {
  event: string;
  handler: TIPCEventHandler;
  /** The contract entry of the event; without it the channel looks the event up in its contract. */
  schema?: IIPCEvent;
}

/** The handlers a channel serves: commands by name (one each, across all sources), events by name (any number each). */
export interface IIPCHandlerSource {
  commands: ReadonlyMap<string, IIPCCommandBinding>;
  events: ReadonlyMap<string, readonly IIPCEventBinding[]>;
}

/** Options of `IPCServer`. */
export interface IIPCServerOptions {
  sources?: IIPCHandlerSource[];
  contract?: IIPCContract;
  /** The default `invoke` timeout of every channel (10 s when absent). */
  timeout?: IDuration;
  /** The limit of every channel: 100 calls and events in each second when absent. */
  rateLimit?: TIPCRateLimit;
  /** Handed to every channel: hears the errors no caller sees (see `TIPCErrorHandler`). */
  onError?: TIPCErrorHandler;
}

/** Options of `IPCServer.connect`. */
export interface IIPCServerConnectOptions {
  remote: string;
  /** The parent end of the pair: the server's channel validates, the remote's end does not. */
  transport: IIPCTransport;
  /** The default `invoke` timeout of this channel; replaces the server's. */
  timeout?: IDuration;
  /** The limit of this channel; replaces the server's. */
  rateLimit?: TIPCRateLimit;
}

/** Options of `IPCServer.disconnect`. */
export interface IIPCServerDisconnectOptions {
  remote: string;
  /** The one channel of `remote` to close; every channel of `remote` when absent. */
  channel?: IIPCChannel;
}

/** The channels of the host, one per connect, each serving every handler of the sources. */
export interface IIPCServer {
  /** The default `invoke` timeout of the channels; the remote end of a mount takes it when its entry gives none. */
  readonly timeout?: IDuration;
  /** The limit of the channels; a relay mount takes it when its entry gives none. */
  readonly rateLimit?: TIPCRateLimit;
  /** Every open channel the server holds. */
  readonly channels: readonly IIPCChannel[];
  /**
   * Adds handlers; a channel connected after this call serves them. Throws `500 ipc.command_duplicate` when
   * a command is already served by another source.
   */
  addSource(opts: { source: IIPCHandlerSource }): void;
  /**
   * Opens a new, validating channel to `remote` over the parent end of a transport pair, one per mount: other open
   * channels of the same remote stay open. The server forgets the channel once it closes, from either end; a
   * transport already closed gives a closed channel.
   */
  connect(opts: IIPCServerConnectOptions): IIPCChannel;
  /**
   * Closes the given channel of `remote`, or all of them, with `HOST_CLOSED` and forgets it. A channel that is
   * not one of `remote`'s is left alone.
   */
  disconnect(opts: IIPCServerDisconnectOptions): void;
  /**
   * Serves every handler of the sources on a channel the server did not open, such as the end a host hands a
   * remote; a command handled with its schema has its args validated there. The server does not hold the channel.
   */
  serve(opts: { channel: IIPCChannel }): void;
  /** Emits an event of the contract, its data typed by the entry, on every open channel. */
  broadcast<E extends IIPCEvent>(opts: IIPCEmitOptions<E>): void;
  /** Closes every channel with `HOST_CLOSED`. */
  close(): void;
}

/** The server of the host side over `IPCChannel`s. */
export class IPCServer implements IIPCServer {
  private readonly sources: IIPCHandlerSource[] = [];
  private readonly contract: IIPCContract | undefined;
  readonly timeout?: IDuration;
  readonly rateLimit?: TIPCRateLimit;
  private readonly onError: TIPCErrorHandler | undefined;
  private readonly registry = new Map<string, IIPCChannel[]>();

  constructor(opts: IIPCServerOptions = {}) {
    if (opts.timeout) {
      ForeignDurations.check({ name: 'IPCServer', option: 'the timeout', value: opts.timeout });
    }

    this.contract = opts.contract;
    this.timeout = opts.timeout;
    this.rateLimit = opts.rateLimit;
    this.onError = opts.onError;

    const sources = opts.sources ?? [];

    for (const source of sources) {
      this.addSource({ source });
    }
  }

  /** Every open channel the server holds. */
  get channels(): readonly IIPCChannel[] {
    const remotes = [...this.registry.keys()];

    return remotes.flatMap((remote) => {
      return this.openOf({ remote });
    });
  }

  /**
   * Adds handlers; a channel connected after this call serves them. Throws `500 ipc.command_duplicate` when
   * a command is already served by another source.
   */
  addSource(opts: { source: IIPCHandlerSource }): void {
    IPCServer.merge({ sources: [...this.sources, opts.source] });
    this.sources.push(opts.source);
  }

  /**
   * Opens a new, validating channel to `remote` over the parent end of a transport pair, one per mount: other open
   * channels of the same remote stay open. The server forgets the channel once it closes, from either end; a
   * transport already closed gives a closed channel.
   */
  connect(opts: IIPCServerConnectOptions): IIPCChannel {
    const { remote, transport } = opts;
    const channel: IIPCChannel = new IPCChannel({
      remote,
      transport,
      contract: this.contract,
      timeout: opts.timeout ?? this.timeout,
      rateLimit: opts.rateLimit ?? this.rateLimit,
      isValidating: true,
      commands: IPCServer.merge({ sources: this.sources }),
      onError: this.onError,
    });

    this.registry.set(remote, [...this.openOf({ remote }), channel]);
    transport.onClose({
      handler: () => {
        this.forget({ remote, channel });
      },
    });

    return channel;
  }

  /**
   * Closes the given channel of `remote`, or all of them, with `HOST_CLOSED` and forgets it. A channel that is
   * not one of `remote`'s is left alone.
   */
  disconnect(opts: IIPCServerDisconnectOptions): void {
    const { remote, channel } = opts;

    if (!channel) {
      this.closeAll({ remote, reason: IPCCloseReasons.HOST_CLOSED });

      return;
    }

    const held = this.registry.get(remote) ?? [];

    if (!held.includes(channel)) {
      return;
    }

    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
  }

  /**
   * Serves every handler of the sources on a channel the server did not open, such as the end a host hands a
   * remote; a command handled with its schema has its args validated there. The server does not hold the channel.
   */
  serve(opts: { channel: IIPCChannel }): void {
    const { channel } = opts;
    const { commands, events } = IPCServer.merge({ sources: this.sources });

    commands.forEach((binding) => {
      channel.bind(binding);
    });
    events.forEach((bindings) => {
      for (const binding of bindings) {
        channel.listen(binding);
      }
    });
  }

  /** Emits an event of the contract, its data typed by the entry, on every open channel. */
  broadcast<E extends IIPCEvent>(opts: IIPCEmitOptions<E>): void {
    const channels = this.channels;

    for (const channel of channels) {
      channel.emit(opts);
    }
  }

  /** Closes every channel with `HOST_CLOSED`. */
  close(): void {
    const remotes = [...this.registry.keys()];

    for (const remote of remotes) {
      this.closeAll({ remote, reason: IPCCloseReasons.HOST_CLOSED });
    }
  }

  private static merge(opts: { sources: readonly IIPCHandlerSource[] }): IIPCHandlerSource {
    const commands = new Map<string, IIPCCommandBinding>();
    const events = new Map<string, IIPCEventBinding[]>();

    for (const source of opts.sources) {
      source.commands.forEach((binding) => {
        if (commands.has(binding.command)) {
          throw IPCErrorFactory.create({
            code: IPCErrorCodes.COMMAND_DUPLICATE,
            message: `[IPCServer] command '${binding.command}' is served by two sources | serve each command from one source`,
          });
        }

        commands.set(binding.command, binding);
      });
      source.events.forEach((bindings, event) => {
        events.set(event, [...(events.get(event) ?? []), ...bindings]);
      });
    }

    return { commands, events };
  }

  private openOf(opts: { remote: string }): IIPCChannel[] {
    const held = this.registry.get(opts.remote) ?? [];

    return held.filter((channel) => {
      return channel.status !== IPCChannelStatuses.CLOSED;
    });
  }

  private forget(opts: { remote: string; channel: IIPCChannel }): void {
    const { remote, channel } = opts;
    const rest = (this.registry.get(remote) ?? []).filter((held) => {
      return held !== channel;
    });

    if (rest.length === 0) {
      this.registry.delete(remote);

      return;
    }

    this.registry.set(remote, rest);
  }

  private closeAll(opts: { remote: string; reason: TIPCCloseReason }): void {
    const held = this.registry.get(opts.remote) ?? [];

    this.registry.delete(opts.remote);

    for (const channel of held) {
      channel.close({ reason: opts.reason });
    }
  }
}
