#!/bin/bash
cd /home/user/Forerunner || exit 9
L=/tmp/frbench/f24push
echo "head $(git rev-parse --short HEAD) start $(date -u +%H:%M:%S)" > $L/summary.txt
run() { local n=$1; shift; local t0=$(date +%s); "$@" > $L/$n.log 2>&1; local rc=$?; echo "$n rc=$rc $(( $(date +%s)-t0 ))s" >> $L/summary.txt; return $rc; }
run check pnpm check
run ui pnpm --filter @forerunner/ui test
run integration pnpm test:integration
run e2e pnpm test:e2e
echo "end $(date -u +%H:%M:%S)" >> $L/summary.txt
