import {
  ConstClass,
  DurationMultipliers,
  type IDuration,
  type TConstValue,
} from '@venizia/ignis-helpers/common';
import { Execution } from '@venizia/ignis-helpers/core';
import type { ApplicationError } from '@venizia/ignis-inversion';
import type { IIPCCarrier } from './ipc-carriers';
import type { IIPCCommand, IIPCContract, IIPCEvent } from './ipc-contracts';
import { IPCErrorCodes, IPCErrors } from './ipc-error-codes';
import {
  type IIPCEmitMessage,
  type IIPCErrorMessage,
  type IIPCInvokeMessage,
  type IIPCResultMessage,
  IPCMessageTypes,
  type TIPCMessage,
} from './ipc-messages';
import { IPCSchemas, type TIPCSchemaResult } from './ipc-schema';
import type {
  IIPCAuthorize,
  IIPCCommandBinding,
  IIPCHandlerSource,
  TIPCCommandHandler,
  TIPCEventHandler,
} from './ipc-server';

/** Where a channel stands. */
export class IPCChannelStatuses extends ConstClass {
  /** The carrier is handed over, the other side has not answered yet. */
  static readonly CONNECTING = 'CONNECTING';
  static readonly CONNECTED = 'CONNECTED';
  /** The handshake failed; `channel.error` says why. */
  static readonly ERROR = 'ERROR';
  /** Closed; `channel.reason` says why. */
  static readonly CLOSED = 'CLOSED';
}

/** One of the channel statuses. */
export type TIPCChannelStatus = TConstValue<typeof IPCChannelStatuses>;

/** Why a channel was closed. */
export class IPCCloseReasons extends ConstClass {
  static readonly HOST_CLOSED = 'HOST_CLOSED';
  /** A new channel of the same remote took its place. */
  static readonly REPLACED = 'REPLACED';
  static readonly PING_TIMEOUT = 'PING_TIMEOUT';
}

/** One of the close reasons. */
export type TIPCCloseReason = TConstValue<typeof IPCCloseReasons>;

/** Which side of the channel this end is: the host is the parent, the remote the child. */
export class IPCChannelSides extends ConstClass {
  static readonly PARENT = 'PARENT';
  static readonly CHILD = 'CHILD';
}

/** One of the channel sides. */
export type TIPCChannelSide = TConstValue<typeof IPCChannelSides>;

/** Options of `IPCChannel`. */
export interface IIPCChannelOptions {
  /** The name of the other side. */
  remote: string;
  side: TIPCChannelSide;
  carrier: IIPCCarrier;
  /** Where the channel finds the schemas, by command and event name. */
  contract?: IIPCContract;
  /** The default `invoke` timeout; 10 s when absent. */
  timeout?: IDuration;
  /**
   * Validates, where the contract entry has a schema, the args of commands this side serves, the data
   * of events it receives and the results of commands it invoked. The host sets it; the remote does not.
   */
  isValidating?: boolean;
  /** Handlers served from the start. */
  commands?: IIPCHandlerSource;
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

/** Options of `IPCChannel.emit`. */
export interface IIPCEmitOptions {
  event: string;
  data?: unknown;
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

const DEFAULT_TIMEOUT_MS = 10 * DurationMultipliers.SECOND;

const LOG_SCOPE = 'IPCChannel';

/** One typed channel between two sides: commands with an answer, and events. */
export class IPCChannel {
  readonly remote: string;
  readonly side: TIPCChannelSide;

  private readonly carrier: IIPCCarrier;
  private readonly timeoutMs: number;
  private readonly isValidating: boolean;
  private readonly commandEntries = new Map<string, IIPCCommand>();
  private readonly eventEntries = new Map<string, IIPCEvent>();
  private readonly commands = new Map<string, IIPCCommandBinding>();
  private readonly listeners = new Map<string, Set<TIPCEventHandler>>();
  private readonly pending = new Map<string, IPendingCall>();
  private readonly serving = new Set<AbortController>();
  private readonly unsubscribe: () => void;
  private sequence = 0;
  private events: Promise<void> = Promise.resolve();
  private currentStatus: TIPCChannelStatus = IPCChannelStatuses.CONNECTED;
  private closeReason: TIPCCloseReason | undefined;
  private failure: ApplicationError | undefined;

