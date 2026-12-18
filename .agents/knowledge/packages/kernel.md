---
type: Package
title: kernel
description: The isomorphic core of ARDOR - application base, artifact bases, auth, browser and network code, and constants, with no React or Node dependency.
resource: packages/kernel/src/index.ts
tags: [kernel, package, isomorphic, ignis, core]
---

## Role

`@venizia/ardor-kernel` is the bottom layer of ARDOR. It contains everything that does not need React, react-admin, or a Node runtime: the application base built on IGNIS inversion, service and provider base classes, constants, binding keys, the network request service, runtime configuration (`RuntimeConfig.get`), the HTTP repository re-exported from IGNIS on `@venizia/ardor-kernel/repository`, and general-purpose utilities. See [What is ARDOR](/overview/what-is-ardor.md) for where this sits in the whole framework.

The defining rule is the purity gate: kernel code must run in a browser or in a plain TypeScript process without any Node builtins (no `fs`, `path`, `http`, etc.) and without importing `react` or `ra-core`. This is what lets the same kernel be used by the browser data client, by [react](/packages/react.md), and by anything embedding ARDOR outside a UI. Consumers usually never install the kernel directly - most applications depend on [`@venizia/ardor`](/packages/ardor.md), which re-exports it, or on [`@venizia/ardor-react`](/packages/react.md) which builds on it.

## What it exports

The package root (`src/index.ts`) re-exports one barrel per domain: `application`, `artifact`, `auth`, `browser`, `common` and `network` (see [Package layout](/conventions/package-layout.md)). `repository/` and `testing/` back the `./repository` and `./testing` sub-paths and stay outside the root barrel.

