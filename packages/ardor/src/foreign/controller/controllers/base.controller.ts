import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { IPCErrorCodes } from '../../ipc/common/constants/index.ts';
import { IPCErrorFactory } from '../../ipc/common/errors.ts';
import type {
  IIPCCommand,
  IIPCEvent,
  TIPCCommandArgs,
  TIPCCommandResult,
  TIPCEventData,
} from '../../ipc/contracts/contract.ts';
import type {
  IIPCCommandBinding,
  IIPCEventBinding,
  IIPCHandlerSource,
  TIPCCommandHandler,
  TIPCEventHandler,
} from '../../ipc/server/server.ts';

/** What the handler of a command receives: the caller, the args as the schema parsed them, and the abort signal of the channel. */
export interface IIPCRouteContext<C extends IIPCCommand> {
  remote: string;
  args: TIPCCommandArgs<C>;
  signal: AbortSignal;
}

/** Serves one command; what it answers is the call's result. */
export type TIPCRouteHandler<C extends IIPCCommand> = (
  opts: IIPCRouteContext<C>,
) => TValueOrPromise<TIPCCommandResult<C>>;

/** What the handler of an event receives: the sender and the data as the schema parsed it. */
export interface IIPCEventHandlerContext<E extends IIPCEvent> {
  remote: string;
  data: TIPCEventData<E>;
}

/** Handles one event. */
export type TIPCEventRouteHandler<E extends IIPCEvent> = (
  opts: IIPCEventHandlerContext<E>,
) => TValueOrPromise<void>;

/** The second half of `bindRoute`: names the handler of a command. */
export interface IIPCRouteBinder<C extends IIPCCommand> {
  /** The handler is typed from the command's schemas; the channel has already validated the args it receives. */
  to(opts: { handler: TIPCRouteHandler<C> }): void;
}

/** The second half of `bindEvent`: names the handler of an event. */
export interface IIPCEventBinder<E extends IIPCEvent> {
  /** The handler is typed from the event's schema; the host's channel has validated the data it receives, a remote's channel has not. */
  to(opts: { handler: TIPCEventRouteHandler<E> }): void;
}

/** The binder `bindRoute` answers. */
export class IPCRouteBinder<C extends IIPCCommand> implements IIPCRouteBinder<C> {
  private readonly configs: C;
  private readonly register: (opts: { binding: IIPCCommandBinding }) => void;

  constructor(opts: { configs: C; register: (opts: { binding: IIPCCommandBinding }) => void }) {
    this.configs = opts.configs;
    this.register = opts.register;
  }

  /**
   * The handler is typed from the command's schemas; the channel has already validated the args it receives.
   * The second signature stores it as a plain handler: TypeScript cannot narrow wire `unknown` to the deferred
   * `TIPCCommandArgs<C>`, and the channel's validation with the same entry is what makes the narrowing true.
   */
  to(opts: { handler: TIPCRouteHandler<C> }): void;
  to(opts: { handler: TIPCCommandHandler }): void {
    const { configs } = this;

    this.register({
      binding: {
        command: configs.command,
        handler: opts.handler,
        authorize: configs.authorize,
        schema: configs,
      },
    });
  }
}

/** The binder `bindEvent` answers. */
export class IPCEventBinder<E extends IIPCEvent> implements IIPCEventBinder<E> {
  private readonly configs: E;
  private readonly register: (opts: { binding: IIPCEventBinding }) => void;

  constructor(opts: { configs: E; register: (opts: { binding: IIPCEventBinding }) => void }) {
    this.configs = opts.configs;
    this.register = opts.register;
  }

  /**
   * The handler is typed from the event's schema; the host's channel has validated the data it receives with
   * the same entry, which makes the narrower signature true there. A remote's channel validates no events, so
   * there the data is what the host sent.
   */
  to(opts: { handler: TIPCEventRouteHandler<E> }): void;
  to(opts: { handler: TIPCEventHandler }): void {
    const { configs } = this;

    this.register({ binding: { event: configs.event, handler: opts.handler, schema: configs } });
  }
}

/**
 * A class that serves the commands and events of one contract. `bindRoutes` and `bindEvents` name the handlers
 * with `bindRoute` and `bindEvent`; `IPCComponent` calls `binding()` once and gives the result to the server as a source.
 */
export abstract class BaseIPCController implements IIPCHandlerSource {
  private readonly commandBindings = new Map<string, IIPCCommandBinding>();
  private readonly eventBindings = new Map<string, IIPCEventBinding[]>();

  /** The command handlers bound so far, by command name. */
  get commands(): ReadonlyMap<string, IIPCCommandBinding> {
    return this.commandBindings;
  }

  /** The event handlers bound so far, by event name. */
  get events(): ReadonlyMap<string, readonly IIPCEventBinding[]> {
    return this.eventBindings;
  }

  /** Binds the command handlers with `bindRoute`. */
  abstract bindRoutes(): void;

  /** Binds the event handlers with `bindEvent`. */
  abstract bindEvents(): void;

  /** Binds the commands, then the events. */
  binding(): void {
    this.bindRoutes();
    this.bindEvents();
  }

  /** Starts the binding of a command entry of a contract; its handler follows with `to`. A command has one handler. */
  protected bindRoute<C extends IIPCCommand>(opts: { configs: C }): IIPCRouteBinder<C> {
    return new IPCRouteBinder({
      configs: opts.configs,
      register: ({ binding }) => {
        if (this.commandBindings.has(binding.command)) {
          throw IPCErrorFactory.create({
            code: IPCErrorCodes.COMMAND_DUPLICATE,
            message: `[${this.constructor.name}] command '${binding.command}' is bound twice | bind one handler per command`,
          });
        }

        this.commandBindings.set(binding.command, binding);
      },
    });
  }

  /** Starts the binding of an event entry of a contract; its handler follows with `to`. An event may have many handlers. */
  protected bindEvent<E extends IIPCEvent>(opts: { configs: E }): IIPCEventBinder<E> {
    return new IPCEventBinder({
      configs: opts.configs,
      register: ({ binding }) => {
        const bound = this.eventBindings.get(binding.event) ?? [];

        this.eventBindings.set(binding.event, [...bound, binding]);
      },
    });
  }
}
