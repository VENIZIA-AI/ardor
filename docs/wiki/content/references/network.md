---
title: Network service
description: DefaultNetworkRequestService (HTTP transport, headers, abort and timeout, 401 token recovery, and repository data source authentication).
---

# Network service

`DefaultNetworkRequestService` wraps platform `fetch` to build headers, encode request bodies, parse responses, coordinate 401 token recovery, and share auth with repository data sources.

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { CoreBindings, type IDataProvider, inject, type IResponseSchema, RequestCountData, RequestTypes, service } from '@venizia/ardor';

// `doRequest` sends only the headers given; `getRequestHeader` supplies session headers and `Authorization`.
@service()
export class AuditReportService {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    private readonly dataProvider: IDataProvider,
  ) {}

  async exportAuditLog(opts: { category: string; schema: IResponseSchema<{ id: string }> }) {
    const network = this.dataProvider.getNetworkService();
    network.setHeaders({ headers: { 'x-client-scope': 'audit-logs' } });
    const headers = network.getRequestHeader({ resource: '/audit/export' });

    const response = await network.doRequest({
      schema: opts.schema,
      type: RequestTypes.SEND,
      method: HTTP.Methods.POST,
      paths: ['/audit/export'],
      body: JSON.stringify({ category: opts.category }),
      headers: { ...headers, [HTTP.Headers.CONTENT_TYPE]: 'application/json' },
      requestCountData: RequestCountData.DATA_ONLY,
    });
    return response.data;
  }
}
```

## How to provide it

`DefaultRestDataProvider` creates and caches `DefaultNetworkRequestService` in `createNetworkService()`, forwarding `url` -> `baseURL`, `headers`, `noAuth`, `authRecovery`, and `timeout` from `CoreBindings.REST_DATA_PROVIDER_OPTIONS`. Access it via `dataProvider.getNetworkService()`. To customize it, subclass both and override `createNetworkService()` ([Auth recovery](../best-practices/auth-recovery)).

## Options

| Field | Type | Default | Meaning |
|---|---|---|---|
| `name` | `string` | required | Logger and transport scope (provider uses `'default-application-network-service'`) |
| `baseURL` / `url` | `string` | `''` | Base URL prepended to paths (`url` in `IRestDataProviderOptions`) |
| `headers` | `HeadersInit` | `{}` | Base headers sent on every request |
| `noAuth.paths` | `string[]` | `undefined` | Exact paths that omit `Authorization` |
| `noAuth.regex` | `string \| RegExp \| Array<string \| RegExp>` | `undefined` | Patterns tested against `resource` or joined paths |
| `authRecovery.refreshTokenPath` | `string` | `undefined` | Path excluded from 401 recovery |
| `authService` | `DefaultAuthService` | `undefined` | Optional `DEFAULT_AUTH_SERVICE` used by default `refreshToken` |
| `timeout` | `TRequestTimeoutOptions` | `{ use: false }` | Per-request timeout in ms |

Without `authService`, default `refreshToken` makes no request, and a custom `refreshToken` can trigger `ardor.network.session_changed` on concurrent in-flight requests because the service cannot tell who is signed in.

## Fetch transport

`DefaultNetworkRequestService` holds a `NativeFetchNetworkRequest` (`protected networkRequest`) with `queryString: { nullish: 'skip', nested: 'json' }` (filters serialize as JSON; `null` values are dropped). Paths escaping the base fail with 400. Relative `baseURL` values require a page or worker location. Non-2xx responses go to `HTTPResponseReader.toApplicationError`.

## Abort and timeout

Enable per-request timeouts in `REST_DATA_PROVIDER_OPTIONS`:

```ts
import type { IRestDataProviderOptions } from '@venizia/ardor';

