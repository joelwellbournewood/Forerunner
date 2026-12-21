#!/usr/bin/env python3
"""Page stage of check 8 (check7-findings.json page[0]-[21], the parts that live in gen_page.py).

Reads check8/backup/gen_page.py, applies the edits below (each asserts that its old text occurs exactly once),
and writes the live gen_page.py. Re-runnable: every run starts from the backup copy.
Run: python3 -I check8/fix8_page.py
"""
import hashlib
import os

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(P, "check8", "backup", "gen_page.py")
DST = os.path.join(P, "gen_page.py")
BACKUP_SHA = "4fc6974edd81a559ca2ae3ded9aeb7e314c644c3d45e4587e6ceb67f2bcb59e4"

with open(SRC, "rb") as f:
    raw = f.read()
assert hashlib.sha256(raw).hexdigest() == BACKUP_SHA, "backup gen_page.py is not the copy this script was written for"
src = raw.decode()
applied = []


def rep(tag, old, new):
    global src
    n = src.count(old)
    assert n == 1, (tag, n, old[:120])
    src = src.replace(old, new, 1)
    applied.append(tag)


# ---------------------------------------------------------------------------------------------------------------
# page[16]: exact owner phrases rewritten on every rendered string (E is applied to every JSON value)
rep("E with text substitutions",
    'E = lambda s: html.escape(str(s if s is not None else ""), quote=True)\n',
    '''# page[16]: these exact phrases are rewritten in every rendered string, nothing else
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


''')

# ---------------------------------------------------------------------------------------------------------------
# page[3]: hours as 42.75 + 14.5 = 57.25, from the plan's totals
rep("hours from totals",
    'hours = float(T.get("hours_runs", T.get("hours", 0)) or 0)\n',
    'hours_runs = float(T["hours_runs"])\nhours_total = float(T["hours"])\n')

# page[0], page[1], page[5]-[8], page[21]: one money figure per run, question numbers, checks on the plan's sums
rep("money buckets and assertions",
    'fix_hours = float(T.get("hours_fixes") or sum(float(f.get("hours", 0) or 0) for f in fixes))\n',
    '''fix_hours = float(T.get("hours_fixes") or sum(float(f.get("hours", 0) or 0) for f in fixes))
assert abs(hours_runs + fix_hours - hours_total) < 0.005, ("hours", hours_runs, fix_hours, hours_total)
if fixes and all(f.get("hours") is not None for f in fixes):
    assert abs(sum(float(f["hours"]) for f in fixes) - fix_hours) < 0.005, "the fixes' hours differ from totals.hours_fixes"
if plan.get("draft_items") is not None:
    assert len(plan["draft_items"]) == n_draft, ("draft_items", len(plan["draft_items"]), n_draft)

# Questions are shown as a numbered list under 'What I need from you'; 'question N' on the page is that number.
QLIST = pq or plan.get("questions", [])
QNUM = {q["id"]: k + 1 for k, q in enumerate(QLIST)}
QTOPIC = {q["id"]: q.get("topic") or "" for q in QLIST}
YES_RE = re.compile(r"^only if (Q\\d+) is yes$")


def yes_q(it):
    """The owner question an item needs as a whole ('only if Qn is yes'), else None."""
    c = str(it.get("conditional") or "").strip()
    m = YES_RE.match(c)
    if m:
        assert m.group(1) in QNUM, (it["id"], m.group(1))
        return m.group(1)
    assert not re.search(r"\\bQ\\d+\\b", c), ("question named in an unknown form", it["id"], c)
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
''')

# ---------------------------------------------------------------------------------------------------------------
# page[0] + page[12]: the money bar's run segments are each run's planned checks only; plain run names in hover texts
rep("money bar run segments",
    '''    for k, r in enumerate(runs):
        v = float(r.get("items_planned_usd", r.get("usd", 0)) or 0)
        if v <= 0:
            continue
        out.append(f'<rect class="seg {shades[k % 2]}" x="{x(acc):.1f}" y="{y0}" width="{max(x(acc + v) - x(acc) - 1, 0.5):.1f}" height="{bh}"><title>{E(r["name"])}: {usd(v)}</title></rect>')
''',
    '''    for k, r in enumerate(runs):
        v = RM[r["id"]]["planned"]
        if v <= 0:
            continue
        out.append(f'<rect class="seg {shades[k % 2]}" x="{x(acc):.1f}" y="{y0}" width="{max(x(acc + v) - x(acc) - 1, 0.5):.1f}" height="{bh}"><title>{E(RN[r["id"]])}: {usd(v)} planned</title></rect>')
''')

