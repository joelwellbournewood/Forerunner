#!/bin/bash
# usage: uitest.sh <logname> <vitest args...>  (runs in apps/ui under the heavy lock)
log="/tmp/frbench/fix-w8h-github-words/logs/$1.log"
shift
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-4/apps/ui || exit 2
flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts "$@" > "$log" 2>&1
code=$?
echo "exit $code" >> "$log"
echo "exit $code"
grep -E 'Tests  |Test Files|✓|×|FAIL' "$log" | head -40
