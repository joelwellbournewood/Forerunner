#!/bin/bash
# Two-person bench journey, $1 = before|after (plans.ts swapped by the caller).
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /tmp/frbench/wt-sc10 || exit 1
A=sc10-$1-ada; B=sc10-$1-bob
node scripts/bench/start.mjs --name $A --daemon-port 49360 --ui-port 2960 --fresh --provider bench --githost 49362 --users ada,bob --org team --env "FORERUNNER_BENCH_LONG=Write the guide for members" > $SP/tp-$1-start-ada.log 2>&1 || { echo "ada start failed"; tail -20 $SP/tp-$1-start-ada.log; exit 1; }
node scripts/bench/start.mjs --name $B --daemon-port 49361 --ui-port 2961 --fresh --provider bench --githost-shared $A --githost-user bob > $SP/tp-$1-start-bob.log 2>&1 || { echo "bob start failed"; tail -20 $SP/tp-$1-start-bob.log; node scripts/bench/stop.mjs --name $A; exit 1; }
timeout 1500 node scripts/bench/journeys/two-people.cjs $A $B > $SP/tp-$1-journey.log 2>&1
echo "journey exit $?"
cp /tmp/frbench/$A/steps/two-people-result.json $SP/tp-$1-result.json 2>/dev/null
node $SP/tp-runs.cjs $A > $SP/tp-$1-runs.json 2>&1
node scripts/bench/stop.mjs --name $B > /dev/null 2>&1; node scripts/bench/stop.mjs --name $A > /dev/null 2>&1
echo stopped
