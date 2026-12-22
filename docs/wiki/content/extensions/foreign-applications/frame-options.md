---
title: Frame options
description: Look up the settings of a frame - its size, its permissions, its history, and how to notice that it stopped.
---

# Frame options

The settings of a [frame](./frames). The defaults are safe, so come here when you need something specific:

| I want to | Go to |
|---|---|
| Set the height, or load the frame later | [iframe](#iframe) |
| Allow popups, downloads or a sign-in window | [sandbox](#sandbox) |
| Keep the frame out of the address bar | [history](#history) |
| Notice a frame that crashed or hangs | [Heartbeat](#heartbeat) |
| Lock in a page I do not trust at all | [A page with no origin](#a-page-with-no-origin) |

## In the shell: ForeignFrame.remote

| Option | Default | What it does |
|---|---|---|
| `name` | required | The name in the [list](./host#list-the-remotes). |
| `url` | required | The page: `http:` or `https:`, on another origin than the shell. |
| `contractVersion` | none | Opens the page only if it states this version. |
| `connectTimeout` | 30 seconds | How long the page has to call `connect`. |
| `timeout` | 10 seconds | How long the shell's calls wait for an answer. |
| `leaveTimeout` | 3 seconds | How long the page has to answer the leave check. |
| `rateLimit` | 100 a second | How much the page may send: `{ use: false }` or `{ use: true, limit, window }`. |
| `iframe` | see below | Attributes of the `<iframe>`. |
| `history` | on | Whether the page's routes reach the address bar. |
| `sandbox` | none | Extra permissions. |
| `isFullyIsolated` | `false` | Takes away the page's own origin. |
| `heartbeat` | off | Notices a page that stopped answering. |

A time is an `IDuration`, such as `{ value: 30, unit: DurationUnits.SECOND }`.

**Over the rate limit?** A call gets `429 ipc.rate_limited` and an event is dropped. Each frame has its own count, so one cannot slow down another. You can set the limit for all (`IPCComponent`), for one remote (its entry) or for one command (its contract). The closest one wins.

**A wrong value** is found at one of two moments:

- `ForeignFrame.remote` checks `connectTimeout`, `history.pushInterval`, the heartbeat times and `url` when you call it.
- It only passes on `timeout`, `leaveTimeout` and `rateLimit`. They are checked when the list is read.

Inside the list function, both reach you as `502 foreign.list_unreadable`. The reason is in `cause` for the first group, and in the `message` for the second. Outside the list function, `ForeignFrame.remote` throws at once: `foreign.option_invalid` for a wrong time, `foreign.list_unreadable` for a wrong `url`.

### iframe

| Attribute | Default |
|---|---|
| `title` | The remote's name |
| `style` | No border, full width, full height. Yours is added on top, so `{ height: '600px' }` keeps the rest |
| `referrerPolicy` | `no-referrer` |
| `allow`, `className`, `id`, `loading` | none |

With `loading: 'lazy'` the browser waits until the frame scrolls into view, but the connect clock is already running. The frame can then fail with `504` before anyone saw it. Raise `connectTimeout`, or leave `loading` out.

### history

- `{ use: false }`: the shell's address bar stays as it is. It does not write the frame's routes, and does not pass Back and Forward on to the frame.
- `{ use: true, pushInterval }`: a route that comes sooner than this after the last one replaces it, and does not add a step to Back. Default 500 milliseconds; `0` adds a step for every route.

### sandbox

A frame can run scripts, use forms and keep its **own** origin. Everything else is off. Switch on what the page needs, with the names in `ForeignFrameSandboxes`:

| Value | Allows |
|---|---|
| `POPUPS` | Opening a new window or tab |
| `POPUPS_TO_ESCAPE_SANDBOX` | That new window runs without these limits |
| `DOWNLOADS` | Downloading files |
| `MODALS` | `alert`, `confirm` and `print` |
| `POINTER_LOCK`, `PRESENTATION`, `ORIENTATION_LOCK` | What their names say |
| `STORAGE_ACCESS_BY_USER_ACTIVATION` | Asking for its own cookies after a click. No effect with `isFullyIsolated` |

**Sign-in or payment in a new tab** needs both `POPUPS` and `POPUPS_TO_ESCAPE_SANDBOX`. Give them only to a page you trust with that.

A frame can never move the shell's own window. There is no value for it, and `allow-top-navigation` is removed if you write it by hand.

## In the page: ForeignFrame.connect

| Option | Default | What it does |
|---|---|---|
| `contract` | none | What the page offers. The shell reads it before the page is shown. |
| `canLeave` | none | Answers the [leave check](./leave-check). |
| `connectTimeout` | 30 seconds | How long to wait for the shell. |
| `timeout` | 10 seconds | How long the page's own calls wait. |
| `rateLimit` | 100 a second | How much the shell may send. |
| `onError` | logged | Gets the errors that have no caller. |
| `tunnel` | none | Accepts [tunnels](./tunnels). Needs `contract`, and `canFrameTunnel: true` in the shell. |

## Heartbeat

A page in a frame can crash or hang. It stays on the screen, but nothing in it works, and every call waits until its time is up.

The heartbeat notices. Every 30 seconds the shell asks "are you there?" and the page answers by itself; you write no code in the page. After three questions without an answer the shell gives up, removes the frame and shows your error view with `retry`.

It is off by default. Turn it on for all frames with `heartbeat: { use: true }` in the options of `ForeignComponent`, or for one frame in its entry:

```ts
import { ForeignFrame } from '@venizia/ardor/frame';
import { DurationUnits } from '@venizia/ignis-helpers/common';

export const ledger = ForeignFrame.remote({
  name: 'ledger',
  url: 'https://ledger.example/app',
  heartbeat: { use: true, interval: { unit: DurationUnits.SECOND, value: 10 } },
});
```

The entry wins, so `{ use: false }` there turns it off for one frame.

| Option | Default | What it does |
|---|---|---|
| `interval` | 30 seconds | Time between two questions |
| `timeout` | Three times `interval` | How long without an answer until the frame counts as lost. Not below `interval` |

The number of questions is `timeout` divided by `interval`, rounded up, and at least two. So with `timeout` equal to `interval`, the shell still waits for two unanswered questions, and closes the frame one interval later than `timeout`. One answer starts the count again.

**When a frame is lost:**

1. The line closes with `PING_TIMEOUT`, and waiting calls fail with `503 ipc.channel_closed`.
2. The frame is removed from the page.
3. The user sees your error view, with `504 foreign.frame_unreachable`. `onError` runs once.
4. `retry` opens the page again.

**Leave it off** for a page that opens `alert` or `confirm`, works for a long time without a pause, or is open in a debugger. Such a page cannot answer, although nothing is wrong.

Good to know:

- An answer proves that the page is not blocked, not that it works. An empty page answers too.
- The shell does not ask while the browser tab is hidden. The questions do not count for the rate limit.
- If the page calls `channel.close()`, it stops answering and counts as lost.
- A wrong value in `ForeignComponent` throws `foreign.option_invalid` when the app starts.
- A normal remote has no heartbeat: it runs in the shell's own page, so if it hangs, the shell hangs too.

A frame is also lost, with the heartbeat on or off, when it reloads and comes back with another contract version (`409 foreign.contract_mismatch`), or when the shell cannot give it a new line (`502 foreign.frame_unreachable`).

## A page with no origin

Every page normally has an origin, its address of birth: its cookies and storage belong to it. With `isFullyIsolated: true` the browser takes that away. The page becomes a stranger to everyone, even to its own server.

Use it for content you do not trust at all.

| Still works | Does not work |
|---|---|
| Scripts and forms | Cookies and `localStorage` (reading it throws) |
| Calls to and from the shell | Signing in inside the page |
| A normal router | Loading its own modules and fonts, unless its server allows it |

What to prepare:

- **The page's server** must answer with `Access-Control-Allow-Origin: *`. The browser now treats the page's own files as foreign.
- **Your grants.** The shell cannot check which address the page came from, only that the message came from this frame. Grant only scopes that are safe for a stranger, and leave tunnels off.
- **Your `frame-src`** must still list the page. An address on the shell's own origin is still refused.

A working example is `sealed.html` of `foreign-vue-remote`. Tested in Chrome and Firefox, not in WebKit.
