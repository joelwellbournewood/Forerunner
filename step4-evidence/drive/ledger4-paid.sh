#!/bin/bash
# Step 4 paid runs (R0 paid set-up, 21 Dec): the paid profile's cost ledger and the step's paid
# ledger /tmp/frbench/step4/ledger/ledger.tsv (L-08; hard rule 4). Unlike ledger4.sh, spend > 0 is
# not a refusal here. The profile's data/state.sqlite is read read-only (mode=ro, never
# immutable=1, so rows still in the WAL count) as frp.
# Usage:
#   ledger4-paid.sh <profile> show [rows]
#       totals (USD, CHF, rows) and the last rows of the profile's cost_ledger. Exit 0.
#   ledger4-paid.sh <profile> precheck <run> <estimate_usd|unknown>
#       reads ledger.tsv: the step 4 total (last line's usd_step4_total) and the run's total (sum
#       of its usd_delta); the run's stop_at_usd from plan.v4.json; exit 0 when the step may start
#       (step4 + estimate <= 73 and run + estimate <= stop_at_usd), 6 when it must not, 7 when
#       the estimate is unknown (allowed only with a ledger note saying so).
#   ledger4-paid.sh <profile> line <run> <item_or_line> <note>
#       appends one ledger.tsv line: utc, run, item, source ("<profile> cost_ledger total_usd=..
#       rows=.."), usd_delta (this profile's total now minus its total on its last line), the
#       run's total, the step 4 total. Prints the line. Exit 0.
# Profiles: fr-4 only (the paid-run profile). Exit 2 on refusal.
set -u
P=${1:-}; MODE=${2:-}
case "$P" in fr-4) ;; *) echo "REFUSED: ledger4-paid.sh is for the paid profile fr-4 only (got '$P')" >&2; exit 2;; esac
DB=/home/frp/$P/data/state.sqlite
TSV=/tmp/frbench/step4/ledger/ledger.tsv
PLAN=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check28/backup/plan.v4.json
CAP=73
cd /tmp
total() { # prints "usd chf rows" of the profile's cost_ledger (0 0 0 when there is no database yet)
  [ -f "$DB" ] || { echo "0 0 0"; return; }
  runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I - "$DB" <<'PY'
import sqlite3, sys
c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
u, ch, n = c.execute("select coalesce(sum(usd_micro),0), coalesce(sum(chf_micro),0), count(*) from cost_ledger").fetchone()
print(f"{u/1e6:.6f} {ch/1e6:.6f} {n}")
PY
}
case "$MODE" in
  show)
    N=${3:-5}; case "$N" in ''|*[!0-9]*) echo "REFUSED: rows must be a number" >&2; exit 2;; esac
    read u ch n <<<"$(total)"
    echo "$(date -u +%FT%TZ) $P: cost_ledger total USD $u CHF $ch rows $n"
    if [ -f "$DB" ]; then
      runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I - "$DB" "$N" <<'PY'
import sqlite3, sys
c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
cols = [r[1] for r in c.execute("pragma table_info(cost_ledger)")]
want = [x for x in ("occurred_at", "specialist", "provider", "model", "usd_micro", "chf_micro", "input_tokens", "output_tokens", "kind", "purpose") if x in cols]
for r in c.execute(f"select {', '.join(want)} from cost_ledger order by occurred_at desc limit ?", (int(sys.argv[2]),)):
    print("   ", " | ".join(f"{k}={v}" for k, v in zip(want, r)))
PY
    fi
    exit 0;;
  precheck)
    RUN=${3:-}; EST=${4:-}
    case "$RUN" in ''|*[!A-Za-z0-9]*) echo "REFUSED: run must be letters and digits (e.g. R0, R3a, R1)" >&2; exit 2;; esac
    python3 -I - "$TSV" "$PLAN" "$RUN" "$EST" "$CAP" <<'PY'
import json, sys
tsv, plan, run, est, cap = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], float(sys.argv[5])
rows = [l.rstrip("\n").split("\t") for l in open(tsv) if l.strip() and not l.startswith("#") and not l.startswith("utc\t")]
step4 = float(rows[-1][6]) if rows else 0.0
runtot = sum(float(r[4]) for r in rows if r[1] == run)
stop_at = next((r.get("stop_at_usd") for r in json.load(open(plan))["runs"] if r.get("id") == run), None)
print(f"precheck run {run}: step4 total USD {step4:.6f} (cap {cap}), run total USD {runtot:.6f}, run stop_at_usd {stop_at}, estimate {est}")
if est == "unknown":
    print("ESTIMATE UNKNOWN: allowed only with a ledger note saying so"); sys.exit(7)
e = float(est)
bad = []
if step4 + e > cap: bad.append(f"step4 {step4:.6f} + {e} > {cap}")
if stop_at is not None and runtot + e > float(stop_at): bad.append(f"run {runtot:.6f} + {e} > stop_at {stop_at}")
if bad: print("STOP: " + "; ".join(bad)); sys.exit(6)
print("OK: the step may start"); sys.exit(0)
PY
    exit $?;;
  line)
    RUN=${3:-}; ITEM=${4:-}; NOTE=${5:-}
    case "$RUN" in ''|*[!A-Za-z0-9]*) echo "REFUSED: run must be letters and digits" >&2; exit 2;; esac
    case "$ITEM" in ''|*[!A-Za-z0-9._-]*) echo "REFUSED: item must be letters, digits, . _ -" >&2; exit 2;; esac
    case "$NOTE" in *$'\t'*|*$'\n'*) echo "REFUSED: note may not hold tabs or line breaks" >&2; exit 2;; esac
    read u ch n <<<"$(total)"
    python3 -I - "$TSV" "$P" "$RUN" "$ITEM" "$NOTE" "$u" "$ch" "$n" <<'PY'
import sys, re, datetime
tsv, p, run, item, note, u, ch, n = sys.argv[1:9]
u = float(u)
rows = [l.rstrip("\n").split("\t") for l in open(tsv) if l.strip() and not l.startswith("#") and not l.startswith("utc\t")]
prev = 0.0
for r in rows:
    m = re.match(rf"^{re.escape(p)} cost_ledger total_usd=([0-9.]+)", r[3])
    if m: prev = float(m.group(1))
delta = round(u - prev, 6)
runtot = round(sum(float(r[4]) for r in rows if r[1] == run) + delta, 6)
step4 = round((float(rows[-1][6]) if rows else 0.0) + delta, 6)
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
src = f"{p} cost_ledger total_usd={u:.6f} chf={float(ch):.6f} rows={n}"
line = "\t".join([now, run, item, src, f"{delta:.6f}", f"{runtot:.6f}", f"{step4:.6f}", note])
with open(tsv, "a") as f: f.write(line + "\n")
print(line)
PY
    exit $?;;
  *) echo "REFUSED: mode must be show, precheck or line" >&2; exit 2;;
esac
