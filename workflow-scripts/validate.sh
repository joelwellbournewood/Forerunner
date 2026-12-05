#!/bin/bash
# Runs the merge validation one heavy command at a time under the shared lock.
L=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/logs
R=/home/user/Forerunner
S=$L/summary.txt
run() { # name, dir, command...
  local name=$1 dir=$2; shift 2
  echo "$(date -u +%H:%M:%S) start $name" >> $S
  ( cd "$dir" && flock /tmp/frbench/heavy.lock "$@" ) > $L/$name.log 2>&1
  local rc=$?
  echo "$(date -u +%H:%M:%S) end $name exit $rc" >> $S
  return $rc
}
run check $R env DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0 pnpm check
run ui-vitest $R/apps/ui npx vitest run --config vitest.config.ts
cp /tmp/frbench/pw-local.config.template.ts $R/apps/ui/playwright.local.config.ts
run playwright $R/apps/ui npx playwright test --config playwright.local.config.ts
rm -f $R/apps/ui/playwright.local.config.ts
run integration $R pnpm test:integration
run e2e $R pnpm test:e2e
run injection $R pnpm test:injection
echo "$(date -u +%H:%M:%S) all done" >> $S
