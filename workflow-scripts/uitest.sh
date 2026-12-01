#!/bin/bash
# usage: uitest.sh <test file relative to apps/ui> <pattern> <log name>
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-1/apps/ui || exit 2
LOG=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/$3.log
if [ -n "$2" ]; then
  flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts "$1" -t "$2" > "$LOG" 2>&1
else
  flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts "$1" > "$LOG" 2>&1
fi
echo "EXIT $?"
grep -E "✓|×|FAIL|AssertionError|Error:|Expected|Received|expected|Tests " "$LOG" | head -${4:-30}
