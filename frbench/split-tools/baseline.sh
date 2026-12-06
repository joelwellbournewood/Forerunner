#!/bin/bash
# Baseline on a6a1f155 (detached worktree /tmp/frbench/wt-split-base): the real-daemon file
# alone with the JSON reporter (names and per-case durations) and a reporter of per-describe
# durations, then the full UI suite three times. Each command under the heavy lock.
B=/tmp/frbench/wt-split-base
L=/tmp/frbench/heavy.lock
S=/tmp/frbench/split-base-summary.txt
: > $S
cd $B && flock $L pnpm install --frozen-lockfile > /tmp/frbench/split-base-install.log 2>&1
echo "install exit=$? $(date -u +%T)" >> $S
cd $B/apps/ui
echo "== alone start $(date -u +%T)" >> $S
s=$(date +%s)
flock $L bash -c "echo locked \$(date -u +%T) >> $S; FORCE_COLOR=1 SPLIT_TIMES_OUT=/tmp/frbench/split-before-times.json npx vitest run test/real-daemon.test.ts --config vitest.config.ts --reporter=json --outputFile.json=/tmp/frbench/split-before.json --reporter=/tmp/frbench/split-tools/suite-times-reporter.mjs --reporter=default > /tmp/frbench/split-before-run.log 2>&1; echo exit=\$? >> $S; echo end \$(date -u +%T) >> $S"
for i in 1 2 3; do
  echo "== suite $i queued $(date -u +%T)" >> $S
  flock $L bash -c "a=\$(date +%s.%N); echo locked \$(date -u +%T) >> $S; FORCE_COLOR=1 SPLIT_TIMES_OUT=/tmp/frbench/split-base-suite$i-times.json npx vitest run --config vitest.config.ts --reporter=default --reporter=/tmp/frbench/split-tools/suite-times-reporter.mjs > /tmp/frbench/split-base-suite$i.log 2>&1; ec=\$?; b=\$(date +%s.%N); echo \"suite $i exit=\$ec wall=\$(echo \"\$b - \$a\" | bc) s end \$(date -u +%T)\" >> $S"
done
echo "== ALL DONE $(date -u +%T)" >> $S
