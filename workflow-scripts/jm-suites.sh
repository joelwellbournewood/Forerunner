#!/bin/bash
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /home/user/Forerunner/.claude/worktrees/wf_ee029c84-30b-1 || exit 9
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp
run() { name=$1; shift; echo "== $name start $(date +%T)" >> $SP/jm-suites.status; flock /tmp/frbench/heavy.lock "$@" > $SP/jm-suite-$name.log 2>&1; echo "== $name exit $? $(date +%T)" >> $SP/jm-suites.status; }
: > $SP/jm-suites.status
run check pnpm check
run ui pnpm --filter @forerunner/ui test
run integration pnpm test:integration
run e2e pnpm test:e2e
echo "== all done" >> $SP/jm-suites.status
