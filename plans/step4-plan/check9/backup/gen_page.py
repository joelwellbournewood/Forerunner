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
rev = load("owner/revise-summary.json", {})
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
fixes = pf or rev.get("pre_step4_fixes") or plan.get("pre_step4_fixes") or []
fix_hours = float(T.get("hours_fixes") or sum(float(f.get("hours", 0) or 0) for f in fixes))
assert abs(hours_runs + fix_hours - hours_total) < 0.005, ("hours", hours_runs, fix_hours, hours_total)
if fixes and all(f.get("hours") is not None for f in fixes):
    assert abs(sum(float(f["hours"]) for f in fixes) - fix_hours) < 0.005, "the fixes' hours differ from totals.hours_fixes"
if plan.get("draft_items") is not None:
    assert len(plan["draft_items"]) == n_draft, ("draft_items", len(plan["draft_items"]), n_draft)

# Questions are shown as a numbered list under 'What I need from you'; 'question N' on the page is that number.
QLIST = pq or plan.get("questions", [])
QNUM = {q["id"]: k + 1 for k, q in enumerate(QLIST)}
QTOPIC = {q["id"]: q.get("topic") or "" for q in QLIST}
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


needed_usd, yes_planned_usd = run_sum("needed"), run_sum("yes_planned")
opt_yes = float(T.get("optional_conditional_usd", 0) or 0)
assert abs(run_sum("planned") - planned) < 0.005, ("runs' planned figures", run_sum("planned"), planned)
assert abs(needed_usd + yes_planned_usd - cond) < 0.005, ("checks in the allowances", needed_usd, yes_planned_usd, cond)
assert abs(run_sum("retry") - retry) < 0.005, ("retries", run_sum("retry"), retry)
assert abs(run_sum("optional") - optional) < 0.005, ("optional", run_sum("optional"), optional)
assert abs(run_sum("yes") - yes_planned_usd - opt_yes) < 0.005, ("optional with a yes", run_sum("yes"), opt_yes)
allow = round(retry + cond, 2)
bar_end = round(planned + allow + reserve, 2)
assert abs(bar_end - float(T["planned_plus_reserve_usd"])) < 0.005, ("money bar end", bar_end, T["planned_plus_reserve_usd"])


def extras(m):
    """What a run may spend beyond its planned checks, as a short line."""
    parts = []
    if m["retry"]:
        parts.append(f"+ {usd(m['retry'])} for retries")
    if m["needed"]:
        parts.append(f"+ {usd(m['needed'])} only if needed")
    if m["yes"]:
        parts.append(f"+ {usd(m['yes'])} only with your yes")
    if m["optional"]:
        parts.append(f"+ {usd(m['optional'])} optional")
    return " · ".join(parts)


# The cut order the owner reads (owner/plain-cut-order.json), checked against the plan
CUT = sorted(load("owner/plain-cut-order.json", []) or [], key=lambda e: e["rank"])
assert [e["rank"] for e in CUT] == list(range(1, len(CUT) + 1)), "cut order ranks must run 1..n"
for e in CUT:
    for x in e.get("items") or []:
        assert x in by_id, ("cut order", x)
        assert not by_id[x].get("never_cut"), ("a never-cut item is in the cut order", x)

# ---------- picture: money stack + per-run rows ----------
W, PAD_L, PAD_R = 1000, 250, 70
scale_max = 100.0
x = lambda v: PAD_L + (W - PAD_L - PAD_R) * v / scale_max


