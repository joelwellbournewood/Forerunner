#!/usr/bin/env python3
"""Self-check of the generated step 4 page against plan.v4.json and the owner files (check 8, page stage).

Run: python3 -I check8/page_selfcheck.py [<plan-dir> [<page.html>]]
Reads only; prints one line per check and exits non-zero on the first failure.
"""
import glob
import html
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
P = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)
PAGE = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(P), "step4-test-plan.html")


def load(name):
    with open(os.path.join(P, name)) as f:
        return json.load(f)


plan = load("plan.v4.json")
cov = load("owner/coverage.json")
pq = load("owner/plain-questions.json")
pr = load("owner/plain-runs.json")
cut = sorted(load("owner/plain-cut-order.json"), key=lambda e: e["rank"])
lines = {}
for f in sorted(glob.glob(os.path.join(P, "owner", "items-*.json"))):
    with open(f) as fh:
        for row in json.load(fh):
            lines[row["id"]] = row
with open(PAGE) as f:
    H = f.read()
T = plan["totals"]
I = {i["id"]: i for i in plan["items"]}
runs = sorted(plan["runs"], key=lambda r: r.get("order", 0))
QNUM = {q["id"]: k + 1 for k, q in enumerate(pq)}
YES = re.compile(r"^only if (Q\d+) is yes$")
done = []


def ok(cond, what):
    if not cond:
        print("FAIL:", what)
        sys.exit(1)
    done.append(what)


def money(s):
    return float(s.replace(",", ""))


def close(a, b):
    return abs(a - b) < 0.005


# 1. header figures: planned = sum of the money bar's run segments; bar end = header total = plan
figs = re.findall(r'<div class="fig(?: warn)?"><b>([^<]*)</b><span>([^<]*)</span></div>', H)
ok(len(figs) == 5, "five header figures")
head_planned = money(re.match(r"USD ([\d.,]+)$", figs[0][0]).group(1))
head_total = money(re.match(r"USD ([\d.,]+)$", figs[1][0]).group(1))
ok(close(head_planned, T["planned_usd"]), f"headline planned {head_planned:.2f} = totals.planned_usd {T['planned_usd']:.2f}")
segs = [money(v) for v in re.findall(r'<rect class="seg s[12]"[^>]*><title>[^<]*: USD ([\d.,]+) planned</title>', H)]
ok(close(sum(segs), head_planned), f"money bar run segments sum {sum(segs):.2f} = headline planned {head_planned:.2f} (no 41.22/42.22 mismatch)")
allow = money(re.search(r'<rect class="seg allow"[^>]*><title>allowances: USD ([\d.,]+) \(', H).group(1))
ok(close(allow, T["retry_allowance_usd"] + T["conditional_usd"]), f"allowances segment {allow:.2f} = retries + conditional checks")
res = money(re.search(r'<rect class="seg res"[^>]*><title>[^<]*: USD ([\d.,]+)</title>', H).group(1))
bar_end = sum(segs) + allow + res
ok(close(bar_end, head_total) and close(head_total, T["planned_plus_reserve_usd"]),
   f"money bar ends at {bar_end:.2f} = header {head_total:.2f} = totals.planned_plus_reserve_usd {T['planned_plus_reserve_usd']:.2f}")
ok(figs[4][0] == f"{T['hours']:g} h" and f"{T['hours_runs']:g} h of runs plus {T['hours_fixes']:g} h of fixes first" in figs[4][1]
   and close(T["hours_runs"] + T["hours_fixes"], T["hours"]),
   f"hours figure {figs[4][0]} = {T['hours_runs']:g} h of runs + {T['hours_fixes']:g} h of fixes")
ok(f"{len(T['never_cut_ids'])} must run, {len(plan['draft_items'])} with a draft method" in figs[3][1],
   f"checks figure names {len(T['never_cut_ids'])} must-run and {len(plan['draft_items'])} draft (draft_items)")

