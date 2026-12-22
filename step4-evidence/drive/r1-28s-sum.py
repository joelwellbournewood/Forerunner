# R1 line 28: sums of the person lines (Details off) of each session against its shown spend and the
# ledger; the bar: within one centime per line. Rows of the session's own result ("Session over",
# "Stopped", "Interrupted", "Did N tasks") are totals, not lines.
import json, re, sys
d = json.load(open("/tmp/frbench/step4/api/r1/l28-sessions-details-off.json"))
TOT = re.compile(r"^\d\d:\d\d (Session over|Stopped|Interrupted|Did \d|Session stopped)")
bad = 0
for s in d:
    lines = []
    for r in s["rows"]:
        t = re.sub(r"budget of CHF \d+\.\d\d|\(about CHF \d+\.\d\d\)|\(CHF \d+\.\d\d\)|\(less than CHF 0\.01\)", "", r["text"])
        m = re.findall(r"(less than )?CHF (\d+\.\d\d)", t)
        if not m or TOT.match(r["text"]): continue
        lt, v = m[-1]
        lines.append((r["seq"], 0.0 if lt else float(v), bool(lt), r["text"][:90]))
    n = len(lines); s_sum = round(sum(x[1] for x in lines), 2); lts = sum(1 for x in lines if x[2])
    shown = float(s["spentShown"]) if s["spentShown"] else None
    led = s["ledgerChfMicro"] / 1e6
    ok = shown is not None and abs(s_sum - shown) <= 0.01 * max(n, 1) + 0.01 * lts + 1e-9
    bad += 0 if ok else 1
    print(f'{s["id"]} {s["status"]:9} shown {shown} ledger {led:.4f} rows {len(s["rows"])} lines {n} sum {s_sum} (+{lts} <0.01) {"ok" if ok else "NOT WITHIN"}')
    if not ok or "-v" in sys.argv:
        for x in lines: print("    ", x)
print("sessions not within:", bad, "of", len(d))
