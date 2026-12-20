---
type: Example
title: foreign-svelte-remote
description: A remote written in Svelte 5 over Module Federation - ForeignApplication.from with a hand-written doMount and doUnmount, the plain IPC channel and foreignScope CSS - run in Chrome by CI and in Firefox and WebKit by hand.
resource: examples/foreign-svelte-remote
tags: [example, foreign, federation, svelte, remote]
---

## What it demonstrates

`examples/foreign-svelte-remote` is a third remote for [foreign-host](/examples/foreign-host.md), written in Svelte 5
with no bridge package. It has the shape of [foreign-vue-remote](/examples/foreign-vue-remote.md): only the framework calls differ.

- **The application** - `TallyApplication` extends `AbstractForeignApplication`: `doMount` serves `COUNT_ITEMS` with
  `ipc.bind` with the contract entry and calls `mount(Tally, { target: mountElement, props: { ipc } })`; `doUnmount` awaits `unmount(instance)`.
- **The channel** - `src/tally.svelte` reads `ipc` from its props: `invoke` for `GET_AUTH_TOKEN`, `listen` for
  `THEME_CHANGED` (the stop function runs in `onDestroy`).
- **The build** - `foreignScope({ name: 'tally' })`, `@sveltejs/vite-plugin-svelte` and `federation({ name: 'tally' })` on port
  5176. Svelte gives each selector its own class (`.card.svelte-<hash>`); the rules still land inside
  `@scope ([data-foreign-scope=tally])` and the `:root` rule becomes `:scope`.
- **The host** - `foreign-host` lists the remote as `tally` and has a "Show the Svelte remote" button; the remote
  answers the same `InventoryContract` command.

## Tests

`src/__tests__/build.test.ts` builds the remote and checks the manifest and that every CSS rule is inside `@scope`.

## Browser test

CI runs it in Chrome. Firefox and WebKit run with `E2E_ENGINE=firefox` or `webkit` after `playwright-core install`; they passed on 2026-12-18, and no job repeats them.

`scripts/e2e/remote.e2e.ts` (`make e2e-svelte` runs it with `E2E_REMOTE=svelte`) checks C28 (the channel both ways), C29 (the
Svelte card has the computed styles of the React card, light and dark) and C30 (100 show and hide cycles, after three warm-up cycles, leave the page
as it was). The check fails when the card padding changes (C29) and when the component adds a `window` listener it never
removes (C30, Chromium).
