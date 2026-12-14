#!/bin/bash
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
W=/home/user/Forerunner/.claude/worktrees/wf_c2771931-899-1
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp
cd $W && flock /tmp/frbench/heavy.lock pnpm test:integration > $S/integ.out 2>&1; echo "rc=$?" >> $S/integ.out
cd $W && flock /tmp/frbench/heavy.lock pnpm test:e2e > $S/e2e.out 2>&1; echo "rc=$?" >> $S/e2e.out
cd $W/apps/ui && flock /tmp/frbench/heavy.lock pnpm exec vitest run --config vitest.config.ts > $S/ui.out 2>&1; echo "rc=$?" >> $S/ui.out
echo DONE > $S/suites.done
