#!/bin/bash
# Runs the four suites one after another, each under the heavy lock; the start and end times
# are taken inside the lock, the head sha is each log's first line.
D=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/push-step3m
W=/home/user/Forerunner/.claude/worktrees/wf_ffd32333-0b0-1
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp FORCE_COLOR=0
suite() {
  local name=$1 dir=$2; shift 2
  local log=$D/$name.log
  (cd "$W" && git rev-parse HEAD) > "$log"
  (cd "$dir" && flock /tmp/frbench/heavy.lock bash -c '
      s=$(date -u +%FT%TZ); "$@"; c=$?; e=$(date -u +%FT%TZ)
      echo "'"$name"' start=$s end=$e exit=$c" >> '"$D"'/summary.txt; exit $c' _ "$@") >> "$log" 2>&1
}
suite check "$W" pnpm check
suite ui "$W/apps/ui" pnpm exec vitest run --config vitest.config.ts
suite integration "$W" pnpm test:integration
suite e2e "$W" pnpm test:e2e
echo done >> "$D/summary.txt"
