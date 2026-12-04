#!/bin/bash
# read.sh <label>: reads the bench fix-w8j-chf-budgets with this worktree's recorder.
cd /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad || exit 1
export FR_RECORDER=/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-1/scripts/bench/recorder.cjs
export NODE_PATH=/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-1/node_modules
timeout 300 node w8j-walk.cjs fix-w8j-chf-budgets read "$1" 2>&1 | python3 summ.py
