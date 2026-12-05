#!/bin/bash
# Run the skills journey on the fix-skills-run bench. $1 = label, $2 = journey file (optional).
cd /home/user/Forerunner/.claude/worktrees/wf_85fd8159-b8d-3 || exit 1
J="${2:-scripts/bench/journeys/skills.cjs}"
timeout 900 node "$J" fix-skills-run "$1" > "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/journey-$1.log" 2>&1
echo "exit $?"
tail -30 "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/journey-$1.log"
