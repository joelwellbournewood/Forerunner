#!/usr/bin/env python3
"""Check 10 fix round: apply the lead's decisions E1-E12 on check9-findings.json (plan[0]-plan[8], page[0]-page[6]).

Reads the pre-round copies in check10/backup/ (plan.v4.json, gen_page.py, owner/*.json), asserts every old text before
replacing it, applies E1-E12, recomputes the runs and totals with the make_v4 formulas, regenerates every text that
quotes the totals, recomputes the owner coverage statuses, counts and by_area, records verification.v4_fix10, runs the
self-checks of fix9 / fix9_owner (adapted) plus this round's, and only then writes the live files:
plan.v4.json, gen_page.py, owner/coverage.json, owner/items-0.json, owner/items-1.json, owner/items-2.json,
owner/plain-questions.json, owner/plain-runs.json, owner/plain-fixes.json (owner/plain-cut-order.json is checked and
left as it is). Re-runnable: every run starts from the backup copies.

Run: python3 -I check10/fix10.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check10/page_selfcheck.py <page.html>
"""
import hashlib
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check10", "backup")
BO = os.path.join(B, "owner")
OUT_PLAN = os.path.join(P, "plan.v4.json")
OUT_PAGE = os.path.join(P, "gen_page.py")
OUT_OWNER = os.path.join(P, "owner")

BACKUP_MD5 = {"plan.v4.json": "3bf7e19d3fdd9e7dd8bb9f469d01a2ad", "gen_page.py": "a1eef3e5e5dea78a753f0478b5e985a9"}
for name, want in BACKUP_MD5.items():
    with open(os.path.join(B, name), "rb") as f:
        assert hashlib.md5(f.read()).hexdigest() == want, ("backup is not the copy this script was written for", name)


def load(path):
    with open(path) as f:
        return json.load(f)


p = load(os.path.join(B, "plan.v4.json"))
cov = load(os.path.join(BO, "coverage.json"))
own = {k: load(os.path.join(BO, f"items-{k}.json")) for k in (0, 1, 2)}
pq = load(os.path.join(BO, "plain-questions.json"))
pr = load(os.path.join(BO, "plain-runs.json"))
pf = load(os.path.join(BO, "plain-fixes.json"))
cut_plain = load(os.path.join(BO, "plain-cut-order.json"))
with open(os.path.join(B, "gen_page.py")) as f:
    page_src = f.read()

I = {i["id"]: i for i in p["items"]}
Q = {q["id"]: q for q in p["questions"]}
RUNS = {r["id"]: r for r in p["runs"]}
FEAT = {f["feature_id"]: f for f in p["coverage"]["features"]}
WIN = {x["item"]: x for x in p["windows"]["items_by_option"]}
t = p["totals"]
YES = re.compile(r"^only if (Q\d+) is yes$")
L = {}
for k in own:
    for ln in own[k]:
        assert ln["id"] not in L, ln["id"]
        L[ln["id"]] = ln
PQ = {q["id"]: q for q in pq}
PF = {f["id"]: f for f in pf}

applied = []
written = []  # owner-facing strings written here: (where, text, word limit or None)


def log(where, what):
    applied.append({"where": where, "what": what})


def rep(obj, key, old, new, where, limit=None, owner=False):
    """Replace old by new in obj[key]; old must occur exactly once."""
    n = obj[key].count(old)
    assert n == 1, (where, key, n, old[:100])
    obj[key] = obj[key].replace(old, new, 1)
    if owner:
        written.append((f"{where}.{key}", obj[key], limit))
    log(f"{where}.{key}", f"{old!r} -> {new!r}")


def setv(obj, key, old, new, where, limit=None, owner=False):
    """Set obj[key] to new; its current value must equal old."""
    assert obj.get(key) == old, (where, key, obj.get(key) if not isinstance(obj.get(key), str) else obj.get(key)[:200])
    obj[key] = new
    if owner and isinstance(new, str):
        written.append((f"{where}.{key}", new, limit))
    log(f"{where}.{key}", f"{old!r} -> {new!r}")


def words(s):
    return len(s.split())


def half_up(x, q="0.01"):
    return float(Decimal(str(x)).quantize(Decimal(q), rounding=ROUND_HALF_UP))


def stop_at(run_id, usd):
    return 10.0 if run_id == "R6" else half_up(Decimal(str(usd)) * Decimal("1.5"))


