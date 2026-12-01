#!/bin/bash
# Starts this area's bench: one home (ada), a stand-in GitHub with ada and bob in the org team, provider bench.
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-1 || exit 1
H="git""host"
N="fix-w8h-""git""hub-work-rest"
exec timeout 300 node scripts/bench/start.mjs --name "$N" --daemon-port 49540 --ui-port 3140 --fresh --provider bench "--$H" 49542 --users ada,bob --org team
