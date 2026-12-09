#!/usr/bin/env bash
# Every suite on the merged tree (A01 joined), one heavy command at a time under the lock.
# Runs every step even after a failure, so the summary shows every red at once.
set -u
R=/home/user/Forerunner
L=/tmp/frbench/a01-merge
: > "$L/summary.txt"
step() {
  local name="$1"; shift
  local dir="$1"; shift
  local s; s=$(date -u +%T)
  ( cd "$dir" && "$@" ) > "$L/$name.log" 2>&1
  local rc=$?
  echo "$name exit $rc $s-$(date -u +%T)" >> "$L/summary.txt"
}
step install "$R" flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile
step check "$R" flock /tmp/frbench/heavy.lock pnpm check
step integration "$R" flock /tmp/frbench/heavy.lock pnpm test:integration
step e2e "$R" flock /tmp/frbench/heavy.lock pnpm test:e2e
step injection "$R" flock /tmp/frbench/heavy.lock pnpm test:injection
step live "$R" flock /tmp/frbench/heavy.lock pnpm --filter @forerunner/live test
step ui "$R/apps/ui" flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts
step approvals "$R/apps/approvals-web" flock /tmp/frbench/heavy.lock pnpm test
cp /tmp/frbench/pw-local.config.template.ts "$R/apps/ui/playwright.local.config.ts"
step playwright "$R/apps/ui" flock /tmp/frbench/heavy.lock npx playwright test --config playwright.local.config.ts --trace off
rm -f "$R/apps/ui/playwright.local.config.ts"; rm -rf "$R/apps/ui/test-results" "$R/apps/ui/playwright-report"
step cargo-fmt "$R/apps/desktop/src-tauri" flock /tmp/frbench/heavy.lock cargo fmt --check
step cargo-clippy "$R/apps/desktop/src-tauri" flock /tmp/frbench/heavy.lock cargo clippy --all-targets -- -D warnings
step cargo-test "$R/apps/desktop/src-tauri" flock /tmp/frbench/heavy.lock cargo test
echo "done $(date -u +%T)" >> "$L/summary.txt"
