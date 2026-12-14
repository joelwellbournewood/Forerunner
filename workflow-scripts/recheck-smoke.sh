#!/bin/sh
# Independent recheck: the fixup's smoke journey on a fresh --provider bench bench.
cd /home/user/Forerunner/.claude/worktrees/wf_923a2f93-0ed-10 || exit 1
export FRBENCH_ROOT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/recheck-frbench
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp
R=$FRBENCH_ROOT
node scripts/bench/start.mjs --name rck111 --daemon-port 47881 --ui-port 47882 --fresh --provider bench > $R/start.log 2>&1; echo "start $?"
node scripts/bench/journeys/smoke.cjs rck111 > $R/smoke.log 2>&1; echo "smoke $?"
node scripts/bench/stop.mjs --name rck111 > $R/stop.log 2>&1; echo "stop $?"
