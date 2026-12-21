#!/usr/bin/env python3
"""Build the owner's step 4 plan page (HTML) from plan.v4.json and the owner/ files.

Usage: python3 -I gen_page.py <plan-dir> <out.html>
Every value from the JSON files goes through html.escape.
"""
import glob
import html
import json
import os
import re
import sys

P = sys.argv[1]
OUT = sys.argv[2]


def load(name, default=None):
    path = os.path.join(P, name)
    if not os.path.exists(path):
        return default
    with open(path) as f:
        return json.load(f)


plan = load("plan.v4.json") or load("plan.v3.json")
plan_name = "plan.v4.json" if os.path.exists(os.path.join(P, "plan.v4.json")) else "plan.v3.json"
coverage = load("owner/coverage.json")
pq = load("owner/plain-questions.json")
pf = load("owner/plain-fixes.json")
pr = load("owner/plain-runs.json", {})
RN = pr.get("names", {})
lines = {}
for f in sorted(glob.glob(os.path.join(P, "owner", "items-*.json"))):
    with open(f) as fh:
        data = json.load(fh)
    if isinstance(data, dict):
        data = data.get("items", [])
    for row in data:
        lines[row["id"]] = row

# page[16]: these exact phrases are rewritten in every rendered string, nothing else
SUBS = [("critic version 1.7.0", "reviewer instructions version 1.7.0"),
        ("project-manager version 1.2.0", "planner instructions version 1.2.0"),
        ("a connector (MCP server)", "a connector")]
# check 10, E11: owner/plain-fixes.json says 'test kit' itself now, so the page no longer rewrites those phrases
SUB_COUNT = {old: 0 for old, _ in SUBS}


def E(s):
    s = str(s if s is not None else "")
    for old, new in SUBS:
        if old in s:
            SUB_COUNT[old] += s.count(old)
            s = s.replace(old, new)
    return html.escape(s, quote=True)


ID_RE = re.compile(r"\b(?:R\d[a-c]?-(?:W)?\d+[a-z]?|R\d[a-c]?|W-\d+|Q\d+|CAL-\w+|S4-\d+|U-\d+|L-\d+|X-\d+|NR-\d+)\b")


def plain(s):
    """Drop item ids in brackets and tidy the spaces they leave."""
    s = str(s or "")
    s = re.sub(r"\s*\((?:[^()]*?\b(?:R\d[a-c]?-W?\d+|W-\d+|CAL-\w+|U-\d+|L-\d+|X-\d+|NR-\d+)\b[^()]*)\)", "", s)
    s = re.sub(r"\s{2,}", " ", s).strip()
    return s


def usd(x, nd=2):
    try:
        return f"USD {float(x):,.{nd}f}"
    except (TypeError, ValueError):
        return E(x)


items = plan["items"]
by_id = {i["id"]: i for i in items}
runs = sorted(plan["runs"], key=lambda r: r.get("order", 0))
# check 9, D12: runs are numbered 1 to 11 in the order they run; the page shows 'Run N: plain name', never a run's code
NUM = {r["id"]: k + 1 for k, r in enumerate(runs)}
if pr.get("number") is not None:
    assert pr["number"] == NUM, ("owner/plain-runs.json numbers differ from the run order", pr["number"], NUM)


def run_label(rid):
    return f"Run {NUM[rid]}: {RN[rid]}"


T = plan["totals"]
planned = float(T.get("planned_usd", 0))
cond = float(T.get("conditional_usd", 0) or 0)
retry = float(T.get("retry_allowance_usd", 0) or 0)
reserve = float(T.get("reserve_usd", 0) or 0)
cap = float(T.get("cap_usd", 73) or 73)
outer = float(T.get("outer_bound_usd", 94.80) or 94.80)
optional = float(T.get("optional_usd", 0) or 0)
hours_runs = float(T["hours_runs"])
hours_total = float(T["hours"])
never_ids = T.get("never_cut_ids") or [i["id"] for i in items if i.get("never_cut")]
never_usd = T.get("never_cut_usd")
n_items = len(items)
n_runs = len(runs)
n_firm = sum(1 for i in items if i.get("status") == "firm")
n_draft = sum(1 for i in items if i.get("status") == "draft")
n_win = sum(1 for i in items if "windows" in str(i.get("platform", "")).lower())
n_lin = sum(1 for i in items if "linux" in str(i.get("platform", "")).lower())
fixes = pf or plan.get("pre_step4_fixes") or []
fix_hours = float(T.get("hours_fixes") or sum(float(f.get("hours", 0) or 0) for f in fixes))
# check 18, M10h: the fixes already done (plan.pre_step4_fixes[].status); each plain card says its status
FIX_STATUS = {f["id"]: f.get("status", "") for f in plan.get("pre_step4_fixes", [])}
fix_done = sum(float(f["hours"]) for f in plan.get("pre_step4_fixes", []) if FIX_STATUS[f["id"]].startswith("done"))
for f in pf:
    assert FIX_STATUS.get(f["id"]) and FIX_STATUS[f["id"]] in f["why"], ("a fix card does not say its status", f["id"])
# check 19, N7: the done hours as words: all done (or being joined) when every fix's status starts with 'done'
if abs(fix_done - fix_hours) < 0.005:
    fix_done_txt = ("all done or being joined before the runs"
                    if any("being joined" in s for s in FIX_STATUS.values()) else "already done before the runs")
else:
    fix_done_txt = f"{fix_done:g} h of them already done"
assert abs(hours_runs + fix_hours - hours_total) < 0.005, ("hours", hours_runs, fix_hours, hours_total)
if fixes and all(f.get("hours") is not None for f in fixes):
    assert abs(sum(float(f["hours"]) for f in fixes) - fix_hours) < 0.005, "the fixes' hours differ from totals.hours_fixes"
if plan.get("draft_items") is not None:
    assert len(plan["draft_items"]) == n_draft, ("draft_items", len(plan["draft_items"]), n_draft)

# Questions are shown as a numbered list under 'What I need from you'; 'question N' on the page is that number.
QLIST = pq or plan.get("questions", [])
QNUM = {q["id"]: k + 1 for k, q in enumerate(QLIST)}
QTOPIC = {q["id"]: q.get("topic") or "" for q in QLIST}
# check 12: the questions you have answered (an "answer" in owner/plain-questions.json), named in the intro
Q_ANSWERED = [QNUM[q["id"]] for q in QLIST if q.get("answer")]
answered_line = ""
if Q_ANSWERED:
    _qa = [str(n_) for n_ in Q_ANSWERED]
    _qa = _qa[0] if len(_qa) == 1 else ", ".join(_qa[:-1]) + " and " + _qa[-1]
    answered_line = (f" You have answered question{'s' if len(Q_ANSWERED) > 1 else ''} {_qa}; your answer "
                     f"and what you do for it are shown under {'each' if len(Q_ANSWERED) > 1 else 'it'}.")
YES_RE = re.compile(r"^only if (Q\d+) is yes$")


def yes_q(it):
    """The owner question an item needs as a whole ('only if Qn is yes'), else None."""
    c = str(it.get("conditional") or "").strip()
    m = YES_RE.match(c)
    if m:
        assert m.group(1) in QNUM, (it["id"], m.group(1))
        return m.group(1)
    assert not re.search(r"\bQ\d+\b", c), ("question named in an unknown form", it["id"], c)
    return None


def bucket(it):
    """Each item counts in exactly one place: planned, only if needed, only with your yes, or optional."""
    if yes_q(it):
        return "yes"
    if it.get("optional"):
        return "optional"
    if it.get("conditional"):
        return "needed"
    return "planned"


def run_money(r):
    m = {"planned": 0.0, "needed": 0.0, "yes": 0.0, "yes_planned": 0.0, "optional": 0.0}
    for i in r.get("item_ids", []):
        it = by_id[i]
        c = float(it.get("cost_usd", 0) or 0)
        b = bucket(it)
        m[b] += c
        if b == "yes" and not it.get("optional"):
            m["yes_planned"] += c
    m = {k: round(v, 2) for k, v in m.items()}
    m["retry"] = round(float(r.get("retry_allowance_usd", 0) or 0), 2)
    return m


RM = {r["id"]: run_money(r) for r in runs}
for r in runs:
    for i in r.get("item_ids", []):
        assert i in by_id, (r["id"], i)
    m = RM[r["id"]]
    # the plan's run figures: items_planned = planned + only if needed + non-optional 'yes'; usd = that + retries
    assert abs(m["planned"] + m["needed"] + m["yes_planned"] - float(r["items_planned_usd"])) < 0.005, ("run", r["id"])
    assert abs(float(r["items_planned_usd"]) + m["retry"] - float(r["usd"])) < 0.005, ("run usd", r["id"])
    assert r["id"] in RN, f"no plain name for run {r['id']} in owner/plain-runs.json"


