#!/bin/bash
# usage: fx-uitest.sh <log> <file> [-t pattern]
log="$1"; shift
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-3/apps/ui || exit 9
timeout 1500 flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts "$@" > "$log" 2>&1
echo "exit $?"
