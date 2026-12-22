#!/bin/bash
# R3b (step 4 run R3b): ledger helper for profile fr-4 (hard rule 4); copied from r2-ledger.sh.
# (R2 had RUN=R2, STOP_AT=9.3; R3b: RUN=R3b, STOP_AT=9.75 = 1.5 x 6.5, profile fr-4 only.)
#   r2-ledger.sh <fr-4|fr-4b> show
#   r2-ledger.sh <fr-4|fr-4b> precheck <estimate_usd|unknown>
#       exit 0 when (sum of every ledger.tsv usd_delta) + unbooked + estimate <= 73 and
#       (sum of R3b's usd_delta) + unbooked + estimate <= 9.75; 6 when not; 7 when unknown.
#   r2-ledger.sh <fr-4|fr-4b> line <item_or_line> <note>
#       under flock ledger.lock: appends one line; usd_delta = the profile's cost_ledger total now
#       minus the total named on that profile's last ledger line (0 for a profile with none);
#       usd_run_total = sum of R3b's usd_delta + this delta; usd_step4_total = sum of EVERY earlier
#       line's usd_delta + this delta (never the last line alone).
#   r2-ledger.sh <fr-4|fr-4b> rows <since_utc>
#       the profile's cost_ledger rows created at or after <since_utc> (read-only), one per line.
set -u
TSV=/tmp/frbench/step4/ledger/ledger.tsv
LOCK=/tmp/frbench/step4/ledger/ledger.lock
P=${1:-}
case "$P" in fr-4) ;; *) echo "REFUSED: R3b uses profile fr-4 only (fr-4b must not be started)" >&2; exit 2;; esac
DB=/home/frp/$P/data/state.sqlite
RUN=R3b; CAP=73; STOP_AT=9.75
MODE=${2:-}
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
  python3 -I - "$TSV" "$RUN" "$CAP" "$STOP_AT" "$P" "$@" <<'PY'
import sys, re, datetime
tsv, run, cap, stop_at, prof, mode, u, ch, n = sys.argv[1:10]
cap, stop_at, u = float(cap), float(stop_at), float(u)
rows = [l.rstrip("\n").split("\t") for l in open(tsv) if l.strip() and not l.startswith("#") and not l.startswith("utc\t")]
prev = 0.0
pat = re.compile(r"^" + re.escape(prof) + r" cost_ledger total_usd=([0-9.]+)")
for r in rows:
    m = pat.match(r[3])
    if m: prev = float(m.group(1))
step4_sum = round(sum(float(r[4]) for r in rows), 6)
run_sum = round(sum(float(r[4]) for r in rows if r[1] == run), 6)
unbooked = round(u - prev, 6)
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
if mode == "show":
    print(f"{now} {prof} cost_ledger USD {u:.6f} CHF {float(ch):.6f} rows {n}; on {prof}'s last ledger line USD {prev:.6f}; not yet booked USD {unbooked:.6f}")
    print(f"{now} ledger.tsv: step4 sum of usd_delta USD {step4_sum:.6f} (last line says {rows[-1][6] if rows else 'none'}); R3b sum USD {run_sum:.6f}; R3b incl. unbooked USD {run_sum+unbooked:.6f} of stop_at {stop_at}")
    sys.exit(0)
if mode == "precheck":
    est = sys.argv[10]
    print(f"{now} precheck R3b on {prof}: step4 USD {step4_sum:.6f} + unbooked {unbooked:.6f}; R3b USD {run_sum:.6f} + unbooked {unbooked:.6f}; estimate {est}; cap {cap}; stop_at {stop_at}")
    if est == "unknown":
        print("ESTIMATE UNKNOWN: allowed only with a ledger note saying so"); sys.exit(7)
    e = float(est); bad = []
    if step4_sum + unbooked + e > cap: bad.append(f"step4 {step4_sum+unbooked:.6f} + {e} > {cap}")
    if run_sum + unbooked + e > stop_at: bad.append(f"R3b {run_sum+unbooked:.6f} + {e} > {stop_at}")
    if bad: print("STOP: " + "; ".join(bad)); sys.exit(6)
    print("OK: the step may start"); sys.exit(0)
if mode == "line":
    item, note = sys.argv[10], sys.argv[11]
    delta = unbooked
    line = "\t".join([now, run, item, f"{prof} cost_ledger total_usd={u:.6f} chf={float(ch):.6f} rows={n}", f"{delta:.6f}", f"{round(run_sum+delta,6):.6f}", f"{round(step4_sum+delta,6):.6f}", note])
    with open(tsv, "a") as f: f.write(line + "\n")
    print(line); sys.exit(0)
PY
}
case "$MODE" in
  show) read u ch n <<<"$(total)"; calc show "$u" "$ch" "$n";;
  precheck)
    EST=${3:-}; case "$EST" in unknown|[0-9]*) ;; *) echo "REFUSED: estimate must be a number or unknown" >&2; exit 2;; esac
    read u ch n <<<"$(total)"; calc precheck "$u" "$ch" "$n" "$EST";;
  line)
    ITEM=${3:-}; NOTE=${4:-}
    case "$ITEM" in ''|*[!A-Za-z0-9._+-]*) echo "REFUSED: item must be letters, digits, . _ + -" >&2; exit 2;; esac
    case "$NOTE" in *$'\t'*|*$'\n'*) echo "REFUSED: note may not hold tabs or line breaks" >&2; exit 2;; esac
    exec 9>>"$LOCK"; flock 9
    read u ch n <<<"$(total)"; calc line "$u" "$ch" "$n" "$ITEM" "$NOTE"; rc=$?
    flock -u 9; exit $rc;;
  rows)
    SINCE=${3:-}; case "$SINCE" in [0-9][0-9][0-9][0-9]-*) ;; *) echo "REFUSED: since must be an ISO time" >&2; exit 2;; esac
    [ -f "$DB" ] || { echo "no ledger"; exit 0; }
    runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I - "$DB" "$SINCE" <<'PY'
import sqlite3, sys
c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
cols = [r[1] for r in c.execute("pragma table_info(cost_ledger)")]
want = [x for x in ["occurred_at","created_at","session_id","task_id","run_id","specialist","model","tokens_in","tokens_out","cache_read_tokens","cache_write_tokens","cache_creation_tokens","usd_micro","chf_micro","kind","purpose"] if x in cols]
q = f"select {', '.join(want)} from cost_ledger where coalesce(created_at, occurred_at) >= ? order by coalesce(occurred_at, created_at)"
print("\t".join(want))
for r in c.execute(q, (sys.argv[2],)):
    print("\t".join("" if v is None else str(v) for v in r))
PY
    ;;
  *) echo "REFUSED: mode must be show, precheck, line or rows" >&2; exit 2;;
esac
