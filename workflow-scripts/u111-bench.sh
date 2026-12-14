#!/bin/sh
# Red then green: the smoke journey before (author's head) and after the fixup, each on a fresh bench.
cd /home/user/Forerunner/.claude/worktrees/wf_923a2f93-0ed-8 || exit 1
R=$FRBENCH_ROOT
for run in red green; do
  if [ $run = red ]; then J=scripts/bench/journeys/u111-smoke-before.tmp.cjs; else J=scripts/bench/journeys/smoke.cjs; fi
  node scripts/bench/start.mjs --name u111$run --daemon-port 47861 --ui-port 47862 --fresh --provider bench > $R/$run-start.log 2>&1; echo "$run start $?"
  node $J u111$run > $R/$run-smoke.log 2>&1; echo "$run smoke $?"
  node scripts/bench/stop.mjs --name u111$run > $R/$run-stop.log 2>&1; echo "$run stop $?"
done
