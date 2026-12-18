import { createInstance } from '@module-federation/runtime';
import {
  DurationMultipliers,
  DurationUnits,
  HTTP,
  type IDuration,
  type TValueOrPromise,
} from '@venizia/ignis-helpers/common';
import { type IHTTPRetryOptions, Retry } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';
import {
  ForeignErrorCodes,
  ForeignName,
  ForeignRemoteTypes,
  type IForeignProvider,
  type TForeignProvider,
  type TForeignRemote,
} from '../wire/index.ts';

/** Options of `ForeignRemotes`. */
export interface IForeignRemotesOptions {
  /** The name of the host's own Module Federation instance. */
  name: string;
  /**
   * Returns the remote list, or a promise of it. The list is read once per `ForeignRemotes`
   * instance and kept; a function can return a literal array or fetch it. Every entry is checked
   * by the same rules.
   */
  remotes: () => TValueOrPromise<TForeignRemote[]>;
  /** Tries again when loading a remote fails, with IGNIS's retry settings (`maxAttempts` counts the first try). The `remotes` function is never retried: retry inside it. Without this option a load is tried once. */
  retry?: IHTTPRetryOptions;
}

/** Which remote `get()` returns. */
export interface IForeignGetOptions {
  /** The `name` of a list entry. */
  remote: string;
}

/** Which remote `load()` loads, and how. */
export interface IForeignLoadOptions {
  /** The `name` of a list entry. */
  remote: string;
  /** The module the remote exposes. */
  expose?: string;
  /** Registers the remote again with force, so a redeployed build is read, not the cached manifest. */
  isFresh?: boolean;
}

type TParsedRemote = { remote: TForeignRemote } | { problem: string };

type TParsedTimeout = { timeout: IDuration | undefined } | { problem: string };

const DEFAULT_EXPOSE = 'application';

const toHTTPURL = (opts: { value: unknown }): URL | undefined => {
  const { value } = opts;

  if (typeof value !== 'string' || !URL.canParse(value)) {
    return undefined;
  }

  const url = new URL(value);

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return undefined;
  }

  return url;
};

const TIMEOUT_RULE = 'timeout must be { unit, value } with a known unit and a positive value';

const parseTimeout = (opts: { value: unknown }): TParsedTimeout => {
  const { value } = opts;

  if (value === undefined) {
    return { timeout: undefined };
  }

  if (typeof value !== 'object' || value === null) {
    return { problem: TIMEOUT_RULE };
  }

  const unit: unknown = Reflect.get(value, 'unit');
  const amount: unknown = Reflect.get(value, 'value');

  if (!DurationUnits.isValid(unit) || typeof amount !== 'number') {
    return { problem: TIMEOUT_RULE };
  }

  const timeout: IDuration = { unit, value: amount };
  const ms = DurationMultipliers.toMilliseconds(timeout);

  if (ms === null || !Number.isFinite(ms) || ms <= 0) {
    return { problem: TIMEOUT_RULE };
  }

  return { timeout };
};

