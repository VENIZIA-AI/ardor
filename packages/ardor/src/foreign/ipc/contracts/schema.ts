import type { TValueOrPromise } from '@venizia/ignis-inversion';
import { IPCErrorCodes } from '../common/constants/index.ts';
import { IPCErrorFactory } from '../common/errors.ts';

/** One segment of an issue's path, as Standard Schema v1 writes it. */
export type TIPCSchemaPathSegment = PropertyKey | { readonly key: PropertyKey };

/** One problem a schema found. */
export interface IIPCSchemaIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<TIPCSchemaPathSegment> | undefined;
}

/** What `validate` answers: the parsed value, or the issues. */
export type TIPCSchemaResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<IIPCSchemaIssue> };

/** A schema in the Standard Schema v1 shape (zod, valibot and arktype implement it). */
export interface IIPCSchema<Input = unknown, Output = Input> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => TValueOrPromise<TIPCSchemaResult<Output>>;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
    /** The Standard JSON Schema member (zod 4 has it); `IPCContract.describe` reads it. */
    readonly jsonSchema?:
      | {
          readonly input: (opts: { readonly target: string }) => Record<string, unknown>;
          readonly output: (opts: { readonly target: string }) => Record<string, unknown>;
        }
      | undefined;
  };
}

/** The type a schema accepts. */
export type TIPCSchemaInput<S extends IIPCSchema> = NonNullable<S['~standard']['types']>['input'];

/** The type a schema answers. */
export type TIPCSchemaOutput<S extends IIPCSchema> = NonNullable<S['~standard']['types']>['output'];

/** Options of `IPCSchema.validate`. */
export interface IIPCSchemaValidateOptions<Output> {
  schema: IIPCSchema<unknown, Output>;
  value: unknown;
  /** Names what is checked in the error text, such as `args of command 'auth.get_token'`. */
  subject?: string;
}

const toPathText = (opts: { issues: ReadonlyArray<IIPCSchemaIssue> }): string => {
  const paths = opts.issues.map((issue) => {
    const segments = (issue.path ?? []).map((segment) => {
      const key = typeof segment === 'object' ? segment.key : segment;

      return String(key);
    });

    return segments.length === 0 ? '(root)' : segments.join('.');
  });

  return [...new Set(paths)].join(', ');
};

/** Runs a Standard Schema. */
export class IPCSchema {
  /** Answers the parsed value, or rejects with `422 ipc.invalid` naming the paths that failed, never the data. */
  static async validate<Output>(opts: IIPCSchemaValidateOptions<Output>): Promise<Output> {
    const { schema, value, subject } = opts;
    const result = await schema['~standard'].validate(value);

    if (result.issues === undefined) {
      return result.value;
    }

    throw IPCErrorFactory.create({
      code: IPCErrorCodes.INVALID,
      message: `[IPC] ${subject ?? 'value'} is invalid at ${toPathText({ issues: result.issues })} | send a value that matches the contract's schema`,
    });
  }
}
