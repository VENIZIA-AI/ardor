---
title: Writing services and repositories
description: How to write ARDOR services on BaseService and resource repositories on HTTPRepository, with options objects, @api(), and container resolution.
---

# Writing services and repositories

Extend `BaseService` with `@service()` for a single-job class with a logger. Extend `HTTPRepository` from `@venizia/ardor/repository` with `@repository()` to read and write one backend resource.

## Quick Reference

| Export | Kind | Use it for |
| --- | --- | --- |
| `BaseService` | class | Any service. Takes `{ scope, identifier? }` and provides `this.logger`. |
| `@service()` | decorator | Marks the class; `artifacts()` binds it for `Ardor.useService({ target })`. |
| `HTTPRepository` | class | Reads and writes one backend resource over an `HTTPDataSource` (`@venizia/ardor/repository`). |
| `@repository()` | decorator | Marks the repository and injects its datasource into constructor parameter 0. |
| `api` | function | Method decorator for `BaseService`: logs a failure with the method name, then rethrows. |
| `ISendParams` / `INetworkResponse` | interface | Transport contract for services without react-admin types. |
| `Ardor.useService` / `Ardor.useRepository` | const | Resolves a service or repository from the container in React components. |

## BaseService

`BaseService` is IGNIS's `BaseHelper` (`@venizia/ignis-helpers/core`). Pass the class name as `scope` so every log line names its class:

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

Without a logger provider, lines go to the console as `[scope] message`. Call `LoggerFactory.use` from `@venizia/ignis-helpers` once at startup to redirect them; in tests, assign `service.logger = ...`.

## A resource: HTTPRepository

`HTTPRepository` uses the IGNIS filter vocabulary and reads totals from `Content-Range`. `@repository()` injects the `@datasource()` class into constructor parameter 0:

```ts file=products.ts
import { datasource, repository, RepositoryTypes } from '@venizia/ardor';
import { HTTPDataSource, HTTPRepository } from '@venizia/ardor/repository';

interface IProduct {
  id: number;
  price: number;
}

@datasource()
export class APIDataSource extends HTTPDataSource {
  constructor() {
    super({ baseURL: '/api' });
  }
}

@repository({ type: RepositoryTypes.REMOTE, dataSource: APIDataSource })
export class ProductRepository extends HTTPRepository<IProduct> {
  constructor(dataSource: APIDataSource) {
    super({ dataSource, resource: 'products' });
  }

  countOver(opts: { price: number }) {
    return this.count({ where: { price: { gt: opts.price } } });
  }
}
```

See the [repository reference](../references/repository) for datasource settings and request formats.

### A route beside the CRUD ones

For a non-CRUD route (such as `POST products/import`), call the protected `this.execute({ paths, body, schema, query?, method? })` inside the repository. It sends through the datasource with the auth token and throws like any repository call.

- With a zod `schema`, it returns the parsed, typed body; a rejected body throws `FetchSchemaError` (502). `zod` is your own dependency, not a peer of `@venizia/ardor`.
- Without a `schema`, it returns `void`.

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { HTTPRepository } from '@venizia/ardor/repository';
import { z } from 'zod';

const ImportAnswer = z.object({ imported: z.number() });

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

`@api()` wraps a `BaseService` method, awaits it, logs `[method] resource: <resource or -> | error: ...` on failure, and rethrows. It makes the wrapped method `async`, so even a synchronous method returns a `Promise`.

```ts file=pricing.ts
import { api, BaseService, service } from '@venizia/ardor';
import { NativeFetcher } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';

@service()
export class PriceService extends BaseService {
  protected resource = 'products';
  private readonly fetcher = new NativeFetcher({ name: 'pricing', baseURL: 'https://api.example.com' });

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
- **Unwrap `response.data`.** When calling `dataProvider.send({ schema, resource, params })`, check the payload with an `IResponseSchema` (or zod schema) and return `response.data`, not the envelope.
- **Throw with `getError`.** Import `getError` from `@venizia/ignis-inversion` (ARDOR does not re-export it). Throw instead of returning `null` or `undefined` on failure.
- **Keep react-admin types out.** Do not import `ra-core` types into kernel services; use `ISendParams` and `INetworkResponse`.
- **Singletons only.** Each registered service lives for the app's lifetime; never store per-request state on `this`.

## Reach the data provider from a service

A service does not construct a data provider. It injects the one bound at `CoreBindings.DEFAULT_REST_DATA_PROVIDER`, the same instance react-admin receives, so services share one transport, auth header and base URL. The key has no class, so the key form of `@inject` is the right one:

```ts
import { BaseService, CoreBindings, inject, type IDataProvider, service } from '@venizia/ardor';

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

A stereotype alone registers nothing. List the class in `artifacts()` (see [Auto boot](../guides/core-concepts/auto-boot)), `bindingList()`, or a feature, or register it with `this.service(X)` / `this.repository(X)`. Components resolve by class, never with `new`:

```tsx
import { Ardor } from '@venizia/ardor';
import { useEffect, useState } from 'react';
import { PriceService } from './pricing';
import { ProductRepository } from './products';

// PriceService and ProductRepository are registered as shown above.
export const ProductPrice = (props: { id: number }) => {
  const pricing = Ardor.useService({ target: PriceService });
  const products = Ardor.useRepository({ target: ProductRepository });
  const logger = Ardor.useApplicationLogger();
  const [price, setPrice] = useState<number>();
  const [expensive, setExpensive] = useState<number>();

  useEffect(() => {
    Promise.all([pricing.getPrice({ id: props.id }), products.countOver({ price: 100 })])
      .then(([nextPrice, nextExpensive]) => {
        setPrice(nextPrice);
        setExpensive(nextExpensive.count);
      })
      .catch((error: unknown) => {
        logger.error('[ProductPrice] load failed | error: %o', error);
      });
  }, [pricing, products, props.id, logger]);

  return <p>{price} ({expensive} over 100)</p>;
};
```

A replacement binding works unchanged if it extends the class it replaces or is a value binding. `Ardor.useX` and `useX` are the same function.

## Common pitfalls

- **Expecting `@api()` to swallow errors.** It logs and rethrows, and always returns a `Promise`.
- **Reusing a scope.** Two classes with one scope are indistinguishable in logs.
- **Hidden debug logs.** `debug` is off in browsers (no `process.env.DEBUG`); call `LoggerFactory.use({ level })` and enable the Verbose filter in devtools.
- **Storing request state on `this`.** Services are singletons shared by every caller.
- **Missing registration.** Without `@service()` (or `this.service(X)`), `Ardor.useService({ target })` throws.

## Related

- [Binding keys](./binding-keys): naming and registering services and repositories
- [Hooks](../references/hooks): `useService`, `useRepository`, and other React hooks
- [Network](../references/network): the transport a service calls
- [Data provider](../references/data-provider): where react-admin types belong