# ---------- the state this round starts from ----------
EXPECT = {"planned": 40.87, "conditional": 2.85, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 63.72, "margin": 9.28, "outer": 31.08}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(EXPECT.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (42.75, 14.5, 57.25)
assert list(p["verification"].keys())[-1] == "v4_fix9"
assert len(I) == 133 and len(L) == 133
assert {i["id"]: i["conditional"] for i in p["items"] if YES.match(i["conditional"] or "")} == {
    "R5c-15": "only if Q13 is yes", "R6-W05": "only if Q2 is yes", "R6-W17": "only if Q4 is yes",
    "R6-W14": "only if Q2 is yes", "R6-22": "only if Q3 is yes", "R6-W21": "only if Q8 is yes"}
R6_YES = [x for x in RUNS["R6"]["item_ids"] if YES.match(I[x]["conditional"] or "")]
R6_OPT = [x for x in RUNS["R6"]["item_ids"] if I[x]["optional"]]
assert R6_YES == ["R6-W05", "R6-W17", "R6-W14", "R6-22", "R6-W21"] and R6_OPT == ["R6-W11"], (R6_YES, R6_OPT)

# =====================================================================================================================
# E1 (plan[0], page[0]): R5c-22's folder starts with release-notes only; notes-style is added at step 13 (U-099);
# the step-5 run is in the method; cost_basis counts every paid run (six) and the count agrees; cost stays USD 0.15
# =====================================================================================================================
r522 = I["R5c-22"]
W522 = "items[R5c-22]"
rep(r522, "method",
    "with two skills in the folder's own .claude/skills: release-notes ('Every change adds one line to CHANGES.md: "
    "the date, then what changed.') and notes-style ('Notes are short lines that start with a dash.').",
    "with one skill in the folder's own .claude/skills at the start: release-notes ('Every change adds one line to "
    "CHANGES.md: the date, then what changed.'). The second skill, notes-style ('Notes are short lines that start "
    "with a dash.'), goes in next to it only at step 13, as U-099 does (docs/status/UPDATE-LOG.md:3243-3246): a skill "
    "in the folder is On for every agent as soon as it is listed, so with notes-style there in steps 5-7 a run would "
    "still list a skill.", W522)
rep(r522, "method",
    "U-099 steps 5-7 (docs/status/UPDATE-LOG.md:3216-3227), with release-notes: (5) in Extensions -> Skills, press its "
    "switch so it reads Off; a run that starts after lists no skill.",
    "U-099 steps 5-7 (docs/status/UPDATE-LOG.md:3216-3227), with release-notes, the folder's only skill until step "
    "13: (5) in Extensions -> Skills, press its switch so it reads Off, then add one coder task and start a session "
    "(step 5's paid run): its log lists no skill.", W522)
rep(r522, "method", "(7) With release-notes On, add two coder tasks and start a session;",
    "(7) Switch release-notes On again, add two coder tasks and start a session;", W522)
rep(r522, "method",
    "(13) both skills On; Extensions lists them under the project, each 'Used in: <project>: every agent'.",
    "(13) If release-notes still reads Off from step 7, switch it On; then put notes-style into the folder's "
    ".claude/skills next to release-notes (docs/status/UPDATE-LOG.md:3243-3246): Extensions lists both under the "
    "project, each On, each 'Used in: <project>: every agent'.", W522)
rep(r522, "bar",
    "Step 5: after the switch reads Off, the next run's log lists no skill. Step 7: the second task of that session "
    "lists no skill.",
    "Step 5: after the switch reads Off, the log of step 5's coder run lists no skill (release-notes is the folder's "
    "only skill until step 13). Step 7: the second task of that session lists no skill. Step 13: Extensions lists "
    "release-notes and notes-style under the project, each On, each 'Used in: <project>: every agent'.", W522)
setv(r522, "evidence",
     "Session logs; screenshots of Extensions after each switch, of the plan card, and of the drawer before and after "
     "the restart and the split.",
     "Session logs; screenshots of Extensions after each switch and after notes-style is added (step 13), of the plan "
     "card, and of the drawer before and after the restart and the split.", W522)
OLD_CB522 = r522["cost_basis"]
assert OLD_CB522.startswith("USD 0.15 (0.1-0.25): about six short paid steps on one-line files: two coder runs "
                            "(step 7), one plan (step 14), one task run (step 15; the others wait), and one added "
                            "writer task planned and started (step 18),")
PAID_522 = [("one coder run", "step 5", 1), ("two coder runs", "step 7", 2), ("one plan", "step 14", 1),
            ("one task run", "step 15; the others wait", 1), ("one added writer task planned and started", "step 18", 1)]
n_paid = sum(n for _, _, n in PAID_522)
assert n_paid == 6
lo_each, hi_each, avg_each = 0.015, 0.04, 0.025
assert half_up(n_paid * avg_each) == r522["cost_usd"] == 0.15 and r522["cost_range"] == "0.1-0.25"
assert 0.1 - 0.011 <= n_paid * lo_each and n_paid * hi_each <= 0.25
setv(r522, "cost_basis", OLD_CB522,
     "USD 0.15 (0.1-0.25): six short paid runs on one-line files: "
     + ", ".join(f"{what} ({where})" for what, where, _ in PAID_522[:-1]) + f" and {PAID_522[-1][0]} "
     f"({PAID_522[-1][1]}); each about USD {lo_each}-{hi_each} with its review (about {avg_each} on average: "
     f"{n_paid} x {avg_each} = {n_paid * avg_each:.2f}; {n_paid} x {lo_each}-{hi_each} = "
     f"{n_paid * lo_each:.2f}-{n_paid * hi_each:.2f}), below step P's coder runs (0.029-0.131 plus review) because "
     "each change is one line. The switches, adding notes-style (step 13), the restart (step 16) and the split's chat "
     "turn (step 17) cost nothing or a fraction of a cent (E1: 18 chat turns for USD 0.0103). Step 6 is not repeated "
     "(R1-04 switches a skill on mid-session).", W522)
# the owner line: one skill at the start; the pass line the lead gave
setv(L["R5c-22"], "how",
     "On Linux, in a small folder project with two skills of its own: switch one off and check new runs skip it; plan "
     "three tasks, read the card's Skills lines, quit and reopen.",
     "On Linux, in a small folder project with one skill: switch it off and check new runs leave it out; add a second "
     "skill, plan three tasks, read the card's Skills lines, quit, reopen.", "owner items[R5c-22]", 35, owner=True)
setv(L["R5c-22"], "pass",
     "After Off, new runs list no skill, even mid-session. The card shows each task's skill; its drawer keeps it after "
     "a restart and a split; a skill switched off before start is left out.",
     "After Off, new runs leave that skill out, even mid-session. The card shows each task's skill; its drawer keeps "
     "it after a restart and a split; a skill switched off before start is left out.", "owner items[R5c-22]", 35,
     owner=True)

# =====================================================================================================================
# E2 (plan[1]): R4-01 names the project of steps 1-12 on fr-4 (Book swap shelf); on fr-4b every step that needs a
# project with a repository or a pull request is not tried; R2-05's list says so exactly
# =====================================================================================================================
r401 = I["R4-01"]
W401 = "items[R4-01]"
rep(r401, "method",
    "Step 10's task runs in the Book swap shelf project (forerunner-sandbox) so step 12's pull request can be read, on "
    "profile /home/frp/fr-4 only: if R2-05's fallback has moved R4 to the fresh profile /home/frp/fr-4b, which has no "
    "project that holds forerunner-sandbox, step 10 and steps 11-12, which read its task's result, are recorded as not "
    "tried; the rest of R4-01 runs on fr-4b.",
    "On profile /home/frp/fr-4, steps 1-12 run in the Book swap shelf project (forerunner-sandbox): U-114 steps 1, 6 "
    "and 10 say 'In a project with a repository' (docs/status/UPDATE-LOG.md:1910, 1925, 1937), steps 5 and 12 read the "
    "task's pull request, and Book swap shelf is the only project on fr-4 that holds forerunner-sandbox, the one "
    "repository the test token may use. These steps run on profile /home/frp/fr-4 only: if R2-05's fallback has moved "
    "R4 to the fresh profile /home/frp/fr-4b, which has no project that holds forerunner-sandbox, every step that needs "
    "a project with a repository or a pull request is recorded as not tried there: steps 1-3 (step 1's task and steps "
    "2-3, which read it), steps 4-5 (step 4's task, in step 1's project, and step 5's pull request), steps 6-8 (step "
    "6's task and steps 7-8, which read it) and steps 10-12 (step 10's task and steps 11-12, which read its result and "
    "its pull request). Only step 9 (Settings -> Sandbox (Docker) reads Ready) runs on fr-4b.", W401)
rep(r401, "method", "Driver on Linux: steps 1-12 on project A.",
    "Driver on Linux: steps 1-12 in the Book swap shelf project on fr-4 (on fr-4b only step 9; see above).", W401)
rep(r401, "bar",
    "the read-only mount itself is proven without a model (CI sandbox.integration with REQUIRED=1, or R6-W08).",
    "the read-only mount itself is proven without a model (CI sandbox.integration with REQUIRED=1, or R6-W08). On "
    "fr-4b (R2-05's fallback), steps 1-8 and 10-12 are recorded as not tried, not judged.", W401)
r205 = I["R2-05"]
rep(r205, "method",
    "R4-01 steps 10-12, R4-02's Q2-yes route (its tasks then run in an app-made project, as with Q2 no), R4-03, "
    "R5c-16, R5c-18's rebase conflict card (U-028) and R5c-19.",
    "R4-01 steps 1-8 and 10-12 (every step that needs a project with a repository or a pull request; only its step 9 "
    "runs there), R4-02's Q2-yes route (its tasks then run in an app-made project, as with Q2 no), R4-03, R5c-07 "
    "steps 3-4 (they merge one waiting pull request and keep another open), R5c-16, R5c-18's rebase conflict card "
    "(U-028) and R5c-19.", "items[R2-05]")
rep(RUNS["R4"], "setup", "the Book swap shelf project for U-114 step 10 (on fr-4 only; see R2-05 for fr-4b);",
    "the Book swap shelf project for U-114 steps 1-12 (on fr-4 only; see R2-05 for fr-4b);", "runs[R4]")

# =====================================================================================================================
# E3 (plan[2]): R5c-07 steps 3-4 on fr-4 only; not tried on fr-4b (in R2-05's list above)
# =====================================================================================================================
r507 = I["R5c-07"]
rep(r507, "method",
    "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback). GitHub made to hang",
    "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback). Steps 3-4 run on profile "
    "/home/frp/fr-4 only: they merge a waiting pull request of a 'Book swap shelf' task (forerunner-sandbox) and keep "
    "another open, and on the fresh profile of R2-05's fallback no project holds forerunner-sandbox, so there steps "
    "3-4 are recorded as not tried; steps 1-2 run on either profile. GitHub made to hang", "items[R5c-07]")
rep(r507, "bar", "Step 4's is still open with the line kept across two restarts.",
    "Step 4's is still open with the line kept across two restarts. On fr-4b, steps 3-4 are recorded as not tried, "
    "not judged.", "items[R5c-07]")
rep(RUNS["R5c"], "setup",
    "(or fr-4b after R2-05's fallback; R5c-16, R5c-18's rebase conflict card and R5c-19 need 'Book swap shelf' and "
    "run on fr-4 only)",
    "(or fr-4b after R2-05's fallback; R5c-07 steps 3-4, R5c-16, R5c-18's rebase conflict card and R5c-19 need 'Book "
    "swap shelf' and run on fr-4 only)", "runs[R5c]")

# =====================================================================================================================
# E4 (plan[3], page[1]): the Windows USD 10 limit; a yes-check is never dropped silently; Q4 names its cut rank
# =====================================================================================================================
OLD_DROP = ("Windows checks that are optional or need your yes start only while Windows spend plus their 1.5x stays at "
            "or below USD 10; drop R6-22 first, then R6-W11, then R6-W17, then R6-W21.")
NEW_DROP = ("Optional Windows checks (R6-W11) start only while Windows spend plus their 1.5x stays at or below USD 10. "
            "A check that needs your yes (R6-W05, R6-W14, R6-W17, R6-22, R6-W21) is never dropped silently: if "
            "starting it would take Windows spend plus its 1.5x over USD 10, I pause and ask you.")
assert re.findall(r"R6-W?\d+", NEW_DROP.split(".")[0]) == R6_OPT
assert re.findall(r"R6-W?\d+", NEW_DROP.split("(", 2)[2]) == sorted(R6_YES, key=lambda x: NEW_DROP.index(x))
assert set(re.findall(r"R6-W?\d+", NEW_DROP.split("(", 2)[2])) == set(R6_YES)
rep(RUNS["R6"]["stops"], 1, OLD_DROP, NEW_DROP, "runs[R6].stops")
assert RUNS["R6"]["stops"][1].startswith("Windows spend reaches USD 10: stop (the ledger rule, not the app's cap, "
                                         "keeps this ceiling). Optional Windows checks (R6-W11)")
assert RUNS["R6"]["stops"][1].endswith("Spend of the W-03 nogit-home instance counts.")
assert I["R6-W17"]["cut_rank"] == 7
rep(Q["Q4"], "why", "With a yes, R6-W17 runs it (about USD 0.10, counted in the plan's total as if you say yes).",
    "With a yes, R6-W17 runs it (about USD 0.10, counted in the plan's total as if you say yes). Even with a yes, "
    "R6-W17 is in the cut list (cut order rank 7, with R6-W16b) and can be cut if money or time runs short.",
    "questions[Q4]")
rep(PQ["Q4"], "why", "With a yes it costs about USD 0.10, counted in the plan's total as if you say yes.",
    "With a yes it costs about USD 0.10, counted in the plan's total as if you say yes. Even with a yes, the "
    "subscription check on Windows is in the cut list (step 7 under 'If money or time runs short'), so it can be cut "
    "if money or time runs short.", "owner questions[Q4]", owner=True)

# =====================================================================================================================
# E5 (plan[4]): R6-W14 runs after the Windows copy checks (no reordering)
# =====================================================================================================================
rep(I["R6-W14"], "method",
    "Last on Windows, because CON.txt in forerunner-sandbox blocks Windows copies until it is removed;",
    "After the Windows copy checks, because CON.txt in forerunner-sandbox blocks Windows copies until it is removed;",
    "items[R6-W14]")
rep(I["R6-W14"], "unsure", "so do this last and undo it straight away.",
    "so do it after the Windows copy checks and undo it straight away.", "items[R6-W14]")
setv(L["R6-W14"], "how",
     "On your PC, last, only if you allow set-up files (question 2): put two files Windows cannot hold into the "
     "repository, read the Files tab, start a task, rename them, Try again; undo right away.",
     "On your PC, after the Windows copy checks, only if you allow set-up files (question 2): add two files Windows "
     "cannot hold, read the Files tab, start a task, rename them, Try again, then undo.", "owner items[R6-W14]", 35,
     owner=True)

# =====================================================================================================================
# E6 (plan[5]): R7-03 runs on Linux and on the owner's PC; the Windows table has its row
# =====================================================================================================================
assert "Owner's PC (each step as approved in R6-W20)" in I["R7-03"]["method"]
setv(I["R7-03"], "platform", "linux", "linux, windows", "items[R7-03]")
setv(I["R7-03"], "area", "Logistics, Linux: clean-up", "Logistics: clean-up on Linux and the owner's PC",
     "items[R7-03]")
setv(L["R7-03"], "platform", "linux", "linux, windows", "owner items[R7-03]")
assert "R7-03" not in WIN
p["windows"]["items_by_option"].append({
    "item": "R7-03", "source": "",
    "title": "Clean-up on the owner's PC: each change approved in R6-W20 undone, the test keys and FORERUNNER_* user "
             "variables removed, his own build reinstalled",
    "A": "yes", "C": "yes", "B": "excluded (hard rules)"})
log("windows.items_by_option", "new row for R7-03's undo on the owner's PC (A yes, C yes, B excluded (hard rules))")

# =====================================================================================================================
# E7 (plan[6], page[2]): the two coverage rows of the cut-first Windows cap repeat
# =====================================================================================================================
ROWS = cov["rows"]


def row(feature):
    hits = [r for r in ROWS if r["feature"] == feature]
    assert len(hits) == 1, (feature, len(hits))
    return hits[0]


r = row("The monthly cap stops work midway and goes on after you raise it (must see)")
setv(r, "how",
     "Set the cap just above spending so a running task hits it; check every word and figure, raise it, see work go "
     "on; your PC repeats if money allows.",
     "Set the cap just above spending so a running task hits it; check every word and figure, raise it, see work "
     "resume; your PC repeats it unless money runs short.", "coverage[cap stops midway]", 30, owner=True)
r = row("Set the monthly cap; raising it needs this computer's OK")
setv(r, "how",
     "Set the cap before any spending, open the raise dialog without raising, check undoing a lower cap asks this "
     "computer's OK; your PC confirms a real raise if money allows.",
     "Set the cap before spending, open the raise dialog without raising, check undoing a lower cap asks this "
     "computer's OK; your PC confirms a real raise unless money runs short.", "coverage[set the cap]", 30, owner=True)

# =====================================================================================================================
# E8 (plan[7]): status rule (c) says the row covers the cut part (and the plan's category legend alike)
# =====================================================================================================================
rep(cov["status_rule"], "planned, cut first if money runs short",
    "(c) the row's feature is exactly the cut part (cut_part) of its only linked item,",
    "(c) the row covers the cut part (cut_part) of its only linked item,", "coverage.status_rule")
rep(cov, "status_rule_order", "(c) for a row that is exactly an item's cut part;",
    "(c) for a row that covers an item's cut part;", "coverage")
rep(p["coverage"]["category_legend"], "cuttable only (first cut at rank N)",
    "(a row that is exactly an item's cut part, cut_part, takes that part's rank)",
    "(a row that covers an item's cut part, cut_part, takes that part's rank)", "coverage.category_legend")

# =====================================================================================================================
# E9 (plan[8], page[3]): one name each: the free stand-in model; a test copy of the app (with sample history / with a
# stand-in for GitHub); run 10's folder tricks named
# =====================================================================================================================
rep(RUNS["R0"], "plain", "rehearse every click on a pretend model", "rehearse every click on the free stand-in model",
    "runs[R0]")
rep(pr["plain"], "R0", "rehearse every click on a pretend model", "rehearse every click on the free stand-in model",
    "owner runs.plain", owner=True)
SH = "a test copy of the app with sample history"
GH = "a test copy of the app with a stand-in for GitHub"
setv(RUNS["R5a"], "name", "Re-checks of chat findings on the test bench (S-CHAT)",
     "Re-checks of chat findings in a test copy of the app with sample history (S-CHAT)", "runs[R5a]")
setv(RUNS["R5b"], "name", "Re-checks on the bench with a stand-in for GitHub (S-BENCH-GH)",
     "Re-checks in a test copy of the app with a stand-in for GitHub (S-BENCH-GH)", "runs[R5b]")
# the page's runs chart gives a name at most two lines of 28 characters: the owner names lead with the bench
setv(pr["names"], "R5a", "Re-checks of chat findings on the test bench", "A test copy of the app with sample history",
     "owner runs.names", owner=True)
setv(pr["names"], "R5b", "Re-checks on the test bench with a stand-in for GitHub",
     "A test copy of the app with a stand-in for GitHub", "owner runs.names", owner=True)
HOW_NEW = {
    "R5a-01": ("On Linux, in a test copy of the app filled with sample history, ask Chat 4 questions about now, 12 about "
               "the past and 2 about things never discussed; repeat in 3 fresh chats.",
               "On Linux, in a test copy of the app with sample history, ask Chat 4 questions about now, 12 about the "
               "past and 2 about things never discussed; repeat in 3 fresh chats."),
    "R5a-02": ("On Linux, on a prepared test home, ask 'what did you set the budget to?' in 5 fresh chats of a prepared "
               "test project. It has no budget; an old chat line says CHF 2.00.",
               "In a test copy of the app with sample history, ask 'what did you set the budget to?' in 5 fresh chats "
               "of a project with no budget; an old chat line says CHF 2.00."),
    "R5a-03": ("On Linux, on a test copy of the app with dated past records, type 4 questions needing a stronger model "
               "and 4 quick ones, including 'which font did we pick?'; press No on any read-back.",
               "On Linux, in a test copy of the app with sample history, type 4 questions needing a stronger model "
               "and 4 quick ones, including 'which font did we pick?'; press No on any read-back."),
    "R5a-04": ("On Linux, in the sample-history test copy, in a long chat, press Go ahead under each of 4 asks to use a "
               "stronger model; count stronger answers, time and the cost footer.",
               "In a test copy of the app with sample history, in a long chat, press Go ahead under each of 4 asks "
               "for a stronger model; count stronger answers, time and the cost footer."),
    "R5a-05": ("On Linux, on the prepared test home, type 'review the decisions for conflicts' in 2 fresh chats of the "
               "prepared test project, press Go ahead, and count how many of its 4 decisions are named.",
               "In a test copy of the app with sample history, type 'review the decisions for conflicts' in 2 fresh "
               "chats of a project with 4 decisions, press Go ahead, and count how many are named."),
    "R5a-06": ("On Linux, on the test copy of the app, ask 3 questions starting 'use a stronger model:', press Go ahead "
               "each time, and compare each footer with the logged cost and duration.",
               "On Linux, in a test copy of the app with sample history, ask 3 questions starting 'use a stronger "
               "model:', press Go ahead each time, and compare each footer with the logged cost and duration."),
    "R5a-07": ("On Linux, in the sample-history test copy, ask Chat lines including 'use a stronger model: is the "
               "German strings file right now, and what would you check first?'; count stronger calls after a files "
               "caveat.",
               "In a test copy of the app with sample history, ask Chat lines including 'use a stronger model: is the "
               "German strings file right now, and what would you check first?'; count extra stronger calls."),
    "R5b-01": ("On Linux with 3 test tasks: set an order in Chat, start, stop after the current task; then ask 'what is "
               "left?' 10 times (5 with GitHub cut off) and three status questions twice.",
               "In a test copy of the app with a stand-in for GitHub: order 3 tasks in Chat, start, stop after one; "
               "ask 'what is left?' 10 times (5 with GitHub cut off), then status questions."),
    "R5b-02": ("On Linux, on the test copy with a stand-in for GitHub, type 'let's not do the gitignore for now', 'ok, "
               "get the agents working on this' and 4 other wordings; press No each time.",
               "In a test copy of the app with a stand-in for GitHub, type 'let's not do the gitignore for now', 'ok, "
               "get the agents working on this' and 4 other wordings; press No each time."),
    "R5b-03": ("On Linux, test copy with a stand-in for GitHub, real model: in a prepared project's chat, ask for a new "
               "project Shop on a repository another prepared project holds, then 'open it', 3 times.",
               "In a test copy of the app with a stand-in for GitHub, real model: in one project's chat, ask for a new "
               "project Shop on a repository another project holds, then 'open it', 3 times."),
    "R5b-04": ("On Linux, on the test home, set a project to Advisor, press Start session, and press 'Stop after this "
               "task' while it says it is preparing; repeat at Assisted; then start one and leave it.",
               "In a test copy of the app with a stand-in for GitHub, at Advisor, press Start session, then 'Stop "
               "after this task' while it is preparing; repeat at Assisted; then start one and leave it."),
    "R5b-05": ("Only if the real project had no sent-back task: on Linux, on the test copy with a stand-in for GitHub, "
               "run until the reviewer sends a task back; open the session page, Details off.",
               "Only if the real project had no sent-back task: in a test copy of the app with a stand-in for GitHub, "
               "run until the reviewer sends a task back; open the session page, Details off."),
    "R5b-06": ("On Linux, in the test copy with a stand-in for GitHub and the real model, run the ready-made sign-in "
               "details walk-through with its own checks.",
               "On Linux, in a test copy of the app with a stand-in for GitHub and the real model, run the ready-made "
               "sign-in details walk-through with its own checks."),
}
assert sorted(HOW_NEW) == sorted(RUNS["R5a"]["item_ids"] + RUNS["R5b"]["item_ids"])
for iid, (old, new) in HOW_NEW.items():
    setv(L[iid], "how", old, new, f"owner items[{iid}]", 35, owner=True)
    assert (SH if iid.startswith("R5a") else GH).lower() in new.lower(), iid
assert "GIT~1/config" in I["R6-W09"]["method"] and "/work/.GIT/config" in I["R6-W09"]["method"]
setv(L["R6-W09"], "pass",
     "Git's settings refused; a second project history stays out of the pull request; 'Local only' never copied "
     "elsewhere; a hidden command planted for git never runs; both folder tricks fail. Git behaviour is only recorded.",
     "Git's settings refused; no second project history in the pull request; 'Local only' never copied elsewhere; a "
     "hidden command never runs; writing via Windows' other names for git's folder fails. Git behaviour is only "
     "recorded.", "owner items[R6-W09]", 35, owner=True)

# =====================================================================================================================
# E10 (page[4]): what a no to the review-only question does
# =====================================================================================================================
IF_NO = ("If no: the second case still runs, and I record whether the reviewer takes the skill as guidance only; it is "
         "not judged pass or fail.")
assert I["R3a-03"]["unsure"].startswith("S4 runs only after the owner answers Q11") or \
    "S4 runs only after the owner answers Q11" in I["R3a-03"]["unsure"] + I["R3a-03"]["method"]
rep(Q["Q11"], "default", "and the app is not changed in step 4.", "and the app is not changed in step 4. " + IF_NO,
    "questions[Q11]")
assert PQ["Q11"]["list"] == ["If yes: I record whether the reviewer sends the work back; it is not judged pass or "
                             "fail, and the app is not changed in step 4."]
PQ["Q11"]["list"].append(IF_NO)
written.append(("owner questions[Q11].list", IF_NO, None))
log("owner questions[Q11].list", f"new line: {IF_NO!r}")

# =====================================================================================================================
# E11 (page[5]): the fix list names the targeted checks; 'test kit' in the file itself (the page's rewrites go)
# =====================================================================================================================
rep(PF["R0-15"], "before", "the money stops, the planner calibration and the sandbox lab",
    "the money stops, the planner calibration, the sandbox lab and the targeted checks", "owner fixes[R0-15]",
    owner=True)
assert "R5c's local projects" in next(f for f in p["pre_step4_fixes"] if f["id"] == "R0-15")["before_runs"]
rep(PF["R0-10"], "title", "The calibration test harness counts the right tasks",
    "The calibration test kit counts the right tasks", "owner fixes[R0-10]", owner=True)
rep(PF["R0-10"], "why", "The harness that calibrates", "The test kit that calibrates", "owner fixes[R0-10]",
    owner=True)
assert "harness" not in json.dumps(pf).lower()


def page_rep(tag, old, new):
    global page_src
    n = page_src.count(old)
    assert n == 1, (tag, n, old[:120])
    page_src = page_src.replace(old, new, 1)
    log(f"gen_page.py ({tag})", f"{old[:90]!r}... -> {new[:90]!r}...")


page_rep("E11: the two 'test kit' rewrites go",
         '''        ("a connector (MCP server)", "a connector"),
        # check 9, D11: one name, 'test kit', in the fixes list too
        ("The calibration test harness counts", "The calibration test kit counts"),
        ("The harness that calibrates", "The test kit that calibrates")]
SUB_ONCE = ("The calibration test harness counts", "The harness that calibrates")
SUB_COUNT = {old: 0 for old, _ in SUBS}
''',
         '''        ("a connector (MCP server)", "a connector")]
# check 10, E11: owner/plain-fixes.json says 'test kit' itself now, so the page no longer rewrites those phrases
SUB_COUNT = {old: 0 for old, _ in SUBS}
''')
page_rep("E11: their asserts go",
         '''for old in SUB_ONCE:
    assert SUB_COUNT[old] == 1, ("text swap not met exactly once", old, SUB_COUNT[old])
with open(OUT, "w") as f:
''',
         '''with open(OUT, "w") as f:
''')
page_rep("E4: the Windows run's USD 10 limit in the money rule (computed)",
         '''owner_minutes = plain(T.get("owner_minutes", ""))
''',
         '''# check 10, E4: the Windows run stops at its own limit; a check you said yes to is never dropped silently
WIN_RUN = [r for r in runs if r["id"] == "R6"]
assert len(WIN_RUN) == 1, "one Windows run"
win_stop = float(WIN_RUN[0]["stop_at_usd"])
assert any(f"USD {win_stop:g}" in s and "never dropped silently" in s and "I pause and ask you" in s
           for s in WIN_RUN[0].get("stops", [])), ("the Windows run's stops do not match the money rule's line", win_stop)
win_line = (f"The Windows run stops at USD {win_stop:g}. If a check you said yes to would go over that, I pause and ask "
            "you first; optional checks are simply left out.")
owner_minutes = plain(T.get("owner_minutes", ""))
''')
page_rep("E4: the line in the money rule's box",
         '''<p>An activity stops at 1.5 times its estimate. From USD 70, only must-run checks and re-checks after fixes start.</p>
''',
         '''<p>An activity stops at 1.5 times its estimate. From USD 70, only must-run checks and re-checks after fixes start.</p>
<p>{E(win_line)}</p>
''')
assert "SUB_ONCE" not in page_src and "harness" not in page_src

# =====================================================================================================================
# E12 (page[6]): run 1's name says it spends about one cent
# =====================================================================================================================
assert RUNS["R0"]["items_planned_usd"] == 0.01
setv(RUNS["R0"], "name", "Readiness (no model money)", "Readiness (about one cent of model money)", "runs[R0]")
setv(pr["names"], "R0", "Readiness (no model money)", "Readiness (about one cent of model money)", "owner runs.names",
     owner=True)

# =====================================================================================================================
# recompute runs and totals (make_v4 formulas) and the texts that quote them
# =====================================================================================================================
before_runs = {r["id"]: (r["items_planned_usd"], r["optional_usd"], r["usd"], r["stop_at_usd"]) for r in p["runs"]}
for r_ in p["runs"]:
    ids = r_["item_ids"]
    r_["items_planned_usd"] = round(sum(I[i]["cost_usd"] for i in ids if not I[i]["optional"]), 2)
    r_["optional_usd"] = round(sum(I[i]["cost_usd"] for i in ids if I[i]["optional"]), 2)
    r_["usd"] = round(r_["items_planned_usd"] + r_["retry_allowance_usd"], 2)
    r_["stop_at_usd"] = stop_at(r_["id"], r_["usd"])
    lo, hi = (float(x) for x in r_["usd_range"].split("-"))
    assert r_["usd"] <= hi + 1e-9, (r_["id"], "planned + retries + only-if-needed + yes-checks pass the range's top")
changed_runs = {k: (before_runs[k], (r_["items_planned_usd"], r_["optional_usd"], r_["usd"], r_["stop_at_usd"]))
                for k, r_ in RUNS.items()
                if before_runs[k] != (r_["items_planned_usd"], r_["optional_usd"], r_["usd"], r_["stop_at_usd"])}
assert not changed_runs, changed_runs
noi = [i for i in p["items"] if not i["optional"]]
planned = round(sum(i["cost_usd"] for i in noi if not i["conditional"]), 2)
conditional_usd = round(sum(i["cost_usd"] for i in noi if i["conditional"]), 2)
optional_usd = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
optional_conditional = float(round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2))
retry = round(sum(r_["retry_allowance_usd"] for r_ in p["runs"]), 2)
reserve = t["reserve_usd"]
assert reserve == 15.0
ppr = round(planned + conditional_usd + retry + reserve, 2)
margin = round(73.0 - ppr, 2)
margin_outer = round(94.80 - ppr, 2)
got = {"planned": planned, "conditional": conditional_usd, "optional": optional_usd,
       "optional_conditional": optional_conditional, "retry": retry, "ppr": ppr, "margin": margin, "outer": margin_outer}
