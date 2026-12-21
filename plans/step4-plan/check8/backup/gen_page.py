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

E = lambda s: html.escape(str(s if s is not None else ""), quote=True)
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
hours = float(T.get("hours_runs", T.get("hours", 0)) or 0)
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
        v = float(r.get("items_planned_usd", r.get("usd", 0)) or 0)
        if v <= 0:
            continue
        out.append(f'<rect class="seg {shades[k % 2]}" x="{x(acc):.1f}" y="{y0}" width="{max(x(acc + v) - x(acc) - 1, 0.5):.1f}" height="{bh}"><title>{E(r["name"])}: {usd(v)}</title></rect>')
        if x(acc + v) - x(acc) >= 8 * len(r["id"]) + 6:
            out.append(f'<text class="segl" x="{(x(acc) + x(acc + v)) / 2:.1f}" y="{y0 + 19}" text-anchor="middle">{E(r["id"])}</text>')
        acc += v
    for cls, v, name in (("allow", cond + retry, "allowances"), ("res", reserve, "reserve")):
        if v > 0:
            out.append(f'<rect class="seg {cls}" x="{x(acc):.1f}" y="{y0}" width="{x(acc + v) - x(acc) - 1:.1f}" height="{bh}"><title>{name}: {usd(v)}</title></rect>')
            if x(acc + v) - x(acc) >= 7.5 * len(name) + 6:
                out.append(f'<text class="segl dark" x="{(x(acc) + x(acc + v)) / 2:.1f}" y="{y0 + 19}" text-anchor="middle">{name}</text>')
            acc += v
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


# ---------- coverage ----------
STATUS_ORDER = ["tested", "tested (draft method)", "tested only if money allows", "not tested in step 4"]
STATUS_CLS = {"tested": "st-t", "tested (draft method)": "st-d", "tested only if money allows": "st-m", "not tested in step 4": "st-n"}
STATUS_WORD = {"tested": "Tested", "tested (draft method)": "Tested, method still a draft", "tested only if money allows": "Only if money allows", "not tested in step 4": "Not in step 4"}

cov_rows = []
if coverage:
    cov_rows = coverage.get("rows") if isinstance(coverage, dict) else coverage
    cov_rows = cov_rows or []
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
            out.append(f'<tr><td>{E(r.get("feature"))}</td><td><span class="chip {STATUS_CLS.get(st, "")}">{E(STATUS_WORD.get(st, st))}</span>{must}</td><td>{E(text)}</td><td class="plat">{E(r.get("platforms", ""))}</td></tr>')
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
    if it.get("conditional"):
        tags.append('<span class="tag">only if needed</span>')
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
                   f'<span class="rmeta">{usd(r.get("usd", 0))} · {float(r.get("hours", 0)):g} h · {len(ids)} checks, {must} must-run</span></summary>'
                   f'<p class="rplain">{E(pr.get("plain", {}).get(r["id"]) or plain(r.get("plain", "")))}</p><ol class="its">')
        out.extend(item_line(i) for i in ids)
        out.append("</ol></details>")
    return "".join(out)


