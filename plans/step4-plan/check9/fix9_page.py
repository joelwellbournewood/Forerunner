#!/usr/bin/env python3
"""Page stage of check 9 (lead decisions D1-D14, the parts that live in gen_page.py).

Reads check9/backup/gen_page.py, applies the edits below (each asserts that its old text occurs exactly once),
and writes the live gen_page.py. Re-runnable: every run starts from the backup copy.
Run: python3 -I check9/fix9_page.py
"""
import hashlib
import os

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(P, "check9", "backup", "gen_page.py")
DST = os.path.join(P, "gen_page.py")
BACKUP_SHA = "b3ee13cac65db8f9b7aa3ec04f32440618ae3d63dd96acfafb364a11f8e3c29d"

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
# D11: one name, 'test kit', also in the fixes list (owner/plain-fixes.json line R0-10 still says 'harness';
# no stage of this round edits that file, so the page rewrites the two exact phrases and asserts each is met once)
rep("D11 test kit in the fixes list",
    '''        ("a connector (MCP server)", "a connector")]
SUB_COUNT = {old: 0 for old, _ in SUBS}
''',
    '''        ("a connector (MCP server)", "a connector"),
        # check 9, D11: one name, 'test kit', in the fixes list too
        ("The calibration test harness counts", "The calibration test kit counts"),
        ("The harness that calibrates", "The test kit that calibrates")]
SUB_ONCE = ("The calibration test harness counts", "The harness that calibrates")
SUB_COUNT = {old: 0 for old, _ in SUBS}
''')

# D12: runs numbered 1 to 11 in the order they run
rep("D12 run numbers",
    '''runs = sorted(plan["runs"], key=lambda r: r.get("order", 0))
''',
    '''runs = sorted(plan["runs"], key=lambda r: r.get("order", 0))
# check 9, D12: runs are numbered 1 to 11 in the order they run; the page shows 'Run N: plain name', never a run's code
NUM = {r["id"]: k + 1 for k, r in enumerate(runs)}
if pr.get("number") is not None:
    assert pr["number"] == NUM, ("owner/plain-runs.json numbers differ from the run order", pr["number"], NUM)


def run_label(rid):
    return f"Run {NUM[rid]}: {RN[rid]}"


''')

# D5, D10: yes-checks counted as if yes, in their own group; allowances = retries + only-if-needed checks
rep("D5 money groups",
    '''needed_usd, yes_planned_usd = run_sum("needed"), run_sum("yes_planned")
opt_yes = float(T.get("optional_conditional_usd", 0) or 0)
assert abs(run_sum("planned") - planned) < 0.005, ("runs' planned figures", run_sum("planned"), planned)
assert abs(needed_usd + yes_planned_usd - cond) < 0.005, ("checks in the allowances", needed_usd, yes_planned_usd, cond)
assert abs(run_sum("retry") - retry) < 0.005, ("retries", run_sum("retry"), retry)
assert abs(run_sum("optional") - optional) < 0.005, ("optional", run_sum("optional"), optional)
assert abs(run_sum("yes") - yes_planned_usd - opt_yes) < 0.005, ("optional with a yes", run_sum("yes"), opt_yes)
allow = round(retry + cond, 2)
bar_end = round(planned + allow + reserve, 2)
assert abs(bar_end - float(T["planned_plus_reserve_usd"])) < 0.005, ("money bar end", bar_end, T["planned_plus_reserve_usd"])
''',
    '''# check 9, D5: every check that runs only with your yes is counted in the total as if you say yes; none is optional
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
YES_TITLE = {i: re.sub(r"\\s*\\((?:optional|only with your yes)\\)$", "", lines.get(i, {}).get("title") or plain(by_id[i].get("feature")))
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
''')

rep("extras with long form",
    '''def extras(m):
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
''',
    '''def extras(m, long=False):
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
''')

