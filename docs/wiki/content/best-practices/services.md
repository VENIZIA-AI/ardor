---
title: Writing services and repositories
description: How to write ARDOR services on BaseService and resource repositories on HTTPRepository, with options objects, the @api() decorator, error handling, and how components reach them through the container.
---

# Writing services and repositories

A service is a plain class that owns one job and one logger: extend `BaseService` and mark it `@service()`. Reading and writing one backend resource is a repository's job: extend `HTTPRepository` from `@venizia/ardor/repository` and mark it `@repository()`. This page shows how to write both so they stay small, testable, and free of react-admin types.

## Prerequisites

A running ARDOR application with a container: see the [quickstart](../guides/get-started/5-minute-quickstart).

## Quick Reference

| Export | Kind | Use it for |
| --- | --- | --- |
| `BaseService` | class | Any service. Takes `{ scope, identifier? }` and gives `this.logger`. |
| `@service()` | decorator | Marks the class. Once `artifacts()` registers it, components resolve it with `Ardor.useService({ target })`. |
| `HTTPRepository` | class | Reads and writes one backend resource over an `HTTPDataSource`. From `@venizia/ardor/repository`. |
| `@repository()` | decorator | Marks the repository and injects its datasource into constructor parameter 0. `artifacts()` registers it. |
| `api` | function | Method decorator for any `BaseService`. Logs a failure with the method name, then rethrows. |
| `ISendParams` / `INetworkResponse` | interface | The kernel's transport contract. Enough for a service: no react-admin types needed. |
| `Ardor.useService` / `Ardor.useRepository` | const | How a component resolves a service or a repository from the container. |

## BaseService: scope + logger

`BaseService` is IGNIS's `BaseHelper` (from `@venizia/ignis-helpers/core`). It takes a `scope` and gives the service a `logger`, an IGNIS `ILogger`, that names the scope on every line it writes.

```ts no-check
class BaseService {
  scope: string;
  logger: ILogger; // IGNIS's, resolved on first use
  constructor(opts: { scope: string; identifier?: string });
}
```

Use the class name as the scope. That way the log line names the class that wrote it.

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

Without a logger provider the lines go to the console as `[scope] message`. To send them elsewhere, register a provider once at startup with `LoggerFactory.use` from `@venizia/ignis-helpers`; every `this.logger` follows it. A test can install its own logger on one instance: `service.logger = ...`.

## A resource: HTTPRepository

A class about one backend collection, such as `products` or `orders`, is a repository. `HTTPRepository` reads and writes it through an `HTTPDataSource` with the IGNIS filter vocabulary, and reads totals from the `Content-Range` header. `@repository` injects the datasource, declared with `@datasource()`, into constructor parameter 0.

```ts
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

  reprice(opts: { id: number; price: number }) {
    return this.updateById({ id: opts.id, data: { price: opts.price } });
  }
}
```

See the [repository reference](../references/repository) for the datasource settings, the request each write sends, and what the repository refuses to guess.

### A route beside the CRUD ones

A route that is not a read or a write of the resource, such as `POST products/import`, is called with `this.execute({ paths, body, schema })` inside the repository; `query` adds a query string. It sends through the datasource, with the auth token, and throws as every repository call does. With a zod `schema` it returns the response body, parsed and typed by the schema; a body the schema refuses throws a `FetchSchemaError` (502). Without a `schema` it returns `void`: the body is not returned, so there is no type to write. `execute` is `protected`, so call it from inside the repository; `zod` is your own dependency, not a peer of `@venizia/ardor`.

```ts no-check
import { HTTP } from '@venizia/ignis-helpers/common';
import { z } from 'zod';

const ImportAnswer = z.object({ imported: z.number() });

export class ImportRepository extends HTTPRepository {
  // ... the decorator and the constructor, as in the example above

  // With a schema: returns { imported: number }.
  importRows(opts: { rows: Array<{ sku: string }> }) {
    return this.execute({ paths: ['products', 'import'], body: opts, schema: ImportAnswer });
  }

  // Without one: returns void.
  clearCache() {
    return this.execute({ paths: ['products', 'cache'], method: HTTP.Methods.DELETE });
  }
}
```

## Options objects on every method

Every constructor here takes a single options object. Do the same on every public method you add. `getPrice({ id })`, never `getPrice(id)`. Callers can add a field later without breaking every call site, and the argument names show up at the call site.