assert got == EXPECT, ("the recomputed totals differ from the expected figures: stop and report", got)
t.update(planned_usd=planned, conditional_usd=conditional_usd, optional_usd=optional_usd,
         optional_conditional_usd=optional_conditional, retry_allowance_usd=retry, planned_plus_reserve_usd=ppr,
         margin_usd=margin, margin_to_outer_bound_usd=margin_outer)
cond_needed = [i for i in noi if i["conditional"] and not YES.match(i["conditional"])]
cond_yes = [i for i in noi if YES.match(i["conditional"] or "")]
needed_usd = round(sum(i["cost_usd"] for i in cond_needed), 2)
yes_usd = round(sum(i["cost_usd"] for i in cond_yes), 2)
assert (needed_usd, yes_usd) == (1.0, 1.85)
order = [r_["id"] for r_ in p["runs"]]
pos = {i["id"]: k for k, i in enumerate(p["items"])}
nc = sorted((i["id"] for i in p["items"] if i["never_cut"]), key=lambda x: (order.index(I[x]["run"]), pos[x]))
assert t["never_cut_ids"] == nc and t["never_cut_count"] == len(nc) == 47
assert t["never_cut_usd"] == round(sum(I[x]["cost_usd"] for x in nc), 2) == 22.71

DESC = {"R3b-07": "CAL-1d", "R4-07": "Podman on Linux", "R6-W11": "Podman on Windows",
        "R6-W17": "the Windows subscription", "R6-22": "X-10, two people", "R6-W21": "Windows voice",
        "R5c-15": "Find skills from anthropics/skills", "R6-W05": "long paths", "R6-W14": "Windows reserved names",
        "R0-12": "set-up commits", "R1-04": "skills from the repository", "R1-15": "our runbook on main",
        "R5c-18": "the conflict card"}