def run_sum(k):
    return round(sum(RM[x][k] for x in RM), 2)


# check 9, D5: every check that runs only with your yes is counted in the total as if you say yes; none is optional
YES_IDS = [i for r in runs for i in r.get("item_ids", []) if yes_q(by_id[i])]
assert not [i for i in YES_IDS if by_id[i].get("optional")], "a check that needs a yes is also marked optional"
needed_usd, yes_usd = run_sum("needed"), run_sum("yes")
assert abs(run_sum("yes_planned") - yes_usd) < 0.005, ("yes-checks outside the total", run_sum("yes_planned"), yes_usd)
opt_yes = float(T.get("optional_conditional_usd", 0) or 0)
assert abs(opt_yes) < 0.005, ("no optional check needs a yes now (totals.optional_conditional_usd)", opt_yes)
assert abs(run_sum("planned") - planned) < 0.005, ("runs' planned figures", run_sum("planned"), planned)
assert abs(needed_usd + yes_usd - cond) < 0.005, ("only-if-needed and yes-checks = totals.conditional_usd", needed_usd, yes_usd, cond)
assert abs(run_sum("retry") - retry) < 0.005, ("retries", run_sum("retry"), retry)
assert abs(run_sum("optional") - optional) < 0.005, ("optional", run_sum("optional"), optional)
allow = round(retry + needed_usd, 2)  # the amber 'allowances': retries and the checks that run only if needed
bar_end = round(planned + allow + yes_usd + reserve, 2)
assert abs(bar_end - float(T["planned_plus_reserve_usd"])) < 0.005, ("money bar end", bar_end, T["planned_plus_reserve_usd"])
NEEDED_WORDS = "checks that run only if an earlier run did not already show the result"  # D8, one wording everywhere
RESERVE_WORDS = "reserve for repeat tries of must-run checks and re-checks after fixes"  # D10
YES_TITLE = {i: re.sub(r"\s*\((?:optional|only with your yes)\)$", "", lines.get(i, {}).get("title") or plain(by_id[i].get("feature")))
             for i in YES_IDS}
# what each question's yes costs; the question's own 'why' must give the same figure
QYES = {}
for i in YES_IDS:
    QYES[yes_q(by_id[i])] = round(QYES.get(yes_q(by_id[i]), 0) + float(by_id[i].get("cost_usd", 0) or 0), 2)
for q, v in QYES.items():
    why = next(x.get("why", "") for x in QLIST if x["id"] == q)
    assert f"USD {v:.2f}" in why, ("the question does not say what its yes costs", q, v)
# check 9, D10: a run's line ('likely range of the whole run, retries included, optional checks not') covers all it counts
RUN_TOP = {}
for r in runs:
    m = RM[r["id"]]
    lo_, _, hi_ = str(r.get("usd_range", "0-0")).partition("-")
    top = round(m["planned"] + m["retry"] + m["needed"] + m["yes"], 2)
    assert abs(top - float(r["usd"])) < 0.005, ("run total", r["id"], top, r["usd"])
    assert top <= float(hi_ or lo_) + 0.005, ("a run's likely range ends below what it counts in the total", r["id"], top, r["usd_range"])
    RUN_TOP[r["id"]] = (top, float(hi_ or lo_))


def extras(m, long=False):
    """What a run may spend beyond its planned checks, as a short line (long: the run header's wording)."""
    parts = []
    if m["retry"]:
        parts.append(f"+ {usd(m['retry'])} for retries")
    if m["needed"]:
        parts.append(f"+ {usd(m['needed'])} only if needed")
    if m["yes"]:
        parts.append(f"+ {usd(m['yes'])} only with your yes" + (", counted as if you say yes" if long else ""))
    if m["optional"]:
        parts.append(f"+ {usd(m['optional'])} optional" + (", not in the total" if long else ""))
    return " · ".join(parts)


# The cut order the owner reads (owner/plain-cut-order.json), checked against the plan
CUT = sorted(load("owner/plain-cut-order.json", []) or [], key=lambda e: e["rank"])
assert [e["rank"] for e in CUT] == list(range(1, len(CUT) + 1)), "cut order ranks must run 1..n"
for e in CUT:
    for x in e.get("items") or []:
        assert x in by_id, ("cut order", x)
        assert not by_id[x].get("never_cut"), ("a never-cut item is in the cut order", x)
# check 9, D3: every item with a cut rank is in the cut list at that rank, every cut part is named at its rank,
# and the owner's 'saves_usd' equals the plan's
assert {i["id"]: i["cut_rank"] for i in items if i.get("cut_rank")} == {x: e["rank"] for e in CUT for x in e.get("items") or []}, \
    "cut ranks in the plan differ from the owner's cut list"
assert {i["id"]: i["cut_part"]["rank"] for i in items if i.get("cut_part")} == {x: e["rank"] for e in CUT for x in e.get("part_of") or []}, \
    "cut parts in the plan differ from the owner's cut list"
PLAN_SAVES = {e["rank"]: e.get("saves_usd") for e in T.get("cut_order") or []}
for e in CUT:
    if e.get("saves_usd") is not None or PLAN_SAVES.get(e["rank"]) is not None:
        assert abs(float(e["saves_usd"]) - float(PLAN_SAVES[e["rank"]])) < 0.005, ("saves_usd", e["rank"])

# ---------- picture: money stack + per-run rows ----------
W, PAD_L, PAD_R = 1000, 250, 70
scale_max = 100.0
x = lambda v: PAD_L + (W - PAD_L - PAD_R) * v / scale_max


def money_svg():
    out = []
    H = 118
    out.append(f'<svg class="money" viewBox="0 0 {W} {H}" role="img" aria-label="Money: planned runs, allowances, checks that need your yes and reserve, against the USD {cap:.0f} stop and the USD {outer:.2f} outer bound">')
    y0, bh = 44, 30
    out.append(f'<text class="lab" x="0" y="{y0 + 20}">Step 4 money</text>')
    acc = 0.0
    shades = ["s1", "s2"]
    for k, r in enumerate(runs):
        v = RM[r["id"]]["planned"]
        if v <= 0:
            continue
        num = str(NUM[r["id"]])  # D12: the run's number, not its code
        out.append(f'<rect class="seg {shades[k % 2]}" x="{x(acc):.1f}" y="{y0}" width="{max(x(acc + v) - x(acc) - 1, 0.5):.1f}" height="{bh}"><title>{E(run_label(r["id"]))}: {usd(v)} planned</title></rect>')
        if x(acc + v) - x(acc) >= 8 * len(num) + 6:
            out.append(f'<text class="segl on-{shades[k % 2]}" x="{(x(acc) + x(acc + v)) / 2:.1f}" y="{y0 + 19}" text-anchor="middle">{num}</text>')
        acc += v
    assert abs(acc - planned) < 0.005, ("money bar run segments", acc, planned)
    allow_title = f"allowances: {usd(allow)} ({usd(retry)} for retries, {usd(needed_usd)} for {NEEDED_WORDS})"
    yes_title = (f"checks that run only with your yes, counted as if you say yes: {usd(yes_usd)} ("
                 + "; ".join(f"{YES_TITLE[i]} (question {QNUM[yes_q(by_id[i])]}, {usd(by_id[i]['cost_usd'])})" for i in YES_IDS) + ")")
    for cls, v, name, title in (("allow", allow, "allowances", allow_title),
                                ("yes", yes_usd, "", yes_title),
                                ("res", reserve, "reserve", f"{RESERVE_WORDS}: USD {reserve:g}")):
        if v > 0:
            out.append(f'<rect class="seg {cls}" x="{x(acc):.1f}" y="{y0}" width="{x(acc + v) - x(acc) - 1:.1f}" height="{bh}"><title>{E(title)}</title></rect>')
            if name and x(acc + v) - x(acc) >= 7.5 * len(name) + 6:
                out.append(f'<text class="segl dark" x="{(x(acc) + x(acc + v)) / 2:.1f}" y="{y0 + 19}" text-anchor="middle">{name}</text>')
            acc += v
    assert abs(acc - float(T["planned_plus_reserve_usd"])) < 0.005, ("money bar end", acc, T["planned_plus_reserve_usd"])
    for v, label, cls in ((cap, f"stop and ask: USD {cap:.0f}", "cap"), (outer, f"never past USD {outer:.2f}", "outer")):
        out.append(f'<line class="{cls}" x1="{x(v):.1f}" x2="{x(v):.1f}" y1="{y0 - 14}" y2="{y0 + bh + 8}"/>')
        anchor, dx = "end", -5
        out.append(f'<text class="mark {cls}" x="{x(v) + dx:.1f}" y="{y0 - 18}" text-anchor="{anchor}">{E(label)}</text>')
    for t in range(0, 101, 20):
        out.append(f'<text class="tick" x="{x(t):.1f}" y="{y0 + bh + 26}" text-anchor="middle">{t}</text>')
    out.append(f'<text class="tick" x="{W - 2}" y="{y0 + bh + 26}" text-anchor="end">USD</text>')
    out.append("</svg>")
    return "".join(out)