The one exception is the react-admin facing `IDataProvider` the container returns. Its methods are positional `(resource, params)` because react-admin calls them. That contract belongs to the provider, not to your service.

## @api() for logging failures

`api()` is a method decorator for any `BaseService` subclass. It wraps the method, awaits it, and on failure logs one error line with the method name, the class's `resource` if it has one (`-` otherwise), and the error. Then it rethrows. The wrapped method is async, so a synchronous method returns a `Promise`. It does not swallow the error and it does not change the result on success.

```ts no-check
function api(): (
  _target: BaseService,
  propertyKey: string,
  descriptor: PropertyDescriptor,
) => PropertyDescriptor;
```

The logged line looks like `[getPrice] resource: products | error: ...`. You get this for free on every method you decorate, so you do not write a `try/catch` just to log.

```ts
import { api, BaseService, service } from '@venizia/ardor';
import { NativeFetcher } from '@venizia/ignis-helpers/core';
import { getError } from '@venizia/ignis-inversion';

@service()
export class PricingService extends BaseService {
  protected resource = 'products';

  private readonly fetcher = new NativeFetcher({
    name: 'pricing',
    baseURL: 'https://api.example.com',
  });

  constructor() {
    super({ scope: PricingService.name });
  }

  @api()
  async getPrice(opts: { id: number }): Promise<number> {
    // NativeFetcher throws on non-2xx statuses by default.
    const response = await this.fetcher.get({ url: `${this.resource}/${opts.id}/price` });
    const price: unknown = await response.json();

    if (typeof price !== 'number') {
      throw getError({ message: `[getPrice] The price is not a number | id: ${opts.id}` });
    }

    return price;
  }
}
```

## Return `response.data`

When a method goes through the kernel transport, unwrap the response before returning. The caller wants the payload, not the envelope. Keep the envelope handling inside the service. `IDataProvider.send` is the transport call: it takes the resource and an `ISendParams` and returns an `INetworkResponse`.

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';

import {
  api,
  BaseService,
  CoreBindings,
  type IDataProvider,
  inject,
  type IResponseSchema,
  service,
} from '@venizia/ardor';

interface IQuote {
  id: number;
  total: number;
}

const isQuote = (value: unknown): value is IQuote => {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'number' &&
    'total' in value &&
    typeof value.total === 'number'
  );
};

// A zod schema would do the same: `parse` returns the checked value and throws what it refuses.
const quoteListSchema: IResponseSchema<Array<IQuote>> = {
  parse: (data) => {
    if (!Array.isArray(data) || !data.every(isQuote)) {
      throw getError({ message: '[list] the response is not a list of quotes' });
    }

    return data;
  },
};

@service()
export class QuoteService extends BaseService {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    private readonly dataProvider: IDataProvider,
  ) {
    super({ scope: QuoteService.name });
  }

  @api()
  async list(): Promise<Array<IQuote>> {
    const response = await this.dataProvider.send({
      // Checks the response and types `data`; a zod schema fits.
      schema: quoteListSchema,
      resource: 'quotes',
      params: { method: HTTP.Methods.GET },
    });

    return response.data;
  }
}
```

## Throw with `getError`

The kernel throws its own errors with `getError` from `@venizia/ignis-inversion`, using an options object. ARDOR does not re-export it:

```ts no-check
import { getError } from '@venizia/ignis-inversion';

...
throw getError({ message: '[info] Invalid logger instance!' });
```

Do the same in a service. Throw, do not return `null` or `undefined` on failure. `@api()` will log it, and the caller decides what to do.

## Keep react-admin types out

A service in the kernel layer should not import from `ra-core`. `GetListParams`, `RaRecord`, and friends belong to `TReactAdminDataProvider` in the admin package. That is the adapter between react-admin and your services.

Inside a service, `ISendParams` and `INetworkResponse` are enough. They describe what goes over the wire. If a service signature needs a react-admin type, the react-admin logic has leaked one layer too far. Move it into the data provider.

## One instance per application

A service is registered once in the container and lives for the life of the application. Every component that resolves it gets the same object.

So do not keep per-request state on the class. No `this.currentId`, no `this.lastResult`. Pass what a call needs in its options object and return what it produced. The only long-lived field a service should hold is what it was built with: `logger`, `resource`, and injected collaborators.

## Where a service lives and how a component reaches it

A stereotype (`@service()`, `@repository()`) alone registers nothing. List the class with `AutoArtifacts` in `artifacts()` (see [Auto boot](../guides/core-concepts/auto-boot)), in `bindingList()` or a feature, or register it by hand (`this.service(PricingService)`, `this.repository(ProductRepository)`); either binds a singleton and records the key on the class. A component does not import the class and `new` it. It asks the container by class, and the hook checks the class is bound under `services.` or `repositories.`.

```tsx
import {
  Ardor,
  BaseService,
  datasource,
  repository,
  RepositoryTypes,
  service,
} from '@venizia/ardor';
import { HTTPDataSource, HTTPRepository } from '@venizia/ardor/repository';
import { useEffect, useState } from 'react';

