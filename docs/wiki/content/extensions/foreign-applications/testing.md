---
title: Test a host and a remote
description: Check a host application at boot, test a leave answer, and run the real host and remote pair in Chrome.
---

# Test a host and a remote

Two levels: tests under `bun test` that need no browser, and a run of the real pair in Chrome.

## Test the host application

`assertArdorApplicationBoots` from `@venizia/ardor/testing` starts the application and resolves everything it bound, with no network. Check that the channel server is bound:

```ts
import { type AbstractArdorApplication, IPCBindingKeys } from '@venizia/ardor';
import { assertArdorApplicationBoots } from '@venizia/ardor/testing';

declare function createApplication(): AbstractArdorApplication;

const application = await assertArdorApplicationBoots(createApplication);
const server = application.get({ key: IPCBindingKeys.SERVER });
```

`examples/foreign-host/src/__tests__/application.test.ts` does this for the example host. Chrome checks the channel itself, the token command and the theme broadcast.

## Test the leave answer

`canLeave` is a plain function: call it with the form in each state and check the boolean. The host reads every failure as `isAllowed: true`, see [Ask before the user leaves](./ipc#ask-before-the-user-leaves).

## Check the real pair in Chrome

`make e2e-foreign` (from the ARDOR repository root, after `make build-all`; it needs Google Chrome or `CHROME_BIN`) builds `examples/foreign-remote`, serves it with `vite preview` and then `vite dev`, opens `examples/foreign-host` in headless Chrome, and asserts in each mode:

| What | How it is checked |
|---|---|
| The remote mounts | The remote's heading appears in the host page |
| Its CSS stays inside | The remote's text computes to 40px and the host's stays 16px |
| IPC, remote to host | A button asks the host for a token and the answer shows |
| IPC, host to remote | "Count the items" calls `COUNT_ITEMS` and shows the stock; a `THEME_CHANGED` broadcast turns the remote dark |
| A portal | The remote's dialog is styled by the remote and covers the viewport |
| No leak | 100 hide and show cycles leave listeners, nodes and scope roots at the baseline after a GC |
| No error | No uncaught error and no `console.error` reaches the page |
| Same in both modes | The computed styles of `vite dev` and `vite preview` are equal |

A remote that is not destroyed on unmount fails the leak check. Copy `scripts/e2e/foreign.e2e.ts` as a start for your own pair: it drives Chrome through `playwright-core`.

`make e2e-frame` drives the framed pages the same way: Back and Forward, a flood of routes, a deep link, the iframe and history options, a lazy frame and a frame that stops answering. `E2E_ENGINE` picks the browser. Firefox and WebKit need their own browsers installed first.
