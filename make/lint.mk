# Lint and format the packages, the wiki, the examples and scripts/.

# Each project lints with `bun lint` from its own .configs/linters/lint.toml, and formats with `bun fmt` from the one
# .configs/formatters/fmt.toml at the root (a project reaches it by a relative path: two levels up, `scripts/` one).
# `bun fmt` skips markdown (ignorePatterns in fmt.toml). Json includes package.json: bun fmt sorts its keys, and a
# release keeps them sorted (`npm version` changes values in place). bun.lock, dist and node_modules are never reached.
# Paths are ignored through .gitignore and the `ignorePatterns` of each lint.toml and of fmt.toml.
# The tracked files that belong to no project make lints: the root package.json (bun fmt sorts its keys), CI and release
# workflows, the agent and VULCAN files, the presets (templates and preset.json), and the examples (their package.json
# included).
FILES_GLOBS := "package.json" ".github/**/*.{ts,mts,json,yml,yaml}" ".agents/**/*.{ts,mts,json}" ".configs/*.{ts,mts,json}" "presets/**/*.{ts,tsx,mts,js,mjs,json,css,html}" "examples/**/*.{ts,mts,tsx,js,mjs,json,yml,yaml,css,html,vue}"
# $(1) project dir.
LINT_PROJECT = cd $(1) && bun --config=.configs/linters/lint.toml lint --no-script --max-warnings=0 && bun --config=../../.configs/formatters/fmt.toml fmt --no-script --check
FIX_PROJECT = cd $(1) && bun --config=.configs/linters/lint.toml lint --no-script --fix --rule=arrow-body-style:off && bun --config=../../.configs/formatters/fmt.toml fmt --no-script
FMT_ROOT := --config=.configs/formatters/fmt.toml

LINT_PKG_TARGETS := $(addprefix lint-,$(PACKAGES))
FIX_PKG_TARGETS := $(addprefix lint-fix-,$(PACKAGES))

# changelog-check is not in lint-packages: it reads the changelog folder, not a package.
.PHONY: layout-check package-layout-check lint lint-all lint-packages lint-wiki lint-examples lint-scripts lint-files changelog-check lint-fix lint-fix-packages lint-fix-wiki lint-fix-examples \
        fmt-files fmt-scripts \
        $(LINT_PKG_TARGETS) $(FIX_PKG_TARGETS)

lint: lint-packages lint-scripts
	@echo "✅ Linting completed."

lint-all: lint-packages lint-wiki lint-examples lint-scripts lint-files changelog-check
	@echo "✅ All linting completed."

lint-packages: $(LINT_PKG_TARGETS)

# Fails when a source folder mixes files and folders; a file over the line limit is a warning.
layout-check:
	@$(VULCAN) check layout

# Fails on a top-level folder outside the allowlist, a catch-all folder, a file prefixed with its folder name or a folder
# named like its package, in the packages MIGRATED lists in the script.
package-layout-check:
	@bun scripts/checks/package-layout.ts

# VULCAN asks `ardor codemod --list` for the codemod names, and `ardor` is a built file of this repository.
changelog-check: codemod-bin
	@$(VULCAN) check changelog

lint-fix: lint-fix-packages lint-fix-wiki lint-fix-examples fmt-files fmt-scripts

lint-fix-packages: $(FIX_PKG_TARGETS)

# Static pattern rules: make skips implicit-rule search for .PHONY targets, so a plain `lint-%`
# would never match. The release workflow calls `make lint-<package dir>`.
$(LINT_PKG_TARGETS): lint-%:
	@echo "🔍 Linting packages/$*..."
	@$(MAKE) --no-print-directory -C packages/$* lint

$(FIX_PKG_TARGETS): lint-fix-%:
	@$(MAKE) --no-print-directory -C packages/$* lint-fix

# The wiki lint config skips only site/.vitepress/theme/shared/, which is linted at its source in VULCAN.
lint-wiki:
	@echo "🔍 Linting docs/wiki..."
	@$(call LINT_PROJECT,docs/wiki)
	@cd docs/wiki && bun check --no-pretty -p tsconfig.json

# Needs a build: an example resolves the packages through dist.
lint-examples:
	@echo "🔍 Linting the examples..."
	@$(foreach e,$(EXAMPLES),($(call LINT_PROJECT,examples/$(e))) &&) true

lint-fix-wiki:
	@$(call FIX_PROJECT,docs/wiki)

lint-fix-examples:
	@$(foreach e,$(EXAMPLES),($(call FIX_PROJECT,examples/$(e))) &&) true

lint-files:
	@echo "🔍 Linting the files outside the projects..."
	@bun $(FMT_ROOT) fmt --no-script --check $(FILES_GLOBS)

fmt-files:
	@bun $(FMT_ROOT) fmt --no-script $(FILES_GLOBS)

# `scripts/` is not a workspace member: it has its own lint.toml and reaches the root fmt.toml one level up, and
# bun check reads scripts/tsconfig.json. `lint-scripts` checks its format, so `lint-fix` formats it too.
fmt-scripts:
	@cd scripts && bun --config=../.configs/formatters/fmt.toml fmt --no-script

# The scripts lint config turns off the rules that do not fit a script run on Bun (console output, plain errors,
# casts, loops); the other rules of the base preset and the house rules stay on.
lint-scripts:
	@echo "🔍 Linting scripts/..."
	@cd scripts && bun --config=.configs/linters/lint.toml lint --no-script --max-warnings=0
	@cd scripts && bun --config=../.configs/formatters/fmt.toml fmt --no-script --check
	@bun check --no-pretty -p scripts/tsconfig.json
	@bun check --no-pretty -p scripts/e2e/tsconfig.json
