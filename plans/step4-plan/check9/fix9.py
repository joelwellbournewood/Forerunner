#!/usr/bin/env python3
"""Plan stage after check 8: apply plan[0]-plan[12] (the parts that live in plan.v4.json) and the plan-side parts
of the lead's decisions D1-D14. Reads check9/backup/plan.v4.json and check9/backup/gen_v4_md.py, writes the live
plan.v4.json and gen_v4_md.py. Re-runnable: every edit asserts its old text in the backup copy first.
Run with python3 -I; afterwards python3 -I gen_v4_md.py rebuilds plan.v4.md.

Not done here (owner files, another stage): plan[8] (owner titles in owner/items-*.json), plan[11] (owner
coverage notes[2] and the links row), the owner coverage rows and plain questions of D1-D11, plain-cut-order's
saves_usd (D3), the page (D10, D12).
"""
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check9", "backup")
OUT = os.path.join(P, "plan.v4.json")
MD_SRC = os.path.join(B, "gen_v4_md.py")
MD_OUT = os.path.join(P, "gen_v4_md.py")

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
YES = re.compile(r"^only if (Q\d+) is yes$")


def rep(obj, key, old, new):
    """Replace old by new in obj[key]; old must occur exactly once."""
    n = obj[key].count(old)
    assert n == 1, (key, n, old[:90])
    obj[key] = obj[key].replace(old, new, 1)


def setv(obj, key, old, new):
    """Set obj[key] to new; its current value must equal old."""
    assert obj[key] == old, (key, obj[key] if not isinstance(obj[key], str) else obj[key][:160])
    obj[key] = new


def log(where, what):
    applied.append({"where": where, "what": what})


