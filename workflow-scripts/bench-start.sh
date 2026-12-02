#!/bin/bash
# Starts the review bench (one bench, two GitHub users on the stand-in).
WT=/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5
NAME=review-w8h-github-words
cd "$WT" || exit 1
timeout 300 node scripts/bench/start.mjs --name "$NAME" --daemon-port 49551 --ui-port 3151 --fresh \
  --provider bench --githost 49553 --users ada,bob --org team \
  --env FORERUNNER_BENCH_CRITIC_DELAY_MS=8000
echo "EXIT $?"