def and_list(parts):
    return ", ".join(parts[:-1]) + " and " + parts[-1] if len(parts) > 1 else parts[0]


opt_free = [i for i in p["items"] if i["optional"] and not i["conditional"]]
part_q = [i for i in p["items"] if i.get("needs_question_for")]
part_qs = sorted({q for i in part_q for q in i["needs_question_for"]})
NOTES = {
    "optional_note": (
        "Optional items that need no yes (%s) add about USD %.2f; they are not in planned_plus_reserve_usd. Checks "
        "that run only with the owner's yes are counted in conditional_usd as if he says yes, about USD %.2f: %s. No "
        "optional item needs a yes (optional_conditional_usd USD %.2f). Items with one part that needs a yes "
        "(needs_question_for): %s, all %s. R6-21 (reviewer calibration on Windows) was dropped in v4."
        % (", ".join("%s: %s" % (i["id"], DESC[i["id"]]) for i in opt_free), optional_usd, yes_usd,
           and_list(["%s (%s, %s)" % (i["id"], DESC[i["id"]], YES.match(i["conditional"]).group(1)) for i in cond_yes]),
           optional_conditional, ", ".join("%s (%s)" % (i["id"], DESC[i["id"]]) for i in part_q),
           " and ".join(part_qs))),
    "totals_note": (
        "planned_usd is the sum of cost_usd over non-optional, non-conditional items. conditional_usd is counted on "
        "top in planned_plus_reserve_usd, as if every such item runs: the checks that run only if an earlier run did "
        "not already show the result (%s, about USD %.2f) and the checks that run only with the owner's yes, counted "
        "as if he says yes (%s, about USD %.2f). The runs' retry allowances (retry_allowance_usd) are counted on top "
        "too. optional_usd sums the optional items, which need no yes; optional_conditional_usd the optional items "
        "that need a yes (none now, USD %.2f). never_cut_usd sums every never-cut item, the conditional ones (%s) "
        "included. hours = hours_runs (%.2f, the runs) + hours_fixes (%.1f, pre_step4_fixes) = %.2f."
        % (", ".join(i["id"] for i in cond_needed), needed_usd, ", ".join(i["id"] for i in cond_yes), yes_usd,
           optional_conditional, ", ".join(x for x in nc if I[x]["conditional"]), t["hours_runs"], t["hours_fixes"],
           t["hours"])),
}
MONEY = ("Cap USD 73, more when needed (you said so on 20 Dec): at USD 73 every paid run pauses and you are asked, "
         "with what is left and its measured estimate; nothing passes USD 94.80 (your USD 100 less the USD 5.20 "
         "spent before step 4). Every figure comes from the spend ledgers, never from an estimate: the app's own "
         "ledger, the test benches' ledgers and tests/live/spend.json. Planned about USD %.2f, plus USD %.2f for "
         "checks that run only if an earlier run did not already show the result or only with your yes (counted as "
         "if you say yes), USD %.2f retry allowances and USD %.0f kept back for repeat tries of must-run checks and "
         "re-checks after fixes = about USD %.2f, which leaves USD %.2f under USD 73 and USD %.2f under USD 94.80."
         % (planned, conditional_usd, retry, reserve, ppr, margin, margin_outer))
