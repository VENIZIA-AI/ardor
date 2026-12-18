---
type: Example
title: foreign-remote
description: An ARDOR remote built with @module-federation/vite and foreignScope - Tailwind 4, a project postcss.config, a portal dialog, the IPC channel hook - whose test runs the real build.
resource: examples/foreign-remote
tags: [example, foreign, federation, css, scope, tailwind, remote]
---

## What it demonstrates

`examples/foreign-remote` is the remote half of the [foreign applications](/architecture/foreign-applications.md)
pair; [foreign-host](/examples/foreign-host.md) loads it.

- **The build** - `.configs/builders/vite.config.ts`: `foreignScope({ name: 'inventory' })`, `@tailwindcss/vite`,
  `@vitejs/plugin-react` and `federation({ name: 'inventory', manifest: true, dts: false, shared: {} })` with
  `cssInjection: 'manual'` on the expose and no `filename`. `base` is the absolute origin
  (`http://localhost:5174/`), so the chunks load from the remote and not from the host page. The four
  names (list entry, `federation`, `foreignScope`, `fromArdor`) are one: `inventory`.
- **A project `postcss.config.mjs`** - a marker plugin that appends `.postcss-marker`; Vite reads it because
  nothing sets `css.postcss` inline, and its rule lands inside `@scope`.
- **The remote app** - `ForeignApplication.fromArdor` in `src/expose.tsx` starts an `AbstractArdorApplication`
  and renders under `IPCChannelProvider`; `src/channel.ts` makes the hook with `IPCChannelHook.create`, typed
  by `ShellContract` and `InventoryContract` (both from `foreign-host/contract`). `src/controllers/inventory.controller.ts` is a `BaseIPCController` serving `COUNT_ITEMS` (`@controller` with `InventoryContract`); `InventoryApplication` registers it and `IPCComponent`, so the host's calls reach it and bad args answer `422 ipc.invalid`. The theme
  event sets a `dark` class on the remote's own element, not on `<html>`, so nothing leaks into the host.
  The dialog is a `createPortal` into `portalContainer`.
- **Its own page** - `index.html` carries `data-foreign-scope="inventory"` on `<html>`; `src/main.ts` calls the
  provider's `render` with no channel, so a token request shows the no-channel error.

## Tests

`src/__tests__/build.test.ts` runs `src/__tests__/build-remote.ts` three times, each in a child process into
a temp folder: twice unchanged and once with a transform that edits one string of `src/inventory.tsx`.

- `mf-manifest.json` is written and `metaData.remoteEntry.name` is `remoteEntry-<hash>.js`, a file that exists.
- An unchanged rebuild keeps the entry name; a source change gives another one (the expose chunks are checked
  to differ first). The hash is a content hash.
- The marker rule of `postcss.config.mjs` and the Tailwind utilities the remote uses are inside
  `@scope ([data-foreign-scope=inventory])`, and no rule outside keyframes is outside it.

Two gotchas of `@module-federation/vite` 1.26.1 the test works around: it returns no plugins when
`NODE_ENV` is `test` (which `bun test` sets) unless `MFE_VITE_NO_TEST_ENV_CHECK=true`, and it numbers its
virtual modules per process, so a second build in the same process gets other chunk names.

## Browser test

The pair's Chrome test, `scripts/e2e/foreign.e2e.ts`, runs this remote from `vite build` + `vite preview` and
from `vite dev`; see [foreign-host](/examples/foreign-host.md#browser-test) for what it checks. In preview the
expose stylesheet is linked twice while mounted, once by Vite's preload helper and once by `ForeignStylesheets`,
as the guide says; the preload helper's link stays after unmount.
