import type {
  TConstValue,
  THttpMethod,
  TNumberConstValue,
  TPrettify,
  TStringConstValue,
  TValueOf,
  ValueOptional,
  ValueOptionalExcept,
  TValueOrPromise,
} from '@venizia/ignis-helpers/common';
import type { TBuildInfoRecord } from '@venizia/ignis-helpers/core';
import type { TClass } from '@venizia/ignis-inversion';
import type * as Ignis from '@venizia/ignis-kernel';
import type { TExtraRequest } from '@venizia/ignis-kernel/repository';

import type { AbstractArdorApplication } from '@/base/applications/abstract';

import type {
  Environments,
  RequestBodyTypes,
  RequestCountData,
  RequestTypes,
  StorageAreas,
} from './constants';

/** A record id: a string or a number. IGNIS's `IdType` without `bigint`, which `JSON.stringify` and react-admin refuse. */
export type IdType = Ignis.NumberIdType | Ignis.StringIdType;

// The utility types are IGNIS's: one declaration, re-exported by name so ARDOR's surface is unchanged.
export type {
  TConstValue,
  TNumberConstValue,
  TPrettify,
  TStringConstValue,
  TValueOf,
  ValueOptional,
  ValueOptionalExcept,
  TValueOrPromise,
};

/** One of the `Environments` values. */
export type TEnvironment = TStringConstValue<typeof Environments>;

/** A request body before it is encoded: what to send, and how. */
export interface IRequestPayload {
  data: unknown;
  /** How `data` is encoded; it goes through as JSON when absent. */
  type?: TRequestBodyType;
}

/** What `IDataProvider.send` takes. */
export interface ISendParams {
  /** Required: `send` throws without it. */
  method?: THttpMethod;
  /** How the response is read. `RequestTypes.SEND` when absent. */
  requestType?: TRequestType;
  /** The body of the request. */
  payload?: IRequestPayload;
  /** Sent as the query string of the request. */
  query?: Record<string, unknown>;
  /** Added to the headers of this request. */
  headers?: Record<string, string | number>;
  /**
   * Whether the response carries a count; sent in `x-request-count`.
   * @default RequestCountData.DATA_ONLY
   */
  requestCountData?: TRequestCountData;
  /** The list extras to ask the route for, sent in `x-request-extra`. */
  extra?: TExtraRequest;
  /** Aborts the request; it then rejects with the signal's reason. */
  signal?: AbortSignal;
}

/**
 * How long a request may take before it is aborted and rejects with `NETWORK_TIMEOUT_CODE`.
 * `milliseconds` is a positive integer.
 */
export type TRequestTimeoutOptions = { use: false } | { use: true; milliseconds: number };

/** One of the `RequestBodyTypes` values. */
export type TRequestBodyType = TStringConstValue<typeof RequestBodyTypes>;

/** One of the `StorageAreas` values. */
export type TStorageArea = TStringConstValue<typeof StorageAreas>;

/** How `BrowserStorage` turns a value into text and back. `decode` may throw: `get` then gives the fallback. */
export interface IStorageCodec<TValue> {
  encode: (value: TValue) => string;
  decode: (text: string) => TValue;
}
/** One of the `RequestTypes` values. */
export type TRequestType = TStringConstValue<typeof RequestTypes>;

/** One of the `RequestCountData` values. */
export type TRequestCountData = TConstValue<typeof RequestCountData>;

/** What `DefaultNetworkRequestService.getRequestProps` takes. */
export interface IGetRequestPropsParams {
  /** Decides whether the request goes without a token (`noAuth`). */
  resource: string;
  /**
   * Whether the response carries a count.
   * @default RequestCountData.DATA_ONLY
   */
  requestCountData?: TRequestCountData;
  /** The body of the request, encoded by `getRequestProps`. */
  payload?: IRequestPayload;
  /** Gives the request channel. */
  restDataProviderOptions: IRestDataProviderOptions;
  /** Gives the name the tracing id starts with. */
  applicationInfo: IApplicationInfo;
  /** The list extras to ask the route for, sent in `x-request-extra`. */
  extra?: TExtraRequest;
}

/** The headers and the encoded body of a request. */
export interface IGetRequestPropsResult {
  headers?: HeadersInit;
  body?: unknown;
}