rep("money bar allowances and end",
    '''    for cls, v, name in (("allow", cond + retry, "allowances"), ("res", reserve, "reserve")):
        if v > 0:
            out.append(f'<rect class="seg {cls}" x="{x(acc):.1f}" y="{y0}" width="{x(acc + v) - x(acc) - 1:.1f}" height="{bh}"><title>{name}: {usd(v)}</title></rect>')
''',
    '''    assert abs(acc - planned) < 0.005, ("money bar run segments", acc, planned)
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
''')

rep("money bar end assertion",
    '''            acc += v
    for v, label, cls in ((cap,''',
    '''            acc += v
    assert abs(acc - float(T["planned_plus_reserve_usd"])) < 0.005, ("money bar end", acc, T["planned_plus_reserve_usd"])
    for v, label, cls in ((cap,''')

# ---------------------------------------------------------------------------------------------------------------
# page[1] + page[12]: runs chart shows the same planned figure as the money bar and the run header
rep("runs chart",
    '''def runs_svg():
    row = 34
    H = row * len(runs) + 40
    rmax = max(12.0, max(float(str(r.get("usd_range", "0-0")).split("-")[-1] or 0) for r in runs))
    xs = lambda v: PAD_L + (W - PAD_L - 300) * v / rmax
    out = [f'<svg class="runs" viewBox="0 0 {W} {H}" role="img" aria-label="Each run: planned dollars with its likely range, and hours">']
    out.append(f'<text class="colh" x="{PAD_L}" y="14">Planned dollars (line: likely range)</text>')
    out.append(f'<text class="colh" x="{W - 8}" y="14" text-anchor="end">hours</text>')
    for k, r in enumerate(runs):
        y = 30 + k * row
        v = float(r.get("usd", 0) or 0)
        lo, _, hi = str(r.get("usd_range", f"{v}-{v}")).partition("-")
        try:
            lo, hi = float(lo), float(hi or lo)
        except ValueError:
            lo = hi = v
        must = sum(1 for i in r.get("item_ids", []) if i in never_ids)
        short = re.split(r"[:(]", RN.get(r["id"]) or plain(r["name"]))[0].strip()
        name = f'{r["id"]}  {short}'
        if len(name) > 36:
            name = name[:35] + "…"
        out.append(f'<text class="rn" x="0" y="{y + 15}">{E(name)}</text>')
        out.append(f'<line class="rng" x1="{xs(lo):.1f}" x2="{xs(hi):.1f}" y1="{y + 11}" y2="{y + 11}"/>')
        out.append(f'<rect class="bar{" win" if r["id"].startswith("R6") else ""}" x="{PAD_L}" y="{y + 3}" width="{max(xs(v) - PAD_L, 1.5):.1f}" height="16"><title>{E(r["name"])}: {usd(v)} ({E(r.get("usd_range", ""))})</title></rect>')
        out.append(f'<text class="val" x="{max(xs(hi), xs(v)) + 8:.1f}" y="{y + 16}">{v:.2f}</text>')
        n = len(r.get("item_ids", []))
        out.append(f'<text class="cnt" x="{W - 190:.1f}" y="{y + 16}">{n} checks · {must} must-run</text>')
        out.append(f'<text class="hrs" x="{W - 8}" y="{y + 16}" text-anchor="end">{float(r.get("hours", 0)):g}</text>')
    out.append("</svg>")
    return "".join(out)
''',
    '''def runs_svg():
    row = 46
    H = row * len(runs) + 34
    rmax = max(12.0, max(float(str(r.get("usd_range", "0-0")).split("-")[-1] or 0) for r in runs))
    xs = lambda v: PAD_L + (W - PAD_L - 300) * v / rmax
    out = [f'<svg class="runs" viewBox="0 0 {W} {H}" role="img" aria-label="Each run: its planned checks in dollars, the likely range of the whole run, and hours">']
    out.append(f'<text class="colh" x="{PAD_L}" y="14">Planned dollars (bar: the run\\'s planned checks; line: likely range of the whole run, retries included)</text>')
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
''')

