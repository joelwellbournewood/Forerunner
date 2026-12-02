#!/bin/bash
# usage: run-slow.sh <log> <spawn seconds> <test file> <-t filter> [repeat]
# Runs one UI test file with every git process costing <spawn seconds> more (a Windows runner).
LOG=$1; S=$2; FILE=$3; FILTER=$4; N=${5:-1}
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-13/apps/ui || exit 1
: > "$LOG"
for i in $(seq 1 "$N"); do
  echo "=== run $i $(date -u +%H:%M:%S)" >> "$LOG"
  PATH=/tmp/frbench/fix-w8h-start-tests/slowbin:$PATH SLOW_SPAWN_S=$S \
    flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts "$FILE" -t "$FILTER" >> "$LOG" 2>&1
  echo "=== exit $? $(date -u +%H:%M:%S)" >> "$LOG"
done
