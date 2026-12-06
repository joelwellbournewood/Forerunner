#!/bin/bash
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /tmp/frbench/wt-sc10
for i in 1 2 3 4 5; do
  timeout 1500 flock -w 1200 /tmp/frbench/heavy.lock pnpm exec vitest run --project e2e tests/e2e/scenarios/10-two-people.scenario.test.ts --reporter=default --silent=false > $SP/sc10-fixed-$i.log 2>&1
  ec=$?
  echo "run $i exit=$ec $(grep -E 'Tests +[0-9]' $SP/sc10-fixed-$i.log | tr -s ' ') $(grep -E 'Duration' $SP/sc10-fixed-$i.log | tr -s ' ') span=$(node $SP/ada-span.cjs $SP/sc10-fixed-$i.log 2>&1)"
done