@service()
export class PricingService extends BaseService {
  constructor() {
    super({ scope: PricingService.name });
  }

  getPrice(opts: { id: number }): Promise<number> {
    return Promise.resolve(opts.id * 3);
  }
}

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

  async countOver(opts: { price: number }): Promise<number> {
    const { count } = await this.count({ where: { price: { gt: opts.price } } });

    return count;
  }
}

export const ProductPrice = (props: { id: number }) => {
  const pricing = Ardor.useService({ target: PricingService });
  const products = Ardor.useRepository({ target: ProductRepository });
  const [price, setPrice] = useState<number>();
  const [expensive, setExpensive] = useState<number>();
  const logger = Ardor.useApplicationLogger();

  useEffect(() => {
    Promise.all([pricing.getPrice({ id: props.id }), products.countOver({ price: 100 })])
      .then(([nextPrice, nextExpensive]) => {
        setPrice(nextPrice);
        setExpensive(nextExpensive);
      })
      .catch((error: unknown) => {
        logger.error('[ProductPrice] load failed | error: %o', error);
      });
  }, [pricing, products, props.id, logger]);

  return (
    <p>
      {price} ({expensive} products cost more than 100)
    </p>
  );
};
```

The classes here stand in for yours, which live in their own files. The component never sees how the class was built. Swap the implementation in the container and the component does not change, as long as the replacement extends the class it replaces (the hook checks the bound class) or is a value binding. `Ardor.useX` and `useX` are the same function. See [binding keys](./binding-keys) for how keys are built and [hooks](../references/hooks) for the hook signatures.

## Reach the data provider from a service

A service should not construct a data provider. It asks the container for the one bound at `CoreBindings.DEFAULT_REST_DATA_PROVIDER`: the same instance react-admin receives, so a service and the admin UI share one transport, one auth header and one base URL. The key has no class, so the key form of `@inject` is the right one here.

```ts
import { BaseService, CoreBindings, inject, type IDataProvider, service } from '@venizia/ardor';

interface IProduct {
  id: number;
  price: number;
}

@service()
export class ProductPriceService extends BaseService {
  constructor(
    @inject({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
    private readonly dataProvider: IDataProvider,
  ) {
    super({ scope: ProductPriceService.name });
  }

  async getPrice(opts: { id: number }): Promise<number> {
    const { data } = await this.dataProvider.getOne<IProduct>('products', { id: opts.id });

    return data.price;
  }
}
```

ARDOR's own APIs take options objects: `bind({ key })`, `inject({ key })`, `super({ scope })`. The `IDataProvider` you get back is react-admin's contract, so its methods are positional on purpose: `dataProvider.getOne(resource, params)`.

## Common pitfalls

- **Expecting `@api()` to swallow errors.** It logs and rethrows. The caller still gets the error.
- **Decorating a sync method.** `@api()` replaces the method with an `async` function. The result is always a promise.
- **Reusing a scope.** Two classes with one scope are indistinguishable in the log.
- **Hiding debug lines by accident.** `debug` is off in a browser, which has no `process.env.DEBUG`: call `LoggerFactory.use({ level })` to turn it on. Browsers also hide `console.debug` under the default filter, so enable the Verbose level in the developer tools.
- **Storing request state on the class.** The service is a singleton. State on the instance is shared by every caller.
- **Leaving out the stereotype.** A class with no `@service()` and no `this.service(X)` has no recorded key, so `Ardor.useService({ target })` throws.

## Related

- [Binding keys](./binding-keys): naming and registering services and repositories in the container
- [Hooks](../references/hooks): `useService`, `useRepository` and the other React hooks
- [Network](../references/network): the transport a service calls
- [Data provider](../references/data-provider): where react-admin types belong
- [Types](../references/types): `ISendParams`, `INetworkResponse`, and other kernel types
- [Module augmentation](./module-augmentation): typing translation keys and the keys of values bound by hand
