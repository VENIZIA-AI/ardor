---
title: Ask before the user leaves
description: Let a remote say "wait, there are unsaved changes" before the shell opens another page.
---

# Ask before the user leaves

The user is filling in a form in the inventory remote. They click "Orders" in the shell's menu. The shell opens Orders, the remote closes, and the form is gone.

The shell cannot know there was a form. Only the remote knows. So the shell asks first: **may the user leave?**

| Who | Does what | With |
|---|---|---|
| The remote | Answers yes or no | `canLeave` |
| The shell | Asks, and waits before it opens the other page | `checkLeave()` |

Both halves are needed. If the remote has no `canLeave`, the answer is always yes. If the shell does not ask, nobody listens to the remote's answer.

> [!TIP]
> This is for leaving the remote. When the user moves **inside** the remote, its own router asks, see [Routes](./routes).

## The remote answers

`canLeave` returns `true` for "go ahead" and `false` for "stay". It may also return a promise:

```tsx
import { ForeignApplication } from '@venizia/ardor/remote';
import type { AbstractArdorApplication } from '@venizia/ardor';

declare const form: { isDirty: boolean };

declare function createApplication(): AbstractArdorApplication;

export default ForeignApplication.fromArdor({
  name: 'orders',
  expose: './application',
  canLeave: () => {
    return !form.isDirty;
  },
  createApplication,
  render: () => {
    return () => {
      return undefined;
    };
  },
});
```

A framed page passes the same `canLeave` to [`ForeignFrame.connect`](./frames#the-framed-page).

## The shell asks

The shell holds the click, asks the remote, then either continues or stays. With React Router 7 and a data router, `useBlocker` does the holding:

```tsx
import { Ardor } from '@venizia/ardor';
import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { ForeignChannelHook, ForeignOutlet } from '@venizia/ardor/host';

const useShellToOrdersChannel = ForeignChannelHook.create();

const isOrders = (pathname: string): boolean => {
  return pathname === '/orders' || pathname.startsWith('/orders/');
};

export const OrdersPage = () => {
  const orders = useShellToOrdersChannel();
  const logger = Ardor.useApplicationLogger();

  // Hold every navigation that leaves /orders while the remote is asked.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    return isOrders(currentLocation.pathname) && !isOrders(nextLocation.pathname);
  });

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      return () => {};
    }

    const controller = new AbortController();

    orders
      .checkLeave({ signal: controller.signal })
      .then(({ isAllowed }) => {
        if (controller.signal.aborted) {
          return;
        }

        if (isAllowed) {
          blocker.proceed();
        } else {
          blocker.reset();
        }
      })
      .catch((error: unknown) => {
        logger.error('[OrdersPage] checkLeave failed | error: %o', error);
      });

    return () => {
      controller.abort();
    };
  }, [blocker, orders, logger]);

  return <ForeignOutlet remote="orders" basePath="/orders" channel={orders} />;
};
```

When the answer is no, the user stays where they are. The remote shows its own message, because only it knows what is unsaved.

## A broken remote never locks the user in

Only a clear "no" keeps the user on the page. Everything else counts as yes:

| What happens | The user |
|---|---|
| The remote answers `false` | Stays |
| The remote answers `true`, or something else | Leaves |
| The remote takes too long | Leaves |
| The remote has no `canLeave` | Leaves |
| The remote is closed, still loading, or its code throws | Leaves |

How long is too long? 3 seconds, unless you set another time. The closest setting wins: `checkLeave({ timeout })`, then `leaveTimeout` of the list entry, then `leaveTimeout` of `ForeignComponent`.

The one case that is an error: a time that is not valid. `checkLeave` then rejects with `foreign.option_invalid`, because that is a mistake in your code.

## Good to know

- **Closing the browser tab is different.** The browser does not wait for an answer from a remote. Use `beforeunload` in the remote for that.
- **Use `canLeave` or a controller, not both.** Behind the scenes `canLeave` answers the command `ForeignCommands.CHECK_LEAVE`. If a controller of yours serves the same command, the controller wins and `canLeave` is never asked, because ARDOR registers it after `canLeave`. The same holds in a framed page: `ForeignFrame.connect` registers `canLeave` before your page can serve anything.
