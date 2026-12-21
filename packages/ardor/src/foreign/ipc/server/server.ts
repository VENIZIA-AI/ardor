import type { IDuration, TToggle, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { ForeignCommands } from '../../wire/common/constants/index.ts';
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
import {
  type IIPCCommand,
  type IIPCCommandDescription,
  type IIPCContract,
  type IIPCContractDescription,
  type IIPCEvent,
  type IIPCEventDescription,
  IPCContract,
  type TIPCJSONSchema,
} from '../contracts/contract.ts';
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

/** What `IPCServer.describe` answers, and what a remote that asks `foreign.describe` gets (without `callers`). */
export interface IIPCServerDescription {
  /** The shell's own contract; absent when the server has none. */
  host?: IIPCContractDescription;
  /** The remotes that state a contract and are mounted, by their list name. */
  remotes: Record<string, IIPCContractDescription>;
}

/** The longest description of a remote the host keeps, as JSON text: a frame is untrusted. */
const MAX_DESCRIPTION_LENGTH = 65_536;

const isObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const toText = (value: unknown): string | undefined => {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
};

/** A JSON Schema is a plain object or `true`; an absent one means any value. */
const toSchema = (value: unknown): TIPCJSONSchema | undefined => {
  return value === undefined || value === true ? true : isObject(value) ? value : undefined;
};

const toCommand = (value: unknown): IIPCCommandDescription | undefined => {
  if (!isObject(value)) {
    return undefined;
  }

  const name = toText(value.name);
  const description = toText(value.description);
  const output = toSchema(value.output);
  const input = value.input === undefined ? undefined : toSchema(value.input);
  const { callers } = value;
  const isCallersValid =
    callers === undefined ||
    (Array.isArray(callers) &&
      callers.every((caller) => {
        return typeof caller === 'string';
      }));

  if (
    name === undefined ||
    description === undefined ||
    output === undefined ||
    (input === undefined && value.input !== undefined) ||
    !isCallersValid
  ) {
    return undefined;
  }

  return {
    name,
    description,
    ...(input !== undefined && { input }),
    output,
    ...(Array.isArray(callers) && { callers: callers.map(String) }),
  };
};

const toEvent = (value: unknown): IIPCEventDescription | undefined => {
  if (!isObject(value)) {
    return undefined;
  }

  const name = toText(value.name);
  const description = toText(value.description);
  const data = toSchema(value.data);

  return name === undefined || description === undefined || data === undefined
    ? undefined
    : { name, description, data };
};

const toList = <T>(opts: {
  value: unknown;
  convert: (value: unknown) => T | undefined;
}): T[] | undefined => {
  const { value, convert } = opts;

  if (!Array.isArray(value)) {
    return undefined;
  }

  const items = value.map(convert);

  return items.every((item) => {
    return item !== undefined;
  })
    ? items
    : undefined;
};

/**
 * Reads what an untrusted remote answered as a description: a JSON round trip (a cycle or a BigInt makes `JSON.stringify` throw, so `discover` rejects),
 * at most `MAX_DESCRIPTION_LENGTH` characters, then a new object of the known fields only.
 */
const toDescription = (value: unknown): IIPCContractDescription | undefined => {
  const text = JSON.stringify(value);

  if (text === undefined || text.length > MAX_DESCRIPTION_LENGTH) {
    return undefined;
  }

  const copy: unknown = JSON.parse(text);

  if (!isObject(copy)) {
    return undefined;
  }

  const version = toText(copy.version);
  const description = toText(copy.description);
  const commands = toList({ value: copy.commands, convert: toCommand });
  const events = toList({ value: copy.events, convert: toEvent });

  return version === undefined ||
    description === undefined ||
    commands === undefined ||
    events === undefined
    ? undefined
    : { version, description, commands, events };
};

/** What `remote` may read of a description: only the commands it may call, and never who may call them. */
const redact = (opts: {
  description: IIPCContractDescription;
  remote?: string;
}): IIPCContractDescription => {
  const { description, remote } = opts;

  return {
    ...description,
    commands: description.commands
      .filter((entry) => {
        return (
          remote === undefined || entry.callers === undefined || entry.callers.includes(remote)
        );
      })
      .map(({ callers: _callers, ...entry }) => {
        return entry;
      }),
  };
};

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
  /**
   * Serves `ForeignCommands.DESCRIBE` on every channel. `{ use: false }` turns it off; `canFrameSeeRemotes`
   * lets a framed page read the other remotes too, where by default it reads only the shell.
   * @default { use: true }
   */
  describe?: TToggle<{ canFrameSeeRemotes?: boolean }>;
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
  /** The remote runs in a frame, which is untrusted: it reads the other remotes only when the server allows it. */
  isFrame?: boolean;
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
  /**
   * The shell's contract and the description of every mounted remote that stated one, `callers` included. A remote's
   * description appears shortly after the mount, not when `mount` returns.
   */
  describe(): IIPCServerDescription;
  /**
   * Asks the remote end of a channel this server opened for its description (`foreign.describe`) and keeps it
   * under the remote's name until the channel closes. Rejects when the remote gives none, or one of the wrong shape or too large (`422 ipc.invalid`).
   */
  discover(opts: { channel: IIPCChannel }): Promise<void>;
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
  private readonly isDescribing: boolean;
  private readonly canFrameSeeRemotes: boolean;
  private readonly registry = new Map<string, IIPCChannel[]>();
  private readonly descriptions = new Map<IIPCChannel, IIPCContractDescription>();

  constructor(opts: IIPCServerOptions = {}) {
    if (opts.timeout) {
      ForeignDurations.check({ name: 'IPCServer', option: 'the timeout', value: opts.timeout });
    }

    this.contract = opts.contract;
    this.timeout = opts.timeout;
    this.rateLimit = opts.rateLimit;
    this.onError = opts.onError;
    this.isDescribing = opts.describe?.use !== false;
    this.canFrameSeeRemotes =
      opts.describe?.use === true && opts.describe.canFrameSeeRemotes === true;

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
    const merged = IPCServer.merge({ sources: this.sources });
    const commands: IIPCHandlerSource = this.isDescribing
      ? {
          events: merged.events,
          commands: new Map([
            ...merged.commands,
            [
              ForeignCommands.DESCRIBE,
              {
                command: ForeignCommands.DESCRIBE,
                handler: (context: IIPCCommandContext) => {
                  return this.answer({ remote: context.remote, isFrame: opts.isFrame === true });
                },
              },
            ],
          ]),
        }
      : merged;

    const channel: IIPCChannel = new IPCChannel({
      remote,
      transport,
      contract: this.contract,
      timeout: opts.timeout ?? this.timeout,
      rateLimit: opts.rateLimit ?? this.rateLimit,
      isValidating: true,
      commands,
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

  /**
   * The shell's contract and the description of every mounted remote that stated one, `callers` included. A remote's
   * description appears shortly after the mount, not when `mount` returns.
   */
  describe(): IIPCServerDescription {
    const remotes: Record<string, IIPCContractDescription> = {};

    for (const [remote, held] of this.registry) {
      for (const channel of held) {
        const description = this.descriptions.get(channel);

        if (description && channel.status !== IPCChannelStatuses.CLOSED) {
          remotes[remote] ??= description;
        }
      }
    }

    return this.contract
      ? { host: IPCContract.describe({ contract: this.contract }), remotes }
      : { remotes };
  }

  /**
   * Asks the remote end of a channel this server opened for its description (`foreign.describe`) and keeps it
   * under the remote's name until the channel closes. Rejects when the remote gives none, or one of the wrong shape or too large (`422 ipc.invalid`).
   */
  async discover(opts: { channel: IIPCChannel }): Promise<void> {
    const { channel } = opts;
    const answer: unknown = await channel.invoke({ command: ForeignCommands.DESCRIBE });
    const description = toDescription(answer);

    if (!description) {
      throw IPCErrorFactory.create({
        code: IPCErrorCodes.INVALID,
        message: `[IPCServer] the description of '${channel.remote}' has the wrong shape or is too large | send what IPCContract.describe answers`,
      });
    }

    if (channel.status !== IPCChannelStatuses.CLOSED) {
      this.descriptions.set(channel, description);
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

  private answer(opts: { remote: string; isFrame: boolean }): IIPCServerDescription {
    const { remote, isFrame } = opts;
    const { host, remotes } = this.describe();
    const others = Object.entries(remotes).filter(([name]) => {
      return name !== remote && (!isFrame || this.canFrameSeeRemotes);
    });

    return {
      ...(host && { host: redact({ description: host, remote }) }),
      remotes: Object.fromEntries(
        others.map(([name, description]) => {
          return [name, redact({ description, remote })];
        }),
      ),
    };
  }

  private openOf(opts: { remote: string }): IIPCChannel[] {
    const held = this.registry.get(opts.remote) ?? [];

    return held.filter((channel) => {
      return channel.status !== IPCChannelStatuses.CLOSED;
    });
  }

  private forget(opts: { remote: string; channel: IIPCChannel }): void {
    const { remote, channel } = opts;
    this.descriptions.delete(channel);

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
