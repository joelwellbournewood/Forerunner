#!/usr/bin/env bash
# Runs the full suites one at a time under the heavy lock; one summary line each.
W=/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-16
L=/tmp/frbench/fix-w8f-words-fake/logs
mkdir -p "$L"
run() {
  local name="$1"; shift
  ( cd "$W" && FORCE_COLOR=1 timeout 3600 flock /tmp/frbench/heavy.lock "$@" ) > "$L/$name.log" 2>&1
  echo "$name exit $?" >> "$L/summary.txt"
}
: > "$L/summary.txt"
run integration pnpm test:integration
run e2e pnpm test:e2e
run injection pnpm test:injection
run ui bash -c "cd apps/ui && pnpm vitest run --config vitest.config.ts"
run playwright bash -c "cd apps/ui && npx playwright test --config playwright.local.config.ts"
run cargo bash -c "cd apps/desktop/src-tauri && CARGO_TARGET_DIR=/tmp/frbench/cargo-target cargo fmt --check && CARGO_TARGET_DIR=/tmp/frbench/cargo-target cargo clippy --all-targets -- -D warnings && CARGO_TARGET_DIR=/tmp/frbench/cargo-target cargo test"
echo "all done" >> "$L/summary.txt"
