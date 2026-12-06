#!/bin/bash
# After the split (worktree /tmp/frbench/wt-sk-stopfix): the UI typecheck, each new file alone
# with the JSON reporter (names) and the per-describe reporter, then the full UI suite three
# times. Each command under the heavy lock.
W=/tmp/frbench/wt-sk-stopfix
L=/tmp/frbench/heavy.lock
S=/tmp/frbench/split-after-summary.txt
: > $S
cd $W
flock $L bash -c "npx tsc -p apps/ui/tsconfig.json --noEmit > /tmp/frbench/split-after-tsc.log 2>&1; echo \"tsc exit=\$? \$(date -u +%T)\" >> $S"
cd $W/apps/ui
for f in core sessions quit tasks start-check budgets merge takeout repository github-waits skills; do
  flock $L bash -c "a=\$(date +%s.%N); FORCE_COLOR=1 SPLIT_TIMES_OUT=/tmp/frbench/split-after-$f-times.json npx vitest run test/real-daemon-$f.test.ts --config vitest.config.ts --reporter=json --outputFile.json=/tmp/frbench/split-after-$f.json --reporter=/tmp/frbench/split-tools/suite-times-reporter.mjs --reporter=default > /tmp/frbench/split-after-$f.log 2>&1; ec=\$?; b=\$(date +%s.%N); echo \"alone $f exit=\$ec wall=\$(echo \"\$b - \$a\" | bc) end \$(date -u +%T)\" >> $S"
done
for i in 1 2 3; do
  echo "== suite $i queued $(date -u +%T)" >> $S
  flock $L bash -c "a=\$(date +%s.%N); echo locked \$(date -u +%T) >> $S; FORCE_COLOR=1 SPLIT_TIMES_OUT=/tmp/frbench/split-after-suite$i-times.json npx vitest run --config vitest.config.ts --reporter=default --reporter=/tmp/frbench/split-tools/suite-times-reporter.mjs > /tmp/frbench/split-after-suite$i.log 2>&1; ec=\$?; b=\$(date +%s.%N); echo \"suite $i exit=\$ec wall=\$(echo \"\$b - \$a\" | bc) s end \$(date -u +%T)\" >> $S"
done
echo "== ALL DONE $(date -u +%T)" >> $S
