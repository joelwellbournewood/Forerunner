#!/bin/bash
# Run each cap mutation against the cap real-daemon cases; print which cases fail.
WT=/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-8
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd "$WT/apps/ui" || exit 1
for m in "$@"; do
  echo "=== $m"
  python3 -I "$SP/mutate.py" "$m" npx vitest run --config vitest.config.ts test/real-daemon.test.ts -t "W8i-wnc-capsibling|W8h-wf6-capmigrate" 2>&1 | grep -E "^ +(✓|×)|Tests " | head -20
done
cd "$WT" && git status --short
