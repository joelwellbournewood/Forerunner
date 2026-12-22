#!/bin/bash
# R1 (step 4 paid run): ledger helper for profile fr-4 (hard rule 4 of the R1 brief).
#   r1-ledger.sh show
#       fr-4 cost_ledger totals (read-only, mode=ro, as frp) and the step 4 / R1 totals from ledger.tsv.
#   r1-ledger.sh precheck <estimate_usd|unknown>
#       exit 0 when (sum of every ledger.tsv usd_delta) + estimate <= 73 and
#       (sum of R1's usd_delta + fr-4's spend not yet on a line) + estimate <= 14.84; 6 when not; 7 when unknown.
#   r1-ledger.sh line <item_or_line> <note>
#       under flock ledger.lock: appends one line; usd_delta = fr-4 cost_ledger total now minus the
#       total named on fr-4's last ledger line; usd_run_total = sum of R1's usd_delta + this delta;
#       usd_step4_total = sum of EVERY earlier line's usd_delta + this delta (never the last line alone).
set -u
TSV=/tmp/frbench/step4/ledger/ledger.tsv
LOCK=/tmp/frbench/step4/ledger/ledger.lock
DB=/home/frp/fr-4/data/state.sqlite
RUN=R1; CAP=73; STOP_AT=14.84
MODE=${1:-}
cd /tmp
total() {
  [ -f "$DB" ] || { echo "0 0 0"; return; }
  runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I - "$DB" <<'PY'
import sqlite3, sys
c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
u, ch, n = c.execute("select coalesce(sum(usd_micro),0), coalesce(sum(chf_micro),0), count(*) from cost_ledger").fetchone()
print(f"{u/1e6:.6f} {ch/1e6:.6f} {n}")
PY
}
calc() { # args: mode u ch n [item note]
  python3 -I - "$TSV" "$RUN" "$CAP" "$STOP_AT" "$@" <<'PY'
import sys, re, datetime
tsv, run, cap, stop_at, mode, u, ch, n = sys.argv[1:9]
cap, stop_at, u = float(cap), float(stop_at), float(u)
rows = [l.rstrip("\n").split("\t") for l in open(tsv) if l.strip() and not l.startswith("#") and not l.startswith("utc\t")]
prev = 0.0
for r in rows:
    m = re.match(r"^fr-4 cost_ledger total_usd=([0-9.]+)", r[3])
    if m: prev = float(m.group(1))
step4_sum = round(sum(float(r[4]) for r in rows), 6)
run_sum = round(sum(float(r[4]) for r in rows if r[1] == run), 6)
unbooked = round(u - prev, 6)
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
if mode == "show":
    print(f"{now} fr-4 cost_ledger USD {u:.6f} CHF {float(ch):.6f} rows {n}; on fr-4's last ledger line USD {prev:.6f}; not yet booked USD {unbooked:.6f}")
    print(f"{now} ledger.tsv: step4 sum of usd_delta USD {step4_sum:.6f} (last line says {rows[-1][6] if rows else 'none'}); R1 sum USD {run_sum:.6f}; R1 incl. unbooked USD {run_sum+unbooked:.6f} of stop_at {stop_at}")
    sys.exit(0)
if mode == "precheck":
    est = sys.argv[9]
    print(f"{now} precheck R1: step4 USD {step4_sum:.6f} + unbooked {unbooked:.6f}; R1 USD {run_sum:.6f} + unbooked {unbooked:.6f}; estimate {est}; cap {cap}; stop_at {stop_at}")
    if est == "unknown":
        print("ESTIMATE UNKNOWN: allowed only with a ledger note saying so"); sys.exit(7)
    e = float(est); bad = []
    if step4_sum + unbooked + e > cap: bad.append(f"step4 {step4_sum+unbooked:.6f} + {e} > {cap}")
    if run_sum + unbooked + e > stop_at: bad.append(f"R1 {run_sum+unbooked:.6f} + {e} > {stop_at}")
    if bad: print("STOP: " + "; ".join(bad)); sys.exit(6)
    print("OK: the step may start"); sys.exit(0)
if mode == "line":
    item, note = sys.argv[9], sys.argv[10]
    delta = unbooked
    line = "\t".join([now, run, item, f"fr-4 cost_ledger total_usd={u:.6f} chf={float(ch):.6f} rows={n}", f"{delta:.6f}", f"{round(run_sum+delta,6):.6f}", f"{round(step4_sum+delta,6):.6f}", note])
    with open(tsv, "a") as f: f.write(line + "\n")
    print(line); sys.exit(0)
PY
}
case "$MODE" in
  show) read u ch n <<<"$(total)"; flock -s "$LOCK" bash -c 'true'; calc show "$u" "$ch" "$n";;
  precheck)
    EST=${2:-}; case "$EST" in unknown|[0-9]*) ;; *) echo "REFUSED: estimate must be a number or unknown" >&2; exit 2;; esac
    read u ch n <<<"$(total)"; calc precheck "$u" "$ch" "$n" "$EST";;
  line)
    ITEM=${2:-}; NOTE=${3:-}
    case "$ITEM" in ''|*[!A-Za-z0-9._+-]*) echo "REFUSED: item must be letters, digits, . _ + -" >&2; exit 2;; esac
    case "$NOTE" in *$'\t'*|*$'\n'*) echo "REFUSED: note may not hold tabs or line breaks" >&2; exit 2;; esac
    exec 9>>"$LOCK"; flock 9
    read u ch n <<<"$(total)"; calc line "$u" "$ch" "$n" "$ITEM" "$NOTE"; rc=$?
    flock -u 9; exit $rc;;
  *) echo "REFUSED: mode must be show, precheck or line" >&2; exit 2;;
esac
