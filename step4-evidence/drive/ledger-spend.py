#!/usr/bin/env python3
"""R3a ledger lines from the tests/live/spend.json delta (step 4, fix (1) of R0's independent check).

Usage (run with python3 -I):
  ledger-spend.py baseline                      write logs/r3a/spend-baseline.json and the state file
  ledger-spend.py precheck <estimate_usd> <run_stop_usd>
                                                print the step4 and R3a totals; exit 3 if the step would take
                                                the step4 total past USD 73 or R3a past its stop (12.69)
  ledger-spend.py line <item> <note...>         append one ledger line (run R3a) from the rows added since the
                                                last line, with usd_run_total and usd_step4_total
  ledger-spend.py runsum <run_id>               print the rows and usd of one harness run id
Numbers only: the ledger never holds a credential.
"""
import json
import subprocess
import sys
import time

SPEND = "/home/user/Forerunner/tests/live/spend.json"
LEDGER = "/tmp/frbench/step4/ledger/ledger.tsv"
BASE = "/tmp/frbench/step4/logs/r3a/spend-baseline.json"
STATE = "/tmp/frbench/step4/logs/r3a/spend-state.json"
RUN = "R3a"
STEP4_PAUSE = 73.0


def utc():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def micro(x):
    return int(round(x * 1_000_000))


def rows():
    with open(SPEND, encoding="utf8") as f:
        return json.load(f)["rows"]


def ledger_lines():
    out = []
    with open(LEDGER, encoding="utf8") as f:
        for ln in f:
            if ln.startswith("#") or ln.startswith("utc\t") or not ln.strip():
                continue
            out.append(ln.rstrip("\n").split("\t"))
    return out


def totals():
    lines = ledger_lines()
    step4 = float(lines[-1][6]) if lines else 0.0
    run = sum(micro(float(l[4])) for l in lines if l[1] == RUN) / 1_000_000
    return step4, run


def git(*args):
    return subprocess.run(["git", "-C", "/home/user/Forerunner", *args], capture_output=True, text=True).stdout


def main():
    cmd = sys.argv[1]
    if cmd == "baseline":
        r = rows()
        data = {
            "utc": utc(),
            "rows": len(r),
            "usd": sum(micro(x["usd"]) for x in r) / 1_000_000,
            "head": git("rev-parse", "HEAD").strip(),
            "status_porcelain": git("status", "--porcelain"),
            "last_run": r[-1]["run"] if r else None,
        }
        for p in (BASE, STATE):
            with open(p, "w", encoding="utf8") as f:
                json.dump(data, f, indent=1)
        print(json.dumps(data))
    elif cmd == "precheck":
        est = float(sys.argv[2])
        stop = float(sys.argv[3])
        step4, run = totals()
        ok = step4 + est <= STEP4_PAUSE and run + est <= stop
        print(json.dumps({"utc": utc(), "step4_total": round(step4, 6), "r3a_total": round(run, 6),
                          "estimate": est, "r3a_stop": stop, "allowed": ok}))
        sys.exit(0 if ok else 3)
    elif cmd == "line":
        item = sys.argv[2]
        note = " ".join(sys.argv[3:]).replace("\t", " ").replace("\n", " ")
        with open(STATE, encoding="utf8") as f:
            st = json.load(f)
        r = rows()
        if len(r) < st["rows"]:
            sys.exit("spend.json has fewer rows than the last state: stop and look")
        new = r[st["rows"]:]
        d = sum(micro(x["usd"]) for x in new)
        runs = sorted({x["run"] for x in new})
        step4, run = totals()
        run_total = (micro(run) + d) / 1_000_000
        step4_total = (micro(step4) + d) / 1_000_000
        src = (f"tests/live/spend.json rows {st['rows'] + 1}..{len(r)} (+{len(new)}) runs={','.join(runs) or '-'} "
               f"sum_usd={d / 1_000_000:.6f}")
        line = "\t".join([utc(), RUN, item, src, f"{d / 1_000_000:.6f}", f"{run_total:.6f}", f"{step4_total:.6f}", note])
        with open(LEDGER, "a", encoding="utf8") as f:
            f.write(line + "\n")
        st.update({"utc": utc(), "rows": len(r), "usd": sum(micro(x["usd"]) for x in r) / 1_000_000})
        with open(STATE, "w", encoding="utf8") as f:
            json.dump(st, f, indent=1)
        print(line)
    elif cmd == "runsum":
        rid = sys.argv[2]
        sel = [x for x in rows() if x["run"] == rid]
        print(json.dumps({"run": rid, "rows": len(sel), "usd": sum(micro(x["usd"]) for x in sel) / 1_000_000}))
    else:
        sys.exit("unknown command")


if __name__ == "__main__":
    main()
