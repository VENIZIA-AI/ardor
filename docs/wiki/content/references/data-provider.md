---
title: REST data provider
description: Options, configuration, HTTP mapping, filter encoding, abort signals, and error handling for DefaultRestDataProvider and IDataProvider.
---

# REST data provider

`DefaultRestDataProvider` maps react-admin queries to REST calls against an IGNIS backend. `BaseArdorApplication` binds it as a singleton at `CoreBindings.DEFAULT_REST_DATA_PROVIDER`; your app binds only `CoreBindings.REST_DATA_PROVIDER_OPTIONS`:

```ts
import { configuration, CoreBindings, type IRestDataProviderOptions, provide } from '@venizia/ardor';

@configuration()
export class RestDataConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: 'https://api.example.com', noAuth: { paths: ['/auth/sign-in'] }, requestTracingChannel: 'admin' };
  }
}
```

To replace it (for example with [CountRestDataProvider](../extensions/count-provider) when a backend omits `Content-Range`), bind the subclass in `bindContext()` with `.toProvider(MyRestDataProvider).setScope(BindingScopes.SINGLETON)`.

## Options

Removed `noAuthPaths`/`noAuthPathRegex` or a non-`{ paths, regex }` `noAuth` throws when built.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `url` | `string` | required | Base URL prepended to all resource paths |
| `noAuth.paths` | `Array<string>` | `undefined` | Exact paths (leading `/`) omitting `Authorization` and 401 refresh |
| `noAuth.regex` | `string \| RegExp \| Array<string \| RegExp>` | `undefined` | Patterns matched against `resource` and joined path (`/./` disables auth entirely) |
| `headers` | `HeadersInit` | `undefined` | Default headers sent on every request |
| `requestTracingChannel` | `string` | `'100_WEB'` | `x-request-channel` header (`RequestChannel.WEB`) |
| `authRecovery` | `IAuthRecoveryOptions` | `undefined` | `{ refreshTokenPath }` (never triggers refresh; default `refreshToken` POSTs here) |
| `timeout` | `TRequestTimeoutOptions` | `{ use: false }` | Per-request timeout; positive integer ms or build throws (504 `NETWORK_TIMEOUT_CODE`; see [Abort and timeout](./network#abort-and-timeout)) |

## HTTP request and response mapping

| Method | HTTP | Request | Result |
| --- | --- | --- | --- |
| `getList` | `GET /{resource}` | query `filter` JSON (`where`, `order`, `limit`, `skip`, `include`, `fields`) + `filter.params`/`meta`; `x-request-extra` from `meta.extra` | `{ data, total, meta?: { extra } }` (`total` from `Content-Range`, else `data.length`) |
| `getOne` | `GET /{resource}/{id}` | query `filter` from `params.meta.filter` + `meta.filter.params` (`params.filter` ignored; unknown keys return `422`) | `{ data }` |
| `getMany` | `GET /{resource}` | query `filter` merges `where.id.inq` with `params.meta.filter` + `meta.filter.params` (very long ID lists can hit 414/431) | `{ data }` |
| `getManyReference` | `GET /{resource}` | same as `getList` with `where[target] = id` | `{ data, total, meta?: { extra } }` |
| `create` | `POST /{resource}` | JSON body `params.data` | `{ data }` (with assigned `id`) |
| `update` | `PATCH /{resource}/{id}` | JSON body `params.data` (`previousData` not sent) | `{ data }` |
| `updateMany` | `PATCH /{resource}` | JSON body `{ ...params.data, where: { id: { inq: ids } } }` (throws on empty `ids` or `data.where`) | `{ data: ids \| undefined }` (`toAffectedIds`) |
| `delete` | `DELETE /{resource}/{id}` | no body/query | `{ data }` |
| `deleteMany` | `DELETE /{resource}` | JSON body `{ where: { id: { inq: ids } } }` (throws on empty `ids`) | `{ data: ids \| undefined }` (`toAffectedIds`) |

- Bulk selectors travel in the JSON body to avoid HTTP 414/431; backends must support body selectors.
- `{id}` on `getOne`, `update`, and `delete` is percent-encoded as one path segment; empty, `.`, `..`, or lone surrogates reject before sending.

## Filter and pagination encoding

`getList` and `getManyReference` build the query with `buildListFilter({ params })` (`ListFilterBuilder.build`):

```ts
// Input: react-admin getList params
export const listParams = {
  pagination: { page: 2, perPage: 10 },
  sort: { field: 'price', order: 'DESC' },
  filter: { status: 'active' },
};

// Output: the query.filter JSON
export const queryFilter = { where: { status: 'active' }, order: ['price DESC'], limit: 10, skip: 10 };
```

- **Explicit filter mode:** with `params.filter.where`, IGNIS keys (`fields`, `include`, `order`, `limit`, `offset`, `skip`) stay as written; other defined non-null keys beside `where` move into `where`.
- **Flat filter mode:** without `params.filter.where`, flat keys move into `where`, except `include` and `fields` (kept beside `where`), `params` (moved to query), and `noLimit` (dropped).
- **Sorting & pagination:** `params.sort` becomes `order: ["<field> <order>"]`. `limit` is `perPage`, `skip` is `(page - 1) * perPage` (missing or `< 1` page becomes `1`). Missing `perPage` sends no limit. Truthy `noLimit` clears `limit`, `skip`, and `offset`.
- **Top-level query & extra params:** `params.filter.params` and `params.meta` (except `meta.extra`) move onto the query string. Defined params outside `pagination`, `sort`, `filter`, `meta`, and `signal` go into `filter` without overriding existing `where` keys.
- **References & unknown keys:** `getManyReference` sets `where[target] = id`. IGNIS rejects unknown filter keys and non-column `where` keys.

## Totals from `Content-Range`

`getList` and `getManyReference` read `total` from `Content-Range: <unit> <start>-<end>/<total>`:

- Cross-origin servers must expose it via `Access-Control-Expose-Headers`.
- A missing total or `*` falls back to `data.length`.
- Without `Content-Range`, use the [count provider](../extensions/count-provider) (`/{resource}/count`).

## Abort a request

`supportAbortSignal: true` passes `signal` to `getList`, `getOne`, `getMany`, and `getManyReference` (writes take none; react-admin's batched `getMany` shares one caller's signal). For `send()`, pass `signal` in `ISendParams`. `params.method` accepts `HTTP.Methods` in either case; the wire request and overrides receive uppercase.

## Extended provider methods

- **`send({ resource, params, schema? })`:** sends custom requests with auth, tracing, and 401 refresh. Missing `params.method` rejects before sending. With a `schema` (object with `parse`, such as zod), failures throw `FetchSchemaError` (502, `core.fetch.schema_mismatch`, paths/rules only, never data). Textual bodies parse as JSON; non-JSON text, 204, or empty non-attachment bodies fail with `invalid_json` before calling the schema.
- **`getNetworkService()`:** returns the cached `DefaultNetworkRequestService`.
- **`getDataSourceAuth()`:** returns `{ resolvers, onUnauthorized, errorRootKey }` for `HTTPDataSource`.

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { type IDataProvider, type IResponseSchema, RequestBodyTypes, RequestCountData } from '@venizia/ardor';

export const exportProducts = async (opts: {
  dataProvider: IDataProvider;
  schema: IResponseSchema<{ downloadURL: string }>;
}) => {
  const response = await opts.dataProvider.send({
    schema: opts.schema,
    resource: 'products/export',
    params: {
      method: HTTP.Methods.POST,
      payload: { data: { format: 'csv' }, type: RequestBodyTypes.JSON },
      query: { notify: 'true' },
      requestCountData: RequestCountData.DATA_ONLY,
    },
  });
  return response.data.downloadURL;
};
```

## Error handling

What the screen shows:

- **4xx:** the server's message with arguments filled in (react-admin default). `useNotifyError` shows the catalog sentence of the code instead ([`useNotifyError`](./hooks/admin#notify-an-error-usenotifyerror)).
- **5xx (except `core.fetch.schema_mismatch`):** `ra.notification.http_error` with original error in `cause` (keeping its `statusCode`, `normalized.code`, `normalized.args`, and `extra`).
- **No network or `TypeError` (when not aborted):** a `500` error showing `ra.notification.http_error` with the `TypeError` in `cause`.

Logging and passthrough notes:

- Below `500`, `normalized.text` keeps the raw template while `message` fills arguments in (missing placeholders stay verbatim, `null` becomes `null`, objects become `[object Object]`, `||||` plurals are not picked).
- `message` and `stack` can contain argument values; log `normalized.code` where sensitive values must not appear.
- Pre-send errors (such as an invalid header name) and post-abort `TypeError`s pass through unchanged. `504` timeouts keep `statusCode: 504` (not turned into `500`) with `message: 'ra.notification.http_error'` and the original error in `cause`.
- Direct `doRequest`, `getDataSourceAuth()` repositories, and `request` overrides skipping `super` receive the raw network-service error ([Error handling and 401 recovery](./network#error-handling-and-401-recovery)).
- react-admin forwards thrown errors to [`authProvider.checkError`](./auth-provider#checkerror-params).
