---
title: Writing services and repositories
description: How to write ARDOR services on BaseService, non-CRUD routes on HTTPRepository, @api(), and reaching the data provider from a service.
---

# Writing services and repositories

Extend `BaseService` with `@service()` for a single-job class with a logger. Extend `HTTPRepository` from `@venizia/ardor/repository` with `@repository()` to read and write one backend resource. For `HTTPRepository` settings, `HTTPDataSource`, `getDataSourceAuth()`, and CRUD methods, see the [repository reference](../references/repository).

## BaseService

`BaseService` is re-exported from `@venizia/ignis-kernel/service`. Pass the class name as `scope` so every log line names its class:

```ts
import { BaseService, service } from '@venizia/ardor';

@service()
export class ClockService extends BaseService {
  constructor() {
    super({ scope: ClockService.name });
  }

  now(opts: { isIso: boolean }): string | number {
    this.logger.debug('[now] isIso: %s', opts.isIso);
    return opts.isIso ? new Date().toISOString() : Date.now();
  }
}
```

Without a logger provider, lines print as `[scope] message`. Call `LoggerFactory.use` from `@venizia/ignis-helpers/core` once at startup to redirect them; in tests, assign `service.logger`.

## A route beside the CRUD ones

For a non-CRUD route (such as `POST products/import`), call the protected `this.execute({ paths, body, schema, query?, method? })` inside an `HTTPRepository` subclass. It sends through the datasource with the auth token and throws like any repository call:

- With a zod `schema`, it returns the parsed, typed body; a rejected body throws `FetchSchemaError` (502). `zod` is your own dependency, not a peer of `@venizia/ardor`.
- Without a `schema`, it returns `void`.

```ts
import { HTTPRepository } from '@venizia/ardor/repository';
import { HTTP } from '@venizia/ignis-helpers/common';
import { z } from 'zod';

const ImportAnswer = z.object({ imported: z.number() });

// Decorate with @repository(...) and pass { dataSource, resource } to super().
export class ImportRepository extends HTTPRepository<{ id: number }> {
  importRows(opts: { rows: Array<{ sku: string }> }) {
    return this.execute({ paths: ['products', 'import'], body: opts, schema: ImportAnswer });
  }

  clearCache() {
    return this.execute({ paths: ['products', 'cache'], method: HTTP.Methods.DELETE });
  }
}
```

## @api() for logging failures

`@api()` wraps a `BaseService` method, awaits it, logs `[method] resource: <resource or -> | error: ...` on failure, and **rethrows**. It makes the wrapped method `async`, so even synchronous methods return a `Promise`.

```ts
import { api, BaseService, service } from '@venizia/ardor';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { NativeFetcher } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';

@service()
export class PriceService extends BaseService {
  protected resource = 'products';
  private readonly fetcher = new NativeFetcher({
    name: 'pricing',
    baseURL: 'https://api.example.com',
    defaults: { timeout: { value: 10, unit: DurationUnits.SECOND } },
  });

  constructor() {
    super({ scope: PriceService.name });
  }

  @api()
  async getPrice(opts: { id: number }): Promise<number> {
    const response = await this.fetcher.get({ url: `${this.resource}/${opts.id}/price` });
    const price: unknown = await response.json();
    if (typeof price !== 'number') {
      throw getError({ message: `[getPrice] The price is not a number | id: ${opts.id}` });
    }
    return price;
  }
}
```

## Conventions

- **Options objects everywhere.** Write `getPrice({ id })`, not `getPrice(id)`. Only react-admin's `IDataProvider` methods stay positional `(resource, params)`.
- **Unwrap `response.data`.** Validate `dataProvider.send({ schema, resource, params })` responses with an `IResponseSchema` or zod schema and return `response.data`.
- **Throw with `getError`.** Import `getError` from `@venizia/ignis-inversion` (ARDOR does not re-export it).
- **Keep react-admin types out of kernel services.** Use `ISendParams` and `INetworkResponse`.
- **Singletons only.** Never store per-request state on `this`.

## Reach the data provider from a service

Do not construct a data provider in a service. Inject `CoreBindings.DEFAULT_REST_DATA_PROVIDER` so services share the same transport, auth header, and base URL as react-admin:

```ts
import { BaseService, CoreBindings, type IDataProvider, inject, service } from '@venizia/ardor';

@service()
export class ProductPriceService extends BaseService {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    private readonly dataProvider: IDataProvider,
  ) {
    super({ scope: ProductPriceService.name });
  }

  async getPrice(opts: { id: number }): Promise<number> {
    const { data } = await this.dataProvider.getOne<{ id: number; price: number }>('products', { id: opts.id });

    return data.price;
  }
}
```

## Registering and resolving

A decorator alone registers nothing: list classes in `artifacts()`, `bindingList()`, or a feature, or call `this.service(X)` / `this.repository(X)`. Resolve them in components with `Ardor.useService({ target: X })` or `Ardor.useRepository({ target: X })`, never with `new`.

- **Reusing a scope:** two classes with the same `scope` are indistinguishable in logs.
- **Hidden debug logs:** `debug` is off in browsers (no `process.env.DEBUG`). Call `LoggerFactory.use({ level })` and enable the Verbose filter in devtools.

## Related

- [Binding keys](../references/binding-keys)
- [Repositories](../references/repository)
- [REST data provider](../references/data-provider)
