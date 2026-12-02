#!/bin/bash
# usage: failfirst.sh <log> <test file (relative to apps/ui)> <-t filter or ""> <src file>...
# Puts the base (HEAD) version of each src file in place, runs the test, then restores the files.
W=/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-13
ASIDE=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/aside
LOG=$1; TEST=$2; FILTER=$3; shift 3
rm -rf "$ASIDE"; mkdir -p "$ASIDE"
for f in "$@"; do
  mkdir -p "$ASIDE/$(dirname "$f")"
  cp "$W/$f" "$ASIDE/$f"
  git -C "$W" show "HEAD:$f" > "$W/$f"
done
cd "$W/apps/ui" || exit 1
if [ -n "$FILTER" ]; then
  timeout 900 npx vitest run --config vitest.config.ts "$TEST" -t "$FILTER" > "$LOG" 2>&1
else
  timeout 900 npx vitest run --config vitest.config.ts "$TEST" > "$LOG" 2>&1
fi
echo "exit $?" >> "$LOG"
for f in "$@"; do cp "$ASIDE/$f" "$W/$f"; done
git -C "$W" status --short
