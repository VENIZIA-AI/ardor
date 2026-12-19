#!/usr/bin/env sh
# Compile the example into dist/: a Bun script has no bundler step of its own, so Bun bundles it, with
# the plugin that lists the decorated classes.
set -eu
cd "$(dirname "$0")/.."

bun scripts/build.ts
