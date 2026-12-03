#!/bin/bash
# Start the review bench for w8i-redo-words: stand-in model, a GitHub stand-in, rate 1.25.
cd /home/user/Forerunner/.claude/worktrees/wf_79365c51-005-12 || exit 1
node scripts/bench/start.mjs --name review-w8i-redo-words --daemon-port 49594 --ui-port 3194 \
  --fresh --provider bench --githost 49596 --env FORERUNNER_CHF_PER_USD=1.25
echo "exit $?"
