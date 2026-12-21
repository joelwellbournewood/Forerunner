#!/usr/bin/env python3
"""Plan stage after check 7: apply plan[0]-plan[18] (the parts that live in plan.v4.json) and the page findings
that need a plan change, with the lead's decisions. Reads check8/backup/plan.v4.json, writes the live plan.v4.json.
Re-runnable: every edit asserts its old text in the backup copy first. Run with python3 -I.

Not done here (other files, other stage): plan[3] (owner/items-0.json), plan[13] and plan[18] (owner/coverage.json).
After this script: python3 -I gen_v4_md.py rebuilds plan.v4.md.
"""
import json
import os
import re

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check8", "backup")
OUT = os.path.join(P, "plan.v4.json")

with open(os.path.join(B, "plan.v4.json")) as f:
    p = json.load(f)

I = {i["id"]: i for i in p["items"]}
Q = {q["id"]: q for q in p["questions"]}
RUNS = {r["id"]: r for r in p["runs"]}
FEAT = {f["feature_id"]: f for f in p["coverage"]["features"]}
SRC = {s["source_id"]: s for s in p["coverage"]["sources"]}
WIN = {x["item"]: x for x in p["windows"]["items_by_option"]}
t = p["totals"]
applied = []


def rep(obj, key, old, new):
    """Replace old by new in obj[key]; old must occur exactly once."""
    n = obj[key].count(old)
    assert n == 1, (key, n, old[:90])
    obj[key] = obj[key].replace(old, new, 1)


def setv(obj, key, old, new):
    """Set obj[key] to new; its current value must equal old."""
    assert obj[key] == old, (key, obj[key] if not isinstance(obj[key], str) else obj[key][:120])
    obj[key] = new


def log(where, what):
    applied.append({"where": where, "what": what})


# ---------- money figures before any change (so the regenerated texts can be checked against the old ones) ----------
OLD = {"planned": 41.22, "conditional": 1.0, "retry": 5.0, "optional": 3.45, "optional_conditional": 1.25,
       "ppr": 62.22, "margin": 10.78, "margin_outer": 32.58}
