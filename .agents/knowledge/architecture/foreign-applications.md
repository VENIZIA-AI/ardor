---
type: Concept
title: Foreign applications
description: How a host loads an app built on its own (an ARDOR app or any other) through Module Federation. It covers the remote list and loader, the stylesheet side of the remote, and the Vite step that scopes a remote's CSS at build time.
resource: packages/ardor/src/host/foreign-remotes.ts
tags: [architecture, federation, css, host, remote, vite]
---

# Foreign applications

A foreign application is an app built, released and deployed apart from the host and loaded into it at run time with Module Federation. Slices V1 and V1b of the plan were approved on 17 December 2026. This concept holds what is built.

## Entries

| Entry | Source | Imports |
|---|---|---|
| `@venizia/ardor/host` | `packages/ardor/src/host` | `@module-federation/runtime` (optional peer), IGNIS helpers and inversion; never ARDOR core, React or react-admin |
| `@venizia/ardor/remote` | `packages/ardor/src/remote` | IGNIS only |
| `@venizia/ardor/vite` | `packages/ardor/src/vite/foreign-scope.ts` | `postcss` (optional peer), `vite` |

The shared wire is `packages/ardor/src/wire` (not an entry; the host and remote entries re-export what they need): `IForeignProvider { render, destroy }`, `ForeignWire` (the one place where ARDOR's `container` and `basePath` become the bridge's `dom` and `basename`), `ForeignRemoteTypes` (`FEDERATION`, `FRAME`), `TForeignRemote` (a union by `type`), `ForeignErrorCodes`. A test (`__tests__/host/host-imports.test.ts`) fails when `host`, `remote` or `wire` import ARDOR core, React or react-admin; the purity gate claims both new entries.

## The host: `ForeignRemotes`

An instance, not a global. `new ForeignRemotes({ name, remotes, retry })` creates its own Module Federation instance (`createInstance`). `remotes` is a list or `{ url }` of a `remotes.json`; a list read from a URL is read once and the promise kept, and a failed read drops it. There is one source and no abstract source class: a second source adds the abstraction.

`load({ remote, expose, isFresh })` refuses a `FRAME` entry (400), registers a `FEDERATION` entry (`type: 'module'`, force when `isFresh` or on a retry), loads `<name>/<expose ?? 'application'>`, tries `attempts` times in all with `delayMs` between them, and returns the default export as a provider factory; the check that the factory makes `{ render, destroy }` runs when it is called. Errors: `foreign.remote_unknown` (404), `foreign.remote_not_federation` (400), `foreign.list_unreadable` (502), `foreign.load_failed` (502, `cause` kept), `foreign.provider_invalid` (502, never retried). Every entry is checked, from a URL or an array: name pattern and uniqueness, http(s) URLs, a FRAME `origin` equal to the origin of its `url`, a string `contractVersion`. A relative list URL is resolved against the page's location. A `FEDERATION` remote runs as code of the host page: only trusted remotes are listed.

## The remote: `ForeignStylesheets`

`attach({ container })` adds one `<link>` per URL of `window['css__<name>__<expose>']` (empty in dev), once per remote name with a use count, creates a mount element (`display: contents`) and a body-level portal host holding a portal container, puts `data-foreign-scope` on the mount element and the portal container (the elements `:scope` means, so `:root.dark` matches), and mirrors the `class` and `data-*` attributes of `<html>` onto both with a `MutationObserver`. `detach()` undoes it and removes the links when the last holder leaves. The shared links are keyed by name and expose. One instance is one mount: a second `attach()`, or a `detach()` during `attach()`, rejects (409). A link that fails rejects with `foreign.stylesheet_unreadable` (502). There is no isolation option: the scope is always on. `ForeignBindings` (`PORTAL_CONTAINER`, `BASE_PATH`) and `ForeignStatuses` (`IDLE`, `MOUNTING`, `MOUNTED`, `DETACHING`) sit beside it.

## The build: `foreignScope({ name })`

A Vite plugin (`ardor:foreign-scope`) of its own, beside `buildInfoFile`. It is a normal plugin, not `enforce: 'post'`: it must run between `vite:css` (final CSS) and `vite:css-post` (which turns CSS into JS in dev and empties it in a build). `postcss` is imported on the first stylesheet, so importing `buildInfoFile` needs no `postcss`. The PostCSS step is also exported as `foreignScopeCss` for remotes that do not use the plugin. It gives dev and build the same CSS: wrap in `@scope ([data-foreign-scope="<name>"])`, `:root`, `html`, `body` and `:host` to `:scope` (`html body` folds into one), `@keyframes` renamed `<name>__<keyframes>` with their uses, `@charset`, `@import`, `@font-face`, `@property`, `@namespace`, `@page`, `@keyframes` and `@layer a, b;` kept outside; this plugin's own `@scope` is not wrapped twice, another `@scope` is wrapped. A name that is not `^[a-z][a-z0-9-]*---
type: Concept
title: Foreign applications
description: How a host loads an app built on its own (an ARDOR app or any other) through Module Federation. It covers the remote list and loader, the stylesheet side of the remote, and the Vite step that scopes a remote's CSS at build time.
resource: packages/ardor/src/host/foreign-remotes.ts
tags: [architecture, federation, css, host, remote, vite]
---

