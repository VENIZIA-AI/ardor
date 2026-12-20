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

## Exports

| Export | Kind | Purpose |
| --- | --- | --- |
| `DefaultRestDataProvider<TResource>` / `CountRestDataProvider<TResource>` | class | Default (`Content-Range`) and `/{resource}/count` providers |
| `IRestDataProviderOptions` / `INoAuthOptions` | interface | Options bound to `CoreBindings.REST_DATA_PROVIDER_OPTIONS` |
| `IDataProvider<TResource>` / `TReactAdminDataProvider<TResource>` | interface / type | 12-method extended and 9-method react-admin provider contracts |
| `ISendParams` / `INetworkResponse<T>` / `ICustomParams` | interface | `send()` params/response and extra list params |
| `CoreBindings` / `RequestBodyTypes` / `RequestCountData` | class | Keys and body/count constants |

## Options

Removed `noAuthPaths`/`noAuthPathRegex` or a non-`{ paths, regex }` `noAuth` throws when built.

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `url` | `string` | required | Base URL prepended to all resource paths |
| `noAuth.paths` | `Array<string>` | `undefined` | Exact paths (must include leading `/`) omitting `Authorization` and 401 refresh |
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

`getList` and `getManyReference` build the query with `buildListFilter({ params })`, which delegates to `ListFilterBuilder.build`.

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

- **Explicit filter mode:** when `params.filter.where` is defined, IGNIS filter keys (`fields`, `include`, `order`, `limit`, `offset`, `skip`) are kept as written.
- **Extra keys beside `where`:** other defined non-null keys beside `where` move into `where`.
- **Flat filter mode:** without `params.filter.where`, flat keys move into `where`, except `include` and `fields` (kept beside `where`), `params` (moved to query), and `noLimit` (dropped).
- **Sorting:** `params.sort` becomes `order: ["<field> <order>"]`.
- **Pagination:** `limit` is `perPage` and `skip` is `(page - 1) * perPage`. A missing or `< 1` page becomes `1`. Without `perPage`, neither is sent.
- **Disable pagination:** a truthy `noLimit` clears `limit`, `skip`, and `offset`.
- **Top-level query keys:** `params.filter.params` and `params.meta` (except `meta.extra`) move out of `filter` onto the query string.
- **Extra params:** defined keys on `params` other than `pagination`, `sort`, `filter`, `meta`, and `signal` go into `filter`. They do not override existing `where` keys.
- **References:** for `getManyReference`, `target` and `id` become `where[target] = id`.
- **Unknown keys:** IGNIS refuses filter keys it does not know and `where` keys that are not model columns.

## Totals from `Content-Range`

`getList` and `getManyReference` read the total from the response header `Content-Range: <unit> <start>-<end>/<total>`.

- A browser on another origin sees the header only when the server lists it in `Access-Control-Expose-Headers`.
- A missing total, or `*`, falls back to `data.length`.
- A backend that sends no `Content-Range`: use the [count provider](../extensions/count-provider), which asks `/{resource}/count`.

## Abort a request

`supportAbortSignal: true` passes query `signal` to `getList`, `getOne`, `getMany`, and `getManyReference` (writes take none; caveat: react-admin's batched `getMany` shares one caller's signal). For `send()`, pass `signal` in `ISendParams`. `params.method` accepts `HTTP.Methods` lowercase or uppercase; the wire request and `request`/`doRequest` overrides receive uppercase.

## Extended provider methods

- **`send({ resource, params, schema? })`:** sends arbitrary requests through the transport with auth, tracing, and 401 refresh. Missing `params.method` rejects before sending. Without `schema`, `data` is `unknown`; with a `schema` (object with `parse`, including zod), failures throw `FetchSchemaError` (502, `core.fetch.schema_mismatch`, paths/rules only, never data). Textual bodies parse as JSON; non-JSON text, 204, or empty non-attachment bodies fail with `invalid_json` before calling the schema.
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

- **4xx:** the server's own message with its arguments filled in, which is react-admin's default notification. `useNotifyError` instead shows the catalog sentence of the code, and never the server's text ([`useNotifyError`](./hooks/admin#notify-an-error-usenotifyerror)).
- **5xx (except `core.fetch.schema_mismatch`):** `ra.notification.http_error`. Call `useNotifyError` in mutation `onError` to show a complete catalog sentence instead.
- **No network or `TypeError`:** a `500` error showing `ra.notification.http_error` with code `core.system_error`.

What to know when logging:

- The network service throws the raw `ApplicationError` first. See [Error handling and 401 recovery](./network#error-handling-and-401-recovery).
- Below `500`, `normalized.text` keeps the raw template while `message` fills arguments in. Missing placeholders stay verbatim, `null` becomes `null`, objects become `[object Object]`, and `||||` plurals are not picked.
- `message` and `stack` can contain argument values. Log `normalized.code` where sensitive values must not appear.
- For `500+`, the transformed error keeps `statusCode`, `normalized.code`, `normalized.args`, and `extra`. The original network-service error sits in `cause`.
- Pre-send errors (such as an invalid header name), post-abort `TypeError`s, and `504` timeouts are not wrapped into `500`.
- Direct `doRequest`, `getDataSourceAuth()` repositories, and `request` overrides skipping `super` receive the raw network-service error unchanged.
- react-admin forwards thrown errors to `authProvider.checkError(error)`. See [`checkError`](./auth-provider#checkerror-params).