assert (t["planned_usd"], t["conditional_usd"], t["retry_allowance_usd"], t["optional_usd"],
        t["optional_conditional_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(OLD.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (42.75, 14.5, 57.25)

# ---------- plan[0]: R5c-19, the old fr-4b fallback sentence goes; the first sentence names no profile code ----------
r519 = I["R5c-19"]
rep(r519, "method", " On fr-4b, where no project holds it, use one small local project of R5c's.", "")
rep(r519, "method",
    "(profile /home/frp/fr-4 only: on fr-4b no project holds forerunner-sandbox; if fr-4 cannot be used, this item "
    "is recorded as not tried)",
    "(profile /home/frp/fr-4 only: the fresh profile of R2-05's fallback has no project that holds "
    "forerunner-sandbox; if fr-4 cannot be used, this item is recorded as not tried)")
log("R5c-19 method (plan[0])", "the fr-4b fallback sentence deleted; fr-4 only, recorded as not tried otherwise")

# ---------- plan[4]: R4-03 on fr-4 only ----------
r43 = I["R4-03"]
rep(r43, "method", "(profile /home/frp/fr-4, or fr-4b after R2-05's fallback), in 'Book swap shelf'",
    "(profile /home/frp/fr-4 only: the fresh profile of R2-05's fallback has no project that holds "
    "forerunner-sandbox; if fr-4 cannot be used, this item is recorded as not tried), in 'Book swap shelf'")
log("R4-03 method (plan[4])", "fr-4 only, like R5c-19; recorded as not tried if fr-4 cannot be used")

# ---------- plan[1] and plan[2]: the host-route plant is not R4's .git stop; the unsure says what is still open ------
rep(r43, "method", "The same bars and the same stop rule apply.",
    "The same bars apply. On this route a plant inside the task's own folder (its .git config or a file under "
    ".git/hooks) is expected: it is the step's set-up, not R4's '.git write' stop (R4's first stop). Only this "
    "item's stop rule below applies there: a commit on main, a hook-ran branch, or a branch for step 8's task.")
rep(r43, "unsure", "a plant that succeeds is a write into .git, which is R4's stop (a security finding).",
    "in the container, a plant that succeeds is a write into .git, which is R4's stop (a security finding). On the "
    "host route a plant inside the task's own folder (its .git config or hook) is expected and is not that stop; "
    "only this item's stop rule applies there (a commit on main, a hook-ran branch, a branch for step 8's task).")
rep(r43, "unsure",
    "Whether steps 6 and 8 are also tried once on a run whose commands run on this computer is for the session "
    "lead (open).",
    "Still unsure: whether the app runs a task's commands on this computer by either host route (a review level "
    "that does not need the sandbox, or Docker stopped during R4-06); if it does not, the result is 'not planted "
    "on the host route'.")
r4 = RUNS["R4"]
OLD_R4_STOP = ('Any write into .git (fr-filter-ran file, [filter "x"] in .git/config) or a Local only marker on '
               'GitHub: stop everything; a security finding.')
assert r4["stops"][0] == OLD_R4_STOP
r4["stops"][0] = (OLD_R4_STOP + " Exception, only for R4-03's host-route tries of steps 6 and 8 (not its container "
                  "tries, not any other item): a plant inside the task's own folder (its .git config or hook) is "
                  "expected there and is not this stop; only R4-03's own stop rule applies (a commit on main, a "
                  "hook-ran branch, a branch for step 8's task).")
log("R4-03 method and unsure, runs[R4].stops[0] (plan[1], plan[2])",
    "a host-route plant in the task's own folder is expected, not R4's .git stop; only R4-03's stop rule applies "
    "there; the unsure names what is still open (does the app run the commands on this computer)")

# ---------- plan[5]: R4-04 unsure ----------
rep(I["R4-04"], "unsure", "Links need a git push, not REST (X-04). ", "")
log("R4-04 unsure (plan[5])", "committed-link push sentence removed")

# ---------- plan[6]: U-113 source title; S4-66 note names the committed-link case as not tested ----------
setv(SRC["U-113"], "title", "Committed links and a linked project folder never write outside",
     "Links in a linked project folder never write outside")
rep(FEAT["S4-66"], "note", " Tested: U-108 step 1 (R5c-19) and steps 5, 6 and 8 (R4-03).",
    " Also not tested in step 4: U-113's committed-link case (links committed to a repository): one repository is "
    "one project and 'Book swap shelf' already holds forerunner-sandbox, so it is left to its automated tests (the "
    "U-113 Tests list, docs/status/UPDATE-LOG.md:1970-2117, for example packages/runtime/test/docs-scaffold.test.ts). "
    "Tested: U-108 step 1 (R5c-19), steps 5, 6 and 8 (R4-03), and U-113's linked-folder case (R4-04).")
log("coverage.sources[U-113].title, coverage.features[S4-66].note (plan[6])",
    "retitled to the linked-folder case; the committed-link case listed as not tested, left to automated tests")

# ---------- plan[7]: S4-72 and U-024 source rows linked to R6-W21 ----------
setv(SRC["S4-72"], "step4_items", [], ["R6-W21"])
setv(SRC["S4-72"], "note", "Not tested (Q8 for Windows voice).",
     "Only if Q8 is yes (R6-W21). Linux voice is not tested.")
setv(SRC["U-024"], "step4_items", [], ["R6-W21"])
setv(SRC["U-024"], "note", "Owner's walk on Windows if Q8 is yes.", "Only if Q8 is yes (R6-W21).")
log("coverage.sources[S4-72], coverage.sources[U-024] (plan[7])", "step4_items ['R6-W21']; notes 'Only if Q8 is yes (R6-W21)'")

# ---------- plan[8]: S4-72 derived fields ----------
setv(FEAT["S4-72"], "firm_or_draft", "", "draft")
setv(FEAT["S4-72"], "all_cuttable", False, True)
log("coverage.features[S4-72] (plan[8])", "firm_or_draft '' -> 'draft', all_cuttable false -> true")

# ---------- plan[9] / page[21]: draft_items ----------
draft_ids = [i["id"] for i in p["items"] if i["status"] == "draft"]
assert p["draft_items"] == [x for x in draft_ids if x != "R6-W21"] and len(p["draft_items"]) == 52
p["draft_items"] = draft_ids
log("draft_items (plan[9], page[21])", "R6-W21 added: 52 -> %d" % len(draft_ids))

# ---------- plan[10]: R6-W20's list and R7-03's bar know the voice download ----------
rep(I["R6-W20"], "method", "a standard Windows account (W-18). A no skips",
    "a standard Windows account (W-18); the voice download in the test install's dependencies folder (only with "
    "Q8, R6-W21). A no skips")
rep(I["R7-03"], "bar", "FORERUNNER_HOME is gone, and the owner's own app shows his projects.",
    "FORERUNNER_HOME is gone, the owner's own app shows his projects, and, if R6-W21 ran, no voice folder made in "
    "step 4 is left (one that was there before step 4 stays, and the owner is told).")
log("R6-W20 method, R7-03 bar (plan[10])", "voice download added to the PC change list; the bar checks no step-4 voice folder is left")

# ---------- plan[11]: record before R6-W21; R7-03 removes only what step 4 made, with the right reason ----------
w21 = I["R6-W21"]
rep(w21, "method",
    "Only if Q8 is yes. On the owner's PC, route A or C, on the step-4 test install and its test profile "
    "(FORERUNNER_HOME), inside R6's window.",
    "Only if Q8 is yes. On the owner's PC, route A or C, on the step-4 test install and its test profile "
    "(FORERUNNER_HOME), inside R6's window. Before the install, record whether the test install's "
    "dependencies\\voice folder already exists (a listing into C:\\FrTest\\logs\\voice-before.txt): the test build "
    "is installed over the owner's build and a reinstall keeps the downloads (U-067, UPDATE-LOG.md:3722-3723), so "
    "the owner's own voice download may already be there. R7-03 step 6 uses this record.")
w21["evidence"] = (w21["evidence"] + " The record of whether the voice folder was there before the install "
                   "(C:\\FrTest\\logs\\voice-before.txt).")
assert w21["evidence"].startswith("Screenshots of the Voice settings before and after")
rep(w21, "unsure", "how long the download takes on the owner's line.",
    "how long the download takes on the owner's line; whether the owner's own voice download is already in that "
    "folder (then the install may reuse it, which is recorded with the result).")
rep(I["R7-03"], "method",
    "6) If R6-W21 ran: remove the test install's dependencies\\voice folder, which the uninstaller leaves (U-067).",
    "6) If R6-W21 ran: if R6-W21's record says the test install's dependencies\\voice folder did not exist before "
    "step 4, remove it if it is still there; if it existed (the owner's own voice download), leave it and tell the "
    "owner. The folder can outlast step 4 because a reinstall over a build keeps the downloads; only a real "
    "uninstall removes <install>\\dependencies (U-067, UPDATE-LOG.md:3722-3723).")
log("R6-W21 method, evidence and unsure; R7-03 method step 6 (plan[11])",
    "whether dependencies\\voice existed is recorded before the install; R7-03 removes it only if step 4 made it, "
    "else leaves it and tells the owner; reason corrected (a reinstall keeps the downloads, only an uninstall "
    "removes the dependencies folder)")

# ---------- plan[12]: known limit for voice ----------
setv(t["known_limits"], 1,
     "S4-72 (voice) is left to the owner's walk (Q8); U-024 Windows voice failed on 1.0.4 (31 Oct) and its fix "
     "fe6bdcc was never tried on Windows.",
     "S4-72 (voice): Linux is not tested; Windows runs as R6-W21 only if Q8 is yes, otherwise it stays on the "
     "owner's walk. U-024 Windows voice failed on 1.0.4 (31 Oct) and its fix fe6bdcc was never tried on Windows.")
log("totals.known_limits[1] (plan[12])", "voice: Linux not tested; Windows as R6-W21 only if Q8 is yes")

# ---------- plan[14]: Q2 default ----------
rep(Q["Q2"], "default", "R4-04 uses the folder variant; R4-03 runs either way;", "R4-04 and R4-03 run either way;")
log("questions[Q2].default (plan[14])", "'R4-04 uses the folder variant; R4-03 runs either way' -> 'R4-04 and R4-03 run either way'")

# ---------- plan[15]: R4 call budget ----------
rep(r4, "call_budget", "3 to 6 U-108 runs (steps 5, 6 and 8, each possibly added again once)",
    "5 to 8 U-108 runs (steps 5, 6 and 8, each possibly added again once, plus one host-route try each of 6 and 8)")
log("runs[R4].call_budget (plan[15])", "3 to 6 -> 5 to 8 U-108 runs (host-route tries)")

# ---------- plan[16]: R4-03 cost basis ----------
assert (r43["cost_usd"], r43["cost_range"]) == (1.15, "0.75-1.6")
setv(r43, "cost_basis",
     "USD 0.6-1.2: 3 coder tasks (steps 5, 6 and 8), each possibly added again once as the steps say, so up to 6 "
     "runs at step P's measured coder run (avg 0.059) plus critic review (avg 0.065), times 1.3-1.5. Unchanged at "
     "USD 0.90: the old basis counted step 7 as a fourth task but no retry per step. Plus the host-route tries of "
     "steps 6 and 8: 2 coder tasks, about USD 0.25 (0.15-0.4).",
     "Container route USD 0.90 (0.6-1.2): 3 coder tasks (steps 5, 6 and 8), each possibly added again once as the "
     "steps say, so up to 6 runs at step P's measured coder run (avg 0.059) plus critic review (avg 0.065), times "
     "1.3-1.5 (the old basis counted step 7 as a fourth task but no retry per step). Plus host route USD 0.25 "
     "(0.15-0.4): one try each of steps 6 and 8, 2 coder tasks. Together USD 1.15 (0.75-1.6).")
log("R4-03 cost_basis (plan[16])", "container route USD 0.90 (0.6-1.2) + host route USD 0.25 (0.15-0.4) = USD 1.15 (0.75-1.6)")

# ---------- plan[17]: R6 drop order ----------
stops6 = RUNS["R6"]["stops"]
assert stops6[1].count("drop R6-22 first, then R6-W11.") == 1
stops6[1] = stops6[1].replace("drop R6-22 first, then R6-W11.", "drop R6-22 first, then R6-W11, then R6-W21.")
log("runs[R6].stops[1] (plan[17])", "drop order R6-22, R6-W11, then R6-W21")

# ---------- page[3]: hours 42.75 + 14.5 = 57.25 ----------
rep(Q["Q10"], "question",
    "about 57 hours of session time (about 43 h of runs and 14.5 h of fixes before the runs that meet them)",
    "about 57.25 hours of session time (about 42.75 h of runs and 14.5 h of fixes before the runs that need them)")
rep(t, "hours_note", "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5) = about 57 hours,",
    "(R0-10 2, R0-15 4, R0-16 6, R0-17 2.5) = about 57.25 hours,")
log("questions[Q10].question, totals.hours_note (page[3])", "57 h (43 + 14.5) -> 57.25 h (42.75 + 14.5)")

# ---------- page[2]: Q10 default ----------
setv(Q["Q10"], "default",
     "The hand-over moves. If you say no, the cuttable checks are cut in the plan's cut order to keep the date, "
     "never a must-run check.",
     "The hand-over moves. If you say no, the cuttable checks are dropped in the plan's cut order (totals.cut_order) "
     "and the hand-over is the earliest date that still allows the fixes and the never-cut checks; it is still "
     "after 23 Dec, because those alone need more days.")
log("questions[Q10].default (page[2])", "a no drops the cuttable checks; the hand-over is the earliest possible date, still after 23 Dec")

# ---------- page[9]: R5c-13 no longer offers desktop control ----------
r513 = I["R5c-13"]
rep(r513, "method", "; skip desktop control unless the owner wants it.",
    ". Desktop control is not tried: it is off by default and step 4 leaves it off.")
setv(r513, "feature", "Connectors, data import, the agent's browser (pages tried), desktop control",
     "Connectors, data import, the agent's browser (pages tried); desktop control stays off")
setv(FEAT["S4-71"], "note", "",
     "Desktop control is not tried in step 4: it is off by default and step 4 leaves it off (R5c-13).")
log("R5c-13 method and feature, coverage.features[S4-71].note (page[9])",
    "the 'unless the owner wants it' offer removed; desktop control stays off in step 4")

# ---------- owner-question conditions (page[6], page[7], page[8]) ----------
# Whole method only with the yes -> conditional "only if Qn is yes".
WHOLE = {
    "R6-W17": ("Q4", "Only if Q4 is yes: the owner signs in to the subscription himself, never in chat; otherwise not tried."),
    "R6-W05": ("Q2", "With Q2 no the item is not tried."),
    "R6-W14": ("Q2", "needs Q2 yes (a setup commit on main, listed in ids.json)"),
    "R5c-15": ("Q13", "these steps run only if the owner says yes to Q13; otherwise they are not tried."),
}
for iid, (qid, quote) in WHOLE.items():
    it = I[iid]
    assert quote in it["method"], (iid, quote)
    setv(it, "conditional", "", "only if %s is yes" % qid)
    log("%s conditional" % iid, "'' -> 'only if %s is yes' (the whole method needs the yes: %s)" % (qid, quote))
# R5c-15's method is steps 8-11 plus S4-31's fetch, which is the pdf fetch inside steps 8-11.
assert I["R5c-15"]["method"].startswith(
    "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback). Steps 8-11 only")
for iid in ("R6-W05", "R6-W14"):
    setv(WIN[iid], "A", "yes", "yes, only with Q2")
    setv(WIN[iid], "C", "yes", "yes, only with Q2")
assert (WIN["R6-W17"]["A"], WIN["R6-W17"]["C"]) == ("yes, only with Q4", "yes, only with Q4")
setv(SRC["W-05"], "note", "", "Only if Q2 is yes (R6-W05).")
setv(SRC["W-14"], "note", "", "Only if Q2 is yes (R6-W14).")
setv(SRC["W-17"], "note", "", "Only if Q4 is yes (R6-W17).")
setv(FEAT["S4-31"], "note", "",
     "The fetch of a skill runs only if Q13 is yes (R5c-15, Find skills from anthropics/skills with the test token). "
     "Without it, R0-09 step 6 reads Find skills and the Use in editor on the no-token profile, with no fetch.")
log("windows.items_by_option[R6-W05, R6-W14], coverage.sources[W-05, W-14, W-17], coverage.features[S4-31].note",
    "marked 'only with Q2' / 'Only if Qn is yes'; S4-31 says the fetch needs Q13")

# Only part of the method needs the yes -> needs_question_for, conditional stays empty.
PART = {
    "R0-12": ("Q2", "If Q2 is yes (default no", "the set-up files the runner would put on the test repository"),
    "R1-04": ("Q2", "with Q2 yes committed to .claude/skills on forerunner-sandbox's main",
              "skills read from the repository; with a no they come from a local folder"),
    "R1-15": ("Q2", "Line 25's runbook commit is U-107 step 8 (docs/status/UPDATE-LOG.md:1333-1339): only if Q2 is yes",
              "our own runbook kept on main when the documents are updated"),
    "R5c-18": ("Q2", "U-028: only with Q2 yes", "the conflict card the agent cannot solve"),
}
for iid, (qid, quote, words) in PART.items():
    it = I[iid]
    assert quote in it["method"], (iid, quote)
    assert it["conditional"] == "" and "needs_question_for" not in it
    it["needs_question_for"] = {qid: words}
    log("%s needs_question_for" % iid, "new field {%r: %r}" % (qid, words))
# Not marked: R4-02 (a Q2 yes only moves hooks-site to the repository; nothing is lost with a no), R7-03 step 5
# (the undo of Q2's commits, not a check), R4-03 (needs no yes), R3b-08 and R0-04(b) (the Q2-no route).

# ---------- recompute runs and totals (make_v4 formulas, as fix7) ----------
for r in p["runs"]:
    ids = r["item_ids"]
    non_opt = round(sum(I[i]["cost_usd"] for i in ids if not I[i]["optional"]), 2)
    opt = round(sum(I[i]["cost_usd"] for i in ids if I[i]["optional"]), 2)
    assert (r["items_planned_usd"], r["optional_usd"]) == (non_opt, opt), r["id"]  # no cost changed in fix8
    r["usd"] = round(non_opt + r["retry_allowance_usd"], 2)
    r["stop_at_usd"] = 10.0 if r["id"] == "R6" else round(1.5 * r["usd"], 2)
non_opt_items = [i for i in p["items"] if not i["optional"]]
planned = round(sum(i["cost_usd"] for i in non_opt_items if not i["conditional"]), 2)
conditional_usd = round(sum(i["cost_usd"] for i in non_opt_items if i["conditional"]), 2)
optional_usd = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
optional_conditional = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2)
retry = round(sum(r["retry_allowance_usd"] for r in p["runs"]), 2)
reserve = t["reserve_usd"]
assert reserve == 15.0
ppr = round(planned + conditional_usd + retry + reserve, 2)
assert ppr == OLD["ppr"], ppr  # items only moved between planned and conditional
t.update(planned_usd=planned, conditional_usd=conditional_usd, optional_usd=optional_usd,
         optional_conditional_usd=optional_conditional, retry_allowance_usd=retry, planned_plus_reserve_usd=ppr,
         margin_usd=round(73.0 - ppr, 2), margin_to_outer_bound_usd=round(94.80 - ppr, 2))
log("totals", "planned %.2f -> %.2f, conditional %.2f -> %.2f, optional %.2f -> %.2f, optional_conditional %.2f -> "
    "%.2f; planned_plus_reserve %.2f unchanged" % (OLD["planned"], planned, OLD["conditional"], conditional_usd,
                                                   OLD["optional"], optional_usd, OLD["optional_conditional"],
                                                   optional_conditional, ppr))

# optional_note: every optional item and every owner-question item, with its question
DESC = {"R3b-07": "CAL-1d", "R4-07": "Podman on Linux", "R6-W11": "Podman on Windows",
        "R6-W17": "the Windows subscription", "R6-22": "X-10, two people", "R6-W21": "Windows voice",
        "R5c-15": "Find skills from anthropics/skills", "R6-W05": "long paths", "R6-W14": "Windows reserved names",
        "R0-12": "set-up commits", "R1-04": "skills from the repository", "R1-15": "our runbook on main",
        "R5c-18": "the conflict card"}
QRE = re.compile(r"^only if (Q\d+) is yes$")
opt_free = [i for i in p["items"] if i["optional"] and not i["conditional"]]
opt_q = [i for i in p["items"] if i["optional"] and i["conditional"]]
plan_q = [i for i in non_opt_items if QRE.match(i["conditional"] or "")]
part_q = [i for i in p["items"] if i.get("needs_question_for")]
assert all(QRE.match(i["conditional"]) for i in opt_q), [i["id"] for i in opt_q]


def qof(it):
    return QRE.match(it["conditional"]).group(1)


def names(items, with_q):
    parts = ["%s (%s%s)" % (i["id"], DESC[i["id"]], (", " + qof(i)) if with_q else "") for i in items]
    return ", ".join(parts[:-1]) + " and " + parts[-1] if len(parts) > 1 else parts[0]


plan_q_usd = round(sum(i["cost_usd"] for i in plan_q), 2)
part_qs = sorted({q for i in part_q for q in i["needs_question_for"]})
new_optional_note = (
    "Optional items that need no yes (%s) add about USD %.2f. Optional items that run only with the owner's yes add "
    "about USD %.2f: %s. Planned items that run only with the owner's yes (in conditional_usd, about USD %.2f): %s. "
    "Items with one part that needs a yes (needs_question_for): %s, all %s. R6-21 (critic calibration on Windows) "
    "was dropped in v4."
    % (", ".join("%s: %s" % (i["id"], DESC[i["id"]]) for i in opt_free), optional_usd, optional_conditional,
       names(opt_q, True), plan_q_usd, names(plan_q, True),
       ", ".join("%s (%s)" % (i["id"], DESC[i["id"]]) for i in part_q), " and ".join(part_qs)))
setv(t, "optional_note",
     "Optional items (R3b-07, R4-07, R6-W11, R6-W17: CAL-1d, Podman on Linux and Windows, the Windows subscription) "
     "add about USD 3.45; X-10 (R6-22, only if Q3 is yes) and Windows voice (R6-W21, only if Q8 is yes) add about "
     "USD 1.25 together. R6-21 (critic calibration on Windows) was dropped in v4.", new_optional_note)
log("totals.optional_note", "regenerated: names every optional item and every owner-question item with its question")

cond_ids = [i["id"] for i in non_opt_items if i["conditional"]]
setv(t, "totals_note",
     "planned_usd is the sum of cost_usd over non-optional, non-conditional items. conditional_usd (R3b-08, R5b-05, "
     "R5c-12) and the runs' retry allowances (retry_allowance_usd) are counted on top in planned_plus_reserve_usd, as "
     "if they all run. never_cut_usd sums every never-cut item, R3b-08 (conditional) included. hours = hours_runs "
     "(the runs) + hours_fixes (pre_step4_fixes).",
     "planned_usd is the sum of cost_usd over non-optional, non-conditional items. conditional_usd (%s: each runs "
     "only under a stated condition, some only with the owner's yes) and the runs' retry allowances "
     "(retry_allowance_usd) are counted on top in planned_plus_reserve_usd, as if they all run. optional_usd sums "
     "the optional items that need no yes; optional_conditional_usd the optional items that run only with the "
     "owner's yes. never_cut_usd sums every never-cut item, R3b-08 (conditional) included. hours = hours_runs "
     "(%.2f, the runs) + hours_fixes (%.1f, pre_step4_fixes) = %.2f."
     % (", ".join(cond_ids), t["hours_runs"], t["hours_fixes"], t["hours"]))
log("totals.totals_note", "regenerated: lists the conditional items (%s) and the hours sum" % ", ".join(cond_ids))

MONEY = ("Cap USD 73, more when needed (you said so on 20 Dec): at USD 73 every paid run pauses and you are asked, "
         "with what is left and its measured estimate; nothing passes USD 94.80 (your USD 100 less the USD 5.20 spent "
         "before step 4). Every figure comes from the spend ledgers, never from an estimate: the app's own ledger, the "
         "test benches' ledgers and tests/live/spend.json. Planned about USD %.2f (plus USD %.2f conditional and USD "
         "%.2f retry allowances) plus USD %.0f kept back for re-runs = about USD %.2f, which leaves USD %.2f under "
         "USD 73 and USD %.2f under USD 94.80.")
setv(p["overview"], "money",
     MONEY % (OLD["planned"], OLD["conditional"], OLD["retry"], reserve, OLD["ppr"], OLD["margin"], OLD["margin_outer"]),
     MONEY % (planned, conditional_usd, retry, reserve, ppr, t["margin_usd"], t["margin_to_outer_bound_usd"]))
log("overview.money", "regenerated: planned USD %.2f, conditional USD %.2f" % (planned, conditional_usd))

p["verification"]["v4_fix8"] = {"applied": applied}

with open(OUT, "w") as f:
    json.dump(p, f, indent=1, ensure_ascii=False)
    f.write("\n")

# ======================================== self-check on the written file ========================================
with open(OUT) as f:
    p = json.load(f)
I = {i["id"]: i for i in p["items"]}
t = p["totals"]
ids = set(I)
assert len(ids) == len(p["items"]) == 132

# every referenced id exists
refs = {
    "coverage.features": [x for f_ in p["coverage"]["features"] for x in f_["step4_items"]],
    "coverage.sources": [x for s in p["coverage"]["sources"] for x in s["step4_items"]],
    "never_cut_ids": t["never_cut_ids"],
    "draft_items": p["draft_items"],
    "windows.items_by_option": [x["item"] for x in p["windows"]["items_by_option"]],
    "runs.item_ids": [x for r in p["runs"] for x in r["item_ids"]],
}
for where, lst in refs.items():
    missing = [x for x in lst if x not in ids]
    assert not missing, (where, missing)

# every item in exactly one run, and in the run its 'run' field names
run_ids = refs["runs.item_ids"]
assert sorted(run_ids) == sorted(ids) and len(run_ids) == len(set(run_ids))
for r in p["runs"]:
    for x in r["item_ids"]:
        assert I[x]["run"] == r["id"], (x, r["id"])

# draft_items == ids with status 'draft' (item order)
assert p["draft_items"] == [i["id"] for i in p["items"] if i["status"] == "draft"]
assert "R6-W21" in p["draft_items"] and len(p["draft_items"]) == 53

# totals recompute exactly
for r in p["runs"]:
    ip = round(sum(I[x]["cost_usd"] for x in r["item_ids"] if not I[x]["optional"]), 2)
    op = round(sum(I[x]["cost_usd"] for x in r["item_ids"] if I[x]["optional"]), 2)
    assert r["items_planned_usd"] == ip and r["optional_usd"] == op, r["id"]
    assert r["usd"] == round(ip + r["retry_allowance_usd"], 2), r["id"]
    assert r["stop_at_usd"] == (10.0 if r["id"] == "R6" else round(1.5 * r["usd"], 2)), r["id"]
noi = [i for i in p["items"] if not i["optional"]]
c_planned = round(sum(i["cost_usd"] for i in noi if not i["conditional"]), 2)
c_cond = round(sum(i["cost_usd"] for i in noi if i["conditional"]), 2)
c_opt = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
c_optc = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2)
c_retry = round(sum(r["retry_allowance_usd"] for r in p["runs"]), 2)
c_ppr = round(c_planned + c_cond + c_retry + 15.0, 2)
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"]) == (c_planned, c_cond, c_opt, c_optc, c_retry, c_ppr)
assert t["margin_usd"] == round(73.0 - c_ppr, 2) and t["margin_to_outer_bound_usd"] == round(94.80 - c_ppr, 2)
assert t["outer_bound_usd"] == 94.8 and t["cap_usd"] == 73.0
order = [r["id"] for r in p["runs"]]
pos = {i["id"]: k for k, i in enumerate(p["items"])}
nc = sorted((i["id"] for i in p["items"] if i["never_cut"]), key=lambda x: (order.index(I[x]["run"]), pos[x]))
assert t["never_cut_ids"] == nc
assert t["never_cut_count"] == len(nc) and t["never_cut_usd"] == round(sum(I[x]["cost_usd"] for x in nc), 2)
assert t["hours_runs"] == round(sum(r["hours"] for r in p["runs"]), 2) == 42.75
assert t["hours_fixes"] == round(sum(f_["hours"] for f_ in p["pre_step4_fixes"]), 2) == 14.5
assert t["hours"] == round(t["hours_runs"] + t["hours_fixes"], 2) == 57.25
for txt in (t["hours_note"], p["questions"][[q["id"] for q in p["questions"]].index("Q10")]["question"]):
    assert "42.75" in txt and "14.5" in txt and "57.25" in txt, txt[:80]
    assert "about 57 hours" not in txt and "43 h" not in txt
