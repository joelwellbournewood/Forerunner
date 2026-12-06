#!/bin/bash
# Runs any of the three baseline suite runs that baseline.sh did not finish (its shell may be
# stopped at its time limit). Same command as baseline.sh, in the a6a1f155 worktree.
B=/tmp/frbench/wt-split-base
L=/tmp/frbench/heavy.lock
S=/tmp/frbench/split-base-summary.txt
while kill -0 850 2>/dev/null; do sleep 20; done
echo "== baseline.sh gone $(date -u +%T)" >> $S
cd $B/apps/ui
for i in 1 2 3; do
  grep -q "^suite $i exit=" $S && continue
  echo "== suite $i (rest) queued $(date -u +%T)" >> $S
  flock $L bash -c "a=\$(date +%s.%N); echo locked \$(date -u +%T) >> $S; FORCE_COLOR=1 SPLIT_TIMES_OUT=/tmp/frbench/split-base-suite$i-times.json npx vitest run --config vitest.config.ts --reporter=default --reporter=/tmp/frbench/split-tools/suite-times-reporter.mjs > /tmp/frbench/split-base-suite$i.log 2>&1; ec=\$?; b=\$(date +%s.%N); echo \"suite $i exit=\$ec wall=\$(echo \"\$b - \$a\" | bc) s end \$(date -u +%T)\" >> $S"
done
echo "== REST DONE $(date -u +%T)" >> $S
