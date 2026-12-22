<h1 align="center">
  <a href="https://ardor.venizia.ai">
    <img src="../docs/wiki/content/public/readme/ardor-scripts.webp" alt="ARDOR scripts - Release, preset, browser test and check tooling of this repository." width="100%">
  </a>
</h1>

Root tooling of the ARDOR monorepo, grouped by purpose. Each group keeps its tests in its own
`__tests__/`. `scripts/tsconfig.json` type-checks all of it (`make lint-scripts`). The wiki's own
VitePress scripts are not here: they live in `docs/wiki/scripts/`.

| Group | Script | What it does | Called by |
|---|---|---|---|
| `release/` | `release.ts` | Plans one release run, sends the one dispatch of the Release workflow (with the run title as its `label`), then checks the registry and pulls | `make release`, `make release-plan`, `bun scripts/release/release.ts` (dry run first) |
| `release/` | `release-plan.ts` | What one run releases: the packages in dependency order and the one version (`resolve`), its kind, branch and promotion, and for a stable its version folder and `changelog_base` (`plan`), and the dispatch | `release.ts`, `package-release.yml`, step "Plan the run" |
| `release/` | `release-chain.ts` | Releases the packages of a run in order: the checks, then per package the clean-install, bump, pack, publish, wait, commit, push and tag, and in a stable the `released:` stamp in the release commit of `ardor`, then for a stable the merge back of `main` into `develop`; `report` prints the stop report from its state file | `package-release.yml`, steps "Release the packages" and "Report the run" |
| `release/` | `merge-back.ts` | The merge back of a stable: `main`, with the release commits, flows into `develop`. `trial` rehearses it in throwaway worktrees (the plan job), `apply` makes it; it also holds the `released:` stamp rules, since the publish job copies it alone. Copied from VULCAN | `release-plan.ts` (`plan --merge-trial`) |
| `release/` | `github-release.ts` | The GitHub Release of a stable run: one Release on the tag of the last package it released (`create --version <v> --kind <kind> --packages <dirs> [--dry-run]`), Latest only for the newest stable, notes from `changelogs/<version>/log.md` with `migration-<version>.yaml` attached when it holds a block; a prerelease makes none. Ported from VULCAN | `package-release.yml`, step "Create the GitHub Release" |
| `release/` | `release-notes.ts` | The notes of a version folder (the `log.md` body, then the packages) and whether its `migration.yaml` holds a block; imports nothing, same logic as `vulcan migrate notes` | `github-release.ts` |
| `release/` | `stamp-release.ts` | Writes `released: <date>` as the last frontmatter line of `changelogs/<version>/log.md` (`--version <X.Y.Z> --date <YYYY-MM-DD>`); refuses another date | `release-chain.ts` (the release commit of `ardor` in a stable) |
| `release/` | `sync-pr.ts` | The Sync PR: `main` takes the exact commit of the prerelease tag the downstream project's gate passed (`open --tag ardor-v<x>`), then `verify` checks the trees are equal; the body closes the issues the commits serve. Copied from VULCAN | run by hand on the owner's word |
| `release/` | `release-verify.ts` | After a run: the registry holds a new version of every package, then `develop` is pulled | `release.ts` |
| `release/` | `release-version.ts` | The release version (a semver bump or an explicit one) and the dist-tag rule | `release-plan.ts`, `release-chain.ts`, `package-release.yml`, step "Plan the run" |
| `release/` | `release-wait.ts` | Waits until a published tarball answers 200, and for a run to complete (a run that waits is waited for, and reported) | `release-chain.ts` (the tarball), `release.ts` (the run) |
| `release/` | `release-gates.ts` | The gates between build and publish: artifacts, links, `single-copy`, pack, protocols, registry, `stable-deps`, and the `next` and `highest` tags | `release-chain.ts`, `package-release.yml`, `preset/preset-smoke.ts` (imports it) |
| `release/` | `gates-refreshed.ts` | `make gates` after the Test job's catalog refresh, then `make clean-install`, in a scratch copy of the tree under `.agents/local/tmp`; the refresh commands and the VULCAN come from the workflow | `make gates-refreshed` (before every dispatch) |
| `preset/` | `vulcan-preset.ts` | Writes the VULCAN presets (`presets/app`, `presets/lib`) into `packages/ardor/dist/presets` with exact versions | `make preset-build`, `release-chain.ts`, `preset-smoke.ts` |
| `preset/` | `preset-smoke.ts` | Creates an app and a library from the packed preset and runs their checks | `make preset-smoke` (CI, release workflow) |
| `e2e/` | `foreign.e2e.ts` | The foreign-host and foreign-remote examples in Chrome: starts the remote (build + preview, then dev) and the host, then checks the token over IPC, the theme event, the scoped CSS, the portal dialog, 100 hide and show cycles and dev = preview | `make e2e-foreign` (CI, job "Browser test (Chrome)") |
| `e2e/` | `remote.e2e.ts` | A remote in another framework (`E2E_REMOTE`: vue, svelte, preact) beside the React remote in the foreign host, in one engine (`E2E_ENGINE`): the channel both ways, the scoped CSS equal to the React remote's, 100 show and hide cycles | `make e2e-vue`, `make e2e-svelte`, `make e2e-preact` (CI, Chrome) |
| `e2e/` | `engine.ts` | Launches the engine `E2E_ENGINE` names (Chrome, Chromium, Edge, Firefox, WebKit) for `frame.e2e.ts` and `remote.e2e.ts` | those two |
| `checks/` | `layer-boundaries.ts` | No package imports a layer above it | `make layer-check` (CI) |
| `checks/` | `catalog-scope.ts` | A `@venizia/*` dependency is `catalog:`, `workspace:` or one exact version, never a range | `make catalog-check` (CI, release workflow) |
| `checks/` | `atlas-smoke.ts` | Proves the atlas MCP server answers over this checkout | `make atlas-smoke` (CI, build job) |
| `checks/` | `purity/manifest.ts` | The claims only: which entries are browser-pure and what each leaves external. The engine is `devz check purity` | `make purity`, `make purity-<pkg>` (CI, release workflow) |
| `checks/` | `clean-install/` | Loads each package's published sub-paths from packed tarballs in an empty project under `.agents/local/tmp`; every bare import must come from that project (`sandbox-guard.ts`, `bun-probe.ts`, `node-guard.mjs`) | `make clean-install`, `make clean-install-<pkg>` (CI, release workflow) |
| (root) | `scratch.ts` | `makeScratch`: a new folder under the repo's gitignored `.agents/local/tmp`, never the system temp folder | `preset/preset-smoke.ts`, `checks/clean-install/cli.ts` |
| (root) | `const-value.ts` | `TConstValue`: the union of the string values of a const class (V-C-08), the scripts' copy of the type the packages use | `release/release-version.ts`, `preset/preset-smoke.ts` |
| `build/` | `refresh-catalog.ts` | Moves every `@venizia/*` entry of the root catalog to the highest published version | `package-release.yml`, by hand |

The cycles, split-report, catalog and purity gates are the shared `devz check <name>` commands of
`@venizia/dev-configs`; this repository keeps their data (`checks/purity/manifest.ts`) and the positive
controls that run the engines on fixtures. `make test-scripts` runs the `__tests__/` of `release/`, `preset/` and
`checks/`. The tests of `checks/purity/` run under `make purity-test`. The test of the preset's entrypoint script
(`preset/__tests__/runtime-config-entrypoint.test.ts`) and the manifest check
(`release/__tests__/sibling-versions.test.ts`) sit with the group they protect.

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>ARDOR is built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