# 2. runs chart and run headers: one planned figure per run, summing to the headline
vals = [money(v) for v in re.findall(r'<text class="val"[^>]*>([\d.]+)</text>', H)]
ok(len(vals) == len(runs), "one chart value per run")
ok(close(sum(vals), T["planned_usd"]), f"runs chart sum {sum(vals):.2f} = planned {T['planned_usd']:.2f}")
heads = [money(v) for v in re.findall(r'<span class="rmeta">USD ([\d.,]+) planned', H)]
ok(heads == vals, "each run header shows the same planned figure as the runs chart")
bar_titles = [money(v) for v in re.findall(r'<rect class="bar(?: win)?"[^>]*><title>[^<]*: USD ([\d.,]+) planned;', H)]
ok(bar_titles == vals, "each runs-chart hover shows the same planned figure")
for r, v in zip(runs, vals):
    exp = round(sum(I[i]["cost_usd"] for i in r["item_ids"] if not I[i]["optional"] and not I[i]["conditional"]), 2)
    ok(close(v, exp), f"{r['id']}: chart {v:.2f} = its non-optional, non-conditional checks {exp:.2f}")
ok("line: likely range of the whole run, retries included" in H, "the chart heading says what the line is")
for r in runs:
    if r["retry_allowance_usd"]:
        ok(f"+ USD {r['retry_allowance_usd']:.2f} for retries" in H, f"{r['id']}: retries shown on their own")

# 3. hover texts and labels use the plain run names
titles = [html.unescape(t) for t in re.findall(r"<title>([^<]*)</title>", H)][1:]
for r in runs:
    ok(sum(1 for t in titles if t.startswith(pr["names"][r["id"]] + ":")) >= 1, f"{r['id']}: hover uses '{pr['names'][r['id']]}'")
for t in titles:
    ok("the owner's" not in t and not re.search(r"\((?:S-[A-Z]|R\d|never cut)", t), f"hover text plain: {t[:50]}")

# 4. coverage: six statuses, legend, chips, area bars
WORD = {"tested": ("st-t", "Tested"), "tested (draft method)": ("st-d", "Tested, method still a draft"),
        "planned, cut first if money runs short": ("st-c", "Planned, cut first if money runs short"),
        "optional, only if money allows": ("st-o", "Optional, only if money allows"),
        "only with your yes": ("st-y", "Only with your yes"), "not tested in step 4": ("st-n", "Not in step 4")}
rows = cov["rows"]
ok({r["status"] for r in rows} <= set(WORD), "every coverage status is one of the six")
for st, (cls, word) in WORD.items():
    n = sum(1 for r in rows if r["status"] == st)
    if st == "only with your yes":
        chips = re.findall(r'<a class="chip st-y" href="#q-(\d+)" title="Question \d+: [^"]*">Only with your yes \(question (\d+)\)</a>', H)
        ok(len(chips) == n and all(a == b for a, b in chips), f"status '{word} (question N)' renders on all {n} rows")
    else:
        got = len(re.findall(rf'<span class="chip {cls}">{re.escape(html.escape(word, quote=True))}</span>', H))
        ok(got == n, f"status '{word}' renders on all {n} rows (found {got})")
    ok(f'<i class="{cls}"></i>{html.escape(word, quote=True)}' in H, f"legend has '{word}'")
yes_rows = [r for r in rows if r["status"] == "only with your yes"]
for r in yes_rows:
    n = QNUM[r["question"]]
    li = re.search(rf'<li id="q-{n}"><span class="qt">([^<]*)</span>', H)
    ok(li and html.unescape(li.group(1)) == next(q["topic"] for q in pq if q["id"] == r["question"]),
       f"'{r['feature'][:40]}' -> question {n} is the '{li.group(1) if li else '?'}' question")
areas = list(dict.fromkeys(r["area"] for r in rows))
bars = re.findall(r'<a class="abar"[^>]*><span class="an">([^<]*)</span><span class="ab">(.*?)</span><span class="ac">(\d+) of (\d+)</span></a>', H)
ok(len(bars) == len(areas), "one bar per area")
for (name, segs_html, a, b), area in zip(bars, areas):
    rs = [r for r in rows if r["area"] == area]
    tested = sum(1 for r in rs if r["status"] in ("tested", "tested (draft method)"))
    ok(html.unescape(name) == area and int(a) == tested and int(b) == len(rs), f"area '{area}': {a} of {b} counts only tested rows")
    for st, (cls, word) in WORD.items():
        n = sum(1 for r in rs if r["status"] == st)
        ok((f'class="{cls}" style="flex:{n}"' in segs_html) == (n > 0), f"area '{area}': bar shows '{word}' ({n})")

