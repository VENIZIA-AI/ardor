---
title: Keep the address bar and the remote together
description: Make links, Back and Forward work across a shell and a remote that live on the same page.
---

# Keep the address bar and the remote together

The browser has one address bar, but the page now holds two apps, and each has its own router. If nobody connects them, this happens:

- The user clicks an item in the remote. The remote shows it, but the address bar does not change. A reload loses the item.
- The user clicks a menu link in the shell. The address bar changes, but the remote stays on the old screen.

The fix is one rule: **only the shell writes the address bar.** Think of a car with one steering wheel. The remote says where it wants to go, and the shell steers.

| Side | What you add |
|---|---|
| The shell | Two props on the outlet: `location` and `navigate` |
| The remote | A memory router, and one call: `ForeignNavigation.syncRoute` |

Without them the remote still opens, but the two problems above are yours. This page is for remotes in the shell's own page. A [frame](./frames#routes-and-history) has its own sync.

## In the shell

Pass on what react-router gives you:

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

- Pass both props. One alone does nothing.
- Pass `location` itself, not a copy of it. A new object tells ARDOR that the user went somewhere.
- The shell's own route must accept everything below the path, such as `/inventory/*`. With `/inventory` alone, the shell shows "not found" as soon as the remote opens an item.

## In the remote

A normal browser router writes the address bar itself. A memory router keeps its route to itself, so it leaves the steering to the shell. `syncRoute` then connects it:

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

Reading it line by line:

1. `basename` is the path the shell gave you, so your routes stay short: `/items/2`, not `/inventory/items/2`. The `replace` removes a last slash. Without it, a shell that passes `/` or `/inventory/` would start your remote on `//items/2`, which is not found.
2. `initialEntries` starts the remote on the screen the address bar already shows. This is what makes a reload work.
3. `syncRoute` keeps the two together from then on. It returns the function that stops it, which `useEffect` calls when the remote closes.

`navigation` is `undefined` when the shell did not pass the two props. The remote then runs on its own.

An `ArdorApplication` works too: draw it inside a route of this router.

## What the user sees

| The user | What happens |
|---|---|
| Clicks a link in the remote | The address bar changes. Back returns to the previous screen |
| Clicks a shell link into the remote | The remote opens that screen |
| Presses Back or Forward | Both move together |
| Reloads the page | The remote opens the same screen again |
| Is redirected inside the remote | The address is replaced, so Back does not land on the redirect |
| Clicks a shell link that the remote redirects to the screen it is already on | The address bar goes back to that screen |

### With a form that is not saved

A remote can hold a move with react-router's `useBlocker`, for example to ask "Leave without saving?".

| What happens | Result |
|---|---|
| The shell moves, the remote asks, the user stays | The address bar goes back to the remote's screen |
| The shell moves, the remote asks, the user leaves the form | Both open the new screen |
| The remote moves, the shell refuses | The remote goes back. If the shell allows it later, the remote follows |

This is for moves **inside** the remote. If the user opens another page of the shell, the remote closes, so the shell must ask first: see [Leave check](./leave-check).

## Good to know

- **Back buttons in a remote.** Use a link to a screen, not `navigate(-1)`. With `navigate(-1)` the shell gets a new entry instead of going back.
- **`location.state` is lost** when Back returns to a screen of the remote. Put what you need in the path or the query.
- **After "stay",** the browser's Forward button opens the refused screen again.
- **Special characters are fine.** `/m/café 1` and `/m/caf%C3%A9%201` are the same `basePath`. Whole parts are compared, so `/m/10` is not inside `/m/1`.
- **See a warning in the log?** The shell opened the remote on a path outside `basePath`, or the remote's router starts outside its `basename`.

Rare cases:

- In a browser without the Navigation API, or when the old entry is gone from the history or was replaced, "stay" replaces the current entry instead of going back to the old one.
- The shell can keep the outlet on the page while it shows an address outside `basePath`. The address bar then does not follow the remote. The next shell address under `basePath` moves the remote again.
- From such an outside address, the user opens a screen of the remote and chooses "stay". The shell steps back to the entry of the remote's screen, so the outside page is then behind Forward, not Back. The address bar and the remote still show the same screen.
- The shell can write a new address before it draws the page, for example while a page loads. If the shell leaves `basePath` this way and the remote redirects before the new page is drawn, the redirect could replace the new address. We have not seen this happen.
- After "stay", the shell steps back. If the shell's own `useBlocker` refuses that step, the address bar keeps the refused path until the next move.
- A shell that uses a memory router itself has no address bar to read. If it refuses a move, the remote is not told and stays on that screen. If its path is `/`, the first move of the remote can go back and forward once.
