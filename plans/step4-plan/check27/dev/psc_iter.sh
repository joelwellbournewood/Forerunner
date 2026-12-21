#!/bin/sh
D=$(dirname "$0"); S=$D/../..
python3 -I $D/psc_edits27.py || exit 1
cd $S && python3 -I check27/page_selfcheck.py /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-test-plan.html > $D/psc.out 2>&1
echo "exit $?"; grep -v '^ok' $D/psc.out | tail -3 | cut -c1-600
