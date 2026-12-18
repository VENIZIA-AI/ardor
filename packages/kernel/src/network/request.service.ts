import { getError } from '@venizia/ignis-inversion';
import { HTTP, type THttpMethod } from '@venizia/ignis-helpers/common';
import {
  AbortSignals,
  HttpHeaders,
  HttpResponseReader,
  NativeFetcher,
  NativeFetchNetworkRequest,
} from '@venizia/ignis-helpers/core';

import {
  type IAuthRecoveryOptions,
  type IDataSourceAuth,
  type IGetRequestPropsParams,
  type IGetRequestPropsResult,
  type INetworkResponse,
  type IResponseSchema,
  type INoAuthOptions,
  RequestTypes,
  type TRequestTimeoutOptions,
  type TRequestCountData,
  type TRequestType,
} from '#src/common/index';
import { AuthRecoveryHelper } from '#src/auth/recovery.helper';
import type { DefaultAuthService } from '#src/auth/service';
import { AbstractNetworkRequestService } from './abstract-request.service.ts';
import { NetworkResponseReader } from './response.reader.ts';
import { URLOrigin } from './url-origin.ts';

/** Who sent a request, and with which token: what a 401 is judged against. */
interface ISentSession {
  /** `undefined` when the service cannot tell who is signed in (no auth service, or no user id stored). */
  userId?: string;
  token?: string;
}

/**
 * The `normalized.code` of the 401 that answers a request whose session is gone: the user who sent it signed out or another user signed in while it was in flight.
 */
export const SESSION_CHANGED_CODE = 'ardor.network.session_changed';

/**
 * The `normalized.code` of the 504 a request rejects with when it outlives the configured `timeout`.
 */
export const NETWORK_TIMEOUT_CODE = 'ardor.network.timeout';

/** What `doRequest` takes besides a schema. */
type TDoRequestOptions = IGetRequestPropsResult & {
  /** @default this.baseURL */
  baseURL?: string;
  query?: Record<string, unknown>;
  type: TRequestType;
  method: THttpMethod;
  paths: string[];
  requestCountData?: TRequestCountData;
  /** Aborts this request only: a refresh its 401 started runs on for the other requests. */
  signal?: AbortSignal;
};

/**
 * Sends the requests of the data provider with its own sender. The repositories of
 * `@venizia/ardor/repository` send through IGNIS's `HttpDataSource`, from the optional peer
 * `@venizia/ignis-connectors`, which this service cannot import without making that peer required:
 * until IGNIS's transport core is in a required peer, two clients exist, and `getDataSourceAuth`
 * gives the second the session of the first.
 *
 * The options hold data (the base URL, headers, the no-auth lists, the refresh path); behaviour is
 * in the protected hooks, each taking one `opts` object, which a subclass overrides.
 */
export class DefaultNetworkRequestService extends AbstractNetworkRequestService {
  protected networkRequest: NativeFetchNetworkRequest;
  /** The origin and base path requests are sent to; an empty one makes `doRequest` throw. */
  protected baseURL: string;
  protected authRecovery?: IAuthRecoveryOptions;
  /** How long a request may take; see `IRestDataProviderOptions.timeout`. */
  protected timeout: TRequestTimeoutOptions;

  private readonly recovery: AuthRecoveryHelper;

  /** The session each data source request was sent under, keyed by the context object IGNIS hands to both hooks. */
  private readonly sentSessions = new WeakMap<object, ISentSession>();