def wrap_name(s, limit=28):
    """D12: a run's full plain name on at most two lines of about `limit` characters (at ': ' when both halves fit)."""
    if len(s) <= limit:
        return [s]
    if ": " in s:
        a, b = s.split(": ", 1)
        if len(a) + 1 <= limit and len(b) <= limit:
            return [a + ":", b]
    words, best = s.split(), None
    for k in range(1, len(words)):  # the most even split of the words that fits
        a, b = " ".join(words[:k]), " ".join(words[k:])
        if len(a) <= limit and len(b) <= limit and (best is None or max(len(a), len(b)) <= max(map(len, best))):
            best = [a, b]
    assert best, ("run name does not fit on two lines", s)
    return best


RL = 280  # D12: the runs chart's label column (number and full name), wider than the money bar's


def runs_svg():
    row = 46
    top = 46
    H = row * len(runs) + top + 4
    rmax = max(12.0, max(float(str(r.get("usd_range", "0-0")).split("-")[-1] or 0) for r in runs))
    xs = lambda v: RL + (W - RL - 300) * v / rmax
    out = [f'<svg class="runs" viewBox="0 0 {W} {H}" role="img" aria-label="Each run, numbered in the order it runs: its planned checks in dollars, the likely range of the whole run, and hours">']
    out.append(f'<text class="colh" x="{RL}" y="14">Bar: the run\'s planned checks, in dollars</text>')
    out.append(f'<text class="colh" x="{RL}" y="30">Line: likely range of the whole run, retries included, optional checks not</text>')
    out.append('<text class="colh" x="0" y="30">Run</text>')
    out.append(f'<text class="colh" x="{W - 8}" y="30" text-anchor="end">hours</text>')
    total = 0.0
    for k, r in enumerate(runs):
        y = top + k * row
        m = RM[r["id"]]
        v = m["planned"]
        total += v
        lo, _, hi = str(r.get("usd_range", f"{v}-{v}")).partition("-")
        try:
            lo, hi = float(lo), float(hi or lo)
        except ValueError:
            lo = hi = v
        must = sum(1 for i in r.get("item_ids", []) if i in never_ids)
        nm = RN[r["id"]]
        out.append(f'<text class="rno" x="0" y="{y + 15}">{NUM[r["id"]]}</text>')
        tsp = "".join(('<tspan x="26">' if j == 0 else '<tspan x="26" dy="16">') + E(t) + "</tspan>"
                      for j, t in enumerate(wrap_name(nm)))
        out.append(f'<text class="rn" x="26" y="{y + 15}">{tsp}</text>')
        out.append(f'<line class="rng" x1="{xs(lo):.1f}" x2="{xs(hi):.1f}" y1="{y + 11}" y2="{y + 11}"/>')
        out.append(f'<rect class="bar{" win" if r["id"].startswith("R6") else ""}" x="{RL}" y="{y + 3}" width="{max(xs(v) - RL, 1.5):.1f}" height="16"><title>{E(run_label(r["id"]))}: {usd(v)} planned; likely range of the whole run, retries included, optional checks not: USD {lo:g} to {hi:g}</title></rect>')
        out.append(f'<text class="val" x="{max(xs(hi), xs(v)) + 8:.1f}" y="{y + 16}">{v:.2f}</text>')
        ex = extras(m)
        if ex:
            out.append(f'<text class="ex" x="{RL}" y="{y + 34}">{E(ex)}</text>')
        n = len(r.get("item_ids", []))
        out.append(f'<text class="cnt" x="{W - 190:.1f}" y="{y + 16}">{n} checks · {must} must-run</text>')
        out.append(f'<text class="hrs" x="{W - 8}" y="{y + 16}" text-anchor="end">{float(r.get("hours", 0)):g}</text>')
    assert abs(total - planned) < 0.005, ("runs chart planned figures", total, planned)
    out.append("</svg>")
    return "".join(out)


# ---------- coverage ----------
STATUS_ORDER = ["tested", "tested (draft method)", "planned, cut first if money runs short",
                "optional, only if money allows", "only with your yes", "not tested in step 4"]
STATUS_CLS = {"tested": "st-t", "tested (draft method)": "st-d", "planned, cut first if money runs short": "st-c",
              "optional, only if money allows": "st-o", "only with your yes": "st-y", "not tested in step 4": "st-n"}
STATUS_WORD = {"tested": "Tested", "tested (draft method)": "Tested, method still a draft",
               "planned, cut first if money runs short": "Planned, cut first if money runs short",
               "optional, only if money allows": "Optional, only if money allows",
               "only with your yes": "Only with your yes", "not tested in step 4": "Not in step 4"}

cov_rows = []
if coverage:
    cov_rows = coverage.get("rows") if isinstance(coverage, dict) else coverage
    cov_rows = cov_rows or []
for row in cov_rows:
    assert row.get("status") in STATUS_ORDER, ("unknown coverage status", row.get("feature"), row.get("status"))
    if row["status"] == "only with your yes":
        assert row.get("question") in QNUM, ("'only with your yes' row without a known question", row.get("feature"))
    else:
        assert not row.get("question"), ("question on a row that is not 'only with your yes'", row.get("feature"))
if coverage and isinstance(coverage, dict) and coverage.get("counts"):
    for s in STATUS_ORDER:
        assert coverage["counts"].get(s, 0) == sum(1 for r in cov_rows if r["status"] == s), ("coverage counts", s)
areas = []
for row in cov_rows:
    if row.get("area") not in areas:
        areas.append(row.get("area"))


def area_bars():
    out = ['<div class="abars">']
    for a in areas:
        rs = [r for r in cov_rows if r.get("area") == a]
        counts = {s: sum(1 for r in rs if r.get("status") == s) for s in STATUS_ORDER}
        n = len(rs)
        segs = "".join(
            f'<span class="{STATUS_CLS[s]}" style="flex:{counts[s]}" title="{E(STATUS_WORD[s])}: {counts[s]}"></span>'
            for s in STATUS_ORDER if counts[s]
        )
        tested = counts["tested"] + counts["tested (draft method)"]
        out.append(f'<a class="abar" href="#area-{E(re.sub(r"[^a-z0-9]+", "-", str(a).lower()))}"><span class="an">{E(a)}</span><span class="ab">{segs}</span><span class="ac">{tested} of {n}</span></a>')
    out.append("</div>")
    return "".join(out)


def status_chip(r):
    st = r["status"]
    cls = STATUS_CLS[st]
    if st == "only with your yes":
        n = QNUM[r["question"]]
        return (f'<a class="chip {cls}" href="#q-{n}" title="Question {n}: {E(QTOPIC[r["question"]])}">'
                f'{E(STATUS_WORD[st])} (question {n})</a>')
    return f'<span class="chip {cls}">{E(STATUS_WORD[st])}</span>'


def coverage_tables():
    out = []
    for a in areas:
        rs = [r for r in cov_rows if r.get("area") == a]
        rs.sort(key=lambda r: STATUS_ORDER.index(r.get("status")) if r.get("status") in STATUS_ORDER else 9)
        slug = re.sub(r"[^a-z0-9]+", "-", str(a).lower())
        out.append(f'<h3 id="area-{E(slug)}">{E(a)}</h3><div class="tw"><table class="cov"><thead><tr><th>What a person does or sees</th><th>Step 4</th><th>How, or why not</th><th>Where</th></tr></thead><tbody>')
        for r in rs:
            st = r.get("status", "")
            text = r.get("how") if st != "not tested in step 4" else r.get("why_not")
            must = '<span class="must">must run</span>' if r.get("must_run") else ""
            out.append(f'<tr><td>{E(r.get("feature"))}</td><td>{status_chip(r)}{must}</td><td>{E(text)}</td><td class="plat">{E(r.get("platforms", ""))}</td></tr>')
        out.append("</tbody></table></div>")
    return "".join(out)


# ---------- items by run ----------
# check 26 (V6): a plain note under a check's card (owner/plain-runs.json card_note), each for a known check
CARD_NOTE = pr.get("card_note", {})
assert all(k in by_id for k in CARD_NOTE), ("a card note names no check", CARD_NOTE)