/**
 * Keys react-admin does not know ride on its params and become filter keys. A react-admin param type
 * is an interface, which has no index signature: spread it (`{ ...params }`) where this is expected.
 */
export interface ICustomParams {
  params?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * The identity `saveAuth` stores and `getUser` reads back: every field is absent when nothing is
 * stored. It has no index signature, so an interface of your own that has these fields fits it.
 */
export interface IStoredAuthUser {
  userId?: IdType;
  username?: string;
  referenceId?: IdType;
  provider?: string;
}

/** What `login` read from the sign-in response. `roles` are names. */
export interface ISignInSession {
  userId: IdType;
  token: Required<Pick<IAuthTokenRecord, 'value' | 'type'>>;
  roles: Array<string>;
}

/**
 * Data only: where the auth provider talks to, the `use: true` half of `TAuthProviderOptions`.
 * Behaviour is in `DefaultAuthProvider`'s protected hooks.
 */
export interface IAuthProviderOptions {
  paths?: {
    /**
     * Where `login` posts: the IGNIS auth controller's route.
     * @default '/auth/sign-in'
     */
    signIn?: string;
    /** Where `checkAuth` validates the stored token. Default: not called; the stored token is enough. */
    checkAuth?: string;
    /**
     * Where the admin goes once `login` resolves. `false`: nowhere, `login` resolves with
     * `redirectTo: false` and the page stays (a guest or kiosk shell).
     * @default '/'
     */
    afterLogin?: string | false;
  };
}

/**
 * What `CoreBindings.AUTH_PROVIDER_OPTIONS` holds: sign-in on with its `paths`, or off. Unbound means
 * `{ use: false }`: `ApplicationProviders.resolve` then hands react-admin no auth provider, and
 * every page is public.
 */
export type TAuthProviderOptions = { use: false } | ({ use: true } & IAuthProviderOptions);

/** How a request recovers from a 401. */
export interface IAuthRecoveryOptions {
  /**
   * A request to this path never starts a refresh: it is the refresh. Listing it in `noAuth.paths`
   * as well keeps the expired token off that request.
   * @example
   * ```ts
   * import { configuration, CoreBindings, provide } from '@venizia/ardor';
   *
   * @configuration()
   * export class ApiConfiguration {
   *   @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
   *   restDataProviderOptions() {
   *     return {
   *       url: 'https://api.example.com',
   *       // The refresh path is also a no-auth path: the expired token stays off that request, so the
   *       // server identifies the session another way, such as a cookie.
   *       noAuth: { paths: ['/auth/sign-in', '/auth/refresh'] },
   *       authRecovery: { refreshTokenPath: '/auth/refresh' },
   *     };
   *   }
   * }
   * ```
   */
  refreshTokenPath?: string;
}

/** One pattern or a list; a string is compiled with `new RegExp(...)`. */
export type TNoAuthPathRegex = string | RegExp | Array<string | RegExp>;

/**
 * Data only: the `noAuth` options. A request that matches goes without an `Authorization` header; to
 * send none at all (an API with no sign-in) set `noAuth: { regex: /./ }`.
 */
export interface INoAuthOptions {
  /**
   * Exact resource paths which will be requested without authorization header.
   */
  paths?: Array<string>;

  /**
   * Pattern(s) of resource paths which will be requested without authorization header.
   * Accept `RegExp` or `string` (which will be compiled with `new RegExp(...)`).
   */
  regex?: TNoAuthPathRegex;
}

/** Data only: where and how the REST data provider sends. */
export interface IRestDataProviderOptions {
  /** The base URL requests are sent to. */
  url: string;
  /** Which requests go without a token. Absent: every request carries the stored one. */
  noAuth?: INoAuthOptions;
  /**
   * Sent in `x-request-channel`.
   * @default RequestChannel.WEB
   */
  requestTracingChannel?: string;

  /** Sent with every request. */
  headers?: HeadersInit;

  /** Enables the refresh-and-retry after a 401. */
  authRecovery?: IAuthRecoveryOptions;

