#!/bin/bash
cd /home/user/Forerunner
O=/tmp/frbench/step3/merged2
run() { name=$1; shift; echo "== $name start $(date -u +%T)" >> $O/summary.txt; flock /tmp/frbench/heavy.lock "$@" > $O/$name.txt 2>&1; rc=$?; echo "== $name exit $rc $(date -u +%T)" >> $O/summary.txt; }
run install pnpm install --frozen-lockfile
run check pnpm check
run ui bash -c 'cd apps/ui && pnpm exec vitest run --config vitest.config.ts'
run integration pnpm test:integration
run e2e pnpm test:e2e
echo ALLDONE >> $O/summary.txt
