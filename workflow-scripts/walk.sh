#!/bin/bash
L=/tmp/frbench/fix-w8h-github-words/logs
ls "$L" | wc -l
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-4 || exit 2
timeout 900 node /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/walk.cjs fix-w8h-github-words > "$L/walk.log" 2>&1
echo "walk exit $?"
tail -15 "$L/walk.log"
