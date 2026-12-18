---
type: Playbook
title: Adding a hook
description: Step-by-step process for adding a new React hook to ARDOR's react or admin package, wired into ApplicationContext and exported correctly.
resource: packages/react/src/injection/use-injectable.ts
tags: [process, hooks, react, testing, playbook]
---

Adding a hook to ARDOR follows a fixed shape. Use `useInjectable` in `packages/react/src/injection/use-injectable.ts` as the reference implementation for structure, options, tests, and exports.

## Decide where it lives

ARDOR has two hook-bearing packages, split by dependency on `ra-core`:

- Hooks that are plain React and have no react-admin dependency go in `packages/react/src/`, in the domain folder they serve: `application/`, `injection/`, `redux/`, `viewport/`, `browser/` or `editing/`. A new domain folder is one line in the react list of `TOP_LEVEL` in `scripts/checks/package-layout.ts` (see [Package layout](/conventions/package-layout.md)).
- Hooks that depend on react-admin primitives (ra-core) go in the admin package instead.

Check what the hook actually touches before picking a home - if it only needs the DI container or plain React state, it belongs in react. See [react package](/packages/react.md) and [admin package](/packages/admin.md).

## Shape the options object

A hook that takes any input accepts an options object, even for a single value (rule V-C-02, [Options objects](/conventions/options-objects.md)). `useInjectable` shows the pattern well: it is a discriminated union `TUseInjectableOptions` that requires either `key` or `target` but never both, plus an optional `container` override. Keep option keys readonly-shaped and typed against exported unions rather than raw strings so consumers get autocomplete and type safety.

If the hook exposes an extensible key space (like `useTranslate`), declare an empty interface (`IUseTranslateKeysOverrides`) that consumers can augment via [Module augmentation](/architecture/module-augmentation.md), then union it with the default type. A hook that resolves a binding takes a `TBindingKey<TValue>` instead, so the key carries the type.

## Access ApplicationContext

A hook that needs the DI container accepts an optional `container` in its options object and calls `useApplicationContainer({ container: opts.container })` from `packages/react/src/injection/use-injectable.ts`, never a fresh container instance. `useApplicationContainer` applies the override pattern - the passed `container`, else `applicationContext.container` - and throws when neither exists. This lets tests and unusual call sites bypass the ambient context while normal application code just relies on the provider set up during [Application lifecycle](/architecture/application-lifecycle.md).

Do not re-derive the container with your own `React.useContext(ApplicationContext)` plus fallback. A hook that checks the container and then resolves through `useInjectable` would otherwise check one container and resolve from another - see the per-stereotype hooks in [react package](/packages/react.md). Take the logger from `useApplicationLogger`; the metadata registry is `container.getMetadataRegistry()`, not a context field. Read more on the general pattern in [Hooks and context](/architecture/hooks-and-context.md) and [DI in the browser](/architecture/di-in-the-browser.md).

Fail loudly and specifically. `useInjectable` throws via `getError` with a `[useInjectable] ...` prefixed message when it cannot determine a container, or when neither `key` nor `target` is supplied, or when a `target` class cannot be resolved to a binding key. Follow this style: prefix errors with the hook name in brackets, and give the caller an actionable hint (e.g. "Decorate it (@service, @component, ...) or register it on the application before injecting"). See [Error handling](/conventions/error-handling.md).

## Write tests with renderHook

Tests go in `packages/react/src/__tests__/<domain>/<hook>.test.ts`, the same domain folder as the hook (or `packages/admin/src/__tests__/<domain>/` for an admin hook), not next to the hook file, and use `renderHook` from `@testing-library/react` under happy-dom, per [Testing conventions](/conventions/testing-conventions.md) and [Testing](/process/testing.md). The standard pattern:

1. Build a real `Container` from `@venizia/ignis-inversion` and bind test values into it with a small helper (`bindConstantValue` in the reference test).
2. Create a `wrapper` component that renders `ApplicationContext.Provider` with `{ container, logger }` as the value.
3. Call `renderHook(() => useYourHook(options), { wrapper })` and assert on `result.current`.

Cover at minimum: the happy path resolving from ApplicationContext, and the override path where an explicit option (e.g. `container`) takes precedence over context even when both are populated differently - this proves the override logic isn't accidentally ignored.

## Export from the barrel

Add the new hook file to the barrel of its domain folder, such as `packages/react/src/editing/index.ts` (or, for an admin hook, the barrel of its domain folder, such as `packages/admin/src/i18n/index.ts`), with a plain `export * from './use-your-hook'` line, keeping the list alphabetical. `packages/react/src/index.ts` re-exports each domain barrel, so a new domain folder also gets a line there. Barrel exports are how the hook becomes part of the package's public surface - see [Public surface](/reference/public-surface.md).

## Docs and surface-gen

If applicable, give the hook its own docs page describing options and gotchas, written per [Docs writing style](/conventions/docs-writing-style.md). The two reference catalogs are generated, never hand-edited:

- Run `make surface-gen` (after `make build-all`) to refresh [Public surface](/reference/public-surface.md), which lists every exported hook from the built package.
- Run `make build-all`, then `make surface-gen`, to refresh [Public surface](/reference/public-surface.md) - it reads the built `.d.ts`, not `src` (see [Build system](/process/build-system.md)).

Skipping them does not hide the hook from consumers - the barrel export already ships it - but it leaves the catalogs stale: a stale hooks catalog fails `make okf-check`, and a stale public surface fails `make surface-check`. Both are steps of the CI workflow, which runs on a pull request to `develop` or `main` and on demand.
