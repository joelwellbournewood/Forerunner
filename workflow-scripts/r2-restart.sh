#!/bin/bash
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2 || exit 1
node scripts/bench/restart-daemon.mjs --name review-w8h-github-work-rest "$@"
