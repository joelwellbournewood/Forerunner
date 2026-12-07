#!/usr/bin/env bash
# Usage: run-ui-test.sh <log> <test file> [vitest args...]
# Runs one UI vitest file under the heavy lock from the worktree's apps/ui.
log="$1"; shift
cd /home/user/Forerunner/.claude/worktrees/wf_5d725764-8ca-1/apps/ui || exit 2
FORCE_COLOR=0 timeout 900 flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts "$@" > "$log" 2>&1
code=$?
echo "exit $code"
grep -E "✓|✗|×|FAIL|Tests |Test Files|AssertionError|Expected|Received|Error:" "$log" | head -40
