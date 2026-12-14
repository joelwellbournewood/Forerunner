#!/bin/bash
cd /home/user/Forerunner/.claude/worktrees/wf_15c7a1fd-8aa-1 || exit 9
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp FORCE_COLOR=0
OUT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
run() {
  name=$1; shift
  echo "== $name start $(date -u +%H:%M:%S) load $(cut -d' ' -f1-3 /proc/loadavg)" >> $OUT/final-status.txt
  flock /tmp/frbench/heavy.lock "$@" > $OUT/final-$name.log 2>&1
  rc=$?
  echo "== $name exit $rc end $(date -u +%H:%M:%S) load $(cut -d' ' -f1-3 /proc/loadavg)" >> $OUT/final-status.txt
}
: > $OUT/final-status.txt
echo "HEAD $(git rev-parse HEAD)" >> $OUT/final-status.txt
run check pnpm check
run ui pnpm --filter @forerunner/ui test
run integration pnpm test:integration
run e2e pnpm test:e2e
echo "== all done" >> $OUT/final-status.txt