# ---------------------------------------------------------------------------------------------------------------
# page[5]-[8]: the six coverage statuses
rep("six statuses",
    '''STATUS_ORDER = ["tested", "tested (draft method)", "tested only if money allows", "not tested in step 4"]
STATUS_CLS = {"tested": "st-t", "tested (draft method)": "st-d", "tested only if money allows": "st-m", "not tested in step 4": "st-n"}
STATUS_WORD = {"tested": "Tested", "tested (draft method)": "Tested, method still a draft", "tested only if money allows": "Only if money allows", "not tested in step 4": "Not in step 4"}
''',
    '''STATUS_ORDER = ["tested", "tested (draft method)", "planned, cut first if money runs short",
                "optional, only if money allows", "only with your yes", "not tested in step 4"]
STATUS_CLS = {"tested": "st-t", "tested (draft method)": "st-d", "planned, cut first if money runs short": "st-c",
              "optional, only if money allows": "st-o", "only with your yes": "st-y", "not tested in step 4": "st-n"}
STATUS_WORD = {"tested": "Tested", "tested (draft method)": "Tested, method still a draft",
               "planned, cut first if money runs short": "Planned, cut first if money runs short",
               "optional, only if money allows": "Optional, only if money allows",
               "only with your yes": "Only with your yes", "not tested in step 4": "Not in step 4"}
''')

rep("coverage rows checked",
    '''areas = []
for row in cov_rows:
''',
    '''for row in cov_rows:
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
''')


rep("status chip",
    '''            out.append(f'<tr><td>{E(r.get("feature"))}</td><td><span class="chip {STATUS_CLS.get(st, "")}">{E(STATUS_WORD.get(st, st))}</span>{must}</td><td>{E(text)}</td><td class="plat">{E(r.get("platforms", ""))}</td></tr>')
''',
    '''            out.append(f'<tr><td>{E(r.get("feature"))}</td><td>{status_chip(r)}{must}</td><td>{E(text)}</td><td class="plat">{E(r.get("platforms", ""))}</td></tr>')
''')

rep("status chip function",
    '''def coverage_tables():
''',
    '''def status_chip(r):
    st = r["status"]
    cls = STATUS_CLS[st]
    if st == "only with your yes":
        n = QNUM[r["question"]]
        return (f'<a class="chip {cls}" href="#q-{n}" title="Question {n}: {E(QTOPIC[r["question"]])}">'
                f'{E(STATUS_WORD[st])} (question {n})</a>')
    return f'<span class="chip {cls}">{E(STATUS_WORD[st])}</span>'


def coverage_tables():
''')

# ---------------------------------------------------------------------------------------------------------------
# page[5]-[8]: item tags in the runs section
rep("item tags",
    '''    if it.get("optional"):
        tags.append('<span class="tag">optional</span>')
    if it.get("conditional"):
        tags.append('<span class="tag">only if needed</span>')
''',
    '''    if it.get("optional"):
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
''')

# page[1]: run headers show the same planned figure, extras on their own
rep("run header figure",
    '''                   f'<span class="rmeta">{usd(r.get("usd", 0))} · {float(r.get("hours", 0)):g} h · {len(ids)} checks, {must} must-run</span></summary>'
''',
    '''                   f'<span class="rmeta">{usd(RM[r["id"]]["planned"])} planned · {float(r.get("hours", 0)):g} h · {len(ids)} checks, {must} must-run'
                   + (f'<span class="rx">{E(extras(RM[r["id"]]))}</span>' if extras(RM[r["id"]]) else "") + '</span></summary>'
''')

