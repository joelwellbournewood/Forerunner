#!/bin/bash
# Stops the fixup bench (and with --clean removes its home).
cd /home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-3 || exit 1
N="fixup-w8g-""git""hub-work"
exec node scripts/bench/stop.mjs --name "$N" "$@"
