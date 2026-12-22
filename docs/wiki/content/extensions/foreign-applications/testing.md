---
title: Test a shell and a remote
description: What to test without a browser, what needs a real one, and which commands do it.
---

# Test a shell and a remote

Two kinds of mistake, two kinds of test:

| The mistake | Where you catch it | How long |
|---|---|---|
| Something is registered wrong, or `canLeave` answers wrong | `bun test`, no browser | Seconds |
| The two apps do not work together: loading, CSS, calls, clean-up | A real browser | A minute or more |

Start with the first kind. It needs nothing but your own code.

## Does the shell start?

`assertArdorApplicationBoots` starts your application and creates everything it registered, without any network. If you forgot something, the test fails and says what:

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

This test also checks that the "telephone exchange" is there. Without it remotes open, but nobody can call anybody.

The example shell starts its application by hand and checks the same in its [`application.test.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-host/src/__tests__/application.test.ts).

## Does canLeave answer correctly?

`canLeave` is a plain function. Put your form in each state, call it, and check that it returns `true` or `false`. Test the `false` case above all: any failure counts as "yes, leave", so a broken `canLeave` loses the user's work in silence.

## Do the two work together?

Only a real browser can tell. These commands run from the root of the ARDOR repository, after `make build-all`:

| Command | What it opens |
|---|---|
| `make e2e-foreign` | A shell and a remote deployed on its own |
| `make e2e-frame` | Framed pages |
| `make e2e-same-build` | A shell and remotes in one build, with their [routes](./routes) |

They need Google Chrome. Two of them, `e2e-frame` and `e2e-same-build`, take more settings:

| Set | To |
|---|---|
| `E2E_ENGINE` | Use another browser: `chrome`, `chromium`, `msedge`, `firefox` or `webkit`. Install the last two first |
| `E2E_HEADED=1` | See the browser window while the test runs |
| `E2E_SLOW_MO=300` | Wait 300 milliseconds after each step, so you can follow it |

For `e2e-foreign`, set `CHROME_BIN` if Chrome is not in its usual place.

To write a test for your own pair, start from [`foreign.e2e.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/scripts/e2e/foreign.e2e.ts). It drives Chrome with `playwright-core`.

## What the pair test checks

Use this as a list for your own test:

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

The leak check is worth copying. It opens and closes the remote 100 times. If a remote forgets to clean up, this is where you see it.

The frame test also covers Back and Forward, a flood of route changes, a link straight to a framed screen, the `iframe` and `history` options, a frame that loads late, and a frame that stops answering. In Chrome, expect one console notice about the sandbox.