export const restDataProviderOptions: IRestDataProviderOptions = {
  url: 'https://api.example.com',
  timeout: { use: true, milliseconds: 15000 },
};
```

- Applies to data provider and `doRequest` calls (including refresh), **not** `HTTPDataSource` repository calls.
- Custom `createNetworkService()` overrides must forward `timeout: this.restDataProviderOptions.timeout` or the option is ignored.
- Timed-out requests reject with `ApplicationError` (`statusCode: 504`, `normalized.code: NETWORK_TIMEOUT_CODE`). Through react-admin, that error sits in `cause` with `message: 'ra.notification.http_error'`.
- `milliseconds` must be a positive integer; invalid values fail `start()`.
- Pass `signal: controller.signal` to `doRequest` to cancel. Aborts reject with the signal reason (`AbortError`), take precedence over timeout, never start a refresh, and do not cancel a shared refresh already in flight.

## Headers and token resolution

Headers merge case-insensitively via IGNIS `HTTPHeader.merge`:

1. **Base and session:** constructor `headers`, `setHeaders({ headers })` / `removeHeaders({ keys })`, plus `timezone` (`App.TIMEZONE`) and `timezone-offset` (`App.TIMEZONE_OFFSET`).
2. **Locale:** `useRequestHeaderLocale` sets `HTTP.Headers.LOCALE`.
3. **Tracing:** `x-request-channel` (`requestTracingChannel`, default `RequestChannel.WEB` = `'100_WEB'`) and `x-request-id` (`${applicationInfo.name}_${uuidV4()}`).
4. **Authorization:** skipped when `isNoAuthPath({ resource })` is `true`; otherwise reads `resolveAuthToken()` (`authService.getAuth()` or `LocalStorageKeys.KEY_AUTH_TOKEN`), attaches `${type || 'Bearer'} ${value}`, and adds `x-auth-provider` if set.

## Encode a body and read a file name yourself

- `RequestBodyEncoder.encode({ payload: { data, type } })` returns typed `{ body }`: `FormData` for `form-data`, `URLSearchParams` for `x-www-form-urlencoded`, or `data` as passed for `json`, `none`, `binary`, or no type (`unknown` if `type` is only `string`).
- `NetworkResponseReader.readFilename({ headers })` extracts `filename*=` (UTF-8, decoded) first, then `filename=`, from `Content-Disposition` (or `undefined`). `NetworkResponseReader.read` returns the same `filename`.
- `BrowserFile.save({ blob, filename })` triggers a browser download (defaults to `download` when `filename` is absent).

```ts
import { getError } from '@venizia/ignis-inversion';
import { BrowserFile, type IResponseSchema, NetworkResponseReader, RequestBodyEncoder, RequestBodyTypes, RequestTypes } from '@venizia/ardor';

export const toUpload = (opts: { data: Record<string, unknown> }): FormData => {
  return RequestBodyEncoder.encode({ payload: { data: opts.data, type: RequestBodyTypes.FORM_DATA } }).body;
};

const file: IResponseSchema<Blob> = {
  parse: (data) => {
    if (!(data instanceof Blob)) {
      throw getError({ message: '[saveDownload] the response is not a file' });
    }
    return data;
  },
};

export const saveDownload = async (response: Response): Promise<void> => {
  const { data, filename } = await NetworkResponseReader.read({ schema: file, response, type: RequestTypes.GET_ONE });
  BrowserFile.save({ blob: data, filename });
};
```

## Error handling and 401 recovery

Non-2xx responses throw `ApplicationError` from IGNIS `HTTPResponseReader.toApplicationError` (reading root key `'error'`), populating `statusCode`, `message`, `normalized` (`text`, `code` defaulting to `'core.system_error'`, `args`), `extra` (`requestId`, `upstreamRequestIds`), and `cause`.

On 401, recovery runs when `AuthRecoveryHelper.canRecover({ paths })` is `true` (not no-auth, not `refreshTokenPath`) and the request is on the same origin as `baseURL`. See [Auth recovery](../best-practices/auth-recovery) for default refresh, `SESSION_CHANGED_CODE`, and `ReadableStream` retry limits.

## Repository data source authentication

`doRequest` and `@venizia/ardor/repository`'s `HTTPDataSource` use separate clients (`@venizia/ignis-connectors` is optional). Repositories get no service `timeout` (use `options.signal`), check paths differently, read empty/non-JSON bodies differently, and repeat primitive array query keys (`ids=1&ids=2`) instead of JSON (`ids=[1,2]`); arrays holding objects serialize as JSON.

Spread `dataProvider.getDataSourceAuth()` into `HTTPDataSource` to share `resolvers.authToken`, `resolvers.headers`, `onUnauthorized` (shared `refresh()`), and `errorRootKey: 'error'`:

```ts
import { CoreBindings, type IDataProvider, inject } from '@venizia/ardor';
import { HTTPDataSource } from '@venizia/ardor/repository';

export class AppDataSource extends HTTPDataSource {
  constructor(@inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) dataProvider: IDataProvider) {
    super({ baseURL: 'https://api.example.com', ...dataProvider.getDataSourceAuth() });
  }
}
```

Passing your own `resolvers` replaces both auth and headers, dropping the token. To add headers, spread `const auth = dataProvider.getDataSourceAuth()` and pass `resolvers: { ...auth.resolvers, headers: mine }`.

## Related

- [Repositories](./repository): `HTTPDataSource` and `HTTPRepository`
- [Data provider](./data-provider): options and provider methods
- [Auth recovery](../best-practices/auth-recovery): no-auth rules, 401 recovery and overriding `createNetworkService()`
