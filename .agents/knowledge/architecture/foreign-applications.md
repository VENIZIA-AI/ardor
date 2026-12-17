---
type: Concept
title: Foreign applications
description: How a host loads an app built on its own through Module Federation and talks to it over a typed channel. It covers the remote list and loader, the IPC channel and its controllers, the host React side, the remote application helpers, the stylesheet side and the Vite step that scopes a remote's CSS.
resource: packages/ardor/src/host/foreign-remotes.ts
tags: [architecture, federation, css, host, remote, vite, ipc]
---

# Foreign applications

A foreign application is an app built, released and deployed apart from the host and loaded into it at run time with Module Federation. Slices V1 and V1b of the plan were approved on 17 December 2026. This concept holds what is built: the loader, the IPC channel, the host React side and the remote application helpers. The frame path is not.

## Entries

| Entry | Source | Imports |
|---|---|---|
| `@venizia/ardor/host` | `packages/ardor/src/host` | `@module-federation/runtime` (optional peer), `react`, IGNIS helpers and inversion; never ARDOR core or react-admin |
| `@venizia/ardor/remote` | `packages/ardor/src/remote` | `react`, IGNIS |
| `@venizia/ardor/vite` | `packages/ardor/src/vite/foreign-scope.ts` | `postcss` (optional peer, loaded on the first stylesheet), `vite` |

The shared wire is `packages/ardor/src/wire` (not an entry; the host and remote entries re-export what they need): `IForeignProvider { render, destroy }`, `ForeignWire.toMount` (the one place where the bridge's `dom` and `basename` become ARDOR's `container` and `basePath`), `ForeignRemoteTypes` (`FEDERATION`, `FRAME`), `TForeignRemote` (a union by `type`), `ForeignNames` (the one rule for a remote name), `ForeignAttributes`, `ForeignErrorCodes`. The layer check (`scripts/checks/layer-boundaries.ts`, on the built output) fails when `host`, `remote`, `wire` or `ipc` import ARDOR core or react-admin (`ipc` also React), or a relative path outside their own folders and `wire`; the purity gate claims both new entries.

## The host: `ForeignRemotes`

An instance, not a global. `new ForeignRemotes({ name, remotes, retry })` creates its own Module Federation instance (`createInstance`). `remotes` is one function, `() => TValueOrPromise<TForeignRemote[]>`, that returns the list or fetches it; it is called once per instance and the promise is kept (a failed call drops it). There is one source and no abstract source class (Phat decided on 17 December 2026): a second source adds the abstraction.

`load({ remote, expose, isFresh })` refuses a `FRAME` entry (400), registers a `FEDERATION` entry (`type: 'module'`, force when `isFresh` or on a retry), loads `<name>/<expose ?? 'application'>`, and returns the default export as a provider factory; the check that the factory makes `{ render, destroy }` runs when it is called. `retry` is IGNIS's `IHttpRetryOptions` run by `RetryUtility.executeWithRetry` (`maxAttempts` counts the first try; no `retry` is one try). Errors: `foreign.remote_unknown` (404), `foreign.remote_not_federation` (400), `foreign.list_unreadable` (502), `foreign.load_failed` (502, `cause` kept), `foreign.provider_invalid` (502, never retried). Every entry the function returns is checked: the name rule of `ForeignNames`, uniqueness, http(s) URLs, a FRAME `origin` equal to the origin of its `url`, a string `contractVersion`. The list is kept for the page's life: `isFresh` does not call the function again. A `FEDERATION` remote runs as code of the host page: only trusted remotes are listed.

## The remote: `ForeignStylesheets`

`attach({ container })` adds one `<link>` per URL of `window['css__<name>__<expose>']` (empty in dev; the key is the expose key as written in `exposes`, for example `./application`), once per remote name and expose with a use count. It creates a mount element (`display: contents`) and a body-level portal host holding a portal container, puts `data-foreign-scope` on the mount element and the portal container (the elements `:scope` means, so `:root.dark` matches), and mirrors the `class` and `data-*` attributes of `<html>` onto both with a `MutationObserver`. `detach()` undoes it and removes the links when the last holder leaves. One instance is one mount: a second `attach()` rejects (409), and a `detach()` during `attach()` aborts the wait and rejects it (409) at once, because a removed `<link>` may fire neither load nor error. A link that fails rejects with `foreign.stylesheet_unreadable` (502). There is no isolation option: the scope is always on.

