---
title: Network service
description: DefaultNetworkRequestService - HTTP transport, headers, abort and timeout, 401 token recovery, and repository data source authentication.
---

# Network service

ARDOR sends HTTP requests through `DefaultNetworkRequestService`, which wraps the platform `fetch` API. It builds headers, formats request bodies, parses responses, coordinates 401 token refresh, and shares authentication state with repository data sources.

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';

import {
  CoreBindings,
  type IDataProvider,
  inject,
  type IResponseSchema,
  RequestCountData,
  RequestTypes,
  service,
} from '@venizia/ardor';

export interface AuditReport {
  id: string;
  filename: string;
  generatedAt: string;
  recordCount: number;
}

// Any object with `parse` is a schema: it returns the checked value and throws what it refuses.
const auditReportSchema: IResponseSchema<AuditReport> = {
  parse: (data) => {
    if (
      typeof data !== 'object' ||
      data === null ||
      !('id' in data) ||
      typeof data.id !== 'string' ||
      !('filename' in data) ||
      typeof data.filename !== 'string' ||
      !('generatedAt' in data) ||
      typeof data.generatedAt !== 'string' ||
      !('recordCount' in data) ||
      typeof data.recordCount !== 'number'
    ) {
      throw getError({ message: '[exportAuditLog] the response is not a report' });
    }

    const { id, filename, generatedAt, recordCount } = data;

    return { id, filename, generatedAt, recordCount };
  },
};