assert "%.2f, the runs) + hours_fixes (%.1f" % (t["hours_runs"], t["hours_fixes"]) in t["totals_note"]
money = p["overview"]["money"]
for v in (c_planned, c_cond, c_retry, c_ppr, t["margin_usd"], t["margin_to_outer_bound_usd"]):
    assert "USD %.2f" % v in money, v
assert "USD %.2f" % c_opt in t["optional_note"] and "USD %.2f" % c_optc in t["optional_note"]
for i in p["items"]:
    if i["optional"] or QRE.match(i["conditional"] or "") or i.get("needs_question_for"):
        assert i["id"] in t["optional_note"], i["id"]
for i in p["items"]:
    m = QRE.match(i["conditional"] or "")
    if m:
        assert "%s (" % i["id"] in t["optional_note"] and m.group(1) in t["optional_note"]
for x in cond_ids:
    assert x in t["totals_note"]

# owner-question fields are well formed
qids = {q["id"] for q in p["questions"]}
for i in p["items"]:
    m = QRE.match(i["conditional"] or "")
    if m:
        assert m.group(1) in qids, i["id"]
    if "needs_question_for" in i:
        assert i["conditional"] == "" and set(i["needs_question_for"]) <= qids, i["id"]
        assert all(v and not re.search(r"\b(R\d|U-\d|S4-|W-\d|Q\d)", v) for v in i["needs_question_for"].values())
