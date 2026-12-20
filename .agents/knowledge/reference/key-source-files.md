---
type: Reference
title: Key source files
description: A per-concern map of the ARDOR monorepo pointing to the files an agent should open first.
resource: packages/kernel/src/index.ts
tags: [reference, source-map, navigation]
---

Use this as the fast-lookup index before grepping the whole repo. It groups files by concern, not by package, so an agent chasing a behavior knows exactly where to look first.

## Application lifecycle and bootstrap
- `packages/kernel/src/application/abstract.ts` - the abstract application base class, the core of [Application lifecycle](/architecture/application-lifecycle.md).
- `packages/kernel/src/application/index.ts` - application exports.
- `packages/react/src/application/context.ts` and `packages/react/src/application/use-application-context.ts` - how React consumes the running application instance, see [Hooks and context](/architecture/hooks-and-context.md).
- `packages/admin/src/application/component.tsx` - `ArdorApplication`, the `CoreAdmin` root that resolves the data, auth and i18n providers from the container and renders the UI.

## Dependency injection
- `packages/kernel/src/artifact/metadata.ts` - the artifact stereotypes (`@service`, `@component`, `@injectable`, `inject`, `BindingNamespaces`, ...) re-exported export by export from `@venizia/ignis-kernel/metadata`; ARDOR defines none of its own. Core to [DI in the browser](/architecture/di-in-the-browser.md).
- `packages/kernel/src/application/abstract.ts` - `bindDefaults()`, `preConfigure()` (which calls IGNIS's `registerArtifacts()` with what `artifacts()` and `features()` list), `bindingList()` and `service()`, where the application binds classes; `packages/admin/src/application/base.ts` binds the default providers, see [Binding key namespaces](/conventions/binding-key-namespaces.md).
- `packages/kernel/src/common/keys.ts` - the binding key constants, see [Binding keys](/reference/binding-keys.md) and [Binding key namespaces](/conventions/binding-key-namespaces.md).
- `packages/react/src/injection/use-injectable.ts` - the hook that resolves bindings inside React components.
- `packages/react/src/injection/use-artifact.ts` - the per-stereotype resolution hooks `useService`, `useProvider`, `useComponent`, `useConfiguration`.

## Providers and data flow
- `packages/kernel/src/artifact/bases.ts` - base provider contracts.
- `packages/admin/src/data/rest.provider.ts`, `packages/admin/src/data/count-rest.provider.ts` (react-admin object in `src/data/react-admin.factory.ts`) - the data provider pipeline implementations, see [Data provider pipeline](/architecture/data-provider-pipeline.md).
- `packages/admin/src/auth/provider.ts` (types in `types.ts`; its sign-in readers in `sign-in-response.ts`, session checks in `session-check.ts`, react-admin object in `react-admin.factory.ts`, session-hook queue in `session-hook.queue.ts`, all in `src/auth/`) - the auth provider, tied to [Auth recovery](/architecture/auth-recovery.md) and [No-auth paths](/architecture/no-auth-paths.md).
- `packages/admin/src/i18n/provider.ts` - the i18n provider, see [i18n](/architecture/i18n.md).
- `packages/admin/src/data/index.ts`, `packages/admin/src/auth/index.ts`, `packages/admin/src/i18n/index.ts` - provider exports, one barrel per domain.

## Services
- `packages/kernel/src/artifact/bases.ts`, `packages/kernel/src/auth/service.ts`, `packages/kernel/src/network/request.service.ts`, `packages/kernel/src/network/abstract-request.service.ts` - the kernel service layer: base service class, auth service, network request wrapper and its base class (no-auth paths, token, headers, body).
- See [Public surface](/reference/public-surface.md) for the full inventory.

## Networking

## Error handling
- `packages/kernel/src/artifact/api.decorator.ts` - the `@api()` method decorator that logs a failing service call and rethrows it unchanged.
- `packages/admin/src/error/use-notify-error.ts` - the hook surfacing errors to the UI, see [Error flow](/architecture/error-flow.md) and [Error handling](/conventions/error-handling.md).

## Auth-adjacent hooks
- `packages/admin/src/auth/use-refresh-token.ts` - token refresh logic feeding [Auth recovery](/architecture/auth-recovery.md).
- `packages/admin/src/i18n/use-request-header-locale.ts` - locale propagation on requests, ties into [Header protocol](/architecture/header-protocol.md) and [i18n](/architecture/i18n.md).

## i18n
- `packages/admin/src/i18n/locales/en.ts`, `vi.ts`, `index.ts` - locale bundles.
- `packages/admin/src/i18n/use-translate.ts` - the translation hook.

## React hooks (generic, non-admin)
- `packages/react/src/` UI hooks by domain - `editing/` (`use-autosave.ts`, `use-before-unload.ts`, `use-confirm.ts`, `use-debounce.ts`), `browser/` (`use-copy-to-clipboard.ts`, `use-stored-state.ts`, `use-online-status.ts`, `use-document-visibility.ts`), `viewport/` (`use-window-dimensions.ts`, `use-element-size.ts`, `use-resize-effect.ts`, `use-intersection.ts`, `use-media-query.ts`, `use-breakpoint.ts`, with `resize-observation.ts` behind the resize hooks), and `redux/use-app-dispatch.ts` / `redux/use-app-selector.ts`. See [React hooks conventions](/conventions/react-hooks.md).

## Browser and runtime config
- `packages/kernel/src/browser/file.ts`, `storage.ts`, `storage-codec.ts`, `clipboard.ts` and `packages/kernel/src/application/runtime-config.ts` - the static utility classes (`BrowserFile`, `RuntimeConfig` and the storage and clipboard helpers) used throughout the kernel.

## Package entry points
- `packages/kernel/src/index.ts`, `packages/react/src/index.ts`, `packages/admin/src/index.ts`, `packages/ardor/src/index.ts` - always check these first since they are the root entries of what each package exports publicly; the `exports` map in each `package.json` adds any sub-path, such as `./repository` in kernel and ARDOR. Cross-reference with [Kernel package](/packages/kernel.md), [React package](/packages/react.md), [Admin package](/packages/admin.md), and [ARDOR package](/packages/ardor.md).

## Types and constants
- `packages/kernel/src/common/types.ts`, `constants.ts` - shared kernel-wide types and constants.
- `packages/admin/src/common/types.ts` - the admin package's shared types. The react package has no `common` folder: its types sit beside the hook that uses them, such as `packages/react/src/injection/use-injectable.ts`.

For a narrower answer to "which file defines X", start at the package entry point, then follow its re-exports down into the concern-specific file listed above rather than searching blind.