  constructor(opts: {
    /** Which requests go without a token. */
    noAuth?: INoAuthOptions;
    /** The name of the underlying network request helper. */
    name: string;
    /**
     * An empty one makes `doRequest` refuse, unless it is given its own `baseURL`.
     * @default ''
     */
    baseURL?: string;
    /**
     * Sent with every request; a name set later with `setHeaders` replaces it.
     * @default {}
     */
    headers?: HeadersInit;
    /** Enables the refresh-and-retry after a 401. */
    authRecovery?: IAuthRecoveryOptions;
    /** What the default `refreshToken` saves the new token through. */
    authService?: DefaultAuthService;
    /**
     * Aborts each request that has not answered in time. Throws here for an invalid `milliseconds`.
     * @default { use: false }
     */
    timeout?: TRequestTimeoutOptions;
  }) {
    super({ scope: DefaultNetworkRequestService.name });
    const {
      name,
      baseURL = '',
      headers = {},
      noAuth = {},
      authRecovery,
      authService,
      timeout = { use: false },
    } = opts;

    DefaultNetworkRequestService.assertNoAuthOptions({
      options: opts,
      owner: new.target.name,
    });
    DefaultNetworkRequestService.assertTimeout({ timeout });
    this.timeout = timeout;
    this.headers = HttpHeaders.merge({ layers: [headers] });
    this.noAuthPaths = noAuth.paths;
    this.noAuthPathRegexes = this.compileNoAuthPathRegex({ input: noAuth.regex });
    this.baseURL = baseURL;
    this.authRecovery = authRecovery;
    this.authService = authService;
    this.recovery = new AuthRecoveryHelper({
      getRefreshTokenPath: () => {
        return this.authRecovery?.refreshTokenPath;
      },
      refresh: () => {
        return this.refreshToken();
      },
      onFailure: () => {
        return this.onAuthFailure();
      },
      isNoAuthPath: (paths) => {
        return this.isNoAuthPath({ resource: paths?.[0], paths });
      },
    });
    this.networkRequest = new NativeFetchNetworkRequest({
      name,
      // A filter travels as one JSON parameter, and a null is left out: what an IGNIS server reads.
      networkOptions: { baseUrl: baseURL, queryString: { nullish: 'skip', nested: 'json' } },
    });
  }

  /**
   * The headers of one call: its own alone, or the ones `setHeaders` holds now. The transport keeps no
   * default of ours, so a removed header is gone. A call with headers but no `content-type` sends none (`null`),
   * and so does a raw body (`FormData`, `Blob`, `URLSearchParams`, bytes, a stream) with none, so `fetch` writes it.
   */
  private toSendHeaders(opts: {
    headers?: HeadersInit;
    /** What the retry of a 401 adds or replaces: the fresh token. It does not change which `content-type` rule applies. */
    extra?: Record<string, string | null>;
    body?: unknown;
  }): Record<string, string | null> | undefined {
    const sent: Record<string, string | null> = {
      ...Object.fromEntries(new Headers(opts.headers ?? this.headers)),
      ...opts.extra,
    };

    if (opts.headers && !(HTTP.Headers.CONTENT_TYPE in sent)) {
      sent[HTTP.Headers.CONTENT_TYPE] = null;
    }

    if (
      typeof opts.body !== 'string' &&
      NativeFetcher.isRawBody(opts.body) &&
      !sent[HTTP.Headers.CONTENT_TYPE]
    ) {
      sent[HTTP.Headers.CONTENT_TYPE] = null;
    }

    return sent;
  }

  // --- Hooks -----------------------------------------------------------------------------------

  /**
   * Refreshes the session after a 401. `true`: refreshed, the request is retried; `false`: this
   * service has no refresh, or the session changed while the request was in flight (another user
   * signed in, the user signed out, or another tab refreshed): the new token is not saved, and the
   * failure of a refresh made for a session that is gone is not reported; a throw: the refresh
   * failed and `onAuthFailure` runs. The default posts to `authRecovery.refreshTokenPath` with no
   * body and saves the new token through `authService`, keeping the stored identity and roles;
   * with no path or no `authService` it answers `false`.
   */
  protected async refreshToken(): Promise<boolean> {
    const path = this.authRecovery?.refreshTokenPath;
    const { authService } = this;

    if (!path || !authService) {
      return false;
    }

    // The session this refresh is for: the answer belongs to it and to no other.
    const readSession = () => {
      return {
        userId: `${authService.getUser().userId}`,
        token: authService.getAuth()?.value,
      };
    };

    const startedFor = readSession();

    // `false`: another user, or none, is signed in now. `true`: the same user holds another token
    // now (another tab refreshed, or a new sign-in), which the retry uses. `undefined`: unchanged.
    const readChange = (): boolean | undefined => {
      const now = readSession();

      if (now.userId !== startedFor.userId) {
        return false;
      }

      return now.token === startedFor.token ? undefined : true;
    };

    let response: INetworkResponse<unknown>;

    try {
      const result = await this.doRequest({
        paths: [path],
        method: DefaultNetworkRequestService.toWireMethod({ method: HTTP.Methods.POST }),
        type: RequestTypes.SEND,
        headers: this.getRequestHeader({ resource: path }),
      });
      response = result;
    } catch (error) {
      const change = readChange();

      if (change === undefined) {
        throw error;
      }

      return change;
    }

    const user = authService.getUser();
    const change = readChange();

    // Signed out while the request was in flight: saving the token would start a session with no user.
    if (user.userId === undefined) {
      return false;
    }

    // The session moved on: this answer is for the one that asked, so it is not saved.
    if (change !== undefined) {
      this.logger.warn(
        '[refreshToken] The session changed while the refresh was in flight, its answer is dropped',
      );

      return change;
    }

    authService.saveAuth({
      userId: user.userId,
      username: user.username,
      referenceId: user.referenceId,
      provider: user.provider,
      token: this.readRefreshedToken({ data: response.data }),
    });

    return true;
  }

