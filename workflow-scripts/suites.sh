#!/bin/bash
# The full suites after pnpm check, one heavy command at a time under the shared lock.
cd /home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-4 || exit 1
OUT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
run() {
  local name="$1"; shift
  echo "== $name start $(date -u +%H:%M:%S)" >> "$OUT/suites.log"
  flock /tmp/frbench/heavy.lock "$@" > "$OUT/$name.log" 2>&1
  local rc=$?
  echo "== $name exit $rc $(date -u +%H:%M:%S)" >> "$OUT/suites.log"
}
run integration pnpm test:integration
run e2e pnpm test:e2e
run injection pnpm test:injection
run ui bash -c "cd apps/ui && pnpm vitest run --config vitest.config.ts"
run playwright bash -c "cd apps/ui && npx playwright test --config playwright.local.config.ts"
run live bash -c "pnpm --filter @forerunner/live test"
echo "== all done" >> "$OUT/suites.log"
