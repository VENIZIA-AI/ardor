---
type: Playbook
title: Build system
description: How ARDOR packages are built, type-checked, tested, sized and version-bumped, and in what order.
resource: Makefile
tags: [build, makefile, typescript, catalog, tsconfig, monorepo]
---

# Build system

ARDOR's build tooling follows the IGNIS layout and lives at two levels: each package has a one-line `Makefile` that includes `make/project.mk` (its build, lint, lint-fix, test and clean targets), and the root `Makefile` includes `make/{build,knowledge,release,lint,test,help}.mk`, which sequence them across the workspace from one `PACKAGES` list. Every per-package root target (`<pkg>`, `lint-<pkg>`, `lint-fix-<pkg>`, `test-<pkg>`, `purity-<pkg>`, `clean-install-<pkg>`) is generated from that list. Everything runs on Bun; a bare `make` prints `make help`.

## Per-package targets (`make/project.mk`)

The packages (see [kernel](/packages/kernel.md), [react](/packages/react.md), [admin](/packages/admin.md) and [ardor](/packages/ardor.md)) share one target surface (`build`, `typecheck`, `lint`, `lint-fix`, `test` and `clean`, plus `rebuild` and `size`; see [App script standard](/conventions/app-script-standard.md)): `make -C packages/<pkg> <target>`, or the root targets that call it. A package's `package.json` keeps only `prepublishOnly` (`make rebuild`). Every tool runs from the package's `node_modules/.bin` by absolute path, so no recipe depends on `PATH`.