def item_line(iid):
    it = by_id[iid]
    ln = lines.get(iid, {})
    title = ln.get("title") or plain(it.get("feature"))
    how = ln.get("how") or ""
    pas = ln.get("pass") or ""
    tags = []
    if it.get("never_cut"):
        tags.append('<span class="must">must run</span>')
    if it.get("status") == "draft":
        tags.append('<span class="tag">draft method</span>')
    if it.get("optional"):
        tags.append('<span class="tag">optional</span>')
    q = yes_q(it)
    if q:
        tags.append(f'<a class="tag yes" href="#q-{QNUM[q]}" title="Question {QNUM[q]}: {E(QTOPIC[q])}">only with your yes (question {QNUM[q]})</a>')
    elif it.get("conditional"):
        tags.append(f'<span class="tag" title="{E(NEEDED_WORDS.replace("checks that run", "runs"))}">only if needed</span>')
    for qq in (it.get("needs_question_for") or {}):
        assert qq in QNUM, (iid, qq)
        tags.append(f'<a class="tag yes" href="#q-{QNUM[qq]}" title="Question {QNUM[qq]}: {E(QTOPIC[qq])}">one step only with your yes (question {QNUM[qq]})</a>')
    if it.get("cut_rank") and not it.get("optional"):
        tags.append('<a class="tag cut" href="#short">cut first if money runs short</a>')
    elif it.get("cut_part"):  # check 9, D3: one step of this check is in the cut list; its other steps are not cut
        assert not it.get("optional") and not it.get("cut_rank"), iid
        tags.append(f'<a class="tag cut" href="#short" title="Cut first: {E(it["cut_part"]["part"])}">one step cut first if money runs short</a>')
    plat = str(it.get("platform", "")).replace(",", " +")
    cost = float(it.get("cost_usd", 0) or 0)
    body = ""
    if how:
        body += f'<p><b>How:</b> {E(how)}</p>'
    if pas:
        body += f'<p><b>Passes when:</b> {E(pas)}</p>'
    if CARD_NOTE.get(iid):  # check 26 (V6)
        body += f'<p class="cnote">{E(CARD_NOTE[iid])}</p>'
    return (f'<li class="it"><div class="ith"><span class="itt">{E(title)}</span>'
            f'<span class="itm">{E(plat)} · {("no API money; it uses a little of your Claude plan" if "Claude plan" in str(it.get("cost_basis", "")) else "no model money") if cost == 0 else usd(cost)}<span class="ref">ref {E(iid)}</span></span></div>'
            f'<div class="itg">{"".join(tags)}</div>{body}</li>')


# check 18, M4: a line shown above a check in its run (owner/plain-runs.json before_check); each names a later
# check of the same run by its owner title
PRE = pr.get("before_check", {})
def _pre_title(x):
    return re.sub(r"\s*\((?:optional|only with your yes)\)$", "", lines[x]["title"])


for _i, _s in PRE.items():
    _ids = next(r for r in runs if r["id"] == by_id[_i]["run"])["item_ids"]
    assert any('"' + _pre_title(x) + '"' in _s for x in _ids[_ids.index(_i) + 1:]), \
        ("a before-check line names no later check of its run", _i)


def runs_detail():
    out = []
    for r in runs:
        ids = [i for i in r.get("item_ids", []) if i in by_id]
        must = sum(1 for i in ids if i in never_ids)
        ex = extras(RM[r["id"]], long=True)
        out.append(f'<details class="run" id="run-{E(r["id"])}"><summary>'
                   f'<span class="rname"><span class="rnum">Run {NUM[r["id"]]}:</span> {E(RN[r["id"]])}</span>'
                   f'<span class="rmeta">{usd(RM[r["id"]]["planned"])} planned · {float(r.get("hours", 0)):g} h · {len(ids)} checks, {must} must-run'
                   + (f'<span class="rx">{E(ex)}</span>' if ex else "") + '</span></summary>'
                   f'<p class="rplain">{E(pr.get("plain", {}).get(r["id"]) or plain(r.get("plain", "")))}</p>'
                   + (f'<p class="fbl">{E(fb_run_line)}</p>' if r["id"] == fb_run else "") + '<ol class="its">')
        for i in ids:
            if i in PRE:
                out.append(f'<li class="pre"><p>{E(PRE[i])}</p></li>')
            out.append(item_line(i))
        out.append("</ol></details>")
    return "".join(out)


def questions():
    out = ['<ol class="qs">']
    for n, q in enumerate(QLIST, 1):
        topic = f'<span class="qt">{E(q["topic"])}</span>' if q.get("topic") else ""
        entries = q.get("list", [])
        lst = "".join(f"<li>{E(x)}</li>" for x in entries)
        lst = f'<ul class="ql{" two" if len(entries) > 4 else ""}">{lst}</ul>' if lst else ""
        default = E(plain(q.get("default", "")))
        if q.get("id") == "Q10":
            key = "&#x27;If money or time runs short&#x27;"
            assert default.count(key) == 1, "the Time question's default must name the cut-order section once"
            default = default.replace(key, '&#x27;<a href="#short">If money or time runs short</a>&#x27;')
        assert not plain(q.get("default", "")).startswith("If you don"), ("the page adds 'If you don't answer' itself", q.get("id"))
        label = "If you don't answer:"
        if q.get("id") == "Q9":  # check 9, D9: no answer now means the list is shown again before the Windows set-up
            assert plain(q.get("default", "")).startswith("I show you this list again before the Windows set-up starts"), q.get("default")
            label = "If you don't answer now:"
        # check 12, G3/G4: an answered question shows your answer and what you do for it, not its default
        tail = (f'<p class="qa"><b>Your answer:</b> {E(plain(q["answer"]))}</p>' if q.get("answer") else
                f'<p class="qd"><b>{E(label)}</b> {default}</p>')
        out.append(f'<li id="q-{n}">{topic}<p class="qq">{E(plain(q.get("question")))}</p>{lst}'
                   f'<p class="qw">{E(plain(q.get("why", "")))}</p>{tail}</li>')
    out.append("</ol>")
    return "".join(out)


def cost_of(ids):
    return round(sum(float(by_id[x].get("cost_usd", 0) or 0) for x in ids), 2)


def cut_saves(e):
    """What dropping one cut step saves of the total: saves_usd where it drops only part of a check (check 9, D3)."""
    ids = e.get("items") or []
    if e.get("saves_usd") is not None:
        s = round(float(e["saves_usd"]), 2)
        assert not [x for x in ids if by_id[x].get("optional")] and s <= cost_of(ids) + 0.005, ("saves_usd", e["rank"], s)
        return s
    return round(cost_of(ids) - cost_of([x for x in ids if by_id[x].get("optional")]), 2)


CUT_SAVED = round(sum(cut_saves(e) for e in CUT), 2)


def short_html():
    """The cut order in plain words, each step with what dropping it saves."""
    if not CUT:
        return "<p>(The cut order is not ready yet.)</p>"
    rows = []
    for e in CUT:
        ids = e.get("items") or []
        cost = cost_of(ids)
        opt = cost_of([x for x in ids if by_id[x].get("optional")])
        yes = cost_of([x for x in ids if bucket(by_id[x]) == "yes"])
        note = str(e.get("saves_note") or "")
        money = ""
        if e.get("saves_usd") is not None:
            money = f"saves about {usd(cut_saves(e))}" + ((", " + note) if note.startswith("plus ") else (f" ({note})" if note else ""))
        elif ids:
            money = f"saves about {usd(cost)}"
            if opt and abs(opt - cost) < 0.005:
                money += ", optional, not in the total"
            elif opt:
                money += f", of which {usd(opt)} is optional, not in the total"
        if yes:
            money += f", of which {usd(yes)} is for a check that runs only with your yes"
        rows.append(f'<li><span class="ct">{E(e["what"])}</span>' + (f'<span class="cm">{E(money)}</span>' if money else "") + "</li>")
    qn = f" (question {QNUM['Q10']})" if "Q10" in QNUM else ""
    intro = (f"<p>If money or time runs short, I drop checks in this order, first to last. A must-run check is never "
             f"dropped. This is also what a no to the time question{qn} drops. Dropping all of them saves about "
             f"{usd(CUT_SAVED)} of the {usd(bar_end)} total; the optional ones are not in that total.</p>")
    return intro + '<ol class="cut">' + "".join(rows) + "</ol>"


def fixes_html():
    if not fixes:
        return "<p>(The list of fixes is not ready yet.)</p>"
    out = ['<ol class="fixes">']
    for f in fixes:
        out.append(f'<li><p class="ft">{E(plain(f.get("title")))}</p><p>{E(plain(f.get("why")))}</p>'
                   f'<p class="fm">Done before {E(plain(f.get("before") or f.get("before_runs")))} · about {float(f.get("hours", 0)):g} hours</p></li>')
    out.append("</ol>")
    return "".join(out)