def money_svg():
    out = []
    H = 118
    out.append(f'<svg class="money" viewBox="0 0 {W} {H}" role="img" aria-label="Money: planned runs, allowances and reserve against the USD 73 stop and the USD 94.80 outer bound">')
    y0, bh = 44, 30
    out.append(f'<text class="lab" x="0" y="{y0 + 20}">Step 4 money</text>')
    acc = 0.0
    shades = ["s1", "s2"]
    for k, r in enumerate(runs):
        v = RM[r["id"]]["planned"]
        if v <= 0:
            continue
        out.append(f'<rect class="seg {shades[k % 2]}" x="{x(acc):.1f}" y="{y0}" width="{max(x(acc + v) - x(acc) - 1, 0.5):.1f}" height="{bh}"><title>{E(RN[r["id"]])}: {usd(v)} planned</title></rect>')
        if x(acc + v) - x(acc) >= 8 * len(r["id"]) + 6:
            out.append(f'<text class="segl" x="{(x(acc) + x(acc + v)) / 2:.1f}" y="{y0 + 19}" text-anchor="middle">{E(r["id"])}</text>')
        acc += v
    assert abs(acc - planned) < 0.005, ("money bar run segments", acc, planned)
    parts = [f"{usd(retry)} for retries"]
    if needed_usd:
        parts.append(f"{usd(needed_usd)} for checks needed only if something fails")
    if yes_planned_usd:
        parts.append(f"{usd(yes_planned_usd)} for checks that run only with your yes")
    allow_title = f"allowances: {usd(allow)} (" + ", ".join(parts) + ")"
    for cls, v, name, title in (("allow", allow, "allowances", allow_title),
                                ("res", reserve, "reserve", f"reserve for re-runs after fixes: {usd(reserve)}")):
        if v > 0:
            out.append(f'<rect class="seg {cls}" x="{x(acc):.1f}" y="{y0}" width="{x(acc + v) - x(acc) - 1:.1f}" height="{bh}"><title>{E(title)}</title></rect>')
            if x(acc + v) - x(acc) >= 7.5 * len(name) + 6:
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


def runs_svg():
    row = 46
    H = row * len(runs) + 34
    rmax = max(12.0, max(float(str(r.get("usd_range", "0-0")).split("-")[-1] or 0) for r in runs))
    xs = lambda v: PAD_L + (W - PAD_L - 300) * v / rmax
    out = [f'<svg class="runs" viewBox="0 0 {W} {H}" role="img" aria-label="Each run: its planned checks in dollars, the likely range of the whole run, and hours">']
    out.append(f'<text class="colh" x="{PAD_L}" y="14">Planned dollars (bar: the run\'s planned checks; line: likely range of the whole run, retries included)</text>')
    out.append(f'<text class="colh" x="{W - 8}" y="14" text-anchor="end">hours</text>')
    total = 0.0
    for k, r in enumerate(runs):
        y = 30 + k * row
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
        short = re.split(r"[:(]", nm)[0].strip()
        name = f'{r["id"]}  {short}'
        if len(name) > 36:
            name = name[:35] + "…"
        out.append(f'<text class="rn" x="0" y="{y + 15}">{E(name)}</text>')
        out.append(f'<line class="rng" x1="{xs(lo):.1f}" x2="{xs(hi):.1f}" y1="{y + 11}" y2="{y + 11}"/>')
        out.append(f'<rect class="bar{" win" if r["id"].startswith("R6") else ""}" x="{PAD_L}" y="{y + 3}" width="{max(xs(v) - PAD_L, 1.5):.1f}" height="16"><title>{E(nm)}: {usd(v)} planned; likely range of the whole run, retries included: USD {lo:g} to {hi:g}</title></rect>')
        out.append(f'<text class="val" x="{max(xs(hi), xs(v)) + 8:.1f}" y="{y + 16}">{v:.2f}</text>')
        ex = extras(m)
        if ex:
            out.append(f'<text class="ex" x="{PAD_L}" y="{y + 34}">{E(ex)}</text>')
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
        tags.append('<span class="tag">only if needed</span>')
    for qq in (it.get("needs_question_for") or {}):
        assert qq in QNUM, (iid, qq)
        tags.append(f'<a class="tag yes" href="#q-{QNUM[qq]}" title="Question {QNUM[qq]}: {E(QTOPIC[qq])}">one step only with your yes (question {QNUM[qq]})</a>')
    if it.get("cut_rank") and not it.get("optional"):
        tags.append('<a class="tag cut" href="#short">cut first if money runs short</a>')
    plat = str(it.get("platform", "")).replace(",", " +")
    cost = float(it.get("cost_usd", 0) or 0)
    body = ""
    if how:
        body += f'<p><b>How:</b> {E(how)}</p>'
    if pas:
        body += f'<p><b>Passes when:</b> {E(pas)}</p>'
    return (f'<li class="it"><div class="ith"><span class="itt">{E(title)}</span>'
            f'<span class="itm">{E(plat)} · {"no model money" if cost == 0 else usd(cost)}</span></div>'
            f'<div class="itg">{"".join(tags)}</div>{body}</li>')


