#!/bin/bash
# Validate ci/win-combined (894b872f + 861509b5 + d9059d0e + 90042934) before pushing: install, pnpm check, UI, integration, e2e (36-char TMPDIR).
set -u
W=/tmp/frbench/push-ci2
L=/tmp/frbench/push-ci2
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp
echo "start $(date -u +%H:%M:%S) head $(git -C $W rev-parse --short HEAD)"
( cd $W && flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile > $L-install.log 2>&1 ); echo "install exit $? $(date -u +%H:%M:%S)"
( cd $W && flock /tmp/frbench/heavy.lock pnpm check > $L-check.log 2>&1 ); echo "check exit $? $(date -u +%H:%M:%S)"
( cd $W/apps/ui && flock /tmp/frbench/heavy.lock pnpm test > $L-ui.log 2>&1 ); echo "ui exit $? $(date -u +%H:%M:%S)"
( cd $W && flock /tmp/frbench/heavy.lock pnpm test:integration > $L-int.log 2>&1 ); echo "integration exit $? $(date -u +%H:%M:%S)"
( cd $W && flock /tmp/frbench/heavy.lock pnpm test:e2e > $L-e2e.log 2>&1 ); echo "e2e exit $? $(date -u +%H:%M:%S)"
echo "all done $(date -u +%H:%M:%S)"