def questions():
    out = ['<ol class="qs">']
    for q in (pq or plan.get("questions", [])):
        topic = f'<span class="qt">{E(q["topic"])}</span>' if q.get("topic") else ""
        lst = "".join(f"<li>{E(x)}</li>" for x in q.get("list", []))
        lst = f'<ul class="ql">{lst}</ul>' if lst else ""
        out.append(f'<li>{topic}<p class="qq">{E(plain(q.get("question")))}</p>{lst}'
                   f'<p class="qw">{E(plain(q.get("why", "")))}</p>'
                   f'<p class="qd"><b>If you don\'t answer:</b> {E(plain(q.get("default", "")))}</p></li>')
    out.append("</ol>")
    return "".join(out)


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
:root{--bg:#fff;--ink:#15171c;--mute:#5b6270;--rule:#dfe2e7;--blue:#1d4fa3;--blue2:#6f8fc7;--org:#c2410c;--grn:#15803d;--amb:#b7791f;--gry:#9aa1ad;--tint:#f4f6f9}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#101318;--ink:#e9ebef;--mute:#a3aab6;--rule:#2b313b;--blue:#7aa2ec;--blue2:#4a6aa6;--org:#f08a4b;--grn:#4fc27a;--amb:#e0a84a;--gry:#6b7380;--tint:#181c23}}
:root[data-theme="dark"]{--bg:#101318;--ink:#e9ebef;--mute:#a3aab6;--rule:#2b313b;--blue:#7aa2ec;--blue2:#4a6aa6;--org:#f08a4b;--grn:#4fc27a;--amb:#e0a84a;--gry:#6b7380;--tint:#181c23}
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
.runs .val{font-size:13px;font-weight:600}.runs .hrs{font-size:13px;font-weight:600}
.cap2{font-size:13px;color:var(--mute);margin:6px 0 0}
p{margin:8px 0}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:28px}
.box{background:var(--tint);border:1px solid var(--rule);border-radius:6px;padding:14px 16px}
.qs{padding-left:22px}.qs li{margin:0 0 16px}
.qq{font-weight:600;margin:0}.qt{display:block;font-size:13px;color:var(--blue);font-weight:600;margin-bottom:2px}.ql{margin:6px 0;padding-left:20px;columns:2;column-gap:28px}.ql li{margin:0 0 3px;break-inside:avoid}.qw{color:var(--mute);margin:4px 0}.qd{margin:4px 0}
.fixes{padding-left:22px}.fixes li{margin:0 0 14px}.ft{font-weight:600;margin:0}
.fm{color:var(--mute);font-size:14px}
.abars{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 28px;margin:14px 0 8px}
.abar{display:grid;grid-template-columns:minmax(0,11em) minmax(0,1fr) 4.6em;align-items:center;gap:10px;color:inherit;text-decoration:none;font-size:14px}
.abar:hover .an{text-decoration:underline}
.ab{display:flex;height:14px;border-radius:2px;overflow:hidden;background:var(--rule)}
.ab span{display:block}
.ac{color:var(--mute);font-size:13px;text-align:right}
.st-t{background:var(--grn)}.st-d{background:color-mix(in srgb,var(--grn) 55%,var(--bg))}.st-m{background:var(--amb)}.st-n{background:var(--gry)}
.legend{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:13px;color:var(--mute)}
.legend i{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:6px;vertical-align:-1px}
.tw{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:14.5px}
th{text-align:left;font-weight:600;font-size:13px;color:var(--mute);border-bottom:1.5px solid var(--ink);padding:6px 10px 6px 0}
td{border-bottom:1px solid var(--rule);padding:8px 10px 8px 0;vertical-align:top}
td:first-child{width:32%}td:nth-child(2){width:15%}td.plat{width:10%;color:var(--mute);font-size:13px}
.chip{display:inline-block;font-size:12px;padding:1px 7px;border-radius:3px;color:#fff;white-space:nowrap}
.chip.st-d{color:var(--ink)}.chip.st-m{color:#111}.chip.st-n{color:#111}
.must{display:inline-block;font-size:12px;font-weight:600;color:var(--org);border:1px solid var(--org);border-radius:3px;padding:0 6px;margin-left:6px;white-space:nowrap}
.tag{display:inline-block;font-size:12px;color:var(--mute);border:1px solid var(--rule);border-radius:3px;padding:0 6px;margin-right:6px}
details.run{border-top:1px solid var(--rule);padding:10px 0}
details.run>summary{cursor:pointer;display:grid;grid-template-columns:4.4em minmax(0,1fr) auto;gap:10px;align-items:baseline;list-style:none}
details.run>summary::-webkit-details-marker{display:none}
.rid::before{content:"\25B8  ";color:var(--mute)}details[open] .rid::before{content:"\25BE  "}
.rid{font-weight:600;color:var(--blue)}.rname{font-weight:600}.rmeta{color:var(--mute);font-size:14px;text-align:right}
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
@media (max-width:760px){.ql{columns:1}.figs{grid-template-columns:repeat(2,minmax(0,1fr))}.fig:nth-child(odd){padding-left:0;border-left:0}.fig{border-bottom:1px solid var(--rule)}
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
<p class="stamp">Plan of {E(stamp)} · {n_items} checks in {n_runs} runs · built from {E(plan_name)}</p>
<div class="figs">
<div class="fig"><b>{usd(planned)}</b><span>planned for the runs (estimate)</span></div>
<div class="fig"><b>{usd(planned + cond + retry + reserve)}</b><span>with allowances and USD {reserve:.0f} reserve (estimate)</span></div>
<div class="fig warn"><b>USD {cap:.0f}</b><span>everything pauses and I ask you</span></div>
<div class="fig"><b>{n_items}</b><span>checks: {len(never_ids)} must run, {n_draft} with a draft method</span></div>
<div class="fig"><b>{hours:g} h</b><span>of session time, plus about {fix_hours:g} h for the fixes first</span></div>
</div>
<div class="pic svgw">{money_svg()}</div>
<div class="legend"><span><i style="background:var(--blue)"></i>planned runs</span><span><i style="background:var(--amb)"></i>allowances for retries and checks needed only if something fails (USD {cond + retry:.2f})</span><span><i style="background:var(--gry)"></i>reserve for re-runs after fixes (USD {reserve:.0f})</span></div>
<div class="pic svgw">{runs_svg()}</div>
<p class="cap2">Blue: Linux runs. Orange: the Windows run on your PC. Dollar figures are estimates from earlier measured runs; only the spend ledgers count once step 4 starts. Nothing has been spent on step 4 yet.</p>

<h2 id="need">What I need from you</h2>
<p>Each question has a default. If you don't answer it, I go ahead with the default.</p>
{questions()}

<h2 id="fixes">Fixes before step 4</h2>
<p>Step 4's runs would hit three faults. They need no answer from you: your 9 Dec rule fixes anything that stops a person or misleads them. Each is fixed the usual way before the runs that meet it: a failing test first, an independent review, every test suite, then GitHub's checks. Runs that don't meet them start on today's build meanwhile.</p>
{fixes_html()}

<h2 id="coverage">What gets tested, area by area</h2>
<p>One row for each thing a person does in the app. Bars show how many of an area's rows step 4 tests.</p>
<div class="legend"><span><i class="st-t"></i>Tested</span><span><i class="st-d"></i>Tested, method still a draft</span><span><i class="st-m"></i>Only if money allows</span><span><i class="st-n"></i>Not in step 4 (the row says why)</span></div>
{area_bars() if cov_rows else "<p>(The coverage table is not ready yet.)</p>"}
{coverage_tables()}

<h2 id="runs">The runs, in order</h2>
<p>Open a run to see each check, how it is done and what must be seen for it to pass.</p>
{runs_detail()}
<h3>Calendar</h3><p>{E(calendar)}</p>

<h2 id="must">Checks that always run</h2>
<p>These checks are never cut for time or money: the two money stops, the calibration you asked for, the real model reading the sandbox's read-only rule, and the re-checks of findings that misled. {("Together they are planned at " + usd(never_usd) + " (estimate).") if never_usd else ""}</p>
<ol class="its">{never_list}</ol>

<h2 id="money">The money rule</h2>
<div class="two"><div>
<p class="rule-big">At USD {cap:.0f} of step 4 spend, every paid run pauses and I ask you. Nothing goes past USD {outer:.2f}.</p>
<p>USD {outer:.2f} is what is left of the USD 100 you set aside for real-model checks. USD 5.20 of it was spent before step 4.</p>
</div><div class="box">
<p>Every figure comes from the spend ledgers (the app's own ledger and the test benches' ledgers), never from an estimate.</p>
<p>An activity stops at 1.5 times its estimate. From USD 70, only must-run checks and re-checks after fixes start.</p>
<p>Optional checks add about {usd(optional)} if money allows.</p>
</div></div>

<h2 id="windows">Windows</h2>
<p>Nothing on your PC is connected to this session yet. Each change on your PC needs your yes before it is made, and each has an undo.</p>
{windows_html()}
</div>
"""

with open(OUT, "w") as f:
    f.write(page)
print(f"wrote {OUT}: {len(page)} bytes, {n_items} items, {len(cov_rows)} coverage rows, {len(lines)} plain lines, {len(fixes)} fixes")
