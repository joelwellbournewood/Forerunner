#!/bin/bash
# usage: rttest.sh <logname> <pkgdir relative to repo> <vitest args...>  (under the heavy lock)
log="/tmp/frbench/fix-w8h-github-words/logs/$1.log"
pkg="$2"
shift 2
cd "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-4/$pkg" || exit 2
flock /tmp/frbench/heavy.lock npx vitest run "$@" > "$log" 2>&1
code=$?
echo "exit $code" >> "$log"
echo "exit $code"
grep -E 'Tests  |Test Files|×|FAIL' "$log" | head -40
