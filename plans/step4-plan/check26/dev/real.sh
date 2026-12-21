#!/bin/sh
# dev only: build fix26.py from the sources, then run it twice for real; compare the two outputs and the files written
set -e
D=$(dirname "$0"); S=$(cd $D/../.. && pwd)
sh $D/build.sh
FILES="plan.v4.json gen_page.py owner/coverage.json owner/items-0.json owner/items-1.json owner/items-2.json owner/plain-questions.json owner/plain-runs.json owner/plain-fixes.json owner/plain-cut-order.json owner/revise-summary.json owner/revise-summary.raw.json"
cd $S
python3 -I check26/fix26.py > check26/dev/run1.out 2>&1; echo "run 1 exit $?"
md5sum $FILES > check26/dev/run1.md5
python3 -I check26/fix26.py > check26/dev/run2.out 2>&1; echo "run 2 exit $?"
md5sum $FILES > check26/dev/run2.md5
cmp check26/dev/run1.out check26/dev/run2.out && echo "outputs byte-identical"
cmp check26/dev/run1.md5 check26/dev/run2.md5 && echo "written files byte-identical"
