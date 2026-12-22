---
title: Show an app you do not trust
description: Put another team's or another site's app in a frame, and still let it talk to your shell.
---

# Show an app you do not trust

A normal remote runs inside your page. It can read your cookies and tokens, like a guest who has a key to your house. That is fine for your own apps.

For an app from someone else, use a **frame**: a page inside your page, with a wall between them. Think of a visitor behind glass. You see each other and talk through an intercom, but the visitor cannot touch anything.

| | Normal remote | Frame |
|---|---|---|
| Can read the shell's page, cookies, tokens | Yes | No |
| Can be made with anything | No, it must be built as a remote | Yes, any web page |
| Talks to the shell | Over the [channel](./ipc) | Over the same channel |
| Shares the look of the shell | Easily | No, it brings its own CSS |

## Two halves

| Who | Does what | With |
|---|---|---|
| The shell | Puts the page in its list | `ForeignFrame.remote` |
| The framed page | Picks up the intercom | `ForeignFrame.connect` |

If the page never calls `connect`, the shell waits 30 seconds, then shows its error view.

In the shell:

```ts
import { ForeignFrame } from '@venizia/ardor/frame';

export const remotes = () => {
  return [
    ForeignFrame.remote({ name: 'notes', url: 'https://notes.example/app', contractVersion: '1' }),
  ];
};
```

In the framed page:

```tsx
import { ForeignFrame, IPCContract } from '@venizia/ardor/remote';
import { IPCChannelProvider } from '@venizia/ardor/remote/react';

const InventoryContract = IPCContract.define({
  contract: { version: '1', description: 'The inventory app.', commands: {}, events: {} },
});

const channel = await ForeignFrame.connect({ contract: InventoryContract });

export const App = () => {
  return (
    <IPCChannelProvider channel={channel}>
      <main>Notes</main>
    </IPCChannelProvider>
  );
};
```

