---
title: Run an app in an iframe
description: Show an app you do not trust in a sandboxed iframe that talks to the host over the same typed channel.
---

# Run an app in an iframe

An app you do not trust (another team, another site) runs in an `<iframe>` with a sandbox and talks to the host over the same typed [channel](./ipc). The host lists it with `ForeignFrame.remote` from `@venizia/ardor/frame`. The framed page calls `ForeignFrame.connect` from `@venizia/ardor/remote`.

## The smallest pair

The host lists the page:

```ts
import { ForeignFrame } from '@venizia/ardor/frame';

export const remotes = () => {
  return [
    ForeignFrame.remote({ name: 'notes', url: 'https://notes.example/app', contractVersion: '1' }),
  ];
};
```

The framed page connects once:

```tsx
import { ForeignFrame } from '@venizia/ardor/remote';
import { IPCChannelProvider } from '@venizia/ardor/remote/react';

const channel = await ForeignFrame.connect({ contractVersion: '1' });

export const App = () => {
  return (
    <IPCChannelProvider channel={channel}>
      <main>Notes</main>
    </IPCChannelProvider>
  );
};
```

Show it with a `ForeignOutlet` as for any [remote](./host#show-a-remote). The page must be on another origin than the host: a `url` on the host's own origin is refused, because a page on it escapes the sandbox. A frame that does not connect in time rejects with `504 foreign.frame_unreachable`, and a page that is not in a frame with `503 foreign.frame_unreachable`; the outlet shows its fallback.

## Options of ForeignFrame.remote

| Option | Meaning |
|---|---|
| `name`, `contractVersion`, `timeout`, `leaveTimeout`, `rateLimit` | As for any [list entry](./host#list-the-remotes). |
| `url` | The framed page: `http:` or `https:`, on another origin than the host. |
| `connectTimeout` | How long the frame has to connect. Default 30 seconds. Zero or less throws. |
| `iframe` | Attributes of the `<iframe>`, see below. |
| `history` | How the frame's routes reach the host's address bar, see below. |
| `sandbox` | Permissions beyond the base, from `ForeignFrameSandboxes`, see below. |
| `isFullyIsolated` | `true` gives the page no origin, see [A page with no origin](#a-page-with-no-origin). Default `false`. |
| `heartbeat` | Notices a frame that stops answering, see [A frame that stops answering](#a-frame-that-stops-answering). Off by default. |

The `rateLimit` default is 100 calls and events in each second; a call over it is answered `429 ipc.rate_limited` and an event over it is dropped. The limit is per channel, so one frame never slows another. Set it for every channel on `IPCComponent`, for one remote on its entry, and for one command on its contract entry; the narrowest wins. The `timeout` of the entry sets the host's calls to the frame; the page's own calls use `timeout` of `ForeignFrame.connect`.

### iframe attributes

`iframe` takes `allow`, `className`, `id`, `loading`, `title`, `referrerPolicy` and `style`. A value given here wins over ARDOR's: `title` defaults to the remote's name, `referrerPolicy` to `no-referrer`, and `style` is merged over `border:0;width:100%;height:100%`, so `{ height: '600px' }` keeps the border and the width. `src` and `sandbox` have their own options.

With `loading: 'lazy'`, a frame below the visible part stays unloaded and sends no connect. The connect timer starts when `src` is set, so it ends in `504 foreign.frame_unreachable` after `connectTimeout`. Raise `connectTimeout` or leave `loading` out.

### history

`{ use: false }` leaves the host's address bar alone: no route is written and no `NAVIGATE` is sent, while `RESIZE` and `ERROR` still work. `{ use: true, pushInterval }` sets how long a route waits before it adds an entry instead of replacing the last. Default 500 milliseconds; 0 makes every route add one. A negative or non-finite value throws.

### sandbox

The frame always gets `allow-scripts allow-forms allow-same-origin` (its own origin, never the host's) and `referrerpolicy="no-referrer"`. `sandbox` adds from `ForeignFrameSandboxes`: `POPUPS`, `POPUPS_TO_ESCAPE_SANDBOX`, `DOWNLOADS`, `MODALS`, `POINTER_LOCK`, `PRESENTATION`, `ORIENTATION_LOCK` and `STORAGE_ACCESS_BY_USER_ACTIVATION`. The last needs the page's own origin, so it does nothing with `isFullyIsolated`.

A login or payment page that the frame opens in a new tab inherits the sandbox, so it cannot sign in. Add `POPUPS` and `POPUPS_TO_ESCAPE_SANDBOX` for a page you trust with that: the new tab then runs without the sandbox. Top navigation has no constant and is never allowed: a frame that moves the host's window undoes the sandbox, so such a value is dropped.

## What the host trusts

- The host accepts the first message from the frame's own origin and window only, then hands it one `MessagePort`. Every call after that runs on the port.
- The host's `IPCServer` checks calls from the frame (schemas, `authorize`, timeout) as for a federated remote. The page checks the commands it serves. Nobody checks what a frame answers to a host call: check a result before you use it.
- A frame that reloads connects again and replaces the old port. Call `connect` once in a page.
- The frame shares no cookies or storage with the host. Ask the host for a token with a command.
- Servers decide who may frame whom. The host's `Content-Security-Policy` `frame-src` lists the frame's origin, and the frame's `frame-ancestors` lists the host. The page does not know the host's origin, so its `frame-ancestors` header is what keeps other sites from framing it.
- Put an untrusted app on another site than the host. A frame on the same site shares the host's process, so a busy loop in it can freeze the host.

## The framed page

```ts
import { ForeignFrame, IPCContract } from '@venizia/ardor/remote';
import { DurationUnits } from '@venizia/ignis-helpers/common';

const InventoryContract = IPCContract.define({
  contract: { version: '1', commands: {}, events: {} },
});

declare const form: { isDirty: boolean };

const channel = await ForeignFrame.connect({
  contractVersion: InventoryContract.version,
  canLeave: () => !form.isDirty,
  connectTimeout: { value: 60, unit: DurationUnits.SECOND },
});
```

| Option of `ForeignFrame.connect` | Meaning |
|---|---|
| `contractVersion` | The version this page was built for. Pass `MyContract.version`. |
| `canLeave` | Answers the host's [leave check](./ipc#ask-before-the-user-leaves). Without it the page may be left. |
| `connectTimeout` | How long the host has to answer the handshake. Default 30 seconds. |
| `timeout` | The default timeout of the page's calls. Default 10 seconds. |
| `rateLimit` | The most calls and events the host may send. Default 100 a second. |
| `onError` | Gets errors that have no caller to answer. Without it ARDOR logs them. |

A framed page that does not use React needs nothing from `@venizia/ardor/host`: `@venizia/ardor/remote` also exports `ForeignContract`, `ForeignCommands`, `IPCContract` and `IPCChannelHandle`. The package still lists React as a peer, so a package manager installs it for a Vue, Svelte or Preact page too.

## Routes and history

A framed page owns no address bar: the host does, because a frame cannot write it. They share five events, named in `ForeignEvents` and described by `ForeignContract`:

| Event | Direction | What the host does |
|---|---|---|
| `ROUTE` `{ path }` | frame to host | Writes one history entry under the remote's `basename`. |
| `NAVIGATE` `{ path }` | host to frame | Sent on Back, Forward and when the page says `READY`; the page moves to `path`. |
| `READY` `{}` | frame to host | The page listens for `NAVIGATE`; the host answers with the page of the address bar. |
| `RESIZE` `{ height }` | frame to host | Sets the height of the `<iframe>` in pixels. |
| `ERROR` `{ message }` | frame to host | Logs the message. |

For a React Router page, use a memory router in a frame and tie it to the host with `ForeignFrame.syncRoute`:

```tsx
import { ForeignFrame } from '@venizia/ardor/remote';
import { createBrowserRouter, createMemoryRouter } from 'react-router-dom';

const routes = [{ path: '/', element: <h1>Home</h1> }];
const router = ForeignFrame.isFramed() ? createMemoryRouter(routes) : createBrowserRouter(routes);

if (ForeignFrame.isFramed()) {
  const channel = await ForeignFrame.connect({ contractVersion: '1' });

  ForeignFrame.syncRoute({ channel, router });
}
```

`syncRoute({ channel, router })` sends `ROUTE` for each new route, moves the router on `NAVIGATE`, sends `READY` and answers the stop function. `router` is any object with `state.location.pathname`, `subscribe` and `navigate`. `ForeignFrame.isFramed()` is `true` inside any frame, not only an ARDOR host's. A page that listens for `NAVIGATE` by hand must send `READY` itself once it listens. When it does, a deep link or a reload opens the page the address bar shows.

Rules the host applies:

- A link of the host inside the base path (`<Link to="/notes/7">`) reaches an open frame in a browser with the Navigation API. A browser without it follows Back and Forward only.
- A path from a frame is never trusted. It must start with one `/` and have no query, fragment, control character, backslash, or `.` and `..` segment (also percent-encoded), and at most 2048 characters. Any other path is dropped.
- The host writes at most once in each animation frame, and the last path wins. A route sooner than `pushInterval` replaces the last entry, so a page cannot fill the Back button.
- `RESIZE` takes any finite height above zero. Cap an untrusted page with `iframe: { style: { maxHeight: '2000px' } }`.
- When the browser refuses a write with a `SecurityError`, the host keeps the path and tries again a second later. Nothing is thrown to the frame.

### The ARDOR shell in a frame

`ArdorApplication` is the react-admin shell. react-admin 5 has no `history` prop: it makes its own router only when it finds none above it. So the page makes the memory router itself, puts the shell inside it, and gives the same router to `syncRoute`. Start the application before the shell renders. It needs the REST and i18n options bound, as in [`admin-application.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-remote/src/admin-application.ts) and [`admin-configuration.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-remote/src/admin-configuration.ts):

```tsx
import 'reflect-metadata';

import { ArdorApplication } from '@venizia/ardor';
import { ForeignFrame } from '@venizia/ardor/remote';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';

const application = new Application();

await application.start();

const channel = await ForeignFrame.connect({ contractVersion: '1' });

const router = createMemoryRouter([
  {
    path: '*',
    element: (
      <ArdorApplication
        container={application}
        suspense={<p>Loading</p>}
        resources={[{ name: 'orders', list: () => <h1>Orders</h1> }]}
      />
    ),
  },
]);

ForeignFrame.syncRoute({ channel, router });

// Render it with `createRoot(root).render(page)`: the checker of these snippets has no types for `react-dom`.
export const page = <RouterProvider router={router} />;
```
```

The example has no sign-in: the page trusts the host that framed it, and the framework does not hand the host's user to the shell's auth provider. The page has no cookies or storage shared with the host, so it asks the host for a token with a command of its own.

### Vue and Next.js

- **Vue.** `vue-router` names its parts differently. `examples/foreign-vue-remote/src/framed.ts` wraps it in a small object with `state`, `subscribe` (from `afterEach`, skipping a failed navigation) and `navigate`, and passes that as `router`.
- **Next.js.** The App Router writes the address bar with `pushState`, which would add entries to the host's history. `examples/foreign-next-app/app/frame-history.ts` makes `pushState` replace the entry inside a frame, and `frame-router.ts` gives `syncRoute` the router object the App Router lacks. React runs an effect twice in development: connect once for the page, because a second `connect` makes the host close the first channel.

## A frame that stops answering

A framed page that crashed, hangs, or moved to a page that never calls `connect` stays on screen, and each call to it waits for its timeout. The heartbeat finds such a frame. It is off by default; turn it on for the app or for one frame:

```ts
import { ForeignFrame } from '@venizia/ardor/frame';
import { DurationUnits } from '@venizia/ignis-helpers/common';

// For every frame of the app, in `bindContext` of the host application:
// this.component(ForeignComponent, { options: { remotes, heartbeat: { use: true } } });

// For one frame. Its entry beats the app, so `{ use: false }` switches one frame off.
export const ledger = ForeignFrame.remote({
  name: 'ledger',
  url: 'https://ledger.example/app',
  heartbeat: { use: true, interval: { unit: DurationUnits.SECOND, value: 10 } },
});

```

The host sends a `PING` over the frame's port when the frame connects (not while the tab is hidden), then one every `interval` (30 seconds by default). The page answers each with a `PONG` by itself: you write no code, and only the page answers. After `timeout` without a `PONG` (three intervals by default, so 90 seconds), the frame is lost: the host closes the channel with `PING_TIMEOUT`, so each waiting call gets `503 ipc.channel_closed`, removes the `<iframe>`, and the outlet shows its error view with `504 foreign.frame_unreachable`, calls `onError` once, and mounts the page again when `retry` is called. A frame that reloads with another contract version after it connected, or whose channel cannot be handed to the reloaded page, is lost the same way, with close reason `TARGET_CLOSED`, whether the heartbeat is on or off.

| Rule | What it means |
|---|---|
| `interval`, `timeout` | `IDuration`s. A bad value throws `foreign.option_invalid` when the app starts or the remote is listed. |
| `timeout` below `interval` | Throws `foreign.option_invalid` too. |
| Two unanswered pings | A frame closes only after two. Any `PONG` resets the count. |
| `timeout` equal to `interval` | A frame dead from the start closes one interval later. |
| Hidden tab | No ping is sent while the tab is hidden. |
| The host closes the channel | The heartbeat stops with it: no more pings, no error view. |
| Rate limit | `PING` and `PONG` never count against it. |
| The entry | A frame's own `heartbeat` beats the app's, `{ use: false }` included. |

A `PONG` proves that the page's port is open and its main thread is not blocked, not that the app works: a blank page still answers. A page that calls `channel.close()` stops answering, so with the heartbeat on the host sees silence. Leave the heartbeat off for a frame that opens `alert` or `confirm`, blocks for long, or runs under a debugger: it cannot answer meanwhile. A federated remote shares the host's page and has no heartbeat.

## A page with no origin

Set `isFullyIsolated: true` for content you do not trust at all. The sandbox is then `allow-scripts allow-forms`, and the page has an opaque origin:

- The page connects and answers commands. Reading `localStorage` throws `SecurityError`, and `history.pushState` with another path on the same URL still works, so a normal router keeps working. `examples/foreign-vue-remote/sealed.html` is such a page.
- Its messages carry the origin `null`. The host accepts `null` only from this frame's own window, and posts to `'*'`, because a page without an origin cannot be addressed. The host cannot check the page's address.
- A login inside the page does not work: it has no cookies and no storage.
- Its module scripts, fonts and other fetches need CORS (`Access-Control-Allow-Origin`), because the origin is `null`. Answer with `*`, since `null` cannot be named.
- Do not give such a page a privileged command. The host knows only that the message came from the frame's window; `authorize.remotes` still names the remote, so list it only for commands that are safe for an untrusted page.
- The host's `frame-src` must still list the frame's URL, and a `url` on the host's own origin is still refused: with `POPUPS_TO_ESCAPE_SANDBOX` a popup would get the host's whole origin.
