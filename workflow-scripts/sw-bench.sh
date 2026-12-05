#!/bin/bash
# Skills bench step (scripts/bench/README.md "Skills journey") on fix/win-statuswrite.
cd /tmp/frbench/statuswrite-wt || exit 1
NAME=sw-skills
node scripts/bench/start.mjs --name $NAME --daemon-port 49624 --ui-port 3224 --fresh --provider bench --githost 49625 > /tmp/frbench/sw-measure/bench-start.log 2>&1
echo "start rc=$?"; tail -5 /tmp/frbench/sw-measure/bench-start.log
DIR=$(node -e 'const l=require("fs").readFileSync("/tmp/frbench/sw-measure/bench-start.log","utf8");const m=l.match(/(\/[^\s]*sw-skills)\b/);console.log(m?m[1]:"")')
echo "dir=$DIR"
node scripts/bench/journeys/skills.cjs $NAME after --repo bench/seeded > /tmp/frbench/sw-measure/bench-journey.log 2>&1
echo "journey rc=$?"; tail -25 /tmp/frbench/sw-measure/bench-journey.log
node scripts/bench/stop.mjs --name $NAME > /tmp/frbench/sw-measure/bench-stop.log 2>&1
echo "stop rc=$?"; tail -3 /tmp/frbench/sw-measure/bench-stop.log
echo BENCHDONE