@service()
export class AuditReportService {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    private readonly dataProvider: IDataProvider,
  ) {}

  async exportAuditLog(category: string): Promise<AuditReport> {
    const networkService = this.dataProvider.getNetworkService();

    networkService.setHeaders({
      headers: {
        'x-client-scope': 'audit-logs',
      },
    });

    // `doRequest` sends only the headers it is given; `getRequestHeader` returns the session headers, including the ones set above, and `Authorization`.
    const headers = networkService.getRequestHeader({ resource: '/audit/export' });

    const response = await networkService.doRequest({
      // `data` is what the schema checked and typed; without one it is `unknown`.
      schema: auditReportSchema,
      type: RequestTypes.SEND,
      method: HTTP.Methods.POST,
      paths: ['/audit/export'],
      body: JSON.stringify({ category }),
      headers: { ...headers, [HTTP.Headers.CONTENT_TYPE]: 'application/json' },
      requestCountData: RequestCountData.DATA_ONLY,
    });

    return response.data;
  }
}
```

## What it does

| Export | Kind | Purpose |
|---|---|---|
| `DefaultNetworkRequestService` | class | Core HTTP request service handling headers, bodies, response parsing, and 401 recovery |
| `NativeFetchNetworkRequest` | class | The IGNIS transport helper the service sends through: `fetch` with abort support |
| `NETWORK_TIMEOUT_CODE` | constant | `normalized.code` of the 504 a request rejects with when it outlives `timeout` |
| `TRequestTimeoutOptions` | type | The `timeout` option: `{ use: false }` or `{ use: true; milliseconds }` |
| `RequestBodyTypes` | class | Supported body format constants (`JSON`, `FORM_DATA`, `FORM_URL_ENCODED`, etc.) |
| `RequestTypes` | class | React-admin and kernel request type constants |
| `RequestCountData` | class | Flag constants for count responses (`DATA_ONLY`, `DATA_WITH_COUNT`) |
| `RequestChannel` | class | Default channel constant (`WEB`) |
| `LocalStorageKeys` | class | Local storage key constants including `KEY_AUTH_TOKEN` |
| `IAuthTokenRecord` | interface | Authentication token structure (`value`, `type`, `provider`, and the `userId` `saveAuth` stores with it) |
| `IDataSourceAuth` | interface | Authentication configuration shared with an `HTTPDataSource` |
| `IDataSourceRequestContext` | interface | Request path context passed to data source auth resolvers |
| `INoAuthOptions` | interface | Options defining path strings and regex patterns that bypass authentication |
| `IAuthRecoveryOptions` | interface | Authentication recovery configuration (`refreshTokenPath`) |
| `IGetRequestPropsParams` | interface | Input parameters passed to `getRequestProps` |
| `IGetRequestPropsResult` | interface | Normalized headers and body returned by `getRequestProps` |

`NativeFetchNetworkRequest` comes from `@venizia/ignis-helpers/core`.

## How to provide it

`DefaultNetworkRequestService` is not bound directly under its own container key. Instead, the REST data provider (`DefaultRestDataProvider`, bound under `CoreBindings.DEFAULT_REST_DATA_PROVIDER`) instantiates it in its protected `createNetworkService()` method and caches it. Callers access the service via `dataProvider.getNetworkService()`.

The data provider constructs the service using options injected from `CoreBindings.REST_DATA_PROVIDER_OPTIONS`:
- `url` becomes `baseURL`
- `headers` becomes base headers
- `noAuth.paths` and `noAuth.regex` configure unauthenticated endpoints
- `authRecovery` configures token refresh exclusion paths
- `timeout` aborts a request that has not responded in time

To supply custom network behavior, such as handling token refresh or in-memory credentials, subclass `DefaultNetworkRequestService` and override `createNetworkService()` on a `DefaultRestDataProvider` subclass (see [Auth recovery](../best-practices/auth-recovery) and [Data provider](./data-provider)).

The configuration relies on the following defaults and container keys:
- Default class: `DefaultNetworkRequestService`, instantiated by `DefaultRestDataProvider`.
- Options key: `CoreBindings.REST_DATA_PROVIDER_OPTIONS` (`@app/application/options/rest/data`).
- Provider key: `CoreBindings.DEFAULT_REST_DATA_PROVIDER` (`@app/application/data/rest/default`).

## Options

`DefaultNetworkRequestService` accepts constructor options conforming to `{ noAuth?: INoAuthOptions; name: string; baseURL?: string; headers?: HeadersInit; authRecovery?: IAuthRecoveryOptions; authService?: DefaultAuthService; timeout?: TRequestTimeoutOptions }`. In standard ARDOR applications, these options are configured through `IRestDataProviderOptions` and passed by the data provider to the network service.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `name` | `string` | *(required)* | Identifier scope for logger tagging and the transport instance. |
| `baseURL` / `url` | `string` | `''` | Base endpoint URL prepended to all request paths. |
| `headers` | `HeadersInit` | `{}` | Base headers included in every HTTP request. |
| `noAuth.paths` | `string[]` | `undefined` | Exact resource paths that bypass the `Authorization` header. |
| `noAuth.regex` | `string \| RegExp \| Array<string \| RegExp>` | `undefined` | Patterns tested against `resource` or joined paths to bypass authorization. |
| `authRecovery.refreshTokenPath` | `string` | `undefined` | Path substring excluded from 401 recovery retries. |
| `authService` | `DefaultAuthService` | `undefined` | The auth service the default `refreshToken` saves the new token through. |
| `requestTracingChannel` | `string` | `RequestChannel.WEB` (`'100_WEB'`) | Channel sent in the `x-request-channel` header. |
| `timeout` | `TRequestTimeoutOptions` | `{ use: false }` | Aborts each request after `milliseconds`; see [Abort and timeout](#abort-and-timeout). |

- **`name`:** Used for logger tagging and the underlying `NativeFetchNetworkRequest` transport instance. In `DefaultRestDataProvider`, this defaults to `'default-application-network-service'`.
- **`baseURL` / `url`:** Trailing slashes are automatically stripped. In `IRestDataProviderOptions`, this is specified as `url`.
- **`headers`:** Keys are converted to lowercase and merged with runtime headers.
- **`noAuth.paths`:** Entries are compared as written, matching the leading slash of paths like `'/auth/sign-in'`.
- **`noAuth.regex`:** A regular expression pattern or patterns. String patterns are compiled via `new RegExp`. Set to `/./` to bypass authorization on all endpoints.
- **`authRecovery.refreshTokenPath`:** Excluded from 401 recovery retries to prevent recursive refresh loops. It is also the path the default `refreshToken` posts to.
- **`authService`:** `DefaultRestDataProvider.value(container)` gives it the optional `CoreBindings.DEFAULT_AUTH_SERVICE` binding; without it the default `refreshToken` makes no request.
- **Your own `refreshToken`:** with no `authService`, an override that saves a new token itself must keep the identity of the session it refreshed, or return the new token, so the transport can tell a refresh from another user's sign-in in another tab during it; the default path does.
- **`requestTracingChannel`:** Sent when `getRequestProps` prepares request options from `IRestDataProviderOptions`.

## Fetch transport

ARDOR uses standard platform `fetch` through the IGNIS `NativeFetchNetworkRequest` (`@venizia/ignis-helpers/core`); it keeps no copy of it. `DefaultNetworkRequestService` holds one (`protected networkRequest`, constructed in its constructor at `packages/kernel/src/network/request.service.ts`) with `queryString: { nullish: 'skip', nested: 'json' }`, so a filter object is sent as one JSON parameter and a `null` is left out. A path that leaves the base (a dot segment, a backslash, a control character) is refused by IGNIS with a 400 that starts `A request path must stay under the base path`, and a relative base URL needs a page or worker location to resolve against. `doRequest` accepts every status and reads the `Response` itself, so a 4xx or 5xx reaches `HTTPResponseReader.toApplicationError`, and a call that carries headers sends those alone.

- `getNetworkService()` returns the fetcher, whose `send` resolves a `Response`.
- `getWorker()` returns the global `fetch` function.

For non-HTTP transports such as WebSockets or custom protocols, see [Custom transport](../extensions/custom-transport).

## Abort and timeout

A hung server keeps a request waiting forever unless you set a timeout. Turn it on in the data provider options:

```ts
import { configuration, CoreBindings, type IRestDataProviderOptions, provide } from '@venizia/ardor';

