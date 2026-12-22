#!/usr/bin/env python3
"""Show the calls of one turn: text, tool calls with inputs, and the tool results the next call carried.
  r5-inspect.py <turns.json> <model-calls.jsonl> <turn id> [maxchars]"""
import json, sys, datetime
def t(s): return datetime.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
turns = {x["id"]: x for x in json.load(open(sys.argv[1]))}
calls = [json.loads(l) for l in open(sys.argv[2]) if l.strip()]
tr = turns[sys.argv[3]]; mx = int(sys.argv[4]) if len(sys.argv) > 4 else 700
a, b = t(tr["startedAt"]), t(tr["endedAt"])
mine = [c for c in calls if a - 0.5 <= t(c["time"]) <= b + 0.5]
for i, c in enumerate(mine):
    r = c.get("reply") or {}
    print(f"--- call {i} seq={c.get('seq')} {c.get('model')} role={c.get('role')} label={c.get('label')} usd={c.get('usd')} dur={c.get('durationMs')} time={c.get('time')}")
    # tool results carried in this call's last user message
    msgs = c.get("messages") or []
    for m in msgs[-2:]:
        content = m.get("content")
        if isinstance(content, list):
            for blk in content:
                if isinstance(blk, dict) and blk.get("type") == "tool_result":
                    cc = blk.get("content")
                    s = json.dumps(cc, ensure_ascii=False) if not isinstance(cc, str) else cc
                    print("   TOOL_RESULT:", s[:mx])
    if r.get("text"): print("   TEXT:", r["text"][:mx].replace("\n", " "))
    for tc in r.get("toolCalls") or []:
        print("   TOOL_CALL:", tc["name"], json.dumps(tc.get("input"), ensure_ascii=False)[:mx])