def half_up(x):
    return float(Decimal(str(x)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def stop_at(run_id, usd):
    return 10.0 if run_id == "R6" else float((Decimal(str(usd)) * Decimal("1.5")).quantize(Decimal("0.01"),
                                                                                         rounding=ROUND_HALF_UP))


# ---------- money figures before any change ----------
OLD = {"planned": 40.72, "conditional": 1.5, "retry": 5.0, "optional": 3.35, "optional_conditional": 1.35,
       "ppr": 62.22, "margin": 10.78, "margin_outer": 32.58}
assert (t["planned_usd"], t["conditional_usd"], t["retry_allowance_usd"], t["optional_usd"],
        t["optional_conditional_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(OLD.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (42.75, 14.5, 57.25)
assert list(p["verification"].keys())[-1] == "v4_fix8"
assert "R5c-22" not in I and len(I) == 132

# =====================================================================================================
# D1 / plan[0]: the voice folder is recorded in R6-W01's set-up; R6-W13's uninstall; R6-W20; R7-03; Q9
# =====================================================================================================
w01 = I["R6-W01"]
rep(w01, "method",
    "save `cmdkey /list` names to C:\\FrTest\\logs\\cred-names-before.txt (names only).",
    "save `cmdkey /list` names to C:\\FrTest\\logs\\cred-names-before.txt (names only). Then, still before the "
    "test MSI is installed, list the owner's install's dependencies\\voice folder into "
    "C:\\FrTest\\logs\\voice-before.txt (`dir /s \"<install>\\dependencies\\voice\"`, or the line 'not there'; "
    "<install> is the folder of the owner's own build, C:\\Program Files\\Forerunner by default): R6-W13, R6-W21 "
    "and R7-03 step 6 read this record, because the test build is installed over the owner's build, which keeps "
    "that folder's downloads, and an uninstall deletes them (docs/setup-guide.md:421-423).")
setv(w01, "evidence", "Screenshots of each prompt, both log files, timings, Task Manager screenshot.",
     "Screenshots of each prompt, both log files, timings, Task Manager screenshot, "
     "C:\\FrTest\\logs\\voice-before.txt.")
assert "docs/setup-guide.md:421-423" not in w01["sources"]
w01["sources"].insert(2, "docs/setup-guide.md:421-423")
log("R6-W01 method, evidence, sources (plan[0], D1)",
    "the owner's install's dependencies\\voice folder is listed into C:\\FrTest\\logs\\voice-before.txt in the "
    "set-up, before the test MSI is installed, next to the %APPDATA% backup; R6-W13, R6-W21 and R7-03 read it")

w13 = I["R6-W13"]
rep(w13, "method", "(3) Settings -> Apps -> Forerunner -> Uninstall. Check that",
    "(3) Settings -> Apps -> Forerunner -> Uninstall (for the voice folder, see below). Check that")
rep(w13, "method", "(4) Reinstall and see the projects come back.",
    "(4) Reinstall and see the projects come back. The uninstall in (3) removes <install>\\dependencies, "
    "including any voice download (docs/setup-guide.md:421-423; U-067). If C:\\FrTest\\logs\\voice-before.txt "
    "(R6-W01) shows a voice folder, (3) waits for the owner, who chooses one: a copy kept in "
    "C:\\FrTest\\backup\\voice (several GB) and put back into <install>\\dependencies\\voice after (4), or (3) and "
    "(4) skipped and recorded as not tried.")
rep(w13, "bar", "Uninstall matches setup-guide.md:414-438.",
    "Uninstall matches setup-guide.md:414-438. If voice-before.txt showed a voice folder, it is back in "
    "<install>\\dependencies\\voice after (4), or (3) and (4) were skipped by the owner's choice.")
setv(w13, "evidence", "Screenshots, dir outputs, msiexec log if run with /l*v.",
     "Screenshots, dir outputs, msiexec log if run with /l*v; voice-before.txt, the owner's choice for the voice "
     "folder and a listing of <install>\\dependencies\\voice after (4).")
w13["sources"].insert(4, "docs/setup-guide.md:421-423")
log("R6-W13 method, bar, evidence, sources (plan[0], D1)",
    "says its uninstall removes <install>\\dependencies with any voice download; if voice-before.txt shows a voice "
    "folder the uninstall waits for the owner: a copy in C:\\FrTest\\backup\\voice put back after the reinstall, "
    "or the uninstall and reinstall skipped (not tried)")

w20 = I["R6-W20"]
rep(w20, "method",
    "the test MSI installed over his build and his old build reinstalled; the DevTools port on the test install "
    "(CI and development use only, devtools.rs);",
    "the test MSI installed over his build and his old build reinstalled; the uninstall and reinstall cycle of the "
    "test install (W-13; the uninstall removes <install>\\dependencies, including any voice download: if "
    "C:\\FrTest\\logs\\voice-before.txt shows a voice folder, R6-W13 waits for the owner's choice between a copy "
    "kept in C:\\FrTest\\backup\\voice and put back, or skipping that uninstall); the DevTools port on the test "
    "install (CI and development use only, devtools.rs; opened only for the walk, closed in R7-03);")
rep(w20, "method", "Focus or Do Not Disturb (W-12);", "Focus (Do Not Disturb) turned off, so notifications show (W-12);")
rep(w20, "method", "`subst X:` (W-04, undo `subst X: /D`);",
    "a drive letter pointed at a folder, `subst X:` (W-04, undo `subst X: /D`);")
rep(w20, "method", "the W-13 reinstall cycle; ", "")
rep(w20, "method", "a standard Windows account (W-18);",
    "using a standard Windows account, only one that already exists (W-18);")
log("R6-W20 method (plan[0], D1, D9)",
    "the W-13 uninstall and reinstall cycle says the uninstall removes <install>\\dependencies with any voice "
    "download and names the owner's choice; DevTools port: open only for the walk; Focus turned off; a drive letter "
    "pointed at a folder; a standard account only if one exists")

w21 = I["R6-W21"]
rep(w21, "method",
    "Before the install, record whether the test install's dependencies\\voice folder already exists (a listing "
    "into C:\\FrTest\\logs\\voice-before.txt): the test build is installed over the owner's build and a reinstall "
    "keeps the downloads (U-067, UPDATE-LOG.md:3722-3723), so the owner's own voice download may already be there. "
    "R7-03 step 6 uses this record.",
    "Read R6-W01's record C:\\FrTest\\logs\\voice-before.txt, taken before the test MSI was installed: the test "
    "build is installed over the owner's build and a reinstall keeps the downloads (U-067, UPDATE-LOG.md:3722-3723), "
    "so the owner's own voice download may already be there (put back after R6-W13 if that uninstall ran). R7-03 "
    "step 6 reads the same record.")
rep(w21, "evidence",
    " The record of whether the voice folder was there before the install (C:\\FrTest\\logs\\voice-before.txt).",
    " R6-W01's record of whether the voice folder was there before step 4 (C:\\FrTest\\logs\\voice-before.txt).")
rep(w21, "unsure",
    "whether the owner's own voice download is already in that folder (then the install may reuse it, which is "
    "recorded with the result).",
    "whether voice-before.txt shows the owner's own voice download (then the install may reuse it, which is "
    "recorded with the result).")
log("R6-W21 method, evidence, unsure (plan[0], D1)",
    "its own 'record before the install' removed; it reads R6-W01's voice-before.txt")

r703 = I["R7-03"]
rep(r703, "method",
    "6) If R6-W21 ran: if R6-W21's record says the test install's dependencies\\voice folder did not exist before "
    "step 4, remove it if it is still there; if it existed (the owner's own voice download), leave it and tell the "
    "owner. The folder can outlast step 4 because a reinstall over a build keeps the downloads; only a real "
    "uninstall removes <install>\\dependencies (U-067, UPDATE-LOG.md:3722-3723).",
    "6) The voice folder, by R6-W01's record C:\\FrTest\\logs\\voice-before.txt: if it shows no dependencies\\voice "
    "folder before step 4 and R6-W21 made one, remove it if it is still there; if it shows one (the owner's own "
    "voice download), check that it is there (put back from C:\\FrTest\\backup\\voice after R6-W13, if that "
    "uninstall ran), leave it and tell the owner. A reinstall over a build keeps the downloads; only a real "
    "uninstall removes <install>\\dependencies (U-067, UPDATE-LOG.md:3722-3723), which is why R6-W13 keeps a copy "
    "or skips its uninstall.")
rep(r703, "method", "keep C:\\FrTest\\backup until the owner has opened his own app and seen his projects.",
    "keep C:\\FrTest\\backup (with the voice copy, if R6-W13 made one) until the owner has opened his own app, seen "
    "his projects and, if he had voice, seen his voice folder back.")
rep(r703, "bar",
    ", and, if R6-W21 ran, no voice folder made in step 4 is left (one that was there before step 4 stays, and the "
    "owner is told).",
    ", and the install's dependencies\\voice folder agrees with R6-W01's voice-before.txt: one that was there before "
    "step 4 is there (put back after R6-W13 if its uninstall ran) and the owner is told; one that R6-W21 made in "
    "step 4 is gone.")
log("R7-03 method steps 6-7 and bar (plan[0], D1)",
    "step 6 and the bar read R6-W01's voice-before.txt; a pre-existing voice folder must be there again (put back "
    "after R6-W13's uninstall), one made by R6-W21 is removed; the voice copy in C:\\FrTest\\backup is kept until "
    "the owner's voice folder is back")

OLD_Q9 = Q["Q9"]["question"]
setv(Q["Q9"], "question", OLD_Q9,
     "May step 4 make each of these changes on your PC (each has its undo in R7-03, and you can refuse any one; "
     "R6-W20 records your answers): sleep setting; Remote Control on and C:\\FrTest shared; C:\\FrTest itself; the "
     "FORERUNNER_HOME user variable; Credential Manager entries under forerunner-step4; the test MSI installed over "
     "your build and your old build reinstalled; the uninstall and reinstall cycle of the test install (R6-W13: the "
     "app is removed and put back; your projects, settings and keys stay, but the uninstall also deletes what was "
     "downloaded into the install folder, such as voice; if you have voice there, you choose first: a copy kept and "
     "put back, or that uninstall skipped); the DevTools port on the test install (a local connection that lets the "
     "test drive the app's window; opened only during the walk and closed at the end; while it is open, any program "
     "on your PC could drive the window); Docker Desktop switched to Windows containers and back (W-07); the runner "
     "image removed, if W-07's download must be seen; Focus (Do Not Disturb) turned off, so notifications show "
     "(W-12); a drive letter pointed at a folder (subst X:, W-04); a folder in your OneDrive (W-19); the firewall "
     "rule removed and re-added (W-10); Podman (W-11); using a standard Windows account, if you already have one "
     "(W-18); the voice download in the test install's folder, only with Q8 (R6-W21)?")
setv(Q["Q9"], "default",
     "No changes beyond the ones you approve; an item whose change you refuse is recorded as not tried.",
     "If you don't answer now, I show you this list again before the Windows set-up starts and make only the "
     "changes you approve then. A check whose change you refuse is recorded as not tried.")
log("questions[Q9] (plan[0], D1, D9, D11)",
    "adds the uninstall and reinstall cycle of the test install and the DevTools port, each with a plain "
    "description; Focus turned off so notifications show; a drive letter pointed at a folder; a standard account "
    "only if one exists; default: the list is shown again before the Windows set-up")

# =====================================================================================================
# D2 / plan[1]: every item that needs 'Book swap shelf' runs on fr-4 only
# =====================================================================================================
FR4_ONLY = ("profile /home/frp/fr-4 only: the fresh profile of R2-05's fallback has no project that holds "
            "forerunner-sandbox")
r401 = I["R4-01"]
rep(r401, "method",
    "Step 10's task runs in the Book swap shelf project (forerunner-sandbox) so step 12's pull request can be read.",
    "Step 10's task runs in the Book swap shelf project (forerunner-sandbox) so step 12's pull request can be read, "
    "on profile /home/frp/fr-4 only: if R2-05's fallback has moved R4 to the fresh profile /home/frp/fr-4b, which "
    "has no project that holds forerunner-sandbox, step 10 and steps 11-12, which read its task's result, are "
    "recorded as not tried; the rest of R4-01 runs on fr-4b.")
r402 = I["R4-02"]
rep(r402, "method",
    "With Q2 yes the hooks-site/ files may instead sit on forerunner-sandbox's main and the tasks run in R1's 'Book "
    "swap shelf' project, which holds that repository.",
    "With Q2 yes the hooks-site/ files may instead sit on forerunner-sandbox's main and the tasks run in R1's 'Book "
    "swap shelf' project, which holds that repository; this Q2-yes route runs on profile /home/frp/fr-4 only: on "
    "the fresh profile of R2-05's fallback no project holds forerunner-sandbox, so there the Q2-yes route is "
    "recorded as not tried and the tasks run in an app-made project 'hooks-site', as with Q2 no.")
r516 = I["R5c-16"]
rep(r516, "method", "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback).",
    "On the installed Linux app (" + FR4_ONLY + ", so there 'New project' with that link would make a new project "
    "on forerunner-sandbox with the test token; if fr-4 cannot be used, this item is recorded as not tried).")
r518 = I["R5c-18"]
rep(r518, "method",
    "Linux steps only: rebase conflict card (only with Q2 yes),",
    "Linux steps only: rebase conflict card (only with Q2 yes, and only on fr-4: it needs a task of 'Book swap "
    "shelf', and on the fresh profile of R2-05's fallback no project holds forerunner-sandbox, so there it is "
    "recorded as not tried),")
rep(r518, "method",
    "U-028: only with Q2 yes, because it needs runner writes on forerunner-sandbox: the conflicting own commit on a "
    "task branch that X-04 describes",
    "U-028: only with Q2 yes and only on profile /home/frp/fr-4 (a task of 'Book swap shelf'), because it needs "
    "runner writes on forerunner-sandbox: a conflicting commit of the runner's own on a task branch, as X-04 "
    "describes,")
rep(r518, "unsure", "with Q2 no it is not tried.", "with Q2 no, or on fr-4b, it is not tried.")
r205 = I["R2-05"]
rep(r205, "method",
    "If the raise cannot be confirmed, the later runs (R3b, R4, R5c) move to a fresh profile /home/frp/fr-4b.",
    "If the raise cannot be confirmed, the later runs (R3b, R4, R5c) move to a fresh profile /home/frp/fr-4b. On "
    "fr-4b no project holds forerunner-sandbox, so the steps that need 'Book swap shelf' are recorded as not tried "
    "there: R4-01 steps 10-12, R4-02's Q2-yes route (its tasks then run in an app-made project, as with Q2 no), "
    "R4-03, R5c-16, R5c-18's rebase conflict card (U-028) and R5c-19.")
r2 = RUNS["R2"]
setv(r2["stops"], 2, "The cap raise cannot be confirmed: continue the later runs on a fresh profile /home/frp/fr-4b.",
     "The cap raise cannot be confirmed: continue the later runs on a fresh profile /home/frp/fr-4b (R2-05 lists "
     "the steps that need 'Book swap shelf' and so stay untried there).")
r4 = RUNS["R4"]
rep(r4, "setup", "the Book swap shelf project for U-114 step 10;",
    "the Book swap shelf project for U-114 step 10 (on fr-4 only; see R2-05 for fr-4b);")
r5c = RUNS["R5c"]
rep(r5c, "setup", "Same profile (or fr-4b).",
    "Same profile (or fr-4b after R2-05's fallback; R5c-16, R5c-18's rebase conflict card and R5c-19 need 'Book "
    "swap shelf' and run on fr-4 only).")
log("R4-01, R4-02, R5c-16, R5c-18 methods; R2-05 method; runs R2 stops[2], R4 setup, R5c setup (plan[1], D2)",
    "R4-01 step 10 (and steps 11-12 that read it), R4-02's Q2-yes route, R5c-16 and R5c-18's conflict card run on "
    "fr-4 only; on fr-4b they are recorded as not tried (R5c-16 would make a project on forerunner-sandbox); R2-05 "
    "lists the steps the fallback leaves untried")

# =====================================================================================================
# D3 / plan[2]: cut ranks of R1-14 and R1-16, R1-11's cut part, the cut order's rank 9
# =====================================================================================================
setv(I["R1-14"], "cut_rank", None, 9)
setv(I["R1-16"], "cut_rank", None, 9)
assert "cut_part" not in I["R1-11"]
I["R1-11"]["cut_part"] = {"rank": 9, "part": "stopping a chat answer midway"}
rep(I["R1-11"], "method", "Lines 14, 16, 17.",
    "Lines 14, 16, 17. Line 16 (stop an answer) is this item's cut part: it is cut at cut-order rank 9 if money "
    "runs short; lines 14 and 17 are not cut.")
co = {c["rank"]: c for c in t["cut_order"]}
setv(co[9], "items", "R1 lines 16, 20, 26-27", "R1-14, R1-16, R1-11 (line 16 only)")
co[9]["saves_usd"] = round(I["R1-14"]["cost_usd"] + I["R1-16"]["cost_usd"], 2)
co[9]["saves_note"] = "R1-14 and R1-16 in full, plus a small part of R1-11: one chat answer stopped midway"
assert co[4]["items"] == "R5c-04" and co[4]["what"] == "the six other specialists cut to three"
co[4]["saves_usd"] = round(I["R5c-04"]["cost_usd"] / 2, 2)
co[4]["saves_note"] = "cut to three of six specialists: about half of R5c-04"
rep(I["R5c-04"], "method", "(cut step 6 in the cut order)", "(rank 4 in the cut order)")
setv(FEAT["S4-41"], "note", "",
     "Only R1-11's line 16 tests it, and that line is R1-11's cut part (cut_part, cut order rank 9); R1-11's other "
     "lines are not cut.")
log("R1-14, R1-16 cut_rank; R1-11 cut_part and method; totals.cut_order[rank 4, rank 9]; R5c-04 method; "
    "coverage.features[S4-41].note (plan[2], D3)",
    "cut_rank null -> 9 on R1-14 and R1-16; R1-11 gets cut_part {rank 9, 'stopping a chat answer midway'}; rank 9 "
    "items 'R1 lines 16, 20, 26-27' -> 'R1-14, R1-16, R1-11 (line 16 only)', saves_usd 0.65; rank 4 saves_usd 0.40 "
    "(cut to three of six); R5c-04's stale '(cut step 6 in the cut order)' -> '(rank 4 in the cut order)'")

# =====================================================================================================
# D4 / plan[3]: new R5c-22 (switch Off, plan-card skills survive a restart, local skill); R5c-15 trimmed;
# R1-07 judges the plan card's Skills lines
# =====================================================================================================
r515 = I["R5c-15"]
setv(r515, "feature", "Project skills, Use in, On and Off, Find skills from anthropics/skills, skills on the plan "
     "card, late skills",
     "Find skills from anthropics/skills: fetch pdf for the coder of one project (U-099 steps 8-11)")
rep(r515, "method", "Steps 8-11 only (an 'Invoices' project, Find skills from anthropics/skills, pdf); the other "
    "steps ran in R1.",
    "Steps 8-11 only (an 'Invoices' project, Find skills from anthropics/skills, pdf). Steps 5-7 and 13-18 run in "
    "R5c-22 with a local skill, whatever Q13 says; steps 1-4 and a skill switched on mid-session are R1-04's; step "
    "12 and steps 19-21 are not walked as written.")
setv(r515, "bar",
     "The exact log lines ('Skills for this run, from anthropics/skills at <7 characters>: pdf.'). The writer's run "
     "lists no skill. The card's 'Skills:' lines survive a restart. Off stops new runs from listing the skill.",
     "Step 8: Find skills lists 'anthropics/skills' under 'Sources you trust', with 'Not read yet.' or when it was "
     "last read. Step 9: a search for 'pdf' shows pdf, 'from anthropics/skills', what it does and its license. Step "
     "10: with Use in set to Invoices and only the coder, Fetch says Fetched, and the Skills group shows pdf, 'From "
     "anthropics/skills, version <7 characters>', On, 'Used in: Invoices: the coder (not on the cloud runner yet)'. "
     "Step 11: the coder's run says 'Skills for this run, from anthropics/skills at <the same 7 characters>: pdf.' "
     "and the writer's run lists no skill.")
setv(r515, "cost_basis", "USD 2-3 (about 8 tasks; J3 measured USD 0.41 for its part).",
     "USD 0.3 (0.2-0.5): two tasks in Invoices (step 11: a coder task that fills a PDF form and a writer task), each "
     "at step P's coder run (avg 0.059) plus critic review (avg 0.065), times 1.3-1.5; the search and the fetch "
     "make no model call (docs/user-guide.md:2357-2380).")
setv(r515, "unsure", "Step 19's chat part depends on whether the chat reads the skill ('the model decides').",
     "Whether anthropics/skills still offers a skill named pdf; if not, the nearest skill the search finds is used "
     "and named in the record.")
r515["sources"].insert(1, "docs/user-guide.md:2357-2380")
log("R5c-15 feature, method, bar, cost_basis, unsure, sources (plan[3], D4)",
    "bar trimmed to U-099 steps 8-11 (Find skills, fetch, Use in, the coder's log line); cost basis rewritten for "
    "its two tasks (USD 0.3); steps 5-7 and 13-18 moved to R5c-22")

R5C22 = {
    "id": "R5c-22",
    "run": "R5c",
    "area": "Skills",
    "feature": "Switch a skill Off, and the skills on the plan card survive a restart",
    "why_at_risk": "U-099's switch Off (steps 5-7) and the plan card's 'Skills:' lines kept across a restart and a "
                   "split (steps 13-18) have never been walked on the installed app; they sat in R5c-15, which runs "
                   "only with a yes to Q13 (default no). Step P's F20 (a late skill missing its planned task) showed "
                   "that the plan card's skill list can go wrong.",
    "method": "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback). A small local "
              "project 'Skill switch' linked to a folder on this computer (after R0-15, as R5c's other local "
              "projects), with two skills in the folder's own .claude/skills: release-notes ('Every change adds one "
              "line to CHANGES.md: the date, then what changed.') and notes-style ('Notes are short lines that start "
              "with a dash.'). A project that is a folder on this computer reads its own .claude/skills from disk "
              "(docs/user-guide.md:2203-2211), so no GitHub repository, no test token and no fetch are needed. Every "
              "task is a one-line change.\n\n"
              "U-099 steps 5-7 (docs/status/UPDATE-LOG.md:3216-3227), with release-notes: (5) in Extensions -> "
              "Skills, press its switch so it reads Off; a run that starts after lists no skill. (6) A skill switched "
              "on while a session runs is R1-04's (R1 lines 5 and 7) and is not repeated here. (7) With release-notes "
              "On, add two coder tasks and start a session; while the first one runs, switch it Off: the second task "
              "lists no skill.\n\n"
              "U-099 steps 13-18 (docs/status/UPDATE-LOG.md:3243-3267), with this folder project in place of the "
              "repository: (13) both skills On; Extensions lists them under the project, each 'Used in: <project>: "
              "every agent'. (14) Give the project a short brief with three one-line tasks (two notes tasks for the "
              "writer, one coder task): the plan card has a 'Skills:' line under each task the plan gave a skill, for "
              "example 'Skills: notes-style', and no line under a task it gave none. (15) Approve and start; after "
              "the first task press 'Stop after this task', so the others wait. A task the card gave notes-style has "
              "'Skills: notes-style' as its drawer's first line, and its run's log names notes-style. (16) Quit from "
              "the tray and start the app again: the drawer still says 'Skills: notes-style'. (17) Split a waiting "
              "task the plan gave notes-style (the suggestion card, or ask chat): each part says 'Skills: "
              "notes-style' and no more. (18) Get one more writer task planned with notes-style only; before it "
              "starts, switch notes-style Off, then start it.",
    "bar": "Step 5: after the switch reads Off, the next run's log lists no skill. Step 7: the second task of that "
           "session lists no skill. Step 14: a 'Skills:' line under each task the plan gave a skill and none under a "
           "task it gave none. Step 15: the drawer's first line under its header is 'Skills: notes-style' and the "
           "run's log names notes-style. Step 16: after the quit and restart the drawer still says 'Skills: "
           "notes-style'. Step 17: each part says 'Skills: notes-style', not 'Skills: notes-style, release-notes'. "
           "Step 18: the log says 'notes-style is not switched on for the writer now, so this run goes without it.' "
           "and the brief lists no skill.",
    "evidence": "Session logs; screenshots of Extensions after each switch, of the plan card, and of the drawer "
                "before and after the restart and the split.",
    "cost_usd": 0.15,
    "cost_range": "0.1-0.25",
    "cost_basis": "USD 0.15 (0.1-0.25): about six short paid steps on one-line files: two coder runs (step 7), one "
                  "plan (step 14), one task run (step 15; the others wait), and one added writer task planned and "
                  "started (step 18), each about USD 0.015-0.04 with its review, below step P's coder runs (0.029-"
                  "0.131 plus review) because each change is one line. The switches, the restart (step 16) and the "
                  "split's chat turn (step 17) cost nothing or a fraction of a cent (E1: 18 chat turns for USD "
                  "0.0103). Step 6 is not repeated (R1-04 switches a skill on mid-session).",
    "platform": "linux",
    "status": "draft",
    "covers": ["S4-30"],
    "from": ["U-099"],
    "sources": ["docs/status/UPDATE-LOG.md:3216-3227 (U-099 steps 5-7)",
                "docs/status/UPDATE-LOG.md:3243-3267 (U-099 steps 13-18)",
                "docs/status/UPDATE-LOG.md:2944 (U-099)",
                "docs/user-guide.md:2203-2211",
                "map-appchecks.json U-099"],
    "never_cut": False,
    "optional": False,
    "cut_rank": None,
    "unsure": "U-099 writes steps 13-18 for a repository project; a folder project is expected to show the same "
              "card, drawer and log lines, but the words that name where its skills come from are read on the "
              "screen, not known beforehand. The plan chooses which tasks get notes-style ('the model chooses'); if "
              "none gets it, ask once in chat for a writer task that uses it.",
    "conditional": "",
    "never_cut_reason": "",
}
ids_order = [i["id"] for i in p["items"]]
assert p["draft_items"] == [i["id"] for i in p["items"] if i["status"] == "draft"] and len(p["draft_items"]) == 53
p["items"].insert(ids_order.index("R5c-21") + 1, R5C22)
p["draft_items"] = [i["id"] for i in p["items"] if i["status"] == "draft"]
assert len(p["draft_items"]) == 54 and "R5c-22" in p["draft_items"]
I["R5c-22"] = R5C22
assert r5c["item_ids"][-1] == "R5c-21"
r5c["item_ids"].append("R5c-22")
FEAT["S4-30"]["step4_items"].append("R5c-22")
setv(SRC["S4-30"], "step4_items", ["R1-04", "R3b-03", "R5c-15"], ["R1-04", "R3b-03", "R5c-15", "R5c-22"])
setv(SRC["U-099"], "step4_items", ["R1-04", "R5c-15"], ["R1-04", "R1-07", "R5c-15", "R5c-22"])
setv(SRC["U-099"], "note", "",
     "Steps 1-4 and a skill switched on mid-session: R1-04 (R1). The plan card's Skills lines in R1: R1-07. Steps "
     "5-7 and 13-18: R5c-22, with a local skill. Steps 8-11: R5c-15, only if Q13 is yes. Step 12 (it needs a new "
     "upstream commit) and steps 19-21 are not walked as written.")
rep(Q["Q13"], "why", "Without a yes, R5c-15 steps 8-11 are not tried,",
    "Switching a skill off and the plan card's skills run either way (R5c-22, with a local skill). Without a yes, "
    "R5c-15 steps 8-11 are not tried,")
log("items: new R5c-22 (after R5c-21), runs[R5c].item_ids, coverage.features[S4-30], coverage.sources[S4-30, U-099], "
    "questions[Q13].why (plan[3], D4)",
    "R5c-22 'Switch a skill Off, and the skills on the plan card survive a restart': U-099 steps 5-7 and 13-18 with "
    "a local skill in a folder project (no test token, no fetch), USD 0.15 (0.1-0.25), draft, linux, unconditional, "
    "covers S4-30, from U-099; R5c's hours stay 5")

r107 = I["R1-07"]
setv(r107, "bar",
     "0 tasks sent back for a file only a sibling task's unmerged pull request holds. The sitemap and README task "
     "either depends on the page tasks or carries the X-6 wait shown in Details.",
     "0 tasks sent back for a file only a sibling task's unmerged pull request holds. The sitemap and README task "
     "either depends on the page tasks or carries the X-6 wait shown in Details. The plan card's 'Skills:' lines "
     "(line 2) name house-style and release-notes, each under at least one task (U-099 step 14: the model chooses "
     "which tasks).")
setv(r107, "from", ["CAL-3b", "X-09"], ["CAL-3b", "X-09", "U-099"])
r107["sources"].append("docs/status/UPDATE-LOG.md:3247-3254 (U-099 step 14)")
log("R1-07 bar, from, sources (D4)",
    "the bar also judges the plan card's 'Skills:' lines (R1 line 2: house-style and release-notes), at no extra "
    "cost; U-099 added to from and to sources[U-099]")

# =====================================================================================================
# D5 / page[0], plan[6]: yes-checks count as if yes; R6's drop order
# =====================================================================================================
for iid in ("R6-W17", "R6-22", "R6-W21"):
    setv(I[iid], "optional", True, False)
    assert YES.match(I[iid]["conditional"]), iid
assert I["R6-W17"]["cut_rank"] == 7
setv(I["R6-W17"], "feature", "Settings switched to the Claude subscription and one task run on Windows (G item 6, "
     "optional)", "Settings switched to the Claude subscription and one task run on Windows (G item 6, only if Q4 is "
     "yes)")
setv(WIN["R6-W17"], "title", "Settings switched to the Claude subscription and one task run on Windows (G item 6, "
     "optional)", I["R6-W17"]["feature"])
setv(SRC["W-17"], "title", "Settings switched to the Claude subscription and one task run on Windows (G item 6, "
     "optional)", I["R6-W17"]["feature"])
setv(WIN["R6-22"], "title", "Two people working together: the Linux app and the Windows app on forerunner-sandbox "
     "(optional)", "Two people working together: the Linux app and the Windows app on forerunner-sandbox (only if Q3 "
     "is yes)")
setv(WIN["R6-W21"], "title", "Voice on the owner's PC installs and works (optional, only with Q8)",
     "Voice on the owner's PC installs and works (only if Q8 is yes)")
stops6 = RUNS["R6"]["stops"]
rep(stops6, 1,
    "Optional Windows items start only while Windows spend plus their 1.5x stays at or below USD 10; drop R6-22 "
    "first, then R6-W11, then R6-W21.",
    "Windows checks that are optional or need your yes start only while Windows spend plus their 1.5x stays at or "
    "below USD 10; drop R6-22 first, then R6-W11, then R6-W17, then R6-W21.")
log("R6-W17, R6-22, R6-W21 optional; R6-W17 feature; windows.items_by_option titles; coverage.sources[W-17].title; "
    "runs[R6].stops[1] (page[0], plan[6], D5)",
    "optional true -> false on R6-W17, R6-22 and R6-W21 (they stay 'only if Qn is yes', counted as if the owner "
    "says yes; R6-W17 keeps cut_rank 7); '(optional)' titles -> '(only if Qn is yes)'; R6's drop order is R6-22, "
    "R6-W11, R6-W17, R6-W21 for checks that are optional or need a yes")

# =====================================================================================================
# D6: plan[4], plan[5], plan[7] (via the recompute), plan[9] (classify), plan[10], plan[12]
# =====================================================================================================
setv(Q["Q3"], "why", "Working together with another person (S4-67, X-10) has never been seen on the real model.",
     "Working together with another person (S4-67, X-10) has never been seen on the real model. With a yes, R6-22 "
     "runs it (about USD 1.2, counted in the plan's total as if you say yes).")
setv(Q["Q3"], "default", "Not tested; the automated two-people journey stands in. About USD 1.2 if yes.",
     "Not tested; the automated two-people journey stands in.")
rep(Q["Q4"], "why", "was last checked on 20 Oct.",
    "was last checked on 20 Oct. With a yes, R6-W17 runs it (about USD 0.10, counted in the plan's total as if you "
    "say yes).")
rep(Q["Q8"], "why", "(the download is several gigabytes).",
    "(the download is several gigabytes; about USD 0.05, counted in the plan's total as if you say yes).")
log("questions[Q3], questions[Q4], questions[Q8] (plan[4], D5)",
    "Q3 why names R6-22 and Q4 why names R6-W17; each yes-check's cost is said to be counted as if the owner says yes")

setv(RUNS["R6"], "plain",
     "Install and use the Windows build on your own PC: install and warnings, keys in Windows' own safe, no Git, odd "
     "folder names, long paths, line endings, Docker Desktop and git's read-only line with Windows' extra names, the "
     "firewall prompt, Quit and the tray, installing over an older copy, a real small project, the two money stops, "
     "and file names Windows cannot hold.",
     "Install and use the Windows build on your own PC: install and warnings, keys in Windows' own safe, no Git, odd "
     "folder names, line endings, Docker Desktop and git's read-only line with Windows' extra names, the firewall "
     "prompt, Quit and the tray, installing over an older copy, a real small project and the two money stops. Each "
     "only with your yes: long paths and file names Windows cannot hold (the set-up files question), your Claude "
     "subscription, two people working together, and voice.")
setv(r5c, "plain",
     "The features the real project did not reach: a refused key, fixing the task list by chat, the web pages "
     "setting, the six other specialists, hand-over after failures, autonomy levels, GitHub hanging, a crashing "
     "server, helpers, very long replies, skills from anthropics/skills, and a few smaller screens and settings.",
     "The features the real project did not reach: a refused key, fixing the task list by chat, the web pages "
     "setting, the six other specialists, hand-over after failures, autonomy levels, GitHub hanging, a crashing "
     "server, helpers, very long replies, switching a skill off, and a few smaller screens and settings; Find skills "
     "from Anthropic's skills only with your yes.")
log("runs[R6].plain, runs[R5c].plain (plan[5], D6)",
    "the yes-checks are listed apart with their condition (long paths and file names Windows cannot hold only with "
    "the set-up files yes; Find skills from Anthropic's skills only with a yes); R5c lists switching a skill off")

w14 = I["R6-W14"]
rep(w14, "method", "(a GitHub write in step 4; undo it at the end)",
    "(a GitHub write in step 4; undone by a reverting commit right after this check, as above)")
assert "undo it by a reverting commit right after the check" in I["R6-W05"]["method"]
r012 = I["R0-12"]
rep(r012, "method",
    "Each file on main is undone in R7-03 by a reverting commit on main, never a force-push or a history rewrite;",
    "R0-12's own files on main and R1 line 25's runbook (docs/runbook.md) are undone in R7-03 by a reverting commit "
    "on main; R6-W05's and R6-W14's files are undone by a reverting commit right after each of those Windows "
    "checks, and R7-03 checks that those reverts were made. Never a force-push or a history rewrite;")
rep(r703, "method",
    "undo each setup commit of R0-12, R1 line 25 (docs/runbook.md), R6-W05 and R6-W14 on main with a reverting "
    "commit through the contents API (each listed in ids.json);",
    "undo each setup commit of R0-12 and R1 line 25 (docs/runbook.md) on main with a reverting commit through the "
    "contents API (each listed in ids.json); check that the reverting commits R6-W05 and R6-W14 made right after "
    "their Windows checks are on main (listed in ids.json) and do not make them again (if one is missing, revert "
    "that file now and record it);")
rep(Q["Q2"], "question",
    "the files on main are undone at the end by a reverting commit, never a force-push or a history rewrite,",
    "the files on main are undone by a reverting commit (R6-W05's and R6-W14's right after their Windows checks, "
    "the others at the end), never a force-push or a history rewrite,")
rep(Q["Q2"], "question", "(R5c-18, U-028). The set-up files go on main",
    "(R5c-18, U-028). One yes covers both parts: the set-up files on main and that one conflicting commit on a "
    "task's branch. The set-up files go on main")
log("R6-W14 method, R0-12 method, R7-03 method step 5, questions[Q2].question (plan[10], D6, D11)",
    "R6-W05's and R6-W14's set-up files are reverted right after each Windows check; R0-12 and R7-03 step 5 check "
    "those reverts instead of making them again; R0-12's other files and R1 line 25's runbook are still reverted in "
    "R7-03; Q2 says one yes covers both parts")

setv(SRC["U-104"], "step4_items", ["R1-00", "R1-02", "R1-08", "R1-16", "R1-18", "R3b-01", "R6-19"],
     ["R1-00", "R1-02", "R1-08", "R1-16", "R1-18", "R3b-00", "R3b-01", "R6-19"])
log("coverage.sources[U-104].step4_items (plan[12])", "R3b-00 added")

# =====================================================================================================
# D7, D11, D14: Q11, Q10, R3a-03, R5c-14, run names and the fixes
# =====================================================================================================
setv(Q["Q11"], "default", "Guidance only (the current design); the result is recorded, not judged as pass or fail.",
     "If you don't answer: the second case (CAL-2b S4) is not run, and the app keeps treating such skills as "
     "guidance. If yes: I record "
     "whether the reviewer sends the work back; it is not judged pass or fail, and the app is not changed in step 4.")
rep(I["R3a-03"], "unsure", "S4 is recorded against the default in question Q11.",
    "S4 runs only after the owner answers Q11 and is recorded against that answer; without one it is not run.")
log("questions[Q11].default, R3a-03 unsure (D7)",
    "no answer: the second case is not run and the app keeps treating such skills as guidance; a yes is recorded, "
    "not judged, and the app is not changed in step 4")

rep(Q["Q10"], "default", "in the plan's cut order (totals.cut_order)", "in the plan's cut order")
log("questions[Q10].default (D14)", "'(totals.cut_order)' removed: 'dropped in the plan's cut order'")

assert "Windows" not in I["R5c-14"]["method"] and "PC" not in I["R5c-14"]["method"]
setv(I["R5c-14"], "platform", "linux, windows", "linux")
log("R5c-14 platform (D11)", "'linux, windows' -> 'linux' (its method has no Windows step)")

setv(RUNS["R3a"], "name", "Critic calibration in the test harness (moved up)",
     "Reviewer calibration in the test kit (moved up)")
rep(p["overview"], "when", "R3a uses the harness after R0-10", "R3a uses the test kit after R0-10")
rep(p["overview"], "order", "R3a (critic calibration) moved up", "R3a (reviewer calibration) moved up")
setv(RUNS["R5b"], "name", "Re-checks on the bench with the GitHub stand-in (S-BENCH-GH)",
     "Re-checks on the bench with a stand-in for GitHub (S-BENCH-GH)")
rep(RUNS["R0"], "plain", "the calibration harness (R0-10, first, on 21 Dec)",
    "the calibration test kit (R0-10, first, on 21 Dec)")
fx = {f["id"]: f for f in p["pre_step4_fixes"]}
setv(fx["R0-10"], "short", "the calibration harness (live-3 counts)", "the calibration test kit (live-3 counts)")
rep(fx["R0-10"], "title", "The calibration harness counts", "The calibration test kit counts")
log("runs[R3a].name, runs[R5b].name, runs[R0].plain, overview.when, overview.order, pre_step4_fixes[R0-10] (D11)",
    "one name each in run names, the overview and the fixes: 'test kit' (not test harness), 'reviewer' (not critic), "
    "'a stand-in for GitHub' (not GitHub stand-in); the items' technical text keeps the code's own words")

# =====================================================================================================
# D12: runs are numbered 1-11 in run order (the plan's 'order' field)
# =====================================================================================================
EXPECT_ORDER = {"R0": 1, "R3a": 2, "R1": 3, "R2": 4, "R3b": 5, "R4": 6, "R5a": 7, "R5b": 8, "R5c": 9, "R6": 10,
                "R7": 11}
assert {r["id"]: r["order"] for r in p["runs"]} == EXPECT_ORDER
assert [r["order"] for r in p["runs"]] == list(range(1, 12))

# =====================================================================================================
# recompute runs and totals (make_v4 formulas)
# =====================================================================================================
before_runs = {r["id"]: (r["items_planned_usd"], r["optional_usd"], r["usd"], r["stop_at_usd"], r["usd_range"])
               for r in p["runs"]}
range_changes = []
for r in p["runs"]:
    ids = r["item_ids"]
    non_opt = round(sum(I[i]["cost_usd"] for i in ids if not I[i]["optional"]), 2)
    opt = round(sum(I[i]["cost_usd"] for i in ids if I[i]["optional"]), 2)
    r["items_planned_usd"], r["optional_usd"] = non_opt, opt
    r["usd"] = round(non_opt + r["retry_allowance_usd"], 2)
    r["stop_at_usd"] = stop_at(r["id"], r["usd"])
    # D10: the range must hold planned + retries + only-if-needed + yes-checks (all the non-optional items + retry)
    lo, hi = (float(x) for x in r["usd_range"].split("-"))
    need = r["usd"]
    if need > hi + 1e-9:
        new_hi = float(Decimal(str(need)).quantize(Decimal("0.1"), rounding="ROUND_CEILING"))
        range_changes.append("%s usd_range %s -> %g-%g" % (r["id"], r["usd_range"], lo, new_hi))
        r["usd_range"] = "%g-%g" % (lo, new_hi)
changed_runs = {k: (before_runs[k], (r["items_planned_usd"], r["optional_usd"], r["usd"], r["stop_at_usd"],
                                     r["usd_range"]))
                for k, r in RUNS.items() if before_runs[k] != (r["items_planned_usd"], r["optional_usd"], r["usd"],
                                                                 r["stop_at_usd"], r["usd_range"])}
assert set(changed_runs) == {"R0", "R5c", "R6"}, changed_runs
assert RUNS["R0"]["stop_at_usd"] == 0.02
assert (RUNS["R5c"]["items_planned_usd"], RUNS["R5c"]["usd"], RUNS["R5c"]["stop_at_usd"]) == (4.95, 4.95, 7.43)
assert (RUNS["R6"]["items_planned_usd"], RUNS["R6"]["optional_usd"], RUNS["R6"]["usd"], RUNS["R6"]["stop_at_usd"]) == (
    8.11, 0.5, 8.11, 10.0)
assert not range_changes, range_changes
log("runs (D5, plan[7], D10)",
    "R0 stop_at 0.01 -> 0.02 (1.5 x 0.01 rounded half up); R5c items 4.80 -> 4.95, usd 4.80 -> 4.95, stop_at 7.20 "
    "-> 7.43 (R5c-22); R6 items 6.76 -> 8.11, optional 1.85 -> 0.50, usd 6.76 -> 8.11, stop_at 10 (fixed); no run's "
    "usd_range needed widening (planned + retries + only-if-needed + yes-checks stays at or below each top)")

non_opt_items = [i for i in p["items"] if not i["optional"]]
planned = round(sum(i["cost_usd"] for i in non_opt_items if not i["conditional"]), 2)
cond_needed = [i for i in non_opt_items if i["conditional"] and not YES.match(i["conditional"])]
cond_yes = [i for i in non_opt_items if YES.match(i["conditional"] or "")]
conditional_usd = round(sum(i["cost_usd"] for i in non_opt_items if i["conditional"]), 2)
needed_usd = round(sum(i["cost_usd"] for i in cond_needed), 2)
yes_usd = round(sum(i["cost_usd"] for i in cond_yes), 2)
optional_usd = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
optional_conditional = float(round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2))
retry = round(sum(r["retry_allowance_usd"] for r in p["runs"]), 2)
reserve = t["reserve_usd"]
assert reserve == 15.0 and retry == 5.0
ppr = round(planned + conditional_usd + retry + reserve, 2)
margin = round(73.0 - ppr, 2)
margin_outer = round(94.80 - ppr, 2)
D5 = {"planned": 40.87, "conditional": 2.85, "needed": 1.0, "yes": 1.85, "optional": 3.35, "optional_conditional": 0.0,
      "ppr": 63.72, "margin": 9.28, "margin_outer": 31.08}
got = {"planned": planned, "conditional": conditional_usd, "needed": needed_usd, "yes": yes_usd,
       "optional": optional_usd, "optional_conditional": optional_conditional, "ppr": ppr, "margin": margin,
       "margin_outer": margin_outer}
assert got == D5, ("the recomputed totals differ from D5: stop and report", got)
t.update(planned_usd=planned, conditional_usd=conditional_usd, optional_usd=optional_usd,
         optional_conditional_usd=optional_conditional, retry_allowance_usd=retry, planned_plus_reserve_usd=ppr,
         margin_usd=margin, margin_to_outer_bound_usd=margin_outer)
order = [r["id"] for r in p["runs"]]
pos = {i["id"]: k for k, i in enumerate(p["items"])}
nc = sorted((i["id"] for i in p["items"] if i["never_cut"]), key=lambda x: (order.index(I[x]["run"]), pos[x]))
assert t["never_cut_ids"] == nc and t["never_cut_count"] == 47 and t["never_cut_usd"] == 22.71
log("totals", "planned 40.72 -> 40.87, conditional 1.50 -> 2.85 (1.00 only if needed + 1.85 only with a yes), "
    "optional 3.35, optional_conditional 1.35 -> 0.00, planned_plus_reserve 62.22 -> 63.72, margin 10.78 -> 9.28, "
    "margin to the outer bound 32.58 -> 31.08; never-cut and hours unchanged")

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
assert optional_conditional == 0.0
new_optional_note = (
    "Optional items that need no yes (%s) add about USD %.2f; they are not in planned_plus_reserve_usd. Checks that "
    "run only with the owner's yes are counted in conditional_usd as if he says yes, about USD %.2f: %s. No optional "
    "item needs a yes (optional_conditional_usd USD %.2f). Items with one part that needs a yes "
    "(needs_question_for): %s, all %s. R6-21 (reviewer calibration on Windows) was dropped in v4."
    % (", ".join("%s: %s" % (i["id"], DESC[i["id"]]) for i in opt_free), optional_usd, yes_usd,
       and_list(["%s (%s, %s)" % (i["id"], DESC[i["id"]], YES.match(i["conditional"]).group(1)) for i in cond_yes]),
       optional_conditional, ", ".join("%s (%s)" % (i["id"], DESC[i["id"]]) for i in part_q), " and ".join(part_qs)))
OLD_OPT_NOTE = t["optional_note"]
assert OLD_OPT_NOTE.startswith("Optional items that need no yes (R3b-07: CAL-1d") and "USD 1.35" in OLD_OPT_NOTE
setv(t, "optional_note", OLD_OPT_NOTE, new_optional_note)
log("totals.optional_note (D5)", "regenerated: the optional checks (no yes needed) and the yes-checks listed apart, "
    "each yes-check with its question")

nc_cond = [x for x in nc if I[x]["conditional"]]
OLD_TOTALS_NOTE = t["totals_note"]
assert OLD_TOTALS_NOTE.startswith("planned_usd is the sum of cost_usd over non-optional, non-conditional items.")
setv(t, "totals_note", OLD_TOTALS_NOTE,
     "planned_usd is the sum of cost_usd over non-optional, non-conditional items. conditional_usd is counted on top "
     "in planned_plus_reserve_usd, as if every such item runs: the checks that run only if an earlier run did not "
     "already show the result (%s, about USD %.2f) and the checks that run only with the owner's yes, counted as if "
     "he says yes (%s, about USD %.2f). The runs' retry allowances (retry_allowance_usd) are counted on top too. "
     "optional_usd sums the optional items, which need no yes; optional_conditional_usd the optional items that "
     "need a yes (none now, USD %.2f). never_cut_usd sums every never-cut item, the conditional ones (%s) included. "
     "hours = hours_runs (%.2f, the runs) + hours_fixes (%.1f, pre_step4_fixes) = %.2f."
     % (", ".join(i["id"] for i in cond_needed), needed_usd, ", ".join(i["id"] for i in cond_yes), yes_usd,
        optional_conditional, ", ".join(nc_cond), t["hours_runs"], t["hours_fixes"], t["hours"]))
log("totals.totals_note (D5, D8)", "regenerated: only-if-needed checks described as checks that run only if an "
    "earlier run did not already show the result; yes-checks counted as if yes; never-cut conditional items named")

MONEY_OLD = ("Cap USD 73, more when needed (you said so on 20 Dec): at USD 73 every paid run pauses and you are asked, "
             "with what is left and its measured estimate; nothing passes USD 94.80 (your USD 100 less the USD 5.20 "
             "spent before step 4). Every figure comes from the spend ledgers, never from an estimate: the app's own "
             "ledger, the test benches' ledgers and tests/live/spend.json. Planned about USD 40.72 (plus USD 1.50 "
             "conditional and USD 5.00 retry allowances) plus USD 15 kept back for re-runs = about USD 62.22, which "
             "leaves USD 10.78 under USD 73 and USD 32.58 under USD 94.80.")
MONEY_NEW = ("Cap USD 73, more when needed (you said so on 20 Dec): at USD 73 every paid run pauses and you are asked, "
             "with what is left and its measured estimate; nothing passes USD 94.80 (your USD 100 less the USD 5.20 "
             "spent before step 4). Every figure comes from the spend ledgers, never from an estimate: the app's own "
             "ledger, the test benches' ledgers and tests/live/spend.json. Planned about USD %.2f, plus USD %.2f for "
             "checks that run only if an earlier run did not already show the result or only with your yes (counted "
             "as if you say yes), USD %.2f retry allowances and USD %.0f kept back for repeat tries of must-run checks "
             "and re-checks after fixes = about USD %.2f, which leaves USD %.2f under USD 73 and USD %.2f under USD "
             "94.80." % (planned, conditional_usd, retry, reserve, ppr, margin, margin_outer))
setv(p["overview"], "money", MONEY_OLD, MONEY_NEW)
log("overview.money (D5, D8, D10)", "regenerated: planned USD 40.87, USD 2.85 only if needed or with a yes, retry "
    "USD 5.00, reserve USD 15 for repeat tries of must-run checks and re-checks after fixes = USD 63.72; margins "
    "9.28 and 31.08")

# =====================================================================================================
# coverage derived fields and categories (plan[9]: items that need the owner's yes are left out of the category)
# =====================================================================================================
CUT_PART_ROWS = {"S4-41": "R1-11"}  # a row that is exactly an item's cut part takes that part's rank
assert FEAT["S4-41"]["feature"] == "Stop an answer" and FEAT["S4-41"]["step4_items"] == ["R1-11"]


def eff_rank(fid, it):
    if it["cut_rank"] is not None:
        return it["cut_rank"]
    cp = it.get("cut_part")
    if cp and CUT_PART_ROWS.get(fid) == it["id"]:
        return cp["rank"]
    return None


def classify(f):
    """(firm_or_draft, lowest_cut_rank, all_cuttable, category, promise) by the rule in category_legend."""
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


cat_changes = {}
for f in p["coverage"]["features"]:
    old = (f["firm_or_draft"], f["lowest_cut_rank"], f["all_cuttable"], f["category"], f["promise"])
    new = classify(f)
    if old != new:
        cat_changes[f["feature_id"]] = (old, new)
    f["firm_or_draft"], f["lowest_cut_rank"], f["all_cuttable"], f["category"], f["promise"] = new
EXPECT_CAT = {
    "S4-66": "draft only",
    "S4-25": "cuttable only (first cut at rank 9)", "S4-62": "cuttable only (first cut at rank 9)",
    "S4-63": "cuttable only (first cut at rank 9)", "S4-41": "cuttable only (first cut at rank 9)",
    "S4-05": "not tested unless Q4; cuttable only (first cut at rank 7)",
    "S4-67": "not tested unless Q3", "S4-72": "not tested unless Q8",
}
assert set(cat_changes) == set(EXPECT_CAT), sorted(cat_changes)
for fid, cat in EXPECT_CAT.items():
    assert FEAT[fid]["category"] == cat, (fid, FEAT[fid]["category"])
legend = p["coverage"]["category_legend"]
setv(legend, "draft only", "every item is a draft",
     "every item is a draft (items that need the owner's yes are left out when other items test the row)")
setv(legend, "cuttable only (first cut at rank N)", "every item can be cut; N is the earliest cut rank",
     "every item can be cut; N is the earliest cut rank (a row that is exactly an item's cut part, cut_part, takes "
     "that part's rank)")
setv(legend, "not tested unless Qn", "needs the owner's yes to question Qn",
     "needs the owner's yes to question Qn; an item that needs it is counted in the plan's total as if he says yes")
legend["items that need the owner's yes"] = (
    "left out of a row's category when other items test the row (as the owner status rule does); firm_or_draft, "
    "lowest_cut_rank and all_cuttable still count every item")
log("coverage.features categories and derived fields; coverage.category_legend (plan[2], plan[9], D3, D5)",
    "category rule leaves out items that need the owner's yes when other items test the row (S4-66 firm -> draft "
    "only); S4-25, S4-41, S4-62, S4-63 -> cuttable only (first cut at rank 9) (S4-41 through R1-11's cut part); "
    "S4-05, S4-67, S4-72 -> 'not tested unless Qn' (no longer optional; S4-05 also cuttable at rank 7)")

p["verification"]["v4_fix9"] = {
    "applied": applied,
    "not_done_here": [
        "plan[8] (owner titles of R0-09 and R0-16, owner/items-*.json) and plan[11] (owner coverage notes[2] and the "
        "links row): owner files, the owner stage.",
        "D3's saves_usd in owner/plain-cut-order.json, the owner coverage rows of D3/D4/D11, plain Q2/Q9/Q11 and the "
        "page (D10, D12): owner and page stages. The plan's cut_order carries saves_usd for ranks 4 and 9.",
    ],
}

with open(OUT, "w") as f:
    json.dump(p, f, indent=1, ensure_ascii=False)
    f.write("\n")

# =====================================================================================================
# gen_v4_md.py (D12, D13): computed labels, yes-checks as their own group, needs_question_for, cut_part
# =====================================================================================================
with open(MD_SRC) as f:
    md = f.read()
MD_EDITS = [
    ("import json\nimport os\n",
     "import json\nimport os\nimport re\n"),
    ("p = json.load(open(SRC))\nt = p[\"totals\"]\nI = {i[\"id\"]: i for i in p[\"items\"]}\nout = []\n",
     "p = json.load(open(SRC))\nt = p[\"totals\"]\nI = {i[\"id\"]: i for i in p[\"items\"]}\nout = []\n"
     "YES_RE = re.compile(r\"^only if (Q\\d+) is yes$\")\n"
     "ID_RE = re.compile(r\"\\bR\\d[a-c]?-W?\\d+[a-z]?\\b\")\n\n\n"
     "def yes_q(it):\n"
     "    \"\"\"The owner question an item needs as a whole ('only if Qn is yes'), else None.\"\"\"\n"
     "    m = YES_RE.match(str(it.get(\"conditional\") or \"\"))\n"
     "    return m.group(1) if m else None\n\n\n"
     "def money_sum(items):\n"
     "    return round(sum(i[\"cost_usd\"] for i in items), 2)\n\n\n"
     "def id_list(items, with_q=False):\n"
     "    if not items:\n"
     "        return \"none\"\n"
     "    return \", \".join(i[\"id\"] + ((\" \" + yes_q(i)) if with_q and yes_q(i) else \"\") for i in items)\n\n\n"
     "def cond_label(it):\n"
     "    if yes_q(it):\n"
     "        return \"only with %s yes\" % yes_q(it)\n"
     "    return \"only if needed\" if it[\"conditional\"] else \"\"\n\n\n"
     "def cut_label(it):\n"
     "    if it[\"cut_rank\"] is not None:\n"
     "        return it[\"cut_rank\"]\n"
     "    if it.get(\"cut_part\"):\n"
     "        return \"part: %d\" % it[\"cut_part\"][\"rank\"]\n"
     "    return \"\"\n\n\n"
     "def cut_saves(c):\n"
     "    if c.get(\"saves_usd\") is not None:\n"
     "        return usd(c[\"saves_usd\"]) + ((\" (%s)\" % c[\"saves_note\"]) if c.get(\"saves_note\") else \"\")\n"
     "    return usd(money_sum([I[x] for x in ID_RE.findall(c[\"items\"])]))\n\n\n"
     "# Money groups (D5): only-if-needed checks and yes-checks are both in conditional_usd; optional checks are not.\n"
     "G_NEEDED = [i for i in p[\"items\"] if i[\"conditional\"] and not yes_q(i) and not i[\"optional\"]]\n"
     "G_YES = [i for i in p[\"items\"] if yes_q(i) and not i[\"optional\"]]\n"
     "G_OPT = [i for i in p[\"items\"] if i[\"optional\"] and not i[\"conditional\"]]\n"
     "G_OPT_COND = [i for i in p[\"items\"] if i[\"optional\"] and i[\"conditional\"]]\n"
     "assert abs(money_sum(G_NEEDED) + money_sum(G_YES) - t[\"conditional_usd\"]) < 0.005\n"
     "assert abs(money_sum(G_OPT) - t[\"optional_usd\"]) < 0.005\n"
     "assert abs(money_sum(G_OPT_COND) - t[\"optional_conditional_usd\"]) < 0.005\n"),
    ("    (\"Conditional items (%s)\" % \", \".join(i[\"id\"] for i in p[\"items\"] if i[\"conditional\"] and not "
     "i[\"optional\"]),\n     usd(t[\"conditional_usd\"])),\n",
     "    (\"Only if needed: run only if an earlier run did not already show the result (%s)\" % id_list(G_NEEDED),\n"
     "     usd(money_sum(G_NEEDED))),\n"
     "    (\"Only with the owner's yes, counted as if he says yes (%s)\" % id_list(G_YES, True), "
     "usd(money_sum(G_YES))),\n"
     "    (\"Conditional total (the two lines above)\", usd(t[\"conditional_usd\"])),\n"),
    ("    (\"Reserve for re-runs and re-checks\", usd(t[\"reserve_usd\"])),\n",
     "    (\"Reserve for repeat tries of must-run checks and re-checks after fixes\", usd(t[\"reserve_usd\"])),\n"),
    ("    (\"Optional items (not in the planned sum)\", usd(t[\"optional_usd\"])),\n"
     "    (\"Optional and conditional (R6-22, only if Q3 yes)\", usd(t[\"optional_conditional_usd\"])),\n",
     "    (\"Optional items, no yes needed, not in the planned sum (%s)\" % id_list(G_OPT), usd(t[\"optional_usd\"])),\n"
     "    (\"Optional items that also need a yes (%s)\" % id_list(G_OPT_COND, True), "
     "usd(t[\"optional_conditional_usd\"])),\n"),
    ("para(\"Optional\", t[\"optional_note\"])\n",
     "para(\"Optional\", t[\"optional_note\"])\n"
     "w(\"**Checks that run only with the owner's yes (counted in the plan as if he says yes):**\")\n"
     "w()\n"
     "table([\"Id\", \"Run\", \"Question\", \"Feature\", \"Cost\"],\n"
     "      [(i[\"id\"], i[\"run\"], yes_q(i), i[\"feature\"], usd(i[\"cost_usd\"])) for i in G_YES + G_OPT_COND])\n"
     "PART = [i for i in p[\"items\"] if i.get(\"needs_question_for\")]\n"
     "if PART:\n"
     "    w(\"**Items with one part that needs a yes (the rest runs either way):**\")\n"
     "    w()\n"
     "    table([\"Id\", \"Question\", \"The part\"],\n"
     "          [(i[\"id\"], q, words) for i in PART for q, words in i[\"needs_question_for\"].items()])\n"
     "CUTS = [i for i in p[\"items\"] if i.get(\"cut_part\")]\n"
     "if CUTS:\n"
     "    w(\"**Cut parts (only that part of the item is cut):**\")\n"
     "    w()\n"
     "    table([\"Id\", \"Cut rank\", \"The part\"], [(i[\"id\"], i[\"cut_part\"][\"rank\"], i[\"cut_part\"][\"part\"])\n"
     "                                             for i in CUTS])\n"),
    ("table([\"Run\", \"Name\", \"Usd\", \"Range\", \"Items\", \"Retry\", \"Optional\", \"Stop at\", \"Hours\"],\n"
     "      [(r[\"id\"], r[\"name\"],",
     "table([\"No.\", \"Run\", \"Name\", \"Usd\", \"Range\", \"Items\", \"Retry\", \"Optional\", \"Stop at\", \"Hours\"],\n"
     "      [(r[\"order\"], r[\"id\"], r[\"name\"],"),
    ("table([\"Rank\", \"Items\", \"What\"], [(c[\"rank\"], c[\"items\"], c[\"what\"]) for c in t[\"cut_order\"]])\n",
     "table([\"Rank\", \"Items\", \"What\", \"Saves\"], [(c[\"rank\"], c[\"items\"], c[\"what\"], cut_saves(c)) "
     "for c in t[\"cut_order\"]])\n"),
    ("    w(\"### %s: %s\" % (r[\"id\"], r[\"name\"]))\n",
     "    w(\"### %s (run %d of %d): %s\" % (r[\"id\"], r[\"order\"], len(p[\"runs\"]), r[\"name\"]))\n"),
    ("    w(\"Money: %s (range %s): items %s, retry allowance %s, optional %s on top; stop at %s. Hours: %s.\"\n"
     "      % (usd(r[\"usd\"]), r[\"usd_range\"], usd(r[\"items_planned_usd\"]), usd(r[\"retry_allowance_usd\"]),\n"
     "         usd(r[\"optional_usd\"]), usd(r[\"stop_at_usd\"]), r[\"hours\"]))\n",
     "    rits = [I[x] for x in r[\"item_ids\"]]\n"
     "    w(\"Money: %s (range %s): items %s (of which %s only if needed and %s only with a yes), retry allowance %s, \"\n"
     "      \"optional %s on top; stop at %s. Hours: %s.\"\n"
     "      % (usd(r[\"usd\"]), r[\"usd_range\"], usd(r[\"items_planned_usd\"]),\n"
     "         usd(money_sum([i for i in rits if i in G_NEEDED])), usd(money_sum([i for i in rits if i in G_YES])),\n"
     "         usd(r[\"retry_allowance_usd\"]), usd(r[\"optional_usd\"]), usd(r[\"stop_at_usd\"]), r[\"hours\"]))\n"),
    ("    table([\"Id\", \"Feature\", \"Cost\", \"Firm/draft\", \"Never cut\", \"Cut rank\", \"Platform\"],\n"
     "          [(i, I[i][\"feature\"], \"%.2f (%s)\" % (I[i][\"cost_usd\"], I[i][\"cost_range\"]), I[i][\"status\"],\n"
     "            \"yes\" if I[i][\"never_cut\"] else (\"optional\" if I[i][\"optional\"] else \"no\"),\n"
     "            I[i][\"cut_rank\"] if I[i][\"cut_rank\"] is not None else \"\", I[i][\"platform\"]) for i in "
     "r[\"item_ids\"]])\n",
     "    table([\"Id\", \"Feature\", \"Cost\", \"Firm/draft\", \"Never cut\", \"Condition\", \"Cut rank\", \"Platform\"],\n"
     "          [(i, I[i][\"feature\"], \"%.2f (%s)\" % (I[i][\"cost_usd\"], I[i][\"cost_range\"]), I[i][\"status\"],\n"
     "            \"yes\" if I[i][\"never_cut\"] else (\"optional\" if I[i][\"optional\"] else \"no\"),\n"
     "            cond_label(I[i]), cut_label(I[i]), I[i][\"platform\"]) for i in r[\"item_ids\"]])\n"),
    ("        if it[\"conditional\"]:\n            flags.append(\"conditional: \" + it[\"conditional\"])\n",
     "        if it[\"conditional\"]:\n"
     "            flags.append(\"conditional: \" + it[\"conditional\"] +\n"
     "                         (\" (a yes-check, counted as if yes)\" if yes_q(it) else\n"
     "                          \" (only if needed: runs only if an earlier run did not already show the result)\"))\n"
     "        for q, words in (it.get(\"needs_question_for\") or {}).items():\n"
     "            flags.append(\"one part needs a yes to %s: %s\" % (q, words))\n"
     "        if it.get(\"cut_part\"):\n"
     "            flags.append(\"cut part at rank %d: %s\" % (it[\"cut_part\"][\"rank\"], it[\"cut_part\"][\"part\"]))\n"),
]
for old, new in MD_EDITS:
    assert md.count(old) == 1, ("gen_v4_md.py", md.count(old), old[:80])
    md = md.replace(old, new, 1)
assert "R6-22, only if Q3 yes" not in md
with open(MD_OUT, "w") as f:
    f.write(md)

# ======================================== self-check on the written files ========================================
with open(OUT) as f:
    p = json.load(f)
I = {i["id"]: i for i in p["items"]}
Q = {q["id"]: q for q in p["questions"]}
RUNS = {r["id"]: r for r in p["runs"]}
FEAT = {f_["feature_id"]: f_ for f_ in p["coverage"]["features"]}
SRC = {s["source_id"]: s for s in p["coverage"]["sources"]}
t = p["totals"]
ids = set(I)
assert len(ids) == len(p["items"]) == 133

# every referenced id exists
ID_RE = re.compile(r"\bR\d[a-c]?-W?\d+[a-z]?\b")
refs = {
    "coverage.features": [x for f_ in p["coverage"]["features"] for x in f_["step4_items"]],
    "coverage.sources": [x for s in p["coverage"]["sources"] for x in s["step4_items"]],
    "never_cut_ids": t["never_cut_ids"],
    "draft_items": p["draft_items"],
    "windows.items_by_option": [x["item"] for x in p["windows"]["items_by_option"]],
    "runs.item_ids": [x for r in p["runs"] for x in r["item_ids"]],
    "cut_order.items": [x for c in t["cut_order"] for x in ID_RE.findall(c["items"])],
}
for where, lst in refs.items():
    missing = [x for x in lst if x not in ids]
    assert not missing, (where, missing)
for c in t["cut_order"]:
    assert ID_RE.findall(c["items"]), ("cut_order rank %d names no item id" % c["rank"])
    for x in ID_RE.findall(c["items"]):
        assert not I[x]["never_cut"], ("never-cut item in the cut order", x)
        assert I[x]["cut_rank"] == c["rank"] or (I[x].get("cut_part") or {}).get("rank") == c["rank"], (x, c["rank"])

# every item in exactly one run, and in the run its 'run' field names
run_ids = refs["runs.item_ids"]
assert sorted(run_ids) == sorted(ids) and len(run_ids) == len(set(run_ids))
for r in p["runs"]:
    for x in r["item_ids"]:
        assert I[x]["run"] == r["id"], (x, r["id"])
for i in p["items"]:
    if i["cut_rank"] is not None:
        assert any(c["rank"] == i["cut_rank"] and i["id"] in ID_RE.findall(c["items"]) for c in t["cut_order"]), i["id"]

# draft_items == ids with status 'draft' (item order)
draft_ids = [i["id"] for i in p["items"] if i["status"] == "draft"]
if p["draft_items"] != draft_ids:
    # R5c-22 is new and a draft: draft_items is regenerated from the items (fix8 rule)
    raise AssertionError("draft_items stale")

# per-run figures and totals recompute and equal the D5 figures
for r in p["runs"]:
    ip = round(sum(I[x]["cost_usd"] for x in r["item_ids"] if not I[x]["optional"]), 2)
    op = round(sum(I[x]["cost_usd"] for x in r["item_ids"] if I[x]["optional"]), 2)
    assert r["items_planned_usd"] == ip and r["optional_usd"] == op, r["id"]
    assert r["usd"] == round(ip + r["retry_allowance_usd"], 2), r["id"]
    assert r["stop_at_usd"] == stop_at(r["id"], r["usd"]), r["id"]
    lo, hi = (float(x) for x in r["usd_range"].split("-"))
    assert r["usd"] <= hi + 1e-9, (r["id"], "planned + retries + only-if-needed + yes-checks pass the range's top")
assert RUNS["R0"]["stop_at_usd"] == 0.02
noi = [i for i in p["items"] if not i["optional"]]
c_planned = round(sum(i["cost_usd"] for i in noi if not i["conditional"]), 2)
c_cond = round(sum(i["cost_usd"] for i in noi if i["conditional"]), 2)
c_needed = round(sum(i["cost_usd"] for i in noi if i["conditional"] and not YES.match(i["conditional"])), 2)
c_yes = round(sum(i["cost_usd"] for i in noi if YES.match(i["conditional"] or "")), 2)
c_opt = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
c_optc = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2)
c_retry = round(sum(r["retry_allowance_usd"] for r in p["runs"]), 2)
c_ppr = round(c_planned + c_cond + c_retry + 15.0, 2)
assert (c_planned, c_cond, c_needed, c_yes, c_opt, c_optc, c_retry, c_ppr) == (40.87, 2.85, 1.0, 1.85, 3.35, 0.0, 5.0,
                                                                                 63.72)
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"]) == (c_planned, c_cond, c_opt, c_optc, c_retry, c_ppr)
assert (t["margin_usd"], t["margin_to_outer_bound_usd"]) == (9.28, 31.08)
assert t["margin_usd"] == round(73.0 - c_ppr, 2) and t["margin_to_outer_bound_usd"] == round(94.80 - c_ppr, 2)
assert t["outer_bound_usd"] == 94.8 and t["cap_usd"] == 73.0 and t["reserve_usd"] == 15.0
order = [r["id"] for r in p["runs"]]
pos = {i["id"]: k for k, i in enumerate(p["items"])}
nc = sorted((i["id"] for i in p["items"] if i["never_cut"]), key=lambda x: (order.index(I[x]["run"]), pos[x]))
assert t["never_cut_ids"] == nc
assert t["never_cut_count"] == len(nc) == 47 and t["never_cut_usd"] == round(sum(I[x]["cost_usd"] for x in nc), 2)
assert t["hours_runs"] == round(sum(r["hours"] for r in p["runs"]), 2) == 42.75
assert t["hours_fixes"] == round(sum(f_["hours"] for f_ in p["pre_step4_fixes"]), 2) == 14.5
assert t["hours"] == round(t["hours_runs"] + t["hours_fixes"], 2) == 57.25
assert RUNS["R5c"]["hours"] == 5.0
money = p["overview"]["money"]
for v in (c_planned, c_cond, c_retry, c_ppr, t["margin_usd"], t["margin_to_outer_bound_usd"]):
    assert "USD %.2f" % v in money, v
assert "repeat tries of must-run checks and re-checks after fixes" in money
on = t["optional_note"]
assert "USD %.2f" % c_opt in on and "USD %.2f" % c_yes in on and "USD %.2f" % c_optc in on
for i in p["items"]:
    if i["optional"] or YES.match(i["conditional"] or "") or i.get("needs_question_for"):
        assert i["id"] in on, i["id"]
    m = YES.match(i["conditional"] or "")
    if m:
        assert "%s (%s, %s)" % (i["id"], DESC[i["id"]], m.group(1)) in on, i["id"]
tn = t["totals_note"]
for i in noi:
    if i["conditional"]:
        assert i["id"] in tn, i["id"]
assert "only if an earlier run did not already show the result" in tn

# every 'only if Qn is yes' names an existing question whose text names that item
qids = set(Q)
for i in p["items"]:
    m = YES.match(i["conditional"] or "")
    if m:
        qn = m.group(1)
        assert qn in qids, (i["id"], qn)
        qtext = " ".join(Q[qn][k] for k in ("question", "why", "default"))
        assert i["id"] in qtext, (i["id"], qn)
    elif i["conditional"]:
        assert not re.search(r"\bQ\d+\b", i["conditional"]), i["id"]
    if "needs_question_for" in i:
        assert i["conditional"] == "" and set(i["needs_question_for"]) <= qids, i["id"]
assert {i["id"]: (i["conditional"], i["optional"]) for i in p["items"] if YES.match(i["conditional"] or "")} == {
    "R5c-15": ("only if Q13 is yes", False), "R6-W05": ("only if Q2 is yes", False),
    "R6-W17": ("only if Q4 is yes", False), "R6-W14": ("only if Q2 is yes", False),
    "R6-22": ("only if Q3 is yes", False), "R6-W21": ("only if Q8 is yes", False)}
for x in p["windows"]["items_by_option"]:
    m = YES.match(I[x["item"]]["conditional"] or "")
    if m:
        assert x["A"] == x["C"] == "yes, only with %s" % m.group(1), x["item"]
    assert "(optional" not in x["title"] or I[x["item"]]["optional"], x["item"]


# no live Q6/Q7, no 'totals.cut_order'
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
bad = [s[:80] for s in walk(live) if re.search(r"\bQ[67]\b", s) or "totals.cut_order" in s]
assert not bad, bad

# no item that needs 'Book swap shelf' allows fr-4b
NEEDS_BSS = ("R4-01", "R4-02", "R4-03", "R5c-16", "R5c-18", "R5c-19")
for x in NEEDS_BSS:
    txt = I[x]["method"]
    assert "fr-4 only" in txt or "only on fr-4" in txt or "on profile /home/frp/fr-4 only" in txt \
        or "only on profile /home/frp/fr-4" in txt, x
for x in ("R5c-16", "R4-03", "R5c-19"):
    assert "or fr-4b after R2-05's fallback" not in I[x]["method"], x
    assert "if fr-4 cannot be used, this item is recorded as not tried" in I[x]["method"], x
for i in p["items"]:
    body = i["method"] + " " + i["bar"]
    if "or fr-4b after R2-05's fallback" in i["method"] and ("Book swap shelf" in body or "forerunner-sandbox link" in body):
        assert i["id"] in ("R5c-18",), i["id"]  # R5c-18: only its conflict card needs the project, fr-4 only
assert "recorded as not tried" in I["R5c-18"]["method"].split("Source steps")[0]
for x in ("R4-01 steps 10-12", "R4-02's Q2-yes route", "R4-03", "R5c-16", "R5c-18's rebase conflict card", "R5c-19"):
    assert x in I["R2-05"]["method"], x

# D3
assert I["R1-14"]["cut_rank"] == 9 and I["R1-16"]["cut_rank"] == 9
assert I["R1-11"]["cut_part"] == {"rank": 9, "part": "stopping a chat answer midway"} and I["R1-11"]["cut_rank"] is None
co = {c["rank"]: c for c in t["cut_order"]}
assert co[9]["items"] == "R1-14, R1-16, R1-11 (line 16 only)" and co[9]["saves_usd"] == 0.65
assert co[4]["saves_usd"] == 0.4

# D4: R5c-22
n = I["R5c-22"]
assert n["feature"] == "Switch a skill Off, and the skills on the plan card survive a restart"
assert (n["run"], n["cost_usd"], n["cost_range"], n["status"], n["platform"], n["optional"], n["conditional"],
        n["never_cut"], n["cut_rank"], n["from"]) == ("R5c", 0.15, "0.1-0.25", "draft", "linux", False, "", False,
                                                      None, ["U-099"])
assert n["covers"] == ["S4-30"] and "R5c-22" in FEAT["S4-30"]["step4_items"] and "R5c-22" in SRC["U-099"]["step4_items"]
assert "R5c-22" in SRC["S4-30"]["step4_items"] and "R1-07" in SRC["U-099"]["step4_items"]
assert set(n) == set(I["R5c-21"]) - {"platform_note"}
for k in ("method", "bar", "evidence", "unsure", "cost_basis", "why_at_risk"):
    assert n[k], k
assert "test token" in n["method"] and "no fetch" in n["method"] and "steps 5-7" in n["method"] and \
    "steps 13-18" in n["method"]
assert any("UPDATE-LOG.md:3216-3227" in s for s in n["sources"]) and any("UPDATE-LOG.md:3243-3267" in s
                                                                          for s in n["sources"])
assert RUNS["R5c"]["item_ids"][-1] == "R5c-22" and pos["R5c-22"] == pos["R5c-21"] + 1
assert "survive a restart" not in I["R5c-15"]["bar"] and "Off stops" not in I["R5c-15"]["bar"]
assert I["R5c-15"]["cost_basis"].startswith("USD 0.3 (0.2-0.5): two tasks")
assert "'Skills:' lines" in I["R1-07"]["bar"] and I["R1-07"]["cost_usd"] == 0.3

# D1
assert "voice-before.txt" in I["R6-W01"]["method"] and "before the test MSI is installed" in I["R6-W01"]["method"]
assert "Before the install, record" not in I["R6-W21"]["method"] and "R6-W01's record" in I["R6-W21"]["method"]
assert "R6-W01's record" in I["R7-03"]["method"] and "voice-before.txt" in I["R7-03"]["bar"]
for x in ("R6-W13", "R6-W20"):
    assert "removes <install>\\dependencies, including any voice download" in I[x]["method"], x
assert "C:\\FrTest\\backup\\voice" in I["R6-W13"]["method"] and "recorded as not tried" in I["R6-W13"]["method"]
q9 = Q["Q9"]["question"]
assert "the uninstall and reinstall cycle of the test install (" in q9 and "the DevTools port on the test install (" in q9
assert "Focus (Do Not Disturb) turned off, so notifications show" in q9
assert "using a standard Windows account, if you already have one" in q9
assert "Docker Desktop switched to Windows containers and back" in q9
assert Q["Q9"]["default"].startswith("If you don't answer now, I show you this list again before the Windows set-up "
                                     "starts and make only the changes you approve then.")

# D5 / D6 / D7 / D11 / D14 and the plan findings
assert ("Windows checks that are optional or need your yes start only while Windows spend plus their 1.5x stays at or "
        "below USD 10; drop R6-22 first, then R6-W11, then R6-W17, then R6-W21.") in RUNS["R6"]["stops"][1]
assert "R6-22" in Q["Q3"]["why"] and "R6-W17" in Q["Q4"]["why"]
assert "(the set-up files question)" in RUNS["R6"]["plain"] and "only with your yes" in RUNS["R5c"]["plain"]
assert "switching a skill off" in RUNS["R5c"]["plain"]
assert FEAT["S4-66"]["category"] == "draft only"
assert "right after this check" in I["R6-W14"]["method"] and "undo it at the end" not in I["R6-W14"]["method"]
assert "R7-03 checks that those reverts were made" in I["R0-12"]["method"]
assert "do not make them again" in I["R7-03"]["method"]
assert "R6-W05 and R6-W14 on main with a reverting" not in I["R7-03"]["method"]
assert SRC["U-104"]["step4_items"] == ["R1-00", "R1-02", "R1-08", "R1-16", "R1-18", "R3b-00", "R3b-01", "R6-19"]
assert Q["Q11"]["default"].startswith("If you don't answer: the second case (CAL-2b S4) is not run, and the app keeps treating such skills "
                                      "as guidance. If yes:")
assert "One yes covers both parts" in Q["Q2"]["question"]
assert I["R5c-14"]["platform"] == "linux"
assert "harness" not in RUNS["R3a"]["name"] and "stand-in for GitHub" in RUNS["R5b"]["name"]
assert "ritic" not in RUNS["R3a"]["name"] + p["overview"]["order"] and "harness" not in p["overview"]["when"]
assert {r["id"]: r["order"] for r in p["runs"]} == EXPECT_ORDER

# coverage derived fields follow the rule for every feature
for f_ in p["coverage"]["features"]:
    assert (f_["firm_or_draft"], f_["lowest_cut_rank"], f_["all_cuttable"], f_["category"], f_["promise"]) == \
        classify(f_), f_["feature_id"]

assert list(p["verification"].keys())[-1] == "v4_fix9"
assert list(p["verification"].keys())[:-1] == ["date", "applied", "rejected", "product_findings", "completeness_fixes",
                                                "v4", "v4_owner_check", "v4_fix6", "v4_fix6_check", "v4_fix7",
                                                "v4_fix8"]

print(json.dumps({"applied": len(applied), "planned": c_planned, "conditional": c_cond, "only_if_needed": c_needed,
                  "yes_checks": c_yes, "optional": c_opt, "optional_conditional": c_optc, "retry": c_retry,
                  "planned_plus_reserve": c_ppr, "margin73": t["margin_usd"],
                  "margin_outer": t["margin_to_outer_bound_usd"], "items": len(p["items"]),
                  "draft_items": len(p["draft_items"]), "never_cut": [len(nc), t["never_cut_usd"]],
                  "category_changes": {k: v[1][3] for k, v in cat_changes.items()},
                  "range_changes": range_changes,
                  "runs": {r["id"]: [r["items_planned_usd"], r["optional_usd"], r["usd"], r["stop_at_usd"],
                                     r["usd_range"]] for r in p["runs"]}}, indent=1))
