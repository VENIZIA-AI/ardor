---
okf_version: "0.2"
---

# ARDOR knowledge

<!-- okf:generated:contents start -->
**Contents**

- [Start here](#start-here)
- [Packages](#packages)
- [Architecture](#architecture)
- [Conventions](#conventions)
- [Process](#process)
- [Examples](#examples)
- [Reference](#reference)
- [Maintaining this bundle](#maintaining-this-bundle)
<!-- okf:generated:contents end -->

Curated knowledge about the ARDOR framework, for agents and for humans. Start here rather than
re-deriving the project from the source each session.

**The code is ground truth.** These concepts are curated prose over the code. When the two disagree,
the code wins and the concept is a bug - fix it.

Served over MCP by `atlas`, registered per machine by `vulcan project sync`: `search` with
`corpus: "knowledge"` finds a concept, `get` reads one by the id a search hit returned.

## Start here

| Concept | What it answers |
|---|---|
| [What is ARDOR](/overview/what-is-ardor.md) | What this is and why it exists |
| [Onboarding](/overview/onboarding.md) | First day here, in order |
| [Monorepo layout](/overview/monorepo-layout.md) | What lives where |
| [Build, run, test](/overview/build-run-test.md) | How to actually run things |
| [Design decisions](/overview/design-decisions.md) | The non-obvious choices, and why |
| [Gotchas](/conventions/gotchas.md) | The traps that cost real time |

For how to do a task in an app (own API, list filters, form validation, custom endpoint, theming), read the wiki's
Scenarios pages first: `docs/wiki/content/guides/scenarios/index.md`, or `search` with `source: "ardor"`.

## Packages

The framework ships four packages, built in dependency order.

| Package | Role |
|---|---|
| [kernel](/packages/kernel.md) | The isomorphic core: application base, services, the network layer, constants and keys - no React, no react-admin |
| [react](/packages/react.md) | The React bindings: application context, `useInjectable`, the UI hooks, typed Redux factories |
| [admin](/packages/admin.md) | The react-admin adapter: REST data provider, auth and i18n providers, the ra-core hooks, message bundles |
| [ardor](/packages/ardor.md) | The umbrella `@venizia/ardor` - one import over the three above |

## Architecture

How the pieces fit.

- [Application lifecycle](/architecture/application-lifecycle.md) - start(), the bindings the framework makes, how React receives the container
- [Artifact registration](/architecture/artifact-registration.md) - from a stereotype decorator to a React component: declared, discovered at import time, bound before `bindingList()` and `bindContext()`, resolved by hooks
- [Network layer](/architecture/network-layer.md) - the fetch transport beneath `DefaultNetworkRequestService`: query and body encoding, headers, response decoding, and where the socket client lives
- [DI in the browser](/architecture/di-in-the-browser.md) - the IGNIS container as the application, bindings, injection by key and by class
- [Data provider pipeline](/architecture/data-provider-pipeline.md) - react-admin call to HTTP request and back, the IGNIS filter vocabulary
- [Auth recovery](/architecture/auth-recovery.md) - one refresh per 401 burst, one retry, what is never recovered
- [No-auth paths](/architecture/no-auth-paths.md) - `noAuth.paths`, `noAuth.regex`, the `isNoAuthPath` hook
- [Request header protocol](/architecture/header-protocol.md) - every header the data layer sends and reads
- [Internationalization](/architecture/i18n.md) - the i18n provider, the bundles, typed translate keys
- [Hooks and context](/architecture/hooks-and-context.md) - what each hook needs in the tree
- [Module augmentation](/architecture/module-augmentation.md) - typing injectable and translate keys, and the any-widening trap
- [Error flow](/architecture/error-flow.md) - from `getError` to `useNotifyError`
- [Feature modules](/architecture/feature-modules.md) - `features()`, mounting resources and routes, `canAccess` from a permission provider, feature messages
- [Foreign applications](/architecture/foreign-applications.md) - loading an app built apart into a host: `ForeignComponent`, `ForeignOutlet`, `ForeignApplication`, the `foreignScope` Vite plugin

## Conventions

How the code is written. Read before writing any.

- [Options objects](/conventions/options-objects.md)
- [Coding style](/conventions/coding-style.md)
- [Error handling](/conventions/error-handling.md)
- [Const classes](/conventions/const-classes.md)
- [Narrowing authority](/conventions/narrowing-authority.md)
- [Binding key namespaces](/conventions/binding-key-namespaces.md)
- [React hooks](/conventions/react-hooks.md)
- [Testing conventions](/conventions/testing-conventions.md)
- [App script standard](/conventions/app-script-standard.md)
- [Docs writing style](/conventions/docs-writing-style.md)
- [Gotchas](/conventions/gotchas.md)
- [Size budgets](/conventions/size-budgets.md)
- [File splitting](/conventions/file-splitting.md)
- [Package layout](/conventions/package-layout.md)

## Process

How the work gets done.

- [Build system](/process/build-system.md)
- [Testing](/process/testing.md)
- [Debugging](/process/debugging.md)
- [Git workflow](/process/git-workflow.md)
- [Release and publish](/process/release-publish.md)
- [Adding a provider](/process/adding-a-provider.md)
- [Adding a hook](/process/adding-a-hook.md)
- [Splitting a hub file by topic](/process/splitting-a-hub-file.md)
- [Updating the wiki](/process/updating-the-wiki.md)
- [Writing a changelog entry](/process/writing-a-changelog-entry.md) - the version folder, its items and the migration block

## Examples

Runnable apps. [5-mins-qs](/examples/5-mins-qs.md) is the smallest thing that runs; [ipc-data-provider](/examples/ipc-data-provider.md) is the custom-transport tutorial; [shell](/examples/shell.md) is a thin shell over two feature packages, with role-based permissions; [foreign-host](/examples/foreign-host.md) and [foreign-remote](/examples/foreign-remote.md) and [foreign-vue-remote](/examples/foreign-vue-remote.md) and [foreign-svelte-remote](/examples/foreign-svelte-remote.md) and [foreign-preact-remote](/examples/foreign-preact-remote.md) load one app into another through Module Federation, with IPC and scoped CSS; [foreign-next-app](/examples/foreign-next-app.md) is a Next.js app the host shows in a frame; [foreign-same-build](/examples/foreign-same-build.md) shows two modules of the shell's own bundle under a hash router.

## Reference

Curated lookups:

- [Glossary](/reference/glossary.md) - the vocabulary
- [Key source files](/reference/key-source-files.md) - where to look first
- [External links](/reference/external-links.md) - npm, the docs site, upstream docs

Generated from source - never hand-edited, run `make okf-gen`:

- [Binding keys](/reference/binding-keys.md)
- [Makefile targets](/reference/makefile-targets.md)
- [Public surface](/reference/public-surface.md) - every exported symbol, run `make surface-gen`

## Maintaining this bundle

Change a fact in the code and update its concept in the same change.
A bundle that drifts is worse than none, because it is believed.

`make okf-check` validates it: frontmatter, links, docs style, one concept per package and example,
and freshness of everything generated. `make okf-coverage` reports the gaps. Neither is a commit
gate - the bundle is re-verified against the code by running knowledge sync periodically.
