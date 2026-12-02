#!/bin/bash
# Runs one heavy suite under the shared lock; logs to the scratchpad. Usage: suite.sh <name>
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
WT=/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5
LOG="$SP/suite-$1.log"
cd "$WT" || exit 1
start=$(date +%s)
case "$1" in
  check) DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0 flock /tmp/frbench/heavy.lock pnpm check > "$LOG" 2>&1 ;;
  integration) flock /tmp/frbench/heavy.lock pnpm test:integration > "$LOG" 2>&1 ;;
  e2e) flock /tmp/frbench/heavy.lock pnpm test:e2e > "$LOG" 2>&1 ;;
  ui) cd apps/ui && flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts > "$LOG" 2>&1 ;;
  pw) cd apps/ui && flock /tmp/frbench/heavy.lock npx playwright test --config playwright.local.config.ts > "$LOG" 2>&1 ;;
  injection) flock /tmp/frbench/heavy.lock pnpm test:injection > "$LOG" 2>&1 ;;
esac
code=$?
echo "EXIT $code after $(( $(date +%s) - start )) s" >> "$LOG"
tail -30 "$LOG"
