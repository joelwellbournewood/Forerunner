#!/bin/bash
# Run each estimate-reader mutation against the chat warning real-daemon case.
WT=/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-8
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd "$WT/apps/ui" || exit 1
for m in "$@"; do
  echo "=== $m"
  python3 -I "$SP/mutate.py" "$m" npx vitest run --config vitest.config.ts test/real-daemon.test.ts -t "after a Redo, 'start a session' in chat" 2>&1 | grep -E "^ +(✓|×)|Tests |AssertionError" | head -6
done
cd "$WT" && git status --short
