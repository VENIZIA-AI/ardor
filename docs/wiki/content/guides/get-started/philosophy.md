---
title: Philosophy
description: Why ARDOR exists next to react-admin, how it connects to IGNIS, and the five architectural decisions it makes for your application.
---

# Philosophy

ARDOR exists to assemble `ra-core` applications inside an IGNIS inversion-of-control container (`@venizia/ignis-inversion`). While `ra-core` provides the CRUD data contract and UI runtime, ARDOR manages dependency injection, provider wiring, and service lifetimes across your application. It decides five core architectural concerns for you: the application is the container, configuration is a class of option methods, framework providers sit under keys while your own classes are resolved by class, classes are found by the build not listed by hand, and the same IGNIS packages run on browser and server.

<<< @/../../../examples/5-mins-qs/src/application.ts{ts}

## The application is the container

The application class inherits from the IGNIS `ArtifactApplication`, which extends the IGNIS `Container`, rather than wrapping one. In `packages/kernel/src/application/abstract.ts`, `AbstractArdorApplication` extends `ArtifactApplication` to manage the lifecycle and resolution of every service. During `start()`, `preConfigure()` binds `APPLICATION_INSTANCE` and `APPLICATION_INFO`, the base application binds the default providers, then it registers the classes `artifacts()` and `features()` list, binds `FEATURES`, binds `bindingList()`, and finally calls `bindContext()`. The root component in `packages/admin/src/application/component.tsx` places this container into React context so hooks can resolve dependencies anywhere in the tree. See [Application](../core-concepts/application) and [Dependency injection](../core-concepts/dependency-injection).

## Configuration is a class of option methods

Instead of passing static configuration dictionaries to initialization functions, ARDOR defines application configuration as a class decorated with `@configuration()`. Each set of options is declared on a method decorated with `@provide({ key })`, whose return type the compiler checks against the key. When the application boots, `packages/kernel/src/application/abstract.ts` iterates over the provide metadata of the listed configurations and registers each method as a lazy singleton provider. Options are therefore built on demand and shared across components. The application binds only options: the providers themselves come from `BaseArdorApplication`. See [Configuration](../core-concepts/configuration).

## Framework providers sit under keys, your classes are resolved by class

`ra-core` providers are resolved from the container rather than passed as direct component props. A framework provider is a value under a key, not a class you resolve, so its keys are declared under `CoreBindings` in `packages/kernel/src/common/keys.ts`. `ArdorApplication` resolves the data, i18n and, when the auth options say `{ use: true }`, the authentication provider through `ApplicationProvider.resolve` (`packages/admin/src/application/providers.ts`); with `{ use: false }`, or no auth options, it runs without an authentication provider. You swap an implementation across the whole application with one line in `bindContext()`: `.toProvider(MyProvider).setScope(BindingScopes.SINGLETON)` on its key (a bare binding is transient: a new provider on every `get()`).

Your own classes (a service, a repository) are the other case. You decorate them with a stereotype and resolve them by class: `@inject({ target })` in a constructor, `Ardor.useService({ target })` in a component. A string key is only for a binding that has no class. See [Providers](../core-concepts/providers) and [Binding keys](../../references/binding-keys).

## Classes are found by the build, not listed by hand

Applications avoid manual registration lists and centralized barrels for decorated classes. The build system scans `src/` at compile time and emits `AutoArtifacts`, which lists decorated configurations, data sources, components, repositories, and services. In `packages/kernel/src/application/abstract.ts`, `artifacts()` returns this index, and `preConfigure()` registers exactly what `artifacts()` and `features()` list. A decorated class that nothing lists is not bound, and the application logs it. See [Quickstart](./5-minute-quickstart). The [Auto boot](../core-concepts/auto-boot) guide covers the setup, what is skipped, kits and features.

## Same IGNIS packages on browser and server