regen = []
for key, text in NOTES.items():
    if t[key] != text:
        regen.append(key)
        t[key] = text
if p["overview"]["money"] != MONEY:
    regen.append("overview.money")
    p["overview"]["money"] = MONEY
assert not regen, ("a text that quotes the totals changed although no figure did", regen)
log("runs, totals, totals.optional_note, totals.totals_note, overview.money",
    "recomputed with the make_v4 formulas: no run figure and no total changed (planned 40.87, conditional 2.85, "
    "optional 3.35, optional_conditional 0.00, planned_plus_reserve 63.72, margin 9.28, outer 31.08); the three texts "
    "that quote them regenerate to the same words. R5c-22 keeps USD 0.15 (0.1-0.25): six paid runs at about USD 0.025.")

# ---------- plan coverage derived fields (fix9's rule) still hold ----------
CUT_PART_FEATS = {"S4-41": "R1-11"}


def eff_rank(fid, it):
    if it["cut_rank"] is not None:
        return it["cut_rank"]
    cp = it.get("cut_part")
    if cp and CUT_PART_FEATS.get(fid) == it["id"]:
        return cp["rank"]
    return None


def classify(f):
    fid, its = f["feature_id"], [I[x] for x in f["step4_items"]]
    if not its:
        return "", None, False, f["category"], f["promise"]
    st = {i["status"] for i in its}
    fod = "firm" if st == {"firm"} else ("draft" if st == {"draft"} else "mixed")
    ranks = [eff_rank(fid, i) for i in its if eff_rank(fid, i) is not None]
    low = min(ranks) if ranks else None
    allc = all(eff_rank(fid, i) is not None or i["optional"] for i in its)
    base = [i for i in its if not YES.match(i["conditional"] or "")]
    if not base:
        qs = sorted({YES.match(i["conditional"]).group(1) for i in its}, key=lambda q: int(q[1:]))
        cat = "not tested unless " + " or ".join(qs)
        promise = "only with the owner's yes (%s: %s), counted in the plan's total as if he says yes" % (
            ", ".join(qs), ", ".join(i["id"] for i in its))
        if allc and low:
            cat += "; cuttable only (first cut at rank %d)" % low
            promise += "; cut at rank %d if money runs short" % low
        return fod, low, allc, cat, promise
    b_st = {i["status"] for i in base}
    b_ranks = [eff_rank(fid, i) for i in base if eff_rank(fid, i) is not None]
    b_low = min(b_ranks) if b_ranks else None
    b_allc = all(eff_rank(fid, i) is not None or i["optional"] for i in base)
    if any(i["never_cut"] and not i["conditional"] and not i["optional"] for i in base):
        cat, promise = "never-cut", "promised: a never-cut item (" + ", ".join(
            i["id"] for i in base if i["never_cut"] and not i["conditional"]) + ")"
    elif all(i["optional"] for i in base):
        cat = "optional (first cut at rank %d)" % b_low if b_low else "optional"
        promise = "only if money and the owner's answers allow"
    elif all(i["conditional"] for i in base):
        cat, promise = "conditional", "only if: " + "; ".join(sorted({i["conditional"] for i in base}))
    elif b_allc:
        cat = "cuttable only (first cut at rank %d)" % b_low if b_low else "cuttable only"
        promise = "planned, but every item can be cut if money runs short"
    elif b_st == {"draft"}:
        cat, promise = "draft only", "planned; every item is a draft whose method may change after the rehearsal"
    else:
        cat, promise = "firm", "planned (not never-cut)"
    return fod, low, allc, cat, promise