# ---------------------------------------------------------------------------------------------------------------
# page[2], page[13]: questions get anchors; short lists in one column; the Time question links the cut order
rep("questions",
    '''def questions():
    out = ['<ol class="qs">']
    for q in (pq or plan.get("questions", [])):
        topic = f'<span class="qt">{E(q["topic"])}</span>' if q.get("topic") else ""
        lst = "".join(f"<li>{E(x)}</li>" for x in q.get("list", []))
        lst = f'<ul class="ql">{lst}</ul>' if lst else ""
        out.append(f'<li>{topic}<p class="qq">{E(plain(q.get("question")))}</p>{lst}'
                   f'<p class="qw">{E(plain(q.get("why", "")))}</p>'
                   f'<p class="qd"><b>If you don\\'t answer:</b> {E(plain(q.get("default", "")))}</p></li>')
    out.append("</ol>")
    return "".join(out)
''',
    '''def questions():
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
                   f'<p class="qd"><b>If you don\\'t answer:</b> {default}</p></li>')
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
''')

# ---------------------------------------------------------------------------------------------------------------
# page[4], page[17]: the money rule's optional line; the never-cut section's sentence
rep("never-cut and optional figures",
    '''never_list = "".join(item_line(i) for i in never_ids if i in by_id)
''',
    '''never_list = "".join(item_line(i) for i in never_ids if i in by_id)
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
yes_opt_titles = [re.sub(r"\\s*\\((?:optional|only with your yes)\\)$", "", lines.get(i, {}).get("title") or plain(by_id[i].get("feature")))
                  for i in yes_opt_ids]
# inside the sentence, later titles start in lower case (not a word in capitals, such as 'PC')
yes_opt_titles = [t if k == 0 or t[1:2].isupper() else t[:1].lower() + t[1:] for k, t in enumerate(yes_opt_titles)]
optional_line = f"Optional checks add about {usd(optional)} if money allows"
if yes_opt_ids:
    optional_line += (f", plus about {usd(opt_yes)} for the checks that run only with your yes ("
                      + "; ".join(yes_opt_titles) + ")")
optional_line += "."
''')

# ---------------------------------------------------------------------------------------------------------------
# CSS: one more colour token (violet: 'only with your yes'), six status classes, tags, the extras line, cut list
rep("css tokens light",
    ":root{--bg:#fff;--ink:#15171c;--mute:#5b6270;--rule:#dfe2e7;--blue:#1d4fa3;--blue2:#6f8fc7;--org:#c2410c;--grn:#15803d;--amb:#b7791f;--gry:#9aa1ad;--tint:#f4f6f9}",
    ":root{--bg:#fff;--ink:#15171c;--mute:#5b6270;--rule:#dfe2e7;--blue:#1d4fa3;--blue2:#6f8fc7;--org:#c2410c;--grn:#15803d;--amb:#b7791f;--gry:#9aa1ad;--vio:#6b46c1;--tint:#f4f6f9}")
rep("css tokens dark (media)",
    '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#101318;--ink:#e9ebef;--mute:#a3aab6;--rule:#2b313b;--blue:#7aa2ec;--blue2:#4a6aa6;--org:#f08a4b;--grn:#4fc27a;--amb:#e0a84a;--gry:#6b7380;--tint:#181c23}}',
    '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#101318;--ink:#e9ebef;--mute:#a3aab6;--rule:#2b313b;--blue:#7aa2ec;--blue2:#4a6aa6;--org:#f08a4b;--grn:#4fc27a;--amb:#e0a84a;--gry:#6b7380;--vio:#b49cf5;--tint:#181c23}}')
rep("css tokens dark (attribute)",
    ':root[data-theme="dark"]{--bg:#101318;--ink:#e9ebef;--mute:#a3aab6;--rule:#2b313b;--blue:#7aa2ec;--blue2:#4a6aa6;--org:#f08a4b;--grn:#4fc27a;--amb:#e0a84a;--gry:#6b7380;--tint:#181c23}',
    ':root[data-theme="dark"]{--bg:#101318;--ink:#e9ebef;--mute:#a3aab6;--rule:#2b313b;--blue:#7aa2ec;--blue2:#4a6aa6;--org:#f08a4b;--grn:#4fc27a;--amb:#e0a84a;--gry:#6b7380;--vio:#b49cf5;--tint:#181c23}')
