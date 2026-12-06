#!/bin/bash
# Session-engine journey (FORERUNNER_BENCH_PLAN=chain), $1 = before|after.
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /tmp/frbench/wt-sc10 || exit 1
N=sc10-se-$1
node scripts/bench/start.mjs --name $N --daemon-port 49370 --ui-port 2970 --fresh --provider bench --env FORERUNNER_BENCH_PLAN=chain --env FORERUNNER_BENCH_DELAY_MS=600 > $SP/se-$1-start.log 2>&1 || { echo "start failed"; tail -20 $SP/se-$1-start.log; exit 1; }
timeout 1200 node scripts/bench/journeys/session-engine.cjs $N $1 > $SP/se-$1-journey.log 2>&1
echo "journey exit $?"
cp /tmp/frbench/$N/steps/$1-session-engine.json $SP/se-$1-result.json 2>/dev/null
node $SP/tp-runs.cjs $N > $SP/se-$1-runs.json 2>&1
node scripts/bench/stop.mjs --name $N > /dev/null 2>&1
echo stopped