- **application** (`src/application/`) - `AbstractArdorApplication` (`abstract.ts`): a subclass of IGNIS's `ArtifactApplication` (an inversion `Container`) with the protected `bindDefaults()` hook (empty here, run first), `artifacts()` (what the application registers: an index, a group such as `AutoArtifacts`, or arrays of them, the input of IGNIS's `registerArtifacts()`, which `preConfigure()` calls) and `features()` (each feature's `artifacts` and `configurations`), `service()`/`repository()`/`dataSource()`/`component()` (registration by hand, recording the key on the class) and `bindingList()` (literal key-to-class map), which back [Application lifecycle](/architecture/application-lifecycle.md) and [DI in the browser](/architecture/di-in-the-browser.md). The barrel also re-exports IGNIS's `ArtifactApplication` and holds `RuntimeConfig` (`runtime-config.ts`). `ApplicationInfoGuard` (`info.guard.ts`) checks `getAppInfo()` and is not exported.
- **artifact** (`src/artifact/`) - IGNIS's `BaseService`, `BaseProvider` and `BaseComponent` re-exported under the same names (`bases.ts`), the `api()` decorator that logs and rethrows a failing API method (`api.decorator.ts`), and the stereotypes:
  - **metadata** (`src/artifact/metadata.ts`) - the stereotypes, re-exported name by name from
    `@venizia/ignis-kernel/metadata`: `service`, `component`, `configuration`, `injectable`, `provide`,
    `model`, `datasource`, `repository`, `inject`, plus `BindingNamespaces`, `ArtifactNamespaces`,
    `ArtifactTypes`, `BindingKey` and the types `IArtifactMetadata`, `IArtifactRegistrationOptions`,
    `TBindingNamespace`, `TBindingScope`. ARDOR defines none of its own - one mechanism for the whole
    family. `CoreBindings` is deliberately not among them; see
    [binding key namespaces](/conventions/binding-key-namespaces.md). `MetadataRegistry` is not
    re-exported either - the application base imports it straight from `@venizia/ignis-kernel/metadata`.
- **auth** (`src/auth/`) - `DefaultAuthService` (`service.ts`), `AuthTokenStore` (`token.store.ts`), `AuthRecoveryHelper` (`recovery.helper.ts`, the one stateful object here: one shared refresh per session) and `RolePermissionProvider` (`role-permission.provider.ts`, an opt-in `IPermissionProvider` over a table of role grants, read from `CoreBindings.PERMISSION_PROVIDER_OPTIONS`; an unbound permission provider allows everything, and the roles are the ones `DefaultAuthService.getRoles()` kept at sign-in). `DefaultAuthService.subscribe({ listener })` runs after every `saveAuth` and `cleanUp`, and when another tab changes the token, identity or permission key (or clears the storage).
- **browser** (`src/browser/`) - static classes: `BrowserStorage` (`storage.ts`) with `StorageCodec` (`storage-codec.ts`), `BrowserClipboard` (`clipboard.ts`) and `BrowserFile` (`file.ts`).
- **network** (`src/network/`) - `DefaultNetworkRequestService` (`request.service.ts`) over its base `AbstractNetworkRequestService` (`abstract-request.service.ts`, not exported), and the static `RequestBodyEncoder` (`request-body.encoder.ts`) and `NetworkResponseReader` (`response.reader.ts`). `URLOrigin` (`url-origin.ts`) is internal and in no barrel. The transport itself is IGNIS's `NativeFetchNetworkRequest` (`@venizia/ignis-helpers/core`): the platform `fetch`, the only transport. These back the transport side of the [data provider pipeline](/architecture/data-provider-pipeline.md).
- **common** (`src/common/index.ts`) - `constants`, `keys`, `types`. Binding keys (`CoreBindings`, made by `BindingKey.build<T>` so each carries its value type, with `ICoreBindingTypes` for the four types `@venizia/ardor-admin` merges in; `LocalStorageKeys`, see [Binding key namespaces](/conventions/binding-key-namespaces.md)), request/environment constants (`RequestTypes`, `RequestBodyTypes`, `Environments`, `App`), and shared types (`IdType`, `IStoredAuthUser`, `TValueOrPromise`, `ISendParams`, `IRestDataProviderOptions`, `IApplicationInfo`, and more).

The earlier bare names, `isEditableTarget` and the unused `NumberIdType`, `StringIdType`, `NullableType`, `TDataCount`, `App.DEFAULT_LOCALE` and `HeaderConstants` (now IGNIS's `HTTP.Headers`) were removed after 0.4.6 (`ardor codemod namespace` moves the code, see [the ardor package](/packages/ardor.md)), and so were the number and string parsers and `parseQueryString` (nothing used them; IGNIS has the helpers a project needs). What the storage, clipboard and runtime-config helpers promise (they never throw for what the browser does, only for a `BrowserStorage` prefix that is not a non-empty string; `BrowserStorage` refuses a write under `LocalStorageKeys.PREFIX_AUTH`, `@app/store/` is removed at sign-out and `@app/prefs/` outlives it, `StorageCodec.text`, and the required runtime key with its `RUNTIME_CONFIG_REQUIRED_CODE`) is in `docs/wiki/content/references/index.md` and the TSDoc of each class. `BrowserStorage.removeWhere` throws unless its `prefix` is a non-empty string, and `keys` throws for a given `prefix` that is not one, so a key name read wrongly (`undefined`) cannot pass for a sweep that removed nothing.

## Layering rule

Kernel sits below the other framework packages in the [monorepo layout](/overview/monorepo-layout.md): [react](/packages/react.md), [admin](/packages/admin.md), and [ardor](/packages/ardor.md) depend on it, never the other way around. Anything that touches React hooks, context, or JSX belongs upstream in `react` or `admin`, not here - see [Hooks and context](/architecture/hooks-and-context.md) and [React hooks conventions](/conventions/react-hooks.md) for where that logic actually lives. If a change to kernel needs a Node builtin or a React import, it does not belong in kernel.

## Peer dependencies

Kernel declares `@venizia/ignis-filter`, `@venizia/ignis-inversion`, `@venizia/ignis-kernel`, `reflect-metadata` as required peers (and `@venizia/ignis-helpers`, which holds the transport). `@venizia/ignis-connectors` is an optional peer, needed only for the `./repository` sub-path, which re-exports `@venizia/ignis-connectors/http`. It has no runtime dependency, and no socket client: that is IGNIS's.

## The testing entry

`@venizia/ardor-kernel/testing` (`src/testing/index.ts`, outside the root barrel) holds the fakes of the browser APIs that ARDOR's hooks and helpers read: `FakeResizeObserver`, `FakeIntersectionObserver`, `FakeMatchMedia`, `FakeStorage` and `FakeClipboard`. `@venizia/ardor/testing` re-exports them, and the React and admin tests import them from the kernel (react depends on the kernel, so there is no cycle). How each is installed and driven is in `docs/wiki/content/references/testing.md`. The entry uses only globals, so the purity gate claims it like the root; its size budget is its entry of the `size-limit` block of `packages/kernel/package.json`.

## Build, test, size

Scripts follow the standard package layout described in [Build/run/test](/overview/build-run-test.md) and [the build system](/process/build-system.md):

- `make kernel` - typecheck, clean, then `tsc -p .configs/builders/tsconfig.build.json`, then the recipe writes `dist/package.json`
- `make -C packages/kernel typecheck` - `tsconfig.json` (src and tests), then the build program
- `make test-kernel` (`bun test` with `NODE_ENV=test` and the `src/__tests__/setup/index.ts` preload) - see [testing conventions](/conventions/testing-conventions.md) and [testing process](/process/testing.md)
- `make -C packages/kernel size` - runs `size-limit`

The package enforces a size budget via `size-limit`: `dist/index.js` (importing everything, with all peer/runtime deps ignored from the measurement) must stay under the limit in the `size-limit` block of `packages/kernel/package.json`, which is the one place the number is written. This budget is a hard constraint on kernel growth - anything bulky belongs in a higher package, not in the isomorphic core. The limit is the measured size plus 2%, rounded up to the next 10 B (see [Gotchas](/conventions/gotchas.md)). It is a ceiling, not a target.