  // --- No-auth and recovery --------------------------------------------------------------------

  /**
   * Refreshes the session, once for every 401 in flight on either transport (see `AuthRecoveryHelper`).
   * Also what `DefaultAuthProvider.refreshToken` calls, so a refresh is made in one place.
   */
  refresh(): Promise<boolean> {
    const { userId, token } = this.readSession();

    return this.recovery.refresh({ key: `${userId}|${token}` });
  }

  /** The session signed in now: who, and with which token. */
  private readSession(): ISentSession {
    const userId = this.authService?.getUser().userId;

    return {
      userId: userId === undefined ? undefined : `${userId}`,
      token: this.resolveAuthToken()?.value,
    };
  }

  /** The 401 that answers a request whose session is gone: `DefaultAuthProvider.checkError` leaves the signed-in session alone for it. */
  private sessionChangedError(): Error {
    return getError({
      statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
      messageCode: SESSION_CHANGED_CODE,
      message: '[doRequest] The session that sent this request ended while it was in flight',
    });
  }

  /**
   * How the session changed since `sent`: `undefined` when it did not, `true` when the same user holds
   * another token now (the request can be sent again with it), `false` when the user who sent is gone. When
   * nobody can tell who sent, another token is a switch: it is never read as the same user's.
   */
  private readSessionChange(opts: { sent: ISentSession }): boolean | undefined {
    const { sent } = opts;
    const now = this.readSession();

    if (now.userId === sent.userId && now.token === sent.token) {
      return undefined;
    }

    return sent.userId !== undefined && now.userId === sent.userId && !!now.token;
  }

