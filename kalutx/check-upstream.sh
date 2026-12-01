#!/bin/sh
set -eu
cd "$(git rev-parse --show-toplevel)"
base=$(node -p "require('./kalutx/upstream.json').commit")
git diff --exit-code "$base" HEAD -- . ':(top,exclude,literal)README.md' ':(exclude)kalutx/**' ':(exclude).github/workflows/kalutx-*.yml' ':(exclude)templates/kalutx-review.yml'
git diff --diff-filter=DMTUXB --exit-code "$base" HEAD -- kalutx .github/workflows/kalutx-\*.yml templates/kalutx-review.yml
