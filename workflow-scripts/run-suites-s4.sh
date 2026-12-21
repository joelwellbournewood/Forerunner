#!/usr/bin/env bash
# Runs the join's suites one after another, each under the shared lock with the 36-character TMPDIR.
set -u
W=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wt-s4-join
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/join-s4
PW=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/pw-browsers
LOCK=/tmp/frbench/heavy.lock
T=/tmp/w36/RUNNER-1-AppData-Local-Temp
OUT=$S/suites-runner.out
: > "$OUT"

run() {
  local n=$1 name=$2; shift 2
  local log=$S/suites-$n-$name.log
  git -C "$W" rev-parse HEAD > "$log"
  echo "\$ flock $LOCK env TMPDIR=$T $*" >> "$log"
  echo "queued (waiting for lock): $(date -u '+%Y-%m-%d %H:%M:%S UTC')" >> "$log"
  flock "$LOCK" env TMPDIR="$T" bash -c 'echo "lock taken: $(date -u "+%Y-%m-%d %H:%M:%S UTC")"; exec "$@"' _ "$@" >> "$log" 2>&1 < /dev/null
  local rc=$?
  echo "ended: $(date -u '+%Y-%m-%d %H:%M:%S UTC')" >> "$log"
  echo "exit $rc" >> "$log"
  echo "suite $n $name exit $rc ($(date -u '+%H:%M:%S UTC'))" >> "$OUT"
}

run 1 check pnpm -C "$W" check
run 2 ui-unit pnpm -C "$W/apps/ui" exec vitest run --config vitest.config.ts
run 3 playwright env PLAYWRIGHT_BROWSERS_PATH="$PW" pnpm -C "$W/apps/ui" test:ui --trace off
run 4 integration pnpm -C "$W" test:integration
run 5 e2e pnpm -C "$W" test:e2e
run 6 live pnpm -C "$W" --filter @forerunner/live test
run 6 live-verbose pnpm -C "$W" --filter @forerunner/live exec vitest run --reporter=verbose

# 7: cargo only if the desktop shell changed since a08c961.
log=$S/suites-7-cargo.log
git -C "$W" rev-parse HEAD > "$log"
echo "\$ git -C $W diff --stat a08c96180b6100f772b38f79de745bc7de1b0ddf HEAD -- apps/desktop/src-tauri" >> "$log"
stat=$(git -C "$W" diff --stat a08c96180b6100f772b38f79de745bc7de1b0ddf HEAD -- apps/desktop/src-tauri)
if [ -z "$stat" ]; then
  echo "(empty: no change under apps/desktop/src-tauri since a08c961; cargo not run)" >> "$log"
  echo "suite 7 cargo skipped: diff empty" >> "$OUT"
else
  echo "$stat" >> "$log"
  echo "suite 7 cargo: diff not empty, run by hand" >> "$OUT"
fi
echo "all done $(date -u '+%H:%M:%S UTC')" >> "$OUT"
