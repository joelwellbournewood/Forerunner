#!/bin/bash
# Step 4 (R0-03): reads one throwaway profile's cost ledger (data/state.sqlite, table cost_ledger)
# read-only, as frp (so SQLite never leaves a root-owned -shm beside frp's database), and prints
# total USD, CHF and rows, plus the last rows' model and amount. Rule 3: 0 spend after each walk.
# Usage: ledger4.sh <profile> [rows]. Exit 0 when the spend is 0, 4 when it is not, 2 on refusal.
set -u
P=${1:-}; N=${2:-5}
case "$P" in
  fr-4-rehearsal|fr-4-rehearsal2|fr-4-nokey|fr-4-appimage|fr-4-vault|fr-4smoke|fr-4) ;;   # fr-4: paid profile; exit 4 then only means spend > 0 (not a refusal); ledger4-paid.sh writes ledger.tsv lines
  *) echo "REFUSED: unknown profile '$P' (allowed: fr-4 fr-4-rehearsal fr-4-rehearsal2 fr-4-nokey fr-4-appimage fr-4-vault fr-4smoke)" >&2; exit 2;;
esac
case "$N" in ''|*[!0-9]*) echo "REFUSED: rows must be a number" >&2; exit 2;; esac
DB=/home/frp/$P/data/state.sqlite
[ -f "$DB" ] || { echo "$(date -u +%FT%TZ) $P: no ledger yet ($DB missing): spend 0"; exit 0; }
cd /tmp
runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I - "$DB" "$N" "$P" <<'PY'
import sqlite3, sys, datetime
db, n, p = sys.argv[1], int(sys.argv[2]), sys.argv[3]
c = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
u, ch, rows = c.execute("select coalesce(sum(usd_micro),0), coalesce(sum(chf_micro),0), count(*) from cost_ledger").fetchone()
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
print(f"{now} {p}: ledger total USD {u/1e6:.6f} CHF {ch/1e6:.6f} rows {rows}")
for r in c.execute("select occurred_at, specialist, model, usd_micro from cost_ledger order by occurred_at desc limit ?", (n,)):
    print("  ", r[0], r[1], r[2], f"{(r[3] or 0)/1e6:.6f}")
sys.exit(0 if u == 0 and ch == 0 else 4)
PY
