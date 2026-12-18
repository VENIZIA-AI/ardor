import {
  ConstClass,
  DurationMultipliers,
  type IDuration,
  type TConstValue,
} from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import type { IIPCCarrier } from './carriers.ts';
import type { IIPCCommand, IIPCContract, IIPCEvent, TIPCEventData } from './contracts.ts';
import { IPCErrorCodes, IPCErrorFactory } from './error-codes.ts';
import {
  type IIPCEmitMessage,
  type IIPCErrorMessage,
  type IIPCInvokeMessage,
  type IIPCResultMessage,
  IPCMessageTypes,
  type TIPCMessage,
} from './messages.ts';
import { IPCRateCounter, IPCRateLimits, type TIPCRateLimit } from './rate-limit.ts';
import { IPCSchema } from './schema.ts';
import type {
  IIPCAuthorize,
  IIPCCommandBinding,
  IIPCHandlerSource,
  TIPCCommandHandler,
  TIPCEventHandler,
} from './server.ts';

/** Where a channel stands. */
export class IPCChannelStatuses extends ConstClass {
  static readonly CONNECTED = 'CONNECTED';
  /** Closed; `channel.reason` says why. */
  static readonly CLOSED = 'CLOSED';
}

/** One of the channel statuses. */
export type TIPCChannelStatus = TConstValue<typeof IPCChannelStatuses>;

/** Why a channel was closed. */
export class IPCCloseReasons extends ConstClass {
  /** This side closed the channel itself. */
  static readonly HOST_CLOSED = 'HOST_CLOSED';
  /** The other end, or its carrier, closed. */
  static readonly PEER_CLOSED = 'PEER_CLOSED';
}

/** One of the close reasons. */
export type TIPCCloseReason = TConstValue<typeof IPCCloseReasons>;

/** What `onError` receives: the other side, the error, and the event or command it came from. */
export interface IIPCErrorContext {
  remote: string;
  error: unknown;
  event?: string;
  command?: string;
}

/**
 * Hears the errors no caller sees: event data that fails its schema (the `422 ipc.invalid` naming the paths,
 * never the data), an event handler that throws or rejects, and a command handler that throws something
 * other than an IPC error (the caller still gets `500 ipc.handler_failed`), unless the channel closed and aborted
 * that handler. A throw from `onError` itself goes to the log, never back to `onError`.
 */
export type TIPCErrorHandler = (opts: IIPCErrorContext) => void;

/** Options of `IPCChannel`. */
export interface IIPCChannelOptions {
  /** The name of the other side. */
  remote: string;
  carrier: IIPCCarrier;
  /** Where the channel finds the schemas, by command and event name. */
  contract?: IIPCContract;
  /** The default `invoke` timeout; 10 s when absent. */
  timeout?: IDuration;
  /**
   * How many calls and events this side accepts from the other: a call over the limit is answered `429
   * ipc.rate_limited`, an event over it is dropped. 100 in each second when absent. A command's own `rateLimit`
   * replaces it for that command.
   */
  rateLimit?: TIPCRateLimit;
  /**
   * Validates, where the contract entry has a schema, the args of commands this side serves, the data
   * of events it receives: it adds the contract-wide checks, and the host sets it. A binding that carries its own
   * contract entry (`bind`) validates its args either way; nobody validates a result.
   * Without it, a command handled with its own `schema` (a controller route) still has its args validated.
   */
  isValidating?: boolean;
  /** Handlers served from the start. */
  commands?: IIPCHandlerSource;
  /**
   * Replaces the log: without it, those errors are logged under the scope `IPCChannel`, naming the remote and
   * the event or command, never the data. A failed command is answered either way.
   */
  onError?: TIPCErrorHandler;
}

/** Options of `IPCChannel.invoke`. */
export interface IIPCInvokeOptions {
  command: string;
  args?: unknown;
  /** Aborting it rejects the call at once with `499 ipc.cancelled`. */
  signal?: AbortSignal;
  /** Replaces the channel's timeout for this call. */
  timeout?: IDuration;
}

