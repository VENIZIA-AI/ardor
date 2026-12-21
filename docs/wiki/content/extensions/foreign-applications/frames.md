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

Show it with a `ForeignOutlet` as for any [remote](./host#show-a-remote). The page must be on another origin than the host. A `url` on the host's own origin is refused, because a page on it escapes the sandbox.

- If the frame does not connect in time, the load rejects with `504 foreign.frame_unreachable` and the outlet shows its fallback.
- If a page calls `ForeignFrame.connect` outside an `<iframe>`, it rejects with `503 foreign.frame_unreachable`.
- If the host cannot hand the channel to the page, the load rejects with `502 foreign.frame_unreachable`.

The options of the host's entry and of the page are in [Frame options](./frame-options).

## What the host trusts

- The host accepts the first message from the frame's own origin and window only, then hands it one `MessagePort`. Every call after that runs on the port.
- The host's `IPCServer` checks calls from the frame (schemas, `scope`, timeout) as for a federated remote. The page checks the commands it serves.
- Nobody checks what a frame returns to a host call. Check a result before you use it.
- A frame's handshake contract is treated as untrusted: parsed with `IPCDescription.parse`, capped at 1 MiB of JSON text by default (`describe.maxSize`), and rebuilt from known fields only (wrong shape or size fails the mount with `422 ipc.invalid`). When a frame asks the host's `foreign.describe`, it sees every shell command with its `scope` (no other remotes) unless the server sets `describe: { use: true, canFrameSeeRemotes: true }`. Frame contract reading is tested with a relay provider and `ForeignFrame.connect({ contract })` unit tests; there is no end-to-end test in a real iframe yet.
- Tunnels from or to a frame are off by default (`403 ipc.command_forbidden` before any target lookup, so a frame cannot probe mounted remotes). With `IPCTunnels.with({ canFrameTunnel: true })` on the shell, a framed page opens tunnels with `ForeignTunnel.open` and takes them with `ForeignFrame.connect({ contract, tunnel: ForeignTunnel.serve(...) })`, see [Tunnels](./ipc#tunnels).
- A frame that reloads connects again and replaces the old port. Call `connect` once in a page.
- The frame shares no cookies or storage with the host. Ask the host for a token with a command.
- Servers decide who may frame whom. The host's `Content-Security-Policy` `frame-src` lists the frame's origin, and the frame's `frame-ancestors` lists the host. The page does not know the host's origin, so its `frame-ancestors` header is what keeps other sites from framing it.
- Put an untrusted app on a different site from the host, not just a different subdomain. A frame on the same site can share the host's process, so a busy loop in it can freeze the host.

## The framed page

`ForeignFrame.connect` returns the channel. Pass `contract` so the connect handshake carries it to the host before render (version comes from `contract.version`), and answer the host's [leave check](./leave-check) with `canLeave`:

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

A framed page that does not use React needs nothing from `@venizia/ardor/host`. `@venizia/ardor/remote` also exports `ForeignContract`, `ForeignCommands`, `ForeignEvents`, `IPCContract`, `IPCChannelHandle`, `IPCScopeModes`, `IIPCScope`, `IIPCContractDescription`, `IIPCCommandDescription`, `IIPCEventDescription`, and `TIPCJSONSchema`. The package still lists React as a peer, so a package manager installs it for a Vue, Svelte or Preact page too.

In a React page in development, an effect runs twice. Call `connect` once per page, because a second call makes the host close the first channel.

## Routes and history

A framed page owns no address bar. The host does, because a frame cannot write it. They share five events, named in `ForeignEvents` and described by `ForeignContract` (both exported from `@venizia/ardor/host` and `@venizia/ardor/remote`):

| Event | Direction | What the host does |
|---|---|---|
| `ROUTE` `{ path }` | frame to host | Writes one history entry under the remote's `basePath`. |
| `NAVIGATE` `{ path }` | host to frame | Sent on Back, Forward and when the page says `READY`. The page moves to `path`. |
| `READY` `{}` | frame to host | The page listens for `NAVIGATE`. The host replies with the page of the address bar. |
| `RESIZE` `{ height }` | frame to host | Sets the height of the `<iframe>` in pixels. |
| `ERROR` `{ message }` | frame to host | Logs the message. |

For a React Router page, use a memory router in a frame and tie it to the host with `ForeignFrame.syncRoute`:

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

`syncRoute({ channel, router })` sends `ROUTE` for each new route, moves the router on `NAVIGATE`, sends `READY` and returns the function that stops it. `router` is any object with `state.location.pathname`, `subscribe` and `navigate`. `ForeignFrame.isFramed()` is `true` inside any frame, not only an ARDOR host's.

A page that listens for `NAVIGATE` by hand must send `READY` itself once it listens. Then a deep link or a reload opens the page the address bar shows.

Rules the host applies:

- A link of the host inside the base path (`<Link to="/notes/7">`) or a `pushState` call there reaches an open frame in a browser with the Navigation API (Chrome and Firefox; not tested in WebKit). Other browsers follow Back and Forward only.
- A path from a frame is never trusted. It must start with one `/` and have no query, fragment, control character, backslash, or `.` or `..` segment (also percent-encoded). It has at most 2048 characters. Any other path is dropped.
- The host writes at most once in each animation frame, and the last path wins. A route sooner than `pushInterval` replaces the last entry, so a page cannot fill the Back button.
- `RESIZE` takes any finite height above zero. Cap an untrusted page with `iframe: { style: { maxHeight: '2000px' } }`.
- When the browser refuses a write with a `SecurityError`, the host keeps the path and tries again a second later. Nothing is thrown to the frame.

## The ARDOR shell in a frame

`ArdorApplication` is the react-admin shell. react-admin 5 has no `history` prop and makes its own router only when none exists above it. Create the memory router yourself, put the shell inside it, and give the same router to `syncRoute`.

Start the application before the shell renders. It needs the REST and i18n options bound, as in [`admin-application.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-remote/src/admin-application.ts) and [`admin-configuration.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-remote/src/admin-configuration.ts):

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

The example has no sign-in. The framework does not hand the host's user to the shell's auth provider, and the page shares no cookies with the host, so the page asks the host for a token with a command of its own.

## Vue and Next.js

- **Vue.** `vue-router` names its parts differently. [`framed.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-vue-remote/src/framed.ts) of `foreign-vue-remote` wraps it in a small object with `state`, `subscribe` (from `afterEach`, skipping a failed navigation) and `navigate`, and passes that as `router`.
- **Next.js.** The App Router writes the address bar with `pushState`, which would add entries to the host's history. [`frame-history.ts`](https://github.com/VENIZIA-AI/ardor/blob/develop/examples/foreign-next-app/app/frame-history.ts) of `foreign-next-app` makes `pushState` replace the entry inside a frame, and `frame-router.ts` gives `syncRoute` the router object the App Router lacks.
