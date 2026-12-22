import type { IDuration } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { ForeignScopes } from '../../wire/common/constants/index.ts';
import { ForeignDurations } from '../../wire/durations.ts';
import {
  IPCChannelStatuses,
  IPCCloseReasons,
  IPCErrorCodes,
  IPCLogScopes,
  IPCMessageTypes,
  IPCRateLimits,
  IPCScopeModes,
  IPCTimeouts,
  IPCVias,
} from '../common/constants/index.ts';
import { IPCErrorFactory } from '../common/errors.ts';
import type {
  IIPCChannel,
  IIPCChannelOptions,
  IIPCEmitMessage,
  IIPCEmitOptions,
  IIPCErrorMessage,
  IIPCHandleOptions,
  IIPCInvokeMessage,
  IIPCInvokeOptions,
  IIPCListenOptions,
  IIPCResultMessage,
  TIPCChannelStatus,
  TIPCCloseReason,
  TIPCErrorHandler,
  TIPCGrants,
  TIPCMessage,
  TIPCVia,
} from '../common/types.ts';
import type { IIPCCommand, IIPCEvent, IIPCScope } from '../contracts/contract.ts';
import { IPCContract } from '../contracts/contract.ts';
import { IPCSchema } from '../contracts/schema.ts';
import type {
  IIPCCommandBinding,
  IIPCCommandContext,
  IIPCEventBinding,
  IIPCEventContext,
} from '../server/server.ts';
import type { IIPCTransport } from '../transports/transport.ts';
import { IPCRateCounter } from './rate-limit.ts';
import { IPCTransfer } from './transfer.ts';

interface IPendingCall {
  command: string;
  resolve(value: unknown): void;
  reject(error: unknown): void;
  dispose(): void;
}

/** The channel over one transport: commands with an answer, and events. */
export class IPCChannel implements IIPCChannel {
  /** The name of the other side. */
  readonly remote: string;

  private readonly name: string;
  private readonly via: TIPCVia;
  private readonly grants: TIPCGrants | undefined;
  private readonly transport: IIPCTransport;
  private readonly timeoutMs: number;
  private readonly isValidating: boolean;
  private readonly onError: TIPCErrorHandler | undefined;
  private readonly logger = LoggerFactory.getLogger([IPCLogScopes.CHANNEL]);
  private readonly commandEntries = new Map<string, IIPCCommand>();
  private readonly commands = new Map<string, IIPCCommandBinding>();
  private readonly listeners = new Map<string, Set<IIPCEventBinding>>();
  private readonly pending = new Map<string, IPendingCall>();
  private readonly serving = new Set<AbortController>();
  private readonly unsubscribe: () => void;
  private readonly rate: IPCRateCounter;
  private readonly commandRates = new Map<string, IPCRateCounter>();
  private sequence = 0;
  /** A reloaded frame opens a new channel: a late answer to an old call carries another prefix and finds no call. */
  private readonly idPrefix = Math.random().toString(36).slice(2, 8);
  private events: Promise<void> = Promise.resolve();
  private currentStatus: TIPCChannelStatus = IPCChannelStatuses.CONNECTED;
  private closeReason: TIPCCloseReason | undefined;

