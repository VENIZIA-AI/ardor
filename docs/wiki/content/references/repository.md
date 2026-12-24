---
title: Repositories
description: Using HTTPRepository and HTTPDataSource in ARDOR, bridging credentials with getDataSourceAuth, Content-Range counting, and registration.
---

# Repositories

`HTTPRepository` reads and writes one remote backend resource over an `HTTPDataSource` using IGNIS query filters. Declare both classes with their stereotypes, and resolve the repository in components with `Ardor.useRepository({ target })`:

<<< @/../../../examples/5-mins-qs/src/datasources/api.datasource.ts{ts}

<<< @/../../../examples/5-mins-qs/src/repositories/product.repository.ts{ts}

`@repository` injects the datasource into constructor parameter 0. `AutoArtifacts` registers decorated classes under `src/` (see [Auto boot](../guides/core-concepts/auto-boot)); to register by hand, call `this.dataSource(...)` and `this.repository(...)` in `bindContext()` (see [Application](./application)). For non-CRUD routes (`this.execute`), see [Writing services and repositories](../best-practices/services#a-route-beside-the-crud-ones).

> [!NOTE]
> `HTTPRepository` and `HTTPDataSource` come from `@venizia/ardor/repository`, which re-exports `@venizia/ignis-connectors/http`. That package is an optional peer (`^0.5.2-2`): run `bun add @venizia/ignis-connectors@next` before importing the sub-path.

## Settings of an HTTPRepository

Pass these to `super({ ... })` in your repository constructor:

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `dataSource` | `HTTPDataSource` | required | Datasource that sends requests |
| `resource` | `string` | required | First path segment (for example `'products'`) |
| `paths.count` | `string` | `undefined` | Dedicated count route (`GET /{resource}/{paths.count}`); replaces `Content-Range` |
| `paths.findOne` | `string` | `undefined` | Dedicated find-one route (`GET /{resource}/{paths.findOne}`); without it, queries with `limit: 1` |
| `paths.search` | `string` | `'search'` | Search route segment (`POST /{resource}/{paths.search}`) |
| `defaultLimit` | `number` | `undefined` | Page size `find` sends when the filter omits `limit`; must be a positive integer or the constructor throws |

## Bridging credentials with getDataSourceAuth()

Spread `dataProvider.getDataSourceAuth()` into `HTTPDataSource` so repositories share headers, auth token resolution, `errorRootKey`, and 401 refresh recovery with the REST data provider (see [Data provider](data-provider)):

```ts
import { CoreBindings, datasource, type IDataProvider, inject } from '@venizia/ardor';
import { HTTPDataSource } from '@venizia/ardor/repository';

@datasource()
export class SharedSessionDataSource extends HTTPDataSource {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER }) dataProvider: IDataProvider,
  ) {
    super({ baseURL: 'https://api.example.com', ...dataProvider.getDataSourceAuth() });
  }
}
```

## Reading data and the Content-Range rule

| Method | HTTP Request | Requires `Content-Range` |
| --- | --- | --- |
| `find({ filter })` | `GET /{resource}?filter=...` | No |
| `find({ filter, options: { shouldQueryRange: true } })` | `GET /{resource}?filter=...` | Yes (returns `{ data, range }`) |
| `findOne({ filter })` | `GET /{resource}?filter=...` (`limit: 1`), or `GET /{resource}/{paths.findOne}` | No |
| `findById({ id })` | `GET /{resource}/{id}` | No |
| `count({ where })` | `GET /{resource}?filter=...` (`limit: 1`) | Yes (unless `paths.count` is set) |
| `existsWith({ where })` | `GET /{resource}?filter=...` (`limit: 1`) | No |
| `search({ input })` | `POST /{resource}/{paths.search}` | No |

- `Content-Range` must match `<unit> <start>-<end>/<total>` or `<unit> */<total>`. Cross-origin servers must list `Content-Range` in `Access-Control-Expose-Headers`.
- A missing or unknown (`/*`, `*/*`) `Content-Range` throws instead of falling back to the page size.
- With `paths.count`, `count` calls `GET /{resource}/{paths.count}` with `{ where }` and expects a finite numeric `count` in the response body (throws otherwise).
- `findOne` and `findById` return `null` when no row matches. Path ids are encoded as one segment; empty, `.`, or `..` ids throw a 400 before sending.
- Every call forwards only `options.headers` and `options.signal`; shared options such as `transaction` and `log` are accepted and ignored.
- `search({ input })` returns `{ found, isFoundExact, hits }` (`isFoundExact` is `false` for estimates) and throws if `found` or `hits` is missing.

## Writing data

| Method | HTTP Request | Body |
| --- | --- | --- |
| `create({ data })` | `POST /{resource}` | `data` |
| `updateById({ id, data })` | `PATCH /{resource}/{id}` | `data` |
| `updateBy({ where, data })` | `PATCH /{resource}` | `{ ...data, where }` |
| `deleteById({ id })` | `DELETE /{resource}/{id}` | None |
| `deleteBy({ where })` | `DELETE /{resource}` | `{ where }` |

- Writes return `{ data, count }`. `count` comes from `x-response-count`; if missing or invalid, it falls back to `data.length` (array), `0` (`null`), or `1` (otherwise).
- `options: { shouldReturn: false }` sets `data` to `null` on `updateById`, `updateBy`, `deleteById`, and `deleteBy`. `create` always returns the row.
- `updateBy` and `deleteBy` require a non-empty `where`; empty `where` throws a 400 before sending (`options.force` does not cross HTTP).
- There is no `createAll`: the REST contract has no bulk-create endpoint.

```ts
import { datasource, repository, RepositoryTypes } from '@venizia/ardor';
import { HTTPDataSource, HTTPRepository } from '@venizia/ardor/repository';

export interface IArticle {
  id: string;
  status: string;
}

@datasource()
export class ArticleDataSource extends HTTPDataSource {
  constructor() {
    super({ baseURL: 'https://api.example.com' });
  }
}

@repository({ type: RepositoryTypes.REMOTE, dataSource: ArticleDataSource })
export class ArticleRepository extends HTTPRepository<IArticle> {
  constructor(dataSource: ArticleDataSource) {
    super({ dataSource, resource: 'articles', defaultLimit: 25 });
  }

  publish(opts: { id: string }) {
    return this.updateById({ id: opts.id, data: { status: 'published' } });
  }

  countPublished() {
    return this.count({ where: { status: 'published' } });
  }
}
```

## Reading the session token

`DefaultNetworkRequestService.readAuthTokenFromStorage` reads the session token for an app without an `id`. An app with `IApplicationInfo.id` (see [Two applications on one origin](./binding-keys#two-applications-on-one-origin)) should use `resolvers: { authToken: DefaultNetworkRequestService.createAuthTokenReader({ id: 'shop' }) }` or spread `dataProvider.getDataSourceAuth()`.

## Related

- [Data provider](data-provider)
- [Hooks](hooks)
- [Services and repositories](../best-practices/services)
