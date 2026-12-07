#!/usr/bin/env bash
# live-early: the full suites, one at a time under the heavy lock. One log per suite, and
# a summary line per suite in suites-le.summary.
set -u
WT=/home/user/Forerunner/.claude/worktrees/wf_9bd40464-0ea-1
OUT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
SUM=$OUT/suites-le.summary
: > "$SUM"
run() {
  local name=$1
  shift
  local start=$(date +%s)
  (cd "$WT" && flock /tmp/frbench/heavy.lock "$@") > "$OUT/suite-$name.log" 2>&1
  local code=$?
  echo "$name exit $code ($(( $(date +%s) - start )) s)" >> "$SUM"
}
run integration pnpm test:integration
run e2e pnpm test:e2e
run ui bash -c "cd apps/ui && npx vitest run --config vitest.config.ts"
run playwright bash -c "cp /tmp/frbench/pw-local.config.template.ts apps/ui/playwright.local.config.ts && cd apps/ui && npx playwright test --config playwright.local.config.ts"
run injection pnpm test:injection
echo "all done" >> "$SUM"
