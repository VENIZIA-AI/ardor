---
title: Ask before the user leaves
description: Ask a remote whether the user may leave it, and hold the host's navigation until it answers.
---

# Ask before the user leaves

Before the host navigates away from a remote, it can ask whether the user may leave, for example because a form has unsaved changes. The command is `ForeignCommands.CHECK_LEAVE` (`foreign.check_leave`). It takes no args and returns `{ isAllowed: boolean }`.

A remote serves it with `canLeave` on `ForeignApplication.from` or `fromArdor`: a function that returns a boolean or a promise of one. A remote without `canLeave` serves no such command, and the host reads that as yes. A controller that also serves `ForeignCommands.CHECK_LEAVE` replaces `canLeave` (the last handler registered wins), so use only one.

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

The host asks with `checkLeave()` on the channel handle. Only an explicit `false` keeps the user:

| What happens | `isAllowed` |
|---|---|
| The remote returns `{ isAllowed: false }` | `false`: stay |
| It returns `true`, or anything that is not `{ isAllowed }` | `true` |
| No answer in time (`504 ipc.timeout`) | `true` |
| The command is not served (`501`) | `true` |
| The channel is closed (`503`) or there is none | `true` |
| Any other failure, such as a handler that throws (`500`) or a `422` | `true` |
| The wait is not a valid duration | none: the call rejects with `foreign.option_invalid` |

A slow or broken remote never traps the user. A bad wait is the one exception: it is your mistake, not the remote's, so `checkLeave` rejects. With a valid wait, a handle whose remote has unmounted, or has not mounted yet, returns `isAllowed: true`. The wait is an `IDuration` and comes from the first of these that is set:

1. The `timeout` of `checkLeave({ timeout })`.
2. The `leaveTimeout` of the list entry.
3. The `leaveTimeout` of `ForeignComponent`.
4. 3 seconds.

The outlet cannot stop the host's router, so the guard is yours. It covers moves out of the remote; for moves inside it, see [Keep the routes in step](./routes). With React Router 7 and a data router, `useBlocker` holds the navigation while the check runs:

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

When the remote returns `false`, `blocker.reset()` keeps the user on the page and the remote shows its own message. A closing browser tab is not a navigation of the router. It needs `beforeunload`, which a remote cannot answer asynchronously.

