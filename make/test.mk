# Package test suites, type-check, the browser-purity gate, the clean-install gate, the bundle and
# layering gates, and the gate scripts' own tests.

TEST_TARGETS := $(addprefix test-,$(PACKAGES))
PURITY_TARGETS := $(addprefix purity-,$(PACKAGES))
CLEAN_INSTALL_TARGETS := $(addprefix clean-install-,$(PACKAGES))

.PHONY: test test-examples e2e-foreign e2e-frame e2e-same-build e2e-bridge-spike e2e-quickstart e2e-vue e2e-svelte e2e-preact test-scripts gates gates-refreshed links-check copies-check purity purity-test clean-install layer-check cycles-check \
        size-check $(TEST_TARGETS) $(PURITY_TARGETS) $(CLEAN_INSTALL_TARGETS)

# ----------------------------------------------------------------------------
# TEST TARGETS (Bun test runner only)
# The one home of the test command is the package's `make test` (make/project.mk): CI calls these
# targets, and so should you. BUN_TEST_FLAGS is an optional pass-through (`--isolate`,
# `--parallel=<5..10>`). Needs a build first (B-05). A package with no suite says so and passes.
# ----------------------------------------------------------------------------
export BUN_TEST_FLAGS

test: $(TEST_TARGETS)

$(TEST_TARGETS): test-%:
	@$(MAKE) --no-print-directory -C packages/$* test

# The test script of every example (the shell example has real tests). Needs a build.
test-examples:
	@echo "🧪 Testing the examples..."
	@$(foreach e,$(EXAMPLES),bun run --cwd examples/$(e) test &&) true

# The foreign-host and foreign-remote examples in Chrome (scripts/e2e/foreign.e2e.ts): the test starts the remote
# (build + preview, then dev) and the host on their ports 5174 and 5173, and stops them. Needs a build and Google
# Chrome (CHROME_BIN overrides). A .e2e.ts name is never picked up by a plain `bun test`.
e2e-foreign:
	@echo "🌐 Testing the foreign examples in Chrome..."
	@bun test ./scripts/e2e/foreign.e2e.ts

# The framed ARDOR app of the foreign examples in one engine (scripts/e2e/frame.e2e.ts): E2E_ENGINE is chrome (the
# default), chromium, msedge, firefox or webkit; the last two need `playwright-core install` of that browser.
e2e-frame:
	@echo "🌐 Testing the framed app in $${E2E_ENGINE:-chrome}..."
	@bun test ./scripts/e2e/frame.e2e.ts

# The same-build form (scripts/e2e/same-build.e2e.ts): a shell with a hash router and two modules of its own bundle, each with a router
# of its own, on :5179 from vite dev; E2E_ENGINE as for e2e-frame. Needs a build.
e2e-same-build:
	@echo "🌐 Testing the same-build modules in $${E2E_ENGINE:-chrome}..."
	@bun test ./scripts/e2e/same-build.e2e.ts

# SPIKE (not merged): the same-build suite and a react-admin module under each bridge shape. Runs every file and shape; fails if any did.
e2e-bridge-spike:
	@rc=0; for shape in A B; do \
	  echo "🌐 Bridge spike, shape $$shape: the same-build suite"; \
	  SAME_BUILD_SHAPE=$$shape bun test ./scripts/e2e/same-build.e2e.ts || rc=1; \
	  echo "🌐 Bridge spike, shape $$shape: react-admin"; \
	  SAME_BUILD_SHAPE=$$shape bun test ./scripts/e2e/same-build-bridge.e2e.ts || rc=1; \
	done; exit $$rc

# The Quickstart example (scripts/e2e/quickstart.e2e.ts): the stub API on :3100, the app from vite dev (:5173) and from
# vite build + preview (:4173); E2E_ENGINE as for e2e-frame. Needs a build.
e2e-quickstart:
	@echo "🌐 Testing the Quickstart app in $${E2E_ENGINE:-chrome}..."
	@bun test ./scripts/e2e/quickstart.e2e.ts

# A remote in another framework next to the React remote in the foreign host, in one engine (scripts/e2e/remote.e2e.ts):
# E2E_ENGINE as for e2e-frame. The test builds and serves both remotes (:5174 and :5175 Vue, :5176 Svelte or :5177 Preact) and the host (:5173).
e2e-vue e2e-svelte e2e-preact: e2e-%:
	@echo "🌐 Testing the $* remote in $${E2E_ENGINE:-chrome}..."
	@E2E_REMOTE=$* bun test ./scripts/e2e/remote.e2e.ts