Then show it with a `ForeignOutlet`, like [any remote](./host#show-a-remote).

The page must be on another origin than the shell, such as `https://notes.example`. ARDOR refuses an address on the shell's own origin, because such a page could climb over the wall.

> [!IMPORTANT]
> Put an app you do not trust on a different **site**, not only on another subdomain. Pages of one site can share a browser process, so a page that hangs could freeze your shell too.

## The framed page

```ts
import { ForeignFrame, IPCContract } from '@venizia/ardor/remote';
import { DurationUnits } from '@venizia/ignis-helpers/common';

const InventoryContract = IPCContract.define({
  contract: { version: '1', description: 'The inventory app.', commands: {}, events: {} },
});

declare const form: { isDirty: boolean };

export const channel = await ForeignFrame.connect({
  contract: InventoryContract,
  canLeave: () => {
    return !form.isDirty;
  },
  connectTimeout: { value: 60, unit: DurationUnits.SECOND },
});
```

- Call `connect` once per page. A second call makes the shell hang up the first line. In React, call it outside a component, because in development an effect runs twice.
- `contract` tells the shell what the page offers, before it is shown.
- `canLeave` answers the [leave check](./leave-check).
- The page does not need React. If it uses React, `IPCChannelProvider` gives the line to the [hooks](./ipc#call-the-host-from-the-remote). The package lists React as a peer dependency, so your package manager may install it either way.

The page shares no cookies with the shell. If it needs to know who the user is, let it ask the shell for a token with a command.

## Routes and history

A framed page cannot write the browser's address bar. It tells the shell where it is, and the shell writes the address. In a React Router page, one call does this:

```tsx
import { ForeignFrame, type IIPCContract } from '@venizia/ardor/remote';
import { createBrowserRouter, createMemoryRouter } from 'react-router-dom';

declare const InventoryContract: IIPCContract;

const routes = [{ path: '/', element: <h1>Home</h1> }];

const router = ForeignFrame.isFramed() ? createMemoryRouter(routes) : createBrowserRouter(routes);

if (ForeignFrame.isFramed()) {
  const channel = await ForeignFrame.connect({ contract: InventoryContract });

  ForeignFrame.syncRoute({ channel, router });
}
```

- `isFramed()` is true in any frame. So the same page also works when you open it on its own: it then uses the normal browser router.
- `syncRoute` returns the function that stops it.
- `router` can be any object with `state.location.pathname`, `subscribe` and `navigate`, so other routers fit too.

Back, Forward, a reload and a link straight to a framed screen now work. A link of the shell to a path inside the frame, such as `<Link to="/notes/7">`, works in browsers with the Navigation API (Chrome and Firefox; not tested in WebKit). In others the frame follows Back and Forward only.

### What the two sides say to each other

You need this only when you write the sync by hand:

| Event | Direction | What the host does |
|---|---|---|
| `ROUTE` `{ path }` | frame to host | Writes one history entry under the remote's `basePath`. |
| `NAVIGATE` `{ path }` | host to frame | Sent on Back and Forward, and after `READY` when the address bar is not on the remote's first page (`/`). The page moves to `path`. |
| `READY` `{}` | frame to host | The page listens for `NAVIGATE`. If the address bar is not on the remote's first page, the host replies with that page. |
| `RESIZE` `{ height }` | frame to host | Sets the height of the `<iframe>` in pixels. |
| `ERROR` `{ message }` | frame to host | Logs the message. |

A page that listens for `NAVIGATE` itself must send `READY` once it listens. Otherwise a reload always opens its first screen. The names are in `ForeignEvents`, the schemas in `ForeignContract`, both from `@venizia/ardor/host` and `@venizia/ardor/remote`.

The shell does not trust a path that comes from a frame:

- It must start with one `/`, have at most 2048 characters, and contain no query, no `#`, no `..` and no control characters. Any other path is dropped.
- Quick route changes are folded together, so a page cannot fill the Back button.
- `RESIZE` accepts any positive, finite height. To limit a page, set `iframe: { style: { maxHeight: '2000px' } }`.
- If the browser refuses to write the address, the shell tries again a second later.

## An ARDOR app in a frame

An `ArdorApplication` can be the framed page. It makes its own router only when there is none above it, so give it the memory router yourself and pass the same one to `syncRoute`:

```tsx
import 'reflect-metadata';

import { type AbstractArdorApplication, ArdorApplication } from '@venizia/ardor';
import { ForeignFrame, type IIPCContract } from '@venizia/ardor/remote';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

declare const InventoryContract: IIPCContract;

// Your own application class.
declare const Application: new () => AbstractArdorApplication;

const application = new Application();

await application.start();

const channel = await ForeignFrame.connect({ contract: InventoryContract });

const router = createMemoryRouter([
  {
    path: '*',
    element: (
      <ArdorApplication
        container={application}
        suspense={<p>Loading</p>}
        resources={[
          {
            name: 'orders',
            list: () => {
              return <h1>Orders</h1>;
            },
          },
        ]}
      />
    ),
  },
]);

ForeignFrame.syncRoute({ channel, router });

// Render it with `createRoot(root).render(page)`.
export const page = <RouterProvider router={router} />;
```

Start the application first. It needs its REST and i18n options, as in [`admin-application.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-remote/src/admin-application.ts) and [`admin-configuration.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-remote/src/admin-configuration.ts). The example has no sign-in: the shell's user is not passed on by itself.

## Vue and Next.js

- **Vue.** `vue-router` uses other names. [`framed.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-vue-remote/src/framed.ts) of `foreign-vue-remote` wraps it in an object that `syncRoute` accepts.
- **Next.js.** The App Router adds history entries by itself. [`frame-history.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-next-app/app/frame-history.ts) of `foreign-next-app` stops that inside a frame, and `frame-router.ts` gives `syncRoute` the router object that the App Router lacks.

## How strong is the wall?

What ARDOR does:

- It accepts the first message only from this frame's window and origin. After that they talk over a private line.
- It checks what the page asks: arguments, `scope`, how often, how long.
- It reads the page's contract as untrusted text, see [what the shell accepts](./ipc#what-the-shell-accepts-from-a-remote).
- It tells the page about the shell's commands only, not about the other remotes. [Tunnels](./tunnels) are off for frames. You can switch both on in the shell.

What you must do:

- **Check the answers.** Nobody checks what a frame answers to your call.
- **Grant little.** Give a frame only scopes that are safe in a stranger's hands.
- **Set two server headers.** Your shell's `Content-Security-Policy` lists the page in `frame-src`. The page's own lists your shell in `frame-ancestors`; this is what stops other sites from framing it.

For a page you do not trust at all, go one step further: [a page with no origin](./frame-options#a-page-with-no-origin).

## If the page does not appear

| Error | It usually means |
|---|---|
| `504 foreign.frame_unreachable` | The page did not call `connect` in time, or it could not be loaded |
| `503 foreign.frame_unreachable` | `connect` was called on a page that is not in a frame |
| `502 foreign.frame_unreachable` | The shell could not hand the line to the page |
| `409 foreign.contract_mismatch` | The page has another version than the list expects |

A frame that reloads connects again by itself.
