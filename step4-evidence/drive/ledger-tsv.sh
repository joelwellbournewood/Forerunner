#!/bin/bash
# Step 4 R0-11 method step 2 (gaps pass, 21 Dec): writes one throwaway profile's whole cost_ledger
# (data/state.sqlite, read-only, as frp) to /tmp/frbench/step4/ledger/<walk>.tsv with a header
# line, and prints the row count, totals and how many rows are NOT the stand-in (model not
# fake-*). Exit 0 when every row is a stand-in row, 3 when any is not, 2 on refusal.
# Usage: ledger-tsv.sh <profile> <walk label>
set -u
P=${1:-}; W=${2:-}
case "$P" in
  fr-4-rehearsal|fr-4-rehearsal2|fr-4-nokey|fr-4-appimage|fr-4-vault|fr-4smoke) ;;
  *) echo "REFUSED: unknown profile '$P'" >&2; exit 2;;
esac
case "$W" in ''|*[!A-Za-z0-9._-]*) echo "REFUSED: walk label must be letters, digits, . _ -" >&2; exit 2;; esac
DB=/home/frp/$P/data/state.sqlite
OUT=/tmp/frbench/step4/ledger/$W.tsv
[ -f "$DB" ] || { printf '# %s %s: no ledger (%s missing): 0 rows\n' "$(date -u +%FT%TZ)" "$P" "$DB" > "$OUT"; echo "no ledger: 0 rows -> $OUT"; exit 0; }
cd /tmp
TMP=$(mktemp /tmp/frbench/step4/ledger/.tsv.XXXXXX); chmod 666 "$TMP"
runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I - "$DB" "$P" "$TMP" <<'PY'
import sqlite3, sys, datetime
db, p, out = sys.argv[1], sys.argv[2], sys.argv[3]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
cur = c.execute("select * from cost_ledger order by occurred_at")
cols = [d[0] for d in cur.description]
rows = cur.fetchall()
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
mi = cols.index("model") if "model" in cols else None
bad = [r for r in rows if mi is None or not str(r[mi] or "").startswith("fake-")]
u = sum((r[cols.index("usd_micro")] or 0) for r in rows) / 1e6 if "usd_micro" in cols else None
ch = sum((r[cols.index("chf_micro")] or 0) for r in rows) / 1e6 if "chf_micro" in cols else None
with open(out, "w") as f:
    f.write(f"# {now} profile {p} cost_ledger: {len(rows)} rows, USD {u} CHF {ch} (stand-in bookkeeping), non-stand-in rows {len(bad)}\n")
    f.write("\t".join(cols) + "\n")
    for r in rows:
        f.write("\t".join("" if v is None else str(v).replace("\t", " ").replace("\n", " ") for v in r) + "\n")
print(f"{len(rows)} rows, USD {u} CHF {ch}, non-stand-in rows {len(bad)}, models {sorted(set(str(r[mi]) for r in rows)) if mi is not None else '?'}")
sys.exit(3 if bad else 0)
PY
rc=$?
mv "$TMP" "$OUT"; chmod 644 "$OUT"
echo "-> $OUT"
exit $rc