rep("css runs extras line",
    ".runs .val{font-size:13px;font-weight:600}.runs .hrs{font-size:13px;font-weight:600}",
    ".runs .val{font-size:13px;font-weight:600}.runs .hrs{font-size:13px;font-weight:600}.runs .ex{font-size:12px;fill:var(--mute)}")
rep("css question lists",
    ".ql{margin:6px 0;padding-left:20px;columns:2;column-gap:28px}",
    ".ql{margin:6px 0;padding-left:20px;column-gap:28px}.ql.two{columns:2}")
rep("css status colours",
    ".st-t{background:var(--grn)}.st-d{background:color-mix(in srgb,var(--grn) 55%,var(--bg))}.st-m{background:var(--amb)}.st-n{background:var(--gry)}",
    ".st-t{background:var(--grn)}.st-d{background:color-mix(in srgb,var(--grn) 55%,var(--bg))}.st-c{background:var(--amb)}"
    ".st-o{background:color-mix(in srgb,var(--amb) 45%,var(--bg))}.st-y{background:var(--vio)}.st-n{background:var(--gry)}")
rep("css chip",
    ".chip{display:inline-block;font-size:12px;padding:1px 7px;border-radius:3px;color:#fff;white-space:nowrap}\n"
    ".chip.st-d{color:var(--ink)}.chip.st-m{color:#111}.chip.st-n{color:#111}",
    ".chip{display:inline-block;font-size:12px;line-height:1.4;padding:1px 7px;border-radius:3px;color:#fff;text-decoration:none}\n"
    ".chip.st-d{color:var(--ink)}.chip.st-c{color:#111}.chip.st-o{color:var(--ink)}.chip.st-y{color:var(--bg)}.chip.st-n{color:#111}")
rep("css tags",
    ".tag{display:inline-block;font-size:12px;color:var(--mute);border:1px solid var(--rule);border-radius:3px;padding:0 6px;margin-right:6px}",
    ".tag{display:inline-block;font-size:12px;color:var(--mute);border:1px solid var(--rule);border-radius:3px;padding:0 6px;margin-right:6px}\n"
    ".tag.yes{color:var(--vio);border-color:var(--vio);text-decoration:none}.tag.cut{color:var(--ink);border-color:var(--amb);text-decoration:none}")
rep("css run header extras",
    ".rid{font-weight:600;color:var(--blue)}.rname{font-weight:600}.rmeta{color:var(--mute);font-size:14px;text-align:right}",
    ".rid{font-weight:600;color:var(--blue)}.rname{font-weight:600}.rmeta{color:var(--mute);font-size:14px;text-align:right}.rx{display:block;font-size:13px}\n"
    ".cut{padding-left:22px}.cut li{margin:0 0 8px}.ct{font-weight:600}.cm{display:block;color:var(--mute);font-size:14px}")
rep("css phone question lists",
    "@media (max-width:760px){.ql{columns:1}",
    "@media (max-width:760px){.ql.two{columns:1}")

# ---------------------------------------------------------------------------------------------------------------
# page[16] stamp; page[0] and page[3] header figures; legend; page[5]-[8] coverage legend
rep("stamp",
    '<p class="stamp">Plan of {E(stamp)} · {n_items} checks in {n_runs} runs · built from {E(plan_name)}</p>',
    '<p class="stamp">Plan of {E(stamp)} · {n_items} checks in {n_runs} runs</p>')
rep("header total",
    '<div class="fig"><b>{usd(planned + cond + retry + reserve)}</b><span>with allowances and USD {reserve:.0f} reserve (estimate)</span></div>',
    '<div class="fig"><b>{usd(bar_end)}</b><span>with allowances and USD {reserve:.0f} reserve (estimate)</span></div>')
rep("header hours",
    '<div class="fig"><b>{hours:g} h</b><span>of session time, plus about {fix_hours:g} h for the fixes first</span></div>',
    '<div class="fig"><b>{hours_total:g} h</b><span>of session time: {hours_runs:g} h of runs plus {fix_hours:g} h of fixes first</span></div>')
