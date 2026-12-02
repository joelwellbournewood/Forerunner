#!/bin/bash
# Typecheck and lint under the heavy lock; logs in the area's log dir.
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-4 || exit 2
log=/tmp/frbench/fix-w8h-github-words/logs/$1.log
{ flock /tmp/frbench/heavy.lock pnpm typecheck; echo "typecheck exit $?"; npx biome check . 2>&1 | tail -40; echo "biome exit ${PIPESTATUS[0]}"; } > "$log" 2>&1
grep -E 'error TS|exit|✖|×|Found [0-9]+ error' "$log" | head -40