# The repository gate scripts' own regression tests - nothing else runs them.
test-scripts:
	@echo "🔍 Running the repository gate scripts' regression tests..."
	@bun test --max-concurrency=10 scripts/release/__tests__ scripts/preset/__tests__ scripts/checks/__tests__ scripts/e2e/__tests__

# ----------------------------------------------------------------------------
# GATES - what the Test job of package-release.yml runs, in this order: it calls `make gates` for the packages of
# the run, so a local `make gates` is the same list. `GATE_PACKAGES="kernel react"` limits the per-package gates, and the
# preset smoke runs only when ardor is among them. PACKAGES stays the whole list: the build rules and the dependency
# order (`react: kernel`) are generated from it. Needs `bun install`. Run it without -j: the order is the point.
# ----------------------------------------------------------------------------
GATE_PACKAGES ?= $(PACKAGES)
GATE_TARGETS := links-check copies-check $(GATE_PACKAGES) $(addprefix lint-,$(GATE_PACKAGES)) $(addprefix test-,$(GATE_PACKAGES)) \
                test-scripts purity-test $(addprefix purity-,$(GATE_PACKAGES)) catalog-check package-layout-check \
                $(if $(filter ardor,$(GATE_PACKAGES)),preset-smoke)

gates:
	@$(foreach target,$(GATE_TARGETS),$(MAKE) --no-print-directory $(target) &&) true

# `gates` after the Test job's catalog refresh, in a scratch copy under .agents/local/tmp: what a plain checkout cannot see.
# The commands come from the workflow (scripts/release/__tests__/gates-refreshed.test.ts). About four minutes; run it before every dispatch.
gates-refreshed:
	@bun scripts/release/gates-refreshed.ts

# Every ARDOR sibling resolves to the workspace, never to a registry tarball (the first gate of the Test job).
links-check:
	@$(foreach p,$(GATE_PACKAGES),bun scripts/release/release-gates.ts links packages/$(p) &&) true

# Every @venizia/* package resolves to one version, never a stable copy next to a prerelease (the second gate of the Test job).
copies-check:
	@bun scripts/release/release-gates.ts single-copy

# ----------------------------------------------------------------------------
# PURITY TARGETS
# Bundles each entry claimed browser-pure and fails on node builtins or globals.
# Requires the package's dist - run the matching build target first.
# ----------------------------------------------------------------------------
purity:
	@echo "🔍 Checking browser purity for all claimed entries..."
	@$(DEVZ) check purity --claims scripts/checks/purity/manifest.ts

# The positive controls of the shared purity engine, run against ARDOR's fixtures and claims. They live outside every package, so nothing else runs them.
purity-test:
	@echo "🔍 Running the purity gate's regression tests..."
	@bun test --max-concurrency=10 scripts/checks/purity/__tests__

$(addprefix purity-,$(PACKAGES)): purity-%:
	@echo "🔍 Checking browser purity for $(call PKG_NAME,$*)..."
	@$(DEVZ) check purity --claims scripts/checks/purity/manifest.ts $*

# ----------------------------------------------------------------------------
# CLEAN-INSTALL TARGETS
# Packs every package and loads each published entry from an empty project (Bun, Node ESM, browser
# build). Run after a build; one package at a time takes its siblings from the registry.
# ----------------------------------------------------------------------------
clean-install:
	@echo "🔍 Loading every published sub-path from a clean install..."
	@bun scripts/checks/clean-install/cli.ts

$(CLEAN_INSTALL_TARGETS): clean-install-%:
	@echo "🔍 Loading every published sub-path of $* from a clean install..."
	@bun scripts/checks/clean-install/cli.ts $*

# ----------------------------------------------------------------------------
# LAYERING AND BUNDLE GATES - run after a build.
# ----------------------------------------------------------------------------
layer-check:
	@bun scripts/checks/layer-boundaries.ts

# `--max 0` is what makes this a gate; without it the script only reports.
cycles-check:
	@$(foreach p,$(PACKAGES),$(DEVZ) check module-cycles packages/$(p)/dist --max 0 &&) true

# Bundle budgets, measured brotlied with every third-party peer external.
size-check:
	@$(foreach p,$(PACKAGES),$(MAKE) --no-print-directory -C packages/$(p) size &&) true
