---
title: Philosophy
description: Why ARDOR exists next to react-admin, how it connects to IGNIS, and the five decisions it makes for your application.
---

# Philosophy

ARDOR assembles `ra-core` applications inside an IGNIS inversion-of-control container (`@venizia/ignis-inversion`). `ra-core` provides the CRUD data contract and the UI runtime. ARDOR manages dependency injection, provider wiring and service lifetimes around it.

It makes five decisions for you:

- The application is the container.
- Configuration is a class of option methods.
- Framework providers sit under keys, and your own classes are resolved by class.
- The build finds your classes: you list none by hand.
- The same IGNIS packages run in the browser and on the server.

The whole application of the [Quickstart](./5-minute-quickstart) is this:

<<< @/../../../examples/5-mins-qs/src/application.ts{ts}

## The application is the container

The application class inherits from the IGNIS `ArtifactApplication`, which extends the IGNIS `Container`. It does not wrap one. Its base class, `AbstractArdorApplication`, manages the lifecycle and the resolution of every service.

`start()` runs in this order:

1. It binds `APPLICATION_INSTANCE` and `APPLICATION_INFO`.
2. The base application binds the default providers.
3. It registers the classes that `artifacts()` and `features()` list.
4. It binds `FEATURES` and `bindingList()`, then calls `bindContext()`.

The root component puts this container into React context, so a hook can resolve a dependency anywhere in the tree. See [Application](../core-concepts/application) and [Dependency injection](../core-concepts/dependency-injection).

## Configuration is a class of option methods

ARDOR does not pass configuration objects to init functions. A class decorated with `@configuration()` declares each set of options on a method decorated with `@provide({ key })`. The compiler checks the return type of the method against the key.

At start, each method is registered as a lazy singleton, so options are built on demand and shared. The application binds only options: the providers come from `BaseArdorApplication`. See [Configuration](../core-concepts/configuration).

## Framework providers sit under keys, your classes are resolved by class

`ra-core` providers are resolved from the container, not passed as props. A framework provider is a value under a key in `CoreBindings`, not a class you resolve. `ArdorApplication` resolves the data, i18n and, when the auth options say `{ use: true }`, the authentication provider. With `{ use: false }` or no auth options, it runs without one.

To swap an implementation for the whole application, rebind its key in `bindContext()`: `.toProvider(MyProvider).setScope(BindingScopes.SINGLETON)`. A bare binding is transient: it builds a new provider on every `get()`.

Your own classes (a service, a repository) are the other case. Decorate them with a stereotype and resolve them by class: `@inject({ target })` in a constructor, `Ardor.useService({ target })` in a component. A string key is only for a binding that has no class. See [Providers](../core-concepts/providers) and [Binding keys](../../references/binding-keys).

## Classes are found by the build, not listed by hand

The build scans `src/` and emits `AutoArtifacts`, which lists the decorated configurations, data sources, components, repositories and services. The application registers exactly what `artifacts()` and `features()` list. A decorated class that nothing lists is not bound, and the application logs it.

See [Auto boot](../core-concepts/auto-boot) for the setup, what is skipped, kits and features.

## Same IGNIS packages on browser and server

ARDOR runs the same IGNIS packages in the browser as on the server, such as inversion, filter, kernel and connectors. The container, the stereotypes and the filter vocabulary run in both places.

The repository is IGNIS's own HTTP repository, which ARDOR re-exports on `@venizia/ardor/repository`. A browser repository reads the server's list route with the same filter the server understands. `ListFilterBuilder` in `@venizia/ardor-admin` turns react-admin's list parameters into that filter.

## What ARDOR does not do

- **It is not a UI kit.** ARDOR ships no visual components, form controls or CSS themes. Your component library does the presentation.
- **It does not replace ra-core.** ARDOR relies on `ra-core` for CRUD, controller hooks and page lifecycles. Only `@venizia/ardor-admin` uses `ra-core`: it is the adapter between the container and `ra-core`.
- **It does not write your REST API.** ARDOR sends requests with the browser `fetch` API (`DefaultNetworkRequestService`). It generates no endpoints, schemas or server routes.

## Is ARDOR for you?

**Yes**, if you build an admin console on ra-core that must grow with a team: many resources, real sign-in, services shared across screens. It fits best when your API already runs on IGNIS, because the data provider speaks the IGNIS filter language (`where`, `order`, `limit` and `skip`).

**Probably not** for a marketing site, a three-screen tool, or a UI that is not an admin.

What ARDOR adds to ra-core:

| Concern | In ARDOR |
| :--- | :--- |
| Services | An IGNIS container with stereotypes, `@inject` and one hook per namespace, such as `Ardor.useService({ target })` |
| Data layer | A REST data provider that sends the IGNIS filter and reads totals from `Content-Range` |
| Sign-in | One token refresh for a burst of 401 responses, then a retry; no-auth paths are explicit |
| Keys | `useTranslate` keys typed through module augmentation |

## Packages

- **`@venizia/ardor`**: the umbrella. It re-exports the three packages below, and adds sub-paths such as `/repository`, `/vite`, `/testing` and `/remote`, the `ardor` bin (the codemods) and the VULCAN presets `app` and `lib`.
- **`@venizia/ardor-kernel`**: the container and the service foundation, with no UI. It holds the application base classes, the decorators, `CoreBindings`, the network request service and `RuntimeConfig`.
- **`@venizia/ardor-react`**: React bindings: the application context, the injection hooks, UI helper hooks and the Redux hook factories. See [Hooks](../../references/hooks).
- **`@venizia/ardor-admin`**: the ra-core adapter. It holds `ArdorApplication`, `DefaultRestDataProvider`, the auth, i18n and permission providers, features, and their hooks.

None of the three layers uses a Node builtin, so they run in the browser. Take `@venizia/ardor` unless you want only one layer.

## Where ARDOR is today

ARDOR is before 1.0. Any release of the 0.x line, a patch included, can break. The [changelogs](../../changelogs/) list every change with who is affected and what to do. The IGNIS ranges the packages need are in each `package.json`.
