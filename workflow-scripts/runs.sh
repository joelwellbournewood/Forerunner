#!/bin/bash
# Resumable timing runs. Each step runs under the heavy lock; time is measured inside the lock.
OUT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/runs
HEAD=/tmp/frbench/wt-sk-stopfix-split
BASE=/tmp/frbench/wt-sk-stopfix-split-base
step() { # name dir args...
  local name=$1 dir=$2; shift 2
  [ -f "$OUT/$name.done" ] && return
  flock /tmp/frbench/heavy.lock bash -c '
    name=$1; dir=$2; out=$3; shift 3
    cd "$dir/apps/ui"
    s=$(date +%s.%N)
    pnpm vitest run --config vitest.config.ts --reporter=default --reporter=json --outputFile.json="$out/$name.json" "$@" > "$out/$name.log" 2>&1
    rc=$?
    e=$(date +%s.%N)
    echo "$name rc=$rc wall=$(echo "$e - $s" | bc) start=$(date -d @${s%.*} +%T) load=$(cut -d" " -f1-3 /proc/loadavg)" >> "$out/summary.txt"
  ' _ "$name" "$dir" "$OUT" "$@"
  touch "$OUT/$name.done"
}
for f in core sessions quit tasks start-check budgets merge takeout repository github-waits skills; do
  step "alone-$f" "$HEAD" "test/real-daemon-$f.test.ts"
done
step suite-head-1 "$HEAD"
step suite-base-1 "$BASE"
step suite-head-2 "$HEAD"
step suite-base-2 "$BASE"
step suite-head-3 "$HEAD"
step suite-base-3 "$BASE"
echo ALLDONE >> "$OUT/summary.txt"
