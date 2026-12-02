#!/bin/bash
# Review bench for w8h-github-work-rest (stand-in model, stand-in GitHub with ada and bob in team).
cd /home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2 || exit 1
node scripts/bench/start.mjs --name review-w8h-github-work-rest --daemon-port 49550 --ui-port 3150 \
  --fresh --provider bench --githost 49552 --users ada,bob --org team \
  --env FORERUNNER_BENCH_CRITIC_DELAY_MS=6000 \
  --env FORERUNNER_BENCH_CRITIC_REJECT=faq --env FORERUNNER_BENCH_CRITIC_REJECT_TIMES=1
