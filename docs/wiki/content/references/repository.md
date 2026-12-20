---
title: Repositories
description: Using HTTPRepository and HTTPDataSource in ARDOR, bridging credentials with getDataSourceAuth, the Content-Range counting rule, and repository registration.
---

# Repositories

`HTTPRepository` reads and writes one remote backend resource over an `HTTPDataSource`, with IGNIS query filters. Declare the datasource and the repository with their stereotypes, and resolve the repository by its class:

<<< @/../../../examples/5-mins-qs/src/datasources/api.datasource.ts{ts}

<<< @/../../../examples/5-mins-qs/src/repositories/product.repository.ts{ts}

`@datasource()` and `@repository()` mark the classes. `start()` registers them because `artifacts()` returns `AutoArtifacts`, which lists every decorated class under `src/` (see [Auto boot](../guides/core-concepts/auto-boot)). `@repository` injects the datasource into constructor parameter 0. A component reads the repository with `Ardor.useRepository({ target: ProductRepository })` (`Ardor.useX` is the same function as the bare `useX` export). To register by hand instead, call `this.dataSource(APIDataSource)` and `this.repository(ProductRepository)` in `bindContext()` (see [Application](./application)).

> [!NOTE]
> `HTTPRepository` and `HTTPDataSource` come from `@venizia/ardor/repository`, which re-exports `@venizia/ignis-connectors/http`. That package is an optional peer: run `bun add @venizia/ignis-connectors@next` before you import the sub-path.

## Settings of an HTTPRepository

| Option | Type | Default | Meaning |
|---|---|---|---|
| `dataSource` | `HTTPDataSource` | required | The datasource the requests go through |
| `resource` | `string` | required | The first path segment, such as `products` |
| `paths.count` | `string` | `undefined` | A count route: `count` reads the total from `GET /{resource}/{paths.count}` and not from `Content-Range` |
| `paths.findOne` | `string` | `undefined` | A find-one route: `findOne` asks `GET /{resource}/{paths.findOne}`; without it, it asks the list route with `limit: 1` |
| `paths.search` | `string` | `'search'` | The segment of the search route: `POST /{resource}/{paths.search}` |
| `defaultLimit` | `number` | `undefined` | The page size `find` asks for when its filter names no limit. A positive integer, else the constructor throws |

Pass them to `super({ ... })` from the repository's constructor.

## Bridging credentials with getDataSourceAuth()

To share credentials, session headers, timezone settings, and 401 recovery with the REST data provider, spread `dataProvider.getDataSourceAuth()` (returning `resolvers.authToken`, `resolvers.headers`, `onUnauthorized`, and `errorRootKey`) into the `HTTPDataSource` settings (see [Data provider](data-provider)). The datasource asks the container for the data provider, which is the one react-admin uses:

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
|---|---|---|
| `find({ filter })` | `GET /{resource}?filter=...` | No |
| `find({ filter, options: { shouldQueryRange: true } })` | `GET /{resource}?filter=...` | Yes (returns `{ data, range }`) |
| `findOne({ filter })` | `GET /{resource}?filter=...` (`limit: 1`), or `GET /{resource}/{paths.findOne}` | No |
| `findById({ id })` | `GET /{resource}/{id}` | No |
| `count({ where })` | `GET /{resource}?filter=...` (`limit: 1`) | Yes (unless `paths.count` is configured) |
| `existsWith({ where })` | `GET /{resource}?filter=...` (`limit: 1`) | No |
| `search({ input })` | `POST /{resource}/{paths.search}` | No |

- `count({ where })` executes `GET /{resource}?filter={"where":...,"limit":1}` and reads the total count from the `Content-Range` response header.
- The `Content-Range` header format must be `<unit> <start>-<end>/<total>` (for example, `records 0-0/42`) or `<unit> */<total>` for an empty page, with any unit.
- The repository refuses to guess: if `Content-Range` is missing, `count` throws an error rather than falling back to the page size (which would report 1 for tables of any size).
- Cross-origin requests require the server to expose `Content-Range` in `Access-Control-Expose-Headers`.
- If `Content-Range` carries an unknown total (`records 0-0/*` or `*/*`), `count` throws an error.
- When an API exposes a dedicated count endpoint instead of `Content-Range`, pass `paths` to `HTTPRepository` (for example, `paths: { count: 'count' }`). It then queries `GET /{resource}/{paths.count}` with query `{ where }` and reads `{ count: number }` from the response body. If the response does not contain a finite number under `count`, it throws.
- `findOne` and `findById` return `null` when the server has no such row.
- An id in a path is one encoded segment, so an id with `/` or `?` reaches the server whole. An empty id, `.` and `..` throw a 400 before any request.
- Every call takes `options.headers` and `options.signal`, which go with the request. The other shared repository options (`transaction`, `log`) are accepted and have no effect.
- `search({ input })` posts `input` (`{ mode: 'keyword', query }` and the other modes) and returns `{ found, isFoundExact, hits }`. `found` is the total, and `isFoundExact` is `false` when it is an estimate. A response without `found` and `hits` throws.