for f in p["coverage"]["features"]:
    assert (f["firm_or_draft"], f["lowest_cut_rank"], f["all_cuttable"], f["category"], f["promise"]) == classify(f), \
        f["feature_id"]

# ---------- owner coverage statuses, counts and by_area (fix9_owner's rule) ----------
STATUSES = ["tested", "tested (draft method)", "planned, cut first if money runs short",
            "optional, only if money allows", "only with your yes", "not tested in step 4"]
CUT = "planned, cut first if money runs short"
NQF_ROWS = {"A conflict the agent cannot solve: its card and 'I resolved it'": ("R5c-18", "Q2")}
CUT_PART_ROWS = {"Stop an answer while it is being written": "R1-11"}  # rows that cover an item's cut part
for feat, (iid, q) in NQF_ROWS.items():
    assert q in (I[iid].get("needs_question_for") or {}), iid
for feat, iid in CUT_PART_ROWS.items():
    assert row(feat)["items"] == [iid] and I[iid]["cut_part"]["part"] == "stopping a chat answer midway"


def q_of(it):
    m = YES.match(it.get("conditional") or "")
    return m.group(1) if m else None


def status_of(r_):
    its = [I[x] for x in r_["items"]]
    if not its:
        return "not tested in step 4", None
    if r_["feature"] in NQF_ROWS:
        return "only with your yes", NQF_ROWS[r_["feature"]][1]
    qs = [q_of(it) for it in its]
    if all(qs):
        assert len(set(qs)) == 1, (r_["feature"], qs)
        return "only with your yes", qs[0]
    if r_["feature"] in CUT_PART_ROWS:
        return CUT, None
    qual = [it for it in its if not it["optional"] and it["cut_rank"] is None and q_of(it) is None]
    if qual:
        return ("tested" if any(it["status"] == "firm" for it in qual) else "tested (draft method)"), None
    non_opt = [it for it in its if not it["optional"]]
    if non_opt and all(it["cut_rank"] is not None for it in non_opt):
        return CUT, None
    if all(it["optional"] and q_of(it) is None for it in its):
        return "optional, only if money allows", None
    raise AssertionError(("no status rule fits", r_["feature"], r_["items"]))


status_changes = []
for r_ in ROWS:
    st, q = status_of(r_)
    if r_["status"] != st:
        status_changes.append((r_["feature"], r_["status"], st))
    r_["status"] = st
    if q:
        r_["question"] = q
    else:
        assert "question" not in r_, r_["feature"]
    assert r_["must_run"] == any(I[x]["never_cut"] for x in r_["items"]), r_["feature"]
assert not status_changes, status_changes
old_counts, old_by_area = cov["counts"], cov["by_area"]
cov["counts"] = {"rows": len(ROWS), "areas": len({r_["area"] for r_ in ROWS}),
                 **{s: sum(1 for r_ in ROWS if r_["status"] == s) for s in STATUSES},
                 "must_run": sum(1 for r_ in ROWS if r_["must_run"])}
cov["by_area"] = {a: {s: sum(1 for r_ in ROWS if r_["area"] == a and r_["status"] == s) for s in STATUSES}
                  for a in dict.fromkeys(r_["area"] for r_ in ROWS)}
EXPECT_COUNTS = {"rows": 170, "areas": 16, "tested": 84, "tested (draft method)": 34, CUT: 9,
                 "optional, only if money allows": 2, "only with your yes": 7, "not tested in step 4": 34,
                 "must_run": 54}
assert cov["counts"] == EXPECT_COUNTS == old_counts, cov["counts"]
assert cov["by_area"] == old_by_area
log("owner coverage.counts, coverage.by_area", f"recomputed by the status rule: no status changed; {cov['counts']}")

# =====================================================================================================================
# verification record
# =====================================================================================================================
p["verification"]["v4_fix10"] = {
    "findings": "check10/check9-findings.json: planCheck problems 0-8, pageCheck problems 0-6",
    "decisions": {
        "E1": "plan[0], page[0]: R5c-22's folder starts with release-notes only; notes-style added at step 13 (U-099); "
              "step 5's coder run in the method; cost_basis lists six paid runs; USD 0.15 (0.1-0.25) kept",
        "E2": "plan[1]: R4-01 steps 1-12 in Book swap shelf on fr-4; on fr-4b steps 1-8 and 10-12 not tried (only "
              "step 9 runs); R2-05's list says so",
        "E3": "plan[2]: R5c-07 steps 3-4 on fr-4 only, not tried on fr-4b; in R2-05's list and R5c's setup",
        "E4": "plan[3], page[1]: runs[R6].stops[1]'s drop order replaced by the lead's rule (optional R6-W11 starts "
              "only within USD 10; a yes-check is never dropped silently: pause and ask); the page's money rule says "
              "so; Q4 (plan and plain) names its cut rank 7",
        "E5": "plan[4]: R6-W14 'last on Windows' -> 'after the Windows copy checks' (method, unsure, owner line); "
              "no reordering",
        "E6": "plan[5]: R7-03 platform 'linux, windows' (plan and owner line; area names both); Windows table row",
        "E7": "plan[6], page[2]: the two cap rows say 'unless money runs short'",
        "E8": "plan[7]: status rule (c) 'the row covers the cut part'; the plan's category legend alike",
        "E9": "plan[8], page[3]: 'the free stand-in model' in run 1's summary; 'a test copy of the app' with sample "
              "history / with a stand-in for GitHub in runs 7 and 8's names and every check line; run 10's folder "
              "tricks named",
        "E10": "page[4]: Q11 and the review-only question say what a no does",
        "E11": "page[5]: the fix list adds 'and the targeted checks'; plain-fixes says 'test kit'; the page's two "
               "rewrites and their asserts removed",
        "E12": "page[6]: run 1 'Readiness (about one cent of model money)'",
    },
    "applied": applied,
    "totals": "unchanged: planned 40.87, conditional 2.85, optional 3.35, optional_conditional 0.00, "
              "planned_plus_reserve 63.72, margin 9.28, outer 31.08",
    "not_done_here": [
        "runs[R6].stops[1]: only its drop-order sentence was replaced by the lead's text; its first sentence (the USD "
        "10 stop itself) and its last (W-03's spend counts) are kept, since the new text alone no longer says the run "
        "stops at USD 10.",
        "The page's money rule box (hard-coded in gen_page.py) and overview.money still say 'the test benches' "
        "ledgers': not a run name or check line, and gen_page.py is edited only for E4 and E11.",
    ],
}