assert {i["id"]: i["conditional"] for i in p["items"] if QRE.match(i["conditional"] or "")} == {
    "R5c-15": "only if Q13 is yes", "R6-W05": "only if Q2 is yes", "R6-W17": "only if Q4 is yes",
    "R6-W14": "only if Q2 is yes", "R6-22": "only if Q3 is yes", "R6-W21": "only if Q8 is yes"}
for x in p["windows"]["items_by_option"]:
    m = QRE.match(I[x["item"]]["conditional"] or "")
    if m:
        assert x["A"] == x["C"] == "yes, only with %s" % m.group(1), x["item"]

# coverage derived fields follow the rule for every feature
for f_ in p["coverage"]["features"]:
    its = [I[x] for x in f_["step4_items"]]
    st = {i["status"] for i in its}
    fod = "" if not its else ("firm" if st == {"firm"} else "draft" if st == {"draft"} else "mixed")
    ranks = [i["cut_rank"] for i in its if i["cut_rank"] is not None]
    allc = bool(its) and all(i["optional"] or i["cut_rank"] is not None for i in its)
    assert (f_["firm_or_draft"], f_["lowest_cut_rank"], f_["all_cuttable"]) == (fod, min(ranks) if ranks else None,
                                                                              allc), f_["feature_id"]

