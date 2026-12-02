#!/bin/sh
# Runs a vitest filter of real-daemon.test.ts with each spawned process 0.15 s slower.
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-14/apps/ui || exit 1
PATH=/tmp/frbench/review-w8h-start-tests/slowbin:$PATH
export PATH
FORCE_COLOR=0 flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts test/real-daemon.test.ts -t "$1"
