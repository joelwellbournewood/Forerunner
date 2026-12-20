#!/bin/bash
# Fixup round 3 follow-up: the one failing Playwright file alone, once at the head and once at
# 91871cf8 (a detached worktree), each under the heavy lock with the 36-character TMPDIR.
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
L=$S/sbx-suites-3
PW=$S/pw-browsers
run() {
  local name=$1 tree=$2
  shift 2
  echo "$name queued $(date -u +%T)" >> "$L/progress.txt"
  flock /tmp/frbench/heavy.lock env -u FORERUNNER_ANTHROPIC_API_KEY -u FORERUNNER_TEST_GITHUB_TOKEN -u GH_TOKEN -u GITHUB_TOKEN -u ANTHROPIC_BASE_URL TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp bash -c '
    name=$1; L=$2; tree=$3; shift 3
    echo "$name locked $(date -u +%T) TMPDIR=$TMPDIR" >> "$L/progress.txt"
    s=$(date +%s.%N)
    { git -C "$tree" rev-parse HEAD; "$@"; } > "$L/$name.log" 2>&1
    rc=$?
    e=$(date +%s.%N)
    t=$(echo "$e - $s" | bc)
    echo "$name exit=$rc wall=${t}s" >> "$L/followups.txt"
    echo "$name done exit=$rc $(date -u +%T)" >> "$L/progress.txt"
  ' _ "$name" "$L" "$tree" "$@"
}
: > "$L/followups.txt"
run alone-head-connection-spec "$S/wt-sbx" env PLAYWRIGHT_BROWSERS_PATH="$PW" pnpm -C "$S/wt-sbx/apps/ui" test:ui --trace off e2e/connection.spec.ts
run alone-base-connection-spec "$S/wt-sbx-base3" env PLAYWRIGHT_BROWSERS_PATH="$PW" pnpm -C "$S/wt-sbx-base3/apps/ui" test:ui --trace off e2e/connection.spec.ts
echo "follow-ups done $(date -u +%T)" >> "$L/progress.txt"
