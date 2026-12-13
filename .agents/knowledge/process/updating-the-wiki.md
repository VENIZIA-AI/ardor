---
type: Playbook
title: Updating the wiki
description: How to change the human-facing ARDOR wiki, which is separate from this agent-facing knowledge bundle.
resource: docs/wiki
tags: [process, docs, wiki]
---

## Steps

1. Know the difference: `docs/wiki/` is the human-facing documentation site, a VitePress site built
   from markdown under `content/`. It lives at top-level `docs/wiki/` (sibling of `packages/`,
   package name `@venizia/ardor-docs`), not inside `packages/`. The `atlas` MCP server reads
   this same content live from the checkout - see [Atlas MCP server](/reference/atlas-mcp.md). This
   `.agents/knowledge/` bundle (what this file is part of) is a separate, agent-facing artifact -
   editing one does not update the other.
2. All prose lives under `docs/wiki/content/`: `guides/` (get started and migration walkthroughs,
   and one page per app task in `scenarios/`, in subfolders), `references/` (one page per API area - application, providers, binding keys,
   hooks, network, types), `extensions/` (one flat page per optional add-on such as the
   socket client), `best-practices/` (architectural conventions), `changelogs/` (what changed for
   users of the published packages, never internal work - indexed by `atlas` as their own `changelog` corpus). A change a user sees is
   an item in the `changelogs/<X.Y.Z>/log.md` of the version in progress; it is searchable at once, but the atlas
   release table behind `changes` only lists it once regenerated - `scripts/release/release.ts` does that after the
   next release chain. The changelog index (`/changelogs/`, a filterable list with an RSS feed at
   `/changelog.xml`) is built from the version folders by the shared theme, so a new item needs no table row and
   no sidebar link; the shape is in [Writing a changelog entry](/process/writing-a-changelog-entry.md).
3. To add a new doc page: create the `.md` file under the right `content/` subdirectory, then add
   it to the VitePress sidebar config at `docs/wiki/site/.vitepress/config.mts` - a page that
   exists but isn't in the sidebar config is unreachable from site navigation. This is enforced,
   not merely a convention: `bun run docs:build` (and so `make docs`) runs
   `docs/wiki/scripts/check-sidebar.mts` first, and it fails the build if any `content/**/*.md`
   page has no menu link, or if a menu link points at a page that no longer exists. The script's
   `UNLISTED` list exempts the content root `index.md` and any `extensions/components/template/` or
   `extensions/helpers/template/` page (no such page exists today). Next it runs
   `check-snippets.mts`: every `ts`/`tsx`/`typescript` fence in `content/`, except in a dated changelog
   file (`changelogs/<YYYY-MM-DD>-<slug>.md`, history), is compiled against the
   BUILT packages' `dist` typings, so build the packages first (`make build-all`) or every snippet
   fails. A fence tagged `no-check` (`ts no-check`, `tsx no-check`) opts out only if it is an
   excerpt - it contains `...`, or holds nothing but declarations with no body or initializer; a
   runnable snippet tagged `no-check` fails the gate on its own. Only then does VitePress build. A
   separate gate, `make wiki-links-check`, checks that every source path the wiki and the knowledge
   bundle name is tracked by git (`git ls-files`) - a path that exists on disk but is gitignored
   still fails. Neither `make build-all` nor `docs:build` invokes it; the CI gates job does. After the
   build, `make wiki-anchors-check` reads the emitted html and fails on a `#fragment` link whose
   heading does not exist - CI runs it right after `make docs`.
4. Preview locally: `cd docs/wiki && bun run docs:dev` (VitePress dev server). Build the static
   site with `bun run docs:build` (`make docs` also builds it, without the dependency chain the
   other Makefile targets carry - `docs` has no prerequisite target). Clean with `bun run
   docs:clean`.
   The search is Pagefind: `docs-build.sh` runs the shared `search-index.ts` after `vitepress build`,
   which writes `dist/pagefind/` with the pinned `pagefind` of `docs/wiki`; `docs:dev` has no index.