# Foreign applications

A foreign application is an app built, released and deployed apart from the host and loaded into it at run time with Module Federation. Slices V1 and V1b of the plan were approved on 17 December 2026. This concept holds what is built.

## Entries

| Entry | Source | Imports |
|---|---|---|
| `@venizia/ardor/host` | `packages/ardor/src/host` | `@module-federation/runtime` (optional peer), IGNIS helpers and inversion; never ARDOR core, React or react-admin |
| `@venizia/ardor/remote` | `packages/ardor/src/remote` | IGNIS only |
| `@venizia/ardor/vite` | `packages/ardor/src/vite/foreign-scope.ts` | `postcss` (optional peer), `vite` |

The shared wire is `packages/ardor/src/wire` (not an entry; the host and remote entries re-export what they need): `IForeignProvider { render, destroy }`, `ForeignWire` (the one place where ARDOR's `container` and `basePath` become the bridge's `dom` and `basename`), `ForeignRemoteTypes` (`FEDERATION`, `FRAME`), `TForeignRemote` (a union by `type`), `ForeignErrorCodes`. A test (`__tests__/host/host-imports.test.ts`) fails when `host`, `remote` or `wire` import ARDOR core, React or react-admin; the purity gate claims both new entries.

## The host: `ForeignRemotes`

An instance, not a global. `new ForeignRemotes({ name, remotes, retry })` creates its own Module Federation instance (`createInstance`). `remotes` is a list or `{ url }` of a `remotes.json`; a list read from a URL is read once and the promise kept, and a failed read drops it. There is one source and no abstract source class: a second source adds the abstraction.

`load({ remote, expose, isFresh })` refuses a `FRAME` entry (400), registers a `FEDERATION` entry (`type: 'module'`, force when `isFresh` or on a retry), loads `<name>/<expose ?? 'application'>`, tries `attempts` times in all with `delayMs` between them, and returns the default export as a provider factory; the check that the factory makes `{ render, destroy }` runs when it is called. Errors: `foreign.remote_unknown` (404), `foreign.remote_not_federation` (400), `foreign.list_unreadable` (502), `foreign.load_failed` (502, `cause` kept), `foreign.provider_invalid` (502, never retried). Every entry is checked, from a URL or an array: name pattern and uniqueness, http(s) URLs, a FRAME `origin` equal to the origin of its `url`, a string `contractVersion`. A relative list URL is resolved against the page's location. A `FEDERATION` remote runs as code of the host page: only trusted remotes are listed.

## The remote: `ForeignStylesheets`

`attach({ container })` adds one `<link>` per URL of `window['css__<name>__<expose>']` (empty in dev), once per remote name with a use count, creates a mount element (`display: contents`) and a body-level portal host holding a portal container, puts `data-foreign-scope` on the mount element and the portal container (the elements `:scope` means, so `:root.dark` matches), and mirrors the `class` and `data-*` attributes of `<html>` onto both with a `MutationObserver`. `detach()` undoes it and removes the links when the last holder leaves. The shared links are keyed by name and expose. One instance is one mount: a second `attach()`, or a `detach()` during `attach()`, rejects (409). A link that fails rejects with `foreign.stylesheet_unreadable` (502). There is no isolation option: the scope is always on. `ForeignBindings` (`PORTAL_CONTAINER`, `BASE_PATH`) and `ForeignStatuses` (`IDLE`, `MOUNTING`, `MOUNTED`, `DETACHING`) sit beside it.

## The build: `foreignScope({ name })`

A Vite plugin (`ardor:foreign-scope`) of its own, beside `buildInfoFile`. It is a normal plugin, not `enforce: 'post'`: it must run between `vite:css` (final CSS) and `vite:css-post` (which turns CSS into JS in dev and empties it in a build). `postcss` is imported on the first stylesheet, so importing `buildInfoFile` needs no `postcss`. The PostCSS step is also exported as `foreignScopeCss` for remotes that do not use the plugin. It gives dev and build the same CSS: wrap in `@scope ([data-foreign-scope="<name>"])`, `:root`, `html`, `body` and `:host` to `:scope` (`html body` folds into one), `@keyframes` renamed `<name>__<keyframes>` with their uses, `@charset`, `@import`, `@font-face`,  throws at creation. The plugin does not set the federation plugin's `filename` or `manifest`: a Vite plugin cannot set another plugin's options, so the guide tells the remote to set `filename: 'remoteEntry-[hash].js'` and `manifest: true` itself.

## Not built yet

`ForeignOutlet`, `ForeignMount`, `ForeignHostProvider`, the IPC channel, `ForeignApplications` (`from`, `fromArdor`, `fromBridge`), `AbstractForeignApplication`, the plain CSS set and the frame path wait for IGNIS #1709 and later slices.
