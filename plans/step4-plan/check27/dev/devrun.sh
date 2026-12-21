#!/bin/sh
# dev only: build, add a stop before writing, run
set -e
D=$(dirname "$0"); S=$D/../..
sh $D/build.sh
python3 -I - "$S/check27/fix27.py" <<'PY'
import sys
f = sys.argv[1]; s = open(f).read()
k = "# =====================================================================================================================\n# write the live files"
assert s.count(k) == 1
s = s.replace(k, 'json.dump({"p": p, "cov": cov, "own": own, "pq": pq, "pr": pr, "pf": pf, "rev": rev, "page_src": page_src}, open(os.path.join(P, "check27", "dev", "state.json"), "w"), ensure_ascii=False)\nraise SystemExit("DEV STOP before writing")\n' + k)
open(f, "w").write(s)
PY
python3 -I -W ignore $S/check27/fix27.py
