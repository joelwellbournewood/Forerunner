#!/bin/bash
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
W=/tmp/frbench/wt-sk-stopfix-stop
for i in 1 2 3 4 5; do
  (cd $W/apps/ui && timeout 900 flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts test/stop-window-real.test.ts > $SP/five-stopwin-$i.log 2>&1; echo "stopwin $i exit $?" >> $SP/five-summary.txt)
  (cd $W/apps/ui && timeout 900 flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts test/real-daemon-start-check.test.ts -t "after three samples of a kind at half the guess" > $SP/five-planfig-$i.log 2>&1; echo "planfig $i exit $?" >> $SP/five-summary.txt)
  (cd $W/apps/ui && timeout 900 flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts test/sessions-tab.test.tsx -t sk-stopfix > $SP/five-tab-$i.log 2>&1; echo "tab $i exit $?" >> $SP/five-summary.txt)
  (cd $W && timeout 900 flock /tmp/frbench/heavy.lock pnpm vitest run --project unit packages/runtime/test/event-lines.test.ts packages/runtime/test/run-indicator.test.ts packages/runtime/test/skills-read-once.test.ts > $SP/five-unit-$i.log 2>&1; echo "unit $i exit $?" >> $SP/five-summary.txt)
done
echo DONE >> $SP/five-summary.txt
