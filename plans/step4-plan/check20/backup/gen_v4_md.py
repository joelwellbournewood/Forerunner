#!/usr/bin/env python3
"""Write plan.v4.md fresh from plan.v4.json.

Parts: short version; totals; fixes before step 4; runs in order with their items (id, feature, method, bar,
cost, firm/draft, never-cut); Windows; questions; then coverage and the v4 change list as appendices.
Run: python3 gen_v4_md.py (from the step4-plan folder, or with any working directory).
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "plan.v4.json")
DST = os.path.join(HERE, "plan.v4.md")

p = json.load(open(SRC))
t = p["totals"]
I = {i["id"]: i for i in p["items"]}
out = []
YES_RE = re.compile(r"^only if (Q\d+) is yes$")
ID_RE = re.compile(r"\bR\d[a-c]?-W?\d+[a-z]?\b")


def yes_q(it):
    """The owner question an item needs as a whole ('only if Qn is yes'), else None."""
    m = YES_RE.match(str(it.get("conditional") or ""))
    return m.group(1) if m else None


def money_sum(items):
    return round(sum(i["cost_usd"] for i in items), 2)


def id_list(items, with_q=False):
    if not items:
        return "none"
    return ", ".join(i["id"] + ((" " + yes_q(i)) if with_q and yes_q(i) else "") for i in items)


def cond_label(it):
    if yes_q(it):
        return "only with %s yes" % yes_q(it)
    return "only if needed" if it["conditional"] else ""


def cut_label(it):
    if it["cut_rank"] is not None:
        return it["cut_rank"]
    if it.get("cut_part"):
        return "part: %d" % it["cut_part"]["rank"]
    return ""


def cut_saves(c):
    if c.get("saves_usd") is not None:
        return usd(c["saves_usd"]) + ((" (%s)" % c["saves_note"]) if c.get("saves_note") else "")
    return usd(money_sum([I[x] for x in ID_RE.findall(c["items"])]))


# Money groups (D5): only-if-needed checks and yes-checks are both in conditional_usd; optional checks are not.
G_NEEDED = [i for i in p["items"] if i["conditional"] and not yes_q(i) and not i["optional"]]
G_YES = [i for i in p["items"] if yes_q(i) and not i["optional"]]
G_OPT = [i for i in p["items"] if i["optional"] and not i["conditional"]]
G_OPT_COND = [i for i in p["items"] if i["optional"] and i["conditional"]]
assert abs(money_sum(G_NEEDED) + money_sum(G_YES) - t["conditional_usd"]) < 0.005
assert abs(money_sum(G_OPT) - t["optional_usd"]) < 0.005
assert abs(money_sum(G_OPT_COND) - t["optional_conditional_usd"]) < 0.005


def w(s=""):
    out.append(s)


def cell(s):
    if s is None:
        return ""
    if isinstance(s, (list, tuple)):
        s = ", ".join(str(x) for x in s)
    return str(s).replace("|", "\\|").replace("\n\n", "<br><br>").replace("\n", "<br>")


def usd(x):
    return "USD %.2f" % x


def table(headers, rows):
    w("| " + " | ".join(headers) + " |")
    w("|" + "|".join(["---"] * len(headers)) + "|")
    for r in rows:
        w("| " + " | ".join(cell(c) for c in r) + " |")
    w()


def para(label, text):
    if not text:
        return
    parts = str(text).split("\n\n")
    w("**%s:** %s" % (label, parts[0]))
    for extra in parts[1:]:
        w()
        w(extra)
    w()


# ---------------------------------------------------------------- title
w("# %s (plan %s)" % (p["title"], p.get("plan_version", "")))
w()
w("Date %s. Commit %s. Generated from plan.v4.json by gen_v4_md.py; do not edit by hand. %s"
  % (p["date"], p["commit"], p.get("documents_note", "")))
w()

# ---------------------------------------------------------------- short version
ov = p["overview"]
w("## Short version")
w()
w("- **What:** " + ov["what"])
w("- **When:** " + ov["when"])
w("- **Money:** " + ov["money"])
w("- **Outer bound:** " + t["pause_rule"])
w("- **Fixes first:** %d fixes before the runs that meet them, about %.1f hours: %s. %s"
  % (len(p["pre_step4_fixes"]), t["hours_fixes"],
     "; ".join("%s %s" % (f["id"], f["short"]) for f in p["pre_step4_fixes"]),
     "Default: fixed first (the 9 Dec rule), no answer needed."))
w("- **Your must-haves and the items that meet them:**")
for mh in t["must_have_trace"]:
    w("  - %s: %s" % (mh["must"], mh["items"]))
w("- **Platforms:** " + ov["platforms"])
w("- **Judging:** " + ov["judging"])
w("- **Order:** " + ov["order"])
w("- **Hours:** " + t["hours_note"])
w("- **Questions for you:** %d (below); each has a default, so nothing waits on an answer except Windows (Q1)."
  % len(p["questions"]))
w()

# ---------------------------------------------------------------- totals
w("## Totals")
w()
rows = [
    ("Planned (non-optional, non-conditional items)", usd(t["planned_usd"])),
    ("Only if needed: run only if an earlier run did not already show the result (%s)" % id_list(G_NEEDED),
     usd(money_sum(G_NEEDED))),
    ("Only with the owner's yes, counted as if he says yes (%s)" % id_list(G_YES, True), usd(money_sum(G_YES))),
    ("Conditional total (the two lines above)", usd(t["conditional_usd"])),
    ("Retry allowances of the runs", usd(t["retry_allowance_usd"])),
    ("Reserve for repeat tries of must-run checks and re-checks after fixes", usd(t["reserve_usd"])),
    ("Planned + conditional + retry + reserve", usd(t["planned_plus_reserve_usd"])),
    ("Step cap (pause and ask)", usd(t["cap_usd"])),
    ("Margin under the cap", usd(t["margin_usd"])),
    ("Outer bound (USD %.0f less USD %.2f spent before step 4)" % (t["owner_total_usd"], t["spent_before_usd"]),
     usd(t["outer_bound_usd"])),
    ("Margin under the outer bound", usd(t["margin_to_outer_bound_usd"])),
    ("Optional items, no yes needed, not in the planned sum (%s)" % id_list(G_OPT), usd(t["optional_usd"])),
    ("Optional items that also need a yes (%s)" % id_list(G_OPT_COND, True), usd(t["optional_conditional_usd"])),
    ("Never-cut items (%d)" % len(t["never_cut_ids"]), usd(t["never_cut_usd"])),
    ("Hours: runs", "%.2f" % t["hours_runs"]),
    ("Hours: fixes before step 4", "%.2f" % t["hours_fixes"]),
    ("Hours: total", "%.2f" % t["hours"]),
]
table(["Figure", "Value"], rows)
para("Pause rule", t["pause_rule"])
para("Ledger rule", t["ledger_rule"])
para("Totals note", t["totals_note"])
para("Reserve", t["reserve_note"])
para("Optional", t["optional_note"])
w("**Checks that run only with the owner's yes (counted in the plan as if he says yes):**")
w()
table(["Id", "Run", "Question", "Feature", "Cost"],
      [(i["id"], i["run"], yes_q(i), i["feature"], usd(i["cost_usd"])) for i in G_YES + G_OPT_COND])
PART = [i for i in p["items"] if i.get("needs_question_for")]
if PART:
    w("**Items with one part that needs a yes (the rest runs either way):**")
    w()
    table(["Id", "Question", "The part"],
          [(i["id"], q, words) for i in PART for q, words in i["needs_question_for"].items()])
CUTS = [i for i in p["items"] if i.get("cut_part")]
if CUTS:
    w("**Cut parts (only that part of the item is cut):**")
    w()
    table(["Id", "Cut rank", "The part"], [(i["id"], i["cut_part"]["rank"], i["cut_part"]["part"])
                                             for i in CUTS])
para("Owner's time", t["owner_minutes"])
w("**Runs:**")
w()
table(["No.", "Run", "Name", "Usd", "Range", "Items", "Retry", "Optional", "Stop at", "Hours"],
      [(r["order"], r["id"], r["name"], "%.2f" % r["usd"], r["usd_range"], "%.2f" % r["items_planned_usd"],
        "%.2f" % r["retry_allowance_usd"], "%.2f" % r["optional_usd"], "%.2f" % r["stop_at_usd"], r["hours"])
       for r in p["runs"]])
w("**Never cut:**")
w()
for s in t["never_cut"]:
    w("- " + s)
w()
w("Ids: " + ", ".join(t["never_cut_ids"]))
w()
w("**Cut order (rank 1 is cut first):**")
w()
table(["Rank", "Items", "What", "Saves"], [(c["rank"], c["items"], c["what"], cut_saves(c)) for c in t["cut_order"]])
w("**Risks:**")
w()
for s in t["risks"]:
    w("- " + s)
w()
w("**Known limits:**")
w()
for s in t["known_limits"]:
    w("- " + s)
w()
para("Calendar", t["calendar"])
w("**Measured basis:**")
w()
for s in t["measured_basis"]:
    w("- " + s)
w()

# ---------------------------------------------------------------- fixes before step 4
w("## Fixes before step 4")
w()
w(p["pre_step4_fixes_note"])
w()
table(["Id", "Fix", "Why", "Before these runs", "Hours", "Default"],
      [(f["id"], f["title"], f["why"], f["before_runs"], "%.1f" % f["hours"], f["default"])
       for f in p["pre_step4_fixes"]])
w("The items R0-10, R0-15, R0-16 and R0-17 under run R0 below hold each fix's method and bar.")
w()

# ---------------------------------------------------------------- runs
w("## Runs in order")
w()
for r in p["runs"]:
    w("### %s (run %d of %d): %s" % (r["id"], r["order"], len(p["runs"]), r["name"]))
    w()
    w(r["plain"])
    w()
    rits = [I[x] for x in r["item_ids"]]
    w("Money: %s (range %s): items %s (of which %s only if needed and %s only with a yes), retry allowance %s, "
      "optional %s on top; stop at %s. Hours: %s."
      % (usd(r["usd"]), r["usd_range"], usd(r["items_planned_usd"]),
         usd(money_sum([i for i in rits if i in G_NEEDED])), usd(money_sum([i for i in rits if i in G_YES])),
         usd(r["retry_allowance_usd"]), usd(r["optional_usd"]), usd(r["stop_at_usd"]), r["hours"]))
    w()
    para("Setup", r["setup"])
    para("Calls", r["call_budget"])
    w("**Stops:**")
    w()
    for s in r["stops"]:
        w("- " + s)
    w()
    if r.get("first_line"):
        para("First line (typed by the person)", r["first_line"])
    if r.get("lines"):
        w("**The R1 lines:**")
        w()
        table(["Line", "Who", "Where", "What is typed or done", "Expect", "Calls", "Exercises"],
              [(ln.get("n"), ln.get("who"), ln.get("where"), ln.get("text"), ln.get("expect"), ln.get("calls"),
                ln.get("exercises")) for ln in r["lines"]])
    w("**Items in %s:**" % r["id"])
    w()
    table(["Id", "Feature", "Cost", "Firm/draft", "Never cut", "Condition", "Cut rank", "Platform"],
          [(i, I[i]["feature"], "%.2f (%s)" % (I[i]["cost_usd"], I[i]["cost_range"]), I[i]["status"],
            "yes" if I[i]["never_cut"] else ("optional" if I[i]["optional"] else "no"),
            cond_label(I[i]), cut_label(I[i]), I[i]["platform"]) for i in r["item_ids"]])
    for iid in r["item_ids"]:
        it = I[iid]
        w("#### %s: %s" % (iid, it["feature"]))
        w()
        flags = ["%s" % it["status"],
                 "never cut" if it["never_cut"] else "can be cut",
                 "platform " + it["platform"]]
        if it["optional"]:
            flags.append("optional")
        if it["cut_rank"] is not None:
            flags.append("cut rank %d" % it["cut_rank"])
        if it["conditional"]:
            flags.append("conditional: " + it["conditional"] +
                         (" (a yes-check, counted as if yes)" if yes_q(it) else
                          " (only if needed: runs only if an earlier run did not already show the result)"))
        for q, words in (it.get("needs_question_for") or {}).items():
            flags.append("one part needs a yes to %s: %s" % (q, words))
        if it.get("cut_part"):
            flags.append("cut part at rank %d: %s" % (it["cut_part"]["rank"], it["cut_part"]["part"]))
        if it.get("fix_hours"):
            flags.append("fix, about %.1f h" % it["fix_hours"])
        w("Cost %s (range %s); %s." % (usd(it["cost_usd"]), it["cost_range"], "; ".join(flags)))
        w()
        para("Area", it["area"])
        para("Why at risk", it["why_at_risk"])
        para("Method", it["method"])
        para("Bar", it["bar"])
        para("Evidence", it["evidence"])
        para("Cost basis", it["cost_basis"])
        if it["never_cut"]:
            para("Never cut because", it["never_cut_reason"])
        if it.get("gates"):
            para("Gates", ", ".join(it["gates"]))
        para("Unsure", it["unsure"])
        if it.get("platform_note"):
            para("Platform note", it["platform_note"])
        if it["covers"]:
            para("Covers", ", ".join(it["covers"]))

# ---------------------------------------------------------------- Windows
win = p["windows"]
w("## Windows")
w()
para("Recommendation", win["recommendation"])
w("**Facts:**")
w()
for f in win["facts"]:
    w("- " + f)
w()
for o in win["options"]:
    w("### Route %s: %s" % (o["id"], o["name"]))
    w()
    para("Feasibility", o["feasibility"])
    w("**Your clicks:**")
    w()
    for c in o["owner_clicks"]:
        w("- " + c)
    w()
    para("Your time", o["owner_minutes"])
    para("Go or no-go", o["go_no_go"])
    if o.get("practical"):
        para("Practical", o["practical"])
    para("Risks", o["risks"])
w("### Windows items by route")
w()
table(["Item", "Source", "Title", "A", "C", "B"],
      [(x["item"], x["source"], x["title"], x["A"], x["C"], x["B"]) for x in win["items_by_option"]])

# ---------------------------------------------------------------- questions
w("## Questions")
w()
w(p.get("questions_note", ""))
w()
for q in p["questions"]:
    w("### %s" % q["id"])
    w()
    w(q["question"])
    w()
    para("Why", q["why"])
    para("If you do not answer", q["default"])

# ---------------------------------------------------------------- appendix: coverage
cov = p["coverage"]
w("## Appendix A: coverage of the feature set")
w()
w("Each row is one area a person uses, the step-4 items that test it, and what is promised. Categories: " +
  "; ".join("%s = %s" % (k, v) for k, v in cov["category_legend"].items()) + ".")
w()
table(["Row", "Feature", "Items", "Category", "Firm/draft", "First cut rank", "Promise", "Note"],
      [(f["feature_id"], f["feature"], f["step4_items"], f["category"], f.get("firm_or_draft", ""),
        f.get("lowest_cut_rank") if f.get("lowest_cut_rank") is not None else "", f.get("promise", ""),
        f.get("note", "")) for f in cov["features"]])
for key, u in cov["u_steps"].items():
    w("**%s 'Check in the app' steps** (%s):" % (key, u.get("source", "")))
    w()
    table(["Step", "Where", "Note"], [(s["step"], s["where"], s["note"]) for s in u["steps"]])

# ---------------------------------------------------------------- appendix: product findings and v4 changes
w("## Appendix B: product findings recorded by the plan")
w()
table(["Finding", "By the owner's rule", "Before step 4", "When"],
      [(f["title"], f["by_owner_rule"], "yes" if f["before_step4"] else "no", f["when"])
       for f in p["verification"]["product_findings"]])
w("## Appendix C: what changed in v4")
w()
table(["Item", "Field", "Change", "Why", "Source"],
      [(a["item"], a["field"], a["change"], a["why"], a["source"]) for a in p["verification"]["v4"]["applied"]])

open(DST, "w").write("\n".join(out).rstrip() + "\n")
print("wrote", DST, len(out), "lines")
