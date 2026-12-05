#!/usr/bin/env python3
"""Parse ci.yml before and after; print jobs, timeouts, env, steps; compare run commands per OS.

Usage: ci-diff.py <before.yml> <after.yml>
A matrix job is expanded (each value of each matrix key), so `${{ matrix.shard }}` becomes 1, 2.
"""
import itertools
import re
import sys
from collections import Counter

import yaml


def expand(job):
    m = (job.get("strategy") or {}).get("matrix")
    if not m:
        return [{}]
    keys = [k for k in m if k not in ("include", "exclude")]
    return [dict(zip(keys, vals)) for vals in itertools.product(*(m[k] for k in keys))]


def subst(text, combo):
    return re.sub(r"\$\{\{\s*matrix\.(\w+)\s*\}\}", lambda mm: str(combo[mm.group(1)]), str(text))


def load(path):
    doc = yaml.safe_load(open(path))
    rows = []
    for jid, job in doc["jobs"].items():
        for combo in expand(job):
            os_ = subst(job.get("runs-on", ""), combo)
            rows.append(
                {
                    "id": jid,
                    "name": subst(job.get("name", jid), combo),
                    "os": os_,
                    "timeout": job.get("timeout-minutes"),
                    "services": list((job.get("services") or {}).keys()),
                    "env": list((job.get("env") or {}).keys()),
                    "fail-fast": (job.get("strategy") or {}).get("fail-fast"),
                    "steps": [
                        (subst(s.get("name", s.get("uses", "")), combo), subst(s.get("run", ""), combo).strip(), s.get("if"), subst(s.get("with", {}).get("name"), combo) if s.get("uses", "").startswith("actions/upload-artifact") else None)
                        for s in job.get("steps", [])
                    ],
                }
            )
    return doc, rows


def show(label, doc, rows):
    print(f"#### {label}: workflow env {doc.get('env')}")
    for r in rows:
        print(f"- job {r['id']} / '{r['name']}' on {r['os']}, timeout-minutes {r['timeout']}, services {r['services']}, env {r['env']}, fail-fast {r['fail-fast']}")
        for name, run, cond, art in r["steps"]:
            extra = (f" [if {cond}]" if cond else "") + (f" [artifact {art}]" if art else "")
            print(f"    * {name}{extra}" + (f"\n        run: {run}" if run else ""))


def runs(rows, os_prefix):
    c = Counter()
    for r in rows:
        if r["os"].startswith(os_prefix):
            for _, run, _, _ in r["steps"]:
                if run:
                    c[run] += 1
    return c


before_doc, before = load(sys.argv[1])
after_doc, after = load(sys.argv[2])
show("before", before_doc, before)
show("after", after_doc, after)
for os_prefix in ("ubuntu", "windows"):
    b, a = runs(before, os_prefix), runs(after, os_prefix)
    print(f"#### run commands on {os_prefix}")
    for cmd in sorted(set(b) | set(a)):
        tag = "same" if b[cmd] == a[cmd] else "CHANGED"
        print(f"  {tag}: before {b[cmd]} after {a[cmd]}: {cmd.splitlines()[0][:110]}")
arts = [art for r in after for _, _, _, art in r["steps"] if art]
print("#### upload artifact names after:", arts, "distinct" if len(arts) == len(set(arts)) else "DUPLICATE")