5. There is no compiled output in this package any more: `content/` is plain markdown VitePress
   reads directly, and every script under `scripts/` runs straight with `bun`, no build step.
6. Style rules for anything you write in `docs/wiki/content/`: hyphen `-` only, never an em-dash or
   en-dash; the brand is always written **ARDOR**, never mixed case, and **IGNIS** the same way
   when referring to the container. These are content rules, not visual ones - do not introduce
   new UI components or theme CSS for a changelog or any other page; change what the page says,
   not how the site looks.
7. This package has no entry in `package-release.yml`'s `package` input any more - the `docs-mcp`
   choice retired with the MCP server it built. No ARDOR release replaced it: the wiki reaches agents
   through IGNIS's atlas reading `content/` from the checkout (see
   [release and publish](/process/release-publish.md) and [Atlas MCP
   server](/reference/atlas-mcp.md)). It has no compiled `dist/` either:
   `docs/wiki/package.json`'s `files` ships `content/` (minus `changelogs/`) plus `README.md` and
   `LICENSE.md` directly. Confirm the current publish path before assuming this playbook covers
   `docs/wiki`.
8. The theme has a shared part. `docs/wiki/site/.vitepress/theme/shared/` is a byte-identical copy of the
   folder of the same name in VULCAN's wiki, shared by the IGNIS, ARDOR and VULCAN wikis (tokens, fonts,
   the stylesheets, the ecosystem switcher, the footer, the home layout). Never edit a file in it here: change
   the canonical copy in VULCAN, then run, from the ARDOR root with VULCAN checked out next to it,
   `bun ../vulcan/scripts/wiki-shared/copy.ts . --dry-run`, then without `--dry-run`, then
   `bun ../vulcan/scripts/wiki-shared/check.ts .`. `scripts/checks/__tests__/wiki-shared.test.ts` (the one file of
   the scheme that is a hand copy of VULCAN's) hashes the folder against its `SHARED.json` and checks that the
   VitePress pieces the shared CSS overrides still exist; `make test-scripts` runs it. `.gitattributes` marks the
   folder `-text` so git never converts a byte. The wiki link and anchor gates (`make wiki-links-check`, `make wiki-anchors-check`) are VULCAN's, set up in the Makefile with `WIKI_REPO` and `WIKI_LINKS_FLAGS`. `make lint-wiki` covers it like any other file: a lint finding in it is
   fixed in VULCAN's copy, and `lint-fix-wiki` must leave it in step. ARDOR's accent is the `theme` of `.configs/vulcan/common.mts`, which `vulcan project sync` copies to `.agents/vulcan.manifest.json` and `shared/wiki-theme.ts` reads (rebuild the wiki and compare the output of VULCAN's `css-vars.ts` (in its wiki-shared scripts) before and after to prove a colour change). The rest of ARDOR's part of the theme stays outside the folder: `design-tokens.css` (the brand ramp, three tokens: add one only when a rule uses it) and `style.css` (the rules only ARDOR has: the guide cards and the roadmap;
   the rules every wiki shares are `shared/base.css`, and a rule identical to one there is deleted from `style.css`), `home-content.ts` (every word of the home page and the footer's pitch, with `COUNTS`, the numbers of the proof
   strip) and `index.ts`, a stub that re-exports `./shared/index.ts` (the shared one imports the stylesheets, in order, and gives the wiki the shared `SiteLayout`; it reads the product files above by their fixed names). A home
   page number is a claim: `scripts/checks/__tests__/wiki-intro-counts.test.ts` counts the same things from the
   repository (packages, examples, test files, Node builtin imports in the browser packages), checks that the code
   windows hold only lines of the preset files and that every link is a wiki page, and fails when one drifts; update
   `COUNTS` when it does. `config.mts` imports the Venizia wordmark from the folder and sets no footer of its own.

## Related

- [Release and publish](/process/release-publish.md)
- [Docs writing style](/conventions/docs-writing-style.md)
- [Build system](/process/build-system.md)
- [Atlas MCP server](/reference/atlas-mcp.md)
