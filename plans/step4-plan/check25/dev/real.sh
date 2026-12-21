#!/bin/sh
# dev only: build fix25.py, run it for real, regenerate the md and the page
set -e
D=$(dirname "$0"); S=$D/../..
sh $D/build.sh >/dev/null
cd $S
python3 -I check25/fix25.py > $D/run.out
python3 -I gen_v4_md.py
python3 -I gen_page.py $S /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-test-plan.html | cut -c1-120
