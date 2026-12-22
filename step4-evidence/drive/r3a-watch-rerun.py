#!/usr/bin/env python3
"""Spend watcher for one R3a re-run harness command (run with python3 -I).

  r3a-watch-rerun.py <run_id> <limit_usd> <pgid> <log>

Every 5 s reads tests/live/spend.json, sums the rows of <run_id>, and when the sum passes
<limit_usd> (the command's 1.5x stop) sends SIGTERM to the process group <pgid> (the harness
process group this agent started) and writes the line. Exits when the group is gone, after one
last read. Numbers only; never a credential.
"""
import json
import os
import signal
import sys
import time

SPEND = "/home/user/Forerunner/tests/live/spend.json"


def utc():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def alive(pgid):
    try:
        os.killpg(pgid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def read(rid):
    with open(SPEND, encoding="utf8") as f:
        rows = [r for r in json.load(f)["rows"] if r["run"] == rid]
    return len(rows), sum(int(round(r["usd"] * 1e6)) for r in rows) / 1e6


def main():
    rid, limit, pgid, log = sys.argv[1], float(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
    killed = False
    last = -1.0
    n = 0
    with open(log, "a", encoding="utf8") as out:
        out.write(f"{utc()} watch run={rid} limit_usd={limit} pgid={pgid}\n")
        out.flush()
        while alive(pgid):
            try:
                n, usd = read(rid)
            except Exception as e:  # a read during the rename: try again
                out.write(f"{utc()} read retry ({type(e).__name__})\n")
                time.sleep(1)
                continue
            if usd != last:
                out.write(f"{utc()} rows={n} usd={usd:.6f}\n")
                out.flush()
                last = usd
            if usd > limit and not killed:
                out.write(f"{utc()} STOP: run spend {usd:.6f} passed the 1.5x stop {limit}; SIGTERM to pgid {pgid}\n")
                out.flush()
                try:
                    os.killpg(pgid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
                killed = True
            time.sleep(5)
        for _ in range(5):
            try:
                n, last = read(rid)
                break
            except Exception:
                time.sleep(1)
        out.write(f"{utc()} group gone; final rows={n} usd={last:.6f} killed={killed}\n")


if __name__ == "__main__":
    main()
