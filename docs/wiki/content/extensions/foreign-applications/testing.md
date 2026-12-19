---
title: Test a host and a remote
description: Check a host application at boot, test a leave answer, and run the real host and remote pair in Chrome.
---

# Test a host and a remote

Test at two levels. Run `bun test` without a browser for boot and unit checks. Run the real pair in a browser for end-to-end checks.

## Test the host application

`assertArdorApplicationBoots` from `@venizia/ardor/testing` starts the application and resolves everything it bound, with no network. Use it inside `bun test` and check that the channel server is bound:

```ts
import { type AbstractArdorApplication, IPCBindingKeys } from '@venizia/ardor';
import { assertArdorApplicationBoots } from '@venizia/ardor/testing';
import { expect, test } from 'bun:test';

declare function createApplication(): AbstractArdorApplication;

test('the host binds the IPC server', async () => {
  const application = await assertArdorApplicationBoots(createApplication);
  const server = application.get({ key: IPCBindingKeys.SERVER });

  expect(server).toBeDefined();
});
```

The [`application.test.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-host/src/__tests__/application.test.ts) of `foreign-host` does this for the example host. The browser run below checks the channel itself: the token command and the theme broadcast.

## Test the leave answer

`canLeave` is a plain function that takes no arguments. Put your form in each state, call it, and check the boolean it returns. The host reads every failure of the remote as `isAllowed: true`, see [Ask before the user leaves](./leave-check).

## Check the real pair in Chrome

Run `make build-all`, then `make e2e-foreign` from the ARDOR repository root. It needs Google Chrome, or set `CHROME_BIN` to the browser binary. It builds `examples/foreign-remote`, serves it with `vite preview` and then `vite dev`, opens `examples/foreign-host` in headless Chrome, and checks both modes:

| What | How it is checked |
|---|---|
| The remote mounts | The remote's heading appears in the host page |
| Its CSS stays inside | The remote's text computes to 40px and the host's stays 16px |
| IPC, remote to host | A button asks the host for a token and the answer shows |
| IPC, host to remote command | "Count the items" calls `COUNT_ITEMS` and shows the stock |
| IPC, host to remote event | A `THEME_CHANGED` broadcast turns the remote dark |
| A portal | The remote's dialog is styled by the remote and covers the viewport |
| No leak | 100 hide and show cycles leave listeners, nodes and stylesheet links flat |
| No error | No uncaught error and no `console.error` reaches the page |
| Same in both modes | The computed styles of `vite dev` and `vite preview` are equal |

A remote that is not destroyed on unmount fails the leak check. Use [`foreign.e2e.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/scripts/e2e/foreign.e2e.ts) as a start for your own pair. It drives Chrome through `playwright-core`.

## Check framed pages

Run `make e2e-frame` from the ARDOR repository root after `make build-all`. Set `E2E_ENGINE` to `chrome`, `chromium`, `msedge`, `firefox` or `webkit`. Firefox and WebKit need their own browsers installed first. In Chrome, expect one console notice about the base iframe sandbox. The suite checks:

- Back and Forward navigation
- A flood of route changes
- A deep link into a framed route
- The `iframe` and `history` options
- A lazy frame
- A frame that stops answering
