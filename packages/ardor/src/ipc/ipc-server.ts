import type { IDuration, TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  type IIPCEmitOptions,
  IPCChannel,
  IPCChannelSides,
  IPCChannelStatuses,
  IPCCloseReasons,
  type TIPCChannelSide,
  type TIPCCloseReason,
  type TIPCErrorHandler,
} from './ipc-channel';
import type { IIPCCarrier } from './ipc-carriers';
import type { IIPCCommand, IIPCContract, IIPCEvent } from './ipc-contracts';
import { IPCErrorCodes, IPCErrors } from './ipc-error-codes';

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
  /** Handed to every channel: hears the errors no caller sees (see `TIPCErrorHandler`). */
  onError?: TIPCErrorHandler;
}

/** Options of `IPCServer.connect`. */
export interface IIPCServerConnectOptions {
  remote: string;
  carrier: IIPCCarrier;
  /** The server's own side; `PARENT` (the host) when absent, and only the parent validates. */
  side?: TIPCChannelSide;
}

/** Options of `IPCServer.disconnect`. */
export interface IIPCServerDisconnectOptions {
  remote: string;
  /** The one channel to close; every channel of `remote` when absent. */
  channel?: IPCChannel;
}

/** The channels of one side, one per connect, each serving every handler of the sources. */
export class IPCServer {
  private readonly sources: IIPCHandlerSource[] = [];
  private readonly contract: IIPCContract | undefined;
  private readonly timeout: IDuration | undefined;
  private readonly onError: TIPCErrorHandler | undefined;
  private readonly registry = new Map<string, IPCChannel[]>();

  constructor(opts: IIPCServerOptions = {}) {
    this.contract = opts.contract;
    this.timeout = opts.timeout;
    this.onError = opts.onError;

    const sources = opts.sources ?? [];

    for (const source of sources) {
      this.addSource({ source });
    }
  }

  /** Every open channel the server holds. */
  get channels(): readonly IPCChannel[] {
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
   * Opens a new channel to `remote`, one per mount: other open channels of the same remote stay open. The
   * server forgets the channel once it closes, from either end.
   */
  connect(opts: IIPCServerConnectOptions): IPCChannel {
    const { remote, carrier } = opts;
    const side = opts.side ?? IPCChannelSides.PARENT;
    const channel = new IPCChannel({
      remote,
      carrier,
      contract: this.contract,
      timeout: this.timeout,
      isValidating: side === IPCChannelSides.PARENT,
      commands: IPCServer.merge({ sources: this.sources }),
      onError: this.onError,
    });

    this.registry.set(remote, [...this.openOf({ remote }), channel]);
    carrier.onClose(() => {
      this.forget({ remote, channel });
    });

    return channel;
  }

  /** The newest open channel of `remote`. */
  channel(opts: { remote: string }): IPCChannel | undefined {
    return this.openOf(opts).at(-1);
  }

  /** Closes the given channel of `remote`, or all of them, with `HOST_CLOSED` and forgets it. */
  disconnect(opts: IIPCServerDisconnectOptions): void {
    const { remote, channel } = opts;

    if (!channel) {
      this.closeAll({ remote, reason: IPCCloseReasons.HOST_CLOSED });

      return;
    }

    channel.close({ reason: IPCCloseReasons.HOST_CLOSED });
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
          throw IPCErrors.create({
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

  private openOf(opts: { remote: string }): IPCChannel[] {
    const held = this.registry.get(opts.remote) ?? [];

    return held.filter((channel) => {
      return channel.status !== IPCChannelStatuses.CLOSED;
    });
  }

  private forget(opts: { remote: string; channel: IPCChannel }): void {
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
