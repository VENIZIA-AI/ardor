---
title: REST data provider
description: Options, configuration, HTTP mapping, and error handling for DefaultRestDataProvider and IDataProvider in ARDOR.
---

# REST data provider

`DefaultRestDataProvider` maps react-admin data queries to REST HTTP requests against an IGNIS backend. `BaseArdorApplication` binds it under `CoreBindings.DEFAULT_REST_DATA_PROVIDER` itself, as a singleton, so react-admin, the auth provider and every hook share one instance. Your application binds only its options: a `@configuration()` class with a `@provide({ key })` method, which `start()` binds as a lazy singleton:

```ts
import {
  configuration,
  CoreBindings,
  type IRestDataProviderOptions,
  provide,
} from '@venizia/ardor';

@configuration()
export class RestDataConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return {
      url: 'https://api.example.com',
      noAuth: { paths: ['/auth/sign-in'] },
      requestTracingChannel: 'admin',
    };
  }
}
```

To replace the provider with a subclass, bind the subclass class under the key in `bindContext()`: `.toProvider(MyRestDataProvider).setScope(BindingScopes.SINGLETON)` (the same line binds [CountRestDataProvider](../extensions/count-provider), for a backend that sends no `Content-Range`).

## What it does

`DefaultRestDataProvider` (`packages/admin/src/providers/rest-data.ts`) builds the default REST `IDataProvider`. It reads a list's total from the `Content-Range` header, which IGNIS CRUD list routes send. Only a backend that sends no such header needs [CountRestDataProvider](../extensions/count-provider).

| Export | Kind | Purpose |
| --- | --- | --- |
| `DefaultRestDataProvider<TResource>` | class | Inversion-of-control provider that instantiates and configures the default REST `IDataProvider`. |
| `CountRestDataProvider<TResource>` | class | For a backend with no `Content-Range`: a subclass that queries `/{resource}/count` for list totals. |
| `IRestDataProviderOptions` | interface | Configuration options bound to `CoreBindings.REST_DATA_PROVIDER_OPTIONS`. |
| `INoAuthOptions` | interface | Base options for paths requested without an `Authorization` header. |
| `IDataProvider<TResource>` | interface | The twelve-method provider interface consumed by react-admin and ARDOR services. |
| `TReactAdminDataProvider<TResource>` | type | The standard nine-method react-admin data provider interface. |
| `ISendParams` | interface | Parameters accepted by `IDataProvider.send()`. |
| `INetworkResponse<T>` | interface | Response object returned by `IDataProvider.send()`. |
| `ICustomParams` | interface | Custom parameter dictionary supported on read operations via `params.params`. |
| `CoreBindings` | class | Container keys: `REST_DATA_PROVIDER_OPTIONS` and `DEFAULT_REST_DATA_PROVIDER`. |
| `RequestBodyTypes` | class | Body serialization constants (`json`, `form-data`, `x-www-form-urlencoded`, `binary`, `none`). |
| `RequestCountData` | class | Count request constants (`DATA_ONLY`, `DATA_WITH_COUNT`). |

## Options

`IRestDataProviderOptions` configures network connectivity, authentication exclusions (`noAuth`, an `INoAuthOptions`), default headers, and token recovery. Options that carry the removed `noAuthPaths` or `noAuthPathRegex`, or a `noAuth` that is not `{ paths, regex }`, make the provider throw when it is built. For custom token refresh workflows, see [Auth recovery](../best-practices/auth-recovery).

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `url` | `string` | (Required) | Base URL prepended to all resource request paths. |
| `noAuth.paths` | `Array<string>` | `undefined` | Exact resource paths requested without an `Authorization` header and excluded from 401 refresh |
| `noAuth.regex` | `string \| RegExp \| Array<string \| RegExp>` | `undefined` | Patterns matching resource paths that must omit `Authorization` headers |
| `headers` | `HeadersInit` | `undefined` | Default HTTP headers included on every network request. |
| `requestTracingChannel` | `string` | `'100_WEB'` | Channel name sent in the `x-request-channel` HTTP header |
| `authRecovery` | `IAuthRecoveryOptions` | `undefined` | Recovery options for the token refresh |
| `timeout` | `TRequestTimeoutOptions` | `{ use: false }` | Aborts a request that has not answered within `milliseconds` |

