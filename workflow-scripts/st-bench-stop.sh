#!/bin/bash
# Stop the w8j-start-truth bench (its own pids, through stop.mjs).
cd /home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-6 || exit 1
timeout 120 node scripts/bench/stop.mjs --name fix-w8j-start-truth 2>&1 | tail -5
echo "exit $?"
