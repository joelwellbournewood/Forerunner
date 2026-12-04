#!/bin/bash
# Start the w8j-start-truth bench from the worktree as it is checked out now.
cd /home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-6 || exit 1
LOG=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/st-bench-$1.log
timeout 300 node scripts/bench/start.mjs --name fix-w8j-start-truth --daemon-port 49622 --ui-port 3222 --fresh --provider bench --githost 49642 --users ada --env FORERUNNER_CHF_PER_USD=1.25 > "$LOG" 2>&1
echo "exit $?"
tail -8 "$LOG"