const parseRemote = (opts: { value: unknown }): TParsedRemote => {
  const { value } = opts;

  if (typeof value !== 'object' || value === null) {
    return { problem: 'must be an object' };
  }

  const type: unknown = Reflect.get(value, 'type');
  const name: unknown = Reflect.get(value, 'name');
  const contractVersion: unknown = Reflect.get(value, 'contractVersion');

  if (typeof name !== 'string' || !ForeignName.isValid({ name })) {
    return { problem: ForeignName.RULE };
  }

  if (contractVersion !== undefined && typeof contractVersion !== 'string') {
    return { problem: 'contractVersion must be a string when present' };
  }

  if (type === ForeignRemoteTypes.FEDERATION) {
    const entry: unknown = Reflect.get(value, 'entry');

    if (typeof entry !== 'string' || !toHTTPURL({ value: entry })) {
      return { problem: 'entry must be an http: or https: URL' };
    }

    const parsed = parseTimeout({ value: Reflect.get(value, 'timeout') });

    if ('problem' in parsed) {
      return parsed;
    }

    const remote: TForeignRemote = {
      type: ForeignRemoteTypes.FEDERATION,
      name,
      entry,
      ...(contractVersion === undefined ? {} : { contractVersion }),
      ...(parsed.timeout === undefined ? {} : { timeout: parsed.timeout }),
    };

    return { remote };
  }

  if (type === ForeignRemoteTypes.FRAME) {
    const url: unknown = Reflect.get(value, 'url');
    const origin: unknown = Reflect.get(value, 'origin');
    const parsed = toHTTPURL({ value: url });

    if (typeof url !== 'string' || !parsed) {
      return { problem: 'url must be an http: or https: URL' };
    }

    if (typeof origin !== 'string' || origin !== parsed.origin) {
      return { problem: `origin must equal the origin of url (${parsed.origin})` };
    }

    const remote: TForeignRemote = { type: ForeignRemoteTypes.FRAME, name, url, origin };

    return { remote: contractVersion === undefined ? remote : { ...remote, contractVersion } };
  }

  return { problem: 'type must be FEDERATION or FRAME' };
};

const isProvider = (value: unknown): value is IForeignProvider => {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'render') === 'function' &&
    typeof Reflect.get(value, 'destroy') === 'function'
  );
};

/** The host's loader: its own Module Federation instance, with the remotes registered at run time. */
export class ForeignRemotes {
  private readonly options: IForeignRemotesOptions;
  private readonly federation: ReturnType<typeof createInstance>;
  private task: Promise<TForeignRemote[]> | undefined;

  constructor(opts: IForeignRemotesOptions) {
    this.options = opts;
    this.federation = createInstance({ name: opts.name, remotes: [] });
  }

  /**
   * Every remote of the list, each entry checked: a bad entry rejects with LIST_UNREADABLE.
   * The list is read and checked once and kept; a failed read is tried again on the next call, and
   * two calls at once share one read.
   */
  list(): Promise<TForeignRemote[]> {
    this.task ??= this.resolveList().catch((error: unknown) => {
      this.task = undefined;
      throw error;
    });

    return this.task;
  }

