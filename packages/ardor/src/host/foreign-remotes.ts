import { createInstance } from '@module-federation/runtime';
import { HTTP } from '@venizia/ignis-helpers/common';
import { Execution, NativeFetcher } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';
import {
  ForeignErrorCodes,
  ForeignRemoteTypes,
  type IForeignProvider,
  type TForeignProvider,
  type TForeignRemote,
} from '../wire';

/** How `ForeignRemotes` tries again when a load fails. */
export interface IForeignRetryOptions {
  /** The total number of tries, the first one included: 1 means no retry. A value below 1 counts as 1. */
  attempts: number;
  /** The wait between two tries, in milliseconds. */
  delayMs: number;
}

/** Options of `ForeignRemotes`. */
export interface IForeignRemotesOptions {
  /** The name of the host's own Module Federation instance. */
  name: string;
  /** The remotes themselves, or the URL of the `remotes.json` the host serves (a `TForeignRemote[]`). Both are checked by the same rules. */
  remotes: TForeignRemote[] | { url: string };
  /** Tries again when a load fails. Without it a load is tried once. */
  retry?: IForeignRetryOptions;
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

const DEFAULT_EXPOSE = 'application';
const NAME_PATTERN = /^[a-z][a-z0-9_-]*$/;
const NAME_RULE = 'name must match ^[a-z][a-z0-9_-]*$';

const toHttpUrl = (value: unknown): URL | undefined => {
  if (typeof value !== 'string' || !URL.canParse(value)) {
    return undefined;
  }

  const url = new URL(value);

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return undefined;
  }

  return url;
};

const parseRemote = (value: unknown): TParsedRemote => {
  if (typeof value !== 'object' || value === null) {
    return { problem: 'must be an object' };
  }

  const type: unknown = Reflect.get(value, 'type');
  const name: unknown = Reflect.get(value, 'name');
  const contractVersion: unknown = Reflect.get(value, 'contractVersion');

  if (typeof name !== 'string' || !NAME_PATTERN.test(name)) {
    return { problem: NAME_RULE };
  }

  if (contractVersion !== undefined && typeof contractVersion !== 'string') {
    return { problem: 'contractVersion must be a string when present' };
  }

  if (type === ForeignRemoteTypes.FEDERATION) {
    const entry: unknown = Reflect.get(value, 'entry');

    if (typeof entry !== 'string' || !toHttpUrl(entry)) {
      return { problem: 'entry must be an http: or https: URL' };
    }

    const remote: TForeignRemote = { type: ForeignRemoteTypes.FEDERATION, name, entry };

    return { remote: contractVersion === undefined ? remote : { ...remote, contractVersion } };
  }

  if (type === ForeignRemoteTypes.FRAME) {
    const url: unknown = Reflect.get(value, 'url');
    const origin: unknown = Reflect.get(value, 'origin');
    const parsed = toHttpUrl(url);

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

const readLocationHref = (): string | undefined => {
  const location: unknown = Reflect.get(globalThis, 'location');

  if (typeof location !== 'object' || location === null) {
    return undefined;
  }

  const href: unknown = Reflect.get(location, 'href');

  return typeof href === 'string' && href.length > 0 ? href : undefined;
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
   * A FRAME remote rejects with REMOTE_NOT_FEDERATION (400); a failed load is tried `retry.attempts`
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

    if (Array.isArray(remotes)) {
      return this.check({ entries: remotes, source: 'given to the constructor' });
    }

    const url = this.resolveUrl({ url: remotes.url });
    const entries = await this.read({ url });

    return this.check({ entries, source: `at ${url}` });
  }

  private resolveUrl(opts: { url: string }): string {
    const base = readLocationHref();

    if (base !== undefined && URL.canParse(opts.url, base)) {
      return new URL(opts.url, base).href;
    }

    if (base === undefined && URL.canParse(opts.url)) {
      return new URL(opts.url).href;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.BadGateway,
      messageCode: ForeignErrorCodes.LIST_UNREADABLE,
      message: `[ForeignRemotes] cannot resolve the remote list URL "${opts.url}" | give an absolute URL, a relative one needs a page (globalThis.location) to resolve against`,
    });
  }

  private async read(opts: { url: string }): Promise<unknown> {
    try {
      const fetcher = new NativeFetcher({ name: this.options.name });
      const response = await fetcher.get({ url: opts.url });
      const body: unknown = await response.json();

      return body;
    } catch (error) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.BadGateway,
        messageCode: ForeignErrorCodes.LIST_UNREADABLE,
        message: `[ForeignRemotes] cannot read the remote list at ${opts.url} | serve a remotes.json that holds a list of remotes`,
        cause: error,
      });
    }
  }

  private check(opts: { entries: unknown; source: string }): TForeignRemote[] {
    const { entries, source } = opts;

    if (!Array.isArray(entries)) {
      throw this.unreadable({
        message: `[ForeignRemotes] the remote list ${source} is not an array | serve a JSON array of remotes`,
      });
    }

    const checked: TForeignRemote[] = [];
    const names = new Set<string>();

    const indexed = entries.entries();

    for (const [index, entry] of indexed) {
      const parsed = parseRemote(entry);

      if ('problem' in parsed) {
        throw this.unreadable({
          message: `[ForeignRemotes] entry ${index} of the remote list ${source} is not valid: ${parsed.problem} | fix that entry`,
        });
      }

      if (names.has(parsed.remote.name)) {
        throw this.unreadable({
          message: `[ForeignRemotes] entry ${index} of the remote list ${source} repeats the name "${parsed.remote.name}" | give every remote its own name`,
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
    const attempts = Math.max(1, this.options.retry?.attempts ?? 1);
    const delayMs = this.options.retry?.delayMs ?? 0;
    let failure: unknown;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        this.federation.registerRemotes([{ name: opts.name, entry: opts.entry, type: 'module' }], {
          force: opts.isFresh || attempt > 0,
        });

        const exposed: unknown = await this.federation.loadRemote(`${opts.name}/${opts.expose}`);

        return exposed;
      } catch (error) {
        failure = error;

        if (attempt < attempts - 1) {
          await Execution.sleep({ ms: delayMs });
        }
      }
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.BadGateway,
      messageCode: ForeignErrorCodes.LOAD_FAILED,
      message: `[ForeignRemotes] cannot load "${opts.name}" | check the remote is deployed and serves CORS`,
      cause: failure,
    });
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
