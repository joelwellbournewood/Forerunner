#!/bin/bash
# Starts the review bench from the review worktree (extra args are passed on).
set -u
cd /home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-10 || exit 2
timeout 300 node scripts/bench/start.mjs --name review-w8j-carried-rest --daemon-port 49633 \
  --ui-port 3233 --provider bench --githost 49643 "$@" > /tmp/frbench/review-w8j-carried-rest/start.log 2>&1
echo "exit=$?"
tail -15 /tmp/frbench/review-w8j-carried-rest/start.log