# 5. item tags in the runs section (items render in run order)
for r in runs:
    block = re.search(rf'<details class="run" id="run-{r["id"]}">(.*?)</details>', H, re.S).group(1)
    lis = re.findall(r'<li class="it">(.*?)</li>', block, re.S)
    ok(len(lis) == len(r["item_ids"]), f"{r['id']}: every check listed")
    for iid, li in zip(r["item_ids"], lis):
        it = I[iid]
        tags = re.search(r'<div class="itg">(.*?)</div>', li, re.S).group(1)
        m = YES.match(str(it["conditional"] or ""))
        if m:
            ok(f">only with your yes (question {QNUM[m.group(1)]})</a>" in tags, f"{iid}: tag 'only with your yes (question {QNUM[m.group(1)]})'")
        ok(("only if needed" in tags) == bool(it["conditional"] and not m), f"{iid}: 'only if needed' only for other conditions")
        ok(('<span class="tag">optional</span>' in tags) == bool(it["optional"]), f"{iid}: 'optional' tag matches")
        for q in it.get("needs_question_for") or {}:
            ok(f"one step only with your yes (question {QNUM[q]})" in tags, f"{iid}: one step needs question {QNUM[q]}")
        title = re.search(r'<span class="itt">([^<]*)</span>', li).group(1)
        ok(html.unescape(title) == lines[iid]["title"], f"{iid}: plain title")

# 6. cut order section, linked from the Time question
ok('<h2 id="short">If money or time runs short</h2>' in H, "section 'If money or time runs short' exists")
q10 = re.search(r'<li id="q-(\d+)"><span class="qt">Time</span>.*?</li>', H, re.S)
ok(q10 and '<a href="#short">If money or time runs short</a>' in q10.group(0), "the Time question's default links to it")
cl = re.search(r'<ol class="cut">(.*?)</ol>', H, re.S).group(1)
cli = re.findall(r'<li><span class="ct">([^<]*)</span>(?:<span class="cm">([^<]*)</span>)?</li>', cl)
ok(len(cli) == len(cut), f"{len(cut)} cut steps listed in rank order")
for e, (what, m) in zip(cut, cli):
    ok(html.unescape(what) == e["what"], f"rank {e['rank']}: words")
    if e.get("items"):
        c = round(sum(I[x]["cost_usd"] for x in e["items"]), 2)
        ok(m.startswith(f"about USD {c:.2f}"), f"rank {e['rank']}: about USD {c:.2f}")

# 7. never-cut section, money rule
ok("Checks that always run" not in H and '<h2 id="must">Checks that are never cut</h2>' in H, "section renamed 'Checks that are never cut'")
nc_needed = [x for x in T["never_cut_ids"] if I[x]["conditional"]]
ok(len(nc_needed) == 2 and "Two of them run only if an earlier run did not already show the result" in H,
   f"never-cut sentence: {len(nc_needed)} run only if needed ({', '.join(nc_needed)})")
opt_line = re.search(r"<p>(Optional checks add about[^<]*)</p>", H).group(1)
ok(f"USD {T['optional_usd']:.2f}" in opt_line and f"USD {T['optional_conditional_usd']:.2f}" in opt_line,
   f"money rule: optional USD {T['optional_usd']:.2f} plus USD {T['optional_conditional_usd']:.2f} with your yes")
for i in plan["items"]:
    if i["optional"] and i["conditional"]:
        t = re.sub(r"\s*\((?:optional|only with your yes)\)$", "", lines[i["id"]]["title"])
        ok(html.escape(t[1:], quote=True) in opt_line, f"money rule names '{t[:40]}'")

# 8. words that must not appear
body = re.sub(r"<style>.*?</style>", "", H, flags=re.S)
for bad in ("S-CHAT", "S-BENCH-GH", "the owner's PC", "(never cut)", "built from", "plan.v4.json",
            "critic version 1.7.0", "project-manager version 1.2.0", "MCP server", "tested only if money allows",
            "Only if money allows", "FORERUNNER_HOME", "about 57 hours", "43 hours"):
    ok(bad not in html.unescape(body), f"no '{bad}'")

print(f"page self-check passed: {len(done)} checks on {PAGE}")