@configuration()
export class APIConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return {
      url: 'https://api.example.com',
      timeout: { use: true, milliseconds: 15000 },
    };
  }
}
```

- Each request of the data provider and of `doRequest`, the refresh request included, gets its own `milliseconds`. A repository request through an `HTTPDataSource` does not.
- A provider subclass that overrides `createNetworkService()` passes `timeout: this.restDataProviderOptions.timeout` to the service it builds, or the option has no effect.
- A request that outlives it rejects with an `ApplicationError`: `statusCode` 504, `normalized.code` `NETWORK_TIMEOUT_CODE`, and a message naming the path and the milliseconds. Through the data provider that error is the `cause`, and the message is `ra.notification.http_error` (see [Data provider](./data-provider#error-handling)).
- `milliseconds` must be a positive integer; any other value throws when the data provider is built, so `start()` fails.
- The default is `{ use: false }`: no timeout.

`doRequest` also takes a `signal` (an `AbortSignal`). An aborted request rejects with the signal's reason, an `AbortError` for `controller.abort()`. It is not a 401: it starts no refresh, and `DefaultAuthProvider.checkError` resolves for it. With a timeout on, a user abort still rejects with the abort, never with the timeout code.

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { DefaultNetworkRequestService, RequestTypes } from '@venizia/ardor';

export async function readHealth(controller: AbortController): Promise<unknown> {
  const network = new DefaultNetworkRequestService({
    name: 'health',
    baseURL: 'https://api.example.com',
    noAuth: { regex: /./ },
  });

  const response = await network.doRequest({
    type: RequestTypes.SEND,
    method: HTTP.Methods.GET,
    paths: ['/health'],
    signal: controller.signal,
  });

  return response.data;
}
```

> [!NOTE]
> An abort cancels its own request only. A refresh its 401 started runs on for the other requests waiting on it; the aborted request then sends no retry.

## Headers and token resolution

`DefaultNetworkRequestService` keeps its headers in a `Headers` object and merges sources with IGNIS's `HTTPHeader.merge` (`@venizia/ignis-helpers/core`). Header names are case-insensitive, so a later value replaces an earlier one without case collisions.