/** Options of `IPCChannel.handle`. */
export interface IIPCHandleOptions {
  command: string;
  handler: TIPCCommandHandler;
  authorize?: IIPCAuthorize;
}

/** Options of `IPCChannel.emit` and `IPCServer.broadcast`: an event entry of a contract and its data. */
export interface IIPCEmitOptions<E extends IIPCEvent = IIPCEvent> {
  configs: E;
  data: TIPCEventData<E>;
}

/** Options of `IPCChannel.listen`. */
export interface IIPCListenOptions {
  event: string;
  handler: TIPCEventHandler;
}

interface IPendingCall {
  command: string;
  resolve(value: unknown): void;
  reject(error: unknown): void;
  dispose(): void;
}

/** The `invoke` timeout of a channel that is given none, in milliseconds. */
export class IPCTimeouts extends ConstClass {
  static readonly DEFAULT_MS = 10 * DurationMultipliers.SECOND;
}

/** The logger scopes of the IPC layer. */
export class IPCLogScopes extends ConstClass {
  /** The logger scope of `IPCChannel`. */
  static readonly CHANNEL = 'IPCChannel';
}

/** One typed channel between two sides: commands with an answer, and events. */
export interface IIPCChannel {
  /** The name of the other side. */
  readonly remote: string;
  /** `CONNECTED` until the channel closes, from either end. */
  readonly status: TIPCChannelStatus;
  /** Why the channel was closed; `undefined` while it is open. */
  readonly reason: TIPCCloseReason | undefined;
  /**
   * Calls a command of the other side. Rejects with `503 ipc.channel_closed` at once when the channel is
   * not connected or closes while waiting, `499 ipc.cancelled` when the signal aborts, `504 ipc.timeout`
   * when no answer comes in time, and with the other side's error rebuilt from the wire otherwise.
   */
  invoke<R = unknown>(opts: IIPCInvokeOptions): Promise<R>;
  /** Serves a command; a second handler of the same command replaces the first. Nothing validates its args. */
  handle(opts: IIPCHandleOptions): void;
  /**
   * Serves a command the way a source feeds it: with its contract entry, whose args this side validates. A
   * controller route takes this path (`IPCServer.serve`); `handle` is the same without an entry.
   */
  bind(opts: IIPCCommandBinding): void;
  /** Sends an event of the contract, its data typed by the entry; fire and forget, dropped when the channel is closed. */
  emit<E extends IIPCEvent>(opts: IIPCEmitOptions<E>): void;
  /** Answers the function that removes the handler. */
  listen(opts: IIPCListenOptions): () => void;
  /**
   * Closes the channel and its carrier; every call still waiting rejects with `503 ipc.channel_closed` and no
   * queued event is dispatched any more.
   */
  close(opts: { reason: TIPCCloseReason }): void;
}

/** The channel over one carrier: commands with an answer, and events. */
export class IPCChannel implements IIPCChannel {
  /** The name of the other side. */
  readonly remote: string;

  private readonly carrier: IIPCCarrier;
  private readonly timeoutMs: number;
  private readonly isValidating: boolean;
  private readonly onError: TIPCErrorHandler | undefined;
  private readonly logger = LoggerFactory.getLogger([IPCLogScopes.CHANNEL]);
  private readonly commandEntries = new Map<string, IIPCCommand>();
  private readonly eventEntries = new Map<string, IIPCEvent>();
  private readonly commands = new Map<string, IIPCCommandBinding>();
  private readonly listeners = new Map<string, Set<TIPCEventHandler>>();
  private readonly pending = new Map<string, IPendingCall>();
  private readonly serving = new Set<AbortController>();
  private readonly unsubscribe: () => void;
  private readonly rate: IPCRateCounter;
  private readonly commandRates = new Map<string, IPCRateCounter>();
  private sequence = 0;
  private events: Promise<void> = Promise.resolve();
  private currentStatus: TIPCChannelStatus = IPCChannelStatuses.CONNECTED;
  private closeReason: TIPCCloseReason | undefined;

