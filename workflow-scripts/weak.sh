#!/bin/bash
# usage: weak.sh NAME "python-edit-script" -- unit|ui|inj test-args...
# applies the edit, runs tests, restores, prints summary
set -u
WT=/tmp/frbench/check2-helpers-visible
NAME=$1; shift
EDIT=$1; shift
KIND=$1; shift
LOG=/tmp/frbench/check2hv-logs/w-$NAME.log
cd $WT
python3 -c "$EDIT" || { echo "EDIT FAILED"; exit 1; }
git diff --stat > $LOG
git diff >> $LOG
case $KIND in
  unit) (cd $WT && flock /tmp/frbench/heavy.lock npx vitest run --project unit "$@") >> $LOG 2>&1 ;;
  ui) (cd $WT/apps/ui && flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts "$@") >> $LOG 2>&1 ;;
  inj) (cd $WT && flock /tmp/frbench/heavy.lock npx vitest run --project unit "$@") >> $LOG 2>&1 ;;
esac
echo "exit $?" >> $LOG
git checkout -- . 
echo "== $NAME: status after restore: [$(git status --short | tr '\n' ' ')]"
grep -E "Test Files|Tests  |exit " $LOG | tail -3
grep -E "^ *(FAIL|×) " $LOG | sort -u | head -20
grep -E "AssertionError|expected .* to |Error: " $LOG | sort | uniq -c | sort -rn | head -12
