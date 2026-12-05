#!/bin/bash
# Start the fix-skills-run bench (stand-in model, stand-in GitHub host) from the worktree.
cd /home/user/Forerunner/.claude/worktrees/wf_85fd8159-b8d-3 || exit 1
timeout 300 node scripts/bench/start.mjs --name fix-skills-run --daemon-port 49661 --ui-port 3261 --fresh --provider bench --githost 49663 > /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/bench-start.log 2>&1
echo "exit $?"
tail -5 /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/bench-start.log