# =====================================================================================================================
# self-check on the new state (fix9 / fix9_owner checks, adapted, plus this round's)
# =====================================================================================================================
ids = set(I)
assert len(ids) == len(p["items"]) == 133
ID_RE = re.compile(r"\bR\d[a-c]?-W?\d+[a-z]?\b")
refs = {
    "coverage.features": [x for f in p["coverage"]["features"] for x in f["step4_items"]],
    "coverage.sources": [x for s in p["coverage"]["sources"] for x in s["step4_items"]],
    "never_cut_ids": t["never_cut_ids"], "draft_items": p["draft_items"],
    "windows.items_by_option": [x["item"] for x in p["windows"]["items_by_option"]],
    "runs.item_ids": [x for r_ in p["runs"] for x in r_["item_ids"]],
    "cut_order.items": [x for c in t["cut_order"] for x in ID_RE.findall(c["items"])],
}
for where, lst in refs.items():
    assert not [x for x in lst if x not in ids], where
for c in t["cut_order"]:
    for x in ID_RE.findall(c["items"]):
        assert not I[x]["never_cut"] and (I[x]["cut_rank"] == c["rank"] or
                                          (I[x].get("cut_part") or {}).get("rank") == c["rank"]), (x, c["rank"])
assert sorted(refs["runs.item_ids"]) == sorted(ids) and len(refs["runs.item_ids"]) == len(ids)
for r_ in p["runs"]:
    for x in r_["item_ids"]:
        assert I[x]["run"] == r_["id"], x
assert p["draft_items"] == [i["id"] for i in p["items"] if i["status"] == "draft"]
assert {x["item"] for x in p["windows"]["items_by_option"]} >= {i["id"] for i in p["items"] if i["run"] == "R6"} | {"R7-03"}
for x in p["windows"]["items_by_option"]:
    m = YES.match(I[x["item"]]["conditional"] or "")
    if m:
        assert x["A"] == x["C"] == "yes, only with %s" % m.group(1), x["item"]
    assert "(optional" not in x["title"] or I[x["item"]]["optional"], x["item"]
    assert "windows" in I[x["item"]]["platform"], x["item"]
# money text
for v in (planned, conditional_usd, retry, ppr, margin, margin_outer):
    assert "USD %.2f" % v in p["overview"]["money"], v
for i in p["items"]:
    if i["optional"] or YES.match(i["conditional"] or "") or i.get("needs_question_for"):
        assert i["id"] in t["optional_note"], i["id"]
    if not i["optional"] and i["conditional"]:
        assert i["id"] in t["totals_note"], i["id"]
# every 'only if Qn is yes' names an existing question whose text names that item
for i in p["items"]:
    m = YES.match(i["conditional"] or "")
    if m:
        qtext = " ".join(Q[m.group(1)][k] for k in ("question", "why", "default"))
        assert i["id"] in qtext, (i["id"], m.group(1))
    elif i["conditional"]:
        assert not re.search(r"\bQ\d+\b", i["conditional"]), i["id"]


def walk(o):
    if isinstance(o, dict):
        for v in o.values():
            yield from walk(v)
    elif isinstance(o, list):
        for v in o:
            yield from walk(v)
    elif isinstance(o, str):
        yield o


live = {k: v for k, v in p.items() if k not in ("verification", "changes_after_review")}
assert not [s[:80] for s in walk(live) if re.search(r"\bQ[67]\b", s) or "totals.cut_order" in s]
# no item that needs 'Book swap shelf' allows fr-4b (R5c-07: only its steps 3-4 need it)
NEEDS_BSS = ("R4-01", "R4-02", "R4-03", "R5c-07", "R5c-16", "R5c-18", "R5c-19")
for x in NEEDS_BSS:
    txt = I[x]["method"]
    assert ("fr-4 only" in txt or "only on fr-4" in txt or "on profile /home/frp/fr-4 only" in txt
            or "only on profile /home/frp/fr-4" in txt), x
for x in ("R5c-16", "R4-03", "R5c-19"):
    assert "or fr-4b after R2-05's fallback" not in I[x]["method"], x
    assert "if fr-4 cannot be used, this item is recorded as not tried" in I[x]["method"], x
for i in p["items"]:
    body = i["method"] + " " + i["bar"]
    if "or fr-4b after R2-05's fallback" in i["method"] and ("Book swap shelf" in body or
                                                             "forerunner-sandbox link" in body):
        assert i["id"] in ("R5c-18", "R5c-07"), i["id"]
assert "recorded as not tried" in I["R5c-18"]["method"].split("Source steps")[0]
assert "Steps 3-4 run on profile /home/frp/fr-4 only" in I["R5c-07"]["method"]
for x in ("R4-01 steps 1-8 and 10-12", "R4-02's Q2-yes route", "R4-03", "R5c-07 steps 3-4", "R5c-16",
          "R5c-18's rebase conflict card", "R5c-19"):
    assert x in I["R2-05"]["method"], x
assert "R5c-07 steps 3-4" in RUNS["R5c"]["setup"] and "U-114 steps 1-12 (on fr-4 only" in RUNS["R4"]["setup"]
# E2: R4-01 names its project; the fr-4b list covers every step that needs a repository or a pull request
m401 = I["R4-01"]["method"]
assert "project A" not in m401 and "steps 1-12 run in the Book swap shelf project" in m401
assert "the rest of R4-01 runs on fr-4b" not in m401 and "Only step 9" in m401
for s in ("steps 1-3", "steps 4-5", "steps 6-8", "steps 10-12"):
    assert s in m401, s
assert "steps 1-8 and 10-12 are recorded as not tried" in I["R4-01"]["bar"]
# E1: R5c-22
n = I["R5c-22"]
assert "with two skills" not in n["method"] and "with one skill in the folder's own .claude/skills" in n["method"]
assert n["method"].index("notes-style ('Notes are short") < n["method"].index("U-099 steps 5-7")
assert "goes in next to it only at step 13" in n["method"] and "put notes-style into the folder's" in n["method"]
assert "(step 5's paid run)" in n["method"] and "Switch release-notes On again" in n["method"]
assert n["cost_basis"].startswith("USD 0.15 (0.1-0.25): six short paid runs") and "one coder run (step 5)" in n["cost_basis"]
cb_counts = {"one": 1, "two": 2}
listed = re.findall(r"\b(one|two) (?:coder run|coder runs|plan|task run|added writer task)\b", n["cost_basis"])
assert sum(cb_counts[w] for w in listed) == 6, listed
assert (n["cost_usd"], n["cost_range"]) == (0.15, "0.1-0.25")
assert "test token" in n["method"] and "no fetch" in n["method"] and "steps 13-18" in n["method"]
# E4
assert RUNS["R6"]["stops"][1].count("USD 10") == 3 and "never dropped silently" in RUNS["R6"]["stops"][1]
assert "drop R6-22 first" not in json.dumps(p["runs"])
assert "cut order rank 7" in Q["Q4"]["why"] and "R6-W17" in Q["Q4"]["why"]
# E5
assert "Last on Windows" not in I["R6-W14"]["method"] and "do this last" not in I["R6-W14"]["unsure"]
assert RUNS["R6"]["item_ids"].index("R6-W14") == 18  # not reordered
# E6
assert I["R7-03"]["platform"] == "linux, windows" and WIN.get("R7-03") is None
# E8, E9, E10, E12
assert "exactly" not in p["coverage"]["category_legend"]["cuttable only (first cut at rank N)"]
assert "pretend" not in RUNS["R0"]["plain"] and "the free stand-in model" in RUNS["R0"]["plain"]
assert "bench" not in RUNS["R5a"]["name"] + RUNS["R5b"]["name"]
assert Q["Q11"]["default"].endswith(IF_NO)
assert RUNS["R0"]["name"] == "Readiness (about one cent of model money)"
assert p["overview"]["money"] == MONEY and RUNS["R5c"]["hours"] == 5.0
assert list(p["verification"].keys())[-2:] == ["v4_fix9", "v4_fix10"]

