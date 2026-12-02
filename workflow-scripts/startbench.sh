#!/bin/bash
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-11 || exit 1
ss -ltn | grep -E ":(49553|3153|49573) " || echo ports free
timeout 300 node scripts/bench/start.mjs --name review-w8g-start-tail --daemon-port 49553 --ui-port 3153 --fresh --provider bench --githost 49573 --users ada --env FORERUNNER_CHF_PER_USD=1.25 > /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/bench-start.log 2>&1
echo exit $?
tail -15 /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/bench-start.log