## The build: `foreignScope({ name })`

A Vite plugin (`ardor:foreign-scope`) of its own, beside `buildInfoFile`. It is a normal plugin, not `enforce: 'post'`: it must run between `vite:css` (final CSS) and `vite:css-post` (which turns CSS into JS in dev and empties it in a build). `postcss` is imported on the first stylesheet, so importing `buildInfoFile` needs no `postcss`. The PostCSS step is also exported as `foreignScopeCss` for remotes that do not use the plugin. It gives dev and build the same CSS: wrap in `@scope ([data-foreign-scope="<name>"])`; `:root`, `html`, `body` and `:host` become `:scope` (`html body` and `html > body` fold into one); `@keyframes` are renamed `<name>__<keyframes>` together with the uses in the same file (a use in another file is not renamed); `@charset`, `@import`, `@font-face`, `@property`, `@namespace`, `@page`, `@keyframes` and `@layer a, b;` stay outside; this plugin's own `@scope` is not wrapped twice, another `@scope` is wrapped. A name that breaks `ForeignNames` throws at creation. The plugin does not set the federation plugin's `filename`, `manifest` or `cssInjection`: a Vite plugin cannot set another plugin's options. `@module-federation/vite` names the entry `remoteEntry-[hash]` when `filename` is not set (read in its source 1.26.1, not run), so the guide leaves it unset.

## IPC

`packages/ardor/src/ipc` is internal, like `wire`: not an entry. The host and remote entries re-export what they need: the pieces that carry no IGNIS kernel import (`IPCServer`, `IIPCHandlerSource` and its binding types, `IPCChannel`, `IPCChannelStatuses`, `IPCCloseReasons`, `DirectIPCCarrier`, `IIPCCarrier`, `IPCContracts` and its types, `IPCErrorCodes`, `IPCErrors`, `IIPCSchema`, `TIPCSchemaOutput`). The kernel-bound `BaseIPCController`, `IPCComponent`, `IPCBindingKeys`, `IPCControllerErrorCodes` and `IIPCComponentOptions` are exported from the main entry `@venizia/ardor` (`src/index.ts`). It imports IGNIS and `../wire`, never ARDOR core, the kernel packages, React or ra-core.

| File | Holds |
|---|---|
| `ipc-schema.ts` | `IIPCSchema` (the Standard Schema v1 shape, copied, no library), `IPCSchemas.validate` |
| `ipc-contracts.ts` | `IPCContracts.define`, `TIPCContract`, `IIPCCommand`, `IIPCEvent` |
| `ipc-error-codes.ts` | `IPCErrorCodes`, `IPCErrors` (status table, wire form) |
| `ipc-messages.ts`, `ipc-carriers.ts` | Wire messages; `IIPCCarrier`, `DirectIPCCarrier.pair()` |
| `ipc-channel.ts` | `IPCChannel`: `invoke`, `handle`, `emit`, `listen`, `close`; statuses, close reasons, sides |
| `ipc-server.ts` | `IPCServer`: one channel per remote, handler sources, `broadcast` |
| `base-ipc-controller.ts`, `ipc-component.ts`, `ipc-bindings.ts` | `BaseIPCController`, `IPCComponent`, `IPCBindingKeys` |

Three parts: a carrier moves messages (today only the in-page pair), a channel owns calls and events on one end, a server holds one channel per remote and the handlers every channel serves. Only the parent side (the host) validates, and it validates args, events and results against the contract schemas with `IPCSchemas.validate`; the child (the remote) validates nothing. A failed check is `422 ipc.invalid` naming the paths, never the data.

