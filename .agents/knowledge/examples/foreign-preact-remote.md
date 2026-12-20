---
type: Example
title: foreign-preact-remote
description: A remote written in Preact over Module Federation - ForeignApplication.from with a hand-written doMount and doUnmount, the plain IPC channel and foreignScope CSS - run in Chrome by CI and in Firefox and WebKit by hand.
resource: examples/foreign-preact-remote
tags: [example, foreign, federation, preact, remote]
---

## What it demonstrates

`examples/foreign-preact-remote` is a fourth remote for [foreign-host](/examples/foreign-host.md), written in Preact
with no bridge package and no Preact Vite plugin. It has the shape of [foreign-vue-remote](/examples/foreign-vue-remote.md).

- **The application** - `CounterApplication` extends `AbstractForeignApplication`: `doMount` serves `COUNT_ITEMS` with
  `ipc.bind` with the contract entry and calls `render(h(Counter, { ipc }), mountElement)`; `doUnmount` calls `render(null, mountElement)`.
- **The channel** - `src/counter.tsx` takes `ipc` as a prop: `invoke` for `GET_AUTH_TOKEN`, `listen` for `THEME_CHANGED`
  (the stop function is the effect's cleanup).
- **The build** - `foreignScope({ name: 'counter' })`, Vite's JSX transform with `oxc.jsx.importSource: 'preact'` and
  `federation({ name: 'counter' })` on port 5177. The CSS file is wrapped in `@scope ([data-foreign-scope=counter])` and
  its `:root` rule becomes `:scope`. It is imported relatively (`./counter.css`): the `#src/*` imports map has no CSS entry.
- **The host** - `foreign-host` lists the remote as `counter` and has a "Show the Preact remote" button.

## Does `@venizia/ardor/remote/react` work through `preact/compat`?

Yes, in a probe, not in the example. A scratch Vite build aliased `react`, `react-dom` and `react/jsx-runtime` to
`preact/compat` and `preact/jsx-runtime` and bundled `IPCChannelProvider` and an `IPCChannelHook.create` hook. The
bundle had no `react` import, and under happy-dom a click on a component using the hook sent `GET_AUTH_TOKEN` to the
channel and showed the answer. Two limits: the aliases must be absolute paths in Vite 8 (a bare `preact/compat` does not
resolve from inside `@venizia/ardor`), and the run was happy-dom, not a browser. The example does not use it: it takes
`ipc` as a prop, as the Vue and Svelte examples do.

## Tests

`src/__tests__/build.test.ts` builds the remote and checks the manifest and that every CSS rule is inside `@scope`.

## Browser test

CI runs it in Chrome. Firefox and WebKit run with `E2E_ENGINE=firefox` or `webkit` after `playwright-core install`.

`scripts/e2e/remote.e2e.ts` (`make e2e-preact` runs it with `E2E_REMOTE=preact`) checks C28 (the channel both ways), C29
(the Preact card has the computed styles of the React card, light and dark) and C30 (100 show and hide cycles leave the
page as it was, after three warm-up cycles: on a clean tree Chrome counted one extra node after the first cycles, the same at 10 and at 300 cycles, so not a leak; its cause is not known). The check fails when the card padding changes (C29) and when the component adds a `window` listener it never removes (C30, Chromium).
