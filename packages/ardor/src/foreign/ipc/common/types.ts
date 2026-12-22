import type {
  IDuration,
  TConstValue,
  TToggle,
  TValueOrPromise,
} from '@venizia/ignis-helpers/common';
import type {
  IIPCContract,
  IIPCEvent,
  IIPCScope,
  TIPCContract,
  TIPCEventData,
} from '../contracts/contract.ts';
import type { IIPCSchema } from '../contracts/schema.ts';
import type {
  IIPCCommandBinding,
  IIPCEventRequest,
  IIPCHandlerSource,
  TIPCCommandHandler,
} from '../server/server.ts';
import type { IIPCTransport } from '../transports/transport.ts';
import type {
  IPCChannelStatuses,
  IPCCloseReasons,
  IPCErrorCodes,
  IPCMessageTypes,
  IPCScopeModes,
  IPCVias,
} from './constants/index.ts';
import type { IIPCWireError } from './errors.ts';

/** One of the channel statuses. */
export type TIPCChannelStatus = TConstValue<typeof IPCChannelStatuses>;

/** One of the scope modes. */
export type TIPCScopeMode = TConstValue<typeof IPCScopeModes>;

/** One of the vias. */
export type TIPCVia = TConstValue<typeof IPCVias>;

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

/** Answers the scopes `from` holds on the side that serves the call; it is asked on every call of a command with a `scope`. */
export type TIPCGrants = (opts: { from: string }) => TValueOrPromise<readonly string[]>;

/** Options of `IPCChannel`. */
export interface IIPCChannelOptions {
  /** The name of the other side. */
  remote: string;
  /** The name of this side, `context.req.to` of the calls it serves: `host` when absent. */
  name?: string;
  /** The road the channel runs on: `host` when absent. A `tunnel` serves only commands with a scope and checks the results it receives. */
  via?: TIPCVia;
  /** Answers what `from` holds on this side; without it a command with a `scope` answers `403`. */
  grants?: TIPCGrants;
  transport: IIPCTransport;
  /** Where the channel finds the schema and the scope of a command, by its name. */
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
  /** Objects `args` carries that are moved, not copied (a `MessagePort`); the tunnel offer uses it. Nothing scans `args`. */
  transfer?: Transferable[];
}

/** Options of `IPCChannel.handle`. */
export interface IIPCHandleOptions {
  command: string;
  handler: TIPCCommandHandler;
  scope?: IIPCScope;
}

/** Options of `IPCChannel.emit` and `IPCServer.broadcast`: an event entry of a contract and its data. */
export interface IIPCEmitOptions<E extends IIPCEvent = IIPCEvent> {
  configs: E;
  data: TIPCEventData<E>;
}

/** Options of `listen` on a channel and on a handle: an event entry of a contract and what hears it. */
export interface IIPCListenOptions<E extends IIPCEvent = IIPCEvent> {
  configs: E;
  handler: (context: {
    req: Omit<IIPCEventRequest, 'valid'> & { valid(target: 'data'): TIPCEventData<E> };
  }) => TValueOrPromise<void>;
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
  /**
   * Listens to an event, given as its contract entry; answers the function that removes the handler. On the host,
   * data the schema of the entry refuses does not reach the handler and goes to `onError`; a remote checks nothing.
   */
  listen<E extends IIPCEvent>(opts: IIPCListenOptions<E>): () => void;
  /**
   * Closes the channel and its transport; every call still waiting rejects with `503 ipc.channel_closed` and no
   * queued event is dispatched any more.
   */
  close(opts: { reason: TIPCCloseReason }): void;
}

/** One of the IPC error codes. */
export type TIPCErrorCode = TConstValue<typeof IPCErrorCodes>;

/** A call of `command`; `id` is unique among the calls still waiting on the sending side. */
export interface IIPCInvokeMessage {
  type: typeof IPCMessageTypes.INVOKE;
  id: string;
  command: string;
  args?: unknown;
}

/** The answer of the call `id`. */
export interface IIPCResultMessage {
  type: typeof IPCMessageTypes.RESULT;
  id: string;
  result?: unknown;
}

/** The failure of the call `id`. */
export interface IIPCErrorMessage {
  type: typeof IPCMessageTypes.ERROR;
  id: string;
  error: IIPCWireError;
}

/** An event and its data. */
export interface IIPCEmitMessage {
  type: typeof IPCMessageTypes.EMIT;
  event: string;
  data?: unknown;
}

/** Every message a transport moves, told apart by `type`. */
export type TIPCMessage =
  | IIPCInvokeMessage
  | IIPCResultMessage
  | IIPCErrorMessage
  | IIPCEmitMessage;

/** At most `limit` messages in each `window`; `{ use: false }` turns the limit off. */
export type TIPCRateLimit = TToggle<{ limit: number; window: IDuration }>;

export type TCommands<T extends IIPCContract> =
  TIPCContract<T>['commands'][keyof TIPCContract<T>['commands']];

/** The names of the commands a contract defines. */
export type TIPCCommandNames<T extends IIPCContract> = TCommands<T>['command'];

/** The command of the contract that answers to `N`; a loose contract (`command: string`) answers to any name. */
export type TCommandOf<T extends IIPCContract, N extends string> =
  TCommands<T> extends infer C
    ? C extends { command: infer K extends string }
      ? N extends K
        ? C
        : never
      : never
    : never;

export type TArgsOption<A> = [A] extends [undefined]
  ? { args?: undefined }
  : unknown extends A
    ? { args?: A }
    : { args: A };

/** The contract of a host that names none: any command name, any args, the result `unknown`. */
export interface ILooseIPCContract extends IIPCContract {
  readonly commands: Readonly<
    Record<
      string,
      {
        readonly command: string;
        readonly description: string;
        readonly request: { readonly args: IIPCSchema<unknown> };
        readonly response: { readonly schema: IIPCSchema<unknown> };
      }
    >
  >;
  readonly events: Readonly<Record<string, IIPCEvent>>;
}

/** Options of `invoke` on a handle: `args` is required, and typed, only when the command takes some. */
export type TIPCInvokeOptions<T extends IIPCContract, N extends TIPCCommandNames<T>> = {
  command: N;
  signal?: AbortSignal;
  timeout?: IDuration;
} & TArgsOption<TCommandOf<T, N>['args']>;

/**
 * A channel whose `invoke` is checked against a contract at compile time. The channel is the same object: the
 * contract adds no runtime check, because the side that serves a command validates its own args.
 */
export interface IIPCTypedChannel<T extends IIPCContract> extends Pick<
  IIPCChannel,
  'remote' | 'status' | 'reason'
> {
  /** Calls a command of the contract; the result is typed by it and is not validated. */
  invoke<N extends TIPCCommandNames<T>>(
    opts: TIPCInvokeOptions<T, N>,
  ): Promise<TCommandOf<T, N>['result']>;
}