def runs_detail():
    out = []
    for r in runs:
        ids = [i for i in r.get("item_ids", []) if i in by_id]
        must = sum(1 for i in ids if i in never_ids)
        out.append(f'<details class="run" id="run-{E(r["id"])}"><summary><span class="rid">{E(r["id"])}</span>'
                   f'<span class="rname">{E(RN.get(r["id"]) or plain(r["name"]))}</span>'
                   f'<span class="rmeta">{usd(RM[r["id"]]["planned"])} planned · {float(r.get("hours", 0)):g} h · {len(ids)} checks, {must} must-run'
                   + (f'<span class="rx">{E(extras(RM[r["id"]]))}</span>' if extras(RM[r["id"]]) else "") + '</span></summary>'
                   f'<p class="rplain">{E(pr.get("plain", {}).get(r["id"]) or plain(r.get("plain", "")))}</p><ol class="its">')
        out.extend(item_line(i) for i in ids)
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
        out.append(f'<li id="q-{n}">{topic}<p class="qq">{E(plain(q.get("question")))}</p>{lst}'
                   f'<p class="qw">{E(plain(q.get("why", "")))}</p>'
                   f'<p class="qd"><b>If you don\'t answer:</b> {default}</p></li>')
    out.append("</ol>")
    return "".join(out)


def short_html():
    """page[2]: the cut order in plain words, each step with its estimate."""
    if not CUT:
        return "<p>(The cut order is not ready yet.)</p>"
    rows = []
    planned_cut = 0.0
    for e in CUT:
        ids = e.get("items") or []
        cost = round(sum(float(by_id[x].get("cost_usd", 0) or 0) for x in ids), 2)
        opt = round(sum(float(by_id[x].get("cost_usd", 0) or 0) for x in ids if by_id[x].get("optional")), 2)
        planned_cut += sum(float(by_id[x].get("cost_usd", 0) or 0) for x in ids if bucket(by_id[x]) == "planned")
        money = ""
        if ids:
            money = f"about {usd(cost)}"
            if opt and abs(opt - cost) < 0.005:
                money += ", optional, not in the planned total"
            elif opt:
                money += f", of which {usd(opt)} is optional"
        rows.append(f'<li><span class="ct">{E(e["what"])}</span>' + (f'<span class="cm">{money}</span>' if money else "") + "</li>")
    qn = f" (question {QNUM['Q10']})" if "Q10" in QNUM else ""
    intro = (f"<p>If money or time runs short, I drop checks in this order, first to last. A must-run check is never "
             f"dropped. This is also what a no to the time question{qn} drops. Dropping all of them saves about "
             f"{usd(planned_cut)} of the {usd(planned)} planned (the optional ones are not in the planned figure).</p>")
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
        if excluded:
            name = re.sub(r"\(not recommended\)", "", name).strip() + " — excluded"
        pw = pr.get("windows", {}).get(o.get("id"), {})
        out.append(f'<div class="{cls}"><h3>Route {E(o.get("id"))}: {E(name)}</h3>'
                   f'<p>{E(pw.get("feasibility") or plain(o.get("feasibility")))}</p>')
        if excluded:
            out.append("<p><b>Why not:</b> it would put your Claude key and the test token into the public repository's settings and logs, which the rules for this project forbid.</p></div>")
            continue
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
if nc_needed:
    k = len(nc_needed)
    nc_sentence = (f" {NUMW.get(k, str(k))} of them {'runs' if k == 1 else 'run'} only if an earlier run did not "
                   f"already show the result or find a simpler way; {'it is' if k == 1 else 'they are'} tagged "
                   f"'only if needed', and {usd(nc_needed_usd)} of that figure is for {'it' if k == 1 else 'them'}.")
else:
    nc_sentence = ""
yes_opt_ids = [i["id"] for i in items if i.get("optional") and yes_q(i)]
assert abs(sum(float(by_id[i].get("cost_usd", 0) or 0) for i in yes_opt_ids) - opt_yes) < 0.005, ("optional with a yes", yes_opt_ids)
yes_opt_titles = [re.sub(r"\s*\((?:optional|only with your yes)\)$", "", lines.get(i, {}).get("title") or plain(by_id[i].get("feature")))
                  for i in yes_opt_ids]
# inside the sentence, later titles start in lower case (not a word in capitals, such as 'PC')
yes_opt_titles = [t if k == 0 or t[1:2].isupper() else t[:1].lower() + t[1:] for k, t in enumerate(yes_opt_titles)]
optional_line = f"Optional checks add about {usd(optional)} if money allows"
if yes_opt_ids:
    optional_line += (f", plus about {usd(opt_yes)} for the checks that run only with your yes ("
                      + "; ".join(yes_opt_titles) + ")")
