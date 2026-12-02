#!/bin/bash
# Stops the review bench and removes its home (keeps steps/ and bench.json).
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5 || exit 1
node scripts/bench/stop.mjs --name review-w8h-github-words --clean
echo "EXIT $?"