  constructor(opts: IIPCChannelOptions) {
    this.remote = opts.remote;
    this.side = opts.side;
    this.carrier = opts.carrier;
    this.timeoutMs = IPCChannel.toMilliseconds({
      timeout: opts.timeout,
      fallback: DEFAULT_TIMEOUT_MS,
    });
    this.isValidating = opts.isValidating === true;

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

    const stopMessages = this.carrier.subscribe((message) => {
      this.receive({ message });
    });
    const stopClose = this.carrier.onClose(() => {
      this.close({ reason: IPCCloseReasons.HOST_CLOSED });
    });

    this.unsubscribe = () => {
      stopMessages();
      stopClose();
    };
  }

  get status(): TIPCChannelStatus {
    return this.currentStatus;
  }

  /** Why the channel was closed; `undefined` while it is open. */
  get reason(): TIPCCloseReason | undefined {
    return this.closeReason;
  }

  /** Why the handshake failed; `undefined` unless the status is `ERROR`. */
  get error(): ApplicationError | undefined {
    return this.failure;
  }

  /**
   * Calls a command of the other side. Rejects with `503 ipc.channel_closed` at once when the channel is
   * not connected or closes while waiting, `499 ipc.cancelled` when the signal aborts, `504 ipc.timeout`
   * when no answer comes in time, and with the other side's error rebuilt from the wire otherwise.
   */
  invoke<R = unknown>(opts: IIPCInvokeOptions): Promise<R> {
    const { command, args, signal } = opts;

    if (this.currentStatus !== IPCChannelStatuses.CONNECTED) {
      return Promise.reject(IPCErrors.create({ code: IPCErrorCodes.CHANNEL_CLOSED }));
    }

    if (signal?.aborted) {
      return Promise.reject(IPCErrors.create({ code: IPCErrorCodes.CANCELLED }));
    }

    this.sequence += 1;

    const id = String(this.sequence);
    const timeoutMs = IPCChannel.toMilliseconds({
      timeout: opts.timeout,
      fallback: this.timeoutMs,
    });

    return new Promise<R>((resolve, reject) => {
      const onAbort = (): void => {
        this.take({ id })?.reject(IPCErrors.create({ code: IPCErrorCodes.CANCELLED }));
      };

      const timer = setTimeout(() => {
        this.take({ id })?.reject(IPCErrors.create({ code: IPCErrorCodes.TIMEOUT }));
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

      this.carrier.send(message);
    });
  }

  /** Serves a command; a second handler of the same command replaces the first. */
  handle(opts: IIPCHandleOptions): void {
    this.commands.set(opts.command, opts);
  }

  /** Sends an event; fire and forget, dropped when the channel is not connected. */
  emit(opts: IIPCEmitOptions): void {
    if (this.currentStatus !== IPCChannelStatuses.CONNECTED) {
      return;
    }

    const message: IIPCEmitMessage = {
      type: IPCMessageTypes.EMIT,
      event: opts.event,
      data: opts.data,
    };

    this.carrier.send(message);
  }

  /** Answers the function that removes the handler. */
  listen(opts: IIPCListenOptions): () => void {
    const { event, handler } = opts;
    const handlers = this.listeners.get(event) ?? new Set<TIPCEventHandler>();

    handlers.add(handler);
    this.listeners.set(event, handlers);

    return () => {
      handlers.delete(handler);
    };
  }

  /**
   * Closes the channel and its carrier; every call still waiting rejects with `503 ipc.channel_closed`. When
   * the carrier closes from the other end, the channel closes with `HOST_CLOSED`.
   */
  close(opts: { reason: TIPCCloseReason }): void {
    if (this.currentStatus === IPCChannelStatuses.CLOSED) {
      return;
    }

    this.currentStatus = IPCChannelStatuses.CLOSED;
    this.closeReason = opts.reason;
    this.unsubscribe();
    this.carrier.close();

    const waiting = [...this.pending.keys()];

    for (const id of waiting) {
      this.take({ id })?.reject(IPCErrors.create({ code: IPCErrorCodes.CHANNEL_CLOSED }));
    }

    for (const controller of this.serving) {
      controller.abort(IPCErrors.create({ code: IPCErrorCodes.CHANNEL_CLOSED }));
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
        Execution.fireAndForget({ scope: LOG_SCOPE, execution: this.serve({ message }) });

        return;
      }
      case IPCMessageTypes.RESULT: {
        Execution.fireAndForget({ scope: LOG_SCOPE, execution: this.complete({ message }) });

        return;
      }
      case IPCMessageTypes.ERROR: {
        this.fail({ message });

        return;
      }
      case IPCMessageTypes.EMIT: {
        const task = this.events.then(() => {
          return this.dispatch({ message });
        });

        Execution.fireAndForget({ scope: LOG_SCOPE, execution: task });
        this.events = task.then(
          () => {
            return undefined;
          },
          () => {
            return undefined;
          },
        );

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

      this.carrier.send(reply);
    } catch (error) {
      const reply: IIPCErrorMessage = {
        type: IPCMessageTypes.ERROR,
        id,
        error: IPCErrors.toWire({ error }),
      };

      this.carrier.send(reply);

      if (!IPCErrors.isIPCError({ error })) {
        throw error;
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

    if (!binding) {
      throw IPCErrors.create({
        code: IPCErrorCodes.COMMAND_UNKNOWN,
        message: `[IPCChannel] no handler serves '${command}' | register a handler for it on the other side`,
      });
    }

    if (authorize && !authorize.remotes.includes(this.remote)) {
      throw IPCErrors.create({
        code: IPCErrorCodes.COMMAND_FORBIDDEN,
        message: `[IPCChannel] remote '${this.remote}' may not call '${command}' | add it to authorize.remotes`,
      });
    }

    const value = await this.checkArgs({ command, entry, args });
    const result = await binding.handler({ args: value, remote: this.remote, signal });

    return result;
  }

  private checkArgs(opts: {
    command: string;
    entry: IIPCCommand | undefined;
    args: unknown;
  }): Promise<unknown> {
    const { command, entry, args } = opts;
    const schema = this.isValidating ? entry?.request?.args : undefined;

    if (!schema) {
      return Promise.resolve(args);
    }

    return IPCSchemas.validate({
      schema,
      value: args,
      subject: `args of command '${command}'`,
    });
  }

  private async checkEvent(opts: {
    event: string;
    data: unknown;
  }): Promise<TIPCSchemaResult<unknown>> {
    const { event, data } = opts;
    const schema = this.isValidating ? this.eventEntries.get(event)?.schema : undefined;

    if (!schema) {
      return { value: data };
    }

    const result = await schema['~standard'].validate(data);

    return result;
  }

  private async complete(opts: { message: IIPCResultMessage }): Promise<void> {
    const { id, result } = opts.message;
    const call = this.take({ id });

    if (!call) {
      return;
    }

    const schema = this.isValidating
      ? this.commandEntries.get(call.command)?.response.schema
      : undefined;

    if (!schema) {
      call.resolve(result);

      return;
    }

    try {
      const value = await IPCSchemas.validate({
        schema,
        value: result,
        subject: `result of command '${call.command}'`,
      });

      call.resolve(value);
    } catch (error) {
      call.reject(error);
    }
  }

  private fail(opts: { message: IIPCErrorMessage }): void {
    const { id, error } = opts.message;

    this.take({ id })?.reject(IPCErrors.fromWire({ error }));
  }

  private async dispatch(opts: { message: IIPCEmitMessage }): Promise<void> {
    const { event, data } = opts.message;
    const handlers = this.listeners.get(event);

    if (!handlers || handlers.size === 0) {
      return;
    }

    const checked = await this.checkEvent({ event, data });

    if (checked.issues !== undefined) {
      return;
    }

    const targets = [...handlers];

    for (const handler of targets) {
      const execution = Promise.resolve().then(() => {
        return handler({ remote: this.remote, data: checked.value });
      });

      Execution.fireAndForget({ scope: LOG_SCOPE, execution });
    }
  }
}
