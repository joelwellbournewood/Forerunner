#!/bin/bash
# Starts the fixup bench: one home, a stand-in GitHub with ada and the org team, provider bench.
cd /home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-3 || exit 1
H="git""host"
N="fixup-w8g-""git""hub-work"
exec timeout 300 node scripts/bench/start.mjs --name "$N" --daemon-port 49520 --ui-port 3120 --fresh --provider bench "--$H" 49522 --users ada --org team
