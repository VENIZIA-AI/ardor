---
type: Playbook
title: Release and publish
description: How to run the manually-triggered Release workflow, which releases the ARDOR packages in one run, and validate it against a consumer before publishing.
resource: .github/workflows/package-release.yml
tags: [process, release, ci]
---

<!-- okf:generated:contents start -->
**Contents**

- [What triggers it](#what-triggers-it)
- [Driving a run](#driving-a-run)
- [Release order](#release-order)
- [The plan (kind, branch, promotion)](#the-plan-kind-branch-promotion)
- [Version line](#version-line)
- [Refresh the catalog before install](#refresh-the-catalog-before-install)
- [Gates, bump, publish, record](#gates-bump-publish-record)
- [GitHub Releases](#github-releases)
- [Trusted publishing (no npm token)](#trusted-publishing-no-npm-token)
- [The VULCAN preset (ardor only)](#the-vulcan-preset-ardor-only)
- [Consumer measurement](#consumer-measurement)
- [Changelog entry for a user-visible release](#changelog-entry-for-a-user-visible-release)
<!-- okf:generated:contents end -->

## What triggers it

The "Release" workflow (`.github/workflows/package-release.yml`; its file name and its job `NPM Release` are unchanged,
npm trusted publishing and the environments refer to them) is a `workflow_dispatch` only -
it never runs on push, tag, or PR. It is dispatched from the Actions tab, `gh workflow run`, or
`scripts/release/release.ts` (below). **One dispatch is one run: it releases every package it names, in
dependency order, at one version.** The inputs:

- `packages`: the packages of the run, comma-separated and in dependency order (`kernel,react,admin,ardor`, the default). A list out of order, with a repeat or with an unknown name fails before any build.
- `build_mode`: the semver bump - `patch`, `minor`, `major`, `prepatch`, `preminor`, `premajor`, or
  `prerelease` (default `prerelease`; `patch`, `minor` and `major` are stables and need `main`). A bump mode needs the named packages at one current version.
- `version` (optional): an explicit version, `x.y.z` or `x.y.z-pre`. When set it replaces `build_mode`
  (see [Version line](#version-line)).
- `issue` (optional): the issue number the release commits serve; each commit subject is prefixed `[#N]`.
- `label` (optional): the run title, filled in by `release.ts` (see below); leave it empty for a dispatch by hand.
- `heal_only` (optional): run only the `next` tag heal, publish nothing.

**The run title** is `Release · <label>`, for example `Release · 0.4.6-1 prerelease · kernel,react,admin,ardor · #450 · 207ce41`
(version, kind, packages, issue, short commit). A workflow names its run before the plan job exists, and an expression
can neither work these out nor cut a commit short, so `release.ts` works the label out (`ReleasePlan.labelOf`) and sends it,
and the plan job passes it to `release-plan.ts plan --label` (through a step env, never through the script text), which
refuses a label that is not the one it computes (`ReleasePlan.labelProblems`, which writes control and bidirectional characters as escapes in the log). The title cannot name a release the run does
not use (a version, kind, issue or commit); the packages are the ones dispatched. It is only what was sent until the plan job has passed, so a queued or refused run shows that. A dispatch by hand has no label: the title is `Release · <version or mode> · <packages> · #<issue> · <whole commit>`.
A heal-only run has no plan job, so it ignores a label: `Release · heal the next tags · <commit>`.
`release.ts` sends a label only to a branch whose workflow declares the input (`ReleasePlan.declaresLabel`): GitHub refuses
an input the ref's workflow does not know, so a stable dispatched on `main` before the Sync that brings the input is titled by
its inputs. The guards `dispatchedCommit` (C17) and `labelVerified` (C33) in `release-gates.test.ts` pin both.

**The dispatch names the ref.** GitHub runs a `workflow_dispatch` from the copy of the workflow on
the dispatched ref, checks out that ref, and validates the inputs against it. `gh workflow run`
defaults to the DEFAULT branch, `main`, so an unpinned run would build `main`: a prerelease dispatched there is refused by the plan job, and a stable needs it. `scripts/release/release.ts` passes `--ref develop` for a prerelease and `--ref main` for a stable, and a hand-run dispatch needs the right one
too. Every job checks out the dispatched commit (`github.sha`), never a branch name, and the run name carries it.

**The jobs of the workflow.** A release is four jobs, then the atlas pairs, and a heal is one.

| Job | Runs | What it does |
|---|---|---|
| `plan` | unless `heal_only`; `contents: read`, full history | `release-plan.ts plan --merge-trial`: the version, the kind, the npm tag, the IGNIS line (`catalog_tag`); refuses a pairing that may not run (see [The plan](#the-plan-kind-branch-promotion)); for a stable also checks its version folder, tries the merge back and outputs `develop_sha` and `changelog_base`. |
| `test` | after `plan` | The gates that need no registry credential: the workspace links and one copy of every `@venizia/*` package (`release-gates.ts links` and `single-copy`, right after the install: a workspace member that does not declare an IGNIS package itself gets the stable copy for its peer range, which excludes a prerelease, and the build then fails on two sets of inversion types), build, lint, package tests, repository script tests, purity, catalog, and the preset smoke against the pinned VULCAN when the run holds `ardor`: one step, `make gates GATE_PACKAGES="<the packages of the run>"`, which lists them in that order. For a stable with an earlier stable it then runs `bun node_modules/.bin/vulcan check changelog --history --base "$CHANGELOG_BASE"` (the plan's `changelog_base`, `ardor-v0.4.7` for 0.4.8) on the whole history. It refreshes the catalog with the plan's `catalog_tag`. It holds no secret and cannot write. |
| `approve` | only for a stable; after `plan` and `test` | The one human stop: environment `release-approval` (reviewer: the owner; branch: `main` only), `permissions: {}`, one `echo`. Its name carries the version. A prerelease skips it and nobody is asked. |
| `publish` | after `plan`, `test` and `approve` (skipped only for a prerelease) | Environment `npm-release` (no reviewers), `contents: write`, `id-token: write`. For a stable its first step stops the run when `main` is not at the dispatched commit or `develop` is not at the `develop_sha` the plan tested. It takes the plan's version and kind, never works them out again, and passes them to the chain with `--target-branch "$GITHUB_REF_NAME"`; the chain stops when they disagree. The `if` is written out so that a skipped `approve` on a stable stops the job. |
| `atlas-index` | after `plan` and `publish`, also when `publish` failed (the tags it pushed stand); `contents: write` only, no `id-token`, no environment; `continue-on-error`, so it never fails the run | Publishes the signed atlas pair of each tag the run pushed (`<package>-v<version>`, found in the clone: full history, every tag), with the installed VULCAN's `vulcan atlas index publish`, as `deploy-docs.yml` does, with the Actions secret `ATLAS_INDEX_KEY`, which only this job reads. The Actions token starts no workflow, so `deploy-docs.yml` never sees a release commit or tag; VULCAN's own release does the same for its one tag, as a step of its `publish` job; ARDOR has up to four tags and puts it in a job of its own, so the key never shares a job with `id-token: write`. One step for each of the four packages (the command takes one ref); a package the run did not tag has no step run. |
| `deploy-docs` | after `plan` and `publish`, also when `publish` failed; `actions: write` only; `continue-on-error`, so it never fails the run | Starts the docs deploy (`gh workflow run deploy-docs.yml --ref develop`) once the tags are pushed: the release pushes with the Actions token, which starts no workflow, and the version box of the changelog names the newest prerelease from the release tags. |
| `heal-next` | only for `heal_only`, on `develop` or `main` | Moves a stale `next` tag; publishes nothing. Same environment and `id-token` as `publish`. |

The clean-install gate is not in the `test` job: it installs the packages as they are after the bump. The chain runs it once, over the tarballs of the run, before the first publish. Workflow permissions are read-only; only `publish` and `atlas-index` have `contents: write`, and only `publish` and `heal-next` hold `id-token: write` and name `npm-release` (see [Trusted publishing](#trusted-publishing-no-npm-token)). There is no npm token in the workflow, and the one secret is `ATLAS_INDEX_KEY` (the key that signs an atlas pair), read by the four steps of `atlas-index` only. `bun`, Node and npm have exact versions and every action is pinned by its full commit with the tag in a comment: a bump is a deliberate pull request. `scripts/release/__tests__/release-gates.test.ts` reads the workflow and `release-chain.ts` as text and fails when one guard is removed (one mutation per guard, among them the job graph, the single approval, the publish condition, the branch check and the plan's merge trial); it stops accidents, not an author who removes the guard and the test together. Known limit: the `test` and `publish` jobs each refresh the catalog once, so the tested tree is the published tree only if no IGNIS version appears between them.

**The approval.** A prerelease needs none: the owner's dispatch is the only act. A stable waits for one approval on `release-approval`, given in the run on GitHub (`gh run view <id> --web`); nothing else waits after the click, not the chain and not the merge back. `release-approval` and `npm-release` are GitHub settings that only the owner writes, and the workflow line is what makes a job subject to them. Merge nothing into `main` or `develop` while a stable run is open: if either moves between the plan and the publish, the first step of `publish` stops it before anything is published, and the next dispatch needs a second click.

See [Monorepo layout](/overview/monorepo-layout.md) for how the packages map to
folders, and [packages/kernel](/packages/kernel.md), [packages/react](/packages/react.md),
[packages/admin](/packages/admin.md), [packages/ardor](/packages/ardor.md) for what each package is.

## Driving a run

`bun scripts/release/release.ts [pkg...]` plans one run, sends exactly one `gh workflow run package-release.yml`, waits for the run to finish, then reads the registry for every package of the plan and brings the local `develop` up to date once. With no package names the plan is all four. `--mode` defaults to `prerelease`; the script resolves a mode to an explicit version before it dispatches, so the plan prints the version the run will publish (`kernel,react,admin,ardor` at `0.4.6-0`). There is no prompt: without `--yes` the script prints the plan and the one dispatch and sends nothing, and `--dry-run` prints them without dispatching. The checkout may be on any branch, dirty or behind: the script fetches and reads everything it releases from `origin/<branch>` (the script itself is the checked-out copy). **The kind of the version picks the branch.** A prerelease (`prerelease`, `prepatch`, `preminor`, `premajor`, or a version with a prerelease part) is dispatched with `--ref develop`; a stable (`patch`, `minor`, `major`, or a version without one) with `--ref main`. The script reads the versions and the workflow files from `origin/<branch>`, so no local checkout of either branch is needed, and it refuses, with every reason, a pairing the plan refuses (a stable over a stable, a version that is not the promotion of a prerelease; see [The plan](#the-plan-kind-branch-promotion)). A stable then waits for one approval in the run on GitHub, and afterwards the script fast-forwards the local `develop`, which the workflow's merge back moved. When every package is already at the stable version but `main` is not in `develop`, the same version dispatched again runs only the merge back. Until the workflow and the chain of the stable flow are on `main`, a stable dispatch is refused by the preflight: `origin/main` holds no workflow that runs the chain. Naming packages resumes a run that stopped half way: it needs `--version`, plans the packages below it and leaves the ones already at it. After the run the script waits for a version that was not on the registry before the dispatch, so a stable release to `latest` verifies the same way as a prerelease to `next`. It refreshes and commits no table: atlas computes its release table from the
`<package>-v<version>` tags the run pushes, so there is nothing to regenerate (see
[Atlas MCP server](/reference/atlas-mcp.md)).

A run can wait in the queue behind another release (one at a time, repository-wide); the script keeps waiting, with no deadline, and says so on the first poll and every five minutes (`waitForCompletion` in `scripts/release/release-wait.ts`). The wait for each package's **tarball** to answer 200 (`HEAD` every 5 s for up to 15 minutes, each with its own `?t=<n>` because the CDN keeps a 404 for 300 s, then one on the plain URL) is the chain's, between the publish and the next package: the packument and the dist-tag are listed minutes before the tarball, and the next package's clean-install gate installs the one before it.

A release always goes through this script and the workflow: there is no way to publish from a developer machine.

## Release order

Because `admin` depends on `react`, `react` depends on `kernel`, and `ardor` bundles all three, the
packages of a run release in dependency order: **kernel, then react, then admin, then ardor**. Releasing
out of order means a downstream package builds against a stale floor for its own dependency, and the
catalog refresh below cannot invent a published version that does not exist yet.

## The plan (kind, branch, promotion)

`bun scripts/release/release-plan.ts plan --packages <list> (--version <x.y.z> | --mode <mode>) --ref <refs/heads/...>` decides, before anything is built, what a dispatch would release and whether it may. `ReleasePlan.plan` is the tested core; the command adds the reads of the repository and the registry.

| Rule | Detail |
|---|---|
| Kind | A version with a prerelease part is a prerelease (npm tag `next`, IGNIS line `highest`, no approval). Any other is a stable (`latest`, IGNIS `latest`, one approval). |
| Branch | A prerelease runs only from `refs/heads/develop`, a stable only from `refs/heads/main`. Any other ref is refused. |
| Promotion (main only) | A stable bump mode (`patch`, `minor`, `major`) needs every package at a prerelease. An explicit stable version `X` needs every package at a prerelease whose `patch`, `minor` or `major` increment is `X`, or already at `X` (a run that stopped half way). A stable nobody tested on `next` is refused. |
| One version | The four packages share one version: a mode over packages at different versions is refused. All four already at the version is an empty plan, which is accepted. |
| Version folder (stable) | A stable needs `changelogs/<version>/log.md`: the folder belongs to the four packages together. A missing folder is refused with its path. The `released:` stamp is dry-run (`ReleaseStampText.problemOf`): a folder that already says `released:`, or a `log.md` with no frontmatter, is refused. A run whose `ardor` is already at the version made the stamped release commit earlier: it accepts that date and stamps nothing. |
| IGNIS stable first | For a stable, the tag of the prerelease (`ardor-v<version>`, the last tag of its run) carries a `built on: <package>=<version>, ...` line. The plan refuses when a listed package has no `latest`, or a `latest` below the version in the line, or when the tag has no such line (a prerelease made before the line existed: publish a new one). |

The command prints `plan: <version> (<kind>) from <target> on <ref>`, writes `version`, `kind`, `npm_tag`, `catalog_tag`, `develop_sha` and `changelog_base` (the previous stable `ardor-v*` tag, empty for a prerelease) to `GITHUB_OUTPUT` and a summary to `GITHUB_STEP_SUMMARY`, and prints every reason with `ERROR |` before it exits 1. With `--merge-trial`, a stable also rehearses the merge back (see below) and `develop_sha` holds the head of `develop` it read. The `plan` job runs it with `--merge-trial`, and the chain writes the `built on:` line into every tag.

### The merge back into develop

After a stable, `main` holds the release commits and `develop` does not, so `main` is merged back into `develop`. The script is `scripts/release/merge-back.ts`, copied from VULCAN (`fe4c6771`, header names it); a defect is fixed in VULCAN first. ARDOR changes the scratch root (the runner temp folder, else `.agents/local/tmp`) and stamps the folder of `ardor`. The publish job copies the file alone to the runner, so it has no relative import (a test runs a copy from an empty folder), and the stamp rules live in it (`ReleaseStampConstants`, `ReleaseStampText`): `stamp-release.ts`, the plan and the trial take them from there.

- **`trial`** runs in the plan job, before the approval. In throwaway worktrees it makes the release commit the run would make (the four manifests at the version, `bun.lock`), merges it into `develop` and reports. When this run makes the release commit of `ardor`, that commit also carries the `released:` stamp, so a conflict the stamp causes stops before the approval. The checkout is untouched. `--versions kernel=X,react=X,admin=X,ardor=X` names the four packages; each manifest needs a two-space top-level `"version"`.
- **`apply --from <commit> --repo <worktree of develop>`** runs in the publish job, from a copy of the script taken from the dispatched `main` checkout, so no file of `develop` (a `bunfig.toml`, a `.env`) configures it.
- **The conflict rule.** A conflict is resolved only when it is the `version` field of a `package.json` (the semver-greater wins: stable `0.4.9` beats `0.4.9-3`, `0.4.10-0` beats `0.4.9`) or `bun.lock`, which is regenerated after the manifests and checked to differ from `develop`'s only in workspace versions, or the `released:` line of a version folder's `<X.Y.Z>/log.md` (the line is taken off the three sides, the rest merged, the line put back last; a base already released or the two sides on different dates stop it). Only a `log.md` directly in a version folder of the changelog folder named by `knowledge.changelogs` in the manifest goes through that rule: no other file of the folder, and no `<X.Y.Z>/log.md` elsewhere in the repository. Anything else stops the merge, names the file, and leaves the checkout as it was. Nothing is force-pushed.
- **`sync-pr.ts`** cuts the Sync (`open --tag ardor-v<prerelease>`, a real tag only; it reads the version at the tag from `packages/ardor/package.json`) and `verify` checks the tree of `main` equals the tree of the tag. The Sync PR body ends with one `Closes #N` for each issue the commits it brings serve (the leading `[#N]` tokens of their subjects): feature PRs say `Refs #N`, and only the Sync PR, which merges into `main`, closes issues. It pushes a branch and opens a pull request, so it runs on the owner's word.

## Version line

ARDOR and IGNIS share a minor version (Phat's decision, 2026-10-20): ARDOR `X.Y.*` peers IGNIS `^X.Y.0`, so a new IGNIS minor means a new ARDOR minor of the same number, even when that skips one (ARDOR goes 0.1.5 to 0.3.0 with IGNIS 0.3.0, never through 0.2). Patches move independently on each side. `@venizia/vulcan` and `@venizia/dev-configs` version on their own lines. The four ARDOR packages release together on one version, so a minor release is `kernel`, `react`, `admin` and `ardor` at the same number.

`build_mode` only offers the semver bumps (`patch`, `minor`, `major`, the `pre*` forms), and a plain `minor` from 0.1.5 gives 0.2.0, so a release to a given number takes the explicit `version` input: the workflow's `version`, `bun scripts/release/release.ts --version 0.3.0`. `--version` overrides `--mode`. With `--version` the plan holds every package still below that version, in dependency order; a package already at it is left alone, so a run that stopped half way runs again for the rest. The version must be semver and above the package's current one, or the run stops before any build. The rule - the parsing and the dist-tag - lives in `scripts/release/release-version.ts`, which the workflow calls (`scripts/release/release-version.ts target` and `tag`) and `release.ts` imports; `scripts/release/__tests__/release-version.test.ts` covers it. A stable version publishes to `latest`, one with a pre-release part to `next`. Both jobs resolve the one version of the run in a `Plan the run` step (`scripts/release/release-plan.ts resolve`, which reads the manifests of the named packages) before the install, so a malformed version, a package above it, or packages at different versions under a bump mode fail before anything is built.

## Refresh the catalog before install

Each of the `test` and `publish` jobs runs the version-refresh step once, **before** `bun install`, and
across the **whole workspace**, not just the packages being released:

```
bun scripts/build/refresh-catalog.ts highest
```

- Before the install: the refresh rewrites the `@venizia/*` entries of the root catalog to the highest
  published line. An install that ran first has already resolved the old ranges, so the build would
  compile against a package one release behind.
- Across the whole workspace: the root catalog owns every `@venizia/*` range outside the repository, so
  one refresh covers every package.
- A prerelease run tracks the highest published line, prerelease included, because a run in progress
  needs the just-published prerelease of an earlier package before the later package's own release
  runs; a stable run tracks `latest` (the plan's `catalog_tag`).
- This applies to dependencies outside the repository. The packages of THIS repository name each
  other as `workspace:*` (react -> kernel; admin -> kernel and react; ardor -> all three), which
  `bun pm pack` writes as the
  sibling's own version: `@venizia/ardor` X needs `ardor-*` X exactly. A caret here let a fresh install
  of 0.1.4-3 pull 0.1.4-4 of the others and break (issue #85). `scripts/release/__tests__/sibling-versions.test.ts`
  pins it: the manifests, and the packed manifest of every package.
- Every workspace member declares the IGNIS packages it builds on as `catalog:` devDependencies, next to the
  peer range. A peer range with no prerelease part (such as `^0.4.1`) never matches `0.4.5-0`: a member
  that lists the package only as a peer gets the stable copy from bun, beside the prerelease the other
  members use, and two copies of inversion are two sets of types (run 40903260601, issue #434). The Test
  job runs `release-gates.ts single-copy` right after the install; it walks what the root and each
  member resolve and names the member that holds the older copy. The members are the folders the
  `workspaces` field of the root `package.json` lists (`packages/*` here, `apps/*` and `libs/*` in a
  consumer), so it takes any folder and any layout: a consumer of ARDOR runs the same command in its
  own checkout, `bun scripts/release/release-gates.ts single-copy` (issue #443). Each version is also
  checked against `bun.lock`: one the lock does not hold (and that is no workspace link) is a symlink an
  older install left in a member's `node_modules`, which `bun install` does not prune. It is marked
  `stale install` and the advice is a clean install, not a declaration; a version the lock holds keeps
  the catalog advice (issue #445).
- `make gates-refreshed` replays this refresh, the install and `make gates` in a scratch copy of the tree, then `make clean-install` (the four packages packed together and installed from the live registry, which the Test job does not run: a peer range that mixes a prerelease with a stable one gives two copies of an IGNIS package there, as in issue #488); run it before every dispatch (see [Testing](testing.md)).

## Gates, bump, publish, record

The workflow follows IGNIS's release workflow, step for step: gates first, then the bump, then the
publish, and only then any git write. The `publish` job does its own setup (checkout, Node, bun, the branch check of a stable, npm, the catalog refresh, the install) and then runs one step, `bun scripts/release/release-chain.ts`, which holds every per-package command as data (`ReleaseChain.plan`), so a test reads the exact sequence and can fail each step (`scripts/release/__tests__/release-chain.test.ts`). The gates are in `scripts/release/release-gates.ts` (tested in
`scripts/release/__tests__/release-gates.test.ts`); the chain calls its command line, and
`scripts/preset/preset-smoke.ts` imports the same functions.

**Before anything runs**, the chain reads each package fresh (the registry with `--prefer-online`, and `git ls-remote` for the tag): a package whose manifest and registry and tag are all at the version is skipped; a manifest at the version that is not on npm stops the run before anything changes, and the report names the repair. A version on npm while the manifest is below it (published by an earlier dispatch whose release commit never landed) is only bumped and recorded, never published twice; a manifest at the version and on npm without its tag only gets the tag, on the release commit found in the history.

**Phase A, before the first publish, for every package of the run** (see [Build system](/process/build-system.md) and [Makefile targets](/reference/makefile-targets.md)):

1. `release-gates.ts links` - every ARDOR sibling the package declares resolves to this workspace, not to a registry tarball. (The Test job also runs `single-copy`, once, before the build: see the catalog refresh section.)
2. `make <package>` - the build.
3. `release-gates.ts artifacts` - every file the package's `exports` map names exists (derived from the map, never a hand-written list).
4. `release-gates.ts pack` - the tarball is packed once, as a check before any mutation (the tarball that is published is packed again in phase P).
5. `release-gates.ts protocols` - its manifest has no `catalog:` or `workspace:` left.
6. `release-gates.ts registry` - every runtime dependency can be installed (some published version satisfies its range). The packages of the run are named in `--chain-released` and checked against their workspace version, because npm can take minutes to list a sibling the run publishes seconds earlier.

For a **stable** a seventh check follows `protocols`: `release-gates.ts stable-deps <packed manifest>` fails when a non-ARDOR `@venizia/*` range has a prerelease part (a stable never ships an IGNIS prerelease). The run also stops before it builds when its version, its kind and its branch disagree with each other or with the plan job (`--plan-version`, `--plan-kind`, `--target-branch`): a stable is released from `main`, a prerelease from `develop`.

The preset smoke for `ardor` is not a step of the `publish` job: the `test` job runs it first (below). A phase A failure publishes nothing.

**Phase P, prepare every package, publish nothing** (the first package also makes the tarball folder, because `bun pm pack --filename` does not). For each package of the run, in order:

1. `npm version <version> --no-git-tag-version --workspaces-update=false` inside the package folder, then (ardor) `bun scripts/preset/vulcan-preset.ts`, and for a stable `release-gates.ts stable-deps packages/ardor/dist/presets` (the preset names only stable versions). Every package is bumped before the preset names their versions.
2. **Pack the tarball to publish.** `bun pm pack --quiet --filename <tarballs>/<package>.tgz` (one folder, `.agents/local/tmp/release-tarballs`, absolute because npm reads a relative `.agents/x/y.tgz` as a package spec), after the bump and the preset write so it carries both. Its manifest goes through `release-gates.ts protocols` and must carry the version this run releases, and every ARDOR sibling it pins must be exactly the version that sibling has in the workspace now (bun writes that into the tarball, so a different pin means the pack did not see the bump) and must not be a package released after it. The sha256 of the file is recorded.

Then **one clean-install gate** for the whole run: `bun scripts/checks/clean-install/cli.ts kernel react admin ardor` packs the packages again from the tree and installs them into empty sandboxes (hoisted and isolated) with each other as local tarballs, so no sibling is read from the registry and nothing has to be served yet, and imports every entry with Bun, Node ESM and a browser build. A package that an earlier dispatch already published is not in the list, so it is read from the registry: the chain waits until its tarball answers before the gate runs. Nothing is published until all of phase P has passed: a stop here leaves npm as it was.

**Phase B, publish every package, in order, and wait for nothing.** For each package: the sha256 of the tarball is checked against the recorded one (a changed file stops the run), then **publish first**: `npm publish <tarball> --access public --tag <npm tag> --ignore-scripts --provenance`, where the tag is `latest` for a stable version and `next` for one with a pre-release part (`scripts/release/release-version.ts tag`). Before the call each ARDOR sibling the packed manifest pins must already be published by this run (an earlier package of the run) or be on npm (a package outside the run). The package is marked "publish attempted" before the call, because a publish that succeeds and loses its response still leaves npm holding the version. There is no `bun publish`, no token and no `NODE_AUTH_TOKEN`: the job signs in with its OIDC identity and npm writes the provenance. The registry lists a version before its tarball answers, and that is why no package waits here: a dependent package needs its sibling accepted by npm, not yet served. In run 41413104236 (0.4.7-1) the wait took about 5 minutes 3 seconds for each of the four packages, 20 of the 22 minutes of the chain.

**Phase R, record each published package, in order** (the first package that gets a release commit also makes the branch `release-<run id>`):

1. Wait until the tarball answers 200 (`waitForTarball`). The first wait absorbs most of the lag: the others were published seconds after it, so their waits end soon after. A tag still means installable.
2. `release-gates.ts tag-highest --published <name>@<version>` (non-fatal, over OIDC) runs `npm dist-tag add` for `highest` only when the version is semver-greater than the current `highest`: a stable `0.4.9` published after `0.4.10-0` leaves it alone. Then **the `next` tag is kept at or above
   `latest`** for every `@venizia/ardor*` package, not only the one released (`release-gates.ts heal-next --published <name>@<version> --tag <tag>`;
   a missing or semver-lower `next` is moved to `latest`; non-fatal and loud). The package just published is passed
   in and counts as the current value of its tag: npm can serve the old tags for minutes after a publish, and the
   first live release (ardor 0.3.1) moved `next` to the stale `latest` it read back. The other packages are read from the registry. Phat's rule: `bun add pkg@next`
   never installs something older than `bun add pkg`. A failure of either is a warning in the report, never a stop.
3. Commit `package.json` AND `bun.lock` with `chore(<package>): release v<version> [<version>]` (prefixed `[#N]` when the `issue` input is set). The lockfile is re-synced in a scratch copy of HEAD
   (`bun install --lockfile-only`), so the committed lock matches the bumped manifest without the
   refreshed ranges of the build leaking into the commit. Push `HEAD:<target branch>` (`develop` for a prerelease, `main` for a stable). **The chain never rebases:** a push rejected because the branch moved stops the run, since a rebase would pull commits the tests never saw into the tree that later packages are built and published from.
   In a stable, the release commit of `ardor`, the last of the run, also runs `stamp-release.ts --version <version> --date <today>` after the relock: it writes `released: <date>` as the last frontmatter line of `changelogs/<version>/log.md`, and the commit adds that file. The same date again writes nothing; another date is refused. A package that only lacks its tag makes no commit and stamps nothing. The folder is frozen from then on. `develop` never writes `released:` itself: the line is the release commit's, and a folder `develop` dated would stop the merge back when the publish lands on another UTC day. The plan and the merge trial date the stamp on the day they run and the release commit on its own day: the merge back reads the date from the release commit, so a run that crosses midnight UTC between the approval and the stamp resolves the same way.
4. Create and push an annotated tag `<package>-v<version>`, tried three times, 10 s and 20 s apart. Its message is `<name> v<version>` and a line `built on: <@venizia/* catalog entry>=<version>, ...`, read from the refreshed catalog with the range prefix (`^`, `~`) dropped: the stable plan reads that line of the prerelease it promotes to check that IGNIS has a stable at least as new.

A stop in phase P publishes nothing. A stop in phase B (a failed publish or a changed tarball) still runs phase R for the packages already published, so git keeps up with npm as far as it can, and then reports the stop; the same version dispatched again records the rest. A stop in phase R reports the package that stopped and the ones still waiting for their record. The dispatch again is the repair in every case: the chain classifies each package fresh (above) and does only what is missing.

**Phase C, a stable only: the merge back.** After the last package is tagged (or when every package was already released), one run-level step merges `main` back into `develop`. It fetches `develop` and is **skipped** when `develop` already holds the last release commit. Otherwise it adds a throwaway worktree of `origin/develop`, copies `scripts/release/merge-back.ts` from this checkout, runs `apply --from <last release commit> --repo <worktree>` (see [The merge back into develop](#the-merge-back-into-develop)), pushes `HEAD:develop` from the worktree and removes it. A rejected push stops the run; nothing is rebased or forced.

After a stop in phase P or B git equals the registry as far as the run got: every published package has its commit and its tag, or the stop was in the record and the report names the package that waits. One run leaves one commit and one tag per package.

**When a run stops**, nothing is repaired by force; the same version dispatched again does what is missing. The chain writes the state of every package to a file after each step and the last step of the job, `Report the run`, runs `release-chain.ts report` with `if: always()`: it prints the report and adds it to the step summary, also when the job was cancelled or timed out. The report names the package, the step, the packages already done and the repair for one of five states: nothing published (fix the cause and dispatch the same version again); a publish attempted with an unknown outcome (confirm with `npm view <name> versions`); published but not committed or not pushed (dispatch the same version again: the chain bumps it and records it without a second publish; or by hand, bump the manifest, or pull and push); committed and pushed but not tagged (dispatch the same version again: the chain writes the tag on the release commit; or create it by hand), with the line "Published and not yet recorded in git" naming the other packages that wait for their record; and, for a stable, **"Report - published, merge back not done"**: every package is released and tagged, only the merge back is missing, and the report gives the repair (dispatch the same version again, which runs only the merge back, or the three commands by hand). Every report names the branch the run pushes to. The workflow never force-pushes `develop` or `main`. The state file also records `mergeBack` (`none` until it is done or found already done).

Only one release runs at a time (`concurrency: npm-release`). A dispatch with the `heal_only` input runs just the
heal (a second job, `Heal next tags`): it publishes nothing, ignores the other inputs, and is how
a stale `next` is fixed by hand. It moves a dist-tag, so it is a trusted-publisher action too: the same environment, `id-token: write` and `contents: read`, and the same exact npm.

## GitHub Releases

A stable run makes one GitHub Release. A prerelease makes none (the owner's rule, 13/11): it is on npm under `next` and in git, and the script says `skipped` and exits 0 without calling `gh`. The step `Create the GitHub Release` of the publish job runs `scripts/release/github-release.ts create --version "$PLAN_VERSION" --kind "$PLAN_KIND" --packages "$PACKAGES"` after the chain. It is a port of VULCAN's S9 and #949.

| | A stable |
|---|---|
| The tag | the tag of the last package of the run: `ardor-v<version>` for a full run, the umbrella |
| Title | `ARDOR <version>` |
| Flag | Latest only for a run that ends in `ardor` and only when no higher stable `ardor-v*` tag exists |
| Body | `changelogs/<version>/log.md` as the tag holds it, without its frontmatter, then the four live packages |
| Empty body | `No change for users of the packages in this release.`, then the packages |
| Asset | `migration-<version>.yaml`, the folder's `migration.yaml`, when it holds a block (not when absent, empty or `{}`) |

A stable that is not Latest is created with `--latest=false`, so a run of the first packages never moves Latest. The notes logic is `scripts/release/release-notes.ts`, one file that imports nothing (the publish job installs nothing). It is the logic of `vulcan migrate notes --version <x>`, and `release-notes.test.ts` checks that both print the same body for every folder, the real `0.4.7/log.md` among them. Only `<changelogs>/<version>/log.md` and its `migration.yaml` are read, and the version must be plain semver. A run that does not end in `ardor` does not read the folder: its notes are the dated entries added since the previous stable of its last package, and its `Packages` list is the packages of the run.

A tag that already has a Release is skipped; so is a tag that is not on the remote (the chain stopped before it, or an earlier run made it: a re-dispatch after a failed Release step makes the missing Release). Only a 404 means that: another answer of GitHub (a missing right, a server error) is a failure in the summary. A tag whose version is not plain semver (`ardor-v9zzz`) names no version, and a version that is not plain semver is refused. Notes are cut at 100000 characters and keep the `Packages` list. The step is `continue-on-error`, bounded to 5 minutes, runs even when the chain stopped (the tags it made stand) and uses the job token: a failure is written to the run summary and never fails or undoes a publish. The script never touches the `atlas-index` release. `--dry-run` prints the tag, whether it would be Latest, where the notes come from, the asset and the notes, and writes nothing.

The guard `githubRelease` (C34) in `release-gates.test.ts` pins the step, and the guards `changelogHistoryForAStable` and `chainStampsTheFolder` pin the history check (with the `make codemod-bin` step before it) and the stamp; `github-release.test.ts` runs the script on a real repository with a stand-in for `gh`. The workflow runs only in Actions: the first stable after this change is the first real run of the stamp, the folder notes and the history check.

## Trusted publishing (no npm token)

The workflow holds no npm token. npm exchanges the identity of the `release` or `heal-next` job for a short-lived credential, which needs three things in the workflow and one on npmjs.com:

- **In the workflow.** The environment `npm-release` on `publish` and `heal-next` (its ref rule, develop and main, is a GitHub setting that only the owner writes; it has no reviewers: a prerelease needs none, and a stable's one approval is the `approve` job's on `release-approval`; the workflow line is what makes the job subject to the rule), `id-token: write` on both and on nothing else, and an exact npm of at least 11.21.0 (11.5.1 can publish, 11.21.0 is the first that can move a dist-tag over OIDC; the npm that ships with Node 24 is older), installed and asserted next to an exact Node.
- **On npmjs.com.** Each of `@venizia/ardor-kernel`, `@venizia/ardor-react`, `@venizia/ardor-admin` and `@venizia/ardor` has a **trusted publisher** (package Settings, Trusted Publisher, GitHub Actions): organisation `VENIZIA-AI`, repository `ardor`, workflow filename `package-release.yml`, environment `npm-release`, and the allowed actions `npm publish` and `npm dist-tag`. The owner makes the entries; npm does not validate one when it is saved, so a typo shows only at the first publish, and an entry that has seen no successful publish within two days expires.
- **In each `package.json`.** `repository.url` must match this repository (`git+https://github.com/VENIZIA-AI/ardor.git`, with the package `directory`), and the repository and the packages must be public. Provenance is then automatic and npmjs.com shows "Built and signed on GitHub Actions".

A failed first run is safe: nothing is published before the first package authenticates. The repository secret `NPM_ACCESS_TOKEN` is already deleted, so there is no token to fall back to: the four trusted-publisher entries are all the owner still has to make before the first release. After a release has passed, the owner may set each package's Publishing access to "Require two-factor authentication and disallow tokens". `scripts/release/__tests__/release-gates.test.ts` keeps the workflow side: no token in any form and no secret, the environment and `id-token` where they belong, `npm publish --provenance` of a tarball packed by `bun pm pack`, the sha256 check before the publish, exact Node and npm, and that npm is installed before the first step that uses it. `scripts/release/release.ts` refuses to dispatch when the workflow no longer runs the chain, or the chain no longer packs with bun and publishes with a provenance. VULCAN's own release workflow (#537) is the model.

## The VULCAN preset (ardor only)

Only the `ardor` release carries a preset. `make preset-smoke` runs in the `test` job, before the `publish` job and so before any bump (it packs the packages and checks an app created from the packed preset), and `bun scripts/preset/vulcan-preset.ts` writes `packages/ardor/dist/presets` in the chain, after the bump and before the pack. The smoke runs the VULCAN the root `package.json` pins (the workflow sets `VULCAN_CMD` to `bun x @venizia/vulcan@<that version>`; `preset-smoke.ts` defaults to the same), never `latest`. A VULCAN bump moves the pin in four places in one change: the root `package.json`, the lockfile, `VULCAN_CMD` and the commit with its `# v<version>` comment of the VULCAN action in the `atlas-index` job of `deploy-docs.yml` (the guards and `docs-workflow.test.ts` read them). A 404 on a `@venizia` tarball just after a publish is registry lag, and the smoke retries only that, six tries over about five minutes. Details: [ardor](/packages/ardor.md).

## Consumer measurement

Before trusting a release chain, measure the downstream consumer - a project that uses Venizia - rather than relying on the package's own test suite alone:

1. Symlink the consumer's `node_modules` entries for `@venizia/*` packages to the freshly built
   `packages/<name>` folders, keeping every other dependency pinned to the consumer's own resolved
   versions (mismatched `react` or other shared trees inside one program produce runtime errors that
   have nothing to do with the release).
2. Run `tsc --noEmit` for each consumer app against that symlinked tree.
3. Any new type error introduced by the release must map to an intentional, documented breaking
   change - see [Design decisions](/overview/design-decisions.md) and
   [Application lifecycle](/architecture/application-lifecycle.md) for what a compatible
   `IGNIS`/`Application` surface looks like. An undocumented error is a signal to fix the package,
   not the consumer.

## Changelog entry for a user-visible release

A release that changes what a user of the published packages sees or can use needs an item in the
`changelogs/<X.Y.Z>/log.md` of its version describing what changed and what to do about it, before or alongside
the version bump commit. This is what
lets a later `tsc` error in the consumer be traced back to an intended change instead of a regression. A
release of internal work only (release tooling, CI, refactors, tests) has no entry: see
[Writing a changelog entry](/process/writing-a-changelog-entry.md) for what counts. See
[Git workflow](/process/git-workflow.md) for where that entry lives in the commit flow and
[Testing](/process/testing.md) for the test expectations a package must meet before it is a release
candidate.
