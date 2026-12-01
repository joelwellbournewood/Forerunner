#!/bin/bash
# Formats and lints the files this area changed (biome --write), then prints the summary.
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-1 || exit 2
LOG=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/lintfix.log
npx biome check --write packages/capabilities/src packages/runtime/src packages/runtime/test apps/ui/src apps/ui/test > "$LOG" 2>&1
echo "EXIT $?"
grep -E "error|Checked|Fixed|Found" "$LOG" | tail -8
