---
title: Foreign applications
description: Load an app that is built and deployed on its own into an ARDOR host, as a trusted remote or in a sandboxed iframe.
---

# Foreign applications

A foreign application is an app built and deployed on its own and loaded into a host at runtime. It can be an ARDOR app or any other app. The host keeps one list of remotes and renders them as users open them. Each remote keeps its own build, release and CSS.

## Choose how to load an app

| The app is | Load it as | Read |
|---|---|---|
| Yours or trusted, built with Module Federation | A federated remote: it runs in the host's page | [Host](./host) and [Remote](./remote) |
| Not trusted, on another site, or built without Module Federation | A frame: an `<iframe>` with a sandbox | [Frames](./frames) |
| Part of the host's own build | A local dynamic import | [Host](./host#list-the-remotes) |

Every kind talks to the host over one typed [channel](./ipc) of commands and events.

> [!WARNING]
> A federated remote runs inside the host's page and shares its DOM, cookies and tokens. Anyone who can change your remote list or a remote's files can run code in the host. Put untrusted apps in a [frame](./frames).

## Entry points

| Entry | For | Needs |
|---|---|---|
| `@venizia/ardor` | An ARDOR app: `ForeignComponent`, `ForeignHostProvider`, `IPCComponent`, `IPCGrantRules`, `BaseIPCGrantProvider`, IPC controllers | The IGNIS kernel; `react` for `ForeignHostProvider` |
| `@venizia/ardor/host` | The app that loads others: `ForeignOutlet`, contract helpers, channel types. No ARDOR core | `react` |
| `@venizia/ardor/federation` | The host's list of federated remotes: `ForeignFederation.remote` | `@module-federation/runtime` |
| `@venizia/ardor/frame` | The host's list of frames: `ForeignFrame.remote` | none |
| `@venizia/ardor/remote` | The app that is loaded: `ForeignApplication`, `ForeignNavigation.syncRoute`, `ForeignFrame.connect`, `ForeignFrame.syncRoute`. No React at runtime | `react` peer, unused |
| `@venizia/ardor/remote/react` | React remote renderer and channel hooks: `ForeignReact`, `IPCChannelHook`, `IPCChannelProvider` | `react` |
| `@venizia/ardor/vite` | The remote's build: `foreignScope`, `foreignScopeCss` | `vite`; `postcss` for `foreignScope` |
| `@venizia/ardor/tunnel` | Shell-side remote-to-remote tunnels: `IPCTunnels`, `IPCTunnelNames` | none |
| `@venizia/ardor/remote/tunnel` | Remote-side tunnels: `ForeignTunnel`, `IPCTunnelNames` | none |

## Start from the examples

The repository has two runnable examples: `foreign-remote`, an ARDOR remote with Tailwind 4, and `foreign-host`, the shell that loads it. Each README has the run steps. To build from zero, follow these guides in order:

1. [Build the remote](./remote): a `ForeignApplication.fromArdor` entry and the `foreignScope` plugin.
2. [List it in the host and show it](./host) with `ForeignOutlet`.
3. [Call across the channel](./ipc) in both directions.
4. [Test the pair](./testing).

## Pages

| Page | Question it answers |
|---|---|
| [Host](./host) | How do I list, load and show remotes? |
| [Remote](./remote) | How do I build an app that a host can load? |
| [Channel](./ipc) | How do host and remote call each other? |
| [Routes](./routes) | How do a remote in my page and the address bar stay on one route? |
| [Leave check](./leave-check) | How does a host ask a remote before the user leaves? |
| [Frames](./frames) | How do I show an app I do not trust, and keep its routes in step? |
| [Frame options](./frame-options) | Which options do a frame and its page take? |
| [Testing](./testing) | How do I test a host and a remote? |
| [Reference](./reference) | What are the defaults, the error codes and the limits? |
