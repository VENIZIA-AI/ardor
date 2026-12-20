# The shared build, lint and format targets of one package. A package Makefile includes this file:
#
#   include ../../make/project.mk
#
# Every tool comes from the package's node_modules/.bin, by absolute path: a recipe never depends on
# PATH (`sh ./scripts/build.sh` once died at `tsc: not found`). The one exception is bun itself,
# which runs every recipe. Type checking is `bun check` (same diagnostics as `tsc --noEmit`, a
# fraction of the time); tsc still emits the JS and the .d.ts.
#
# Every library package exposes the same targets: build, typecheck, lint, lint-fix, test and clean
# (rebuild and size are extras). An app uses package.json scripts instead; see the
# knowledge page "App script standard".
#
# Two programs per package. tsconfig.json type-checks src and the tests (Bun reads it too);
# .configs/builders/tsconfig.build.json emits dist without the tests - a dist that carries __tests__ makes
# `bun test` run every test twice.

BIN := $(CURDIR)/node_modules/.bin
TSC := $(BIN)/tsc
TYPECHECK := bun check --no-pretty
BUILD_TSCONFIG := .configs/builders/tsconfig.build.json
# Further build programs of one package, each with its own types: a Node-only entry cannot share the
# browser program, whose `types` is empty. They are type-checked and emitted like the main one.
EXTRA_BUILD_TSCONFIGS ?=

.PHONY: build typecheck clean rebuild lint lint-fix test size

# The build program too: it drops the Bun types, so a Bun global in src fails here, not in a consumer.
typecheck:
	@$(TYPECHECK) -p tsconfig.json
	@$(TYPECHECK) -p $(BUILD_TSCONFIG)
	@$(foreach config,$(EXTRA_BUILD_TSCONFIGS),$(TYPECHECK) -p $(config) &&) true

# dist/package.json is the nearest scope of every emitted file: its `imports` answers the `#src` that
# the emitted .js and .d.ts keep, for Bun, Node and TypeScript consumers alike. It also carries
# `sideEffects: false`: a bundler reads that flag from the nearest package.json, which is this one.
build:
	@echo "START | Building $(notdir $(CURDIR))..."
	@$(TSC) -p $(BUILD_TSCONFIG) --extendedDiagnostics
	@$(foreach config,$(EXTRA_BUILD_TSCONFIGS),$(TSC) -p $(config) &&) true
	@printf '%s\n' '{' '  "type": "module",' '  "sideEffects": false,' '  "imports": { "#src/*": "./*.js" }' '}' > dist/package.json
	@echo "DONE | Build completed successfully!"

# A stale .tsbuildinfo next to a .configs/ tsconfig makes tsc think it is up to date and emit
# nothing - a "DONE" build with an empty dist.
clean:
	@rm -rf dist *.tsbuildinfo .configs/builders/*.tsbuildinfo

# Type-check before cleaning: a failure after clean leaves an empty dist, which looks like a hundred
# unrelated import failures downstream.
rebuild: typecheck clean
	@$(MAKE) --no-print-directory build

# bun lint from this package's .configs/linters/lint.toml, and bun fmt from the root .configs/formatters/fmt.toml.
lint:
	@bun --config=.configs/linters/lint.toml lint --no-script --max-warnings=0
	@bun --config=../../.configs/formatters/fmt.toml fmt --no-script --check

lint-fix:
	@bun --config=.configs/linters/lint.toml lint --no-script --fix --rule=arrow-body-style:off
	@bun --config=../../.configs/formatters/fmt.toml fmt --no-script

# The test-only settings (B-08) are set here, in the test command, and the preload installs the package's DOM or
# storage stub: a bare `bun test` inside a package skips both and may fail.
# At most 10 tests run at once (the bun default is 20). BUN_TEST_FLAGS is an optional pass-through (`--isolate`,
# `--parallel=<5..10>`; without a number --parallel starts one worker per CPU core); a later --max-concurrency wins,
# so pass only 5 to 10. Needs a build first (B-05).
BUN_TEST_FLAGS ?=
# Where bun looks for tests, default the whole package. `ardor` limits it to src: its dist holds the
# preset's own test files, which only run inside a generated app.
TEST_PATHS ?=

test:
	@NODE_ENV=test bun test --preload ./src/__tests__/setup --max-concurrency=10 $(BUN_TEST_FLAGS) $(TEST_PATHS)

# Bundle budget from the package.json "size-limit" block, brotlied, every third-party peer external.
size:
	@$(BIN)/size-limit