  constructor(opts: IIPCChannelOptions) {
    this.remote = opts.remote;
    this.carrier = opts.carrier;
    this.timeoutMs = IPCChannel.toMilliseconds({
      timeout: opts.timeout,
      fallback: IPCTimeouts.DEFAULT_MS,
    });
    this.isValidating = opts.isValidating === true;
    this.rate = new IPCRateCounter({ rateLimit: opts.rateLimit ?? IPCRateLimits.DEFAULT });
    this.onError = opts.onError;

    const commandEntries = Object.values(opts.contract?.commands ?? {});
    const eventEntries = Object.values(opts.contract?.events ?? {});

    for (const entry of commandEntries) {
      this.commandEntries.set(entry.command, entry);
    }

    for (const entry of eventEntries) {
      this.eventEntries.set(entry.event, entry);
    }

    opts.commands?.commands.forEach((binding) => {
      this.commands.set(binding.command, binding);
    });
    opts.commands?.events.forEach((bindings) => {
      for (const binding of bindings) {
        this.listen(binding);

        if (binding.schema) {
          this.eventEntries.set(binding.event, binding.schema);
        }
      }
    });

    const stopMessages = this.carrier.subscribe({
      handler: ({ message }) => {
        this.receive({ message });
      },
    });
    const stopClose = this.carrier.onClose({
      handler: () => {
        this.close({ reason: IPCCloseReasons.PEER_CLOSED });
      },
    });

    this.unsubscribe = () => {
      stopMessages();
      stopClose();
    };

    if (this.carrier.isClosed) {
      this.close({ reason: IPCCloseReasons.PEER_CLOSED });
    }
  }

  /** `CONNECTED` until the channel closes, from either end. */
  get status(): TIPCChannelStatus {
    return this.currentStatus;
  }

  /** Why the channel was closed; `undefined` while it is open. */
  get reason(): TIPCCloseReason | undefined {
    return this.closeReason;
  }