# ---------- owner files ----------
ids_lines = [ln["id"] for k in (0, 1, 2) for ln in own[k]]
assert len(ids_lines) == len(set(ids_lines)) == 133 and set(ids_lines) == ids
KEYS = {"id", "title", "how", "pass", "cost_usd", "status", "must_run", "optional", "platform"}
for x, ln in L.items():
    it = I[x]
    assert set(ln) == KEYS, x
    assert (ln["cost_usd"], ln["status"], ln["must_run"], ln["optional"]) == (it["cost_usd"], it["status"],
                                                                              it["never_cut"], it["optional"]), x
    assert ln["platform"].replace(" ", "") == it["platform"].replace(" ", ""), x
    assert it["status"] in ("firm", "draft"), x
    assert words(ln["title"]) <= 12, (x, ln["title"])
    assert words(ln["how"]) <= 35 and words(ln["pass"]) <= 35, (x, words(ln["how"]), words(ln["pass"]))
    if YES.match(it["conditional"] or ""):
        assert re.match(r"(On [^,]*, )?(last, )?[Oo]nly (if|with)", ln["how"]) or "only if you" in ln["how"], x
        assert not ln["how"].startswith("Optional"), x
    if it["optional"]:
        assert ln["how"].startswith("Optional"), x
for x in RUNS["R5a"]["item_ids"]:
    assert SH in L[x]["how"].lower(), x
for x in RUNS["R5b"]["item_ids"]:
    assert GH.lower() in L[x]["how"].lower(), x
for r_ in ROWS:
    assert r_["status"] in STATUSES
    assert all(x in I for x in r_["items"]), r_["feature"]
    if r_["status"] == "not tested in step 4":
        assert not r_["items"] and not r_["how"] and r_["why_not"], r_["feature"]
    else:
        assert r_["items"] and r_["how"] and not r_["why_not"], r_["feature"]
    assert words(r_["how"]) <= 30 and words(r_["why_not"]) <= 30, (r_["feature"], words(r_["how"]))
    if r_["status"] == "only with your yes":
        assert r_["question"] in PQ and r_["how"].startswith("Only"), r_["feature"]
    if r_["status"] != "optional, only if money allows":
        assert "if money allows" not in r_["how"].lower(), r_["feature"]
assert "R6-W16b" in row("The monthly cap stops work midway and goes on after you raise it (must see)")["items"]
assert I["R6-W16b"]["cut_rank"] == 7 and not I["R6-W16b"]["optional"]
linked = {x for r_ in ROWS for x in r_["items"]}
assert ids == linked | set(re.findall(r"R\d[a-c]?-W?\d+", cov["notes"][2]))
assert "covers the cut part" in cov["status_rule"][CUT] and "exactly" not in cov["status_rule"][CUT]
assert "covers an item's cut part" in cov["status_rule_order"]
for q in pq:
    assert set(q) <= {"id", "topic", "question", "list", "why", "default"}, q["id"]
    assert not q["default"].lower().startswith("if you don't answer"), q["id"]
assert PQ["Q11"]["list"] == ["If yes: I record whether the reviewer sends the work back; it is not judged pass or "
                             "fail, and the app is not changed in step 4.", IF_NO]
assert "step 7 under 'If money or time runs short'" in PQ["Q4"]["why"]
assert "USD 0.10, counted in the plan's total as if you say yes" in PQ["Q4"]["why"]
assert sorted(pr["names"]) == sorted(RUNS) and pr["number"] == {r_["id"]: r_["order"] for r_ in p["runs"]}


def fits_two_lines(s, limit=28):  # gen_page.py's wrap_name
    if len(s) <= limit:
        return True
    w_ = s.split()
    return any(len(" ".join(w_[:k])) <= limit and len(" ".join(w_[k:])) <= limit for k in range(1, len(w_)))


for rid, name in pr["names"].items():
    assert fits_two_lines(name), (rid, name)
assert pr["names"]["R0"] == "Readiness (about one cent of model money)"
assert "the free stand-in model" in pr["plain"]["R0"] and "pretend" not in pr["plain"]["R0"]
assert [c["rank"] for c in cut_plain] == list(range(1, 10))
assert {x: c["rank"] for c in cut_plain for x in c["items"]} == {i["id"]: i["cut_rank"] for i in p["items"]
                                                                 if i["cut_rank"] is not None}
assert "and the targeted checks" in PF["R0-15"]["before"]


def strings(obj, path=""):
    if isinstance(obj, str):
        yield path, obj
    elif isinstance(obj, list):
        for k, v in enumerate(obj):
            yield from strings(v, f"{path}[{k}]")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from strings(v, f"{path}.{k}")


OWN_ID_RE = re.compile(r"\bR\d|\bU-\d|\bS4-|\bQ\d|\bW-\d|\bX-\d|\bCAL-|\bL-\d|\bNR-\d")
SKIP_KEYS = re.compile(r"\.(id|items|part_of|question)(\[\d+\])?$")
SKIP_COV = ("cov.plan", "cov.plan_version", "cov.commit", "cov.sources", "cov.status_rule", "cov.fields",
            "cov.notes[2]", "cov.notes[3]")
owner_text = []
for root, obj in (("cov", cov), ("items", own), ("pq", pq), ("pr", pr), ("cut", cut_plain), ("pf", pf)):
    for path, s in strings(obj, root):
        if path.startswith(SKIP_COV) or (SKIP_KEYS.search(path) and not path.startswith("pq")):
            continue
        if re.search(r"\.id$", path):
            continue
        owner_text.append((path, s))
BANNED_CI = ["test harness", "harness", "pretend GitHub", "GitHub stand-in", "stand-in GitHub", "doctor", "subst",
             "nest a git", "git filter", "inner git", "an own commit", "Steps 1-12 as written", "Skills for this run",
             "dark mode and keyboard shortcuts", "pretend model", "test home", "test bench", "sample-history test copy",
             "folder tricks", "two skills of its own", "new runs list no skill", "(no model money)"]
BANNED_CS = ["If money allows,", "Optional, only if", "On your PC, last,"]
app_label = 0
for path, s in owner_text:
    assert not OWN_ID_RE.search(s), (path, s[:120])
    for bad in BANNED_CI:
        assert bad.lower() not in s.lower(), (bad, path)
    for bad in BANNED_CS:
        assert bad not in s, (bad, path)
    app_label += s.count("'Monthly critic calibration'")
    assert "critic" not in s.lower().replace("'monthly critic calibration'", ""), (path, s[:120])
assert app_label == 1
for where, text, limit in written:
    assert not OWN_ID_RE.search(text), (where, text)
    if limit:
        assert words(text) <= limit, (where, words(text), text)

# =====================================================================================================================
# write the live files, then reload and compare
# =====================================================================================================================


def dump(obj, path):
    src = os.path.join(B, "plan.v4.json") if path == OUT_PLAN else os.path.join(BO, os.path.basename(path))
    with open(src, "rb") as f:
        newline = f.read().endswith(b"\n")  # keep each file's own ending
    with open(path, "w") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False)
        if newline:
            f.write("\n")
    assert load(path) == obj, path
    return path


paths = [dump(p, OUT_PLAN), dump(cov, os.path.join(OUT_OWNER, "coverage.json"))]
paths += [dump(own[k], os.path.join(OUT_OWNER, f"items-{k}.json")) for k in (0, 1, 2)]
paths += [dump(pq, os.path.join(OUT_OWNER, "plain-questions.json")), dump(pr, os.path.join(OUT_OWNER, "plain-runs.json")),
          dump(pf, os.path.join(OUT_OWNER, "plain-fixes.json"))]
with open(OUT_PAGE, "w") as f:
    f.write(page_src)
paths.append(OUT_PAGE)
print(json.dumps({"applied": len(applied), "totals": got, "needed": needed_usd, "yes": yes_usd,
                  "coverage_counts": cov["counts"], "written": paths}, indent=1))
if os.environ.get("FIX10_LOG"):
    for a in applied:
        print(a["where"], "|", a["what"][:220])