  async get(opts: IForeignGetOptions): Promise<TForeignRemote> {
    const remotes = await this.list();
    const found = remotes.find((item) => {
      return item.name === opts.remote;
    });

    if (!found) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.NotFound,
        messageCode: ForeignErrorCodes.REMOTE_UNKNOWN,
        message: `[ForeignRemotes] "${opts.remote}" is not in the remote list | add it to the list the host reads`,
      });
    }

    return found;
  }

  /**
   * Loads a FEDERATION remote and returns its provider factory.
   *
   * Two checks run at different times: the module's default export must be a function, and that is
   * checked here, so a wrong module rejects with PROVIDER_INVALID before any retry. What that
   * function returns must have `render` and `destroy`, and that is checked lazily, each time the
   * returned factory is called.
   *
   * A FRAME remote rejects with REMOTE_NOT_FEDERATION (400); a failed load is tried `retry.maxAttempts`
   * times in all, then rejects with LOAD_FAILED.
   */
  async load(opts: IForeignLoadOptions): Promise<TForeignProvider> {
    const remote = await this.get({ remote: opts.remote });

    if (remote.type !== ForeignRemoteTypes.FEDERATION) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        messageCode: ForeignErrorCodes.REMOTE_NOT_FEDERATION,
        message: `[ForeignRemotes] "${remote.name}" is a ${remote.type} remote | load only FEDERATION remotes, show a ${remote.type} remote in an iframe`,
      });
    }

    const exposed = await this.fetchModule({
      name: remote.name,
      entry: remote.entry,
      expose: opts.expose ?? DEFAULT_EXPOSE,
      isFresh: opts.isFresh === true,
    });

    return this.toProvider({ remote: remote.name, exposed });
  }

  private async resolveList(): Promise<TForeignRemote[]> {
    const { remotes } = this.options;

    let entries: unknown;

    try {
      const read: unknown = await remotes();
      entries = read;
    } catch (error) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.BadGateway,
        messageCode: ForeignErrorCodes.LIST_UNREADABLE,
        message:
          '[ForeignRemotes] cannot read the remote list | make the remotes function return a list of remotes',
        cause: error,
      });
    }

    return this.check({ entries });
  }

  private check(opts: { entries: unknown }): TForeignRemote[] {
    const { entries } = opts;

    if (!Array.isArray(entries)) {
      throw this.unreadable({
        message: '[ForeignRemotes] the remote list is not an array | return an array of remotes',
      });
    }

    const checked: TForeignRemote[] = [];
    const names = new Set<string>();

    const indexed = entries.entries();

    for (const [index, entry] of indexed) {
      const parsed = parseRemote({ value: entry });

      if ('problem' in parsed) {
        throw this.unreadable({
          message: `[ForeignRemotes] entry ${index} of the remote list is not valid: ${parsed.problem} | fix that entry`,
        });
      }

      if (names.has(parsed.remote.name)) {
        throw this.unreadable({
          message: `[ForeignRemotes] entry ${index} of the remote list repeats the name "${parsed.remote.name}" | give every remote its own name`,
        });
      }

      names.add(parsed.remote.name);
      checked.push(parsed.remote);
    }

    return checked;
  }

  private unreadable(opts: { message: string }) {
    return getError({
      statusCode: HTTP.ResultCodes.RS_5.BadGateway,
      messageCode: ForeignErrorCodes.LIST_UNREADABLE,
      message: opts.message,
    });
  }

  private async fetchModule(opts: {
    name: string;
    entry: string;
    expose: string;
    isFresh: boolean;
  }): Promise<unknown> {
    try {
      const exposed = await this.withRetry({
        operation: `ForeignRemotes load ${opts.name}`,
        execution: async (attempt) => {
          this.federation.registerRemotes(
            [{ name: opts.name, entry: opts.entry, type: 'module' }],
            { force: opts.isFresh || attempt > 1 },
          );

          const loaded: unknown = await this.federation.loadRemote(`${opts.name}/${opts.expose}`);

          return loaded;
        },
      });

      return exposed;
    } catch (error) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.BadGateway,
        messageCode: ForeignErrorCodes.LOAD_FAILED,
        message: `[ForeignRemotes] cannot load "${opts.name}" | check the remote is deployed and serves CORS`,
        cause: error,
      });
    }
  }

  private async withRetry(opts: {
    operation: string;
    execution: (attempt: number) => Promise<unknown>;
  }): Promise<unknown> {
    const { retry } = this.options;

    const result: unknown = await Retry.run({
      ...retry,
      operation: opts.operation,
      maxAttempts: retry?.maxAttempts ?? 1,
      execution: async (context) => {
        const done = await opts.execution(context.attempt);

        return done;
      },
    });

    return result;
  }

  /** The module's default export is the provider; nothing else is accepted. */
  private toProvider(opts: { remote: string; exposed: unknown }): TForeignProvider {
    const exported: unknown =
      typeof opts.exposed === 'object' && opts.exposed !== null
        ? Reflect.get(opts.exposed, 'default')
        : undefined;

    if (typeof exported !== 'function') {
      throw this.invalid({ remote: opts.remote });
    }

    return () => {
      const made: unknown = exported();

      if (!isProvider(made)) {
        throw this.invalid({ remote: opts.remote });
      }

      return made;
    };
  }

  private invalid(opts: { remote: string }) {
    return getError({
      statusCode: HTTP.ResultCodes.RS_5.BadGateway,
      messageCode: ForeignErrorCodes.PROVIDER_INVALID,
      message: `[ForeignRemotes] "${opts.remote}" does not export a provider (render and destroy) | export a function that returns { render, destroy } as the default`,
    });
  }
}
