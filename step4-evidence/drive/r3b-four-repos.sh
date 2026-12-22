#!/usr/bin/env bash
# R3b (copied from r2-four-repos.sh): the owner's token decision: anonymous ls-remote of the four repositories into
# /tmp/frbench/step4/api/four-repos-after-R2-<part>/, compared with four-repos-before and with the
# previous after-read (<prev>). No token: GH_TOKEN and GITHUB_TOKEN unset, no credential helper.
# Usage: r3b-four-repos.sh - <prev folder name>
set -u
PART="$1"; PREV="$2"
A=/tmp/frbench/step4/api
OUT="$A/four-repos-after-R3b"
[ -e "$OUT" ] && { echo "exists: $OUT"; exit 2; }
mkdir -p "$OUT"
date -u +%FT%TZ > "$OUT/taken-utc.txt"
for r in Forerunner forerunner-sandbox scrapy you-get; do
  env -u GH_TOKEN -u GITHUB_TOKEN GIT_TERMINAL_PROMPT=0 git -c credential.helper= ls-remote "https://github.com/joelwellbournewood/$r" > "$OUT/$r.ls-remote.txt" 2> "$OUT/$r.err"
done
python3 -I - "$A/four-repos-before" "$A/$PREV" "$OUT" <<'EOF' | tee "$OUT/compare.txt"
import sys, os
before, prev, out = sys.argv[1:4]
def load(d, r):
    p = os.path.join(d, r + ".ls-remote.txt")
    m = {}
    if os.path.exists(p):
        for line in open(p):
            parts = line.split()
            if len(parts) == 2: m[parts[1]] = parts[0]
    return m
for base_name, base in (("four-repos-before", before), (os.path.basename(prev), prev)):
    print(f"#### against {base_name}")
    for r in ("Forerunner", "forerunner-sandbox", "scrapy", "you-get"):
        a, b = load(base, r), load(out, r)
        add = sorted(set(b) - set(a)); rem = sorted(set(a) - set(b)); chg = sorted(k for k in set(a) & set(b) if a[k] != b[k])
        print(f"== {r}: before {len(a)} refs, after {len(b)}; added {len(add)}, removed {len(rem)}, changed {len(chg)}")
        if r == "Forerunner":
            allowed = lambda k: k == "refs/heads/claude/nifty-knuth-f9udt0" or k.startswith("refs/heads/claude/nifty-knuth-f9udt0-backup/")
            for k in add: print(f"  added   {k} {b[k][:12]}")
            for k in rem: print(f"  removed {k} {a[k][:12]}")
            for k in chg: print(f"  changed {k} {a[k][:12]} -> {b[k][:12]}")
            other = [k for k in add + rem + chg if not allowed(k)]
            print(f"  Forerunner changes outside the work branch and its backups: {', '.join(other) if other else 'none'}")
        elif r == "forerunner-sandbox":
            for k in add: print(f"  added   {k} {b[k][:12]}")
            for k in rem: print(f"  removed {k} {a[k][:12]}")
            for k in chg: print(f"  changed {k} {a[k][:12]} -> {b[k][:12]}")
        else:
            if add or rem or chg:
                print(f"  STOP: {r} changed: added {add} removed {rem} changed {chg}")
            else:
                print("   unchanged")
EOF
for r in Forerunner forerunner-sandbox scrapy you-get; do [ -s "$OUT/$r.err" ] && echo "ERR $r: $(head -c 300 "$OUT/$r.err")"; done
exit 0
