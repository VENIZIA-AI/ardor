---
type: Convention
title: Size budgets
description: The brotli size budget of every published entry, the empty-import probe, the packages no entry may carry, and the rule that each added dependency, layer or raised limit states a measured gain.
resource: packages/ardor/package.json
tags: [conventions, performance, size, dependencies]
---

ARDOR aims to be the lightest framework of its kind, so its weight is checked, not hoped for. Three
gates hold it: `make size-check` (the `size-limit` block of each `package.json`), the empty-import
probe in that same block, and the entry rules of `make layer-check`
(`scripts/checks/layer-boundaries.ts`).

## The dependency rule

Each added runtime `dependencies` or `peerDependencies` entry, each added layer (a wrapper, a store,
a provider, a build step) and each raised `size-limit` limit states in its pull request what
measurable gain it buys: bytes, milliseconds or a removed copy, with the number, on a `Gain:` line.
A raised limit is the measured size x 1.02, rounded up to 10 B, at most.

## How a budget is set

- Sizes are brotli bytes from `size-limit` with `@size-limit/preset-small-lib`.
- Every row of a package carries one `ignore` list: the package's `peerDependencies` plus the
  `@venizia/ardor-*` packages it depends on. A row measures the package's own code only.
- Budget = measured size x 1.02, rounded up to 10 B. An existing limit already within 3% above the
  measured size is kept.
- A limit changes only together with this table.

## Budgets per entry

| Package | Entry | File | Limit |
|---|---|---|---|
| kernel | `.` | `dist/index.js` | 11 870 B |
| kernel | `./repository` | `dist/repositories/index.js` | 380 B |
| kernel | `./testing` | `dist/testing/index.js` | 1 670 B |
| react | `.` | `dist/index.js` | 4 620 B |
| admin | `.` | `dist/index.js` | 15 590 B |
| ardor | `.` | `dist/index.js` | 5 770 B |
| ardor | `./host` | `dist/host/index.js` | 6 530 B |
| ardor | `./remote` | `dist/remote/index.js` | 3 520 B |
| ardor | `./repository` | `dist/repository/index.js` | 350 B |
| ardor | `./testing` | `dist/testing/index.js` | 1 170 B |
| ardor | `./vite` | `dist/vite/index.js` | 1 850 B |

`./vite` is a Node entry run by the app's build, measured for weight only. Its `ignore` list must
hold `@venizia/ignis-boot` (the browser bundle of `size-limit` fails on `node:child_process`
otherwise), `vite`, `postcss` and `typescript`; all four are ardor peers.

## The empty-import probe

All four packages set `"sideEffects": false`. Each code entry has a second row with
`"import": "{}"` and `"limit": "1 B"`: an empty import must bundle to nothing, so a module-level side
effect added later fails `size-check`. The probe measures ARDOR's own code only.

## No barrel drags a heavy package into an entry

A tree-shaking bundle hides a barrel that re-exports a heavy package, while a consumer whose tooling
does not shake (a dev server, a test runner) still loads every file the entry reaches. So
`layer-boundaries.ts` walks each entry's relative imports through `dist`, with no bundler, and fails
naming the entry, the file and the specifier when any reachable file imports a forbidden package:

| Entry | Must not carry |
|---|---|
| kernel `.`, `./repository`, `./testing` | `react`, `react-dom`, `react-redux`, `@reduxjs/toolkit`, `ra-core`, `ra-i18n-polyglot`, `react-router-dom`, `@tanstack/react-query` |
| react `.` | `ra-core`, `ra-i18n-polyglot`, `react-router-dom`, `@tanstack/react-query`, `@venizia/ardor-admin` |
| ardor `./host`, `./remote` | `@venizia/ignis-kernel`, `@venizia/ignis-boot`, `@venizia/ignis-connectors`, `react-redux`, `@reduxjs/toolkit`, `ra-core`, `ra-i18n-polyglot`, `react-router-dom`, `@tanstack/react-query`, `@venizia/ardor-kernel`, `@venizia/ardor-react`, `@venizia/ardor-admin` |

A bare name also forbids its sub-paths. `make purity` stays the browser-builtin check.
