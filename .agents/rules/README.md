# Rules - ardor

The base rules ship with VULCAN (`node_modules/@venizia/vulcan/base/rules/`, one file per rule). This
folder holds this project's own rules, one file each: `<group>/<topic>/<ID>.md`, for example
`write/general/W-01.md`. A rule has frontmatter (`id`, `title`, `description`, `group`, `topic`) and a
body that starts with a one-sentence statement. Project IDs are bare (`W-01`, `C-19`); base IDs carry the
`V-` namespace (`V-W-01`), so the two never collide; never give a project rule a `V-` ID.

Look rules up with `bun node_modules/.bin/vulcan rules search "<2-5 words>"`.

## Carried over from .agents/rules.md

**The rules ARDOR adds to the VULCAN base rules. Every agent follows both.**
The base - write boundaries, security, process, build and the coding style - ships with
`@venizia/vulcan` in `node_modules/@venizia/vulcan/base/rules.md` and is cited with the `V-` prefix
(`V-C-02`). This file holds only what ARDOR adds, with bare IDs that never collide with a base ID.
[`AGENTS.md`](../../AGENTS.md) and `CLAUDE.md` point here and restate nothing - a rule changes in one
place or not at all.
Behavior only. Project *facts* live in the [knowledge bundle](../knowledge/index.md).
IDs are stable and grouped by domain, so new rules never renumber old ones. Cite them by ID in
reviews, pull requests and reports ("breaks B-05", "breaks V-C-10"). A retired C rule is cited by its
base ID: C-01, C-02, C-04, C-06 to C-11, C-13 and C-14 became the V-C rules of the same number. The base dropped V-C-03, V-C-05, V-C-12, V-C-15, V-C-16, V-C-17 and V-C-19, and C-19 (await on its own line) is now V-C-20. S-01, S-02 and S-06 are V-S-01, V-S-04 and V-S-06; B-02 and B-03 are V-B-02 and V-B-03.
---
The default is: **produce the change, hand it over.** Git is a tool the agent may use; it is never a
decision the agent makes alone.
ARDOR is infrastructure other products stand on. A shortcut here ships to every consumer.
<!-- minimap-shape:start -->
One shape, so every session draws the same map. The labels are not fixed words: the human reader's
owner profile supplies them (column headers, status marks, the blocker label, the language). For
another agent, use the plain format that agent asked for. Placeholders below stand for those labels.
```
| # | <step column> | <status column> |
|---|---|---|
| 1 | <an outcome, with a way to verify it> | <done mark> |
| 2 | <an outcome> | <current mark> |
| 3 | <an outcome> | <pending mark> |
<blocked label>: <what blocks, or the profile's "none" word>
```
- The first message of a task posts the map **before** any work starts. Executing before the map
  exists is how work drifts out of the reader's sight.
- A step is an outcome with a verification, never an activity: "kernel suite green after the
  change", not "run tests".
- Exactly one row carries the `<current mark>`. A step takes the `<done mark>` only after its
  verification ran (V-B-03).
- When the plan changes, the map changes and the message says why. A blocker is named on the
  `<blocked label>` line, never buried in prose.
- For a framework change the rows are at least the ladder of P-04.
<!-- minimap-shape:end -->
The coding style is the base V-C rules. ARDOR keeps the two IGNIS rules the base retired (V-C-03,
V-C-05) - ARDOR runs on IGNIS's container and errors - states its own stack, which the base
leaves to each project (V-C-18), and names its one docs exception to V-C-13 (C-21).
---
Most of these rules hold because agents read this file. Only these have tooling behind them.
| Rule | Enforced by | Actually blocks? |
|---|---|---|
| V-B-02 | `.githooks/pre-commit` runs `make lint-all` (after `make setup-hooks`); `make build-all` and the tests run by hand | Lint blocks a commit; build and tests are not gated |
| P-03 | `make okf-check-strict` when the bundle is touched; the `vulz-docs` skill when code changes | No, by decision - a per-commit check cannot tell whether prose is still true |
| The base W rules, every rule in this file, the minimap shape | VULCAN's SessionStart hook prints the base W rules, every row of this file and the minimap block above - it reads the rule files at run time | Reminds, never blocks |
| V-W-02, V-W-03 | VULCAN's `guard-writes` hook asks before a database write, a migration, a deploy or a mutating HTTP call | Asks |
| C-21 | `scripts/checks/__tests__/wiki-shared.test.ts`, run by `make test-scripts` in CI, recomputes the hashes of the shared folder against its `SHARED.json`; VULCAN's release gate (`make wiki-shared-check` there) compares the folder with VULCAN's copy | Blocks a pull request when the folder changed by hand; a component or style outside the folder is not checked |
| The VULCAN layout | `make vulcan-doctor` in CI: one config, the rule namespaces, no shipped skill, hook or make target redefined, adapters in sync | Fails CI |
| everything else | this file | No |
Git is deliberately not blocked: W-01 is a rule about *when*, not a deny list. Treat the session
hooks as the ceiling of what tooling will do.
To change an ARDOR rule, edit this file; a base rule changes in VULCAN, never here. Never fork the
list into a tool-specific file.
