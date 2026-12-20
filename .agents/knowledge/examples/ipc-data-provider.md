---
type: Tutorial
title: ipc-data-provider
description: Walks through moving ARDOR's data provider onto a custom transport by overriding request(), using an in-process IPC example, and what the base class still gives.
resource: examples/ipc-data-provider/src/index.ts
tags: [tutorial, data-provider, ipc, transport, examples]
---

## What request() is the seam for

Every react-admin method of `DefaultRestDataProvider` (`getList`, `getOne`, `create`, ...) and `send()` end in one protected call, `request()`. Override it and all of them, `DefaultAuthProvider` (`login`, `checkAuth`) and any direct `dataProvider.send()` call move to the new transport without being touched. Overriding `send()` alone would not: the react-admin methods would still issue HTTP. The public shape (`IDataProvider`) never requires HTTP.

This example replaces HTTP under `request()` with an in-memory command table, the shape a desktop shell uses for Tauri's `invoke`, an Electron bridge or a Worker port. The wiki page `extensions/custom-transport` is the reference.

## Step 1: model the transport

`src/transport.ts` holds `memoryTransport`, a `TTransport`: it takes the contract of the custom-transport page (`{ type, method, paths, query, headers, body, signal }`), tells a list from one record and a login by method and path, rejects an aborted call, and answers an `INetworkResponse` (its `data` is `unknown`). An unknown command rejects with `getError({ statusCode: 404, ... })`, so `ApplicationError.isApplicationError` and `useNotifyError` read it like any other error, per [Error flow](/architecture/error-flow.md). `TransportBindings.TRANSPORT` is a `BindingKey.build<TTransport>` key: the transport is a function with no class, so the key carries its type.

## Step 2: subclass the provider

`src/provider.ts`: `IPCDataProvider` keeps the base's two injections, adds a third for the transport, and overrides `request()`:

```ts
protected override request(opts: IRestRequestOptions<TResource> & { schema?: IResponseSchema }) {
  const { schema, resource, type, method, paths = [resource], query, payload, extra, headers, requestCountData, signal } = opts;

  RequestBodyEncoder.assertPayload({ options: opts, owner: this.constructor.name });

  const props = this.networkService.getRequestProps({ resource, payload, extra, requestCountData, restDataProviderOptions: this.restDataProviderOptions, applicationInfo: this.applicationInfo });

  const answered = this.transport({ type, method, paths, query, headers: props.headers, body: props.body, signal });

  return schema
    ? answered.then((response) => NetworkResponseReader.checkData({ response, schema }))
    : answered;
}
```

It calls `RequestBodyEncoder.assertPayload` because it replaces the base method: without it a caller that still passes `body` would be sent without its data. The class has the two typed overloads of the base (with and without a schema).

## Step 3: what still comes from the base class

The react-admin methods, the filter-to-query mapping, `send()` and `value()` (the positional adapter react-admin holds) are inherited and now end in the override. See [Data provider pipeline](/architecture/data-provider-pipeline.md).

## Step 4: provide it

`IPCConfiguration` (`src/configuration.ts`) provides the options the base still needs (`url` is never dereferenced; `noAuth: { regex: /./ }` makes every path no-auth, see [No-auth paths](/architecture/no-auth-paths.md)), `AUTH_PROVIDER_OPTIONS` `{ use: false }`, and `TransportBindings.TRANSPORT` with `memoryTransport`. `Application` lists `AutoArtifacts` and binds the provider in one line of `bindContext()`:

```ts
this.bind({ key: CoreBindings.DEFAULT_REST_DATA_PROVIDER })
  .toProvider(IPCDataProvider)
  .setScope(BindingScopes.SINGLETON);
```

The application binds each `@provide` method of a listed configuration under its key, per [Binding key namespaces](/conventions/binding-key-namespaces.md).

## Step 5: run it

```bash
cd examples/ipc-data-provider
bun run server:dev
```

`src/index.ts` starts the application only when it is the entry (`import.meta.main`), pulls the provider out of the container with `application.get()` and calls `getList` (a react-admin method), `getOne` and `send({ resource, params })`: the `products` list, one product, an `auth/login` POST. Each answer has the shape it would have over HTTP. An unknown command rejects with a 404 `ApplicationError`.

The built file `bun run compile` writes needs the `IgnisArtifactsPlugin` of `@venizia/ignis-boot/bun`, which `examples/ipc-data-provider/scripts/build.ts` passes to `Bun.build`; the example's test builds it and runs `dist/index.js`.

## Takeaway

To add a transport to ARDOR: subclass the default provider, inject the transport, override `request()`, bind the subclass in `bindContext()`, and consume it through `IDataProvider` as everywhere else. See [Adding a provider](/process/adding-a-provider.md) and [Public surface](/reference/public-surface.md).