rep("money legend",
    '<div class="legend"><span><i style="background:var(--blue)"></i>planned runs</span><span><i style="background:var(--amb)"></i>allowances for retries and checks needed only if something fails (USD {cond + retry:.2f})</span><span><i style="background:var(--gry)"></i>reserve for re-runs after fixes (USD {reserve:.0f})</span></div>',
    '<div class="legend"><span><i style="background:var(--blue)"></i>planned runs ({usd(planned)})</span><span><i style="background:var(--amb)"></i>allowances for retries and checks needed only if something fails{", and for checks that run only with your yes" if yes_planned_usd else ""} ({usd(allow)})</span><span><i style="background:var(--gry)"></i>reserve for re-runs after fixes (USD {reserve:.0f})</span></div>')
rep("coverage intro and legend",
    '''<p>One row for each thing a person does in the app. Bars show how many of an area's rows step 4 tests.</p>
<div class="legend"><span><i class="st-t"></i>Tested</span><span><i class="st-d"></i>Tested, method still a draft</span><span><i class="st-m"></i>Only if money allows</span><span><i class="st-n"></i>Not in step 4 (the row says why)</span></div>''',
    '''<p>One row for each thing a person does in the app. Each bar shows an area's rows by status; the number counts only the rows step 4 tests (Tested, or Tested with a draft method).</p>
<div class="legend"><span><i class="st-t"></i>Tested</span><span><i class="st-d"></i>Tested, method still a draft</span><span><i class="st-c"></i>Planned, cut first if money runs short</span><span><i class="st-o"></i>Optional, only if money allows</span><span><i class="st-y"></i>Only with your yes (question N under 'What I need from you')</span><span><i class="st-n"></i>Not in step 4 (the row says why)</span></div>''')
rep("runs intro",
    "<p>Open a run to see each check, how it is done and what must be seen for it to pass.</p>",
    "<p>Open a run to see each check, how it is done and what must be seen for it to pass. A run's figure is what its planned checks cost; retries, checks needed only if something fails, checks that need your yes and optional checks are listed after it.</p>")

# page[17], page[2], page[4]: never-cut heading and sentence, the cut-order section, the optional line
rep("never-cut section and cut order",
    '''<h2 id="must">Checks that always run</h2>
<p>These checks are never cut for time or money: the two money stops, the calibration you asked for, the real model reading the sandbox's read-only rule, and the re-checks of findings that misled. {("Together they are planned at " + usd(never_usd) + " (estimate).") if never_usd else ""}</p>
<ol class="its">{never_list}</ol>
''',
    '''<h2 id="must">Checks that are never cut</h2>
<p>These checks are never cut for time or money: the two money stops, the calibration you asked for, the real model reading the sandbox's read-only rule, and the re-checks of findings that misled. {("Together they are planned at " + usd(never_usd) + " (estimate).") if never_usd else ""}{E(nc_sentence)}</p>
<ol class="its">{never_list}</ol>

<h2 id="short">If money or time runs short</h2>
{short_html()}
''')
rep("money rule optional line",
    "<p>Optional checks add about {usd(optional)} if money allows.</p>",
    "<p>{E(optional_line)}</p>")

# ---------------------------------------------------------------------------------------------------------------
rep("output line",
    'print(f"wrote {OUT}: {len(page)} bytes, {n_items} items, {len(cov_rows)} coverage rows, {len(lines)} plain lines, {len(fixes)} fixes")',
    'print(f"wrote {OUT}: {len(page)} bytes, {n_items} items, {len(cov_rows)} coverage rows, {len(lines)} plain lines, {len(fixes)} fixes; "\n'
    '      f"planned {planned:.2f} = run segments, bar ends at {bar_end:.2f}; text swaps {SUB_COUNT}")')

# the old per-run figure and the old status names must be gone from the result
for gone in ('r.get("usd", 0)', "tested only if money allows", "built from", "st-m", "Checks that always run"):
    assert gone not in src, gone
with open(DST, "w") as f:
    f.write(src)
print(f"wrote {DST}: {len(applied)} edits")
for a in applied:
    print(" -", a)