```ts
import { datasource, repository, RepositoryTypes } from '@venizia/ardor';
import { HTTPDataSource, HTTPRepository } from '@venizia/ardor/repository';

export interface IArticle {
  id: string;
  status: string;
  views: number;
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

  loadPublished() {
    return this.find({
      filter: {
        where: { status: 'published' },
        order: ['views DESC'],
        limit: 10,
      },
    });
  }

  countPublished() {
    return this.count({ where: { status: 'published' } });
  }

  searchByKeyword(opts: { query: string }) {
    return this.search({ input: { mode: 'keyword', query: opts.query } });
  }
}
```

## Writing data

| Method | HTTP Request | Body payload |
|---|---|---|
| `create({ data })` | `POST /{resource}` | `data` |
| `updateById({ id, data })` | `PATCH /{resource}/{id}` | `data` |
| `updateBy({ where, data })` | `PATCH /{resource}` | `{ ...data, where }` |
| `deleteById({ id })` | `DELETE /{resource}/{id}` | None (id in path) |
| `deleteBy({ where })` | `DELETE /{resource}` | `{ where }` |

- Every write method returns `{ data, count }`, where `count` reflects the server `x-response-count` header. When the header is missing or not a number, `count` is the length of an array `data`, `0` for `null`, and `1` for anything else.
- On `updateById`, `updateBy`, `deleteById` and `deleteBy`, `options: { shouldReturn: false }` makes `data` `null`. `create` always returns the row.
- Bulk operations (`updateBy`, `deleteBy`) require a non-empty `where` selector. An empty `where` throws immediately before sending any HTTP request. IGNIS's `options.force` (an empty `where` on purpose) does not cross HTTP, so the repository has no way to send one.
- There is no `createAll`: the REST backend contract does not define a bulk creation endpoint.

```ts
import { datasource, repository, RepositoryTypes } from '@venizia/ardor';
import { HTTPDataSource, HTTPRepository } from '@venizia/ardor/repository';

export interface ITaskRecord {
  id: string;
  title: string;
  completed: boolean;
}

@datasource()
export class TaskDataSource extends HTTPDataSource {
  constructor() {
    super({ baseURL: 'https://api.example.com' });
  }
}

@repository({ type: RepositoryTypes.REMOTE, dataSource: TaskDataSource })
export class TaskRepository extends HTTPRepository<ITaskRecord> {
  constructor(dataSource: TaskDataSource) {
    super({ dataSource, resource: 'tasks' });
  }

  async completeNewTask() {
    const { data: created } = await this.create({
      data: { title: 'New Task', completed: false },
    });

    await this.updateById({
      id: created.id,
      data: { completed: true },
    });

    await this.deleteBy({
      where: { completed: true },
    });
  }
}
```

## Reading the session token

`DefaultNetworkRequestService.readAuthTokenFromStorage` reads the session of an application with no `id`. An application with an `id` (`IApplicationInfo.id`, see [Two applications on one origin](./binding-keys#two-applications-on-one-origin)) keeps its session under other keys: pass `resolvers: { authToken: DefaultNetworkRequestService.createAuthTokenReader({ id: 'shop' }) }` (the same key `authService.getAuth()` reads), or build the datasource from the data provider's `getDataSourceAuth()`, as above.

## Related

- [Build an admin](../guides/tutorials/build-an-admin): step by step tutorial creating resources and repositories
- [Data provider](data-provider): data provider contract and options
- [Hooks](hooks): `useRepository` reference
- [Services and repositories](../best-practices/services): design patterns for repositories and services
