import type { IDuration } from '@venizia/ignis-helpers/common';
import type { IIPCChannel } from './channel.ts';
import type { IIPCContract, IIPCEvent, TIPCContract } from './contracts.ts';
import type { IIPCSchema } from './schema.ts';

export type TCommands<T extends IIPCContract> =
  TIPCContract<T>['commands'][keyof TIPCContract<T>['commands']];

export type TEvents<T extends IIPCContract> =
  TIPCContract<T>['events'][keyof TIPCContract<T>['events']];

/** The names of the commands a contract defines. */
export type TIPCCommandNames<T extends IIPCContract> = TCommands<T>['command'];

/** The names of the events a contract defines. */
export type TIPCEventNames<T extends IIPCContract> = TEvents<T>['event'];

/** The command of the contract that answers to `N`; a loose contract (`command: string`) answers to any name. */
export type TCommandOf<T extends IIPCContract, N extends string> =
  TCommands<T> extends infer C
    ? C extends { command: infer K extends string }
      ? N extends K
        ? C
        : never
      : never
    : never;

export type TEventOf<T extends IIPCContract, N extends string> = Extract<TEvents<T>, { event: N }>;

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
