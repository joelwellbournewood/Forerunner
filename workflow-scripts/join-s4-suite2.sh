#!/usr/bin/env bash
# Suite 2 (UI unit) with pnpm exec, as validation.md runs it from apps/ui.
set -u
WT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wt-s4-join
D=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/join-s4
LOCKED=(flock /tmp/frbench/heavy.lock env TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp)
log="$D/suites-2-ui-unit.log"
git -C "$WT" rev-parse HEAD > "$log"
set -- pnpm -C "$WT/apps/ui" exec vitest run --config vitest.config.ts
echo "\$ ${LOCKED[*]} $*" >> "$log"
echo "queued (waiting for lock): $(date -u '+%Y-%m-%d %H:%M:%S UTC')" >> "$log"
"${LOCKED[@]}" bash -c 'echo "lock taken: $(date -u "+%Y-%m-%d %H:%M:%S UTC")"; exec "$@"' _ "$@" >> "$log" 2>&1
rc=$?
echo "ended: $(date -u '+%Y-%m-%d %H:%M:%S UTC')" >> "$log"
echo "exit $rc" >> "$log"
echo "suite 2 ui-unit exit $rc"
