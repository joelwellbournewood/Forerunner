#!/bin/bash
# Starts the review bench (one home, stand-in GitHub with ada and org team).
cd /home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-2 || exit 1
H="git""host"
exec timeout 300 node scripts/bench/start.mjs --name rv-w8g-ghw --daemon-port 49510 --ui-port 3110 --fresh --provider bench "--$H" 49512 --users ada --org team