  /**
   * Calls a command of the other side. Rejects with `503 ipc.channel_closed` at once when the channel is
   * not connected or closes while waiting, `499 ipc.cancelled` when the signal aborts, `504 ipc.timeout`
   * when no answer comes in time, and with the other side's error rebuilt from the wire otherwise.
   */
  invoke<R = unknown>(opts: IIPCInvokeOptions): Promise<R> {
    const { command, args, signal } = opts;

    if (this.currentStatus !== IPCChannelStatuses.CONNECTED) {
      return Promise.reject(IPCErrorFactory.create({ code: IPCErrorCodes.CHANNEL_CLOSED }));
    }

    if (signal?.aborted) {
      return Promise.reject(IPCErrorFactory.create({ code: IPCErrorCodes.CANCELLED }));
    }

    this.sequence += 1;

    const id = String(this.sequence);
    const timeoutMs = IPCChannel.toMilliseconds({
      timeout: opts.timeout,
      fallback: this.timeoutMs,
    });

    return new Promise<R>((resolve, reject) => {
      const onAbort = (): void => {
        this.take({ id })?.reject(IPCErrorFactory.create({ code: IPCErrorCodes.CANCELLED }));
      };

      const timer = setTimeout(() => {
        this.take({ id })?.reject(IPCErrorFactory.create({ code: IPCErrorCodes.TIMEOUT }));
      }, timeoutMs);

      signal?.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, {
        command,
        resolve,
        reject,
        dispose: () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
        },
      });

      const message: IIPCInvokeMessage = { type: IPCMessageTypes.INVOKE, id, command, args };

      this.carrier.send({ message });
    });
  }

  /** Serves a command; a second handler of the same command replaces the first. */
  handle(opts: IIPCHandleOptions): void {
    this.commands.set(opts.command, {
      command: opts.command,
      handler: opts.handler,
      authorize: opts.authorize,
    });
  }

  /** Serves a command the way a source feeds it: with its contract entry, whose args this side validates. */
  bind(opts: IIPCCommandBinding): void {
    this.commands.set(opts.command, opts);
  }

  /** Sends an event of the contract, its data typed by the entry; fire and forget, dropped when the channel is closed. */
  emit<E extends IIPCEvent>(opts: IIPCEmitOptions<E>): void {
    if (this.currentStatus !== IPCChannelStatuses.CONNECTED) {
      return;
    }

    const message: IIPCEmitMessage = {
      type: IPCMessageTypes.EMIT,
      event: opts.configs.event,
      data: opts.data,
    };

    this.carrier.send({ message });
  }

  /** Answers the function that removes the handler. */
  listen(opts: IIPCListenOptions): () => void {
    const { event, handler } = opts;
    const handlers = this.listeners.get(event) ?? new Set<TIPCEventHandler>();

    handlers.add(handler);
    this.listeners.set(event, handlers);

    return () => {
      handlers.delete(handler);

      if (handlers.size === 0 && this.listeners.get(event) === handlers) {
        this.listeners.delete(event);
      }
    };
  }

  /**
   * Closes the channel and its carrier; every call still waiting rejects with `503 ipc.channel_closed` and no
   * queued event is dispatched any more. When the carrier closes from the other end, the channel closes with
   * `PEER_CLOSED`.
   */
  close(opts: { reason: TIPCCloseReason }): void {
    if (this.currentStatus === IPCChannelStatuses.CLOSED) {
      return;
    }

    this.currentStatus = IPCChannelStatuses.CLOSED;
    this.closeReason = opts.reason;
    this.unsubscribe();
    this.carrier.close();
    this.listeners.clear();

    const waiting = [...this.pending.keys()];

    for (const id of waiting) {
      this.take({ id })?.reject(IPCErrorFactory.create({ code: IPCErrorCodes.CHANNEL_CLOSED }));
    }

    for (const controller of this.serving) {
      controller.abort(IPCErrorFactory.create({ code: IPCErrorCodes.CHANNEL_CLOSED }));
    }

    this.serving.clear();
  }

  private static toMilliseconds(opts: {
    timeout: IDuration | undefined;
    fallback: number;
  }): number {
    const ms = DurationMultipliers.toMilliseconds(opts.timeout ?? null);

    return ms ?? opts.fallback;
  }

  private take(opts: { id: string }): IPendingCall | undefined {
    const call = this.pending.get(opts.id);

    if (!call) {
      return undefined;
    }

    this.pending.delete(opts.id);
    call.dispose();

    return call;
  }

  private receive(opts: { message: TIPCMessage }): void {
    const { message } = opts;

    switch (message.type) {
      case IPCMessageTypes.INVOKE: {
        this.serve({ message }).catch((error: unknown) => {
          this.log({ error, command: message.command, message: 'Serve failed' });
        });

        return;
      }
      case IPCMessageTypes.RESULT: {
        this.complete({ message });

        return;
      }
      case IPCMessageTypes.ERROR: {
        this.fail({ message });

        return;
      }
      case IPCMessageTypes.EMIT: {
        if (!this.rate.take()) {
          return;
        }

        const run = (): Promise<void> => {
          return this.dispatch({ message });
        };

        this.events = this.events.then(run, run);

        return;
      }
      default: {
        return;
      }
    }
  }

  private async serve(opts: { message: IIPCInvokeMessage }): Promise<void> {
    const { id, command, args } = opts.message;
    const controller = new AbortController();

    this.serving.add(controller);

    try {
      const result = await this.run({ command, args, signal: controller.signal });
      const reply: IIPCResultMessage = { type: IPCMessageTypes.RESULT, id, result };

      this.carrier.send({ message: reply });
    } catch (error) {
      const reply: IIPCErrorMessage = {
        type: IPCMessageTypes.ERROR,
        id,
        error: IPCErrorFactory.toWire({ error }),
      };

      this.carrier.send({ message: reply });

      if (!controller.signal.aborted && !IPCErrorFactory.isIPCError({ error })) {
        this.report({ error, command });
      }
    } finally {
      this.serving.delete(controller);
    }
  }

  private async run(opts: {
    command: string;
    args: unknown;
    signal: AbortSignal;
  }): Promise<unknown> {
    const { command, args, signal } = opts;
    const binding = this.commands.get(command);
    const entry = binding?.schema ?? this.commandEntries.get(command);
    const authorize = binding?.authorize ?? entry?.authorize;

    this.checkRate({ command, entry });

    if (!binding) {
      throw IPCErrorFactory.create({
        code: IPCErrorCodes.COMMAND_UNKNOWN,
        message: `[IPCChannel] no handler serves '${command}' | register a handler for it on the other side`,
      });
    }

    if (authorize && !authorize.remotes.includes(this.remote)) {
      throw IPCErrorFactory.create({
        code: IPCErrorCodes.COMMAND_FORBIDDEN,
        message: `[IPCChannel] remote '${this.remote}' may not call '${command}' | add it to authorize.remotes`,
      });
    }

    const value = await this.checkArgs({
      command,
      entry: this.isValidating ? entry : binding.schema,
      args,
    });
    const result = await binding.handler({ args: value, remote: this.remote, signal });

    return result;
  }

  private checkRate(opts: { command: string; entry: IIPCCommand | undefined }): void {
    const { command, entry } = opts;
    let counter = this.rate;

    if (entry?.rateLimit) {
      let own = this.commandRates.get(command);

      if (!own) {
        own = new IPCRateCounter({ rateLimit: entry.rateLimit });
        this.commandRates.set(command, own);
      }

      counter = own;
    }

    if (!counter.take()) {
      throw IPCErrorFactory.create({ code: IPCErrorCodes.RATE_LIMITED });
    }
  }

  private checkArgs(opts: {
    command: string;
    entry: IIPCCommand | undefined;
    args: unknown;
  }): Promise<unknown> {
    const { command, entry, args } = opts;
    const schema = entry?.request?.args;

    if (!schema) {
      return Promise.resolve(args);
    }

    return IPCSchema.validate({
      schema,
      value: args,
      subject: `args of command '${command}'`,
    });
  }

  /** Answers the checked data, or `undefined` once a failure went to `onError`. */
  private async checkEvent(opts: {
    event: string;
    data: unknown;
  }): Promise<{ value: unknown } | undefined> {
    const { event, data } = opts;
    const schema = this.isValidating ? this.eventEntries.get(event)?.schema : undefined;

    if (!schema) {
      return { value: data };
    }

    try {
      const value = await IPCSchema.validate({
        schema,
        value: data,
        subject: `data of event '${event}'`,
      });

      return { value };
    } catch (error) {
      this.report({ error, event });

      return undefined;
    }
  }

  /** Hands the error to `onError`, else to the log; a throw from `onError` goes to the log. */
  private report(opts: { error: unknown; event?: string; command?: string }): void {
    const { onError } = this;

    if (!onError) {
      this.log({ ...opts, message: 'Failed' });

      return;
    }

    try {
      onError({ remote: this.remote, ...opts });
    } catch (error) {
      this.log({ ...opts, error, message: 'onError threw' });
    }
  }

  /** Names the remote and the event or command, never the data. */
  private log(opts: { message: string; error: unknown; event?: string; command?: string }): void {
    const { message, error, event, command } = opts;
    const subject = event === undefined ? `command '${command}'` : `event '${event}'`;

    this.logger.error(
      '%s | Remote: %s | Subject: %s | Error: %o',
      message,
      this.remote,
      subject,
      error,
    );
  }

  private complete(opts: { message: IIPCResultMessage }): void {
    const { id, result } = opts.message;
    const call = this.take({ id });

    if (!call) {
      return;
    }

    call.resolve(result);
  }

  private fail(opts: { message: IIPCErrorMessage }): void {
    const { id, error } = opts.message;

    this.take({ id })?.reject(IPCErrorFactory.fromWire({ error }));
  }

  private async dispatch(opts: { message: IIPCEmitMessage }): Promise<void> {
    const { event, data } = opts.message;
    const handlers = this.listeners.get(event);

    if (!handlers || handlers.size === 0) {
      return;
    }

    const checked = await this.checkEvent({ event, data });

    if (!checked || this.currentStatus !== IPCChannelStatuses.CONNECTED) {
      return;
    }

    const targets = [...handlers];

    for (const handler of targets) {
      Promise.resolve()
        .then(() => {
          return handler({ remote: this.remote, data: checked.value });
        })
        .catch((error: unknown) => {
          this.report({ error, event });
        });
    }
  }
}
