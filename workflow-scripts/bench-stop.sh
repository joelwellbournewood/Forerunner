#!/bin/bash
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-4 || exit 2
node scripts/bench/stop.mjs --name fix-w8h-github-words --clean 2>&1 | tail -3
echo "stop exit $?"
ls /tmp/frbench/fix-w8h-github-words/
git grep -n "^<<<<<<< " | head -3
echo "markers checked"
git status --short
git log --oneline af78b12d..HEAD | cat
df -h /tmp | tail -1