Headers are assembled in layers:
1. **Base and session headers:** Constructed from constructor `headers` and dynamic headers added via `setHeaders({ headers })` (or removed via `removeHeaders({ keys })`). Session headers automatically include `timezone` (`App.TIMEZONE`) and `timezone-offset` (`App.TIMEZONE_OFFSET`).
2. **Locale header:** The `useRequestHeaderLocale` hook connects react-admin locale state with the network service, executing `networkService.setHeaders({ headers: { [HTTP.Headers.LOCALE]: locale } })` so that subsequent requests include the active locale.
3. **Tracing headers:** `x-request-channel` is set to `restDataProviderOptions.requestTracingChannel` (default `RequestChannel.WEB` which is `'100_WEB'`). `x-request-id` is generated via `buildRequestTracingId({ applicationInfo })`, defaulting to `${applicationInfo.name}_${uuidV4()}`.
4. **Authorization header:** When `isNoAuthPath({ resource })` returns `false`, `getRequestAuthorizationHeader()` retrieves the authentication token via the protected `resolveAuthToken()` hook. With an `authService` (the data provider passes its own), the hook reads `authService.getAuth()`; without one, `DefaultNetworkRequestService.readAuthTokenFromStorage()` reads `LocalStorageKeys.KEY_AUTH_TOKEN` (`@app/auth/token`) from `localStorage`. The header is set as `${type} ${value}`, with `Bearer` as the type when it is empty or absent. If `provider` is defined on the token record, an `x-auth-provider` header is attached.

If an endpoint path matches an entry in `noAuth.paths` or matches a pattern in `noAuth.regex`, the `Authorization` header is omitted:

```ts
import { DefaultNetworkRequestService } from '@venizia/ardor';

export function configureHeaders(): Record<string, string> {
  const network = new DefaultNetworkRequestService({
    name: 'api',
    baseURL: 'https://api.example.com',
    noAuth: { paths: ['/auth/sign-in'], regex: [/^public\//] },
  });

  network.setHeaders({ headers: { 'x-tenant-id': 'tenant-42' } });
  network.removeHeaders({ keys: ['x-tenant-id'] });

  return network.getRequestHeader({ resource: '/auth/sign-in' });
}
```

## Encode a body and read a file name yourself

`RequestBodyEncoder.encode({ payload })`, with `payload` as `{ data, type }`, builds the body the service sends, and its overloads type the result: a `FormData` for `form-data`, a `URLSearchParams` for `x-www-form-urlencoded`, and the data you passed for `json`, `none`, `binary` or no type. A `payload.type` that is only a `string` gives `body: unknown`. The result of the first two goes to any API that takes `string | object` without a cast.

`NetworkResponseReader.readFilename({ headers })` returns the file name a `Content-Disposition` header names: `filename*=` (UTF-8, decoded) first, then `filename=`, or `undefined`. `NetworkResponseReader.read` returns the same name as `filename`.

```ts
import { RequestBodyEncoder, RequestBodyTypes, NetworkResponseReader } from '@venizia/ardor';

export const toUpload = (data: Record<string, unknown>): FormData => {
  const { body } = RequestBodyEncoder.encode({
    payload: { data, type: RequestBodyTypes.FORM_DATA },
  });

  return body;
};

export const fileNameOf = (response: Response): string | undefined => {
  return NetworkResponseReader.readFilename({ headers: response.headers });
};
```

To hand a download to the user, read the file and save it. `BrowserFile.save({ blob, filename })` makes the browser download the blob under that name, or `download` when there is none; it works in a browser only:

```ts
import { getError } from '@venizia/ignis-inversion';

import {
  BrowserFile,
  type IResponseSchema,
  NetworkResponseReader,
  RequestTypes,
} from '@venizia/ardor';

const file: IResponseSchema<Blob> = {
  parse: (data) => {
    if (!(data instanceof Blob)) {
      throw getError({ message: '[saveDownload] the response is not a file' });
    }

    return data;
  },
};

export const saveDownload = async (response: Response): Promise<void> => {
  const { data, filename } = await NetworkResponseReader.read({
    schema: file,
    response,
    type: RequestTypes.GET_ONE,
  });

  BrowserFile.save({ blob: data, filename });
};
```

## Error handling and 401 recovery

