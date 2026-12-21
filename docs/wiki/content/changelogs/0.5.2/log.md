---
title: 0.5.2
version: 0.5.2
packages: ['@venizia/ardor-kernel', '@venizia/ardor-react', '@venizia/ardor-admin', '@venizia/ardor']
summary: 'ARDOR 0.5.2 moves to TypeScript 7, removes the ardor codemod bin, and makes hook duration options throw on invalid values.'
highlights:
  - 'TypeScript 7 (^7.1.2) is the supported TypeScript version'
  - 'The ardor bin and all codemods are removed; upgrade from 0.5.0 through 0.5.1 first'
  - 'Hook duration options throw on render when given an unreadable value instead of falling back silently'
---

ARDOR 0.5.2 moves to TypeScript 7, removes the `ardor` codemod bin, and makes hook duration options throw on unreadable values. An app on 0.5.0 goes to 0.5.1 first and runs the codemods there; 0.5.2 has none.

## Breaking

- **The `ardor` bin and all codemods are removed** `ardor-codemod-removed` (`@venizia/ardor`, `@venizia/ardor-kernel`): the `ardor` binary and every codemod (`auth-options`, `base-application-import`, `build-info-options`, `default-providers`, `http-methods`, `namespace`, `no-auth`) are deleted. The optional `typescript` peer dependency of `@venizia/ardor` is removed with them, and the runtime error for removed `noAuth` options no longer mentions `bun run ardor codemod no-auth`. If you are upgrading from 0.5.0, upgrade to 0.5.1 first, run `bun run ardor codemod namespace` (use `--list` to see all codemods), and then upgrade to 0.5.2.
- **A contract, each command and each event need a `description`** `foreign-contract-description` (`@venizia/ardor`): `IIPCContract`, `IIPCCommand` and `IIPCEvent` require `description: string`, and `IPCContract.define` and `IPCContract.describe` throw `422 ipc.invalid` when one is blank, naming it. Add a short text of what the contract, the command or the event is for to each one; `bun check` finds every place that lacks one. Nothing changes at runtime beyond that check.
- **TypeScript 7 is supported from 0.5.2** `typescript-7` (`@venizia/ardor-kernel`, `@venizia/ardor-react`, `@venizia/ardor-admin`, `@venizia/ardor`): ARDOR packages and presets move to TypeScript 7 (`^7.1.2`). The four packages declare no `typescript` peer; use `typescript` `^7.1.2`, the version they are built and tested on.

## Added

- **A contract can be read as plain JSON** `foreign-contract-describe` (`@venizia/ardor`): `IPCContract.describe({ contract })` answers `{ version, description, commands, events }`, the shape of an agent's tool list. Each command has its `name`, `description`, `input` (absent when it takes no args), `output` and `callers` (the remotes in `authorize.remotes`); each event has its `name`, `description` and `data`. Each schema is written as JSON Schema (draft 2020-12) when the schema library gives one through Standard JSON Schema (zod 4 does); a schema that gives none, or whose conversion throws, is written as `true`, which means any value. `IIPCSchema` gains the optional `jsonSchema` member of that standard (type only).

- **A remote states its contract once and the host can read it** `foreign-discover` (`@venizia/ardor`): `ForeignApplication.from`, `ForeignApplication.fromArdor` and `ForeignFrame.connect` take `contract`. Its `version` becomes the contract version (`contractVersion` is read only without a contract) and the remote serves the built-in command `foreign.describe` with `IPCContract.describe` of it. After a mount the host asks the remote's channel, checks the answer (shape and a 64 KiB size cap, because a frame is untrusted) and keeps it under the list name until the last mount of that remote is destroyed. `IPCServer.describe()` answers the shell's contract and every mounted remote, `callers` included; a remote's description appears shortly after the mount, not when `mount` returns.
- **A remote can ask the host what it offers** `foreign-describe-host` (`@venizia/ardor`): every channel the `IPCServer` opens serves `foreign.describe` and answers `{ host, remotes }`: the shell's commands this remote may call (by `authorize`), the shell's events and the other mounted remotes, never `callers`. A framed page reads only the shell unless the server is made with `describe: { use: true, canFrameSeeRemotes: true }`; `describe: { use: false }` turns the command off. `IPCComponent` takes the same `contract` and `describe` options and passes them to the `IPCServer` it builds.

- **A build can write the contract as a file for coding agents** `foreign-contract-file` (`@venizia/ardor`): the Vite plugin `foreignContract({ contract })` in `@venizia/ardor/vite` writes `foreign-contract.json` into the build output: `IPCContract.describe` of the contract without `callers` (the file is served at the deployed URL, so it does not say who may call), so an agent reads what the app offers from the repository or the deployed URL without running it. The contract file may import only its schemas and constants (no app code), because the Vite config imports it.

## Fixed

- **Exported values whose types an app's declaration files could not name now can** `declaration-names` (`@venizia/ardor`): an app with `declaration: true` that re-exported `IPCBindingKeys.SERVER`, `ForeignOutlet` or `IPCChannelProvider` failed with TS2883, because their types named `IIPCServer`, `IForeignOutletProps`, `ILooseIPCContract` and `IIPCChannelProviderProps`, which no entry exported. `@venizia/ardor` now exports `IIPCServer`; `@venizia/ardor/host` exports `IForeignOutletProps` and `ILooseIPCContract`; `@venizia/ardor/remote/react` exports `IIPCChannelProviderProps`. These are types only; nothing changes at runtime.
- **Hook duration options throw on unreadable values** `hook-durations-throw` (`@venizia/ardor-react`, `@venizia/ardor`): `useDebounce` `delay`, `useAutosave` `interval`, `useStoredState` `writeDelay`, and `useCopyToClipboard` `reset` now throw on render when given a value that cannot be read as an `IDuration`. This includes a bare number, an unknown unit, `NaN`, `Infinity`, `false`, `''`, or an object with a missing or text `value`, even when `enabled` is `false`. The error names the option and the expected shape. Before, unreadable values silently fell back to defaults. Omitting the option or passing `null` still uses the default (`useAutosave` with `interval: null` now uses its own 2 s default instead of the 500 ms debounce default), and `0` or negative values keep their 0.5.1 behaviour.
