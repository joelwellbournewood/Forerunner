# Sorted full names (describe path > case title) and status of every case in vitest JSON reports.
# Usage: python3 names.py <out.txt> <report.json>...   Prints counts by status and per file.
import json, sys, os, collections
out, reports = sys.argv[1], sys.argv[2:]
names = []
per_file = collections.Counter()
status = collections.Counter()
for r in reports:
    d = json.load(open(r))
    for tr in d["testResults"]:
        for a in tr["assertionResults"]:
            names.append(" > ".join(a["ancestorTitles"] + [a["title"]]))
            per_file[os.path.basename(tr["name"])] += 1
            status[a["status"]] += 1
names.sort()
open(out, "w").write("\n".join(names) + "\n")
print(f"{len(names)} cases; status {dict(status)}")
for f, n in sorted(per_file.items()):
    print(f"  {f}: {n}")
