import type { TIPCRateLimit } from '../common/types.ts';
import type { IIPCSchema, TIPCSchemaOutput } from './schema.ts';

/** A command of a contract: its name, the schema of its args (absent when it takes none) and of its result. */
export interface IIPCCommand {
  readonly command: string;
  readonly request?: { readonly args: IIPCSchema };
  readonly response: { readonly schema: IIPCSchema };
  /** The remotes that may call the command; any other remote gets `403 ipc.command_forbidden`. Every remote may call it when absent. */
  readonly authorize?: { readonly remotes: readonly string[] };
  /** Replaces the channel's limit for this command alone. */
  readonly rateLimit?: TIPCRateLimit;
}

/** An event of a contract: its name and the schema of its data. */
export interface IIPCEvent {
  readonly event: string;
  readonly schema: IIPCSchema;
}

/** What every contract is: a version, commands and events, each keyed by an upper-case name the author picks. */
export interface IIPCContract {
  readonly version: string;
  readonly commands: Readonly<Record<string, IIPCCommand>>;
  readonly events: Readonly<Record<string, IIPCEvent>>;
}

/** The args a command's handler receives: the output of `request.args`, `undefined` when it takes none. */
export type TIPCCommandArgs<C extends IIPCCommand> = C extends {
  readonly request: { readonly args: infer S extends IIPCSchema };
}
  ? TIPCSchemaOutput<S>
  : undefined;

/** The result a command answers: the output of `response.schema`. */
export type TIPCCommandResult<C extends IIPCCommand> = TIPCSchemaOutput<C['response']['schema']>;

/** The data an event carries: the output of its `schema`. */
export type TIPCEventData<E extends IIPCEvent> = TIPCSchemaOutput<E['schema']>;

/** The types a contract value infers: per command its name, args and result; per event its name and data. */
export type TIPCContract<C extends IIPCContract> = {
  readonly version: C['version'];
  readonly commands: {
    readonly [K in keyof C['commands']]: {
      readonly command: C['commands'][K]['command'];
      readonly args: TIPCCommandArgs<C['commands'][K]>;
      readonly result: TIPCCommandResult<C['commands'][K]>;
    };
  };
  readonly events: {
    readonly [K in keyof C['events']]: {
      readonly event: C['events'][K]['event'];
      readonly data: TIPCEventData<C['events'][K]>;
    };
  };
};

/** Builds a contract. */
export class IPCContract {
  /** Answers the same value, typed with its literal names and its schemas, so `TIPCContract` can infer from it. */
  static define<const C extends IIPCContract>(opts: { contract: C }): C {
    return opts.contract;
  }
}
