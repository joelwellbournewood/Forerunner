#!/bin/bash
# Validation for fix/win-statuswrite: each heavy step under the heavy lock, one at a time.
WT=/tmp/frbench/statuswrite-wt
OUT=/tmp/frbench/sw-measure
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
L=/tmp/frbench/heavy.lock
step() { local name=$1; shift; local s=$(date +%s); echo "--- $name start $(date +%T)"; "$@" > $OUT/val-$name.log 2>&1; local rc=$?; echo "--- $name rc=$rc $(( $(date +%s)-s ))s"; sed 's/\x1b\[[0-9;]*m//g' $OUT/val-$name.log | grep -E "Test Files|Tests  |FAIL |✗|×|ERR_|error TS|Found [0-9]+ error|exit|secrets|docs:check|problem" | grep -v "^\s*$" | tail -8; }
cd $WT
step check flock $L pnpm check
step integration flock $L pnpm test:integration
step e2e flock $L pnpm test:e2e
step ui flock $L bash -c "cd $WT/apps/ui && pnpm test"
echo "--- loop-docs x10 start $(date +%T)"
flock $L $SP/sw-run.sh $WT fix 10 "" "amendment 2"
echo "--- loop-docs x10 slow git start $(date +%T)"
flock $L $SP/sw-run.sh $WT fix-slow 10 0.12 "amendment 2"
echo VALDONE