ARDOR shares foundational IGNIS packages across the browser and the server: inversion, filter, kernel, and connectors. The dependency injection container (`@venizia/ignis-inversion`), metadata stereotypes in `packages/kernel/src/artifact/metadata.ts`, and filter vocabulary (`@venizia/ignis-filter`) run in both environments. The repository is IGNIS's own: `packages/kernel/src/repository/index.ts` re-exports `@venizia/ignis-connectors/http` (the HTTP repository) and `HTTPExtraRequest` from IGNIS. ARDOR re-exports IGNIS's HTTP repository on `@venizia/ardor/repository` so a browser repository reads the server's list route with the same filter. Because both sides share the filter vocabulary, the browser describes a list query in the filter IGNIS already reads. `ListFilterBuilder` in `@venizia/ardor-admin` turns react-admin's list parameters into that filter; a repository then sends it to the server's list route.

## What ARDOR does not do

- **It is not a UI kit.** ARDOR ships no visual components, buttons, form controls, or CSS themes. Visual presentation belongs to your chosen component library.
- **It does not replace ra-core.** ARDOR relies on `ra-core` for CRUD operations, controller hooks, and page lifecycles. Only `packages/admin/src` connects to `ra-core`, acting as an adapter between the container and `ra-core`.
- **It does not write your REST API.** ARDOR provides the browser-side HTTP transport (`DefaultNetworkRequestService` in `packages/kernel/src/network/request.service.ts` using the browser `fetch` API), but it does not generate backend endpoints, database schemas, or server routes.

## Is ARDOR for you?

**Yes**, if you build an admin console on ra-core that must grow with a team: many resources, real sign-in, services shared across screens. It fits best when your API already runs on IGNIS, because the data provider speaks the IGNIS filter language.

**Probably not** for a marketing site, a three-screen tool, or a UI that is not an admin.

What ARDOR adds to ra-core:

| Concern | In ARDOR |
| :--- | :--- |
| Services | An IGNIS container: stereotypes, `@inject`, and `Ardor.useService({ target })`, one hook per namespace |
| Data layer | A REST data provider that sends the IGNIS filter language and reads totals from `Content-Range` |
| Sign-in | A 401 triggers one token refresh for a burst of requests, then retries them; no-auth paths are explicit |
| Keys | `useTranslate` keys typed through module augmentation; a string key only for a binding with no class |

The filter language uses `where`, `order`, `limit` and `skip`.

## Packages

- **`@venizia/ardor`**: umbrella. Re-exports kernel, react, and admin from one import, plus the `@venizia/ardor/repository`, `@venizia/ardor/vite` and `@venizia/ardor/testing` sub-paths, the `ardor` bin (the codemods) and the VULCAN presets (`app` and `lib`).
- **`@venizia/ardor-kernel`**: container and service foundation, with no UI. It holds the application base classes, decorators and metadata, `CoreBindings`, the network request service, `RuntimeConfig.get`, and the `/repository` sub-path (IGNIS's HTTP repository).
- **`@venizia/ardor-react`**: React bindings. It holds the application context, `useInjectable` (a key for a binding with no class), the namespace hooks (`useService`, `useProvider`, `useComponent`, `useConfiguration`, `useRepository`), UI helper hooks, and the Redux hook factories `DispatchHook.create` and `SelectorHook.create`. `@venizia/ardor` also gathers every hook under one name, `Ardor`: `Ardor.useService` is the same function as `useService`.
- **`@venizia/ardor-admin`**: ra-core adapter. It holds `ArdorApplication`, `DefaultRestDataProvider`, the auth and i18n providers, the permission provider, features, and the hooks that use them (`useTranslate`, `useFeatures`, `useRefreshToken`).

The three layers use no Node builtins, so they run in the browser. Take `@venizia/ardor` unless you want only one layer.

## Where ARDOR is today

ARDOR is before 1.0. Any release in the 0.x line, a patch included, can break: some 0.4.x releases carried breaking changes (0.4.0, 0.4.1, 0.4.7 and 0.4.8), and every one is listed in the [changelogs](../../changelogs/) with who is affected and what to do. The packages declare IGNIS peers on the 0.4 line; the exact ranges are in each `package.json`. `@venizia/ignis-connectors` is an optional peer, needed only for `@venizia/ardor/repository`.
