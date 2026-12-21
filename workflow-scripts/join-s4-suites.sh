#!/usr/bin/env bash
# Runs the seven verification suites one after another, each under the shared lock.
set -u
WT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wt-s4-join
D=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/join-s4
PW=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/pw-browsers
LOCKED=(flock /tmp/frbench/heavy.lock env TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp)
run() {
  local n="$1" name="$2"; shift 2
  local log="$D/suites-$n-$name.log"
  git -C "$WT" rev-parse HEAD > "$log"
  echo "\$ ${LOCKED[*]} $*" >> "$log"
  echo "queued (waiting for lock): $(date -u '+%Y-%m-%d %H:%M:%S UTC')" >> "$log"
  "${LOCKED[@]}" bash -c 'echo "lock taken: $(date -u "+%Y-%m-%d %H:%M:%S UTC")"; exec "$@"' _ "$@" >> "$log" 2>&1
  local rc=$?
  echo "ended: $(date -u '+%Y-%m-%d %H:%M:%S UTC')" >> "$log"
  echo "exit $rc" >> "$log"
  echo "suite $n $name exit $rc"
}
run 1 check pnpm -C "$WT" check
run 2 ui-unit pnpm -C "$WT/apps/ui" vitest run --config vitest.config.ts
run 3 playwright env PLAYWRIGHT_BROWSERS_PATH="$PW" pnpm -C "$WT/apps/ui" test:ui --trace off
run 4 integration pnpm -C "$WT" test:integration
run 5 e2e pnpm -C "$WT" test:e2e
run 6 live pnpm -C "$WT" --filter @forerunner/live test
