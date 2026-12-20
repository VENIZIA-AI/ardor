---
type: Convention
title: App script standard
description: Every app, backend or frontend, has the same package.json script names (server:dev, compile, typecheck, lint, lint:fix, fmt, test, clean) and keeps a script of more than one command in scripts/*.sh; a library package has the same targets in its Makefile instead.
resource: presets/app/preset.json
tags: [conventions, scripts, build]
---

One set of script names for every app in the VENIZIA family, so `cd <app> && bun run <name>` means the
same thing in a backend, in the generated admin and in an example. The standard is Phat's (VULCAN rule
`V-B-05`); this page records how ARDOR follows it.

## The apps

| Script | Runs | Notes |
|---|---|---|
| `server:dev` | the dev server | Vite for a frontend; `bun run src/index.ts` for a Bun script |
| `compile` | `vite build --config .configs/builders/vite.config.mts` | a frontend builds into `dist/`; the ipc example bundles with `bun build` |
| `typecheck` | `bun check --no-pretty -p tsconfig.json` | `tsconfig.json` is the only tsconfig at a project root; a project with more than one program (`5-mins-qs`: the app and its stub API) keeps a solution `tsconfig.json` (`"files": []` and `references`) and the programs in `.configs/builders/`, and `bun check` follows the references |
| `lint`, `lint:fix` | `bun --config=.configs/linters/lint.toml lint --no-script --max-warnings=0`; `lint:fix` is `lint --no-script --fix --rule=arrow-body-style:off` (Bun 1.5.0's fixer for that rule drops `as` and `satisfies`) | `bun lint` with the preset of `@venizia/dev-configs` (0.5.1-7 and later) named in `.configs/linters/lint.toml`; a warning fails it |
| `fmt` | `bun --config=.configs/formatters/fmt.toml fmt --no-script` | `bun fmt` with the style of `.configs/formatters/fmt.toml`; `fmt --check` only checks |
| `test` | `bun test` | every example and the preset ship at least one test; the examples add `--max-concurrency=10` |
| `clean` | `devz clean` | the `devz` bin of `@venizia/dev-configs`: removes `dist` and the tool caches |

No app has `dev`, `start`, `build`, `rebuild`, `preview`, `api` or `server:prod`. The presets keep nothing at the
app root but `.configs/`, `src/`, `package.json`, `tsconfig.json` and `.env.example`: every script is one command (`vite`, `vite build --config ...`, `bun check`, `bun lint`,
`bun fmt`, `bun test`, `devz clean`), so there is no `scripts/` folder. An example whose script is more than one command still
has `scripts/<name>.sh` (POSIX `sh`, `set -eu`, `cd "$(dirname "$0")/.."`) and the `package.json` entry
`sh scripts/<name>.sh`.

`examples/5-mins-qs` has a script `scripts/server-dev.sh` that starts its stub API (`api/server.ts`, :3100)
next to Vite and stops the API when Vite stops; there is no separate `api` script, run `bun run
api/server.ts` for the API alone.

## The preset

`presets/app/` writes the standard into every generated admin: `preset.json` has the eight
scripts, `files/.configs/linters/{lint.toml,oxlint.config.ts}` and `files/.configs/formatters/fmt.toml` (no `scripts/` folder), with `src/application.test.ts` as the one test (it
starts the container and checks that `AdminConfiguration` binds the REST data provider options). The
preset's `checks` are `typecheck`, `lint`, `test` and `compile`. `scripts/preset/preset-smoke.ts` runs `server:dev`
(not `dev`), `compile` and `clean`, and fails when a script is missing or a forbidden name is present.

## The library packages

A library package (`kernel`, `react`, `admin`, `ardor`) keeps Makefile targets, not scripts: `build`,
`typecheck`, `lint`, `lint-fix`, `test` and `clean`, all from `make/project.mk`, plus `rebuild` (what
`prepublishOnly` runs) and `size`. The root targets (`make lint-fix`, `make test`,
`make lint-fix-<pkg>`, `make test-<pkg>`) call these. A library's `package.json` keeps only `prepublishOnly`.

## Related

- [Build system](/process/build-system.md)
- [Build, run, test](/overview/build-run-test.md)
- [ardor](/packages/ardor.md)