  constructor(opts: IIPCChannelOptions) {
    this.remote = opts.remote;
    this.name = opts.name ?? ForeignScopes.HOST;
    this.via = opts.via ?? IPCVias.HOST;
    this.grants = opts.grants;
    this.transport = opts.transport;
    this.timeoutMs = IPCChannel.toMilliseconds({
      name: opts.remote,
      timeout: opts.timeout,
      fallback: IPCTimeouts.DEFAULT_MS,
    });
    this.isValidating = opts.isValidating === true;
    this.rate = new IPCRateCounter({ rateLimit: opts.rateLimit ?? IPCRateLimits.DEFAULT });
    this.onError = opts.onError;

    const commandEntries = Object.values(opts.contract?.commands ?? {});

    for (const entry of commandEntries) {
      this.commandEntries.set(entry.command, entry);
    }

    opts.commands?.commands.forEach((binding) => {
      this.commands.set(binding.command, binding);
    });
    opts.commands?.events.forEach((bindings) => {
      for (const binding of bindings) {
        this.listen(binding);
      }
    });

    const stopMessages = this.transport.subscribe({
      handler: ({ message }) => {
        this.receive({ message });
      },
    });
    const stopClose = this.transport.onClose({
      handler: () => {
        this.close({ reason: IPCCloseReasons.TARGET_CLOSED });
      },
    });

    this.unsubscribe = () => {
      stopMessages();
      stopClose();
    };

    if (this.transport.isClosed) {
      this.close({ reason: IPCCloseReasons.TARGET_CLOSED });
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

    const id = `${this.idPrefix}.${this.sequence}`;
    let timeoutMs: number;

    try {
      timeoutMs = IPCChannel.toMilliseconds({
        name: this.remote,
        timeout: opts.timeout,
        fallback: this.timeoutMs,
      });
    } catch (error) {
      return Promise.reject(error);
    }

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

      this.transport.send({ message, transfer: opts.transfer });
    });
  }

  /** Serves a command; a second handler of the same command replaces the first. Throws `422 ipc.invalid` for an invalid `scope`. */
  handle(opts: IIPCHandleOptions): void {
    this.assertScope({ command: opts.command, scope: opts.scope });
    this.commands.set(opts.command, {
      command: opts.command,
      handler: opts.handler,
      scope: opts.scope,
    });
  }

  /** Serves a command the way a source feeds it: with its contract entry, whose args this side validates. */
  bind(opts: IIPCCommandBinding): void {
    this.assertScope({ command: opts.command, scope: opts.scope ?? opts.schema?.scope });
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

    this.transport.send({ message });
  }

  /**
   * Listens to an event, given as its contract entry; answers the function that removes the handler. On the host,
   * data the schema of the entry refuses does not reach the handler and goes to `onError`; a remote checks nothing.
   */
  listen<E extends IIPCEvent>(opts: IIPCListenOptions<E>): () => void;
  listen(opts: IIPCEventBinding): () => void {
    const { configs, handler } = opts;
    const { event } = configs;
    const listeners = this.listeners.get(event) ?? new Set<IIPCEventBinding>();
    const listener = { configs, handler };

    listeners.add(listener);
    this.listeners.set(event, listeners);

    return () => {
      listeners.delete(listener);

      if (listeners.size === 0 && this.listeners.get(event) === listeners) {
        this.listeners.delete(event);
      }
    };
  }

  /**
   * Closes the channel and its transport; every call still waiting rejects with `503 ipc.channel_closed` and no
   * queued event is dispatched any more. When the transport closes from the other end, the channel closes with
   * `TARGET_CLOSED`.
   */
  close(opts: { reason: TIPCCloseReason }): void {
    if (this.currentStatus === IPCChannelStatuses.CLOSED) {
      return;
    }

    this.currentStatus = IPCChannelStatuses.CLOSED;
    this.closeReason = opts.reason;
    this.unsubscribe();
    this.transport.close();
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
    name: string;
  }): number {
    if (opts.timeout === undefined) {
      return opts.fallback;
    }

    return ForeignDurations.check({
      name: opts.name,
      option: 'the timeout',
      value: opts.timeout,
    });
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
        this.take({ id: message.id })?.resolve(message.result);

        return;
      }
      case IPCMessageTypes.ERROR: {
        this.take({ id: message.id })?.reject(IPCErrorFactory.fromWire({ error: message.error }));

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
      const result = await this.run({
        id,
        command,
        args,
        requestedAt: Date.now(),
        signal: controller.signal,
      });
      const isMoved = result instanceof IPCTransfer;
      const reply: IIPCResultMessage = {
        type: IPCMessageTypes.RESULT,
        id,
        result: isMoved ? result.result : result,
      };

      this.transport.send({ message: reply, transfer: isMoved ? result.transfer : undefined });
    } catch (error) {
      const reply: IIPCErrorMessage = {
        type: IPCMessageTypes.ERROR,
        id,
        error: IPCErrorFactory.toWire({ error }),
      };

      this.transport.send({ message: reply });

      if (!controller.signal.aborted && !IPCErrorFactory.isIPCError({ error })) {
        this.report({ error, command });
      }
    } finally {
      this.serving.delete(controller);
    }
  }

  private async run(opts: {
    id: string;
    command: string;
    args: unknown;
    requestedAt: number;
    signal: AbortSignal;
  }): Promise<unknown> {
    const { id, command, args, requestedAt, signal } = opts;
    const binding = this.commands.get(command);
    const entry = binding?.schema ?? this.commandEntries.get(command);
    const scope = binding?.scope ?? entry?.scope;

    this.checkRate({ command, entry });

    if (!binding) {
      throw IPCErrorFactory.create({
        code: IPCErrorCodes.COMMAND_UNKNOWN,
        message: `[IPCChannel] no handler serves '${command}' | register a handler for it on the other side`,
      });
    }

    const granted = await this.grantsOf({ scope });

    this.checkScope({ command, scope, granted });

    const value = await this.checkArgs({
      command,
      entry: this.isValidating ? entry : binding.schema,
      args,
    });
    const context: IIPCCommandContext = {
      req: {
        command,
        from: this.remote,
        to: this.name,
        via: this.via,
        scope: granted,
        id,
        requestedAt,
        signal,
        valid: () => {
          return value;
        },
      },
      json: (result) => {
        return result;
      },
    };

    signal.throwIfAborted();

    return binding.handler(context);
  }

  private assertScope(opts: { command: string; scope: IIPCScope | undefined }): void {
    if (!IPCContract.isScopeValid({ scope: opts.scope })) {
      throw IPCErrorFactory.create({
        code: IPCErrorCodes.INVALID,
        message: `[IPCChannel] the scope of '${opts.command}' is invalid | see IIPCScope`,
      });
    }
  }

  /** What the caller holds here; asked only for a command with a scope, and never of the host, which is the authority. */
  private async grantsOf(opts: { scope: IIPCScope | undefined }): Promise<readonly string[]> {
    if (!opts.scope || this.remote === ForeignScopes.HOST) {
      return [];
    }

    const held = await this.grants?.({ from: this.remote });

    return held ?? [];
  }

  /** Throws `403 ipc.command_forbidden` unless `granted` meets the scope of the command: some value (ANY, the default) or every value (ALL). */
  private checkScope(opts: {
    command: string;
    scope: IIPCScope | undefined;
    granted: readonly string[];
  }): void {
    const { command, scope, granted } = opts;

    if (!scope && this.via === IPCVias.TUNNEL) {
      throw IPCErrorFactory.create({ code: IPCErrorCodes.COMMAND_FORBIDDEN });
    }

    if (!scope || this.remote === ForeignScopes.HOST) {
      return;
    }

    const has = (value: string): boolean => {
      return granted.includes(value);
    };

    if (
      scope.values.length > 0 &&
      (scope.mode === IPCScopeModes.ALL ? scope.values.every(has) : scope.values.some(has))
    ) {
      return;
    }

    throw IPCErrorFactory.create({
      code: IPCErrorCodes.COMMAND_FORBIDDEN,
      message: `[IPCChannel] remote '${this.remote}' is not granted the scope of '${command}' | grant it at '${this.name}'`,
    });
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
    configs: IIPCEvent;
    data: unknown;
  }): Promise<{ value: unknown } | undefined> {
    const { configs, data } = opts;
    const { event, schema } = configs;

    if (!this.isValidating) {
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

  private eventContext(opts: { event: string; value: unknown }): IIPCEventContext {
    return {
      req: {
        event: opts.event,
        from: this.remote,
        to: this.name,
        via: this.via,
        valid: () => {
          return opts.value;
        },
      },
    };
  }

  private async dispatch(opts: { message: IIPCEmitMessage }): Promise<void> {
    const { event, data } = opts.message;
    const listeners = this.listeners.get(event);

    if (!listeners || listeners.size === 0) {
      return;
    }

    const checks = new Map<IIPCEvent, { value: unknown } | undefined>();
    const waiting = [...listeners];

    for (const { configs } of waiting) {
      if (checks.has(configs)) {
        continue;
      }

      const checked = await this.checkEvent({ configs, data });

      checks.set(configs, checked);
    }

    if (this.currentStatus !== IPCChannelStatuses.CONNECTED) {
      return;
    }

    const targets = [...listeners];

    for (const { configs, handler } of targets) {
      const checked = checks.get(configs);

      if (!checked) {
        continue;
      }

      Promise.resolve()
        .then(() => {
          return handler(this.eventContext({ event, value: checked.value }));
        })
        .catch((error: unknown) => {
          this.report({ error, event });
        });
    }
  }
}
