import type { TIPCRateLimit } from '../../ipc/common/types.ts';
import { ForeignDurations } from '../../wire/durations.ts';
import { ForeignErrorCodes, ForeignName } from '../../wire/common/constants/index.ts';
import type {
  IForeignProvider,
  IForeignRemote,
  TForeignProvider,
} from '../../wire/common/types.ts';
import { DurationUnits, HTTP } from '@venizia/ignis-helpers/common';
import type { IDuration, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Retry } from '@venizia/ignis-helpers/core';
import type { IHTTPRetryOptions } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';

/** Options of `ForeignRemotes`. */
export interface IForeignRemotesOptions {
  /**
   * Returns the remote list, or a promise of it. The list is read once per `ForeignRemotes`
   * instance and kept; a function can return a literal array or fetch it. Every entry is checked
   * by the same rules.
   */
  remotes: () => TValueOrPromise<IForeignRemote[]>;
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
  /** Asks the remote's loader for a fresh build, so a redeployed one is read, not a cached one. */
  isFresh?: boolean;
}

type TParsedRemote = { remote: IForeignRemote } | { problem: string };

type TParsedRate = { rateLimit: TIPCRateLimit | undefined } | { problem: string };

type TParsedTimeout = { timeout: IDuration | undefined } | { problem: string };

const timeoutRule = (opts: { key: string }): string => {
  return `${opts.key} must be { unit, value } with a known unit, a positive value and at most ${ForeignDurations.MAX} milliseconds`;
};

const parseTimeout = (opts: { value: unknown; key: string }): TParsedTimeout => {
  const { value } = opts;
  const rule = timeoutRule({ key: opts.key });

  if (value === undefined) {
    return { timeout: undefined };
  }

  if (typeof value !== 'object' || value === null) {
    return { problem: rule };
  }

  const unit: unknown = Reflect.get(value, 'unit');
  const amount: unknown = Reflect.get(value, 'value');

  if (!DurationUnits.isValid(unit) || typeof amount !== 'number') {
    return { problem: rule };
  }

  const timeout: IDuration = { unit, value: amount };

  if (ForeignDurations.usable({ value: timeout }) === undefined) {
    return { problem: rule };
  }

  return { timeout };
};

const RATE_RULE =
  'rateLimit must be { use: false } or { use: true, limit, window } with a positive whole limit and a window like timeout';

const parseRateLimit = (opts: { value: unknown }): TParsedRate => {
  const { value } = opts;

  if (value === undefined) {
    return { rateLimit: undefined };
  }

  if (typeof value !== 'object' || value === null) {
    return { problem: RATE_RULE };
  }

  const use: unknown = Reflect.get(value, 'use');

  if (use === false) {
    return { rateLimit: { use: false } };
  }

  const limit: unknown = Reflect.get(value, 'limit');
  const window = parseTimeout({ value: Reflect.get(value, 'window'), key: 'window' });

  if (
    use !== true ||
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit <= 0 ||
    'problem' in window ||
    window.timeout === undefined
  ) {
    return { problem: RATE_RULE };
  }

  return { rateLimit: { use: true, limit, window: window.timeout } };
};

const parseRemote = (opts: { value: unknown }): TParsedRemote => {
  const { value } = opts;

  if (typeof value !== 'object' || value === null) {
    return { problem: 'must be an object' };
  }

  const name: unknown = Reflect.get(value, 'name');
  const contractVersion: unknown = Reflect.get(value, 'contractVersion');

  if (typeof name !== 'string' || !ForeignName.isValid({ name })) {
    return { problem: ForeignName.RULE };
  }

  if (contractVersion !== undefined && typeof contractVersion !== 'string') {
    return { problem: 'contractVersion must be a string when present' };
  }

  const load: unknown = Reflect.get(value, 'load');

  if (typeof load !== 'function') {
    return { problem: 'load must be a function that returns the module of the remote' };
  }

  const parsed = parseTimeout({ value: Reflect.get(value, 'timeout'), key: 'timeout' });

  if ('problem' in parsed) {
    return parsed;
  }

  const leave = parseTimeout({ value: Reflect.get(value, 'leaveTimeout'), key: 'leaveTimeout' });

  if ('problem' in leave) {
    return leave;
  }

  const rate = parseRateLimit({ value: Reflect.get(value, 'rateLimit') });

  if ('problem' in rate) {
    return rate;
  }

  const remote: IForeignRemote = {
    name,
    load: (context) => {
      const loaded: unknown = Reflect.apply(load, value, [context]);

      return loaded;
    },
    ...(contractVersion === undefined ? {} : { contractVersion }),
    ...(parsed.timeout === undefined ? {} : { timeout: parsed.timeout }),
    ...(rate.rateLimit === undefined ? {} : { rateLimit: rate.rateLimit }),
    ...(leave.timeout === undefined ? {} : { leaveTimeout: leave.timeout }),
  };

  return { remote };
};

const isProvider = (value: unknown): value is IForeignProvider => {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'render') === 'function' &&
    typeof Reflect.get(value, 'destroy') === 'function'
  );
};

/** The host's loader: reads the remote list once and loads a remote through its own `load` function. */
export class ForeignRemotes {
  private readonly options: IForeignRemotesOptions;
  private task: Promise<IForeignRemote[]> | undefined;

  constructor(opts: IForeignRemotesOptions) {
    this.options = opts;
  }

  /**
   * Every remote of the list, each entry checked: a bad entry rejects with LIST_UNREADABLE.
   * The list is read and checked once and kept; a failed read is tried again on the next call, and
   * two calls at once share one read.
   */
  list(): Promise<IForeignRemote[]> {
    this.task ??= this.resolveList().catch((error: unknown) => {
      this.task = undefined;
      throw error;
    });

    return this.task;
  }

  async get(opts: IForeignGetOptions): Promise<IForeignRemote> {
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
   * Loads a remote and returns its provider factory.
   *
   * Two checks run at different times: the module's default export must be a function, and that is
   * checked here, so a wrong module rejects with PROVIDER_INVALID before any retry. What that
   * function returns must have `render` and `destroy`, and that is checked lazily, each time the
   * returned factory is called.
   *
   * A failed load is tried `retry.maxAttempts`
   * times in all, then rejects with LOAD_FAILED.
   */
  async load(opts: IForeignLoadOptions): Promise<TForeignProvider> {
    const remote = await this.get({ remote: opts.remote });

    const exposed = await this.fetchModule({ remote, isFresh: opts.isFresh === true });

    return this.toProvider({ remote: remote.name, exposed });
  }

  private async resolveList(): Promise<IForeignRemote[]> {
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

  private check(opts: { entries: unknown }): IForeignRemote[] {
    const { entries } = opts;

    if (!Array.isArray(entries)) {
      throw this.unreadable({
        message: '[ForeignRemotes] the remote list is not an array | return an array of remotes',
      });
    }

    const checked: IForeignRemote[] = [];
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

  private async fetchModule(opts: { remote: IForeignRemote; isFresh: boolean }): Promise<unknown> {
    const { remote, isFresh } = opts;

    try {
      const exposed = await this.withRetry({
        operation: `ForeignRemotes load ${remote.name}`,
        execution: async (attempt) => {
          const loaded: unknown = await remote.load({ isFresh: isFresh || attempt > 1 });

          return loaded;
        },
      });

      return exposed;
    } catch (error) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.BadGateway,
        messageCode: ForeignErrorCodes.LOAD_FAILED,
        message: `[ForeignRemotes] cannot load "${remote.name}" | check the remote is deployed and reachable`,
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
