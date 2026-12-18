#!/usr/bin/env sh
# Remove what `next build` and the type check wrote.
set -eu
cd "$(dirname "$0")/.."

rm -rf .next next-env.d.ts *.tsbuildinfo
