---
title: Foreign applications reference
description: Look up a default, a limit or an error code of foreign applications.
---

# Foreign applications reference

A page to look things up, not to read from top to bottom. New here? Start with the [overview](./index).

| I have | Go to |
|---|---|
| An error code | [Error codes](#error-codes) |
| A question about a default | [Defaults](#defaults) |
| Something I cannot change | [Fixed values](#fixed-values) |
| A name, and need its import path | [Exports](#grant-scope-and-tunnel-exports) |

## Defaults

You can change all of these. A time is an `IDuration` (`{ value, unit }`) above zero and at most about 24 days, the longest a browser timer can wait. Anything else is refused with `foreign.option_invalid`. Only `pushInterval` may be zero.

Two exceptions:

- The `window` of a `rateLimit` has no upper limit outside the list, and a wrong `rateLimit` there throws an error with no code.
- A wrong `timeout`, `leaveTimeout` or `rateLimit` in a list entry fails with `foreign.list_unreadable`.

| What | Default | Option | Set at |
|---|---|---|---|
| Wait for a call | 10 seconds | `timeout` | `IPCComponent`, a list entry, one `invoke`, `ForeignFrame.connect` |
| Calls and events of a channel | 100 a second | `rateLimit` | `IPCComponent`, a list entry, a contract command (the closest one wins); `ForeignFrame.connect` for the page's end |
| Wait for a frame to connect | 30 seconds | `connectTimeout` | `ForeignFrame.remote`; `ForeignFrame.connect` for the wait for the host |
| Wait for the leave check | 3 seconds | `leaveTimeout` | `ForeignComponent`, a list entry, `checkLeave({ timeout })` |
| Tries to load a remote | 1 (no retry) | `retry` | `ForeignComponent` |
| Module a federated remote exposes | `./application` | `expose` | `ForeignFederation.remote` |
| Errors without a caller | logged | `onError` | `IPCComponent`, `ForeignComponent`, `ForeignHostProvider`, `ForeignFrame.connect` |
| `<iframe>` title | The remote's name | `iframe.title` | `ForeignFrame.remote` |
| `<iframe>` referrer policy | `no-referrer` | `iframe.referrerPolicy` | `ForeignFrame.remote` |
| `<iframe>` style | `border:0;width:100%;height:100%` | `iframe.style` | `ForeignFrame.remote` |
| History sync of a frame | on, a new entry every 500 ms at most | `history` | `ForeignFrame.remote` |
| Sandbox tokens | `allow-scripts allow-forms allow-same-origin` | `sandbox` | `ForeignFrame.remote` |
| Frame without an origin | `false` (off) | `isFullyIsolated` | `ForeignFrame.remote` |
| Heartbeat of a frame | off | `heartbeat` | `ForeignComponent`, `ForeignFrame.remote` (the entry wins) |
| Heartbeat interval | 30 seconds | `heartbeat.interval` | as `heartbeat` |
| Heartbeat timeout | Three times the interval (90 seconds) | `heartbeat.timeout` | as `heartbeat` |
| Serve `foreign.describe` on host channels | `{ use: true }` (on) | `describe` | `IPCComponent`, `IPCServer` |
| Let frames read other remotes in `foreign.describe` | `false` (off) | `describe.canFrameSeeRemotes` | `IPCComponent`, `IPCServer` |
| Max size of a remote's contract at load | 1 MiB (bytes of JSON text) | `describe.maxSize` | `IPCComponent`, `IPCServer` |
| Scopes granted to a remote | none (scoped commands answer `403`) | `grants` | `IPCComponent`, `IPCServer` |
| Remote-to-remote tunnels | off | `tunnel` (`IPCTunnels.with()`) | `IPCComponent`, `IPCServer`; `ForeignApplication.from` / `fromArdor`; `ForeignFrame.connect` |
| Wait for caller's `HELLO` on a tunnel | 10 seconds | `ticketTimeout` | `IPCTunnels.with({ ticketTimeout })` |
| Let framed pages open or take tunnels | `false` (off; `403` before lookup) | `canFrameTunnel` | `IPCTunnels.with({ canFrameTunnel })` |

## Fixed values

You cannot change these. The last column says why.

| What | Value | Why |
|---|---|---|
| Length of a route a frame sends | 2048 characters | A longer route is a fault of the page; the host writes it into its address bar. |
| Sandbox tokens a frame always has | `allow-scripts allow-forms` | The page needs scripts and forms. `allow-same-origin` is added unless `isFullyIsolated` is set. |
| Wait before a refused history write is tried again | 1 second | A fixed pause keeps the host from retrying a write the browser refuses with `SecurityError`. |
| Module type of a federated remote | `module` | ARDOR loads the exposed module as an ES module. |
| Name of a remote | A lowercase letter, then lowercase letters, digits, `_` and `-`; not `host` | The name builds scope and attribute names. `host` is the shell's name (`422 ipc.invalid`). |
| Top navigation by a frame | Never allowed | A frame that moves the host's window undoes the sandbox. |
| Text of a frame's error in the host's log | 1000 characters, no control characters | A frame cannot forge a log line or fill the log. |
| The origin of a frame's `url` | Never the host's | A page on the host's origin escapes the sandbox. |
| Built-in discovery command | `foreign.describe` (`ForeignCommands.DESCRIBE`) | Fixed wire name served by the host to remotes, beside `foreign.check_leave`. |
| Built-in tunnel commands | `foreign.tunnel`, `foreign.tunnel_offer`, `foreign.tunnel_close` (`IPCTunnelNames`) | The shell and the remotes use these names to open and close a tunnel. |

## Error codes

Read the code from `error.normalized.code`. The first half tells you where to look: `foreign.` is about opening a remote, `ipc.` is about a call. An error keeps its code when it travels over the [channel](./ipc).

| Code | Status | When |
|---|---|---|
| `foreign.remote_unknown` | 404 | The name is not in the list |
| `foreign.list_unreadable` | 502 | The list function throws (`cause` holds its error) or returns a bad entry (the message names it) |
| `foreign.list_unreadable` | 500 | `ForeignFrame.remote` or `ForeignFederation.remote`, called outside the list function, got a wrong `url` or `entry` |
| `foreign.load_failed` | 502 | Every try to load the remote failed; `cause` holds the last error |
| `foreign.provider_invalid` | 502 | The module exports no function, or the function returns no `{ render, destroy }` |
| `foreign.contract_mismatch` | 409 | The remote states another `contract.version` (or none) than its list entry's `contractVersion` |
| `foreign.stylesheet_unreadable` | 502 | A stylesheet of the remote cannot load; no `<link>` is left |
| `foreign.container_taken` | 409 | The host rendered the remote into a container that already holds it |
| `foreign.frame_unreachable` | 504 | A frame did not connect in time or stopped answering |
| `foreign.frame_unreachable` | 503 | A page called `ForeignFrame.connect` outside an `<iframe>` |
| `foreign.frame_unreachable` | 502 | The host could not hand the channel to the page |
| `foreign.option_invalid` | 500 | An option is not a usable value, such as a duration out of range |
| `foreign.component_unconfigured` | 500 | `ForeignHostProvider` without a configured `ForeignComponent` |
| `foreign.host_missing` | 500 | A `ForeignOutlet` outside `ForeignHostProvider`, or a frame whose host has no channel server |
| `foreign.application_busy` | 409 | A mount while the application is not idle |
| `foreign.application_not_mounted` | 409 | An unmount while the application is not mounted |
| `ipc.channel_closed` | 503 | The channel is closed, or closes while a call waits |
| `ipc.command_unknown` | 501 | No handler serves the command |
| `ipc.command_forbidden` | 403 | The caller is not granted the `scope`, or a [tunnel was refused](./tunnels#if-it-does-not-open) |
| `ipc.handler_failed` | 500 | The handler threw. The caller gets a fixed text; the real error goes to `onError` |
| `ipc.timeout` | 504 | No answer in time |
| `ipc.cancelled` | 499 | The `signal` of the call aborted |
| `ipc.invalid` | 422 | Something has the wrong shape, see [What is invalid](#what-is-invalid) |
| `ipc.tunnel_not_found` | 404 | Target remote of `foreign.tunnel` is not mounted or states no contract |
| `ipc.tunnel_ambiguous` | 409 | Target remote of `foreign.tunnel` is mounted more than once |
| `ipc.tunnel_failed` | 409 | Caller-only: tunnel handshake denied, contract version mismatch, callee's `onOpen` threw, or ticket timed out |
| `ipc.rate_limited` | 429 | A call went over the channel limit. An event over it is dropped. |
| `ipc.command_duplicate` | 500 | A command is bound twice |
| `ipc.controller_invalid` | 500 | A controller is not a `BaseIPCController` |
| `ipc.provider_missing` | 500 | A remote's channel hook ran outside `IPCChannelProvider` |

### What is invalid

`422 ipc.invalid` can mean:

- The arguments of a command, or the data of an event sent to the shell, do not match the contract.
- The answer that came through a tunnel does not match the contract.
- A tunnel was opened to the remote itself or to `'host'`.
- A remote is named `'host'` (see [Fixed values](#fixed-values)).
- A `description` in a contract is empty, or a `scope` or grant is empty.
- The contract of a remote has the wrong shape or is larger than `describe.maxSize`.

## Grant, scope and tunnel exports

| Entry | Exports |
|---|---|
| `@venizia/ardor` | `IPCGrantRules`, `BaseIPCGrantProvider`, `IIPCGrantProvider`, `IIPCGrantRule`, `IIPCGrantQuery` |
| `@venizia/ardor/host`, `@venizia/ardor/remote` | `IPCScopeModes`, `IIPCScope` |
| `@venizia/ardor/remote` | `TForeignTunnelServe` |
| `@venizia/ardor/remote/react` | `ForeignReact`, `IForeignReactProps`, `IPCChannelHook`, `IPCChannelProvider`, `IIPCChannelProviderProps`, `IIPCChannelHandle` |
| `@venizia/ardor/tunnel` | `IPCTunnels`, `IPCTunnelNames`, `IIPCTunnels`, `IIPCTunnelsContext`, `IIPCTunnelAnswer`, `TIPCTunnelsFactory` |
| `@venizia/ardor/remote/tunnel` | `ForeignTunnel`, `IPCTunnelNames`, `IForeignTunnelHandle`, `IForeignTunnelOpened`, `IForeignTunnelOpenOptions`, `IForeignTunnelServeOptions` |

## Shapes and types

| What | Shape |
|---|---|
| `navigation` of a remote | `{ path, subscribe, navigate({ path, isReplace }) }`. `path` is below `basePath`, with the query |
| Answer of `checkLeave()` | `{ isAllowed: boolean }` |
| Why a channel closed | `HOST_CLOSED`, `TARGET_CLOSED` or `PING_TIMEOUT` |
| Mode of a scope | `IPCScopeModes.ANY` (the default) or `IPCScopeModes.ALL` |
| Answer of `server.describe()` | `IIPCServerDescription`: `{ host?, remotes }` |

The types of a described contract are `IIPCContractDescription`, `IIPCCommandDescription`, `IIPCEventDescription` and `TIPCJSONSchema`, from `@venizia/ardor`, `@venizia/ardor/host` and `@venizia/ardor/remote`.

## Not built

- `ForeignApplication.fromBridge`, a helper for the Module Federation bridge.
- A fallback stylesheet for browsers without `@scope`.
- Persistence of remote contract descriptions (kept in memory only while a channel is open).
