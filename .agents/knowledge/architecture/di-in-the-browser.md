---
type: Concept
title: DI in the browser
description: How ARDOR applications use the IGNIS inversion Container to bind and resolve values, classes, and providers, in a normal browser runtime with no server-side container.
resource: packages/kernel/src/application/abstract.ts
tags: [architecture, dependency-injection, ignis, container, kernel]
---

# DI in the browser

ARDOR has no server, no controllers, no request scope. Dependency injection still matters because an ARDOR app wires together providers, services, auth, i18n and data access, and needs one place to hold and hand out those instances while the app runs in a tab. That place is the IGNIS inversion `Container`.

## The application is the container

`AbstractArdorApplication` (`packages/kernel/src/application/abstract.ts`) extends IGNIS's `ArtifactApplication` (`@venizia/ignis-kernel/application`), which extends `Container`. There is no separate DI object you construct and pass around - the application instance you write for your project *is* the container. Calling `this.bind(...)` inside your application class registers a binding in the same container that later resolves it.

The lifecycle is `start()`, which runs `preConfigure()`, then the IGNIS sweeps that configure components, then `postConfigure()`. `preConfigure()` binds `APPLICATION_INSTANCE` (the app itself) and `APPLICATION_INFO` (the result of `getAppInfo()`), runs `bindDefaults()` (empty in the kernel; `BaseArdorApplication` binds the four default providers there), then `registerArtifacts()` (IGNIS) - the classes `artifacts()` and `features()` list, and each `@provide` method of every listed configuration and component class - then the features and the `bindingList()` entries, then calls your abstract `bindContext()`, where an override of a default or a by-hand binding goes. A later bind on the same key replaces an earlier one, so `bindContext()` wins. See [Application lifecycle](/architecture/application-lifecycle.md) for the full sequence.

## Three ways to bind

The IGNIS `bind({ key })` call returns a builder with three terminal methods:

- `.toValue(x)` - binds a plain value or already-constructed object. Used for options objects and for the application instance itself.
- `.toClass(SomeClass)` - binds a class; the container constructs an instance when the key is resolved.
- `.toProvider(SomeProvider)` - binds an IGNIS provider. A provider is a class extending `BaseProvider<T>` (`packages/kernel/src/artifact/bases.ts`) with a `value(container: Container): T` method that computes the bound value, typically by pulling other bindings out of the container it receives. A plain `(container) => value` function is accepted too.

A binding is TRANSIENT unless told otherwise. A bare `bind()` re-runs its resolver on every `get()`: `toClass` constructs a new instance, and `toProvider` instantiates the provider and calls `value()` again. Only `.setScope(BindingScopes.SINGLETON)` caches the first result.

`BaseArdorApplication` binds the default providers itself, each a SINGLETON, so an application binds only their options: one `@provide({ key })` method per key in a `@configuration()` class. Replacing a default is one line in `bindContext()`: `.toProvider(MyProvider).setScope(BindingScopes.SINGLETON)`. The registration of a listed `@configuration()` class binds each provided key as a lazy provider, SINGLETON unless the decorator passes a `scope`, in the same way IGNIS's `bindProvidedKeys` does. One data provider then serves react-admin, `DefaultAuthProvider`, every hook and every datasource. The registration paths ARDOR owns (listed classes, `service()`/`repository()`/`dataSource()`/`component()`, and `bindingList()`) set SINGLETON for you too. Only a bare `bind()` in `bindContext()` is transient - reserve it for an override.

## Constructor injection with `@inject`

A class the container constructs declares its dependencies as constructor parameters decorated with `@inject({ key })` or `@inject({ target: SomeClass })`, imported from `@venizia/ardor`, which re-exports IGNIS's. The container reads only that `@inject` metadata, never the parameter types, so it cannot supply an undecorated parameter - every constructor parameter of a container-instantiated class must carry `@inject`. `{ target }` resolves through the key recorded on the class, so it needs a stereotyped class (see below). `reflect-metadata` has to be installed (it is a peer dependency of `@venizia/ardor`). `@venizia/ignis-inversion` imports it from its own entry, so the decorators work without an app-level import. Importing it first in the entry point, as the examples do, is harmless.

## Singleton through the registration methods

`service()`, `repository()`, `dataSource()` and `component()` bind a class under the key `<namespace>.<ClassName>` (or the key it pins with `binding`) with `BindingScopes.SINGLETON` unless the class's stereotype names another `scope`, and record the key on the class. Anything registered through `application.service(SomeService)` lives at `services.SomeService` and is a singleton. The `injectable()` method of the application was removed. See [Binding key namespaces](/conventions/binding-key-namespaces.md) for the naming scheme this implies.

