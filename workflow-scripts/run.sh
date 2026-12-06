#!/bin/bash
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /home/user/Forerunner
( while true; do for f in $(find /tmp -maxdepth 5 -path '*fr-two-homes-*/home-ada/model-calls.jsonl' 2>/dev/null); do cp "$f" $S/cap/ada-model-calls.jsonl 2>/dev/null; done; sleep 0.3; done ) &
CP=$!
flock -w 1800 /tmp/frbench/heavy.lock pnpm exec vitest run --project e2e tests/e2e/scenarios/10-two-people.scenario.test.ts -t 'Ada and Bob each run' --silent=false > $S/run.log 2>&1
echo "exit $?" >> $S/run.log
kill $CP