def windows_html():
    w = plan.get("windows", {})
    out = []
    for o in w.get("options", []):
        excluded = o.get("id") == "B"
        clicks = "".join(f"<li>{E(re.sub(r'^\d+\.\s*', '', plain(c)))}</li>" for c in o.get("owner_clicks", []))
        cls = "route ex" if excluded else "route"
        name = plain(o.get("name"))
        if excluded:  # check 9, D11: only its plain 'Why not' line
            name = re.sub(r"\s*\((?:not recommended|excluded[^()]*)\)", "", name).strip() + " — excluded"
            out.append(f'<div class="{cls}"><h3>Route {E(o.get("id"))}: {E(name)}</h3>'
                       "<p><b>Why not:</b> it would put your Claude API key and the test token into the public repository's settings and logs, which the rules for this project forbid.</p></div>")
            continue
        pw = pr.get("windows", {}).get(o.get("id"), {})
        out.append(f'<div class="{cls}"><h3>Route {E(o.get("id"))}: {E(name)}</h3>'
                   f'<p>{E(pw.get("feasibility") or plain(o.get("feasibility")))}</p>')
        out.append(f'<p class="fm">Your time: {E(pw.get("minutes") or plain(o.get("owner_minutes")))}</p>'
                   f'<details><summary>What you would click</summary><ol>{clicks}</ol></details>'
                   f'<p><b>Go or no-go:</b> {E(pw.get("go") or plain(o.get("go_no_go")))}</p></div>')
    return "".join(out)


never_list = "".join(item_line(i) for i in never_ids if i in by_id)
for i in never_ids:
    assert bucket(by_id[i]) in ("planned", "needed"), ("a never-cut item is optional or needs a yes", i)
