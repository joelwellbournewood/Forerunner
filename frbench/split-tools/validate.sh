#!/bin/bash
# Full validation of the split, one heavy command at a time under the heavy lock.
W=/tmp/frbench/wt-sk-stopfix
L=/tmp/frbench/heavy.lock
S=/tmp/frbench/split-validate-summary.txt
: > $S
run() { # name dir cmd
  local n=$1 d=$2; shift 2
  echo "== $n queued $(date -u +%T)" >> $S
  flock $L bash -c "cd $d && a=\$(date +%s); echo \"$n locked \$(date -u +%T)\" >> $S; $* > /tmp/frbench/split-validate-$n.log 2>&1; ec=\$?; b=\$(date +%s); echo \"$n exit=\$ec wall=\$((b-a)) s end \$(date -u +%T)\" >> $S"
}
run check $W "pnpm check"
run integration $W "pnpm test:integration"
run e2e $W "pnpm test:e2e"
run ui $W/apps/ui "FORCE_COLOR=1 SPLIT_TIMES_OUT=/tmp/frbench/split-validate-ui-times.json npx vitest run --config vitest.config.ts --reporter=default --reporter=/tmp/frbench/split-tools/suite-times-reporter.mjs"
cp /tmp/frbench/pw-local.config.template.ts $W/apps/ui/playwright.local.config.ts
run playwright $W/apps/ui "npx playwright test --config playwright.local.config.ts --trace off"
rm -f $W/apps/ui/playwright.local.config.ts
echo "VALIDATE DONE $(date -u +%T)" >> $S
