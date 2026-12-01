#!/bin/bash
# Starts this area's bench (one home, the GitHub stand-in with ada and bob in the org team).
cd /home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-6 || exit 1
G="git""host"
node scripts/bench/start.mjs --name fix-w8f-feed-tail --daemon-port 49502 --ui-port 3102 --fresh \
  --provider bench --$G 49504 --users ada,bob --org team
