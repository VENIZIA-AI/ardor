---
title: Frame options
description: The options of ForeignFrame.remote and ForeignFrame.connect, the sandbox, the heartbeat and pages with no origin.
---

# Frame options

The host lists a frame with `ForeignFrame.remote`. The framed page connects with `ForeignFrame.connect`. The guide to both is [Run an app in an iframe](./frames).

## Options of ForeignFrame.remote

| Option | Default | Meaning |
|---|---|---|
| `name` | required | As for any [list entry](./host#list-the-remotes). |
| `contractVersion` | none | As for any list entry. |
| `timeout` | 10 seconds | The wait for the host's calls to the frame. Does not change `connectTimeout`. |
| `leaveTimeout` | 3 seconds | The wait for the leave check. |
| `rateLimit` | 100 a second | `{ use: false }` or `{ use: true, limit, window }`. |
| `url` | required | The framed page: `http:` or `https:`, on another origin than the host. |
| `connectTimeout` | 30 seconds | An `IDuration`: how long the frame has to connect. Zero or less throws `foreign.option_invalid`. |
| `iframe` | see below | Attributes of the `<iframe>`. |
| `history` | on | How the frame's routes reach the host's address bar. |
| `sandbox` | none | Permissions beyond the base. |
| `isFullyIsolated` | `false` | `true` gives the page no origin, see [A page with no origin](#a-page-with-no-origin). |
| `heartbeat` | off | Notices a frame that stops answering, see [Heartbeat](#heartbeat). |

An `IDuration` is `{ value, unit }`, such as `{ value: 30, unit: DurationUnits.SECOND }`. Limits are in the [reference](./reference#defaults).

A call over the `rateLimit` is answered `429 ipc.rate_limited`, and an event over it is dropped. The limit is per channel, so one frame never slows another. Set it for every channel on `IPCComponent`, for one remote on its entry, and for one command on its contract entry. The narrowest wins.

A bad option fails in one of two places:

- `ForeignFrame.remote` throws `foreign.option_invalid` for a bad `connectTimeout`, `pushInterval` or `heartbeat`. Inside `remotes()` the host wraps it as `502 foreign.list_unreadable`, with the first error in `cause`, see [Errors](./host#errors).
- The host checks a bad `timeout`, `leaveTimeout` or `rateLimit` when it reads the list, and gives `502 foreign.list_unreadable` with the reason in its `message`.

### iframe

| Attribute | Default |
|---|---|
| `allow`, `className`, `id`, `loading` | none |
| `title` | The remote's name |
| `referrerPolicy` | `no-referrer` |
| `style` | `border:0;width:100%;height:100%`, with your value merged over it |

`{ height: '600px' }` keeps the border and the width. `src` and `sandbox` have their own options. With `loading: 'lazy'`, a frame below the visible part stays unloaded and sends no connect. The connect timer starts when `src` is set, so it ends in `504 foreign.frame_unreachable` after `connectTimeout`. Raise `connectTimeout` or leave `loading` out.

### history

- `{ use: false }` leaves the host's address bar alone. No route is written and no `NAVIGATE` is sent. `RESIZE` and `ERROR` still work.
- `{ use: true, pushInterval }` sets how long a route waits before it adds an entry instead of replacing the last. Default 500 milliseconds. 0 makes every route add one. A negative or non-finite value throws.

### sandbox

The frame always has `allow-scripts allow-forms allow-same-origin` (its own origin, never the host's) and `referrerpolicy="no-referrer"`. `sandbox` adds values from `ForeignFrameSandboxes`:

- `POPUPS`, `POPUPS_TO_ESCAPE_SANDBOX`
- `DOWNLOADS`, `MODALS`
- `POINTER_LOCK`, `PRESENTATION`, `ORIENTATION_LOCK`
- `STORAGE_ACCESS_BY_USER_ACTIVATION`, which needs the page's own origin and does nothing with `isFullyIsolated`

A login or payment page that the frame opens in a new tab inherits the sandbox, so it cannot sign in. Add `POPUPS` and `POPUPS_TO_ESCAPE_SANDBOX` for a page you trust with that. The new tab then runs without the sandbox. Top navigation has no constant and is never allowed, because a frame that moves the host's window undoes the sandbox. `allow-top-navigation` and `allow-top-navigation-by-user-activation` are dropped.

## Options of ForeignFrame.connect

| Option | Default | Meaning |
|---|---|---|
| `contract` | none | The page's `IIPCContract`: sent in the connect handshake so the host reads it before render and compares `contract.version` with its list entry. |
| `canLeave` | none | Returns whether the user may leave, see [the leave check](./leave-check). |
| `connectTimeout` | 30 seconds | An `IDuration`: how long the host has to answer the handshake. Zero or less throws. |
| `timeout` | 10 seconds | The wait for the page's own calls. |
| `rateLimit` | 100 a second | The most calls and events the host may send. |
| `onError` | logged | Gets errors that have no caller to reply to. |
| `tunnel` | none | `ForeignTunnel.serve({ accept, onOpen })` from `@venizia/ardor/remote/tunnel`; needs `contract` and `canFrameTunnel: true` on the shell. |

## Heartbeat

A framed page that crashed, hangs, or moved to a page that never calls `connect` stays on screen, and each call to it waits for its timeout. The heartbeat finds such a frame. It is off by default. Turn it on for every frame of the app with `heartbeat: { use: true }` in the options of `ForeignComponent`, or for one frame on its entry. The entry overrides the app, so `{ use: false }` switches one frame off:

```ts
import { ForeignFrame } from '@venizia/ardor/frame';
import { DurationUnits } from '@venizia/ignis-helpers/common';

export const ledger = ForeignFrame.remote({
  name: 'ledger',
  url: 'https://ledger.example/app',
  heartbeat: { use: true, interval: { unit: DurationUnits.SECOND, value: 10 } },
});
```

The host sends a `PING` over the frame's port when the frame connects, then one every `interval`. It sends none while the tab is hidden. The page replies with a `PONG` by itself, so you write no code. Only the page replies. A `PING` that a page sends to the host gets no reply.

| Option | Default | Meaning |
|---|---|---|
| `interval` | 30 seconds | An `IDuration` between pings. |
| `timeout` | 90 seconds (three intervals) | An `IDuration` without a `PONG` before the frame is lost. |

A bad value in the app's heartbeat throws `foreign.option_invalid` when the app starts, and so does a `timeout` below the `interval`. A bad value in a frame's own heartbeat throws from `ForeignFrame.remote`. Inside `remotes()` the same fault reaches the host as `502 foreign.list_unreadable`, with the reason in `cause`.

A frame is lost after `max(2, ceil(timeout / interval))` pings in a row go unanswered, so with the defaults after three. Any `PONG` resets the count. With `timeout` equal to `interval` the limit is two pings, so a frame dead from the start closes after two intervals.

When a frame is lost:

1. The host closes the channel with `PING_TIMEOUT`. Each waiting call rejects with `503 ipc.channel_closed`.
2. The host removes the `<iframe>`.
3. The outlet shows its error view with `504 foreign.frame_unreachable`, and `onError` runs once.
4. A call to `retry` mounts the page again.

A frame that reloads with another contract version after it connected, or whose channel cannot be handed to the reloaded page, is lost the same way. The close reason is `TARGET_CLOSED` and the error is `409 foreign.contract_mismatch` or `502 foreign.frame_unreachable`. This happens with the heartbeat on or off.

- A frame's own `heartbeat` overrides the app's, `{ use: false }` included.
- Closing the channel from the host stops the heartbeat with it: no more pings, no error view.
- `PING` and `PONG` never count against the rate limit.
- A `PONG` proves that the page's port is open and its main thread is not blocked, not that the app works. A blank page still answers.
- A page that calls `channel.close()` stops answering, so with the heartbeat on the host sees silence.
- Leave the heartbeat off for a frame that opens `alert` or `confirm`, blocks for long, or runs under a debugger. It cannot answer meanwhile.
- A federated remote and a module of the host's own build share the host's page and have no heartbeat.

## A page with no origin

Set `isFullyIsolated: true` for content you do not trust at all. The sandbox is then `allow-scripts allow-forms`, and the page has an opaque origin.

- The page connects and answers commands. Reading `localStorage` throws `SecurityError`. `history.pushState` with another path on the same URL still works, so a normal router keeps working. `sealed.html` of `foreign-vue-remote` is such a page.
- Its messages carry the origin `null`. The host accepts `null` only from this frame's own window, and posts to `'*'` because a page without an origin cannot be addressed. The host cannot check the page's address.
- A login inside the page does not work. It has no cookies and no storage.
- Its module scripts, fonts and other fetches need CORS (`Access-Control-Allow-Origin`), because the origin is `null`. Answer with `*` rather than echoing `null`.
- Do not give such a page a privileged command. The host knows only that the message came from the frame's window. The shell grants a frame the scopes its provider answers for the frame's list name: grant a frame only scopes of commands that are safe for an untrusted page. A frame's handshake contract is parsed with `IPCDescription.parse` and capped at 1 MiB by default (`describe.maxSize`), and the frame reads only the shell via `foreign.describe` unless the host sets `describe: { use: true, canFrameSeeRemotes: true }`.
- Tunnels are off by default for frames (`403 ipc.command_forbidden` before any target lookup); enable `canFrameTunnel: true` only for frames you trust to talk to other remotes.
- The host's `frame-src` must still list the frame's URL. A `url` on the host's own origin is still refused, because with `POPUPS_TO_ESCAPE_SANDBOX` a popup would get the host's whole origin.

Tested in Chrome and Firefox, not in WebKit.
