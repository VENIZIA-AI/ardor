---
type: Convention
title: Package layout
description: How each package's src/ is grouped by domain, the four rules make package-layout-check enforces, and how the rollout adds packages one slice at a time.
resource: scripts/checks/package-layout.ts
tags: [conventions, structure, layout]
---

Each `packages/<pkg>/src/` is grouped by domain. At the top level it holds domain folders, `common/`, the folders behind an `exports` subpath, `__tests__/` and `index.ts`. Nothing else.

## The rules

`make package-layout-check` runs `scripts/checks/package-layout.ts`. It is part of `make gates`. It fails with the rule ID and the path when:

| Rule | Fails on |
|---|---|
| L1 top-level allowlist | a folder directly under `src/` that is not in the package's list below |
| L2 no catch-all folder | a folder named `utilities`, `utils`, `helpers`, `hooks`, `services`, `providers`, `components`, `misc`, `shared` or `lib` anywhere under `src/`, except under `__tests__` |
| L3 no repeated folder | a file whose name starts with its folder's name plus `-` (`foreign/foreign-scope.ts`), tests included |
| L4 not the package's name | a folder named like its package (`ardor/src/ardor/`) |

`make layout-check` (`vulcan check layout`) still checks mixed folders, plural suffixes and long files.

## Top-level lists

| Package | Allowed folders (plus `__tests__`) |
|---|---|
| kernel | `application`, `artifact`, `auth`, `browser`, `network`, `common`, `repository`, `testing` |
| react | `application`, `injection`, `redux`, `viewport`, `browser`, `editing` |
| admin | `application`, `auth`, `data`, `error`, `feature`, `i18n`, `common` |
| ardor | `namespace`, `codemod`, `foreign`, `vite`, `repository`, `testing` |

You add a new domain by adding one line to `TOP_LEVEL` in the script, and that line gets reviewed.

## Rollout

The script holds `MIGRATED`, which starts empty, and each rule applies only to the packages it lists. Each layout slice adds its own package. Slice 6 deletes the list, and from then on every package is checked. The hook slices H1 and H2 each add one folder to the react list: `keyboard` and `time`.

## File names

Name a file `<name>.<role>.ts` with a singular role (`token.store.ts`, `recovery.helper.ts`, `rest.provider.ts`). A folder with only one file of a role uses the bare role (`service.ts`, `provider.ts`). A file name never repeats its folder name (L3). Shared declarations take the plural bare name `types.ts` (V-C-49).

V-C-21 places a Helper in `helpers/` and a Utility in `utilities/`. ARDOR keeps the `Helper` and `Utility` class suffixes and the `.helper.ts` file suffix, but bans those folders (L2): a helper lives in the domain it serves.
