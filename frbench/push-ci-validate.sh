#!/bin/bash
# Validate 894b872f before pushing: install, pnpm check, UI suite, integration, e2e (36-char TMPDIR).
set -u
W=/tmp/frbench/push-ci
L=/tmp/frbench/push-ci
git -C /home/user/Forerunner worktree add --detach $W 894b872f9ad7a8d463c666fd39da54608a5b6623 > $L-wt.log 2>&1 || { echo "WT FAIL"; exit 1; }
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp
( cd $W && flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile > $L-install.log 2>&1 ); echo "install exit $?"
( cd $W && flock /tmp/frbench/heavy.lock pnpm check > $L-check.log 2>&1 ); echo "check exit $?"
( cd $W/apps/ui && flock /tmp/frbench/heavy.lock pnpm test > $L-ui.log 2>&1 ); echo "ui exit $?"
( cd $W && flock /tmp/frbench/heavy.lock pnpm test:integration > $L-int.log 2>&1 ); echo "integration exit $?"
( cd $W && flock /tmp/frbench/heavy.lock pnpm test:e2e > $L-e2e.log 2>&1 ); echo "e2e exit $?"
date -u
