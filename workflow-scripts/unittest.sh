#!/bin/bash
# usage: unittest.sh <log name> <test files relative to the worktree...>
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-1 || exit 2
LOG=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/$1.log
shift
flock /tmp/frbench/heavy.lock npx vitest run --project unit "$@" > "$LOG" 2>&1
echo "EXIT $?"
grep -E "×|FAIL|AssertionError|Error:|Expected|Received|expected|Tests " "$LOG" | head -30
