#!/bin/bash
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
R=/home/user/Forerunner
L=/tmp/frbench/heavy.lock
run() { name=$1; shift; echo "== $name start $(date -u +%T)" >> $S/v/summary.txt; ( cd "$DIR" && flock $L "$@" ) > $S/v/$name.log 2>&1; ec=$?; echo "== $name exit=$ec $(date -u +%T)" >> $S/v/summary.txt; }
: > $S/v/summary.txt
DIR=$R run integration pnpm test:integration
DIR=$R run e2e pnpm test:e2e
DIR=$R run live pnpm --filter @forerunner/live test
DIR=$R run injection pnpm test:injection
DIR=$R run unit-ci env FORCE_COLOR=1 HOME=$S/emptyhome pnpm test
DIR=$R/apps/ui run ui-ci env FORCE_COLOR=1 HOME=$S/emptyhome pnpm vitest run --config vitest.config.ts
DIR=$R/apps/approvals-web run approvals-ci env FORCE_COLOR=1 HOME=$S/emptyhome pnpm vitest run --config vitest.config.ts
cp /tmp/frbench/pw-local.config.template.ts $R/apps/ui/playwright.local.config.ts
DIR=$R/apps/ui run playwright npx playwright test --config playwright.local.config.ts
DIR=$R/apps/desktop/src-tauri run cargo bash -c 'export CARGO_TARGET_DIR=/tmp/frbench/cargo-target; cargo fmt --check && echo FMT_OK && cargo clippy --all-targets -- -D warnings && echo CLIPPY_OK && cargo test'
echo "== ALL DONE" >> $S/v/summary.txt
