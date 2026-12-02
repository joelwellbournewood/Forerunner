#!/bin/bash
# The full validation, one heavy command at a time under the shared lock; logs per suite.
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-4 || exit 2
L=/tmp/frbench/fix-w8h-github-words/logs
run() {
  local name="$1"; shift
  ( "$@" ) > "$L/$name.log" 2>&1
  local code=$?
  echo "exit $code" >> "$L/$name.log"
  echo "$name exit $code" >> "$L/suites-summary.log"
}
: > "$L/suites-summary.log"
export DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0
run check flock /tmp/frbench/heavy.lock pnpm check
run integration flock /tmp/frbench/heavy.lock pnpm test:integration
run e2e flock /tmp/frbench/heavy.lock pnpm test:e2e
run ui-suite flock /tmp/frbench/heavy.lock bash -c 'cd apps/ui && pnpm vitest run --config vitest.config.ts'
run playwright flock /tmp/frbench/heavy.lock bash -c 'cd apps/ui && npx playwright test --config playwright.local.config.ts'
echo done >> "$L/suites-summary.log"