When a response returns a non-2xx HTTP status, `DefaultNetworkRequestService.doRequest` throws an `ApplicationError` created by IGNIS's `HTTPResponseReader.toApplicationError` (`@venizia/ignis-helpers/core`), which reads the error body under the root key `'error'` (`NetworkResponseReader.ERROR_ROOT_KEY`):
- `error.statusCode`: The HTTP status code of the response.
- `error.message`: Server normalized text, server message, or `'HTTP ' + response.status`.
- `error.normalized`: Server normalized details containing `text`, `code` (`error.normalized.code`, defaulting to `'core.system_error'`), and interpolation arguments `args` (`error.normalized.args`).
- `error.extra`: Server extra metadata, including `requestId` and `upstreamRequestIds`.
- `error.cause`: Underlying cause details (`server.details?.cause`).

When a request receives a 401 Unauthorized status, `doRequest` triggers token recovery if `AuthRecoveryHelper.canRecover({ paths })` returns `true`:
- The resource must not match `noAuth.paths` or `noAuth.regex`.
- The path must not contain `authRecovery.refreshTokenPath`.
- The request goes to the origin of `baseURL`. A 401 from another origin is thrown as it is.

Recovery calls `refresh()`, which delegates to the protected `refreshToken()` hook:
- Concurrent requests of one session share a single in-flight refresh, preventing duplicate refresh calls. The next user's 401 never waits for the first user's refresh.
- If `refreshToken()` resolves `true`, `doRequest` retrieves updated authorization headers and retries the original request once. A request whose body is a `ReadableStream` is not retried: it rejects with a message that says so.
- If `refreshToken()` resolves `false` (the default without a `refreshTokenPath` or an auth service), no retry is attempted and the 401 error is thrown. With a path, the default posts to it and saves the new token.
- If `refreshToken()` throws, `onAuthFailure()` runs, and the original 401 error is thrown.

## Repository data source authentication

The data provider and the repositories use two HTTP clients: `doRequest` sends with its own sender, and the repositories of `@venizia/ardor/repository` send through IGNIS's `HTTPDataSource`, which lives in the optional peer `@venizia/ignis-connectors`. The service cannot import that peer without making it required, so the two stay apart until IGNIS's transport core is in a required peer; `getDataSourceAuth` is what gives the second client the session, headers and 401 recovery of the first. They differ in the timeout the service adds (a repository call gets none; its `options.signal` aborts it), in how a path is checked, in how an empty or non-JSON body is read, and in how a list of numbers or strings in the query is written: `doRequest` sends one JSON parameter (`ids=[1,2]`), the data source repeats the key (`ids=1&ids=2`).

`DefaultNetworkRequestService.prototype.getDataSourceAuth(opts)` provides an `IDataSourceAuth` configuration object. `DefaultRestDataProvider.prototype.getDataSourceAuth()` forwards this to repository data sources (`HTTPDataSource` in `@venizia/ardor/repository`), ensuring repository queries share the exact authentication, headers, and refresh handling of the data provider.

The hand-off implements four properties of the request service:
- `resolvers.authToken`: Resolves the authentication token via `resolveAuthToken()`, or returns `undefined` for paths matching `isNoAuthPath`.
- `resolvers.headers`: Merges session headers (`timezone`, `timezone-offset`, dynamic headers) with tracing headers (`x-request-channel`, `x-request-id`).
- `onUnauthorized`: Coordinates 401 recovery using the same shared `refresh()` method so data provider calls and repository requests share a single refresh attempt.
- `errorRootKey`: Configured to `'error'` to match IGNIS server error payloads.

```ts
import {
  CoreBindings,
  type IDataProvider,
  inject,
} from '@venizia/ardor';
import { HTTPDataSource } from '@venizia/ardor/repository';

export class AppDataSource extends HTTPDataSource {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    dataProvider: IDataProvider,
  ) {
    super({
      baseURL: 'https://api.example.com',
      ...dataProvider.getDataSourceAuth(),
    });
  }
}
```

A `resolvers` of your own in the same `super({ ... })` replaces both of them, and the requests then go without the token. To add headers, spread them: `const auth = dataProvider.getDataSourceAuth();` then `resolvers: { ...auth.resolvers, headers: mine }`.

For more details on repositories and data sources, see [Repositories](./repository), [Data provider](./data-provider), [Auth provider](./auth-provider), and [Auth recovery](../best-practices/auth-recovery).
