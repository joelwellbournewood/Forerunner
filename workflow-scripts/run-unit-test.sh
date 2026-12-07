#!/usr/bin/env bash
# Usage: run-unit-test.sh <log> [vitest args...]
# Runs vitest from the worktree root (the unit test config) under the heavy lock.
log="$1"; shift
cd /home/user/Forerunner/.claude/worktrees/wf_5d725764-8ca-1 || exit 2
FORCE_COLOR=0 timeout 900 flock /tmp/frbench/heavy.lock npx vitest run "$@" > "$log" 2>&1
code=$?
echo "exit $code"
grep -E "✓|✗|×|FAIL|Tests |Test Files|AssertionError|Expected|Received|Error:" "$log" | head -40
