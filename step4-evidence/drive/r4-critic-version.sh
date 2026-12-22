#!/bin/bash
# R4 (copied from r3b-critic-version.sh, itself copied from r2-critic-version.sh; profile fr-4 only): the prompt version of the critic's reviews in fr-4 (read-only, mode=ro, as frp). The first review
# must show critic@1.8.0+7626471c (build_v2); any other version stops R1 before the next paid step.
# Prints the review rows (oldest first) and each critic run's prompt_version; exit 0 when every
# critic run shows critic@1.8.0+7626471c, 9 when one does not, 8 when there is no review yet.
set -u
PROFILE=${1:-}
case "$PROFILE" in fr-4) ;; *) echo "REFUSED: profile must be fr-4" >&2; exit 2;; esac
cd /tmp
OUT=/tmp/frbench/step4/logs/r4/critic-version-$(date -u +%Y%m%dT%H%M%SZ).txt
runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I - "/home/frp/$PROFILE/data/state.sqlite" <<'PY' | tee "$OUT"
import sqlite3, sys, json, datetime
c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
print("utc", datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
revs = c.execute("select id, created_at, task_id, session_id, critic_model, tier, grade, verdict, substr(evidence,1,4000) from review order by created_at").fetchall()
print("reviews:", len(revs))
want = "critic@1.8.0+7626471c"
for r in revs[:50]:
    ev = r[8] or ""
    pv = None
    try:
        e = json.loads(ev)
        pv = e.get("promptVersion") or e.get("prompt_version") if isinstance(e, dict) else None
    except Exception:
        pass
    import re
    m = re.findall(r"critic@[0-9.]+\+[0-9a-f]{6,}", ev)
    print(f"review {r[0]} at {r[1]} task {r[2]} model {r[4]} tier {r[5]} grade {r[6]} verdict {r[7]} evidence promptVersion {pv} versions-in-evidence {sorted(set(m))}")
runs = c.execute("select id, created_at, task_id, specialist, model, prompt_version, outcome from run where specialist like '%critic%' order by created_at").fetchall()
print("critic runs:", len(runs))
bad = 0
for r in runs:
    ok = r[5] == want
    bad += 0 if ok else 1
    print(f"run {r[0]} at {r[1]} task {r[2]} {r[3]} {r[4]} prompt_version {r[5]} outcome {r[6]} {'OK' if ok else 'NOT ' + want}")
others = c.execute("select specialist, prompt_version, count(*) from run group by specialist, prompt_version").fetchall()
print("all runs by specialist and prompt_version:", others)
sys.exit(8 if not runs else (9 if bad else 0))
PY
rc=${PIPESTATUS[0]}
echo "exit $rc (0 ok, 8 no critic run yet, 9 a critic run with another version) -> $OUT"
exit $rc