nc_needed = [i for i in never_ids if bucket(by_id[i]) == "needed"]
nc_needed_usd = round(sum(float(by_id[i].get("cost_usd", 0) or 0) for i in nc_needed), 2)
NUMW = {1: "One", 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six", 7: "Seven", 8: "Eight", 9: "Nine"}
# check 25: what a never-cut check that runs only if needed waits for (plan condition, plain words)
NC_WAITS = {"R5b-05": ("only if R1 had no send-back", "the real project had no sent-back task")}
if nc_needed:
    k = len(nc_needed)
    if k == 1 and nc_needed[0] in NC_WAITS:  # check 25 (page[3]): one such check: say what it waits for
        assert by_id[nc_needed[0]].get("conditional") == NC_WAITS[nc_needed[0]][0], ("its condition changed", nc_needed[0])
        nc_sentence = (f" One of them runs only if {NC_WAITS[nc_needed[0]][1]}; it is tagged 'only if needed', and "
                       f"{usd(nc_needed_usd)} of that figure is for it.")
    else:
        nc_sentence = (f" {NUMW.get(k, str(k))} of them {'runs' if k == 1 else 'run'} only if an earlier run did not "
                       f"already show the result or find a simpler way; {'it is' if k == 1 else 'they are'} tagged "
                       f"'only if needed', and {usd(nc_needed_usd)} of that figure is for {'it' if k == 1 else 'them'}.")
else:
    nc_sentence = ""
# check 9, D5: the yes-checks are counted as if you say yes and each no takes its amount off; optional checks need no
# yes, are outside the total, and are exactly the first steps of the cut order
yes_line = (f"The {usd(bar_end)} counts the checks that run only with your yes as if you say yes: {usd(yes_usd)} in all. "
            f"Each question says what its yes costs, and each no takes that amount off.")
opt_ids = {i["id"] for i in items if bucket(i) == "optional"}
k_opt = 0
while k_opt < len(CUT) and CUT[k_opt].get("items") and all(by_id[x].get("optional") for x in CUT[k_opt]["items"]):
    k_opt += 1
assert k_opt and opt_ids == {x for e in CUT[:k_opt] for x in e["items"]}, ("the optional checks are not the first cut steps", opt_ids)
optional_line = (f"Optional checks need no yes and are outside the {usd(bar_end)}: they add about {usd(optional)} if money allows. "
                 + ("They are the first step" if k_opt == 1 else f"They are the first {NUMW[k_opt].lower()} steps")
                 + " under 'If money or time runs short'.")
SHORT_KEY = "&#x27;If money or time runs short&#x27;"
assert E(optional_line).count(SHORT_KEY) == 1
optional_html = E(optional_line).replace(SHORT_KEY, '&#x27;<a href="#short">If money or time runs short</a>&#x27;')
# check 10, E4: the Windows run stops at its own limit; a check you said yes to is never dropped silently
WIN_RUN = [r for r in runs if r["id"] == "R6"]
assert len(WIN_RUN) == 1, "one Windows run"
win_stop = float(WIN_RUN[0]["stop_at_usd"])
assert any(f"USD {win_stop:g}" in s and "never dropped silently" in s and "I pause and ask you" in s
           for s in WIN_RUN[0].get("stops", [])), ("the Windows run's stops do not match the money rule's line", win_stop)
win_line = (f"The Windows run stops at USD {win_stop:g}. If a check you said yes to would go over that, I pause and ask "
            "you first; optional checks are simply left out.")
# check 17, L1: the Windows run's first paid check is the monthly-cap check; its raise sets the run's cap
WIN_PAID = [x for x in WIN_RUN[0]["item_ids"] if float(by_id[x].get("cost_usd") or 0) > 0]
assert WIN_PAID and WIN_PAID[0] == "R6-W16b", ("the Windows run's first paid check is not the monthly-cap check", WIN_PAID[:3])
assert "CHF 0.30" in WIN_RUN[0]["setup"] and "CHF 12" in WIN_RUN[0]["setup"], "the Windows run's set-up does not give its two caps"
assert any("cannot be confirmed" in s and "second Windows test profile" in s and "second, shorter window" in s
           for s in WIN_RUN[0].get("stops", [])), "the Windows run's stops do not say what a failed raise means"
# check 18, M5: if the monthly-cap check is cut for money, CHF 12 is set from the start (set-up and click 6)
assert "cut for money" in WIN_RUN[0]["setup"] and any("If that check was cut for money, set CHF 12 here "
                                                        "instead." in c for o in plan["windows"]["options"]
                                                        if o.get("id") == "A" for c in o["owner_clicks"])
win_first = re.sub(r"\s*\((?:optional|only with your yes)\)$", "", lines[WIN_PAID[0]]["title"])
win_line += (f' The first paid check there is "{win_first}": the cap starts at CHF 0.30 and its raise to CHF 12 '
             "sets the cap for the rest of the Windows run. If that check was cut for money, the cap is set to "
             "CHF 12 at the start instead. If the raise to CHF 12 (or, if the check was cut, setting CHF 12 at the start) cannot be confirmed on your PC, I stop and ask you. "
             "If this check has to be started again, the cap is raised a little first; if that raise cannot be confirmed either, I also stop and ask you, and the same goes for any other raise of the cap during this check. With "
             "a yes, you type the key and the test token once more, in the second Windows test profile, and the "
             "paid Windows checks go on there. With a no, the paid Windows checks wait for a fix; then they need "
             "a second, shorter window at your PC with the fixed build installed, or they are reported as not "
             "tried. The free Windows checks run either way.")
# check 12, G1: the stop-and-ask (totals.fallback_if_asked). No run moves to another profile on its own; going on
# with a fresh test profile needs the owner's yes and would leave the listed checks not tried. One line, computed from
# the data with the owner's titles and plain part texts; the parts that exist only with a yes to question 2 are left out.
FB = T.get("fallback_if_asked")
assert FB and set(FB) == {"trigger", "profile", "moves_only_with_owner_yes", "setup", "runs_there", "runs_anyway", "not_tried", "if_yes", "if_no"}, "totals.fallback_if_asked"
assert FB["moves_only_with_owner_yes"] is True and isinstance(FB["trigger"], list) and FB["trigger"], FB["trigger"]
fb_trig = [x for x in ID_RE.findall(FB["trigger"][0]) if x in by_id]
assert fb_trig, ("the stop-and-ask's first trigger names no item", FB["trigger"][0])
fb_run = by_id[fb_trig[0]]["run"]
for e in FB["runs_there"] + FB["runs_anyway"] + FB["not_tried"]:
    assert e["item"] in by_id and e["item"] in lines and e["part"] and e.get("plain"), e
    assert "(in part)" not in e["plain"] and (not e.get("only_with") or e["only_with"] in QNUM), e


def fb_title(iid):
    return re.sub(r"\s*\((?:optional|only with your yes)\)$", "", lines[iid]["title"])


def fb_and(xs):
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


FB_SHOWN = [e for e in FB["not_tried"] if not e.get("only_with")]
fb_list = fb_and([f'"{fb_title(e["item"])}"' + ("" if e["part"] == "all" else f' ({e["plain"]})') for e in FB_SHOWN])
# check 16, K7: the parts that exist only with a yes to a question, named in brackets after the list
fb_qparts = {}
for e in FB["not_tried"]:
    if e.get("only_with"):
        fb_qparts.setdefault(e["only_with"], []).append(e["plain"])
fb_q = "; ".join(f"with a yes to question {QNUM[q]}, also {fb_and(ps)}" for q, ps in fb_qparts.items())
# check 17, L6c: a part that exists only with a yes names its check by the owner's title
for e in FB["not_tried"]:
    if e.get("only_with"):
        assert f'"{fb_title(e["item"])}"' in e["plain"], ("a yes-only part does not name its check", e)
# check 17, L3: a yes leaves these checks waiting for the test profile's raise, as a no does (if_yes.rule)
assert "a yes never leaves fewer checks done than a no" in FB["if_yes"]["rule"], FB["if_yes"]["rule"]
fb_line = ("If the test profile's monthly cap cannot be raised on this computer when the runs need it, I stop and ask "
           "you before going on. Going on with the spare test profile (an empty one kept for this case) would leave these checks, if not yet run, "
           f"waiting for the test profile's raise, which is tried again after each fix: {fb_list}"
           + (f" ({fb_q})" if fb_q else "") + ". Any still not run at the hand-over are reported as not tried.")
# check 16, K2: what a yes means for the re-checks of fixes (totals.fallback_if_asked.if_yes)
FB_YES = FB["if_yes"]
assert set(FB_YES) == {"rule", "plain"} and FB_YES["plain"] and not ID_RE.search(FB_YES["plain"]) \
    and "fr-4" not in FB_YES["plain"] and "(in part)" not in FB_YES["plain"], FB_YES
fb_line += " " + FB_YES["plain"]
# check 14, I2: R2-06 by route: only the raise at the end of R2-05 (route (ii)) sends it to the fresh profile
FB_ROUTE = [e for e in FB["runs_there"] if e.get("route")]
assert len(FB_ROUTE) == 1 and FB_ROUTE[0]["item"] in [e["item"] for e in FB["if_no"]["not_tried"]], FB_ROUTE
# check 17, L5: the expected case first (the two money checks on their own fresh profile, no question), then the
# case where they run on the test profile itself (route (ii))
assert "route (ii) only" in FB_ROUTE[0]["route"] and "route (ii)" in FB["trigger"][0], FB_ROUTE
assert "60 seconds" in fb_title(FB_ROUTE[0]["item"]), fb_title(FB_ROUTE[0]["item"])
fb_line += (f' Two money checks, "{fb_title(fb_trig[0])}" and "{fb_title(FB_ROUTE[0]["item"])}", work differently. '
            "If these two money checks run on the money-check profile, an empty one of their own (the expected way), and its raise fails, the "
            "60-second check is recorded as not tried, without a question; "
            f'"{fb_title(fb_trig[0])}" then fails, and that is reported as a finding. '
            "Only if the earlier 80% check shows a task "
            "still starting past the line: they run on the test profile itself; then, if the raise at the end of "
            "the first fails, the second runs last on the spare test profile if you say go on, and is not tried if "
            "you say no.")
# check 13, H5; check 15, J1: the checks that run whatever you answer at the stop-and-ask (they make no model call
# on the test profile); the 'no' sentence below names them by their titles
FB_ANYWAY = [f'"{fb_title(e["item"])}"' for e in FB["runs_anyway"]]
assert FB_ANYWAY, "totals.fallback_if_asked.runs_anyway names no check"
assert not {e["item"] for e in FB["runs_anyway"]} & {e["item"] for e in FB["not_tried"]}, "either way and not tried"
# check 14, I4: what a no means (totals.fallback_if_asked.if_no), and how many never-cut checks a no can hold back
FB_NO = FB["if_no"]
assert set(FB_NO) == {"rule", "computed_from", "waits", "runs_anyway", "not_tried", "plain"}, "if_no keys"
assert all(x in by_id and x in lines for x in FB_NO["waits"] + FB_NO["runs_anyway"]), "if_no ids"
assert not set(FB_NO["waits"]) & set(FB_NO["runs_anyway"]), "an item both waits and runs anyway"
for e in FB_NO["not_tried"]:
    assert e["item"] in by_id and e["item"] in lines and e["part"] and e.get("plain"), e
assert FB_NO["plain"] and "(in part)" not in FB_NO["plain"] and not ID_RE.search(FB_NO["plain"]), FB_NO["plain"]
# check 15, J1: the 'no' sentence is computed here from the lists with the owner's titles and must equal
# if_no.plain: the checks that wait with no model call of their own, and the checks that run either way
assert {e["item"] for e in FB["runs_anyway"]} <= set(FB_NO["runs_anyway"]), "an either-way check waits on a no"
FB_WAIT0 = [f'"{fb_title(x)}"' for x in FB_NO["waits"] if not float(by_id[x].get("cost_usd") or 0)]
fb_no = ("If you say no, the checks that use the real model on the test profile wait until its cap can be "
         "raised there (after a fix, if needed)"
         + ((f", and so {'does' if len(FB_WAIT0) == 1 else 'do'} {fb_and(FB_WAIT0)}, which "
             f"{'rests' if len(FB_WAIT0) == 1 else 'rest'} on their steps") if FB_WAIT0 else "")
         + "; if that never happens before the hand-over, the report lists them as not tried. Re-checks of "
         "fixes with the real model on the test profile wait too, and a fix that cannot be re-checked before "
         "the hand-over is reported as not re-checked. Either way, these run: the two test copies of the app, "
         f"the Windows run, the subscription check, the check{'s' if len(FB_ANYWAY) > 1 else ''} "
         f"{fb_and(FB_ANYWAY)}, and the final judging and records.")
assert fb_no == FB_NO["plain"], ("if_no.plain is not the sentence computed from the lists", FB_NO["plain"])
fb_line += " " + fb_no
fb_held = [i for i in never_ids if i in FB_NO["waits"]]
fb_run_line = fb_line
# check 15, J3: the never-cut checks a yes would leave with only their Settings step, computed from the lists
fb_nc_part = [e for e in FB_SHOWN if e["item"] in never_ids]
for e in fb_nc_part:
    fb_there = [x for x in FB["runs_there"] if x["item"] == e["item"]]
    assert e["part"] != "all" and len(fb_there) == 1 and "Settings" in fb_there[0]["plain"], (e, fb_there)
# check 18, M10c: the never-cut checks whose parts exist only with a yes to a question, computed from the only_with entries
fb_nc_q = [e for e in FB["not_tried"] if e.get("only_with") and e["item"] in never_ids]
fb_nc_qs = {}
for e in fb_nc_q:
    fb_nc_qs.setdefault(e["only_with"], []).append(e["plain"])
fb_nc_qtxt = "".join(f" ({NUMW.get(len(fb_nc_part) + len(ps), str(len(fb_nc_part) + len(ps))).lower()} with "
                     f"a yes to question {QNUM[q]}: also {fb_and(ps)})" for q, ps in fb_nc_qs.items())
# check 16, K5: 'would leave', and only for a check not yet run at the stop
fb_nc_yes = ((f" Going on with the spare test profile would leave {NUMW.get(len(fb_nc_part), str(len(fb_nc_part))).lower()} "
              "of them, " + fb_and([f'"{fb_title(e["item"])}"' for e in fb_nc_part])
              # check 17, L3: waiting for the raise, as the yes sentence says
              + (", if not yet run, waiting for the test profile's raise, apart from its Settings step"
                 if len(fb_nc_part) == 1
                 else ", if not yet run, waiting for the test profile's raise, apart from their Settings steps")
              + fb_nc_qtxt + ".")
             if fb_nc_part else "")
fb_nc_line = fb_line + ((f" A no can hold back up to {NUMW.get(len(fb_held), str(len(fb_held))).lower()} of the "
                         "never-cut checks below until that cap can be raised; the rest run before the stop or "
                         "either way.") if fb_held else "") + fb_nc_yes
# check 18, M7: the never-cut Windows checks that a no at the Windows stop-and-ask holds back
WIN_NC_PAID = [x for x in WIN_PAID[1:] if x in never_ids]
assert WIN_NC_PAID == ["R6-W02", "R6-W16"], WIN_NC_PAID
win_nc_line = (f'If the Windows raise fails and you say no, the never-cut check "{fb_title("R6-W16")}" and the '
               f'paid step of the Windows setup check, "{fb_title("R6-W02")}", also wait for the fix, and are '
               'reported as not tried if the fix comes too late; with a yes, they run on the second Windows test '
               'profile. If Docker Desktop is not on your PC, nothing is installed for it: the never-cut check '
               f'"{fb_title("R6-W08")}" and the other Docker checks are reported as not tried.')
owner_minutes = plain(T.get("owner_minutes", ""))
calendar = pr.get("calendar") or plain(T.get("calendar", ""))
stamp = plan.get("date", "")

css = r"""
/* VOICE work: a plan to read and decide on
   IDEA a test-run order sheet from a quality lab: every check, its pass mark, its price, its place in the queue
   PICTURE the money bar (planned runs, allowances, reserve, against the USD 73 stop) above a per-run cost and hours chart
   COLOUR white ground, near-black ink, one deep blue for planned money, burnt orange for must-run and stops, green tested, grey not tested
   TYPE Source Serif 4 display + IBM Plex Sans text
   LAYOUT laptop: title and figures across, picture beneath full width, then sections in one 1080px column; phone: stacked, picture scrolls inside its own box */
:root{--bg:#fff;--ink:#15171c;--mute:#5b6270;--rule:#dfe2e7;--blue:#1d4fa3;--blue2:#6f8fc7;--org:#c2410c;--grn:#15803d;--amb:#b7791f;--gry:#9aa1ad;--vio:#6b46c1;--tint:#f4f6f9}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#101318;--ink:#e9ebef;--mute:#a3aab6;--rule:#2b313b;--blue:#7aa2ec;--blue2:#4a6aa6;--org:#f08a4b;--grn:#4fc27a;--amb:#e0a84a;--gry:#6b7380;--vio:#b49cf5;--tint:#181c23}}
:root[data-theme="dark"]{--bg:#101318;--ink:#e9ebef;--mute:#a3aab6;--rule:#2b313b;--blue:#7aa2ec;--blue2:#4a6aa6;--org:#f08a4b;--grn:#4fc27a;--amb:#e0a84a;--gry:#6b7380;--vio:#b49cf5;--tint:#181c23}
body{background:var(--bg);color:var(--ink);font:16px/1.55 "IBM Plex Sans",system-ui,sans-serif}
.wrap{max-width:1080px;margin:0 auto;padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px));padding-block:28px 64px}
h1,h2,h3{font-family:"Source Serif 4",Georgia,serif;letter-spacing:-.02em;line-height:1.1;margin:0}
h1{font-size:44px;font-weight:600}
h2{font-size:28px;font-weight:600;margin:48px 0 12px;padding-top:16px;border-top:2px solid var(--ink)}
h3{font-size:20px;font-weight:600;margin:28px 0 8px}
.lede{font-size:19px;max-width:62ch;margin:12px 0 0}.gate{max-width:62ch;margin:10px 0 0;padding:8px 12px;border-left:3px solid var(--org);background:var(--tint);font-weight:600}
.stamp{color:var(--mute);font-size:13px;margin-top:8px}
.figs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:0;margin:24px 0 8px;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule)}
.fig{padding:12px 14px 12px 0;min-width:0}
.fig+.fig{padding-left:14px;border-left:1px solid var(--rule)}
.fig b{display:block;font:600 26px/1.1 "Source Serif 4",Georgia,serif;letter-spacing:-.01em}
.fig span{font-size:13px;color:var(--mute)}
.fig.warn b{color:var(--org)}
.pic{margin:18px 0 0}
.pic svg{width:100%;height:auto;display:block}
.svgw{overflow-x:auto}
.svgw svg{min-width:640px}
svg text{fill:var(--ink);font-family:"IBM Plex Sans",system-ui,sans-serif}
.money .lab{font-size:15px;font-weight:600}
.money .seg.s1{fill:var(--blue)}.money .seg.s2{fill:var(--blue2)}
.money .seg.allow{fill:var(--amb)}.money .seg.yes{fill:var(--vio)}.money .seg.res{fill:var(--gry)}
.money .segl{font-size:12px;fill:#fff;font-weight:600}.money .segl.dark{fill:#111}.money .segl.on-s1{fill:var(--bg)}.money .segl.on-s2{fill:var(--ink)}
.money line.cap{stroke:var(--org);stroke-width:2.5}.money line.outer{stroke:var(--ink);stroke-width:1.5;stroke-dasharray:4 3}
.money .mark{font-size:13px;font-weight:600}.money .mark.cap{fill:var(--org)}
.money .tick,.runs .colh,.runs .cnt{font-size:12px;fill:var(--mute)}
.runs .rn{font-size:13.5px}.runs .rno{font-size:13.5px;font-weight:600;fill:var(--blue)}.runs .bar{fill:var(--blue)}.runs .bar.win{fill:var(--org)}
.runs .rng{stroke:var(--ink);stroke-width:1.5;opacity:.55}
.runs .val{font-size:13px;font-weight:600}.runs .hrs{font-size:13px;font-weight:600}.runs .ex{font-size:12px;fill:var(--mute)}
.cap2{font-size:13px;color:var(--mute);margin:6px 0 0}
.cnote{margin:8px 0 0;padding:6px 10px;border-left:3px solid var(--amb);background:var(--tint);font-size:14px}
p{margin:8px 0}
a{color:var(--blue)}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:28px}
.box{background:var(--tint);border:1px solid var(--rule);border-radius:6px;padding:14px 16px}
.qs{padding-left:22px}.qs li{margin:0 0 16px}
.qq{font-weight:600;margin:0}.qt{display:block;font-size:13px;color:var(--blue);font-weight:600;margin-bottom:2px}.ql{margin:6px 0;padding-left:20px;column-gap:28px}.ql.two{columns:2}.ql li{margin:0 0 3px;break-inside:avoid}.qw{color:var(--mute);margin:4px 0}.qd{margin:4px 0}.qa{margin:6px 0 4px;padding:6px 10px;border-left:3px solid var(--grn);background:var(--tint)}
.fixes{padding-left:22px}.fixes li{margin:0 0 14px}.ft{font-weight:600;margin:0}
.fm{color:var(--mute);font-size:14px}
.abars{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 28px;margin:14px 0 8px}
.abar{display:grid;grid-template-columns:minmax(0,11em) minmax(0,1fr) 4.6em;align-items:center;gap:10px;color:inherit;text-decoration:none;font-size:14px}
.abar:hover .an{text-decoration:underline}
.ab{display:flex;height:14px;border-radius:2px;overflow:hidden;background:var(--rule)}
.ab span{display:block}
.ac{color:var(--mute);font-size:13px;text-align:right}
.st-t{background:var(--grn)}.st-d{background:color-mix(in srgb,var(--grn) 55%,var(--bg))}.st-c{background:var(--amb)}.st-o{background:color-mix(in srgb,var(--amb) 45%,var(--bg))}.st-y{background:var(--vio)}.st-n{background:var(--gry)}
.legend{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:13px;color:var(--mute)}
.legend i{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:6px;vertical-align:-1px}
.tw{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14.5px}
th{text-align:left;font-weight:600;font-size:13px;color:var(--mute);border-bottom:1.5px solid var(--ink);padding:6px 10px 6px 0}
td{border-bottom:1px solid var(--rule);padding:8px 10px 8px 0;vertical-align:top}
td:first-child{width:32%}td:nth-child(2){width:15%}td.plat{width:10%;color:var(--mute);font-size:13px}
.chip{display:inline-block;font-size:12px;line-height:1.4;padding:1px 7px;border-radius:3px;color:#fff;text-decoration:none}
.chip.st-d{color:var(--ink)}.chip.st-c{color:#111}.chip.st-o{color:var(--ink)}.chip.st-y{color:var(--bg)}.chip.st-n{color:#111}
.must{display:inline-block;font-size:12px;font-weight:600;color:var(--org);border:1px solid var(--org);border-radius:3px;padding:0 6px;margin-left:6px;white-space:nowrap}
.tag{display:inline-block;font-size:12px;color:var(--mute);border:1px solid var(--rule);border-radius:3px;padding:0 6px;margin-right:6px}
.tag.yes{color:var(--vio);border-color:var(--vio);text-decoration:none}.tag.cut{color:var(--ink);border-color:var(--amb);text-decoration:none}
details.run{border-top:1px solid var(--rule);padding:10px 0}
details.run>summary{cursor:pointer;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:baseline;list-style:none}
details.run>summary::-webkit-details-marker{display:none}
.rname::before{content:"\25B8  ";color:var(--mute)}details[open] .rname::before{content:"\25BE  "}
.rnum{color:var(--blue)}.rname{font-weight:600}.rmeta{color:var(--mute);font-size:14px;text-align:right}.rx{display:block;font-size:13px}
.cut{padding-left:22px}.cut li{margin:0 0 8px}.ct{font-weight:600}.cm{display:block;color:var(--mute);font-size:14px}
.rplain{max-width:70ch;color:var(--mute)}.fbl{max-width:70ch}
.its{list-style:none;padding:0;margin:8px 0 0}
.pre{padding:4px 0 4px 14px;margin:0 0 8px;border-left:3px dashed var(--rule)}.pre p{margin:0;font-size:15px;color:var(--mute)}.fbw{max-width:70ch}
.it{padding:10px 0 10px 14px;border-left:3px solid var(--rule);margin:0 0 8px}
.ith{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
.itt{font-weight:600}.itm{color:var(--mute);font-size:13px;white-space:nowrap}.ref{font-size:11.5px;margin-left:10px;color:var(--mute);opacity:.85}
.itg{margin:4px 0 2px}.it p{margin:4px 0;font-size:15px}
.route{border:1px solid var(--rule);border-radius:6px;padding:14px 16px;margin:0 0 14px}
.route.ex{opacity:.72;border-style:dashed}
.route h3{margin:0 0 6px}
.route details summary{cursor:pointer;font-weight:600}
.rule-big{font:600 22px/1.3 "Source Serif 4",Georgia,serif;margin:4px 0 10px;max-width:40ch}
@media (max-width:760px){.ql.two{columns:1}.figs{grid-template-columns:repeat(2,minmax(0,1fr))}.fig:nth-child(odd){padding-left:0;border-left:0}.fig{border-bottom:1px solid var(--rule)}
.two,.abars{grid-template-columns:minmax(0,1fr)}h1{font-size:34px}td:first-child{width:auto}
details.run>summary{grid-template-columns:minmax(0,1fr)}.rmeta{grid-column:1;text-align:left}}
"""

page = f"""<title>Step 4 test plan</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600&family=Source+Serif+4:opsz,wght@8..60,600&display=swap" rel="stylesheet">
<style>{css}</style>
<div class="wrap">
<h1>Step 4: what I will test, and how</h1>
<p class="lede">I will use the installed app with the real Claude model, the way a person would, on Linux here and on your Windows PC. Every check has a pass mark written down before any money is spent. Nothing is spent until you have read this.</p>
<p class="gate">No paid run starts until both things you are giving me are in place, the second test token and your Claude subscription token (each in this cloud environment's settings, never in chat), and you have said go.</p>
<p class="stamp">Plan of {E(stamp)} · {n_items} checks in {n_runs} runs</p>
<div class="figs">
<div class="fig"><b>{usd(planned)}</b><span>planned for the runs (estimate)</span></div>
<div class="fig"><b>{usd(bar_end)}</b><span>with allowances, the checks that need your yes, and USD {reserve:.0f} reserve (estimate)</span></div>
<div class="fig warn"><b>USD {cap:.0f}</b><span>everything pauses and I ask you</span></div>
<div class="fig"><b>{n_items}</b><span>checks: {len(never_ids)} must run, {n_draft} with a draft method</span></div>
<div class="fig"><b>{hours_total:g} h</b><span>of session time: {hours_runs:g} h of runs plus {fix_hours:g} h of fixes, {fix_done_txt}</span></div>
</div>
<div class="pic svgw">{money_svg()}</div>
<div class="legend"><span><i style="background:var(--blue)"></i>planned runs ({usd(planned)}; the numbers are the runs, in the order they run)</span><span><i style="background:var(--amb)"></i>allowances: retries, and {NEEDED_WORDS} ({usd(allow)})</span><span><i style="background:var(--vio)"></i>checks that run only with your yes, counted as if you say yes ({usd(yes_usd)})</span><span><i style="background:var(--gry)"></i>{RESERVE_WORDS} (USD {reserve:.0f})</span></div>
<div class="pic svgw">{runs_svg()}</div>
<p class="cap2">Runs are numbered in the order they run. Under each bar: what the run may spend beyond its planned checks. Its retries, the {NEEDED_WORDS} and the checks that need your yes are inside the {usd(bar_end)}; optional checks are not. Blue: Linux runs. Orange: the Windows run on your PC. Dollar figures are estimates from earlier measured runs; only the spending records count once step 4 starts. Nothing has been spent on step 4 yet.</p>

<h2 id="need">What I need from you</h2>
<p>Each question has a default. If you don't answer it, I go ahead with the default.{E(answered_line)}</p>
{questions()}

<h2 id="fixes">Fixes before step 4</h2>
<p>Step 4's runs would hit three faults. They need no answer from you: your 9 Dec rule fixes anything that stops a person or misleads them. All three were fixed the usual way: a failing test first, an independent review, every test suite, then GitHub's checks. The new build passed those checks on Linux and Windows and is installed here.</p>
{fixes_html()}

<h2 id="coverage">What gets tested, area by area</h2>
<p>One row for each thing a person does in the app. Each bar shows an area's rows by status; the number counts only the rows step 4 tests (Tested, or Tested with a draft method).</p>
<div class="legend"><span><i class="st-t"></i>Tested</span><span><i class="st-d"></i>Tested, method still a draft</span><span><i class="st-c"></i>Planned, cut first if money runs short</span><span><i class="st-o"></i>Optional, only if money allows</span><span><i class="st-y"></i>Only with your yes (question N under 'What I need from you')</span><span><i class="st-n"></i>Not in step 4 (the row says why)</span></div>
{area_bars() if cov_rows else "<p>(The coverage table is not ready yet.)</p>"}
{coverage_tables()}

<h2 id="runs">The runs, in order</h2>
<p>Open a run to see each check, how it is done and what must be seen for it to pass. A run's figure is what its planned checks cost. After it come its retries, the {NEEDED_WORDS}, the checks that run only with your yes (counted as if you say yes) and the optional checks (not in the total). The small grey 'ref' at the end of a check's line is its label in the detailed plan.</p>
{runs_detail()}
<h3>Calendar</h3><p>{E(calendar)}</p>

<h2 id="must">Checks that are never cut</h2>
<p>These checks are never cut for time or money: the two money stops, the calibration you asked for, the real model reading the sandbox's read-only rule, and the re-checks of findings that misled. {("Together they are planned at " + usd(never_usd) + " (estimate).") if never_usd else ""}{E(nc_sentence)}</p>
<p class="fbl">{E(fb_nc_line)}</p>
<p class="fbw">{E(win_nc_line)}</p>
<ol class="its">{never_list}</ol>

<h2 id="short">If money or time runs short</h2>
{short_html()}

<h2 id="money">The money rule</h2>
<div class="two"><div>
<p class="rule-big">At USD {cap:.0f} of step 4 spend, every paid run pauses and I ask you. Nothing goes past USD {outer:.2f}.</p>
<p>USD {outer:.2f} is what is left of the USD 100 you set aside for real-model checks. USD 5.20 of it was spent before step 4.</p>
</div><div class="box">
<p>Every figure comes from the spending records (the app's own and those of the test kit and the test copies of the app), never from an estimate.</p>
<p>An activity stops at 1.5 times its estimate. From USD 70, only must-run checks and re-checks after fixes start.</p>
<p>{E(win_line)}</p>
<p>{E(yes_line)}</p>
<p>{optional_html}</p>
</div></div>

<h2 id="windows">Windows</h2>
<p>Nothing on your PC is connected to this session yet. Each change on your PC needs your yes before it is made, and each has an undo, except .claude.json, which you decide about: the subscription check writes Claude Code's own files in your user folder (.claude and .claude.json). I record those files right before and right after that check and again at the end, show you what is new, and remove only the entries that check made, and only if you agree. If .claude.json changed, I do not put the old one back, because your own Claude Code may have written to it too. At the end I show you what changed and where the copy I kept is, and you decide.</p>
{windows_html()}
</div>
"""

with open(OUT, "w") as f:
    f.write(page)
print(f"wrote {OUT}: {len(page)} bytes, {n_items} items, {len(cov_rows)} coverage rows, {len(lines)} plain lines, {len(fixes)} fixes; "
      f"planned {planned:.2f} = run segments; + allowances {allow:.2f} (retries {retry:.2f}, only if needed {needed_usd:.2f}) "
      f"+ yes-checks {yes_usd:.2f} + reserve {reserve:.2f} = bar end {bar_end:.2f}; optional {optional:.2f} outside; "
      f"cut list saves {CUT_SAVED:.2f}; runs numbered {list(NUM.values())}; text swaps {SUB_COUNT}")
