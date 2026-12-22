#!/usr/bin/env python3
"""Per chat turn: the reply, timing and the model calls in its window (from model-calls.jsonl).
  r5-turns.py <turns.json> <model-calls.jsonl> [--full] [--json out.json]
A call belongs to a turn when its start time (record 'time', stamped when the request is sent,
testenv/src/bench/call-log.ts) lies between the turn's startedAt and endedAt; its end is time + durationMs."""
import json, sys, datetime

def t(s):
    return datetime.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()

turns = json.load(open(sys.argv[1]))
calls = [json.loads(l) for l in open(sys.argv[2]) if l.strip()]
full = "--full" in sys.argv
out = []
for tr in turns:
    if "tasks" in tr:
        out.append({"id": tr["id"], "tasks": tr["tasks"]["counts"]})
        print(f"== {tr['id']} TASKS {json.dumps(tr['tasks']['counts'])}")
        continue
    a, b = t(tr["startedAt"]), t(tr.get("endedAt") or tr["startedAt"])
    mine = [c for c in calls if a - 0.5 <= t(c["time"]) <= b + 0.5]
    rows = []
    for c in mine:
        start = t(c["time"]); end = start + (c.get("durationMs") or 0) / 1000
        tools = [x["name"] for x in (c.get("reply") or {}).get("toolCalls") or []]
        rows.append({"role": c.get("role"), "model": c.get("model"), "tools": tools,
                     "usd": c.get("usd"), "start": start, "end": end, "label": c.get("label"),
                     "recall_inputs": [x.get("input") for x in (c.get("reply") or {}).get("toolCalls") or [] if x["name"].startswith("recall")],
                     "text_end": ((c.get("reply") or {}).get("text") or "")[-160:]})
    usd = sum((r["usd"] or 0) for r in rows)
    span = (max(r["end"] for r in rows) - min(r["start"] for r in rows)) if rows else 0
    rec = {"id": tr["id"], "say": tr.get("say"), "press": tr.get("press"), "firstMs": tr.get("firstMs"),
           "endMs": tr.get("endMs"), "agent": (tr.get("agent") or [""])[-1] if tr.get("agent") else "",
           "offer": tr.get("offer"), "goAhead": tr.get("goAhead"), "footer": tr.get("footer"),
           "readback": tr.get("readback"), "calls": len(rows), "usd": round(usd, 6), "span_s": round(span, 2),
           "models": [r["model"] for r in rows], "tools": [x for r in rows for x in r["tools"]],
           "recall_inputs": [x for r in rows for x in r["recall_inputs"]], "rows": rows, "error": tr.get("error")}
    out.append(rec)
    txt = rec["agent"].replace("\n", " ")
    print(f"== {rec['id']} [{rec['say'] or rec['press']}] first={rec['firstMs']} end={rec['endMs']} calls={rec['calls']} "
          f"models={sorted(set(m.replace('claude-','') for m in rec['models']))} tools={rec['tools']} usd={rec['usd']} span={rec['span_s']}")
    print("   " + (txt if full else txt[:600]))
    for k in ("offer", "goAhead", "footer", "readback"):
        if rec[k]:
            print(f"   {k}: {rec[k]}")
    if rec["error"]:
        print("   ERROR", rec["error"])
if "--json" in sys.argv:
    json.dump(out, open(sys.argv[sys.argv.index("--json") + 1], "w"), indent=1)
