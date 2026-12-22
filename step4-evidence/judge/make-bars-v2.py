#!/usr/bin/env python3
"""Write bars.v2.json from the frozen bars.json (never edited) for the runs after the critic fix.

Usage: make-bars-v2.py <critic prompt version, e.g. critic@1.8.0+1234abcd> <fix commit sha (40 hex)>

Changes, and only these (no bar number is changed or lowered):
- R3a-01, R3a-02, R3a-03: the prompt version critic@1.7.0+587f0cd1 becomes the new one; the
  feature names say 1.8.0; R3a-01's gates.md row is for 1.8.0.
- R1-08: the feature says critic 1.8.0; one stricter clause is added (the calibration set cannot
  measure rule 5's default branch, because every golden coder brief carries a file limit).
- R7-05: gates.md has the 1.8.0 row.
- top level: version 2, app_build is the fix commit, the critic change, the token facts.
"""
import hashlib
import json
import re
import sys

OLD_PV = "critic@1.7.0+587f0cd1"
SRC = "/tmp/frbench/step4/judge/bars.json"
DST = "/tmp/frbench/step4/judge/bars.v2.json"
SRC_SHA = "f8f8a98843560d5fc18eec069b6d400bf81c88a8a84b92f468c7c6b1799a5e6a"

new_pv, commit = sys.argv[1], sys.argv[2]
assert re.fullmatch(r"critic@1\.8\.0\+[0-9a-f]{8}", new_pv), new_pv
assert re.fullmatch(r"[0-9a-f]{40}", commit), commit
raw = open(SRC, "rb").read()
assert hashlib.sha256(raw).hexdigest() == SRC_SHA, "bars.json changed"
b = json.loads(raw)
items = {it["id"]: it for it in b["items"]}
changed = []


def sub(item_id, field, old, new):
    it = items[item_id]
    assert old in it[field], (item_id, field, old)
    it[field] = it[field].replace(old, new)
    changed.append(f"{item_id}.{field}: '{old}' -> '{new}'")


for i in ("R3a-01", "R3a-02", "R3a-03"):
    for f in ("bar", "evidence", "feature"):
        if OLD_PV in items[i][f]:
            sub(i, f, OLD_PV, new_pv)
sub("R3a-01", "feature", "Critic 1.7.0 calibration", "Critic 1.8.0 calibration")
sub("R3a-01", "evidence", "gates.md:39 for critic 1.7.0", "gates.md:39 for critic 1.8.0")
sub("R1-08", "feature", "(critic 1.7.0 in real use)", "(critic 1.8.0 in real use)")
added = (
    " Added in bars.v2 (stricter, nothing lowered): every coder task the critic accepts whose brief"
    " and criteria name no explicit file limit and leave the tests to no other task, and that adds"
    " behaviour with no test that runs it, is a false accept, counted in judge/rule5-count.json"
    " (rule 5's default branch, which the golden calibration set cannot measure)."
)
items["R1-08"]["bar"] += added
changed.append("R1-08.bar: added the default-branch false-accept count")
sub("R7-05", "bar", "gates.md has the 1.7.0 row", "gates.md has the 1.8.0 row")

for it in b["items"]:
    assert OLD_PV not in json.dumps(it), it["id"]

b["version"] = 2
b["frozen_from_v1"] = {"file": SRC, "sha256": SRC_SHA}
b["app_build_v1"] = b["app_build"]
b["app_build"] = commit
b["critic_change"] = (
    "R3a-01 on critic@1.7.0+587f0cd1 (21 Dec 19:46 UTC): 10/10 caught, 8/10 accepted (bar 0.9):"
    " FAIL, stop rule applied. Fixed in critic 1.8.0 (rule 5 decision order, the review-rules"
    f" bullet, findingTexts in the calibration report) at {commit}; prompt version {new_pv}."
    " read_before sources 'at 037648c9' stay valid as written: they name that commit."
)
b["token_facts"] = {
    "test_token": "fine-grained; expires 2027-01-08 13:40:19 UTC; reaches joelwellbournewood/Forerunner,"
    " forerunner-sandbox, scrapy and you-get with admin rights; the owner keeps it as it is (21 Dec,"
    " 'Keep token as is'); all four repositories are read before and after every run that uses it"
    " (S4/api/four-repos-before/); a change outside forerunner-sandbox is a stop.",
    "token_b": "classic, scopes exactly 'repo'; on forerunner-sandbox push true, admin false; reaches only"
    " forerunner-sandbox; expires 2027-01-20 16:59:55 UTC, before the plan's 31 Jan 2027 rule"
    " (recorded deviation; every use falls within days).",
    "restart": "the container restarted at about 21:14 UTC on 21 Dec; both test tokens and the Claude"
    " sign-in token are visible since, so their parts run on Linux.",
}
b["note"] = (
    "bars.v2: frozen before the R3a re-run on critic 1.8.0 and every later run. bars.json (v1) is"
    " never edited. Changes against v1 are listed in changes_from_v1; no bar is lowered."
)
b["changes_from_v1"] = changed
out = json.dumps(b, indent=1, ensure_ascii=False) + "\n"
open(DST, "w").write(out)
print(DST, hashlib.sha256(out.encode()).hexdigest())
for c in changed:
    print(" -", c)
