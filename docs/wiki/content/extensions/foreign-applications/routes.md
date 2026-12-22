---
title: Keep the routes in step
description: Keep the router of a remote that runs in the host's page and the address bar on one route.
---

# Keep the routes in step

A remote that runs in the shell's own page has a router of its own. Two props of `ForeignOutlet` and one call in the remote keep that router and the address bar on one route. This is optional: without the two props, nothing changes. A [frame](./frames) has its own sync, and the two props do nothing for it.

## In the shell

Pass the router's `location` and `navigate` to the outlet:

```tsx
import { ForeignOutlet } from '@venizia/ardor/host';
import { useLocation, useNavigate } from 'react-router-dom';

// The page of the shell's route "/inventory/*".
export const InventoryPage = () => {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <ForeignOutlet
      remote="inventory"
      basePath="/inventory"
      location={location}
      navigate={navigate}
    />
  );
};
```

- The values of react-router's `useLocation()` and `useNavigate()` fit as they are. Pass `location` itself, not a copy: a new object means a new navigation.
- Pass both props. One alone is ignored.
- The shell's route must match every path under `basePath`, such as `/inventory/*`.
- A new `location` or `navigate` never remounts the remote.

## In the remote

Only the shell writes the address bar, so the remote uses a memory router. `ForeignNavigation.syncRoute` keeps it on the shell's route:

```tsx
import { useEffect, useState } from 'react';

import { ForeignNavigation, type IForeignNavigation } from '@venizia/ardor/remote';
import { createMemoryRouter, type RouteObject, RouterProvider } from 'react-router-dom';

const routes: RouteObject[] = [
  { path: '/', element: <p>Items</p> },
  { path: '/items/:id', element: <p>One item</p> },
];

// The `component` of `ForeignReact.render({ component })`.
export const Inventory = (props: { basePath: string; navigation?: IForeignNavigation }) => {
  const { basePath, navigation } = props;
  const [router] = useState(() => {
    const basename = basePath.replace(/\/$/, '');

    return createMemoryRouter(routes, {
      basename,
      initialEntries: [`${basename}${navigation?.path ?? '/'}`],
    });
  });

  useEffect(() => {
    return navigation && ForeignNavigation.syncRoute({ navigation, router });
  }, [navigation, router]);

  return <RouterProvider router={router} />;
};
```

- The router is a react-router data router. Its `basename` is `basePath` without a last slash, and it starts at the `basename` followed by `navigation.path`.
- `syncRoute` returns the function that stops the sync.
- `navigation` is `{ path, subscribe, navigate({ path, isReplace }) }`. It is `undefined` when the shell does not pass the two props.
- Its paths are below `basePath` and carry the query, such as `/items/2?tab=stock`.
- An `ArdorApplication` works too: render it in a route of that router.

## What happens

| Action | Result |
|---|---|
| A shell link into the remote | The remote opens that route. |
| A link in the remote | The shell gets one new history entry. |
| A redirect in the remote | The current history entry is replaced. |
| A redirect in the remote to the page it is on | The shell goes back to that page. |
| Back or Forward | The remote moves with the shell. |
| The shell moved before the sync started | The shell's path wins. |
| The remote blocks a shell move (`useBlocker`), the user stays | The shell goes back to the entry of the remote. No entry is added. |
| The remote blocks a shell move, the user leaves the form | Both open the new route. |
| The shell blocks a move of the remote | The remote goes back. If the shell proceeds later, the remote follows. |

To ask the remote before the user opens another page of the shell, use the [leave check](./leave-check).

`basePath` may be encoded or not: `/m/café 1` and `/m/caf%C3%A9%201` are the same. It matches whole segments, so `/m/10` is not under `/m/1`. The log has a warning when the shell's location is outside `basePath` at mount, or when the remote's router starts outside its `basename`.

## Limits

- `navigate(-1)` in the remote adds an entry in the shell. A back button in a remote should navigate to a route.
- `location.state` is lost when Back returns to a route of the remote.
- When the shell's own `useBlocker` refuses the step back after "stay", the address bar keeps the refused path until the next move.
- After a shell link and "stay", the browser's Forward button opens the refused page again.
- In a browser without the Navigation API, or when the old entry is gone or was replaced, "stay" replaces the current entry and does not go back.
- While the shell is outside `basePath` and the outlet stays mounted, the shell does not follow the moves of the remote. The next shell page under `basePath` moves the remote.
- A shell on a memory router does not write the address bar, so a move it refuses is not noticed: the remote stays on that page.
- When the path of such a shell is `/`, the first move of the remote can go back and forward once.
