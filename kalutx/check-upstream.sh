#!/bin/sh
set -eu
cd "$(git rev-parse --show-toplevel)"
base=$(node -p "require('./kalutx/upstream.json').commit")
# Compare the pinned tree after reversing the two reviewed CI configuration edits.
# A private index keeps the checkout and the caller's staged changes intact.
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
export GIT_INDEX_FILE="$scratch/index"
git read-tree HEAD
git show HEAD:kalutx/upstream-ci.patch | git apply --cached --reverse \
  --include=.github/workflows/blocking-ci.yml --include=.codespellrc
git diff --cached --exit-code "$base" -- . ':(top,exclude,literal)README.md' ':(top,exclude,literal)Formula/kalutx.rb' ':(exclude)kalutx/**' ':(exclude).github/workflows/kalutx-*.yml' ':(exclude)templates/kalutx-review.yml'
git diff --diff-filter=DMTUXB --exit-code "$base" HEAD -- Formula/kalutx.rb kalutx .github/workflows/kalutx-\*.yml templates/kalutx-review.yml