  /**
   * Aborts a request that has not answered within `milliseconds`; it rejects with a 504 whose
   * `normalized.code` is `NETWORK_TIMEOUT_CODE`. An invalid `milliseconds` throws when the provider is built.
   * @default { use: false }
   */
  timeout?: TRequestTimeoutOptions;
}

/** The token an application is signed in with. */
export interface IAuthTokenRecord {
  /** The authorization scheme; the service sends `Bearer` when it is empty or absent. */
  type?: string;
  value: string;
  provider?: string;
  /** The user the token was issued to, stored by `saveAuth`; absent on a token stored without it. */
  userId?: IdType;
}

/** What an `HttpDataSource` hook reads from the request it is asked about. */
export interface IDataSourceRequestContext {
  paths: Array<string>;
  /** The URL the request is sent to: a 401 recovers only on the origin of the service's `baseUrl`. */
  url: string;
}

/** What `onUnauthorized` is told besides the request: `attempt` is 1 for the first 401 and 2 for the retry's own. */
export interface IDataSourceUnauthorizedInfo {
  attempt: number;
}

/**
 * The settings an `HttpDataSource` takes, bound to one `DefaultNetworkRequestService`, so a
 * repository sends what the data provider sends: the same headers, the same token on the same
 * paths, and one shared refresh per 401 burst. The hooks run on every send, the retry included.
 */
export interface IDataSourceAuth {
  /** A `resolvers` of your own replaces both: spread this one into it to keep the token. */
  resolvers: {
    authToken: (context: IDataSourceRequestContext) => IAuthTokenRecord | undefined;
    headers: (context: IDataSourceRequestContext) => Record<string, string>;
  };
  onUnauthorized: (
    context: IDataSourceRequestContext,
    info: IDataSourceUnauthorizedInfo,
  ) => Promise<boolean>;
  errorRootKey: string;
}

/**
 * A schema that checks the data of a response: `parse` answers the checked value and throws what it
 * refuses. A zod schema is one. Whatever `parse` throws is read as a refusal, a bug inside it
 * included.
 */
export interface IResponseSchema<TResult = unknown> {
  parse(data: unknown): TResult;
}

/** What `DefaultNetworkRequestService.doRequest` answers. */
export interface INetworkResponse<TResult = unknown> {
  /** The response body, or its rows for a list. */
  data: TResult;
  /** The count the server sent, in the body or in `x-response-count`; absent when it sent none. */
  count?: number;
  /** GET_LIST and GET_MANY_REFERENCE: the total of `Content-Range`, else the page's own row count. */
  total?: number;
  /** A file response: its name and `Content-Disposition`. */
  filename?: string;
  contentDisposition?: string;
  /** What a route with list extras answered. */
  extra?: Record<string, unknown>;
}

/**
 * A feature package an application mounts: what it registers in the container. The admin package
 * extends it with resources, routes and messages (`TFeature`); the kernel knows no UI.
 */
export interface IFeatureBase {
  /** Unique within an application. */
  name: string;
  /**
   * The feature's `@configuration()` classes, by value. Referencing them keeps a bundler from
   * dropping a module nothing else imports, and `start()` checks each was discovered.
   * @default []
   */
  configurations?: Array<TClass<unknown>>;
  /**
   * The feature's own stereotyped classes, by value, in the shape of the application's
   * `artifacts()` index. Importing the feature module imports them, so discovery binds them, and
   * `start()` checks each was discovered.
   * @default {}
   */
  artifacts?: IArdorArtifactIndex;
  /**
   * The permission names the feature's pages use, in the application's vocabulary: metadata for a
   * role editor to list. Descriptive only, it enforces nothing; `access` on a route or a menu entry
   * is what asks `canAccess`.
   */
  permissions?: Array<string>;
}

/**
 * The index `ignis-artifacts generate` (from `@venizia/ignis-boot`) emits: every stereotyped class,
 * by value, per kind. Referencing them keeps a bundler from dropping a module nothing else imports,
 * and `start()` checks each was discovered. `controllers` stays empty in a browser application.
 *
 * The field names come from the installed IGNIS. A group a newer IGNIS adds passes this type, but
 * `start()` does not check it.
 */
export interface IArdorArtifactIndex
  extends
    Partial<Record<Exclude<keyof Ignis.IArtifactIndex, 'custom'>, ReadonlyArray<TClass<unknown>>>>,
    Pick<Ignis.IArtifactIndex, 'custom'> {}

/**
 * Answers whether the current actor may act on a resource. Bound by the application under
 * `CoreBindings.PERMISSION_PROVIDER`. It decides what the interface shows, not what a user is allowed
 * to do: the backend must check every permission on every request.
 */
export interface IPermissionProvider {
  canAccess(
    opts: Pick<Ignis.IAuthorizationRequest, 'resource' | 'action'> & { record?: unknown },
  ): Promise<boolean>;
}

/** The options of `RolePermissionProvider`, bound under `CoreBindings.PERMISSION_PROVIDER_OPTIONS`. */
export interface IRolePermissionProviderOptions {
  /**
   * Role name to grant patterns. A pattern is `'<resource>.<action>'`, `'<resource>.*'`, `'*.<action>'`
   * or `'*'`; anything else throws when the provider is built. A pattern has one `.`, so a resource whose
   * name contains a `.` cannot be named exactly: grant it with `'*.<action>'` or `'*'`, or give it a name without one.
   */
  grants: Record<string, ReadonlyArray<string>>;
}

/**
 * The contract of an application: lifecycle hooks, registration of artifacts, and `start`. Picked
 * from `AbstractArdorApplication`, so its signatures are the class's own.
 */
export interface IArdorApplication extends Pick<
  AbstractArdorApplication,
  | 'preConfigure'
  | 'postConfigure'
  | 'bindContext'
  | 'bindingList'
  | 'features'
  | 'artifacts'
  | 'service'
  | 'repository'
  | 'dataSource'
  | 'component'
  | 'start'
> {}

type TDeepPath = [never, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Values a path stops at: their members are not state. */
type TPathLeaf =
  | Date
  | RegExp
  | ReadonlySet<unknown>
  | ReadonlyMap<unknown, unknown>
  | Promise<unknown>
  | ((...args: never[]) => unknown);

type TIsAny<TValue> = 0 extends 1 & TValue ? true : false;

/**
 * The dotted paths of an object type, to `DeepLevel` levels (10 by default). An array, a `Date`, a
 * `Set`, a `Map`, a `Promise`, a function and an `any` field are leaves: the path stops at them.
 */
export type TPaths<T, DeepLevel extends number = 10> = DeepLevel extends 0
  ? never
  : T extends Array<unknown> | TPathLeaf
    ? never
    : T extends object
      ? {
          [K in keyof T]-?: K extends string | number
            ? TIsAny<T[K]> extends true
              ? `${K}`
              : NonNullable<T[K]> extends Array<unknown> | TPathLeaf
                ? `${K}`
                : NonNullable<T[K]> extends object
                  ? `${K}` | `${K}.${TPaths<NonNullable<T[K]>, TDeepPath[DeepLevel]>}`
                  : `${K}`
            : never;
        }[keyof T]
      : never;

/** The dotted paths of an object type, to `DeepLevel` levels (10 by default); unlike `TPaths`, only the paths down to a leaf value. */
export type TFullPaths<T, DeepLevel extends number = 10> = DeepLevel extends never
  ? never
  : T extends Array<infer U>
    ? TFullPaths<U>
    : T extends object
      ? {
          [K in keyof T]-?: K extends string | number
            ? T[K] extends object
              ? `${K}.${TFullPaths<T[K], TDeepPath[DeepLevel]>}`
              : `${K}`
            : never;
        }[keyof T]
      : never;

/**
 * What an application is: bound under `CoreBindings.APPLICATION_INFO`, and the name a tracing id starts
 * with. IGNIS's `IApplicationInfo`, so it takes keys of your own, plus ARDOR's `id`.
 */
export interface IApplicationInfo extends Ignis.IApplicationInfo {
  /**
   * Scopes the session and store keys in browser storage to this application (`LocalStorageKeys.scoped`),
   * so two applications on one origin do not share a session. Give every application of an origin an id.
   * Without one the keys are the unscoped ones.
   */
  id?: string;
}

/** The `build-info.json` that the `buildInfoFile` Vite plugin of `@venizia/ardor/vite` writes: IGNIS's build stamp and the installed versions of the framework packages. */
export interface IBuildInfoFile extends TBuildInfoRecord {
  frameworks: Record<string, string>;
}
