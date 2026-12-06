#!/bin/bash
cd /tmp/frbench/wt-sk-stopfix
export FORCE_COLOR=0
for i in 1 2 3 4 5; do
  echo "== run $i: catalog"
  pnpm vitest run --project unit packages/runtime/test/skills-find-repo.test.ts -t "W8j-wf-firstfail" 2>&1 | grep -E "Tests |FAIL|×"
  echo "== run $i: real-daemon (GET /skills) + reading case"
  (cd apps/ui && pnpm vitest run --config vitest.config.ts test/real-daemon.test.ts -t "W8j-wf-firstfail|first read outlasts the list's wait is in 'reading'" 2>&1 | grep -E "Tests |FAIL|×")
  echo "== run $i: session log (stop-window-real)"
  (cd apps/ui && pnpm vitest run --config vitest.config.ts test/stop-window-real.test.ts -t "W8j-wf-firstfail" 2>&1 | grep -E "Tests |FAIL|×")
  echo "== run $i: UI panel"
  (cd apps/ui && pnpm vitest run --config vitest.config.ts test/extensions.test.tsx -t "W8j-wf-firstfail|still being read says so under its name" 2>&1 | grep -E "Tests |FAIL|×")
done
