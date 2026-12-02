#!/bin/bash
W=/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-13
LOG=/tmp/frbench/fix-w8h-start-tests/nodevice.log
: > $LOG
cd $W/apps/ui && flock /tmp/frbench/heavy.lock timeout 1200 npx vitest run --config vitest.config.ts test/real-daemon.test.ts -t "W8h-st2-nodevice|holdgone" >> $LOG 2>&1
echo "=== ui exit $?" >> $LOG
cd $W/packages/runtime && flock /tmp/frbench/heavy.lock timeout 900 npx vitest run test/kept-there.test.ts test/github-wait.test.ts test/start-tail-words.test.ts >> $LOG 2>&1
echo "=== runtime exit $?" >> $LOG
