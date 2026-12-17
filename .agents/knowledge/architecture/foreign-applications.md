---
type: Concept
title: Foreign applications
description: How a host loads an app built on its own (an ARDOR app or any other) through Module Federation. It covers the remote list and loader, the stylesheet side of the remote, and the Vite step that scopes a remote's CSS at build time.
resource: packages/ardor/src/host/foreign-remotes.ts
tags: [architecture, federation, css, host, remote, vite]
---

# Foreign applications

A foreign application is an app built, released and deployed apart from the host and loaded into it at run time with Module Federation. Slices V1 and V1b of the plan were approved on 17 December 2026. This concept holds what is built; the mounting component and the IPC channel are not.

## Entries

| Entry | Source | Imports |
|---|---|---|
| `@venizia/ardor/host` | `packages/ardor/src/host` | `@module-federation/runtime` (optional peer), IGNIS helpers and inversion; never ARDOR core, React or react-admin |
| `@venizia/ardor/remote` | `packages/ardor/src/remote` | IGNIS only |
| `@venizia/ardor/vite` | `packages/ardor/src/vite/foreign-scope.ts` | `postcss` (optional peer, loaded on the first stylesheet), `vite` |

The shared wire is `packages/ardor/src/wire` (not an entry; the host and remote entries re-export what they need): `IForeignProvider { render, destroy }`, `ForeignWire.toMount` (the one place where the bridge's `dom` and `basename` become ARDOR's `container` and `basePath`), `ForeignRemoteTypes` (`FEDERATION`, `FRAME`), `TForeignRemote` (a union by `type`), `ForeignNames` (the one rule for a remote name), `ForeignAttributes`, `ForeignErrorCodes`. The layer check (`scripts/checks/layer-boundaries.ts`, on the built output) fails when `host`, `remote` or `wire` import ARDOR core, React or react-admin, or a relative path outside `host`, `remote` and `wire`; the purity gate claims both new entries.

## The host: `ForeignRemotes`

An instance, not a global. `new ForeignRemotes({ name, remotes, retry })` creates its own Module Federation instance (`createInstance`). `remotes` is one function, `() => TValueOrPromise<TForeignRemote[]>`, that returns the list or fetches it; it is called once per instance and the promise is kept (a failed call drops it). There is one source and no abstract source class (Phat decided on 17 December 2026): a second source adds the abstraction.

`load({ remote, expose, isFresh })` refuses a `FRAME` entry (400), registers a `FEDERATION` entry (`type: 'module'`, force when `isFresh` or on a retry), loads `<name>/<expose ?? 'application'>`, and returns the default export as a provider factory; the check that the factory makes `{ render, destroy }` runs when it is called. `retry` is IGNIS's `IHttpRetryOptions` run by `RetryUtility.executeWithRetry` (`maxAttempts` counts the first try; no `retry` is one try). Errors: `foreign.remote_unknown` (404), `foreign.remote_not_federation` (400), `foreign.list_unreadable` (502), `foreign.load_failed` (502, `cause` kept), `foreign.provider_invalid` (502, never retried). Every entry the function returns is checked: the name rule of `ForeignNames`, uniqueness, http(s) URLs, a FRAME `origin` equal to the origin of its `url`, a string `contractVersion`. The list is kept for the page's life: `isFresh` does not call the function again. A `FEDERATION` remote runs as code of the host page: only trusted remotes are listed.

## The remote: `ForeignStylesheets`

`attach({ container })` adds one `<link>` per URL of `window['css__<name>__<expose>']` (empty in dev; the key is the expose key as written in `exposes`, for example `./application`), once per remote name and expose with a use count. It creates a mount element (`display: contents`) and a body-level portal host holding a portal container, puts `data-foreign-scope` on the mount element and the portal container (the elements `:scope` means, so `:root.dark` matches), and mirrors the `class` and `data-*` attributes of `<html>` onto both with a `MutationObserver`. `detach()` undoes it and removes the links when the last holder leaves. One instance is one mount: a second `attach()` rejects (409), and a `detach()` during `attach()` aborts the wait and rejects it (409) at once, because a removed `<link>` may fire neither load nor error. A link that fails rejects with `foreign.stylesheet_unreadable` (502). There is no isolation option: the scope is always on.

## The build: `foreignScope({ name })`

A Vite plugin (`ardor:foreign-scope`) of its own, beside `buildInfoFile`. It is a normal plugin, not `enforce: 'post'`: it must run between `vite:css` (final CSS) and `vite:css-post` (which turns CSS into JS in dev and empties it in a build). `postcss` is imported on the first stylesheet, so importing `buildInfoFile` needs no `postcss`. The PostCSS step is also exported as `foreignScopeCss` for remotes that do not use the plugin. It gives dev and build the same CSS: wrap in `@scope ([data-foreign-scope="<name>"])`; `:root`, `html`, `body` and `:host` become `:scope` (`html body` and `html > body` fold into one); `@keyframes` are renamed `<name>__<keyframes>` together with the uses in the same file (a use in another file is not renamed); `@charset`, `@import`, `@font-face`, `@property`, `@namespace`, `@page`, `@keyframes` and `@layer a, b;` stay outside; this plugin's own `@scope` is not wrapped twice, another `@scope` is wrapped. A name that breaks `ForeignNames` throws at creation. The plugin does not set the federation plugin's `filename`, `manifest` or `cssInjection`: a Vite plugin cannot set another plugin's options. `@module-federation/vite` names the entry `remoteEntry-[hash]` when `filename` is not set (read in its source 1.26.1, not run), so the guide leaves it unset.

## Not built yet

`ForeignOutlet`, `ForeignMount`, `ForeignHostProvider`, `ForeignBindings`, `ForeignStatuses`, the IPC channel, `ForeignApplications` (`from`, `fromArdor`, `fromBridge`), `AbstractForeignApplication`, the plain CSS set and the frame path wait for IGNIS #1709 and later slices.