# D3: the cut list agrees with the items' cut ranks and cut parts, and with the plan's savings
rep("D3 cut list assertions",
    '''        assert not by_id[x].get("never_cut"), ("a never-cut item is in the cut order", x)
''',
    '''        assert not by_id[x].get("never_cut"), ("a never-cut item is in the cut order", x)
# check 9, D3: every item with a cut rank is in the cut list at that rank, every cut part is named at its rank,
# and the owner's 'saves_usd' equals the plan's
assert {i["id"]: i["cut_rank"] for i in items if i.get("cut_rank")} == {x: e["rank"] for e in CUT for x in e.get("items") or []}, \\
    "cut ranks in the plan differ from the owner's cut list"
assert {i["id"]: i["cut_part"]["rank"] for i in items if i.get("cut_part")} == {x: e["rank"] for e in CUT for x in e.get("part_of") or []}, \\
    "cut parts in the plan differ from the owner's cut list"
PLAN_SAVES = {e["rank"]: e.get("saves_usd") for e in T.get("cut_order") or []}
for e in CUT:
    if e.get("saves_usd") is not None or PLAN_SAVES.get(e["rank"]) is not None:
        assert abs(float(e["saves_usd"]) - float(PLAN_SAVES[e["rank"]])) < 0.005, ("saves_usd", e["rank"])
''')

# D5, D10, D12: the money bar
rep("money bar",
    '''def money_svg():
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
''',
    '''def money_svg():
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
''')

