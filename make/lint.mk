# Lint and format the packages, the wiki, the examples and scripts/.

# Each project lints itself, from its own .configs/ and with its own tools (its node_modules/.bin).
# oxlint owns the rules, ESLint runs only naming-convention (oxlint has no port yet), bun fmt formats.
# The style is the [fmt] section of the root bunfig.toml, which bun fmt finds from the project folder up.
# A bare `bun fmt` also formats markdown, so the glob is always given: every type bun fmt supports except markdown
# (code, json, yaml, css, html, vue). Json includes package.json: bun fmt sorts its keys, and a release keeps them sorted
# (`npm version` changes values in place). bun.lock, dist and node_modules are never reached.
# Paths are ignored through .gitignore: `ignorePatterns` resolve against .configs/, not the project.
FMT_GLOB := "**/*.{ts,mts,tsx,js,mjs,json,jsonc,yml,yaml,css,html,vue}"
# The tracked files that belong to no project make lints: the root package.json (bun fmt sorts its keys), CI and release
# workflows, the agent and VULCAN files, the presets (templates and preset.json), and the examples (their package.json
# included).
FILES_GLOBS := "package.json" ".github/**/*.{ts,mts,json,yml,yaml}" ".agents/**/*.{ts,mts,json}" ".configs/*.{ts,mts,json}" "presets/**/*.{ts,tsx,mts,js,mjs,json,css,html}" "examples/**/*.{ts,mts,tsx,js,mjs,json,yml,yaml,css,html,vue}"
# $(1) project dir.
LINT_PROJECT = cd $(1) && node_modules/.bin/devz lint
FIX_PROJECT = cd $(1) && node_modules/.bin/devz lint --fix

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

# The wiki ESLint config skips site/ (the VitePress theme API spells `Layout` and `enhanceApp`).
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
	@bun fmt --no-script --check $(FILES_GLOBS)

fmt-files:
	@bun fmt --no-script $(FILES_GLOBS)

# `scripts/` is not a workspace member: bun fmt takes the root bunfig.toml like the other projects, and
# bun check reads scripts/tsconfig.json. `lint-scripts` checks its format, so `lint-fix` formats it too.
fmt-scripts:
	@cd scripts && bun fmt --no-script $(FMT_GLOB)

# ESLint here runs the five async-style rules only: the scripts run on Bun and throw plain errors.
lint-scripts:
	@echo "🔍 Linting scripts/..."
	@node_modules/.bin/eslint -c scripts/.configs/lints/eslint.config.mjs scripts
	@cd scripts && bun fmt --no-script --check $(FMT_GLOB)
	@bun check --no-pretty -p scripts/tsconfig.json
	@bun check --no-pretty -p scripts/e2e/tsconfig.json
