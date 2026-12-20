---
type: Playbook
title: Testing
description: How to run, write and verify tests across ARDOR packages, including the stub-backend and positive-control patterns.
resource: packages/kernel/src/__tests__/network/request.test.ts
tags: [testing, ci, bun, playbook]
---

ARDOR tests run on Bun's built-in test runner (`bun:test`), driven through Makefile targets so that local runs and CI runs execute the exact same command.

## Running tests

- One file: `make test TEST_PATHS=src/__tests__/path/to/file.test.ts` in the package directory, which keeps the preload and the cap.
- At most 10 tests run at once: every test command of this repository passes `--max-concurrency=10` (the bun default is 20; the preset `test` scripts do not), and a command typed by hand passes a value from 5 to 10.
- One package: `make test-kernel`, `make test-react`, `make test-admin`, `make test-ardor` (also `make test-scripts` for the gate scripts themselves). `make gates` is what the Test job of the release workflow runs, in one step (links, one copy of each @venizia package, build, lint, test, scripts, purity, catalog and, when `ardor` is among the packages, the preset smoke); `make gates GATE_PACKAGES="kernel react"` limits the per-package gates, as a resumed release does, and a test of `release-gates.test.ts` reads the list from `make -n gates`. `make gates` on a plain checkout cannot see what the Test job's catalog refresh moves (every IGNIS package to the highest line, a prerelease), and two dispatches failed on it (issue #434 and PR 437). `make gates-refreshed` replays the job in a scratch copy under `.agents/local/tmp` (a git repository of its own): `refresh-catalog.ts highest`, `bun install`, then `make gates` with the pinned `VULCAN_CMD` and `BUILD_MODE=prerelease`, then `make clean-install` (the four packages packed together and installed from the live registry: the Test job leaves it to the chain, but a peer range that mixes a prerelease with a stable one fails there with two copies of an IGNIS package, issue #488). It takes about four minutes; run it before every dispatch of a release. It reads the refresh commands and the VULCAN from the workflow, and `release/__tests__/gates-refreshed.test.ts` fails when the step is renamed or its block changes. What only exists on GitHub (the publish job, OIDC, the wait for a 200) is not replayed. See [Build, run, test](/overview/build-run-test.md) and [Makefile targets](/reference/makefile-targets.md).
- Everything: the `build-and-test` CI job chains build then all four package suites plus scripts, layer, surface and size checks.

`BUN_TEST_FLAGS` is an optional pass-through with no default: `make test-<pkg>` runs the package's `bun test` command (`make/project.mk`) with only the preload and `--max-concurrency=10`, which is the same command CI runs, so every test file of a package runs in one process against one global object. That matters for stereotypes: the list of decorated classes is not per application (see "Registration by stereotype" in [DI in the browser](/architecture/di-in-the-browser.md)), and `MetadataRegistry.getInstance()` anchors it on `globalThis`. An application registers only what its `artifacts()` and `features()` list, so a `@service()` class declared in another test file is not bound into it; it only shows in the "did not register" debug line. Pass `BUN_TEST_FLAGS=--isolate` (or `--parallel=<5..10>`, which implies `--isolate`; without a number it starts one worker per CPU core) when a test file needs a fresh registry - isolation gives each file a fresh global object, so tests inside one file still share it.

A test that decorates a class puts the list back with `restoreArtifactsAfterEach()` (`src/__tests__/support/artifact-registry.ts` in kernel and in admin, not published). Called inside a `describe`, it saves the list and the options of each class before every test and puts them back after, in the same order, because `artifacts.reset()` empties only the list and the options stay on each class. A listed class with no options makes it throw, naming the class; there is no default type.

## Adding a test

Follow [Testing conventions](/conventions/testing-conventions.md) for naming and structure. Put the `*.test.ts` file under the package's `src/__tests__/`, mirroring the path of the module it exercises. Use `describe`/`test` blocks from `bun:test`, and prefer small option-object helpers (`createService`, `createApplicationInfo`, `createRestDataProviderOptions` style factories) over duplicating construction logic across test cases - this mirrors the [Options objects](/conventions/options-objects.md) convention used in production code.

## Proving an application boots

`assertArdorApplicationBoots` (`@venizia/ardor/testing`) is the one test an app needs for "does it start": an unregistered injection, a missing provider or a feature loader that cannot load, or a key two features define, in any offered locale fails it, with no browser and no network. Its tests use a hand-written `BaseArdorApplication` fixture and bind services in `bindContext()`; they cover the incident shape (a service injecting a key nobody bound), a skip that matches nothing, an empty application, a second start of one instance, and `fetch` being replaced and restored on both paths.

## Positive control procedure

Before trusting a test that asserts a failure path or an error condition, temporarily break the code (or invert the assertion) and confirm the test actually fails. A test that always passes regardless of the implementation is worse than no test. This matters most for auth-recovery and no-auth-path tests, where a silently-vacuous assertion would hide a real security regression - see [Auth recovery](/architecture/auth-recovery.md) and [No-auth paths](/architecture/no-auth-paths.md).

## DOM setup

