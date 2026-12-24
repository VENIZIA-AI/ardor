---
title: CountRestDataProvider
description: For a backend that sends no Content-Range (a data provider that reads the list and the total in two requests, GET resource and GET resource/count).
---

# CountRestDataProvider

`CountRestDataProvider` is a drop-in replacement for `DefaultRestDataProvider`. It changes one thing: how `getList` and `getManyReference` obtain `total`. Instead of reading the total from the list response, it issues a second request to `resource/count` and takes `total` from that response's `count` field.

**Most applications do not need it.** [`DefaultRestDataProvider`](../references/data-provider) reads `total` from the `Content-Range` header that an IGNIS CRUD controller sends: one request per list, and nothing to bind. Use `CountRestDataProvider` only when the backend sends no `Content-Range` and exposes a `count` endpoint that accepts a `where` filter.

If your backend sends `Content-Range` and `total` still equals the page size, the browser cannot read the header across origins. Expose it in CORS settings: in IGNIS, spread `HTTP.CorsHeaders.EXPOSE` into `configs.middlewares.cors.exposeHeaders`.

## What it overrides

`CountRestDataProvider` extends `DefaultRestDataProvider` and overrides only the protected `requestList`. The constructor, `getOne`, `getMany`, filter building in `getList`, and `getNetworkService()` are inherited unchanged.

`getList` builds `filter` (`where`, `order`, `limit`, `skip`, `include`, `fields`) and `queryKey` (from `filter.params` and `meta`), then delegates to `requestList` with any `extra` list extras.

## The two requests

The override fires two `GET` requests in parallel through the inherited protected `request()`:

1. **List request** (via `super.requestList`): `type` as passed (`RequestTypes.GET_LIST`), path `[resource]`, query `{ ...queryKey, filter }`, and the `x-request-extra` header when extras were requested.
2. **Count request**: `type: RequestTypes.SEND`, path `[resource, 'count']`, query `{ ...queryKey, where: filter?.where }`.

Each request builds its own headers and gets its own tracing id. The count request carries no list extras.

Only `filter.where` reaches the count endpoint (plus `queryKey` from `filter.params` and `meta`, except `meta.extra`). `order`, `limit`, `skip`, `include`, and `fields` are omitted, so the count covers every matching record, not only the current page.

Both requests use `RequestCountData.DATA_ONLY` by default, and the provider needs an active auth session unless the resource is allowed by `noAuth`.

## Return shape

`requestList` resolves `Promise.all([list, count])` into `{ data: listResult.data, total, meta? }`, keeping `meta` when the list response includes it.

`total` comes from `data.count` of the count response:

- A non-negative integer, or a string of digits such as `"5"`, is parsed as `total`.
- A missing or `null` `count`, or an HTTP `204` response (no body), gives `0`.
- Any other value (negative, decimal, hexadecimal, or non-digit text) gives `0` and logs a warning naming the route and value.

## Binding it

Bind the class under `CoreBindings.DEFAULT_REST_DATA_PROVIDER` in `bindContext()`. Because the constructor is inherited, the container still injects `REST_DATA_PROVIDER_OPTIONS` and `APPLICATION_INFO`.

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

`AutoArtifacts` requires the optional `@venizia/ignis-boot` package and its Vite plugin; see [Auto boot](../guides/core-concepts/auto-boot). Without it, return `{ configurations: [ShopConfiguration] }` from `artifacts()`.

See [Binding keys](../references/binding-keys) for the binding key reference. The `IDataProvider` given to react-admin keeps its positional `(resource, params)` methods.

## Extending it

Subclass `CountRestDataProvider` to narrow the resource union or customize `requestList`:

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

- Every resource with a list or many-reference view must expose `GET <resource>/count` returning `{ count }` (non-negative integer or digit string). A 404 rejects the entire list through `Promise.all`. A different field name does not reject: `total` silently becomes `0` with no warning.
- The count request sends only `where`. Filters that depend on `include` or `fields` to restrict rows do not affect the count.
- Keys from `filter.params` and `meta` (except `meta.extra`) are spread into `queryKey` and sent to the count endpoint too.
- The count call uses `RequestTypes.SEND`, not `RequestTypes.GET_LIST`, so logic branching on request type sees `SEND`.
- The count call carries no list extras, so default route extras appear on the list response only.
- Both requests wait on `Promise.all`; a slow count endpoint slows down every list load.
- Do not instantiate `CountRestDataProvider` with `new`: it relies on constructor injection for options and application info, and only the container attaches the auth service.

## Related

- [Data provider](../references/data-provider): `DefaultRestDataProvider`, filter building, and `IDataProvider`
- [Binding keys](../references/binding-keys): `CoreBindings.DEFAULT_REST_DATA_PROVIDER`
- [Custom transport](./custom-transport): replacing the network layer instead of the provider