# D10, D12: the runs chart
rep("runs chart",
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
''',
    '''def wrap_name(s, limit=28):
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
    out.append(f'<text class="colh" x="{RL}" y="14">Bar: the run\\'s planned checks, in dollars</text>')
    out.append(f'<text class="colh" x="{RL}" y="30">Line: likely range of the whole run, retries included, optional checks not</text>')
    out.append('<text class="colh" x="0" y="30">Run</text>')
    out.append(f'<text class="colh" x="{W - 8}" y="30" text-anchor="end">hours</text>')
    total = 0.0
    for k, r in enumerate(runs):
        y = top + k * row
''')
rep("runs chart labels and hover",
    '''        nm = RN[r["id"]]
        short = re.split(r"[:(]", nm)[0].strip()
        name = f'{r["id"]}  {short}'
        if len(name) > 36:
            name = name[:35] + "…"
        out.append(f'<text class="rn" x="0" y="{y + 15}">{E(name)}</text>')
        out.append(f'<line class="rng" x1="{xs(lo):.1f}" x2="{xs(hi):.1f}" y1="{y + 11}" y2="{y + 11}"/>')
        out.append(f'<rect class="bar{" win" if r["id"].startswith("R6") else ""}" x="{PAD_L}" y="{y + 3}" width="{max(xs(v) - PAD_L, 1.5):.1f}" height="16"><title>{E(nm)}: {usd(v)} planned; likely range of the whole run, retries included: USD {lo:g} to {hi:g}</title></rect>')
''',
    '''        nm = RN[r["id"]]
        out.append(f'<text class="rno" x="0" y="{y + 15}">{NUM[r["id"]]}</text>')
        tsp = "".join(('<tspan x="26">' if j == 0 else '<tspan x="26" dy="16">') + E(t) + "</tspan>"
                      for j, t in enumerate(wrap_name(nm)))
        out.append(f'<text class="rn" x="26" y="{y + 15}">{tsp}</text>')
        out.append(f'<line class="rng" x1="{xs(lo):.1f}" x2="{xs(hi):.1f}" y1="{y + 11}" y2="{y + 11}"/>')
        out.append(f'<rect class="bar{" win" if r["id"].startswith("R6") else ""}" x="{RL}" y="{y + 3}" width="{max(xs(v) - RL, 1.5):.1f}" height="16"><title>{E(run_label(r["id"]))}: {usd(v)} planned; likely range of the whole run, retries included, optional checks not: USD {lo:g} to {hi:g}</title></rect>')
''')
rep("runs chart extras column",
    '''            out.append(f'<text class="ex" x="{PAD_L}" y="{y + 34}">{E(ex)}</text>')
''',
    '''            out.append(f'<text class="ex" x="{RL}" y="{y + 34}">{E(ex)}</text>')
''')

# D3, D8, D12: item tags and the small grey ref
rep("D8 only-if-needed tag",
    '''        tags.append('<span class="tag">only if needed</span>')
''',
    '''        tags.append(f'<span class="tag" title="{E(NEEDED_WORDS.replace("checks that run", "runs"))}">only if needed</span>')
''')
rep("D3 cut tags",
    '''    if it.get("cut_rank") and not it.get("optional"):
        tags.append('<a class="tag cut" href="#short">cut first if money runs short</a>')
''',
    '''    if it.get("cut_rank") and not it.get("optional"):
        tags.append('<a class="tag cut" href="#short">cut first if money runs short</a>')
    elif it.get("cut_part"):  # check 9, D3: one step of this check is in the cut list; its other steps are not cut
        assert not it.get("optional") and not it.get("cut_rank"), iid
        tags.append(f'<a class="tag cut" href="#short" title="Cut first: {E(it["cut_part"]["part"])}">one step cut first if money runs short</a>')
''')
rep("D12 ref at the end of a check's line",
    '''            f'<span class="itm">{E(plat)} · {"no model money" if cost == 0 else usd(cost)}</span></div>'
''',
    '''            f'<span class="itm">{E(plat)} · {"no model money" if cost == 0 else usd(cost)}<span class="ref">ref {E(iid)}</span></span></div>'
''')

# D12: run headers 'Run N: plain name'; the header's figures per group
rep("D12 run headers",
    '''        out.append(f'<details class="run" id="run-{E(r["id"])}"><summary><span class="rid">{E(r["id"])}</span>'
                   f'<span class="rname">{E(RN.get(r["id"]) or plain(r["name"]))}</span>'
                   f'<span class="rmeta">{usd(RM[r["id"]]["planned"])} planned · {float(r.get("hours", 0)):g} h · {len(ids)} checks, {must} must-run'
                   + (f'<span class="rx">{E(extras(RM[r["id"]]))}</span>' if extras(RM[r["id"]]) else "") + '</span></summary>'
''',
    '''        ex = extras(RM[r["id"]], long=True)
        out.append(f'<details class="run" id="run-{E(r["id"])}"><summary>'
                   f'<span class="rname"><span class="rnum">Run {NUM[r["id"]]}:</span> {E(RN[r["id"]])}</span>'
                   f'<span class="rmeta">{usd(RM[r["id"]]["planned"])} planned · {float(r.get("hours", 0)):g} h · {len(ids)} checks, {must} must-run'
                   + (f'<span class="rx">{E(ex)}</span>' if ex else "") + '</span></summary>'
''')

# D9: question 'Changes on your PC' is asked again before the Windows set-up
rep("D9 Q9 default label",
    '''        out.append(f'<li id="q-{n}">{topic}<p class="qq">{E(plain(q.get("question")))}</p>{lst}'
                   f'<p class="qw">{E(plain(q.get("why", "")))}</p>'
                   f'<p class="qd"><b>If you don\\'t answer:</b> {default}</p></li>')
''',
    '''        assert not plain(q.get("default", "")).startswith("If you don"), ("the page adds 'If you don't answer' itself", q.get("id"))
        label = "If you don't answer:"
        if q.get("id") == "Q9":  # check 9, D9: no answer now means the list is shown again before the Windows set-up
            assert plain(q.get("default", "")).startswith("I show you this list again before the Windows set-up starts"), q.get("default")
            label = "If you don't answer now:"
        out.append(f'<li id="q-{n}">{topic}<p class="qq">{E(plain(q.get("question")))}</p>{lst}'
                   f'<p class="qw">{E(plain(q.get("why", "")))}</p>'
                   f'<p class="qd"><b>{E(label)}</b> {default}</p></li>')
''')

# D3: the cut list's savings use saves_usd where cutting does not drop whole checks
rep("D3 cut list savings",
    '''def short_html():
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
''',
    '''def cost_of(ids):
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
''')

# D11: Route B shows only its plain 'Why not' line
rep("D11 route B",
    '''        name = plain(o.get("name"))
        if excluded:
            name = re.sub(r"\\(not recommended\\)", "", name).strip() + " — excluded"
        pw = pr.get("windows", {}).get(o.get("id"), {})
        out.append(f'<div class="{cls}"><h3>Route {E(o.get("id"))}: {E(name)}</h3>'
                   f'<p>{E(pw.get("feasibility") or plain(o.get("feasibility")))}</p>')
        if excluded:
            out.append("<p><b>Why not:</b> it would put your Claude key and the test token into the public repository's settings and logs, which the rules for this project forbid.</p></div>")
            continue
''',
    '''        name = plain(o.get("name"))
        if excluded:  # check 9, D11: only its plain 'Why not' line
            name = re.sub(r"\\s*\\((?:not recommended|excluded[^()]*)\\)", "", name).strip() + " — excluded"
            out.append(f'<div class="{cls}"><h3>Route {E(o.get("id"))}: {E(name)}</h3>'
                       "<p><b>Why not:</b> it would put your Claude key and the test token into the public repository's settings and logs, which the rules for this project forbid.</p></div>")
            continue
        pw = pr.get("windows", {}).get(o.get("id"), {})
        out.append(f'<div class="{cls}"><h3>Route {E(o.get("id"))}: {E(name)}</h3>'
                   f'<p>{E(pw.get("feasibility") or plain(o.get("feasibility")))}</p>')
''')

# D5: the money rule says how the yes-checks count; optional checks are outside the total
rep("D5 money rule lines",
    '''yes_opt_ids = [i["id"] for i in items if i.get("optional") and yes_q(i)]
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
''',
    '''# check 9, D5: the yes-checks are counted as if you say yes and each no takes its amount off; optional checks need no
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
''')

# ---------------------------------------------------------------------------------------------------------------
# CSS: the yes segment, run numbers, the grey ref, run headers without the code column (design otherwise unchanged)
rep("css yes segment",
    ".money .seg.allow{fill:var(--amb)}.money .seg.res{fill:var(--gry)}",
    ".money .seg.allow{fill:var(--amb)}.money .seg.yes{fill:var(--vio)}.money .seg.res{fill:var(--gry)}")
rep("css run numbers in the chart",
    ".runs .rn{font-size:13.5px}",
    ".runs .rn{font-size:13.5px}.runs .rno{font-size:13.5px;font-weight:600;fill:var(--blue)}")
rep("css run header grid",
    "details.run>summary{cursor:pointer;display:grid;grid-template-columns:4.4em minmax(0,1fr) auto;gap:10px;align-items:baseline;list-style:none}",
    "details.run>summary{cursor:pointer;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:baseline;list-style:none}")
rep("css run header arrow and number",
    '''.rid::before{content:"\\25B8  ";color:var(--mute)}details[open] .rid::before{content:"\\25BE  "}
.rid{font-weight:600;color:var(--blue)}.rname{font-weight:600}''',
    '''.rname::before{content:"\\25B8  ";color:var(--mute)}details[open] .rname::before{content:"\\25BE  "}
.rnum{color:var(--blue)}.rname{font-weight:600}''')
rep("css grey ref",
    ".itt{font-weight:600}.itm{color:var(--mute);font-size:13px;white-space:nowrap}",
    ".itt{font-weight:600}.itm{color:var(--mute);font-size:13px;white-space:nowrap}.ref{font-size:11.5px;margin-left:10px;color:var(--mute);opacity:.85}")
rep("css phone run header",
    "details.run>summary{grid-template-columns:4.2em minmax(0,1fr)}.rmeta{grid-column:2;text-align:left}}",
    "details.run>summary{grid-template-columns:minmax(0,1fr)}.rmeta{grid-column:1;text-align:left}}")

# ---------------------------------------------------------------------------------------------------------------
# D12: the run numbers on the money bar are read now, so each takes a colour that reads on its shade in light and
# dark (white or near-black from the tokens); plain links take the page's blue in both themes
rep("css run-number labels and links",
    ".money .segl{font-size:12px;fill:#fff;font-weight:600}.money .segl.dark{fill:#111}",
    ".money .segl{font-size:12px;fill:#fff;font-weight:600}.money .segl.dark{fill:#111}.money .segl.on-s1{fill:var(--bg)}.money .segl.on-s2{fill:var(--ink)}")
rep("css links",
    "p{margin:8px 0}",
    "p{margin:8px 0}\na{color:var(--blue)}")

# ---------------------------------------------------------------------------------------------------------------
# page text: header figure, money legend, chart caption, runs intro, money rule
rep("header total words",
    '<div class="fig"><b>{usd(bar_end)}</b><span>with allowances and USD {reserve:.0f} reserve (estimate)</span></div>',
    '<div class="fig"><b>{usd(bar_end)}</b><span>with allowances, the checks that need your yes, and USD {reserve:.0f} reserve (estimate)</span></div>')
rep("money legend",
    '''<div class="legend"><span><i style="background:var(--blue)"></i>planned runs ({usd(planned)})</span><span><i style="background:var(--amb)"></i>allowances for retries and checks needed only if something fails{", and for checks that run only with your yes" if yes_planned_usd else ""} ({usd(allow)})</span><span><i style="background:var(--gry)"></i>reserve for re-runs after fixes (USD {reserve:.0f})</span></div>''',
    '''<div class="legend"><span><i style="background:var(--blue)"></i>planned runs ({usd(planned)}; the numbers are the runs, in the order they run)</span><span><i style="background:var(--amb)"></i>allowances: retries, and {NEEDED_WORDS} ({usd(allow)})</span><span><i style="background:var(--vio)"></i>checks that run only with your yes, counted as if you say yes ({usd(yes_usd)})</span><span><i style="background:var(--gry)"></i>{RESERVE_WORDS} (USD {reserve:.0f})</span></div>''')
rep("runs chart caption",
    '''<p class="cap2">Blue: Linux runs. Orange: the Windows run on your PC. Dollar figures are estimates from earlier measured runs; only the spend ledgers count once step 4 starts. Nothing has been spent on step 4 yet.</p>''',
    '''<p class="cap2">Runs are numbered in the order they run. Under each bar: what the run may spend beyond its planned checks. Its retries, the {NEEDED_WORDS} and the checks that need your yes are inside the {usd(bar_end)}; optional checks are not. Blue: Linux runs. Orange: the Windows run on your PC. Dollar figures are estimates from earlier measured runs; only the spend ledgers count once step 4 starts. Nothing has been spent on step 4 yet.</p>''')
rep("runs intro",
    "<p>Open a run to see each check, how it is done and what must be seen for it to pass. A run's figure is what its planned checks cost; retries, checks needed only if something fails, checks that need your yes and optional checks are listed after it.</p>",
    "<p>Open a run to see each check, how it is done and what must be seen for it to pass. A run's figure is what its planned checks cost. After it come its retries, the {NEEDED_WORDS}, the checks that run only with your yes (counted as if you say yes) and the optional checks (not in the total). The small grey 'ref' at the end of a check's line is its label in the detailed plan.</p>")
rep("money rule box",
    "<p>{E(optional_line)}</p>",
    "<p>{E(yes_line)}</p>\n<p>{optional_html}</p>")

# ---------------------------------------------------------------------------------------------------------------
rep("output line and the once-only text swaps",
    '''with open(OUT, "w") as f:
    f.write(page)
print(f"wrote {OUT}: {len(page)} bytes, {n_items} items, {len(cov_rows)} coverage rows, {len(lines)} plain lines, {len(fixes)} fixes; "
      f"planned {planned:.2f} = run segments, bar ends at {bar_end:.2f}; text swaps {SUB_COUNT}")''',
    '''for old in SUB_ONCE:
    assert SUB_COUNT[old] == 1, ("text swap not met exactly once", old, SUB_COUNT[old])
with open(OUT, "w") as f:
    f.write(page)
print(f"wrote {OUT}: {len(page)} bytes, {n_items} items, {len(cov_rows)} coverage rows, {len(lines)} plain lines, {len(fixes)} fixes; "
      f"planned {planned:.2f} = run segments; + allowances {allow:.2f} (retries {retry:.2f}, only if needed {needed_usd:.2f}) "
      f"+ yes-checks {yes_usd:.2f} + reserve {reserve:.2f} = bar end {bar_end:.2f}; optional {optional:.2f} outside; "
      f"cut list saves {CUT_SAVED:.2f}; runs numbered {list(NUM.values())}; text swaps {SUB_COUNT}")''')

# the old words and figures must be gone from the result
for gone in ("needed only if something fails", "re-runs after fixes", "yes_planned_usd", "yes_opt_ids", "class=\"rid\"",
             "planned_cut", "name[:35]"):
    assert gone not in src, gone
with open(DST, "w") as f:
    f.write(src)
print(f"wrote {DST}: {len(applied)} edits")
for a in applied:
    print(" -", a)