Kernel, react, admin and ardor each preload `src/__tests__/setup` (`setup/index.ts` in each) through `--preload` in the `make test-<pkg>` command; there is no `bunfig.toml` and no package `test` script, so run `make test-<pkg>`, never a bare `bun test`. The ardor package has no setup (its file holds only `export {}`, because its code under test is Node-only). Kernel tests run without a DOM, against a `localStorage` stub that setup file installs. React and admin tests run under happy-dom, with Bun's native networking (`fetch`, `Request`, `Response` and friends) restored after registration - see [Testing conventions](/conventions/testing-conventions.md). No setup file resets state between tests, so do it explicitly: use `afterEach` to clear `localStorage` and reset any module-level recording arrays between tests, otherwise state leaks across test cases and produces order-dependent failures. This is especially relevant for services keyed off `LocalStorageKeys` in the [DI in the browser](/architecture/di-in-the-browser.md) and [Header protocol](/architecture/header-protocol.md) paths.

## Stub backend pattern

For anything that issues real HTTP requests - notably `DefaultNetworkRequestService` and the [data provider pipeline](/architecture/data-provider-pipeline.md) - spin up a real local server with `Bun.serve({ port: 0, fetch: ... })` in `beforeAll`, capture its `server.port` into a `serverBaseURL`, and record every incoming request (method, pathname, search, headers, parsed JSON body) into an array the test assertions can inspect. A pluggable `serverHandler` variable lets individual tests override the response shape or status per request without restarting the server. Reset `serverHandler` to `null` and clear the recorded-requests array in `afterEach`. Stop the server with `await server.stop(true)` in `afterAll`. This avoids mocking `fetch` and instead exercises the real request/response cycle, which is what makes header propagation and auth-recovery retries trustworthy.

## Scratch files

A script, a docs script (`docs/wiki/scripts/check-snippets.mts`) or a test that needs a folder makes it with `makeScratch` (`scripts/scratch.ts`), which creates it under the gitignored `.agents/local/tmp`, and never with `os.tmpdir()`; it removes what it made. One exception is sanctioned: the preset smoke keeps the profile of its headless Chrome in a short folder made with `mkdtempSync` under `XDG_RUNTIME_DIR` (else the system temp folder) and removes it in a `finally`. Chrome puts a unix socket in the profile and aborts with "Socket path too long" past 107 characters, which a checkout under a deep home folder exceeds. Existing `com.google.Chrome.*` folders in the system temp folder are not deleted.

## What CI runs

Checks (`.github/workflows/ci.yml`, named CI before) runs on a pull request to `develop` or `main` and on demand (`workflow_dispatch`), never on a push - the rationale lives in that workflow's header comment. A push trigger ran it on every push, which meant a four-package release chain paid for four extra full runs. A newer push to a pull request cancels the older run (`concurrency` per pull request number). Its preset smoke job sets `CATALOG_TAG: highest`, as the release Test job does for a prerelease: the pair scenario then takes IGNIS at that dist-tag instead of `latest`, whose monorepo is older than the preset needs. Delete that env once the IGNIS stable is `latest`. A pull request whose head is `develop` (the sync to `main`) runs again on each push to `develop`, the newer run cancelling the older. It is a check, not a required one: only a required status check in a ruleset or in branch protection can make it block a merge. Every workflow runs on `ubuntu-26.04`, named rather than `ubuntu-latest`, so the OS under the release workflow changes only with a commit; GitHub-hosted runners have no Debian image.

Four jobs:

- **Source gates** (no build): `make catalog-check` (dependency catalog), `make vulcan-sync vulcan-doctor` (the VULCAN layout - a fresh checkout has no adapters, so sync runs first), `make okf-check-strict` (knowledge bundle: OKF conformance plus links, style, coverage, freshness and changelog `packages:`), `make purity-test` (browser purity probe), `make test-scripts` (the gate scripts' own tests) and `make wiki-links-check`.
- **VULCAN preset smoke** (parallel job): `make build-all`, then `make preset-smoke`.
- **Browser test (Chrome)** (parallel job, 15 minute limit): `make build-all`, then `make e2e-foreign` - `scripts/e2e/foreign.e2e.ts` drives the foreign examples in the runner's own Google Chrome. Firefox, Edge and WebKit are not in CI.
- **Build, test and lint**: `make build-all`, then `make test-kernel`, `make test-react`, `make test-admin`, `make test-ardor`, `make layer-check`, `make cycles-check`, `make surface-check`, `make size-check`, `make docs` and `make wiki-anchors-check` (dead `#fragment` links, read from the built html), `make atlas-smoke` (VULCAN's atlas serves this checkout over MCP; its symbol lookup reads the built types), `make lint-all`, `make purity` - one loop over the whole manifest, so this gate and a release read the same rows - and `make clean-install`. Every step after the build runs when the build succeeded, even if an earlier step failed (`!cancelled()`), so one run reports every red gate.

See [Build system](/process/build-system.md) for how these targets relate to the build pipeline, and [Debugging](/process/debugging.md) when a suite fails locally but not in CI or vice versa.
