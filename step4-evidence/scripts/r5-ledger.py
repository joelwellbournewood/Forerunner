#!/usr/bin/env python3
"""R5 money from the bench home's cost ledger (read-only).
  r5-ledger.py read                      print real (non fake-*) totals of the bench ledger
  r5-ledger.py append RUN ITEM NOTE      append one line to the step 4 ledger (under its lock),
                                         usd_delta = bench real total now - the run's last recorded bench total
State of what was already recorded per run: /tmp/frbench/step4/logs/r5-ledger-state.json
"""
import fcntl, json, os, sqlite3, sys, datetime

DB = "/tmp/frbench/step4/bench/r5/home/data/state.sqlite"
LEDGER = "/tmp/frbench/step4/ledger/ledger.tsv"
LOCK = "/tmp/frbench/step4/ledger/ledger.lock"
STATE = "/tmp/frbench/step4/logs/r5-ledger-state.json"


def bench_total():
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=10)
    try:
        r = con.execute(
            "SELECT COALESCE(SUM(usd_micro),0), COALESCE(SUM(chf_micro),0), COUNT(*) FROM cost_ledger "
            "WHERE model NOT LIKE 'fake-%'"
        ).fetchone()
        rates = con.execute(
            "SELECT DISTINCT rate_chf_per_usd FROM cost_ledger WHERE model NOT LIKE 'fake-%'"
        ).fetchall()
    finally:
        con.close()
    return {"usd": r[0] / 1e6, "chf": r[1] / 1e6, "rows": r[2], "rates": [x[0] for x in rates]}


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def main():
    cmd = sys.argv[1]
    t = bench_total()
    if cmd == "read":
        print(json.dumps(t))
        return
    if cmd == "reset-booked":
        # After the home is replaced by the golden copy its ledger has no real row again.
        if t["rows"] != 0:
            raise SystemExit(f"bench ledger still has {t['rows']} real rows; not reset")
        st = json.load(open(STATE)) if os.path.exists(STATE) else {}
        st["booked_bench_usd"] = 0.0
        json.dump(st, open(STATE, "w"))
        print("booked reset to 0", json.dumps(st))
        return
    if cmd == "set-booked-current":
        # After the home is replaced by an R5b golden copy whose real rows were all booked
        # before it was saved: what the restored ledger holds is already booked.
        st = json.load(open(STATE)) if os.path.exists(STATE) else {}
        expect = float(sys.argv[2])
        if abs(t["usd"] - expect) > 1e-9:
            raise SystemExit(f"bench ledger total {t['usd']} is not the golden's {expect}; not set")
        st["booked_bench_usd"] = t["usd"]
        json.dump(st, open(STATE, "w"))
        print("booked set to", json.dumps(st))
        return
    if cmd != "append":
        raise SystemExit("read | append RUN ITEM NOTE | reset-booked")
    run, item, note = sys.argv[2], sys.argv[3], sys.argv[4]
    st = json.load(open(STATE)) if os.path.exists(STATE) else {}
    # The bench total already booked (by any R5 line): the delta is what is new since.
    booked = st.get("booked_bench_usd", 0.0)
    # R5_BOOK_TO: book only up to this bench total (to split one stretch of calls between items;
    # the split is worked out from the model-call lines and named in the note).
    upto = float(os.environ["R5_BOOK_TO"]) if os.environ.get("R5_BOOK_TO") else t["usd"]
    delta = round(upto - booked, 6)
    run_total = round(st.get(f"run_{run}", 0.0) + delta, 6)
    with open(LOCK, "a") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        total = 0.0
        with open(LEDGER) as f:
            for line in f:
                p = line.rstrip("\n").split("\t")
                if len(p) >= 5:
                    try:
                        total += float(p[4])
                    except ValueError:
                        pass
        step4 = round(total + delta, 6)
        src = f"bench r5 cost_ledger real rows total_usd={t['usd']:.6f} chf={t['chf']:.6f} rows={t['rows']}"
        line = "\t".join([now(), run, item, src, f"{delta:.6f}", f"{run_total:.6f}", f"{step4:.6f}", note])
        with open(LEDGER, "a") as f:
            f.write(line + "\n")
        fcntl.flock(lk, fcntl.LOCK_UN)
    st["booked_bench_usd"] = upto
    st[f"run_{run}"] = run_total
    json.dump(st, open(STATE, "w"))
    print(line)


main()
