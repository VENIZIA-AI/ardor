---
type: Example
title: foreign-vue-remote
description: A remote written in Vue 3 over Module Federation - ForeignApplication.from with a hand-written doMount and doUnmount, the plain IPC channel and foreignScope CSS - run in Chrome by CI and in Firefox and WebKit by hand.
resource: examples/foreign-vue-remote
tags: [example, foreign, federation, vue, remote]
---

## What it demonstrates

`examples/foreign-vue-remote` is a second remote for [foreign-host](/examples/foreign-host.md), written in Vue 3 with no
bridge package. It shows that the remote side of [foreign applications](/architecture/foreign-applications.md)
needs no React.

- **The application** - `StockApplication` extends `AbstractForeignApplication` (exported from `@venizia/ardor/remote`):
  `doMount` serves `COUNT_ITEMS` with `ipc.bind` with the contract entry and calls `createApp(Stock, { ipc }).mount(mountElement)`; `doUnmount` calls
  `app.unmount()`. The base class attaches the stylesheets and makes the mount element and the portal container, so
  the framework code is only the two calls. `ForeignApplication.from` in `src/expose.ts` wraps it.
- **The channel** - `src/stock.vue` reads `ipc` from its props: `invoke` for `GET_AUTH_TOKEN`, `listen` for
  `THEME_CHANGED` (the stop function runs in `onBeforeUnmount`). No hook, no provider: those are in
  `@venizia/ardor/remote/react`.
- **The build** - `foreignScope({ name: 'stock' })`, `@vitejs/plugin-vue` and `federation({ name: 'stock' })` on port
  5175. The CSS of the single-file component is wrapped in `@scope ([data-foreign-scope=stock])`, and its `:root` rule
  becomes `:scope`.
- **The host** - `foreign-host` lists the remote as `stock` (`remotes.ts`), grants it the scope of `GET_AUTH_TOKEN`
  (`contract.ts`) and has a "Show the Vue remote" button; the Vue remote answers the same `InventoryContract` command.

- **As a frame** - `framed.html` and `src/framed.ts` connect with `ForeignFrame.connect`, keep the route in vue-router's
  memory history and call `ForeignFrame.syncRoute` through a short adapter in the example (vue-router has
  `currentRoute`, `afterEach` and `push`; `IForeignFrameRouter` is unchanged). `syncRoute` runs in the same task as
  `connect`, which is what the host's deep link needs; the link arrives in a later task, after the first navigation of a router with synchronous routes has settled. The adapter ignores a navigation that ended with a failure (cancelled, aborted, duplicate): it left the page where it was. The host
  lists it as `ledger` (`/ledger`) with a "Show the Vue frame" button.

## Tests

`src/__tests__/build.test.ts` builds the remote in a child process (`NODE_ENV` removed: `@module-federation/vite`
turns itself off under `bun test`) and checks the manifest and that every CSS rule is inside `@scope`.

## Browser test

CI runs it in Chrome. Firefox and WebKit run with `E2E_ENGINE=firefox` or `webkit` after `playwright-core install`; they passed on 2026-12-18, and no job repeats them.

`scripts/e2e/remote.e2e.ts` (`make e2e-vue` runs it with `E2E_REMOTE=vue`, `E2E_ENGINE` chrome, chromium, msedge, firefox or webkit; engine launch is
`scripts/e2e/engine.ts`) serves both remotes with `vite preview` and the host with `vite dev`, and checks three claims:
C28 the token, the count and the theme event cross the channel; C29 the Vue card has the same computed styles as the
React card, light and dark, the scope root is 40px and the host text stays 16px; C30 after 100 show and hide cycles (and three warm-up cycles before the baseline) the
page has the same elements, scope roots and links, and in a Chromium engine the same JS listeners and nodes. Firefox and
WebKit have no listener counter, so a leaked `window` listener only fails in Chromium. The check fails when the card
padding changes (C29) and when the component adds a `window` listener it never removes (C30, Chromium).

`scripts/e2e/frame.e2e.ts` (`make e2e-frame`) runs the same count, Back, Back, Forward, flood, reload and deep-link scenario for
the React frame (`notes`), the Vue frame (`ledger`) and the Next frame (`console`) in the chosen engine (C31). Removing the `syncRoute` call fails
the Vue scenario.