- `noAuth.paths`: entries are compared by exact equality with the request resource as written, so a path written without the leading slash (such as `'auth/sign-in'`) does not match.
- `noAuth.regex`: set to `/./` to disable authentication on all paths. String patterns are compiled with `new RegExp(...)` and tested against both the resource string and the full joined URL path.
- `requestTracingChannel`: defaults to `RequestChannel.WEB` (`'100_WEB'`).
- `authRecovery`: `authRecovery.refreshTokenPath` sets the path of the token refresh endpoint. A request to it never starts a refresh, and the default `refreshToken` posts to it.
- `timeout`: `{ use: true, milliseconds: 15000 }` rejects a request still waiting after 15 seconds with a 504 coded `NETWORK_TIMEOUT_CODE`. `milliseconds` must be a positive integer, or building the provider throws. See [Abort and timeout](./network#abort-and-timeout).

## Example

```ts
import { type IDataProvider } from '@venizia/ardor';
import { type RaRecord } from 'ra-core';

interface Product extends RaRecord {
  id: string;
  name: string;
  price: number;
  status: string;
}

export async function manageProducts(dataProvider: IDataProvider): Promise<void> {
  const listResult = await dataProvider.getList<Product>('products', {
    pagination: { page: 1, perPage: 10 },
    sort: { field: 'price', order: 'DESC' },
    filter: { status: 'active' },
  });

  const items = listResult.data;

  const created = await dataProvider.create<Omit<Product, 'id'>, Product>('products', {
    data: { name: 'Desk Lamp', price: 45, status: 'draft' },
  });

  await dataProvider.update<Product>('products', {
    id: created.data.id,
    data: { status: 'active' },
    previousData: created.data,
  });

  if (items.length > 0) {
    await dataProvider.updateMany<Product>('products', {
      ids: items.map((product) => product.id),
      data: { status: 'archived' },
    });
  }
}
```

## HTTP request and response mapping

Each react-admin method maps to one HTTP call:

### `getList`

- HTTP: `GET /{resource}`
- Request: query `filter` JSON string (`where`, `order`, `limit`, `skip`, `include`, `fields`) plus query keys from `filter.params` and `meta`. Header `x-request-extra` from `meta.extra`. No body.
- Result: `{ data: RecordType[], total: number, meta?: { extra: ... } }`. `total` is read from the `Content-Range` header, falling back to `data.length`.

### `getOne`

- HTTP: `GET /{resource}/{id}`
- Request: query `filter` JSON string containing `params.meta.filter` (without `params`), plus query keys from `meta.filter.params`. `params.filter` is ignored. No body. Nothing in `meta.filter` is moved or dropped: IGNIS answers `422` to a key its filter does not have (it takes `where`, `fields`, `include`, `order`, `limit`, `offset` and `skip`).
- Result: `{ data: RecordType }` from the JSON response body.

### `getMany`

- HTTP: `GET /{resource}`
- Request: always a GET with the ids in `filter.where.id.inq`. The query `filter` JSON string contains `{ ...meta.filter, where: { ...meta.filter.where, id: { inq: ids } } }` without `params`, plus query keys from `meta.filter.params`. A very long id list can answer 414 or 431. No body. Nothing in `meta.filter` is moved or dropped: IGNIS answers `422` to a key its filter does not have (it takes `where`, `fields`, `include`, `order`, `limit`, `offset` and `skip`).
- Result: `{ data: RecordType[] }` from the JSON response array.

### `getManyReference`

- HTTP: `GET /{resource}`
- Request: same as `getList`, with `filter.where[target] = id`. Header `x-request-extra` from `meta.extra`. No body.
- Result: `{ data: RecordType[], total: number, meta?: { extra: ... } }`. `total` is read from the `Content-Range` header, falling back to `data.length`.

### `create`

- HTTP: `POST /{resource}`
- Request: JSON body `params.data`. No query.
- Result: `{ data: ResultRecordType }` containing the assigned `id`.

### `update`

- HTTP: `PATCH /{resource}/{id}`
- Request: JSON body `params.data`. `previousData` is not sent. No query.
- Result: `{ data: RecordType }` from the JSON response body.

### `updateMany`

- HTTP: `PATCH /{resource}`
- Request: JSON body `{ ...params.data, where: { id: { inq: ids } } }`. No query. Throws if `ids` is empty or if `params.data` contains a `where` property.
- Result: `{ data: Identifier[] \| undefined }` mapped from returned row IDs (`toAffectedIds`). Returns `undefined` if the response body is not an array.

### `delete`

- HTTP: `DELETE /{resource}/{id}`
- Request: no body. No query.
- Result: `{ data: RecordType }` from the JSON response body.

### `deleteMany`

- HTTP: `DELETE /{resource}`
- Request: JSON body `{ where: { id: { inq: ids } } }`. No query. Throws if `ids` is empty.
- Result: `{ data: Identifier[] \| undefined }` mapped from returned row IDs (`toAffectedIds`). Returns `undefined` if the response body is not an array.

> [!NOTE]
> `updateMany` and `deleteMany` send row selectors in the request body rather than the URL query string to avoid HTTP 414 and 431 errors on long ID lists. Backend endpoints handling bulk operations must support body-based selectors.

> [!NOTE]
> The `{id}` of `getOne`, `update` and `delete` is one path segment: the provider percent-encodes it, so an id with `/`, `?` or `#` reaches the server whole. The ids `.` and `..` cannot be a segment, and the call rejects before any request.

## Filter and pagination encoding

`getList` and `getManyReference` build filter parameters through the protected method `buildListFilter({ params })`, which delegates to `ListFilterBuilder.build` in `packages/admin/src/providers/list-filter.ts`:
- **Filter modes**: If `params.filter.where` is defined, the filter is treated as an explicit IGNIS filter: its filter keys (`fields`, `include`, `order`, `limit`, `offset`, `skip`) are sent as they are, and any other key beside `where` becomes a `where` entry, unless it is `null` or `undefined`. Otherwise, flat keys in `params.filter` become properties in `where`, except `include` and `fields`, which stay beside `where`, `params`, which goes to the query, and `noLimit`, which is not sent.
- **Sorting**: `params.sort.field` is serialized to `order: ["<field> <order>"]` (for example, `["price DESC"]`).
- **Pagination**: By default, `limit` is set to `perPage` and `skip` to `(page - 1) * perPage`; the page defaults to 1, and a page below 1 reads as page 1. Without a `perPage` (or with 0) neither is sent. If `params.filter.noLimit` is truthy, `limit`, `skip` and `offset` are set to `undefined`, disabling pagination. `noLimit` itself is never sent.
- **Top-level query parameters**: Parameters in `params.filter.params` and `params.meta` (excluding `meta.extra`) are moved out of the JSON filter payload and appended directly as top-level query parameters.
- **Extra parameters**: In `buildListFilter`, every other defined key of `params` (everything except `pagination`, `sort`, `filter`, `meta` and `signal`) goes into the filter: one named like a filter key (`include`, `limit`) sets that key, and any other becomes a `where` entry. An entry `where` already has wins over a moved key. A list param replaces a key of the same name that the filter had beside `where`, `where` included, as before. For `getManyReference`, `target` and `id` are taken out first and become `where[target] = id`. IGNIS refuses a filter key it does not have, and the server refuses a `where` key that is not a column of the model.
- **Totals**: The provider parses collection totals from the HTTP `Content-Range` header formatted as `<unit> <range-start>-<range-end>/<total>` (for example, `records 0-19/120`). The list route of an IGNIS CRUD controller sends it, so the default needs nothing more. If the header is absent or non-numeric (such as `records 0-19/*`), `total` defaults to the page row count (`data.length`); from another origin, the browser reads the header only when the server lists it in `Access-Control-Expose-Headers`. Only a backend that cannot send `Content-Range` and has a count route needs [CountRestDataProvider](../extensions/count-provider).

## Abort a request

The provider returns `supportAbortSignal: true`, so react-admin passes the `signal` of its queries to `getList`, `getOne`, `getMany` and `getManyReference`. A read that a newer filter or page replaced is aborted instead of running on. The writes take no signal, because react-admin passes none. One caveat of react-admin: its batched `getMany` (the references that several fields ask for in one tick) passes the signal of one caller for the whole batch, so unmounting one `ReferenceField` can abort the query of a sibling.

`params.method` of `send` is a `THttpMethod`: a value of `HTTP.Methods` from `@venizia/ignis-helpers/common` (lowercase) or the uppercase text. The request goes out in uppercase, and an override of `request` or `doRequest` receives it so; an override of `send` receives what the caller wrote.

To abort a request you send yourself, pass a `signal` in `ISendParams`:

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { type IDataProvider } from '@venizia/ardor';

export async function buildReport(opts: {
  dataProvider: IDataProvider;
  signal: AbortSignal;
}): Promise<unknown> {
  const { dataProvider, signal } = opts;
  const response = await dataProvider.send({
    resource: 'reports/build',
    params: { method: HTTP.Methods.POST, payload: { data: { year: 2026 } }, signal },
  });

  return response.data;
}
```

An aborted request rejects with the signal's reason (an `AbortError`). It is not a 401: it starts no refresh, and `checkError` resolves for it. The `signal` is never sent as a filter key.

## Extended provider methods

`IDataProvider` extends react-admin's nine data methods with three more methods, `send`, `getNetworkService` and `getDataSourceAuth`, and the optional `supportAbortSignal` flag:
1. `send({ resource, params, schema? })`: Issues arbitrary HTTP requests through the configured network transport with automatic authorization, tracing, and 401 refresh. The answer's `data` is `unknown`; with a `schema` (an object whose `parse` checks the value, a zod schema included) it is what the schema checked and typed, and what the schema refuses throws a `FetchSchemaError` (502) that names paths and rules, never the data. A schema sees the data as read: the rows of a list, the `Blob` of a file. A textual body is read as JSON whatever its type says. A request that carries a schema rejects, with issue `invalid_json` and without calling the schema, a textual body that is no JSON, a 204, and an empty body with no content type that is no attachment. Whatever `parse` throws is read as a refusal, so a bug inside it gives the same 502. To tell a refusal apart, compare `error.normalized.code` with `core.fetch.schema_mismatch`.
2. `getNetworkService(): DefaultNetworkRequestService`: Returns the underlying `DefaultNetworkRequestService` to configure dynamic headers, inspect the base URL, or execute direct network requests.
3. `getDataSourceAuth(): IDataSourceAuth`: Returns authentication resolvers (`resolvers.authToken`, `resolvers.headers`, `onUnauthorized`, `errorRootKey`) to configure an `HttpDataSource` in a repository so it shares headers, token, and 401 refresh with the data provider.

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';

import {
  type IDataProvider,
  type IResponseSchema,
  RequestBodyTypes,
  RequestCountData,
} from '@venizia/ardor';

// What checks the answer: any object with `parse`, a zod schema included.
const exportAnswer: IResponseSchema<{ downloadUrl: string }> = {
  parse: (data) => {
    if (
      typeof data !== 'object' ||
      data === null ||
      !('downloadUrl' in data) ||
      typeof data.downloadUrl !== 'string'
    ) {
      throw getError({ message: '[exportProducts] the answer holds no downloadUrl' });
    }

    return { downloadUrl: data.downloadUrl };
  },
};

export async function exportProducts(dataProvider: IDataProvider): Promise<string> {
  const response = await dataProvider.send({
    schema: exportAnswer,
    resource: 'products/export',
    params: {
      method: HTTP.Methods.POST,
      payload: { data: { format: 'csv' }, type: RequestBodyTypes.JSON },
      query: { notify: 'true' },
      requestCountData: RequestCountData.DATA_ONLY,
    },
  });

  return response.data.downloadUrl;
}

export function configureNetwork(dataProvider: IDataProvider): void {
  const networkService = dataProvider.getNetworkService();
  networkService.setHeaders({ headers: { 'x-tenant-id': 'tenant-42' } });

  const dataSourceAuth = dataProvider.getDataSourceAuth();
  if (dataSourceAuth.errorRootKey !== 'error') {
    throw getError({ message: '[configureNetwork] Unexpected error root key' });
  }
}
```

## Error handling

When the backend responds with an HTTP status outside the 200-299 range:
1. `DefaultNetworkRequestService` in `packages/kernel/src/base/services/network-request.ts` hands the response to IGNIS's `HttpResponseReader.toApplicationError` (`@venizia/ignis-helpers/core`), which unwraps the payload using the `'error'` root key.
2. `HttpResponseReader.toApplicationError` creates an application error with:
   - `statusCode`: HTTP status code from `response.status` (for example, 400, 401, 403, 404, 500).
   - `message`: `server.normalized?.text ?? server.message ?? \`HTTP ${response.status}\``. The data provider then changes it before it rejects (step 3).
   - `messageCode`: Server error code from `server.normalized?.code` (for example, `ERR_NOT_FOUND`).
   - `messageArgs`: Localization arguments from `server.normalized?.args`.
   - `extra`: Dictionary containing `extra.requestId` (assigned from `server.requestId`, preserving any upstream request ID in `extra.upstreamRequestIds`), or `undefined` if empty.
   - `cause`: Underlying server cause details from `server.details?.cause`.
3. `DefaultRestDataProvider.request` changes the error before it rejects. Below 500 it rejects with the same error, whose `message` has the arguments filled in (`Order 7 invalid`); react-admin's notifications show it. `normalized.text` keeps the template (`Order %{orderId} invalid`). A placeholder with no argument stays as written, a `null` argument is written as `null` and an object as `[object Object]`, and plural forms separated by `||||` are not picked. Because `message` can hold argument values, code that logs it logs those values, and the first line of `error.stack` can hold them too. Masking by argument name does not cover text: where a log must not hold them, leave out `message` and `stack` and log `normalized.code`. For a status of 500 or higher it rejects with a new `ApplicationError` instead: its `message` is `ra.notification.http_error`, which react-admin's notifications translate, and it keeps `statusCode`, `normalized.code`, `normalized.args` and `extra`. The error of step 2, with the server's text, is its `cause` (so the cause of step 2 is `cause.cause`), and `normalized.text` is the key too. A response schema mismatch (`core.fetch.schema_mismatch`) rejects as it is. Show `error.message` through `translate`, or call `useNotifyError`, which also shows your catalogue's own sentence for the code when it is complete; react-admin's own notifications do not, so call it in a mutation's `onError` for that. A repository that sends through `getDataSourceAuth()`, a direct `doRequest`, and a `request` override that does not call `super` get the error of step 2 unchanged.
   A request that gets no answer (server down, CORS refused, offline, a connection lost) rejects with a `TypeError` in the network layer. `request()` turns it into an `ApplicationError` with `statusCode` 500, `message` and `normalized.text` `ra.notification.http_error`, `normalized.code` `core.system_error`, and the `TypeError` as `cause`. Every `TypeError` the request rejects with while it is sent or read is treated so, a wrong URL, a JSON payload that holds a `BigInt` or a programming bug on that path included: read `cause`. A value refused before the request is sent, such as an invalid header name, still throws its own `TypeError`. A `TypeError` that arrives after the caller's `signal` aborted is kept, and the `timeout` of the provider stays a 504.
4. React-admin catches the thrown error and forwards it to `authProvider.checkError(error)`.
5. `DefaultAuthProvider.checkError` inspects `error?.status ?? error?.statusCode`. If status is 401, it rejects with `unauthenticatedRejection({ reason: 'unauthorized' })` (by default `{ redirectTo: this.loginPagePath }`, which has react-admin send the user to the login screen) and clears the session (`DefaultAuthService.cleanUp()`) unless that rejection says `logoutUser: false`. If status is 403, it rejects with `{ redirectTo: this.unauthorizedPagePath, logoutUser: false }` (`/access-denied` by default).
