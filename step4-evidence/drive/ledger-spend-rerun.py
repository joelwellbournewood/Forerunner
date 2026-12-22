#!/usr/bin/env python3
"""R3a re-run (critic 1.8.0) ledger lines from the tests/live/spend.json delta.

Usage (run with python3 -I; call 'line' only under 'flock /tmp/frbench/step4/ledger/ledger.lock'):
  ledger-spend-rerun.py baseline                write logs/r3a/spend-baseline-rerun.json and the state file
  ledger-spend-rerun.py totals                  print the step4 total (sum of every usd_delta) and the R3a total
  ledger-spend-rerun.py precheck <could_usd>    exit 3 if <could_usd> more would take the step4 total past
                                                USD 73 or R3a past its stop 12.69 (= 1.5 x 8.46)
  ledger-spend-rerun.py line <item> <note...>   append one ledger line (run R3a) from the rows added since the
                                                last line
  ledger-spend-rerun.py runsum <run_id>         print the rows and usd of one harness run id
Numbers only: the ledger never holds a credential.
"""
import json
import subprocess
import sys
import time

SPEND = "/home/user/Forerunner/tests/live/spend.json"
LEDGER = "/tmp/frbench/step4/ledger/ledger.tsv"
BASE = "/tmp/frbench/step4/logs/r3a/spend-baseline-rerun.json"
STATE = "/tmp/frbench/step4/logs/r3a/spend-state-rerun.json"
RUN = "R3a"
STEP4_PAUSE = 73.0
R3A_STOP = 12.69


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
    step4 = sum(micro(float(l[4])) for l in lines) / 1_000_000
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
            "ledger_totals": dict(zip(("step4", "r3a"), totals())),
        }
        for p in (BASE, STATE):
            with open(p, "w", encoding="utf8") as f:
                json.dump(data, f, indent=1)
        print(json.dumps(data))
    elif cmd == "totals":
        step4, run = totals()
        print(json.dumps({"utc": utc(), "step4_total": round(step4, 6), "r3a_total": round(run, 6)}))
    elif cmd == "precheck":
        could = float(sys.argv[2])
        step4, run = totals()
        ok = step4 + could <= STEP4_PAUSE and run + could <= R3A_STOP
        print(json.dumps({"utc": utc(), "step4_total": round(step4, 6), "r3a_total": round(run, 6),
                          "could_usd": could, "step4_pause": STEP4_PAUSE, "r3a_stop": R3A_STOP, "allowed": ok}))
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
        st.update({"utc": utc(), "rows": len(r), "usd": sum(micro(x["usd"]) for x in r) / 1_000_000,
                   "head": git("rev-parse", "HEAD").strip(), "status_porcelain": git("status", "--porcelain"),
                   "last_run": r[-1]["run"] if r else None})
        with open(STATE, "w", encoding="utf8") as f:
            json.dump(st, f, indent=1)
        print(line)
    elif cmd == "runsum":
        rid = sys.argv[2]
        sel = [x for x in rows() if x["run"] == rid]
        print(json.dumps({"run": rid, "rows": len(sel), "usd": sum(micro(x["usd"]) for x in sel) / 1_000_000,
                          "models": sorted({x["model"] for x in sel})}))
    else:
        sys.exit("unknown command")


if __name__ == "__main__":
    main()
