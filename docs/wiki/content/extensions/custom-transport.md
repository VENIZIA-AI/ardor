---
title: A data provider over a non-HTTP transport
description: Subclass DefaultRestDataProvider to route react-admin calls through IPC, a Worker, or an in-memory API while keeping IDataProvider and filter mapping.
---

# A data provider over a non-HTTP transport

`DefaultRestDataProvider` maps react-admin params into an IGNIS filter and sends through `DefaultNetworkRequestService`. Override the single protected seam `request()` to swap the transport for IPC, Tauri, a Worker, or an in-memory mock while keeping all filter mapping and `IDataProvider` behavior.

## What the base class does per call

Every react-admin method and `send()` ends in `protected request(opts: IRestRequestOptions<TResource> & { schema?: IResponseSchema })`. `request()` asks `this.networkService.getRequestProps(...)` for headers and body, then calls `this.networkService.doRequest(...)`.

- react-admin methods and `send()` pass `method` in uppercase (`'PATCH'`), while `HTTP.Methods` is lowercase: compare `method.toLowerCase() === HTTP.Methods.PATCH`. Use `DefaultNetworkRequestService.toWireMethod({ method })` if your transport expects uppercase.
- `query.filter` is already mapped (see [Filter and pagination encoding](../references/data-provider#filter-and-pagination-encoding)). `getMany` adds `where.id = { inq: params.ids }`; `getManyReference` adds `where[target] = id`.
- Keys of `filter.params` and `meta` sit at the top level of `query` (next to `filter`). `meta.extra` arrives as `opts.extra` (turned into `x-request-extra` by `getRequestProps`).

## The transport contract

`memoryTransport` only reads: a `create` or `getMany` through it gets the plain list back, and a missing id throws.

```ts file=transport.ts
import { type THTTPMethod } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-inversion';
import { BindingKey, type INetworkResponse, type TRequestType } from '@venizia/ardor';

export interface ITransportRequest {
  type: TRequestType;
  method: THTTPMethod;
  paths: string[];
  query?: { filter?: { limit?: number; skip?: number } } & Record<string, unknown>;
  headers?: HeadersInit;
  body?: unknown;
  signal?: AbortSignal;
}

export type TTransport = (req: ITransportRequest) => Promise<INetworkResponse>;

export class TransportBindings {
  static readonly TRANSPORT = BindingKey.build<TTransport>({ key: 'app.transport' });
}

const products = [
  { id: 1, name: 'Anvil' },
  { id: 2, name: 'Rope' },
];

export const memoryTransport: TTransport = async (req) => {
  const [resource, id] = req.paths;
  if (resource !== 'products') {
    return { data: [] };
  }
  if (id !== undefined) {
    const found = products.find((item) => `${item.id}` === id);

    if (!found) {
      throw getError({ message: `[memoryTransport] No product with id ${id}` });
    }

    return { data: found };
  }
  const limit = req.query?.filter?.limit ?? products.length;
  const skip = req.query?.filter?.skip ?? 0;
  return { data: products.slice(skip, skip + limit), total: products.length };
};
```

Return `{ data, total?, count?, extra? }` from your transport (a Tauri `invoke`, `postMessage` bridge, or in-memory array lookup).

## The subclass

Keep the two base injections (`REST_DATA_PROVIDER_OPTIONS`, `APPLICATION_INFO`), inject your `TransportBindings.TRANSPORT`, and override `request()`:

```ts file=provider.ts
import {
  CoreBindings, DefaultRestDataProvider, type IApplicationInfo, inject,
  type INetworkResponse, type IResponseSchema, type IRestDataProviderOptions,
  type IRestRequestOptions, NetworkResponseReader, RequestBodyEncoder,
} from '@venizia/ardor';
import { HTTPHeader } from '@venizia/ignis-helpers/core';
import { TransportBindings, type TTransport } from './transport';

export class TransportDataProvider<TResource extends string = string> extends DefaultRestDataProvider<TResource> {
  constructor(
    @inject({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS }) restDataProviderOptions: IRestDataProviderOptions,
    @inject({ key: CoreBindings.APPLICATION_INFO }) applicationInfo: IApplicationInfo,
    @inject({ key: TransportBindings.TRANSPORT }) protected transport: TTransport,
  ) {
    super(restDataProviderOptions, applicationInfo);
  }

  protected override request<TResult>(opts: IRestRequestOptions<TResource> & { schema: IResponseSchema<TResult> }): Promise<INetworkResponse<TResult>>;
  protected override request(opts: IRestRequestOptions<TResource> & { schema?: IResponseSchema }): Promise<INetworkResponse>;
  protected override request(opts: IRestRequestOptions<TResource> & { schema?: IResponseSchema }): Promise<INetworkResponse> {
    RequestBodyEncoder.assertPayload({ options: opts, owner: this.constructor.name });
    const props = this.networkService.getRequestProps({
      resource: opts.resource, payload: opts.payload, extra: opts.extra,
      requestCountData: opts.requestCountData,
      restDataProviderOptions: this.restDataProviderOptions,
      applicationInfo: this.applicationInfo,
    });
    const responded = this.transport({
      type: opts.type, method: opts.method, paths: opts.paths ?? [opts.resource],
      query: opts.query, body: props.body, signal: opts.signal,
      headers: opts.headers
        ? Object.fromEntries(HTTPHeader.merge({ layers: [new Headers(props.headers), new Headers(opts.headers)] }))
        : props.headers,
    });
    const { schema } = opts;
    if (!schema) return responded;
    return responded.then((response) => NetworkResponseReader.checkData({ response, schema }));
  }
}
```

- `NetworkResponseReader.checkData` checks `data` only: refuse empty responses inside the transport.
- `getRequestProps` throws `401` (`Invalid auth token to fetch!`) if no token is stored and `resource` is not no-auth (it checks `resource` alone, not multi-segment `noAuth.regex`). For no-auth apps, set `noAuth: { regex: /./ }`.
- `timeout` applies only to `doRequest`, which your override replaces: forward `signal` and enforce timeouts inside the transport.
- `updateMany` and `deleteMany` extract affected IDs from `result.data` (`toAffectedIds`), so return affected rows.

## Binding the subclass

Provide `TransportBindings.TRANSPORT` and `CoreBindings.REST_DATA_PROVIDER_OPTIONS` (with `url` still required, even if unused) in a `@configuration()` class listed in `artifacts()`, then bind `TransportDataProvider` as a singleton in `bindContext()`:

```ts
import {
  BaseArdorApplication, configuration, CoreBindings, type IApplicationInfo,
  type IRestDataProviderOptions, provide, type TArtifactIndexInput,
} from '@venizia/ardor';
import { BindingScopes } from '@venizia/ignis-inversion';
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { TransportDataProvider } from './provider';
import { memoryTransport, TransportBindings, type TTransport } from './transport';

@configuration()
export class TransportConfiguration {
  @provide({ key: TransportBindings.TRANSPORT })
  transport(): TTransport { return memoryTransport; }

  @provide({ key: CoreBindings.REST_DATA_PROVIDER_OPTIONS })
  restDataProviderOptions(): IRestDataProviderOptions {
    return { url: '/api', noAuth: { regex: /./ } };
  }
}

export class Application extends BaseArdorApplication {
  getAppInfo(): IApplicationInfo { return { name: 'desktop', version: '1.0.0', description: 'Desktop shell' }; }
  override artifacts(): TArtifactIndexInput { return [AutoArtifacts]; }
  bindContext(): void {
    this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
      .toProvider(TransportDataProvider)
      .setScope(BindingScopes.SINGLETON);
  }
}
```

Without `@venizia/ignis-boot`, return `{ configurations: [TransportConfiguration] }` from `artifacts()`.

## Common pitfalls

- **`url` is still required** in `IRestDataProviderOptions` even when no HTTP request runs.
- **Override `request()`, not individual methods** (overriding `getOne` alone leaves the other nine on HTTP).
- **`noLimit` clears `limit`, `skip`, and `offset`:** do not silently apply a default page size in your transport.
- **`meta` and `filter.params` sit on `req.query`**, not inside `req.query.filter`.
- **Pagination sends `skip`, not `offset`:** map `skip` yourself if your transport requires `offset`.

## Related

- [Data provider](../references/data-provider): `IDataProvider` and HTTP mapping
- [Binding keys](../references/binding-keys): `CoreBindings` and custom keys
- [Network](../references/network): `DefaultNetworkRequestService`
- [Count provider](./count-provider): another `DefaultRestDataProvider` subclass