- `build` - `tsc -p .configs/builders/tsconfig.build.json`, then writes `dist/package.json` with `type`, `sideEffects: false` and `imports: { "#src/*": "./*.js" }`. The source imports its own files as `#src/...` (the `imports` of the package `package.json` maps them to `./src/*.js`) and relative files with their `.ts` extension; `rewriteRelativeImportExtensions` makes tsc emit `.js`. `dist/package.json` is the nearest package scope of every emitted file, so the `#src` that stays in the `.js` and `.d.ts` resolves inside `dist` for Bun, Node and TypeScript consumers; it carries `sideEffects` because a bundler reads that flag from the nearest `package.json`, and without it every entry bundles whole. tsc leaves the relative specifiers of a `.d.ts` as `./x.ts`, which TypeScript resolves under `bundler` and `nodenext`. There is no `tsc-alias` and no `paths`.
- `rebuild` - `typecheck`, then `clean`, then `build`. The order matters: type-checking happens *before* `clean` removes the old `dist`, because if a type error surfaced after cleaning, every downstream consumer would see cascading import failures against an empty `dist` instead of one clear type error.
- `clean` - removes `dist` and every `.tsbuildinfo`, `.configs/builders/*.tsbuildinfo` included: a stale one makes tsc believe it is up to date and emit nothing behind a `DONE` line.
- The published files - each package's `files` list leaves out `__tests__`, `*.tsbuildinfo` and `*.map`. The maps stay in `dist` for local debugging; they carry no `sourcesContent` and point at `src`, which is not published, so a consumer's debugger would find nothing. `bun pm pack --dry-run` in a package lists what ships.
- `typecheck` - `bun check --no-pretty` over `tsconfig.json` (src and tests), then over the build program, which drops the Bun types, so a Bun global in `src` fails there and not in a consumer, then over each program of `EXTRA_BUILD_TSCONFIGS`.
- `EXTRA_BUILD_TSCONFIGS` (a Makefile variable, empty by default) - further build programs of one package, each with its own `types`. `ardor` sets `.configs/builders/tsconfig.vite.build.json` for its Node-only `./vite` entry (`types: ["node"]`); the main program excludes `src/vite`. `build` emits each of them after the main one.
- `lint` / `lint-fix` - see [Lint presets](#lint-presets).
- `test` - `NODE_ENV=test bun test --preload ./src/__tests__/setup --max-concurrency=10 $(BUN_TEST_FLAGS)` inside the package. Every test command of this repository caps `bun test` at 10 concurrent tests (the bun default is 20); the preset `test` scripts do not set a cap.
- `TEST_PATHS` (a Makefile variable, empty by default) - where `bun test` looks, the whole package by default. `ardor` sets `./src`, because its `dist` holds the preset's own test files, which run only inside a generated app.
- `size` - runs `size-limit` against the built bundle. Its `ignore` list excludes the peers (like `reflect-metadata` and the IGNIS packages) and any runtime dependencies from the measurement, so the budget measures only the package's own code.

The root `make test-<pkg>` (`make/test.mk`) calls the package's `make test`. There is no `bunfig.toml` and no package `test` script, so a bare `bun test` inside a package skips the setup and fails.

## tsconfig layering

Packages share config from `@venizia/dev-configs` and layer package-specific tsconfigs on top:

- `kernel` and `ardor` extend `@venizia/dev-configs/tsconfig.browser.json` (bundler resolution, ESNext modules, the DOM lib, `types: []`); `react` and `admin` extend `tsconfig.react.json`, which adds `jsx: react-jsx`. Each package overrides `target` and `lib` to ESNext, since the presets stop at ES2025.
- The package's root `tsconfig.json` is the typecheck program: it covers `src` and the tests and adds Bun's ambient types (`types: ["bun"]`). Bun, `oxlint-tsgolint` and editors read it.
- `.configs/builders/tsconfig.build.json` is the emit program: it extends `../../tsconfig.json`, sets `types: []` again and excludes `__tests__`, so `dist` never contains test code or Bun types.
- Each package tsconfig restates `experimentalDecorators`, `emitDecoratorMetadata` and `useDefineForClassFields: false` although the base sets them: Bun ignores an `extends` that names a package (`@venizia/dev-configs/...`), even one level deep, so `bun test` and `bun run` see none of the preset. `tsc` and `bun check` follow the chain, so typecheck and build stay green either way: `bun check` reports the preset-only errors (`strictNullChecks`, `noUnusedLocals`, `noImplicitOverride`) exactly as tsc does. Without the decorator lines `bun test` compiles TC39 decorators and every `@provide` and `@inject` test fails; without `useDefineForClassFields` the tests define class fields while `dist` assigns them.
- The four packages set `verbatimModuleSyntax: true` (ESM only: a type import is written `import type`), and `ardor` and `react` set `noUncheckedIndexedAccess: true`. No package, example or preset overrides `target` or `lib`: they inherit ES2025 (plus DOM and DOM.Iterable from the browser base) from `@venizia/dev-configs`. The app and lib presets are `noEmit` programs.
- The examples extend the same presets (`5-mins-qs`, `shell`, `foreign-host` and `foreign-remote` `tsconfig.react.json`, `ipc-data-provider` `tsconfig.browser.json`) and restate the same three options; each adds its own `types` (`vite/client`, `bun` or both), `noEmit` and `paths`. The feature packages of `shell` have a `tsconfig.json` each that restates the three options too, because Bun and Vite read the one next to the file; `shell`'s own program includes their sources, so its `typecheck` covers them.
- The browser presets set `types: []` to avoid leaking Node or Bun ambient types into the public `.d.ts` surface consumers see - this keeps a browser package's type declarations free of server-only globals.

Because `typecheck` runs both programs, it validates source and test code, while `build` only emits the non-test subset.

## Lint presets

Lint runs two tools with a config under the project's `.configs/`, passed explicitly with `-c` (no tool finds that folder on its own): `.configs/lints/oxlint.config.mts` and `.configs/lints/eslint.config.mjs`; formatting has no config file in a package, the wiki or `scripts/` - it is the `[fmt]` section of the root `bunfig.toml`; the build configs (`tsconfig.build.json`, a Vite config) are in `.configs/builders/`, and `.configs/vulcan.config.mts` stays at `.configs/`. `tsconfig.json` stays at the package root. A path that an app's `devz lint` must skip goes in `.configs/lints/.ignore` (oxlint and ESLint) or `.configs/formatters/.ignore` (`bun fmt`), which `devz` reads; the packages and the wiki skip what `.gitignore` skips, because the `ignorePatterns` of a config kept in `.configs/` resolve against `.configs/` and match nothing. The lint presets come from `@venizia/dev-configs/linters`; ARDOR keeps no lint rule of its own.

- **oxlint** runs every rule but one. `react` and `admin` use `ReactOxlintConfig.create()`: the base preset plus the React, hooks and accessibility rules, `consistent-type-imports` and the secure-context ban on `crypto.randomUUID`. It is strict - no rule is relaxed for a UI, `no-floating-promises` holds and `exhaustive-deps` is an error. `kernel`, `ardor` and the examples use `BrowserOxlintConfig.create()`: the base `oxlintConfigs` plus the same secure-context ban. `ReactOxlintConfig` builds on it. Type-aware rules run through `oxlint-tsgolint`, which reads the project-root `tsconfig.json`.
- **ESLint** runs `@typescript-eslint/naming-convention` only, which oxlint has no port of: `namingConventionConfigs`, or `reactNamingConventionConfigs` (PascalCase components) in `react` and `admin`. In `src/i18n/locales/**`, `admin` also allows a snake_case object key, because ra-core names its message keys; every other name there follows the rule. Its config is plain JavaScript (`.mjs`) on purpose: ESLint 10 loads a TypeScript config only through `jiti`, and a `.mjs` one needs no extra dependency.
- **Formatting** runs through `bun fmt`, in the project folder, with a glob that `devz lint` passes (`make/project.mk` and `make/lint.mk` call it): `bun fmt --no-script --check "**/*.{ts,mts,tsx,js,mjs,json,jsonc,yml,yaml,css,html,vue}"` - every type `bun fmt` supports except markdown, which stays out for now (Phat, 2026-10-23; a bare `bun fmt` would format it). `bun.lock`, `dist` and `node_modules` are never reached, and `.configs/formatters/.ignore` is where a project lists a path to skip (none needs one: no test compares a json or yaml file byte for byte). Json includes `package.json`, whose keys `bun fmt` sorts (the standard key order, and `keywords` alphabetically); the tracked files that belong to no project - the root `package.json`, the `.github` workflows and scripts, `.agents`, `.configs`, the presets with their `preset.json`, and the examples with their manifests - have `make lint-files` (part of `lint-all`) and `make fmt-files` (part of `lint-fix`), the same names as VULCAN and IGNIS. A release keeps the order: the version bump is `npm version --no-git-tag-version`, which changes the `version` line in place, which a release does not unsort (checked by running `npm version` on a sorted copy, then `bun fmt --check`). `preset.json` follows in the preset part; the manifest a preset generates is sorted by VULCAN's `renderAppManifest` and `renderLibManifest`. `bun fmt` finds `bunfig.toml` from the folder it runs in up through its parents (IGNIS and VULCAN measured it, and so did ARDOR: the result changes with each value of the root file, and goes red without it, also in a copy with no `.git`), so a package, the wiki and `scripts/` all take the root file. The style is the `[fmt]` section of the root `bunfig.toml` and nothing else: `printWidth = 100`, `singleQuote = true`, `arrowParens = "always"` and `flavor = "oxfmt"` - one style for every file, backend and frontend, and an arrow function parameter always has its parentheses (Phat, 2026-10-24; the first bun fmt style, 2026-10-23, had `"avoid"`). `flavor` matters: without it Bun picks the flavor from `package.json` (measured on 322 files: with `flavor` the output is identical whether or not a formatter package is listed in `package.json`, without it `scripts/checks/atlas-smoke.ts` differs). No project keeps a formatter config any more, the three examples and the presets included: `devz lint` of `@venizia/dev-configs` runs `bun fmt` too and reads the same root `bunfig.toml` (and `.configs/formatters/.ignore` for its `--ignore-pattern` lines), and no `package.json` and not the catalog lists a formatter package.

`make lint-<pkg>` runs oxlint with `--deny-warnings`, so a warning fails it as an error would (V-B-02: zero errors and zero warnings); `make lint-fix-<pkg>` applies the fixes. `make lint-all` covers the packages, `docs/wiki` (`lint-wiki`), `scripts/` (`lint-scripts`) and the files outside the projects (`lint-files`), the root manifest and the examples among them; `make lint-fix` fixes all of them, the wiki included. Nothing builds or type-checks the examples any more: each keeps its own `compile` and `typecheck` scripts for use by hand. An ignore pattern written inside `.configs/` resolves against `.configs/` and matches nothing; `dist` and `node_modules` are skipped through `.gitignore`.

## Makefile dependency order

The build targets in `make/build.mk` (`kernel`, `react`, `admin`, `ardor`) are chained as real Make prerequisites, not just run in sequence, and each one runs the package's own `rebuild`:

```
PACKAGES := kernel react admin ardor
build-all: $(PACKAGES)
react: kernel
admin: react
ardor: admin
$(PACKAGES):          # make -C packages/<pkg> rebuild
```

This order is mandatory and must never be parallelised: a downstream package type-checks against the **dist** of its dependency, never its `src`. If `react` were built before `kernel`'s `dist` existed (or before it was refreshed), `react`'s typecheck would resolve against a stale or missing `dist`. `make build` is an alias for `make build-all`.

Related repository-wide gates - `typecheck`, `test`, `size-check`, `surface-check`, `purity`, `layer-check`, `cycles-check` - are separate Makefile targets, not folded into `build-all`; see [Makefile targets](/reference/makefile-targets.md) for the full list.

## The catalog and refresh-catalog highest

The root `package.json` defines a `workspaces.catalog` map pinning every `@venizia/*` (IGNIS) dependency to one version, shared across all packages via `catalog:` references (visible in kernel's `dependencies`/`devDependencies` above). This is the single source of truth for IGNIS versions.

A prerelease of ARDOR tracks the **highest** published IGNIS line, prerelease included; a stable tracks `latest` (the plan chooses, `catalogTag` in `scripts/release/release-plan.ts`). `bun scripts/build/refresh-catalog.ts highest` queries the npm registry's `dist-tags.highest` for each catalogued `@venizia/*` package and rewrites the catalog entries accordingly; the release workflow runs it, then installs. The catalog is refreshed once, at the root, and every package inherits it; the cross-package ranges inside the repository are `workspace:*`, and `bun pm pack` writes them as the sibling's own version.

## Moving the IGNIS floors

1. `bun scripts/build/refresh-catalog.ts highest`.
2. Raise the IGNIS peer ranges in the four packages' `package.json`, and the `@venizia/dev-configs` peer
   in `presets/app/preset.json`.
3. Write the new ranges in the text of the `ignis-0-5-peers` item of the version's `log.md`. Leave its
   block in `migration.yaml`, its section and its package list as they are.
4. `bun install`.
5. Compare each block and each item with the last tag:
   [Frozen once tagged](/process/writing-a-changelog-entry.md#frozen-once-tagged).

## One copy of each: peers

A package whose second copy breaks DI or context identity (React, `react-dom`, `react-redux`, `react-router-dom`, Redux Toolkit, TanStack Query, `ra-core`, `ra-i18n-polyglot`, `reflect-metadata`, every `@venizia/ignis-*`) is a **peer** of every ARDOR package that uses it, never a dependency, with one range across them. The application then owns the single copy and needs no `resolve.dedupe` list. Three rules, pinned by `scripts/checks/__tests__/peer-dependencies.test.ts`:

- An identity package is never in `dependencies`. `ra-i18n-polyglot` was: it depends on `ra-core` itself, so an application pinning an in-range `ra-core` (`5.15.0`) got a second one nested under it (`ra-core 5.15.0 & 5.15.4`), and could not repair it.
- A package that imports one declares it as a peer, and every package names it with the same range.
- A package forwards the required peers of the ARDOR packages it depends on (`ardor-react` and `ardor-admin` forward `ardor-kernel`'s `ignis-filter`, `ignis-helpers`, `ignis-kernel` and `reflect-metadata`; the umbrella forwards all of them). Without it an isolated install gives the dependency a copy of its own.

`make clean-install` proves it per sandbox, hoisted and isolated: `findDuplicateCopies` reads the lock (one version of each identity package and of the ARDOR packages, nested keys included), and `scripts/checks/clean-install/peer-identity.ts` runs inside the sandbox and checks that every ARDOR package resolves each peer to the same file as the application. Mutations that went red: an `ardor-react` that stops forwarding `ignis-helpers`, an `ardor-admin` that carries a pinned `ra-core` dependency.