## Resolving from React: `useInjectable`

Inside components, `useInjectable` (`packages/react/src/injection/use-injectable.ts`) is the bridge from the IGNIS container to React. It reads the container off `ApplicationContext` (or accepts an explicit `container` override) and resolves in one of two ways:

- **By key**, for a binding with no class: `useInjectable({ key: CoreBindings.SOME_KEY })` calls `container.get({ key })` directly. The `key` is a `TBindingKey<TValue>` made by `BindingKey.build<T>`, and the result is `TValue`; a plain string does not compile.
- **By class**: `useInjectable({ target: SomeClass })` does not guess a key from the class name. It asks `container.getMetadataRegistry().getBindingKey({ target })` to look up the key a stereotype (`@service()`, `@component()` and the rest) recorded on that class, then resolves that key. Both registration modes record that key: a stereotype at decoration time, and `application.service(X)` / `repository(X)` / `dataSource(X)` / `component(X)` (and `bindingList()`) at registration. A class that went through neither throws - register it, or resolve by `{ key }`. A binding that holds another class of the same name throws naming the key and the class.

The hook resolves on every render, so a `TRANSIENT` binding gives a new instance each time.

The options type is a discriminated union - you pass either `key` or `target`, never both, and `useInjectable` throws if it can determine neither a container nor a resolvable key/target.

## Registration by stereotype

A class marked with a stereotype - `@service()` and the rest, re-exported by ARDOR from
`@venizia/ignis-kernel/metadata` - gets its binding key written onto the class through
`reflect-metadata`, and the class is appended to a process-wide list. That list registers nothing.
The application registers exactly what `artifacts()` and `features()` list, through IGNIS's
`registerArtifacts()`, which `preConfigure()` calls. `artifacts()` takes the input of IGNIS's
`configs.artifacts`: an index, a group such as `AutoArtifacts`, `{ when, index }`, or arrays of them.

```typescript
override artifacts(): TArtifactIndexInput {
  return [AutoArtifacts];
}
```

`AutoArtifacts` with `IgnisArtifactsVitePlugin` (in the Vite config) lists every decorated class of the
application's own `src/`. An application that lists nothing registers nothing: there is no fallback.

There is no filesystem scan. A class exists at run time only because something imported it, which is
why a browser bundle works unchanged.

Each application is its own DI container. A host and a federated remote share one page, and so share
the process-wide list; if every decorated class were registered, the host's classes would bind in the
remote and the reverse. So the list is not what an application registers. At the end of `preConfigure()`
the application logs the decorated classes it did not register: a WARN when it registered nothing at all
(an app that relied on discovery), a DEBUG line otherwise, because the list also holds the classes of
another application on the same page.

IGNIS's `registerArtifacts()` honours, from a stereotype's options, the binding key - the default
`<namespace>.<ClassName>`, or an explicit `binding: { namespace, key }` -
the `scope`, `when` (a class whose `when` returns `false` is not bound), `order` and `after`. `allowOverride: false` keeps `bindingList()` and any other class from replacing it (it throws; only `bindContext()` replaces it), and two classes that end on one pinned key throw at `start()`. Each `@provide({ key })`
method of a listed class is bound under its key, lazy and singleton, in the same way IGNIS's
`bindProvidedKeys` does - that is how the framework keys in a `@configuration()` class get bound.
For anything else - a scope the decorator cannot express - bind it by hand in `bindContext()`.

A feature lists its own classes: `artifacts` is an `IArtifactIndex` and `configurations` are plain classes
(see [Feature modules](/architecture/feature-modules.md)). A hand-written index types a component as
IGNIS's `BaseComponent` and a configuration as `BaseConfiguration`; `IArtifactIndex` and
`TArtifactIndexInput` are exported from `@venizia/ardor`.

The lists are read once, during `preConfigure()`. A class whose module is first imported after
`start()` - in a lazy route chunk, for example - is never bound. Import it before `start()`, or bind
it by hand.

## Why this matters

Because the application itself is the container, there is exactly one DI graph per running app instance, no nested child containers or per-request scoping to reason about. That keeps the mental model close to what a browser app actually is: one page, one container, singletons that live as long as the tab does. For where providers fit in the bigger picture, see [Data provider pipeline](/architecture/data-provider-pipeline.md), and for the full binding key catalogue see [Binding keys](/reference/binding-keys.md).