`invoke` times out after 10 s by default (`IDuration`; the channel, the server or the component sets another, and one call may pass `timeout` and `signal`). Errors: `ipc.channel_closed` 503, `ipc.command_unknown` 501, `ipc.command_forbidden` 403, `ipc.handler_failed` 500, `ipc.timeout` 504, `ipc.cancelled` 499 (the one status `HTTP.ResultCodes` lacks), `ipc.invalid` 422. `IPCErrors.toWire` keeps the code and text of an IPC error and turns anything else into `ipc.handler_failed` with the fixed text, so a handler's own message never crosses. Controller wiring adds `ipc.command_duplicate` and `ipc.controller_invalid`; the hooks add `ipc.provider_missing` and use `ipc.channel_closed` (503) when the host opened no channel. A timeout or an abort only stops the caller waiting: the other side's handler keeps running and no cancel message is sent yet. Timeout levels are the app (component or server) and the call; there is no level in between. The remote's end names the other side `'host'`, so a child's handler receives `remote = 'host'`; the host's handlers receive the remote's list name.

Controllers: a class extends `BaseIPCController` (`bindRoutes`, `bindEvents`, `bindRoute({ configs }).to({ handler })`, `bindEvent`) and carries `@controller({ transport: ControllerTransports.IPC, contract })` from `@venizia/ignis-kernel/metadata`. `IPCComponent` (a `BaseComponent`) runs `drainByTag` over `BindingNamespaces.CONTROLLER`, reads each controller's class metadata, skips any whose transport is not IPC (it never resolves them), resolves the rest, requires `instanceof BaseIPCController`, calls `binding()` and adds the controller to the one `IPCServer` (the one bound under `IPCBindingKeys.SERVER`, else a new one it binds). `IPCBindingKeys.APPLICATION_INSTANCE` is the key ARDOR's application binds itself under. A command has one handler; an event may have many; `authorize.remotes` is checked before the handler.

## Host React side

`ForeignHostProvider` fills `ForeignHostContext` (`remotes`, `ipc` server, `identity`, `fallback`, `onError`); `useForeignHost` (also `ArdorHost.useForeignHost`) reads it and throws `foreign.host_missing`. `ForeignOutlet` keys its inner component by `remote:tenantId:userId`, so a new tenant or user remounts. The identity only forms that key and is not passed to the remote. The merges of fallback and identity with the context skip keys that are `undefined` in the props. The inner component calls `ForeignMount.mount` in an effect keyed by remote, expose, basePath, isFresh and a retry counter; mounts and teardowns run one after another on a queue; props and `ipc` are read from a ref, so they do not remount. `ForeignMount` (the part for hosts without React) loads the remote, compares `provider.contractVersion` with the list entry's (only when the entry states one; a difference is `409 foreign.contract_mismatch` before anything renders), opens a `DirectIPCCarrier` pair, connects the parent end to the server under the remote's name, hands the child end to `render` as `ipc`, and closes its own channel with `IPCServer.disconnect({ remote, channel })` and the child end on a failed render (which also calls the provider's `destroy`, ignoring its failure) or on `destroy()` (safe to call twice). Without a server the remote gets no channel.

## Remote application

`AbstractForeignApplication` runs `ForeignStylesheets.attach`, then `doMount`; its status is `ForeignStatuses` (`IDLE`, `MOUNTING`, `MOUNTED`, `DETACHING`); a second `mount` or an `unmount` out of turn is 409 (`foreign.application_busy`, `foreign.application_not_mounted`; with `foreign.container_taken` they sit in `ForeignErrorCodes`); a failed `doMount` detaches and returns to `IDLE`. `ForeignApplications.from` makes a provider that keeps one application and its mount promise per container (`foreign.container_taken` 409 on a second render); a `destroy` during an in-flight render awaits it, ignores its failure, then unmounts; `fromArdor` starts an ARDOR application, calls `render` and stops it on destroy, and stays free of ARDOR core by the structural `IForeignArdorApplication`. `IPCChannelHooks.create<{ source, target }>()` makes a typed `provider` and `useChannel` (read it as `const { provider: ChannelProvider, useChannel } = hooks`; `IPCChannelHandle` takes `{ channel }`); the handle's `invoke` and `listen` use the target (host) contract, `emit` the source (remote) contract.

## Not built yet

`ForeignApplications.fromBridge`, the plain CSS set, the frame path and its handshake, rate limits and heartbeats, controllers on the remote side for commands from the host, and `CHECK_LEAVE`.
