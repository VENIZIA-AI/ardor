---
type: Example
title: foreign-host
description: An ARDOR shell that loads the foreign-remote example through Module Federation, serves it GET_AUTH_TOKEN with an IPC controller and broadcasts THEME_CHANGED.
resource: examples/foreign-host
tags: [example, foreign, federation, ipc, host]
---

## What it demonstrates

`examples/foreign-host` is the host half of the [foreign applications](/architecture/foreign-applications.md)
pair; [foreign-remote](/examples/foreign-remote.md) is the other half.

- **One shared contract** - `src/contract.ts` holds `ShellContract` (`IPCContract.define`: the command
  `GET_AUTH_TOKEN` with `scope: { values: ['shell.token'] }`, granted to each listed remote by an `IPCGrantRules` on `IPCComponent`, the event `THEME_CHANGED`), its names in
  `ConstClass` classes and hand-written Standard Schema checks typed through `IIPCSchema<T>` (no cast,
  no schema library). The package exports it as `foreign-host/contract`; the remote depends on
  `foreign-host: workspace:*` for it. The host owns it because the host serves the command and sends the event. The same file holds `InventoryContract` (the remote's `COUNT_ITEMS`, args checked by the remote's controller), so the host types its channel with `ForeignOutlet<typeof InventoryContract>`; "Count the items of the remote" calls it and shows `Stock of A-100: 3`.
- **An IPC controller** - `ShellController` extends `BaseIPCController` under
  `@controller({ transport: ControllerTransports.IPC, contract })`.
- **The shell wiring** - an `AbstractArdorApplication` (no react-admin) registers the controller,
  `IPCComponent` and `ForeignComponent` with `{ remotes, fallback }`. `main.tsx` renders
  `ForeignHostProvider` (identity as a prop) and `ForeignOutlet` under `ApplicationContext.Provider`;
  the theme button calls `IPCServer.broadcast` on the server bound under `IPCBindingKeys.SERVER`; a
  "Hide the remote" / "Show the remote" button renders the outlet or nothing, so the outlet unmounts and mounts.
- **The remote list** - `src/remotes.ts` returns one `IForeignRemote`, made by `ForeignFederation.remote({ name: 'inventory', entry: 'http://localhost:5174/mf-manifest.json', contractVersion: '1' })` from `@venizia/ardor/federation`;
  `ForeignComponent` takes the function as its `remotes` option and builds the loader itself.

## How to run

Start the remote first (`bun run server:dev` in `examples/foreign-remote`, port 5174), then
`bun run server:dev` here (port 5173). `bun run test` runs the host test under happy-dom.

## Tests

`src/__tests__/application.test.ts` starts the real `Application` and checks that the channel server is bound under
`IPCBindingKeys.SERVER`. The token command and the theme broadcast are checked in Chrome (below).
CI runs it through `make test-examples`.

## Browser test

`scripts/e2e/foreign.e2e.ts` (`make e2e-foreign`, needs a build; CI job "Browser test (Chrome)") drives this
host and [foreign-remote](/examples/foreign-remote.md) with `playwright-core` in Google Chrome (`channel: 'chrome'`,
or `CHROME_BIN`). It spawns the examples' own `node_modules/.bin/vite` with `NODE_ENV` removed from the child
env (`@module-federation/vite` turns itself off under `NODE_ENV=test`, which `bun test` sets): the host on
5173, the remote on 5174 from `vite build` + `vite preview` and then from `vite dev`. A port that already answers
stops the run; every server is killed and awaited in `afterAll`; waits poll a condition (an HTTP 200, a role on
the page). The file name ends in `.e2e.ts`, so neither `make test-examples` nor a bare `bun test` picks it up.

In each mode: the remote's scope root and card compute to 40px while `.shell-text` stays 16px, and the
`postcss.config.mjs` marker applies; "Ask the host for a token" shows `demo-token-for-inventory`; "Count the items of the remote" shows `Stock of A-100: 3` (host to remote, through the remote's controller); the theme
button turns the card to white text on black and back; a `dark` class on `<html>` also turns it dark (the
`.dark *` variant matches an ancestor outside the `@scope` root); the portal dialog is white with the card's
text colour, its overlay is `position: fixed` and covers the viewport, and its scoped portal host is outside `<main>`;
no `pageerror` and no `console.error`; the cycle test runs first, so the token, theme and dialog checks run on a remote that was mounted 102 times. In preview only, 100 hide and show cycles after one warm cycle leave Chrome's `JSEventListeners`
and `Nodes` (after `HeapProfiler.collectGarbage`), the stylesheet links and the `[data-foreign-scope]` count
equal to the baseline. Last, the computed styles of preview and dev are equal.

Measured on 18/12 (Chrome 159): 2 stylesheet links while shown and 1 after hiding, because the link Vite's preload helper adds
for the expose chunk stays after unmount (scoped, so it styles nothing of the host). Not covered: two outlets
of the same remote and a tenant switch, which this host does not have.
