#!/bin/bash
# Every suite on the final head, one at a time under the heavy lock, with the 36-character TMPDIR.
# Each suite's time is taken inside the lock (lock waits are not counted).
L=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/push-winfix/suites
W=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wt-winfix
mkdir -p "$L"
cd "$W" || exit 1
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp
export PLAYWRIGHT_BROWSERS_PATH=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/pw-browsers
echo "head $(git rev-parse HEAD) $(date -u +%FT%TZ)" > "$L/head.txt"
git status --short >> "$L/head.txt"
: > "$L/status.txt"
echo "install queued $(date -u +%T)" >> "$L/status.txt"
flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile > "$L/install.log" 2>&1; echo "install exit $? $(date -u +%T)" >> "$L/status.txt"
run() {
  local name=$1 dir=$2
  shift 2
  echo "$name queued $(date -u +%T)" >> "$L/status.txt"
  flock /tmp/frbench/heavy.lock bash -c '
    name=$1; dir=$2; L=$3; shift 3
    echo "$name locked $(date -u +%T) TMPDIR=$TMPDIR" >> "$L/status.txt"
    s=$(date +%s.%N)
    { git -C "$dir" rev-parse HEAD; (cd "$dir" && "$@"); } > "$L/$name.log" 2>&1
    rc=$?
    e=$(date +%s.%N)
    echo "$name exit $rc $(date -u +%T) $(echo "$e - $s" | bc) s" >> "$L/status.txt"
  ' _ "$name" "$dir" "$L" "$@"
}
run check "$W" pnpm check
run ui-vitest "$W/apps/ui" pnpm vitest run --config vitest.config.ts
run ui-playwright "$W/apps/ui" pnpm test:ui
run integration "$W" pnpm test:integration
run e2e "$W" pnpm test:e2e
echo "all done $(date -u +%T)" >> "$L/status.txt"
