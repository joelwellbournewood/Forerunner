#!/bin/bash
# Stops this area's bench (with --clean removes its home, keeps steps/).
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-1 || exit 1
N="fix-w8h-""git""hub-work-rest"
exec node scripts/bench/stop.mjs --name "$N" "$@"
