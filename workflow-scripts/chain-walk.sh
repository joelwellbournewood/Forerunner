#!/bin/bash
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /tmp/frbench/wt-sc10 || exit 1
N=sc10-chain-$1
node scripts/bench/start.mjs --name $N --daemon-port 49370 --ui-port 2970 --fresh --provider bench --env FORERUNNER_BENCH_PLAN=chain > $SP/chain-$1-start.log 2>&1 || { echo "start failed"; tail -20 $SP/chain-$1-start.log; exit 1; }
timeout 1000 node $SP/chain-walk.cjs $N > $SP/chain-$1.json 2> $SP/chain-$1.err
echo "walk exit $?"
node $SP/tp-runs.cjs $N > $SP/chain-$1-runs.json 2>&1
node scripts/bench/stop.mjs --name $N > /dev/null 2>&1
echo stopped
