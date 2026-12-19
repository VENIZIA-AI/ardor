---
title: CountRestDataProvider
description: For a backend that sends no Content-Range (a data provider that reads the list and the total in two requests, GET resource and GET resource/count).
---

# CountRestDataProvider

`CountRestDataProvider` is a drop-in replacement for `DefaultRestDataProvider`. It changes one thing: how `getList` and `getManyReference` obtain `total`. Instead of reading the total from the list response, it issues a second request to `resource/count` and takes `total` from that response's `count` field.

**Most applications do not need it.** The default, [`DefaultRestDataProvider`](../references/data-provider), reads the total from the `Content-Range` header of the list response, which the list route of an IGNIS CRUD controller sends: one request per list, and nothing to bind. Use `CountRestDataProvider` only when the backend sends no `Content-Range` and does expose a `count` endpoint that accepts a `where` filter.

If your backend sends the header and the total still equals the page size, the browser cannot read it across origins: expose it in the server's CORS settings. In IGNIS, spread `HTTP.CorsHeaders.EXPOSE` into `configs.middlewares.cors.exposeHeaders`.

## Prerequisites

You have an ARDOR application with `REST_DATA_PROVIDER_OPTIONS` and `APPLICATION_INFO` bound; see [Application](../references/application) and [Binding keys](../references/binding-keys).

## Quick Reference

| Export | Kind | Role on this page |
| --- | --- | --- |
| `CountRestDataProvider` | class | `DefaultRestDataProvider` subclass that overrides `requestList` |
| `DefaultRestDataProvider` | class | The base provider; supplies `getList`, `getOne`, `getMany` and the network service |
| `RequestTypes` | class | `GET_LIST` for the list call, `SEND` for the count call |
| `RequestCountData` | class | Both calls use `RequestCountData.DATA_ONLY` |
| `CoreBindings` | class | Holds `DEFAULT_REST_DATA_PROVIDER`, the key you bind this class under |
| `IDataProvider` | interface | What the container hands out: positional `(resource, params)` methods |
| `TRequestType` | type | Parameter type of `requestList` |
| `IListFilter` | interface | The list filter `requestList` receives (`where`, `order`, `limit`, `skip`, ...) |

## What it overrides

`CountRestDataProvider` extends `DefaultRestDataProvider` and overrides only the protected `requestList`. Everything else is inherited unchanged: the constructor, `getOne`, `getMany`, filter building in `getList` and `getNetworkService()`.

```ts no-check
class CountRestDataProvider<TResource extends string = string>
  extends DefaultRestDataProvider<TResource> {

  protected override requestList<RecordType extends RaRecord = RaRecord>(opts: {
    resource: TResource;
    type: TRequestType;
    queryKey: Record<string, unknown>;
    filter: IListFilter;
    extra?: TExtraRequest;
    signal?: AbortSignal;
  }): Promise<{ data: RecordType[]; total: number; meta?: { extra: ... } }>;
  // ...
}
```

`getList` in the base class builds `filter` (with `where`, `order`, `limit`, `skip`, `include`, `fields`) and `queryKey` (from `filter.params` and `meta`), then delegates to `requestList`. The override receives exactly those arguments, and the list extras the caller asked for in `extra`.

## The two requests

The override fires two requests in parallel through the inherited protected `request()`:

1. The list request, made by the base `requestList`: `type` as passed by `getList` (`RequestTypes.GET_LIST`), path `[resource]`, query `{ ...queryKey, filter }`, and the `x-request-extra` header when extras were asked for.
2. The count request. `type: RequestTypes.SEND`, path `[resource, 'count']`, query `{ ...queryKey, where: filter?.where }`.

Each is a `GET` that builds its own headers. The count request carries no list extras, and it has its own tracing id.

Of the filter, only `filter.where` reaches the count endpoint (the query keys from `filter.params` and `meta`, except `meta.extra`, go with both requests). `order`, `limit`, `skip`, `include`, and `fields` are not sent, so the count reflects every record matching the filter, not just the current page.

```tsx
import { useEffect, useState } from 'react';
import { Ardor, CoreBindings } from '@venizia/ardor';

export const ProductTotal = () => {
  const dataProvider = Ardor.useProvider({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER });
  const logger = Ardor.useApplicationLogger();
  const [total, setTotal] = useState<number>();

  useEffect(() => {
    dataProvider
      .getList('products', {
        pagination: { page: 1, perPage: 25 },
        sort: { field: 'id', order: 'ASC' },
        filter: { status: 'active' },
      })
      .then((page) => {
        return setTotal(page.total);
      })
      .catch((error: unknown) => {
        logger.error('[ProductTotal] getList failed | error: %o', error);
      });
  }, [dataProvider, logger]);

  // GET /products?filter=...      -> page.data
  // GET /products/count?where=... -> page.total
  return <p>{total}</p>;
};
```

