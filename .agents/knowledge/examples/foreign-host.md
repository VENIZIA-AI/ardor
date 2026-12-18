---
type: Example
title: foreign-host
description: An ARDOR shell that loads the foreign-remote example through Module Federation, serves it GET_AUTH_TOKEN with an IPC controller and broadcasts THEME_CHANGED.
resource: examples/foreign-host
tags: [example, foreign, federation, ipc, host]
---

## What it demonstrates

`examples/foreign-host` is the host half of the [foreign applications](/architecture/foreign-applications.md)
pair; [foreign-remote](/examples/foreign-remote.md) is the other half.

- **One shared contract** - `src/contract.ts` holds `ShellContract` (`IPCContract.define`: the command
  `GET_AUTH_TOKEN` with `authorize: { remotes: ['inventory'] }`, the event `THEME_CHANGED`), its names in
  `ConstClass` classes and hand-written Standard Schema checks typed through `IIPCSchema<T>` (no cast,
  no schema library). The package exports it as `foreign-host/contract`; the remote depends on
  `foreign-host: workspace:*` for it. The host owns it because the host serves the command and sends the event.
- **An IPC controller** - `ShellController` extends `BaseIPCController` under
  `@controller({ transport: ControllerTransports.IPC, contract })`.
- **The shell wiring** - an `AbstractArdorApplication` (no react-admin) registers the controller,
  `IPCComponent` and `ForeignComponent` with `{ remotes, fallback }`. `main.tsx` renders
  `ForeignShellProvider` (identity as a prop) and `ForeignOutlet` under `ApplicationContext.Provider`;
  the theme button calls `IPCServer.broadcast` on the server bound under `IPCBindingKeys.SERVER`.
- **The remote list** - `ForeignRemotes` with one `FEDERATION` entry, `http://localhost:5174/mf-manifest.json`,
  `contractVersion: '1'`.

## How to run

Start the remote first (`bun run server:dev` in `examples/foreign-remote`, port 5174), then
`bun run server:dev` here (port 5173). `bun run test` runs the host test under happy-dom.

## Tests

`src/__tests__/shell-controller.test.ts` starts the real `Application` and mounts a stand-in remote with
`ForeignMount` (an `IForeignRemotesLike` whose provider keeps the `ipc` it is given): the controller
answers `GET_AUTH_TOKEN` with the remote's name, and a `THEME_CHANGED` broadcast reaches the remote end.
CI runs it through `make test-examples`.