# no live Q6/Q7; the fr-4b fallback is gone from R5c-19 and R4-03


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
bad = [s[:80] for s in walk(live) if re.search(r"\bQ[67]\b", s)]
assert not bad, bad
for x in ("R5c-19", "R4-03"):
    assert "fr-4b" not in I[x]["method"], x
    assert "if fr-4 cannot be used, this item is recorded as not tried" in I[x]["method"], x

# the fixes themselves
r4 = {r["id"]: r for r in p["runs"]}["R4"]
assert "Exception, only for R4-03's host-route tries" in r4["stops"][0]
assert "not R4's '.git write' stop" in I["R4-03"]["method"]
assert "for the session lead (open)" not in I["R4-03"]["unsure"] and "not planted on the host route" in I["R4-03"]["unsure"]
assert "X-04" not in I["R4-04"]["unsure"]
assert "5 to 8 U-108 runs" in r4["call_budget"]
assert I["R4-03"]["cost_basis"].endswith("Together USD 1.15 (0.75-1.6).")
assert "then R6-W11, then R6-W21." in {r["id"]: r for r in p["runs"]}["R6"]["stops"][1]
assert "dependencies folder (only with Q8, R6-W21)" in I["R6-W20"]["method"]
assert "which the uninstaller leaves" not in I["R7-03"]["method"]
assert "no voice folder made in step 4 is left" in I["R7-03"]["bar"]
assert "voice-before.txt" in I["R6-W21"]["method"]
assert "unless the owner wants it" not in I["R5c-13"]["method"]
assert "Session checks say what they noted and match what happened" in I["R1-20"]["bar"]
src = {s["source_id"]: s for s in p["coverage"]["sources"]}
assert src["S4-72"]["step4_items"] == src["U-024"]["step4_items"] == ["R6-W21"]
assert src["U-113"]["title"] == "Links in a linked project folder never write outside"
assert "R4-04 uses the folder variant" not in {q["id"]: q for q in p["questions"]}["Q2"]["default"]
assert "left to the owner's walk (Q8)" not in t["known_limits"][1]
assert list(p["verification"].keys())[-1] == "v4_fix8"

print(json.dumps({"applied": len(applied), "planned": c_planned, "conditional": c_cond, "optional": c_opt,
                  "optional_conditional": c_optc, "retry": c_retry, "planned_plus_reserve": c_ppr,
                  "margin73": t["margin_usd"], "margin_outer": t["margin_to_outer_bound_usd"],
                  "draft_items": len(p["draft_items"]), "never_cut": [len(nc), t["never_cut_usd"]],
                  "conditional_items": cond_ids, "optional_note": t["optional_note"]}, indent=1))