  /** `task` settles as it does, or the wait rejects with the reason of `signal` once it aborts; the task itself is not cancelled. */
  private static async untilAborted<TResult>(opts: {
    task: Promise<TResult>;
    signal?: AbortSignal;
  }): Promise<TResult> {
    const { task, signal } = opts;

    if (!signal) {
      return task;
    }

    let onAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_resolve, reject) => {
      onAbort = () => {
        return reject(signal.reason);
      };

      if (signal.aborted) {
        onAbort();

        return;
      }

      signal.addEventListener('abort', onAbort, { once: true });
    });

    try {
      const settled = await Promise.race([task, aborted]);

      return settled;
    } finally {
      if (onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
    }
  }

  /**
   * Whether the 401 of a request that `sent` is a session change for the caller: the user who sent is gone and
   * either the request was sent again since (`isRetried`) or another session is signed in now. A refresh that
   * failed and ended the session itself leaves nobody to protect, and its 401 stands.
   */
  private isSessionTaken(opts: { sent: ISentSession; isRetried: boolean }): boolean {
    // With no user to compare, the token that follows a refresh this service ran is that refresh's.
    if (opts.sent.userId === undefined && opts.isRetried) {
      return false;
    }

    // A user switch in progress (a token stored for another user than the identity) is someone signing in: it
    // reads no token, but it is not a sign-out.
    return (
      this.readSessionChange({ sent: opts.sent }) === false &&
      (opts.isRetried ||
        this.readSession().token !== undefined ||
        this.authService?.isSwitching() === true)
    );
  }

  /**
   * Spread into an `HttpDataSource`'s settings, so its requests carry the session headers and the
   * timezone as read at send time (and the channel and tracing id, given the data provider's
   * options), and a 401 to a request whose URL is on the origin of this service's `baseURL` joins
   * its shared `refresh`. A no-auth path gets no token.
   */
  getDataSourceAuth(
    opts?: Pick<IGetRequestPropsParams, 'restDataProviderOptions' | 'applicationInfo'>,
  ): IDataSourceAuth {
    return {
      resolvers: {
        authToken: (context) => {
          const { paths } = context;
          const sent = this.sentSessions.get(context);

          // The retry of a request whose user has gone must not carry the token of whoever signed in since.
          if (sent && this.readSessionChange({ sent }) === false) {
            return undefined;
          }

          const token = this.isNoAuthPath({ resource: paths[0], paths })
            ? undefined
            : this.resolveAuthToken();

          // Both hooks receive this very object, and a retry sends again under the session of that moment.
          this.sentSessions.set(context, {
            userId: this.readSession().userId,
            token: token?.value,
          });

          return token;
        },
        headers: () => {
          return Object.fromEntries(
            HttpHeaders.merge({
              layers: [this.getSessionHeaders(), opts ? this.getTracingHeaders(opts) : {}],
            }),
          );
        },
      },
      onUnauthorized: (context, info) => {
        if (!this.recovery.canRecover({ paths: context.paths })) {
          return Promise.resolve(false);
        }

        const sent = this.sentSessions.get(context);
        const change = sent ? this.readSessionChange({ sent }) : undefined;

        if (change === false) {
          return Promise.reject(this.sessionChangedError());
        }

        // The retry's own 401 stands, as for `doRequest`, and so does one to a URL on another origin.
        if (info.attempt >= 2 || !URLOrigin.isSame({ url: context.url, baseURL: this.baseURL })) {
          return Promise.resolve(false);
        }

        if (change === true) {
          return Promise.resolve(true);
        }

        return this.refresh().then((isRefreshed) => {
          // The retry sends again under the session of this refresh.
          if (sent && sent.userId === undefined && isRefreshed) {
            this.sentSessions.set(context, this.readSession());
          }

          return sent && this.isSessionTaken({ sent, isRetried: isRefreshed })
            ? Promise.reject(this.sessionChangedError())
            : isRefreshed;
        });
      },
      errorRootKey: NetworkResponseReader.ERROR_ROOT_KEY,
    };
  }

  /**
   * Sends the request and reads the response by `type`. Throws when `baseURL` (the option, else the
   * service's) is empty. A 401 on a path that can recover, to a request whose URL is on the origin
   * (scheme, host, port) of the service's own `baseURL`, triggers `refresh` and, if it refreshed,
   * one retry with the new token. Any other non-2xx response, or a retry that still fails, throws
   * the error read from the response. An aborted `signal` rejects with its reason, and a request
   * that outlives the service's `timeout` rejects with a 504 coded `NETWORK_TIMEOUT_CODE`. With a
   * `schema`, `data` is what it checked and typed; what it refuses, an empty answer included, throws a
   * `FetchSchemaError` (502).
   */
  doRequest<TResult>(
    opts: TDoRequestOptions & { schema: IResponseSchema<TResult> },
  ): Promise<INetworkResponse<TResult>>;
  /** As above with no schema: the `data` of the response is `unknown`. */
  doRequest(opts: TDoRequestOptions & { schema?: IResponseSchema }): Promise<INetworkResponse>;
  async doRequest(
    opts: TDoRequestOptions & { schema?: IResponseSchema },
  ): Promise<INetworkResponse> {
    const { baseURL = this.baseURL, paths, signal } = opts;

    if (!baseURL) {
      throw getError({
        message: '[doRequest] Invalid baseURL to send request!',
      });
    }

    const url = this.networkRequest.getRequestUrl({ baseUrl: baseURL, paths });

    const timeoutSignal = this.timeout.use
      ? AbortSignal.timeout(this.timeout.milliseconds)
      : undefined;
    const sendSignal =
      timeoutSignal && signal
        ? AbortSignals.any({ signals: [signal, timeoutSignal] })
        : (timeoutSignal ?? signal);

    try {
      const method = DefaultNetworkRequestService.toWireMethod(opts);
      const response = await this.sendAndRead({ ...opts, method, url, signal: sendSignal });

      return response;
    } catch (error) {
      // The combined signal keeps the reason of whichever source aborted first.
      if (
        this.timeout.use &&
        timeoutSignal?.aborted &&
        sendSignal?.reason === timeoutSignal.reason
      ) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.GatewayTimeout,
          messageCode: NETWORK_TIMEOUT_CODE,
          message: `[doRequest] The request to ${paths.join('/')} did not answer within ${this.timeout.milliseconds} ms`,
        });
      }

      throw error;
    }
  }

  /** `doRequest` once the URL is checked: the send, the refresh and retry after a 401, then the read. */
  private async sendAndRead(
    opts: TDoRequestOptions & { url: string; schema?: IResponseSchema },
  ): Promise<INetworkResponse> {
    const { url, type, method, paths, body, headers, query, requestCountData, signal, schema } =
      opts;

    const sentBody = method.toLowerCase() === HTTP.Methods.GET ? undefined : body;

    const sendOnce = (retryHeaders?: Record<string, string | null>) => {
      return this.networkRequest.getNetworkService().send(
        {
          url,
          method,
          params: query,
          body: sentBody,
          headers: this.toSendHeaders({ headers, extra: retryHeaders, body: sentBody }),
          signal,
          acceptStatus: () => {
            return true;
          },
        },
        this.logger,
      );
    };

    const sent = this.readSession();
    let isRetried = false;
    let fetched = await sendOnce();

    const isOnPath =
      fetched.status === HTTP.ResultCodes.RS_4.Unauthorized && this.recovery.canRecover({ paths });
    // A 401 that arrives after the session changed is not the new session's to refresh or to end.
    const change = isOnPath ? this.readSessionChange({ sent }) : undefined;

    if (change === false) {
      throw this.sessionChangedError();
    }

    if (isOnPath && URLOrigin.isSame({ url, baseURL: this.baseURL })) {
      let isRefreshed = change === true;

      if (change === undefined) {
        // The wait ends with this request's abort; the refresh itself keeps running for the others.
        const refreshed = await DefaultNetworkRequestService.untilAborted({
          task: this.refresh(),
          signal,
        });
        isRefreshed = refreshed;
      }

      // The session may have moved on while the refresh was in flight, or inside a `refreshToken` override.
      if (this.isSessionTaken({ sent, isRetried: isRefreshed })) {
        throw this.sessionChangedError();
      }

      // The shared refresh is never aborted for one request: this request stops when it returns.
      signal?.throwIfAborted();

      if (isRefreshed) {
        if (sentBody instanceof ReadableStream) {
          throw getError({
            message:
              '[doRequest] The session was refreshed, but a ReadableStream body cannot be sent a second time | Send the request again from your code, or send a body that can be read again (FormData, Blob, a string)',
          });
        }

        const authHeader = this.getRequestAuthorizationHeader();
        // The token's provider wins, and a token with none removes the one the call carried.
        const retryHeaders = {
          [HTTP.Headers.AUTHORIZATION]: authHeader.token,
          [HTTP.Headers.AUTH_PROVIDER]: authHeader.provider ?? null,
        };

        const result = await sendOnce(retryHeaders);
        fetched = result;
        isRetried = true;
      }
    }

    const status = fetched.status;

    // The retry may have been answered 401 after the user who sent it had gone too.
    if (
      isOnPath &&
      status === HTTP.ResultCodes.RS_4.Unauthorized &&
      this.isSessionTaken({ sent, isRetried })
    ) {
      throw this.sessionChangedError();
    }

    if (status < 200 || status >= 300) {
      const result2 = await HttpResponseReader.toApplicationError({
        response: fetched,
        rootKey: NetworkResponseReader.ERROR_ROOT_KEY,
      });
      throw result2;
    }

    const response = await NetworkResponseReader.read({
      response: fetched,
      type,
      requestCountData,
      schema,
    });

    return response;
  }
}
