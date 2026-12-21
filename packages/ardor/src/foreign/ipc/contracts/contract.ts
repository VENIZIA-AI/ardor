import { IPCErrorCodes, IPCScopeModes } from '../common/constants/index.ts';
import { IPCErrorFactory } from '../common/errors.ts';
import type { TIPCRateLimit, TIPCScopeMode } from '../common/types.ts';
import type { IIPCSchema, TIPCSchemaOutput } from './schema.ts';

/** The scopes a command asks for: `values` is not empty and has no blank text; `mode` is `any` when absent. */
export interface IIPCScope {
  readonly mode?: TIPCScopeMode;
  readonly values: readonly string[];
}

/** A command of a contract: its name, the schema of its args (absent when it takes none) and of its result. */
export interface IIPCCommand {
  readonly command: string;
  /** What the command is for; `IPCContract.define` refuses a blank text. */
  readonly description: string;
  readonly request?: { readonly args: IIPCSchema };
  readonly response: { readonly schema: IIPCSchema };
  /** What a caller must be granted to call the command; a caller short of it gets `403 ipc.command_forbidden`. Every remote may call it when absent. */
  readonly scope?: IIPCScope;
  /** Replaces the channel's limit for this command alone. */
  readonly rateLimit?: TIPCRateLimit;
}

/** An event of a contract: its name and the schema of its data. */
export interface IIPCEvent {
  readonly event: string;
  /** What the event tells; `IPCContract.define` refuses a blank text. */
  readonly description: string;
  readonly schema: IIPCSchema;
}

/** What every contract is: a version, commands and events, each keyed by an upper-case name the author picks. */
export interface IIPCContract {
  readonly version: string;
  /** What the contract's owner is and offers; `IPCContract.define` refuses a blank text. */
  readonly description: string;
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

/** A JSON Schema (draft 2020-12), or `true` ("any value") when a schema gives none. */
export type TIPCJSONSchema = Readonly<Record<string, unknown>> | true;

/** A command as `IPCContract.describe` answers it; `input` is absent when the command takes no args. */
export interface IIPCCommandDescription {
  name: string;
  description: string;
  input?: TIPCJSONSchema;
  output: TIPCJSONSchema;
  /** What a caller must be granted; absent when every remote may call it. */
  scope?: { mode: TIPCScopeMode; values: string[] };
}

/** An event as `IPCContract.describe` answers it. */
export interface IIPCEventDescription {
  name: string;
  description: string;
  data: TIPCJSONSchema;
}

/** A contract as plain JSON, the shape of an agent's tool list. */
export interface IIPCContractDescription {
  version: string;
  description: string;
  commands: IIPCCommandDescription[];
  events: IIPCEventDescription[];
}

const toJsonSchema = (opts: { schema: IIPCSchema; side: 'input' | 'output' }): TIPCJSONSchema => {
  const { schema, side } = opts;

  try {
    return schema['~standard'].jsonSchema?.[side]({ target: 'draft-2020-12' }) ?? true;
    // oxlint-disable-next-line @venizia/no-silent-catch -- a schema that cannot be written as JSON Schema is described as `true`
  } catch {
    return true;
  }
};

const isScopeValid = (opts: { scope: IIPCScope | undefined }): boolean => {
  const { scope } = opts;

  return (
    scope === undefined ||
    ((scope.mode === undefined || IPCScopeModes.isValid(scope.mode)) &&
      scope.values.length > 0 &&
      scope.values.every((value) => {
        return value.trim() !== '';
      }))
  );
};

const assertDescribed = (opts: { contract: IIPCContract }): void => {
  const { contract } = opts;
  const blank = [
    { subject: 'the contract', text: contract.description },
    ...Object.values(contract.commands).map((entry) => {
      return { subject: `command ${entry.command}`, text: entry.description };
    }),
    ...Object.values(contract.events).map((entry) => {
      return { subject: `event ${entry.event}`, text: entry.description };
    }),
  ].filter((entry) => {
    return entry.text.trim() === '';
  });
  const bad = Object.values(contract.commands).filter(({ scope }) => {
    return !isScopeValid({ scope });
  });

  if (bad.length > 0) {
    throw IPCErrorFactory.create({
      code: IPCErrorCodes.INVALID,
      message: `[IPC] scope is invalid on ${bad
        .map((entry) => {
          return entry.command;
        })
        .join(', ')} | see IIPCScope`,
    });
  }

  if (blank.length > 0) {
    throw IPCErrorFactory.create({
      code: IPCErrorCodes.INVALID,
      message: `[IPC] description is blank on ${blank
        .map((entry) => {
          return entry.subject;
        })
        .join(', ')} | write what each is for`,
    });
  }
};

/** Builds and reads a contract. */
export class IPCContract {
  /** True for no scope, or a scope whose `values` are not empty and have no blank text and whose `mode` is absent or a scope mode. */
  static isScopeValid(opts: { scope: IIPCScope | undefined }): boolean {
    return isScopeValid(opts);
  }

  /**
   * Answers the same value, typed with its literal names and its schemas, so `TIPCContract` can infer from it.
   * Throws `422 ipc.invalid` when a description of the contract, a command or an event is blank.
   */
  static define<const C extends IIPCContract>(opts: { contract: C }): C {
    assertDescribed({ contract: opts.contract });

    return opts.contract;
  }

  /** Answers the contract as plain JSON (throws like `define` on a blank description): names, descriptions and the JSON Schema of every schema, no function inside. */
  static describe(opts: { contract: IIPCContract }): IIPCContractDescription {
    const { contract } = opts;

    assertDescribed({ contract });

    return {
      version: contract.version,
      description: contract.description,
      commands: Object.values(contract.commands).map((entry) => {
        return {
          name: entry.command,
          description: entry.description,
          ...(entry.request && {
            input: toJsonSchema({ schema: entry.request.args, side: 'input' }),
          }),
          output: toJsonSchema({ schema: entry.response.schema, side: 'output' }),
          ...(entry.scope && {
            scope: { mode: entry.scope.mode ?? IPCScopeModes.ANY, values: [...entry.scope.values] },
          }),
        };
      }),
      events: Object.values(contract.events).map((entry) => {
        return {
          name: entry.event,
          description: entry.description,
          data: toJsonSchema({ schema: entry.schema, side: 'output' }),
        };
      }),
    };
  }
}
