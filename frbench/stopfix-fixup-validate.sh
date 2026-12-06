#!/bin/bash
# sk-stopfix fix-up: full validation, one heavy command at a time under the heavy lock.
W=/tmp/frbench/wt-sk-stopfix
L=/tmp/frbench/heavy.lock
S=/tmp/frbench/stopfix-fixup-validate-summary.txt
: > $S
run() { # name dir cmd
  local n=$1 d=$2; shift 2
  echo "== $n queued $(date -u +%T)" >> $S
  flock $L bash -c "cd $d && a=\$(date +%s); echo \"$n locked \$(date -u +%T)\" >> $S; $* > /tmp/frbench/stopfix-fixup-validate-$n.log 2>&1; ec=\$?; b=\$(date +%s); echo \"$n exit=\$ec wall=\$((b-a)) s end \$(date -u +%T)\" >> $S"
}
for i in 1 2 3 4 5; do
  run "changed-ui-$i" $W/apps/ui "FORCE_COLOR=0 npx vitest run --config vitest.config.ts test/real-daemon-stop-window.test.ts test/browser-imports.test.ts test/sessions-tab.test.tsx"
  run "changed-runtime-$i" $W "FORCE_COLOR=0 npx vitest run --project unit packages/runtime/test/run-indicator.test.ts packages/runtime/test/session.test.ts"
done
run check $W "pnpm check"
run integration $W "pnpm test:integration"
run e2e $W "pnpm test:e2e"
run ui $W/apps/ui "FORCE_COLOR=0 npx vitest run --config vitest.config.ts --reporter=default --reporter=json --outputFile.json=/tmp/frbench/stopfix-fixup-ui.json"
cp /tmp/frbench/pw-local.config.template.ts $W/apps/ui/playwright.local.config.ts
run playwright $W/apps/ui "npx playwright test --config playwright.local.config.ts --trace off"
rm -f $W/apps/ui/playwright.local.config.ts
echo "VALIDATE DONE $(date -u +%T)" >> $S
