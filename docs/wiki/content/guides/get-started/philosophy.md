---
title: Philosophy
description: Why ARDOR exists next to ra-core, how it connects to IGNIS, and the five decisions it makes for your application.
---

# Philosophy

ARDOR wires `ra-core` inside an IGNIS inversion-of-control container (`@venizia/ignis-inversion`). `ra-core` supplies CRUD hooks and page lifecycles; ARDOR manages dependency injection, provider wiring, and service lifetimes.

Five decisions shape every app:

1. **The application is the container.**
2. **Configuration is a class of `@provide` methods.**
3. **Framework providers live under keys; your classes resolve by class.**
4. **The build discovers classes: you do not list them by hand.**
5. **The same IGNIS packages run in the browser and on the server.**

Here is the full [Quickstart](./5-minute-quickstart) application class:

<<< @/../../../examples/5-mins-qs/src/application.ts{ts}

## The application is the container

Your application extends `BaseArdorApplication` (which extends `AbstractArdorApplication`, IGNIS's `ArtifactApplication`, and `Container`). `start()` runs `preConfigure()` in order:

1. Binds `APPLICATION_INSTANCE` and `APPLICATION_INFO`.
2. Calls `bindDefaults()` (the default providers).
3. Registers `artifacts()` and `features()`, then binds `FEATURES`.
4. Binds `bindingList()`, then calls `bindContext()`.

After `preConfigure()`, `start()` registers configurations, data sources, components, and contributed data sources, then calls `postConfigure()`. An application starts once; calling `start()` again throws.

The root component puts this container in React context ([Application](../core-concepts/application), [Dependency injection](../core-concepts/dependency-injection)).

## Configuration is a class of option methods

Instead of init objects, a `@configuration()` class declares option methods marked `@provide({ key })`. The compiler checks each return type against its key. Each method registers as a lazy singleton, and `BaseArdorApplication` binds the providers themselves ([Configuration](../core-concepts/configuration)).

## Framework providers sit under keys, your classes resolve by class

Framework providers (`data`, `i18n`, and `auth` when `AUTH_PROVIDER_OPTIONS` is `{ use: true }`) live under `CoreBindings`. To replace one, rebind it in `bindContext()` with `.toProvider(MyProvider).setScope(BindingScopes.SINGLETON)`; a bare binding is transient.

Decorated services and repositories resolve by class: `@inject({ target })` in constructors and `Ardor.useService({ target })` in React. Use string keys only for bindings without a class ([Binding keys](../../references/binding-keys)).

## Classes are found by the build

The build scans `src/` and emits `AutoArtifacts`. The application registers only what `artifacts()` and `features()` return; any unregistered decorated class is logged ([Auto boot](../core-concepts/auto-boot)).

## Same IGNIS packages on browser and server

IGNIS inversion, filter, kernel, and connectors run in both environments. `@venizia/ardor/repository` re-exports IGNIS's `HTTPRepository`, and `ListFilterBuilder` turns `ra-core` list parameters into the IGNIS filter format (`where`, `order`, `limit`, `skip`).

## What ARDOR does not do

- **Not a UI kit:** no visual components, form controls, or CSS themes.
- **Does not replace `ra-core`:** only `@venizia/ardor-admin` depends on it as an adapter.
- **Does not generate your API:** requests go through browser `fetch` (`DefaultNetworkRequestService`).

## Packages

- **`@venizia/ardor`**: umbrella re-exporting the three packages below, plus `/repository`, `/vite`, `/testing`, `/host`, `/federation`, `/frame`, `/remote`, `/remote/tunnel`, `/remote/react`, `/tunnel`, and the VULCAN presets `app` and `lib`.
- **`@venizia/ardor-kernel`**: container, base application, decorators, `CoreBindings`, network service, and `RuntimeConfig` (no UI).
- **`@venizia/ardor-react`**: React context, injection hooks, UI helper hooks, and Redux hook factories.
- **`@venizia/ardor-admin`**: `ra-core` adapter (`ArdorApplication`, REST data, auth, i18n, permission providers, features, hooks).

None of these packages use Node builtins. Install `@venizia/ardor` unless you need a single layer.

## Where ARDOR is today

ARDOR is pre-1.0. Any release in the `0.x` line, patches included, can contain breaking changes. See [changelogs](../../changelogs/) for details and each package's `package.json` for required IGNIS peer ranges.
