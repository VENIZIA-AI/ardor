---
type: Example
title: foreign-next-app
description: A standalone Next.js app (App Router) shown in an iframe by the foreign host - ForeignFrame.connect in a client component, an adapter so syncRoute drives the Next router, and a pushState that replaces - run in Chrome by CI and in Firefox and WebKit by hand.
resource: examples/foreign-next-app
tags: [example, foreign, frame, next, remote]
---

## What it demonstrates

`examples/foreign-next-app` is a Next 16 app (App Router) that [foreign-host](/examples/foreign-host.md) shows in an
iframe as the remote `console` (`ForeignFrame.remote`, port 5178). It is the frame counterpart of
[foreign-vue-remote](/examples/foreign-vue-remote.md).

- **Why a frame.** Module Federation has no App Router support: the Module Federation guide for Next.js is titled "App
  Router Not Supported" and says Next.js support is ending (web search on 2026-12-18; not run here).
- **The channel.** `app/frame-shell.tsx` is a client component in the root layout. In an effect it calls
  `ForeignFrame.connect({ contract: InventoryContract })`, answers `COUNT_ITEMS` with `channel.handle` and calls
  `ForeignFrame.syncRoute` straight after the channel resolves.
- **The router adapter.** `app/frame-router.ts` is a `IForeignFrameRouter`: `state` is the last pathname, `subscribe`
  keeps listeners, `navigate` calls `router.push`; the shell calls `update` with `usePathname()` and `useRouter().push`
  in an effect on `[pathname, router]`. `IForeignFrameRouter` is unchanged.
- **One handshake.** React runs an effect twice in development; a second `connect` makes the host close the channel of the first. The shell memoizes the `connect` promise at module level.
- **The history.** The App Router always writes its document's address bar with `pushState`, so in a frame it would add
  entries to the session history the host owns. `app/frame-history.ts` makes `pushState` replace the entry when
  `ForeignFrame.isFramed()`. Without it the e2e fails.

## Browser test

`next dev` is not covered: there the first call can reach the page before it hydrates and a step after the flood timed out (cause not looked into). CI uses `next build` and `next start`.

CI runs it in Chrome (`next build` and `next start` on :5178, started by the test). Firefox and WebKit run with
`E2E_ENGINE=firefox` or `webkit` after `playwright-core install`.

`scripts/e2e/frame.e2e.ts` (`make e2e-frame`) runs one scenario for the React, Vue and Next frames: the host counts the
items over the channel (host to frame only; the Next page asks the host for nothing), Back, Back, Forward move the
frame's route, a flood of 90 routes adds at most one history entry, a frame loaded afresh at its entry page (not its current URL: Next's own address bar already shows the route) opens the path in the address bar. It
fails for Next when `syncRoute` is not called and when `pushState` is not replaced (Chrome).
