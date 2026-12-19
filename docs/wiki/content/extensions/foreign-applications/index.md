---
title: Foreign applications
description: Load an app that is built and deployed on its own into an ARDOR host, as a trusted remote or in a sandboxed iframe.
---

# Foreign applications

A foreign application is an app built and deployed on its own and loaded into a host at run time. It can be an ARDOR app or any other app. The host keeps one list of remotes and shows the one a user opens. Each remote keeps its own build, release and CSS.

## Choose how to load an app

| The app is | Load it as | Read |
|---|---|---|
| Yours or trusted, built with Module Federation | A federated remote: it runs in the host's page | [Host](./host) and [Remote](./remote) |
| Not trusted, on another site, or built without Module Federation | A frame: an `<iframe>` with a sandbox | [Frames](./frames) |

Both kinds talk to the host over one typed [channel](./ipc) of commands and events.

> [!WARNING]
> A federated remote runs as code of the host's page: it reads the same DOM, cookies and tokens as the host. List only remotes you trust. Whoever can change your list, or the files of a listed remote, can run code in the host. Put an app you do not trust in a [frame](./frames).

## Entry points

| Entry | For | Needs |
|---|---|---|
| `@venizia/ardor` | An ARDOR app: `ForeignComponent`, `ForeignHostProvider`, `IPCComponent`, IPC controllers | The IGNIS kernel; `react` |
| `@venizia/ardor/host` | The app that loads others: `ForeignOutlet`, contract helpers, channel types | `react` |
| `@venizia/ardor/federation` | The host's list of federated remotes: `ForeignFederation.remote` | `@module-federation/runtime` |
| `@venizia/ardor/frame` | The host's list of frames: `ForeignFrame.remote` | none |
| `@venizia/ardor/remote` | The app that is loaded: `ForeignApplication`, `ForeignFrame.connect`, `syncRoute`. No React | none |
| `@venizia/ardor/remote/react` | The channel hooks of a React remote | `react` |
| `@venizia/ardor/vite` | The remote's build: `foreignScope` | `vite`; `postcss` for `foreignScope` |

## Start from the examples

`examples/foreign-remote` is an ARDOR remote with Tailwind 4, and `examples/foreign-host` is the shell that loads it. Each README has the run steps. To start from zero, follow them in this order:

1. [Build the remote](./remote): a `ForeignApplication.fromArdor` entry and the `foreignScope` plugin.
2. [List it in the host and show it](./host) with `ForeignOutlet`.
3. [Call across the channel](./ipc) in both directions.
4. [Test the pair](./testing).

## Pages

| Page | Question it answers |
|---|---|
| [Host](./host) | How does an app list, load and show remotes? |
| [Remote](./remote) | How do I build an app that a host can load? |
| [Channel](./ipc) | How do host and remote call each other? |
| [Frames](./frames) | How do I show an app I do not trust? |
| [Testing](./testing) | How do I test a host and a remote? |
| [Reference](./reference) | What are the defaults, the error codes and the limits? |