`Ardor.useProvider` is the same function as the bare `useProvider`. It returns the `IDataProvider` the container built from `CountRestDataProvider`, with its positional `(resource, params)` methods and the auth service attached. Do not call the class's own methods on an instance you built: it has no auth service.

## Return shape

The result is `Promise.all` over the two responses, mapped to the react-admin `getList` contract:

```ts no-check
// excerpt of the value resolved by requestList
const result = {
  data: listResult.data,
  total: this.toTotal({ counted, resource }), // `counted` is `data.count` of the count response
};
// ...
```

`total` is `data.count` of the count response: a non-negative integer, or a string of digits such as `"5"`, as a database count often is. A `count` that is missing or `null`, or a response with no body (204), gives `0`. Any other value (negative, decimal, hexadecimal, other text) gives `0` and a warning that names the route and the value.

## Binding it

Bind the class under `CoreBindings.DEFAULT_REST_DATA_PROVIDER` in `bindContext()`, as [Data provider](../references/data-provider) shows. The constructor is inherited, so the container still injects the options and the application info.

```ts
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { BindingScopes } from '@venizia/ignis-inversion';

import {
  BaseArdorApplication,
  configuration,
  CoreBindings,
  CountRestDataProvider,
  type IApplicationInfo,
  type IRestDataProviderOptions,
  provide,
  type TArtifactIndexInput,
} from '@venizia/ardor';

@configuration()
export class ShopConfiguration {
  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: '/api' };
  }
}

export class ShopApplication extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'shop', version: '1.0.0', description: 'Shop admin' };
  }

  override artifacts(): TArtifactIndexInput {
    return [AutoArtifacts];
  }

  bindContext(): void {
    this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
      .toProvider(CountRestDataProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

`AutoArtifacts` needs the optional `@venizia/ignis-boot` package and the Vite plugin; see [Auto boot](../guides/core-concepts/auto-boot). Without it, return `{ configurations: [...] }` from `artifacts()`.

See [Binding keys and registration](../best-practices/binding-keys) for the rest of the registration. The `IDataProvider` handed to react-admin by the container keeps its positional `(resource, params)` methods; nothing on the react-admin side changes.

## Extending it

Because `requestList` is protected, you can subclass `CountRestDataProvider` and narrow the resource union or adjust the hook further.

```ts
import { CountRestDataProvider } from '@venizia/ardor';
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';

export class ShopResources extends ConstClass {
  static readonly PRODUCTS = 'products';
  static readonly CATEGORIES = 'categories';
}

export class AppDataProvider extends CountRestDataProvider<TConstValue<typeof ShopResources>> {}
```

## Common pitfalls

- The API must expose `GET <resource>/count` for every resource that has a list or a many-reference view, and it must return `{ count }`, a non-negative integer or a string of digits. A missing endpoint returns 404, which rejects, and so does the whole list (`Promise.all`). A different field name does not reject: `total` becomes `0` with no warning, and react-admin shows an empty pagination.
- The count request only carries `where`. Filters that rely on `include` or `fields` to restrict rows are not applied to the count.
- Keys from `filter.params` and from `meta` are copied into `queryKey`, and `queryKey` is spread into both requests, so anything else you put there also hits the count endpoint. `meta.extra` is the exception: it is the `x-request-extra` header of the list request only.
- The count call uses `RequestTypes.SEND`, not `RequestTypes.GET_LIST`. Any logic that branches on request type sees `SEND` for the second call.
- The count request is made without the list extras, so a route that returns extras by default returns them on the list only.
- The two requests run in parallel and the result waits for both. If the count endpoint is slow, the list is slow.
- Do not instantiate the class yourself: it depends on constructor injection of `REST_DATA_PROVIDER_OPTIONS` and `APPLICATION_INFO`, and only the container attaches the auth service to the provider it builds.

## Related

- [Data provider](../references/data-provider): `DefaultRestDataProvider`, `getList` filter building, `IDataProvider`
- [Binding keys](../references/binding-keys): `CoreBindings.DEFAULT_REST_DATA_PROVIDER`
- [Binding keys and registration](../best-practices/binding-keys)
- [Network](../references/network): `DefaultNetworkRequestService`, `RequestTypes`, `RequestCountData`
- [Custom transport](./custom-transport): replacing the network layer instead of the provider
- [Application](../references/application)
