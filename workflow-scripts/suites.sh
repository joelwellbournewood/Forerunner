#!/bin/bash
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
W=/tmp/frbench/wt-sk-stopfix-stop
while ! grep -q DONE $SP/five-summary.txt 2>/dev/null; do sleep 20; done
cd $W && timeout 3600 flock /tmp/frbench/heavy.lock pnpm check > $SP/check.log 2>&1; echo "check exit $?" >> $SP/suites-summary.txt
cd $W && timeout 5400 flock /tmp/frbench/heavy.lock pnpm test:integration > $SP/integration.log 2>&1; echo "integration exit $?" >> $SP/suites-summary.txt
echo DONE >> $SP/suites-summary.txt