optional_line += "."
owner_minutes = plain(T.get("owner_minutes", ""))
calendar = pr.get("calendar") or plain(rev.get("calendar") or T.get("calendar", ""))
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
.lede{font-size:19px;max-width:62ch;margin:12px 0 0}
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
.money .seg.allow{fill:var(--amb)}.money .seg.res{fill:var(--gry)}
.money .segl{font-size:12px;fill:#fff;font-weight:600}.money .segl.dark{fill:#111}
.money line.cap{stroke:var(--org);stroke-width:2.5}.money line.outer{stroke:var(--ink);stroke-width:1.5;stroke-dasharray:4 3}
.money .mark{font-size:13px;font-weight:600}.money .mark.cap{fill:var(--org)}
.money .tick,.runs .colh,.runs .cnt{font-size:12px;fill:var(--mute)}
.runs .rn{font-size:13.5px}.runs .bar{fill:var(--blue)}.runs .bar.win{fill:var(--org)}
.runs .rng{stroke:var(--ink);stroke-width:1.5;opacity:.55}
.runs .val{font-size:13px;font-weight:600}.runs .hrs{font-size:13px;font-weight:600}.runs .ex{font-size:12px;fill:var(--mute)}
.cap2{font-size:13px;color:var(--mute);margin:6px 0 0}
p{margin:8px 0}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:28px}
.box{background:var(--tint);border:1px solid var(--rule);border-radius:6px;padding:14px 16px}
.qs{padding-left:22px}.qs li{margin:0 0 16px}
.qq{font-weight:600;margin:0}.qt{display:block;font-size:13px;color:var(--blue);font-weight:600;margin-bottom:2px}.ql{margin:6px 0;padding-left:20px;column-gap:28px}.ql.two{columns:2}.ql li{margin:0 0 3px;break-inside:avoid}.qw{color:var(--mute);margin:4px 0}.qd{margin:4px 0}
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
details.run>summary{cursor:pointer;display:grid;grid-template-columns:4.4em minmax(0,1fr) auto;gap:10px;align-items:baseline;list-style:none}
details.run>summary::-webkit-details-marker{display:none}
.rid::before{content:"\25B8  ";color:var(--mute)}details[open] .rid::before{content:"\25BE  "}
.rid{font-weight:600;color:var(--blue)}.rname{font-weight:600}.rmeta{color:var(--mute);font-size:14px;text-align:right}.rx{display:block;font-size:13px}
.cut{padding-left:22px}.cut li{margin:0 0 8px}.ct{font-weight:600}.cm{display:block;color:var(--mute);font-size:14px}
.rplain{max-width:70ch;color:var(--mute)}
.its{list-style:none;padding:0;margin:8px 0 0}
.it{padding:10px 0 10px 14px;border-left:3px solid var(--rule);margin:0 0 8px}
.ith{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
.itt{font-weight:600}.itm{color:var(--mute);font-size:13px;white-space:nowrap}
.itg{margin:4px 0 2px}.it p{margin:4px 0;font-size:15px}
.route{border:1px solid var(--rule);border-radius:6px;padding:14px 16px;margin:0 0 14px}
.route.ex{opacity:.72;border-style:dashed}
.route h3{margin:0 0 6px}
.route details summary{cursor:pointer;font-weight:600}
.rule-big{font:600 22px/1.3 "Source Serif 4",Georgia,serif;margin:4px 0 10px;max-width:40ch}
@media (max-width:760px){.ql.two{columns:1}.figs{grid-template-columns:repeat(2,minmax(0,1fr))}.fig:nth-child(odd){padding-left:0;border-left:0}.fig{border-bottom:1px solid var(--rule)}
.two,.abars{grid-template-columns:minmax(0,1fr)}h1{font-size:34px}td:first-child{width:auto}
details.run>summary{grid-template-columns:4.2em minmax(0,1fr)}.rmeta{grid-column:2;text-align:left}}
"""

page = f"""<title>Step 4 test plan</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600&family=Source+Serif+4:opsz,wght@8..60,600&display=swap" rel="stylesheet">
<style>{css}</style>
<div class="wrap">
<h1>Step 4: what I will test, and how</h1>
<p class="lede">I will use the installed app with the real Claude model, the way a person would, on Linux here and on your Windows PC. Every check has a pass mark written down before any money is spent. Nothing is spent until you have read this.</p>
<p class="stamp">Plan of {E(stamp)} · {n_items} checks in {n_runs} runs</p>
<div class="figs">
<div class="fig"><b>{usd(planned)}</b><span>planned for the runs (estimate)</span></div>
<div class="fig"><b>{usd(bar_end)}</b><span>with allowances and USD {reserve:.0f} reserve (estimate)</span></div>
<div class="fig warn"><b>USD {cap:.0f}</b><span>everything pauses and I ask you</span></div>
<div class="fig"><b>{n_items}</b><span>checks: {len(never_ids)} must run, {n_draft} with a draft method</span></div>
<div class="fig"><b>{hours_total:g} h</b><span>of session time: {hours_runs:g} h of runs plus {fix_hours:g} h of fixes first</span></div>
</div>
<div class="pic svgw">{money_svg()}</div>
<div class="legend"><span><i style="background:var(--blue)"></i>planned runs ({usd(planned)})</span><span><i style="background:var(--amb)"></i>allowances for retries and checks needed only if something fails{", and for checks that run only with your yes" if yes_planned_usd else ""} ({usd(allow)})</span><span><i style="background:var(--gry)"></i>reserve for re-runs after fixes (USD {reserve:.0f})</span></div>
<div class="pic svgw">{runs_svg()}</div>
<p class="cap2">Blue: Linux runs. Orange: the Windows run on your PC. Dollar figures are estimates from earlier measured runs; only the spend ledgers count once step 4 starts. Nothing has been spent on step 4 yet.</p>

<h2 id="need">What I need from you</h2>
<p>Each question has a default. If you don't answer it, I go ahead with the default.</p>
{questions()}

<h2 id="fixes">Fixes before step 4</h2>
<p>Step 4's runs would hit three faults. They need no answer from you: your 9 Dec rule fixes anything that stops a person or misleads them. Each is fixed the usual way before the runs that meet it: a failing test first, an independent review, every test suite, then GitHub's checks. Runs that don't meet them start on today's build meanwhile.</p>
{fixes_html()}

<h2 id="coverage">What gets tested, area by area</h2>
<p>One row for each thing a person does in the app. Each bar shows an area's rows by status; the number counts only the rows step 4 tests (Tested, or Tested with a draft method).</p>
<div class="legend"><span><i class="st-t"></i>Tested</span><span><i class="st-d"></i>Tested, method still a draft</span><span><i class="st-c"></i>Planned, cut first if money runs short</span><span><i class="st-o"></i>Optional, only if money allows</span><span><i class="st-y"></i>Only with your yes (question N under 'What I need from you')</span><span><i class="st-n"></i>Not in step 4 (the row says why)</span></div>
{area_bars() if cov_rows else "<p>(The coverage table is not ready yet.)</p>"}
{coverage_tables()}

<h2 id="runs">The runs, in order</h2>
<p>Open a run to see each check, how it is done and what must be seen for it to pass. A run's figure is what its planned checks cost; retries, checks needed only if something fails, checks that need your yes and optional checks are listed after it.</p>
{runs_detail()}
<h3>Calendar</h3><p>{E(calendar)}</p>

<h2 id="must">Checks that are never cut</h2>
<p>These checks are never cut for time or money: the two money stops, the calibration you asked for, the real model reading the sandbox's read-only rule, and the re-checks of findings that misled. {("Together they are planned at " + usd(never_usd) + " (estimate).") if never_usd else ""}{E(nc_sentence)}</p>
<ol class="its">{never_list}</ol>

<h2 id="short">If money or time runs short</h2>
{short_html()}

<h2 id="money">The money rule</h2>
<div class="two"><div>
<p class="rule-big">At USD {cap:.0f} of step 4 spend, every paid run pauses and I ask you. Nothing goes past USD {outer:.2f}.</p>
<p>USD {outer:.2f} is what is left of the USD 100 you set aside for real-model checks. USD 5.20 of it was spent before step 4.</p>
</div><div class="box">
<p>Every figure comes from the spend ledgers (the app's own ledger and the test benches' ledgers), never from an estimate.</p>
<p>An activity stops at 1.5 times its estimate. From USD 70, only must-run checks and re-checks after fixes start.</p>
<p>{E(optional_line)}</p>
</div></div>

<h2 id="windows">Windows</h2>
<p>Nothing on your PC is connected to this session yet. Each change on your PC needs your yes before it is made, and each has an undo.</p>
{windows_html()}
</div>
"""

with open(OUT, "w") as f:
    f.write(page)
print(f"wrote {OUT}: {len(page)} bytes, {n_items} items, {len(cov_rows)} coverage rows, {len(lines)} plain lines, {len(fixes)} fixes; "
      f"planned {planned:.2f} = run segments, bar ends at {bar_end:.2f}; text swaps {SUB_COUNT}")
