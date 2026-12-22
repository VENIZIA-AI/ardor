---
type: Example
title: foreign-same-build
description: An ARDOR shell with a hash router that shows three ARDOR modules built in the same bundle (local import, no federation), each with a memory router kept on the shell's route by ForeignNavigation.syncRoute, and shell.navigate to open a screen from a module.
resource: examples/foreign-same-build
tags: [example, foreign, local-import, router, ipc, host]
---

## What it demonstrates

`examples/foreign-same-build` is the form of a [foreign application](/architecture/foreign-applications.md) where
the shell and its modules are one build: no Module Federation and no network load. It copies the layout of
[foreign-host](/examples/foreign-host.md) (not the app preset) and runs on port 5179.

- **A hash shell** - `src/shell/router.tsx` makes `createHashRouter` (the router react-admin builds) with the routes
  `/merchant/:merchantId/{inventory/*, billing/*, admin/*, settings}`. `ShellLayout` (`src/shell/pages.tsx`) holds the menu, the
  shell's view of its route (`Shell route: <path>`) and `ForeignHostProvider` with `identity.tenantId` set to the
  merchant, so a merchant switch remounts the module. `ModulePage` gives `ForeignOutlet` a fixed
  `basePath` of `/merchant/<id>/<module>` and the router's `location` and `navigate`; the shell is the only writer of the
  address bar. Its `useBlocker` asks `checkLeave` before a move out of the module.
- **A local list** - `src/remotes.ts` lists three entries as `{ name, contractVersion, load: () => import('...') }`; the bundler
  puts each module in a chunk of its own.
- **Three modules** - `src/modules/inventory`, `src/modules/billing` and `src/modules/admin` (an `ArdorApplication`), each an `ForeignApplication.fromArdor` with
  `ForeignReact.render`, its own `AbstractArdorApplication` (the controller is registered by hand with `this.controller`,
  never `AutoArtifacts`, because one build holds every module's controllers), and a React component in a
  separate React root that renders `ModuleRouter` (`src/modules/module-router.tsx`): `createMemoryRouter` with `basename: basePath`,
  started at `navigation.path` and kept on the shell's route with `ForeignNavigation.syncRoute`. react-admin makes a hash router
  of its own only when no router is above it, so the admin module renders inside `ModuleRouter`. The inventory has an unsaved
  draft (`Draft.isDirty`) that its `canLeave` reads; the edit form of the admin module warns on unsaved changes itself. A module counts its mounts (`Mount N of <module>`) so a test sees a remount.
- **One shell command** - `shell.navigate` (`src/contract.ts`, scope `shell.navigate`, args `{ module, path }`): the shell
  owns the address bar, so a module asks it to open `/merchant/<current merchant>/<module><path>`, a screen of the shell or of
  another module. `ShellController` calls `router.navigate`. `IPCGrantRules` grants the scope to both modules.
- **Module commands** - `inventory.count` and `billing.count`, each served only by its own application: the shell asks a module
  over its channel and the other module's command answers 501.

## How to run

`bun run server:dev` in `examples/foreign-same-build` (port 5179); `bun run test` starts the shell application.

## Tests

`src/__tests__/application.test.ts` starts the real `Application` and checks that the channel server is bound.

## Browser test

`scripts/e2e/same-build.e2e.ts` (`make e2e-same-build`, needs a build; CI step "Browser test of the same-build modules") drives the
example with `playwright-core` against `vite dev`. Each case is a test of its own. After every navigation it checks the whole
screen with `expectScreen`: the address bar's hash, the shell's text, the module's heading, the exact mount count and that no other
module is shown; the facets are waited together and reported together. The unsaved-form cases (a module
link, a shell link and Back, each with stay and leave) also check the index of the history entry. Every test ends with no `pageerror`, no `console.error` and
no unhandled rejection; waits are on a visible condition, never a pause. The last test prints how many "did not register" notices the
page logged (every application on the page lists the decorated controllers of the others), which is a log line and not an error.
