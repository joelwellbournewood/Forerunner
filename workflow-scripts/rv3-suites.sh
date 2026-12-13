#!/bin/bash
cd /home/user/Forerunner/.claude/worktrees/wf_3b37c1c8-254-3
L=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
flock /tmp/frbench/heavy.lock pnpm check > $L/rv3-check.log 2>&1; echo "check exit $?" >> $L/rv3-status.txt
(cd apps/ui && flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts) > $L/rv3-ui.log 2>&1; echo "ui exit $?" >> $L/rv3-status.txt
flock /tmp/frbench/heavy.lock pnpm test:integration > $L/rv3-int.log 2>&1; echo "int exit $?" >> $L/rv3-status.txt
flock /tmp/frbench/heavy.lock pnpm test:e2e > $L/rv3-e2e.log 2>&1; echo "e2e exit $?" >> $L/rv3-status.txt
echo done >> $L/rv3-status.txt
