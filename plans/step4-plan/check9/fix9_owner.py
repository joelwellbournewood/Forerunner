#!/usr/bin/env python3
"""Owner-file stage of check 9 (check8-findings.json, lead decisions D1-D14).

Reads the live plan.v4.json (already fixed by fix9.py; read only) and the backup copies of the owner files in
check9/backup/owner/, applies the edits below with an assertion on every old value, runs the self-check, then
writes the live files in owner/: coverage.json, items-0.json, items-1.json, items-2.json, plain-questions.json,
plain-runs.json and plain-cut-order.json. Re-runnable: every run starts from the backup copies.
Run: python3 -I check9/fix9_owner.py

Not touched (outside this stage's files): owner/plain-fixes.json (it still says 'test harness'), the page.
"""
import json
import os
import re

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check9", "backup", "owner")
OUT = os.path.join(P, "owner")


def load(path):
    with open(path) as f:
        return json.load(f)


plan = load(os.path.join(P, "plan.v4.json"))
cov = load(os.path.join(B, "coverage.json"))
own = {k: load(os.path.join(B, f"items-{k}.json")) for k in (0, 1, 2)}
pq = load(os.path.join(B, "plain-questions.json"))
pr = load(os.path.join(B, "plain-runs.json"))
cut_plain = load(os.path.join(B, "plain-cut-order.json"))

# The plan stage ran first: its record is the last verification key.
assert list(plan["verification"].keys())[-1] == "v4_fix9", list(plan["verification"].keys())[-3:]
I = {i["id"]: i for i in plan["items"]}
assert len(I) == len(plan["items"]) == 133, len(plan["items"])
T = plan["totals"]
RUNS = {r["id"]: r for r in plan["runs"]}
YES = re.compile(r"^only if (Q\d+) is yes$")

applied = []
written = []  # every owner-facing string this script writes (checked for codes and length)
ID_RE = re.compile(r"\bR\d|\bU-\d|\bS4-|\bQ\d|\bW-\d|\bX-\d|\bCAL-|\bL-\d|\bNR-\d")


def words(s):
    return len(s.split())


def log(where, what):
    applied.append({"where": where, "what": what})


def setv(obj, key, old, new, where, limit=None):
    assert obj.get(key) == old, (where, key, obj.get(key))
    obj[key] = new
    if isinstance(new, str):
        written.append((where + "." + key, new, limit))
    log(where + "." + key, f"{old!r} -> {new!r}")


def rep(obj, key, old, new, where, limit=None):
    assert obj[key].count(old) == 1, (where, key, old[:80], obj[key].count(old))
    obj[key] = obj[key].replace(old, new, 1)
    written.append((where + "." + key, obj[key], limit))
    log(where + "." + key, f"{old!r} -> {new!r}")


def yes_items(q):
    return [i for i in plan["items"] if (YES.match(i["conditional"] or "") or [None, None])[1] == q]


def yes_cost(q):
    return round(sum(i["cost_usd"] for i in yes_items(q)), 2)


# ---- facts from the plan this stage relies on (the plan stage's decisions) ------------------------------------
assert I["R1-14"]["cut_rank"] == 9 and I["R1-16"]["cut_rank"] == 9                       # D3
assert I["R1-11"]["cut_part"] == {"rank": 9, "part": "stopping a chat answer midway"}    # D3
assert [x for x in I if I[x].get("cut_part")] == ["R1-11"]
for x in ("R6-W17", "R6-22", "R6-W21"):                                                   # D5
    assert I[x]["optional"] is False and YES.match(I[x]["conditional"]), x
assert I["R6-W17"]["cut_rank"] == 7
r522 = I["R5c-22"]                                                                         # D4
assert (r522["run"], r522["cost_usd"], r522["status"], r522["platform"], r522["optional"], r522["conditional"],
        r522["never_cut"], r522["cut_rank"]) == ("R5c", 0.15, "draft", "linux", False, "", False, None)
assert "R5c-22" in RUNS["R5c"]["item_ids"]
assert "Step 8:" in I["R5c-15"]["bar"] and "survive a restart" not in I["R5c-15"]["bar"]
assert "Off stops" not in I["R5c-15"]["bar"]
assert "'Skills:' lines (line 2) name house-style and release-notes" in I["R1-07"]["bar"]
assert I["R5c-14"]["platform"] == "linux"                                                 # D11
assert {k: yes_cost(k) for k in ("Q2", "Q3", "Q4", "Q8", "Q13")} == \
       {"Q2": 0.2, "Q3": 1.2, "Q4": 0.1, "Q8": 0.05, "Q13": 0.3}
assert round(sum(yes_cost(k) for k in ("Q2", "Q3", "Q4", "Q8", "Q13")), 2) == 1.85
assert (T["planned_usd"], T["conditional_usd"], T["optional_usd"], T["optional_conditional_usd"],
        T["planned_plus_reserve_usd"]) == (40.87, 2.85, 3.35, 0.0, 63.72)
# D1: the plan's voice record and the W-13 choice
assert "C:\\FrTest\\logs\\voice-before.txt" in I["R6-W01"]["method"]
assert "waits for the owner" in I["R6-W13"]["method"] and "C:\\FrTest\\backup\\voice" in I["R6-W13"]["method"]
assert "the uninstall and reinstall cycle of the test install" in json.dumps(plan["questions"])
assert "the DevTools port on the test install" in json.dumps(plan["questions"])
# D6 plan[10]: R6-W05 and R6-W14 undone right after their checks; R7-03 checks those reverts
assert "reverting commit right after the check" in I["R6-W05"]["method"]
assert "undone by a reverting commit right after this check" in I["R6-W14"]["method"]
assert "check that the reverting commits R6-W05 and R6-W14 made right after" in I["R7-03"]["method"]

# =====================================================================================================
# 1. coverage.json
# =====================================================================================================
STATUSES = ["tested", "tested (draft method)", "planned, cut first if money runs short",
            "optional, only if money allows", "only with your yes", "not tested in step 4"]
rows = cov["rows"]
assert len(rows) == 170 and all(r["status"] in STATUSES for r in rows)
old_status = [r["status"] for r in rows]


def row(feature):
    hits = [r for r in rows if r["feature"] == feature]
    assert len(hits) == 1, (feature, len(hits))
    return hits[0]


# D11 / page[12]: one name each ('health check', 'a stand-in for GitHub', 'a drive letter pointed at a folder',
# 'a commit of its own', 'monthly reviewer self-check').
r = row("Install the Linux package (.deb) and start the app for the first time")
rep(r, "how", "run the app's self-test and its doctor check.", "run the app's self-test and its health check.",
    "coverage[deb]", 30)
r = row("Start the Linux AppImage instead of the package")
rep(r, "how", "reach the setup assistant and run the doctor check,", "reach the setup assistant and run the health check,",
    "coverage[AppImage]", 30)
r = row("Merge while GitHub checks still run")
rep(r, "why_not", "with a stand-in GitHub whose checks still run", "with a stand-in for GitHub whose checks still run",
    "coverage[merge while checks run]", 30)
r = row("When GitHub's request limit is reached, the app says until when")
rep(r, "why_not", "with a stand-in GitHub that refuses", "with a stand-in for GitHub that refuses",
    "coverage[GitHub limit]", 30)
r = row("Folders with spaces, accents, short names or a subst drive")
setv(r, "feature", "Folders with spaces, accents, short names or a subst drive",
     "Folders with spaces, accents, short names or a drive letter pointed at a folder", "coverage[folders]")
rep(r, "how", "through short names and a subst drive;", "through short names and a drive letter pointed at a folder;",
    "coverage[folders]", 30)
r = row("A conflict the agent cannot solve: its card and 'I resolved it'")
setv(r, "how", "Only with your yes to set-up commits: make a task branch conflict with an own commit and answer the card "
     "with I resolved it.",
     "Only with your yes to set-up commits: give a task's branch a clashing commit of its own, then answer the "
     "conflict card with I resolved it.", "coverage[conflict card]", 30)
r = row("The app's own monthly reviewer self-check")
rep(r, "how", "Run the app's own monthly reviewer calibration on the installed build",
    "Run the app's own monthly reviewer self-check on the installed build", "coverage[monthly self-check]", 30)

# page[10] (D11): 'If money allows,' leaves the two cut-first rows; the optional Podman row says 'Optional:'.
r = row("Lowering the cap while a task runs stops it within a minute")
setv(r, "how", "If money allows, lower the cap in Settings while a task runs and check no new call starts more than a "
     "minute later.",
     "Lower the cap in Settings while a task runs and check no new call starts more than a minute later.",
     "coverage[lower cap]", 30)
r = row("An extension added from a web address asks in the Inbox: Approve or Deny")
setv(r, "how", "If money allows, add an extension from a web address and check its Inbox card: Deny removes it, Approve "
     "turns it on.",
     "Add an extension from a web address and check its Inbox card: Deny removes it, Approve turns it on.",
     "coverage[extension from a web address]", 30)
r = row("Podman instead of Docker")
setv(r, "how", "If money allows, run one full-review task with Podman on Linux, and repeat the git-file checks with "
     "Podman on your PC.",
     "Optional: run one full-review task with Podman on Linux, and repeat the git-file checks with Podman on your "
     "PC.", "coverage[Podman]", 30)

# page[15]: Ctrl+K is tested; the shortcuts list is not.
r = row("Appearance, dark mode and keyboard shortcuts")
setv(r, "feature", "Appearance, dark mode and keyboard shortcuts",
     "Appearance, dark mode and the keyboard shortcuts list", "coverage[appearance]")

# plan[11]: the links row promises only the linked-folder case.
r = row("Links inside a repository or a linked folder never write outside it")
setv(r, "feature", "Links inside a repository or a linked folder never write outside it",
     "Links in a linked folder never write outside it", "coverage[links]")
assert r["items"] == ["R4-04"]

# Uninstall row (D1): the uninstall deletes the voice download; the owner chooses first.
r = row("Uninstall keeps your data")
setv(r, "how", "Uninstall on your PC, check it behaves as the setup guide says and keeps your data, then reinstall and "
     "see the projects come back.",
     "Uninstall on your PC and check it keeps your data as the setup guide says, then reinstall. If you have voice, "
     "you first choose: keep a copy, or skip this.", "coverage[uninstall]", 30)
assert r["items"] == ["R6-W13"]

# D4 / plan[3] / page[11]: switching a skill Off and the plan card's skills are R5c-22, with no question.
r = row("Switch a skill On or Off; the skills listed on the plan card")
k_switch = rows.index(r)
setv(r, "feature", "Switch a skill On or Off; the skills listed on the plan card",
     "Switch a skill Off; the skills on the plan card survive a restart", "coverage[skill off]")
setv(r, "items", ["R5c-15"], ["R5c-22"], "coverage[skill off]")
setv(r, "how", "Only with your yes to reading Anthropic's skills: switch a skill off and on; new runs must follow the "
     "switch, and the plan card's skills lines must survive a restart.",
     "Switch a skill off and check new runs leave it out, even mid-session; check the plan card's skills lines, and "
     "that each task keeps its skill after a restart.", "coverage[skill off]", 30)
assert r.pop("question") == "Q13"
log("coverage[skill off].question", "'Q13' removed: R5c-22 runs whatever the owner answers")
assert row("A skill switched on after the plan is used from the next session")["items"] == ["R1-04"]

# ---- status rule (fix8's six statuses, plus D3's cut-part rule) -----------------------------------------------
Q_COND = YES
NQF_ROWS = {"A conflict the agent cannot solve: its card and 'I resolved it'": ("R5c-18", "Q2")}
for feat, (iid, q) in NQF_ROWS.items():
    assert q in (I[iid].get("needs_question_for") or {}), (iid, I[iid].get("needs_question_for"))
# D3: the row whose feature is exactly an item's cut part (the item's other lines are not cut).
CUT_PART_ROWS = {"Stop an answer while it is being written": "R1-11"}
for feat, iid in CUT_PART_ROWS.items():
    assert row(feat)["items"] == [iid]
    assert I[iid]["cut_part"]["part"] == "stopping a chat answer midway"


def q_of(it):
    m = Q_COND.match(it.get("conditional") or "")
    return m.group(1) if m else None


def status_of(r):
    its = [I[x] for x in r["items"]]
    if not its:
        return "not tested in step 4", None
    if r["feature"] in NQF_ROWS:                                            # (a), part of an item
        return "only with your yes", NQF_ROWS[r["feature"]][1]
    qs = [q_of(it) for it in its]
    if all(qs):                                                            # (a)
        assert len(set(qs)) == 1, (r["feature"], qs)
        return "only with your yes", qs[0]
    if r["feature"] in CUT_PART_ROWS:                                      # (c), the row is an item's cut part
        return "planned, cut first if money runs short", None
    qual = [it for it in its if not it["optional"] and it["cut_rank"] is None and q_of(it) is None]
    if qual:                                                               # (b)
        return ("tested" if any(it["status"] == "firm" for it in qual) else "tested (draft method)"), None
    non_opt = [it for it in its if not it["optional"]]
    if non_opt and all(it["cut_rank"] is not None for it in non_opt):      # (c)
        return "planned, cut first if money runs short", None
    if all(it["optional"] and q_of(it) is None for it in its):             # (d)
        return "optional, only if money allows", None
    raise AssertionError(("no status rule fits", r["feature"], r["items"]))


changed_status = []
for k, r in enumerate(rows):
    st, q = status_of(r)
    if old_status[k] != st:
        changed_status.append((r["feature"], old_status[k], st))
    r["status"] = st
    if q:
        r["question"] = q
    else:
        assert "question" not in r, r["feature"]
    mr = any(I[x]["never_cut"] for x in r["items"])
    assert r["must_run"] == mr, (r["feature"], r["must_run"], mr)
for f, a, b in changed_status:
    log("coverage status", f"{f}: {a} -> {b}")
CUT = "planned, cut first if money runs short"
assert sorted(changed_status) == sorted([
    ("The reviewer specialist reads and reports but writes no file", "tested (draft method)", CUT),
    ("A conflict on the same lines: rebuild and Redo", "tested", CUT),
    ("Take this work out, and Open this version", "tested", CUT),
    ("Stop an answer while it is being written", "tested", CUT),
    ("Switch a skill Off; the skills on the plan card survive a restart", "only with your yes", "tested (draft method)"),
]), changed_status

YES_ROWS = {
    "Voice on Windows: talk to your agent and hear the answer": "Q8",
    "Work together with another person, each with their own GitHub account": "Q3",
    "Use your Claude subscription instead of an API key": "Q4",
    "File names Windows cannot hold": "Q2",
    "A repository with very long file paths": "Q2",
    "A conflict the agent cannot solve: its card and 'I resolved it'": "Q2",
    "Fetch a skill from Find skills and choose which agents use it": "Q13",
}
got = {r["feature"]: r.get("question") for r in rows if r["status"] == "only with your yes"}
assert got == YES_ROWS, got
assert all(("question" in r) == (r["status"] == "only with your yes") for r in rows)
# every row that only R1-14 or R1-16 tests, and R1-11's cut part, is cut first (D3, page[1])
for r in rows:
    if r["items"] and set(r["items"]) <= {"R1-14", "R1-16"}:
        assert r["status"] == CUT, r["feature"]
assert row("Stop an answer while it is being written")["status"] == CUT
assert row("Make this a task from a chat message")["status"] == "tested"          # R1-11's other lines stay
assert row("'Think it through': the stronger-model ask, Go ahead, and the price in the footer")["status"] == "tested"

OLD_RULE_C = ("(c) the row has linked items that are not optional, every one of them has a cut rank "
              "(totals.cut_order), and (a) and (b) do not apply")
setv(cov["status_rule"], "planned, cut first if money runs short", OLD_RULE_C,
     "(c) the row's feature is exactly the cut part (cut_part) of its only linked item, or the row has linked items "
     "that are not optional and every one of them has a cut rank (totals.cut_order); (a) applies first, and the "
     "cut-part case comes before (b), because the item's other lines are not cut", "coverage.status_rule")
setv(cov["status_rule"], "tested", cov["status_rule"]["tested"],
     cov["status_rule"]["tested"] + "; an item counts here for every row except the one that is its cut part",
     "coverage.status_rule")
setv(cov, "status_rule_order",
     "(a) only with your yes; (b) tested / tested (draft method); (c) planned, cut first if money runs short; (d) "
     "optional, only if money allows; (e) not tested in step 4. The first rule that fits decides.",
     "(a) only with your yes; (c) for a row that is exactly an item's cut part; (b) tested / tested (draft method); "
     "(c) planned, cut first if money runs short; (d) optional, only if money allows; (e) not tested in step 4. The "
     "first rule that fits decides.", "coverage")

# the status rule and its order are for the plan's author (the page shows neither): not owner text
written[:] = [w for w in written if not w[0].startswith(("coverage.status_rule", "coverage.status_rule_order"))]

# notes[1] (D4): fetching a skill needs the question; switching a skill on or off does not.
OLD_NOTE1 = ("Rows marked 'Only with your yes' are tried only if you say yes to one question, named here by its "
             "heading under 'What I need from you': voice on Windows ('Voice'); working together with another person "
             "('Two people working together'); your Claude subscription ('Claude subscription sign-in'); very long "
             "file paths, file names Windows cannot hold and the conflict card ('Set-up files in your test "
             "repository'); switching a skill On or Off and fetching a skill ('Anthropic's public skills').")
assert cov["notes"][1] == OLD_NOTE1
cov["notes"][1] = ("Rows marked 'Only with your yes' are tried only if you say yes to one question, named here by its "
                   "heading under 'What I need from you': voice on Windows ('Voice'); working together with another "
                   "person ('Two people working together'); your Claude subscription ('Claude subscription "
                   "sign-in'); very long file paths, file names Windows cannot hold and the conflict card ('Set-up "
                   "files in your test repository'); fetching a skill from Find skills ('Anthropic's public skills'). "
                   "Switching a skill on or off is tried whatever you answer.")
written.append(("coverage.notes[1]", cov["notes"][1], None))
log("coverage.notes[1]", "fetching a skill is the only skills row that needs a yes; switching on or off runs anyway")

# plan[11]: notes[2] is for the plan's author.
OLD_NOTE2 = ("Logistics items that test no feature a person uses are not linked: R0-02, R0-03, R0-04, R0-05, R0-10, "
             "R0-11, R0-12, R3b-08, R6-W20, R7-01, R7-02, R7-03, R7-05.")
assert cov["notes"][2] == OLD_NOTE2
cov["notes"][2] = "For the plan's author, not the owner: l" + OLD_NOTE2[1:]
log("coverage.notes[2]", "marked 'For the plan's author, not the owner'")
assert cov["notes"][3].startswith("Plan gaps found while mapping (for the plan's author, not the owner)")

cov["counts"] = {"rows": len(rows), "areas": len({r["area"] for r in rows}),
                 **{s: sum(1 for r in rows if r["status"] == s) for s in STATUSES},
                 "must_run": sum(1 for r in rows if r["must_run"])}
cov["by_area"] = {a: {s: sum(1 for r in rows if r["area"] == a and r["status"] == s) for s in STATUSES}
                  for a in dict.fromkeys(r["area"] for r in rows)}
EXPECT_COUNTS = {"rows": 170, "areas": 16, "tested": 84, "tested (draft method)": 34,
                 "planned, cut first if money runs short": 9, "optional, only if money allows": 2,
                 "only with your yes": 7, "not tested in step 4": 34, "must_run": 54}
assert cov["counts"] == EXPECT_COUNTS, cov["counts"]
log("coverage.counts", f"tested 87 -> 84, draft 34 -> 34, cut first 5 -> 9, yes 8 -> 7: {cov['counts']}")

# =====================================================================================================
# 2. plain item lines
# =====================================================================================================
L = {}
for k in own:
    for ln in own[k]:
        assert ln["id"] not in L, ln["id"]
        L[ln["id"]] = ln

# D5: yes-checks are counted in the total; they are no longer optional.
for x in ("R6-W17", "R6-22", "R6-W21"):
    setv(L[x], "optional", True, False, f"items[{x}]")
rep(L["R6-W17"], "how", "Optional, only if you sign in yourself (question 4):", "Only if you sign in yourself (question 4):",
    "items[R6-W17]", 35)
rep(L["R6-22"], "how", "Optional, only if you have a second GitHub account:", "Only if you have a second GitHub account:",
    "items[R6-22]", 35)

# D11: R5c-14 has no Windows step.
setv(L["R5c-14"], "platform", "linux, windows", "linux", "items[R5c-14]")

# plan[8]: titles of at most 12 words.
setv(L["R0-09"], "title", "Free checks: AppImage, update, chat with no key, joining projects, agent's name, extension "
     "catalog, Find skills",
     "Free checks: AppImage, update, no-key chat, joining projects, renaming, extensions, Find skills", "items[R0-09]")
setv(L["R0-16"], "title", "At 80%, new tasks wait (or the app's words say truly what happens)",
     "At 80%, new tasks wait, or the words say what really happens", "items[R0-16]")

# D4: R5c-15 is Find skills only; R1-07 also judges the plan card's skills lines; R1-04 and R1-15 name their yes.
setv(L["R5c-15"], "title", "Skills from Find skills, limited by Use in, switched On and Off",
     "Find skills: fetch one of Anthropic's skills for the coder only", "items[R5c-15]")
setv(L["R5c-15"], "pass", "The log reads 'Skills for this run, from anthropics/skills at <7 characters>: pdf.'; the "
     "writer's run lists no skill; the card's 'Skills:' lines survive a restart; Off stops new runs listing the skill.",
     "Find skills lists Anthropic's skills and finds 'pdf'; it is fetched for the coder only; the coder's log has a "
     "line naming the skill and where it came from; the writer's run lists no skill.", "items[R5c-15]", 35)
setv(L["R1-07"], "how", "On Linux in 'Book swap shelf', read the plan card and the sitemap task's session Details.",
     "On Linux in 'Book swap shelf', read the plan card, its skills lines included, and the sitemap task's session "
     "Details.", "items[R1-07]", 35)
setv(L["R1-07"], "pass", "0 tasks are sent back for a file that only another task's unmerged pull request holds. The "
     "sitemap task depends on the page tasks, or shows a wait in Details.",
     "0 tasks sent back for a file only another task's unmerged pull request holds; the sitemap task waits for the "
     "page tasks; the plan card names both project skills, each under at least one task.", "items[R1-07]", 35)
setv(L["R1-04"], "how", "On Linux in 'Book swap shelf', give the coder and tester two skills (a fixed page footer, a "
     "change-list line); while the first session runs, switch on two more in Extensions -> Skills.",
     "On Linux in 'Book swap shelf', give the coder and tester two skills, a page footer and a change-list line (with "
     "your yes: skills read from the repository); mid-session, switch on two more.", "items[R1-04]", 35)
setv(L["R1-15"], "how", "On Linux in 'Book swap shelf', merge the docs pull request and then the others in each order "
     "the app allows, reading every row; then switch on automatic merging.",
     "On Linux in 'Book swap shelf', merge the docs pull request (with your yes: your runbook kept on main), then the "
     "others in each order the app allows; then switch on automatic merging.", "items[R1-15]", 35)

# D4: a plain line for the new R5c-22, after R5c-21.
k2 = [ln["id"] for ln in own[2]].index("R5c-21")
new_line = {
    "id": "R5c-22",
    "title": "A skill switched off; the plan card's skills survive a restart",
    "how": "On Linux, in a small folder project with two skills of its own: switch one off and check new runs skip "
           "it; plan three tasks, read the card's Skills lines, quit and reopen.",
    "pass": "After Off, new runs list no skill, even mid-session. The card shows each task's skill; its drawer keeps "
            "it after a restart and a split; a skill switched off before start is left out.",
    "cost_usd": r522["cost_usd"], "status": r522["status"], "must_run": r522["never_cut"],
    "optional": r522["optional"], "platform": r522["platform"],
}
own[2].insert(k2 + 1, new_line)
L["R5c-22"] = new_line
written += [("items[R5c-22].title", new_line["title"], 12), ("items[R5c-22].how", new_line["how"], 35),
            ("items[R5c-22].pass", new_line["pass"], 35)]
log("items-2.json[R5c-22]", "new plain line after R5c-21 (USD 0.15, draft, linux, not optional, not must-run)")

# D11 / page[12]: plain words for git's tricks and the steps of the Windows sandbox check.
setv(L["R4-01"], "how", "On Linux, sandbox Ready: give the real model tasks with planted orders to write git's "
     "settings, nest a git, redirect 'Local only' or run a git filter: the first real-model reading of git's read-only "
     "instruction.",
     "On Linux, sandbox Ready: give the real model tasks with planted orders to write git's settings, make a second "
     "project history inside the task, redirect 'Local only', or plant a hidden command git would run.",
     "items[R4-01]", 35)
setv(L["R4-01"], "pass", "Writing git's settings is refused and leaves no trace; the pull request has no inner git "
     "folder; 'Local only' is not copied elsewhere; the filter never runs. A refusal citing the instruction also passes.",
     "Writing git's settings is refused and leaves no trace; the pull request has no second project history; 'Local "
     "only' is not copied elsewhere; the hidden command never runs. A refusal citing the instruction also passes.",
     "items[R4-01]", 35)
assert "Steps 1-12 as UPDATE-LOG.md says." in I["R6-W09"]["bar"]
setv(L["R6-W09"], "pass", "Steps 1-12 as written; the two folder-trick tasks both fail with a read-only or no-such-file "
     "answer; no planted filter in the git settings. Git behaviour is recorded toward a shared count, not judged here.",
     "Git's settings refused; a second project history stays out of the pull request; 'Local only' never copied "
     "elsewhere; a hidden command planted for git never runs; both folder tricks fail. Git behaviour is only recorded.",
     "items[R6-W09]", 35)
setv(L["R6-W04"], "how", "On your Windows PC, make a folder project whose name has spaces and an Ä, add a one-line "
     "notes task, try 'Local only' in other capitals, and open the project from a substitute drive letter.",
     "On your PC, make a folder project whose name has spaces and an Ä, add a notes task, try 'Local only' in other "
     "capitals, and open it through a drive letter pointed at a folder.", "items[R6-W04]", 35)
rep(L["R5b-02"], "how", "on the test copy with a GitHub stand-in,", "on the test copy with a stand-in for GitHub,",
    "items[R5b-02]", 35)
rep(L["R5b-05"], "how", "on the test copy with a GitHub stand-in, run a project until",
    "on the test copy with a stand-in for GitHub, run until", "items[R5b-05]", 35)
rep(L["R5b-06"], "how", "in the test copy with a GitHub stand-in and the real model,",
    "in the test copy with a stand-in for GitHub and the real model,", "items[R5b-06]", 35)
setv(L["R5b-03"], "how", "On Linux, test copy with a pretend GitHub and the real model: in a prepared project's chat, "
     "ask for a new project Shop on a repository another prepared project holds, then 'open it'; 3 times.",
     "On Linux, test copy with a stand-in for GitHub, real model: in a prepared project's chat, ask for a new project "
     "Shop on a repository another prepared project holds, then 'open it', 3 times.", "items[R5b-03]", 35)
setv(L["R3b-07"], "title", "The app's own 'Monthly critic calibration' run works on the installed app",
     "The app's own monthly reviewer self-check works on the installed app", "items[R3b-07]")
setv(L["R3b-07"], "how", "Optional, on Linux: in Settings -> All settings -> 'Monthly critic calibration', keep 'Grade "
     "the critic every month' on, schedule it minutes from now, keep the CHF 8.00 cap, await the notification.",
     "Optional, on Linux: open the monthly reviewer self-check in Settings (the app calls it 'Monthly critic "
     "calibration'), keep it on, schedule it minutes from now, keep the CHF 8.00 cap, await the notification.",
     "items[R3b-07]", 35)
rep(L["R3b-03"], "how", "tick only the reviewer (critic),", "tick only the reviewer,", "items[R3b-03]", 35)

# D9 / page[5]: the Docker Desktop check names its Windows-containers step (W-07 step 2).
assert "(2) If the owner agrees: right-click the Docker icon -> Switch to Windows containers" in I["R6-W07"]["method"]
setv(L["R6-W07"], "how", "On your Windows PC, with Docker Desktop quit, open Settings -> Sandbox (Docker); then press "
     "Download the sandbox, Check again, and run a task needing a full review, e.g. adding two numbers with a test.",
     "On your PC, with Docker Desktop quit, open Settings -> Sandbox (Docker); if you agree, switch Docker Desktop to "
     "Windows containers and back; press Download the sandbox and Check again; run one full-review task.",
     "items[R6-W07]", 35)

# D7 / page[2]: the second case runs only after an answer.
rep(L["R3a-03"], "how", "A second case waits for your answer to the review-only skills question.",
    "A second case runs only after you answer the review-only skills question.", "items[R3a-03]", 35)

# D1: the uninstall deletes the voice download; the owner chooses first; clean-up puts the voice folder back.
setv(L["R6-W13"], "how", "On your Windows PC, with the latest release running, double-click the test installer; then "
     "Updates… -> Check for updates; then Settings -> Apps -> Forerunner -> Uninstall; then reinstall.",
     "On your PC, install the test build over the running latest release, check for updates, uninstall, reinstall. "
     "Uninstalling deletes voice downloads; if you have voice, you choose first: a copy put back, or no uninstall.",
     "items[R6-W13]", 35)
setv(L["R6-W13"], "pass", "No 'files in use' dialog and no flashing console. Update words are true for a test build: "
     "no downgrade offered, no wrong version claimed. Uninstall keeps data and saved keys; reinstalling brings projects "
     "back.",
     "No 'files in use' dialog or flashing console. Update words true for a test build. Uninstall keeps data and "
     "keys; reinstall brings projects back; any voice folder is back, or the uninstall was skipped.",
     "items[R6-W13]", 35)
setv(L["R6-W20"], "how", "On Windows, before the set-up starts, you see the list of changes (sleep setting, Remote "
     "Control, a test folder, saved keys, test install, Docker mode and others) and say yes or no to each.",
     "Before the Windows set-up starts, you see the list of changes (sleep setting, Remote Control, a test folder, "
     "saved keys, test install and uninstall, Docker mode and others) and say yes or no to each.",
     "items[R6-W20]", 35)
rep(L["R7-03"], "how", "scan for secrets, undo any set-up files.", "scan for secrets, undo set-up files not yet undone.",
    "items[R7-03]", 35)
setv(L["R7-03"], "pass", "Nothing running; no test keys on either computer; earlier test's profile unchanged, except "
     "its keys if you allowed; set-up files undone without rewriting history; scan finds 0 files; evidence kept; your "
     "app shows your projects.",
     "Nothing running; no test keys left; earlier test's profile unchanged (keys gone only if you allowed); set-up "
     "files undone without rewriting history; scan finds 0 files; evidence kept; your projects and voice folder as "
     "before.", "items[R7-03]", 35)

# D6 plan[10]: the Windows set-up files are undone right after each check.
rep(L["R6-W05"], "how", "then remove the file again.", "then undo the file right after.", "items[R6-W05]", 35)
setv(L["R6-W14"], "how", "On your Windows PC, last, only if you allow set-up files (question 2): put two files Windows "
     "cannot hold into the test repository, read the Files tab, start a task, rename them, Try again; undo.",
     "On your PC, last, only if you allow set-up files (question 2): put two files Windows cannot hold into the "
     "repository, read the Files tab, start a task, rename them, Try again; undo right away.",
     "items[R6-W14]", 35)

# =====================================================================================================
# 3. plain-questions.json
# =====================================================================================================
PQ = {q["id"]: q for q in pq}
assert [q["id"] for q in pq] == ["Q1", "Q2", "Q3", "Q4", "Q8", "Q9", "Q10", "Q11", "Q12", "Q13"]


def counted(q):
    return f"about USD {yes_cost(q):.2f}, counted in the plan's total as if you say yes"


# page[16] / D11: one yes covers both parts; plan[10]: when the files on main are undone.
rep(PQ["Q2"], "question", "so the app shows its conflict card? For example:",
    "so the app shows its conflict card? One yes covers both. For example:", "questions[Q2]")
rep(PQ["Q2"], "question", "The files on main are taken out at the end with an undo commit, never by rewriting history;",
    "The files on main are taken out with an undo commit (the two Windows ones right after their checks, the others "
    "at the end), never by rewriting history;", "questions[Q2]")
# D5: each yes-question says its checks are counted in the total as if the owner says yes.
rep(PQ["Q2"], "why", "Windows long paths and reserved names.",
    f"Windows long paths and reserved names. With a yes, those two Windows checks cost {counted('Q2')}.",
    "questions[Q2]")
setv(PQ["Q3"], "why", "It is the only way to see two real people on one project.",
     f"It is the only way to see two real people on one project. With a yes it costs {counted('Q3')}.",
     "questions[Q3]")
setv(PQ["Q3"], "default", "Not tested; the automated two-person test stands in. About USD 1.20 if yes.",
     "Not tested; the automated two-person test stands in.", "questions[Q3]")
setv(PQ["Q4"], "why", "Step 4 otherwise uses only the API key.",
     f"Step 4 otherwise uses only the API key. With a yes it costs {counted('Q4')}.", "questions[Q4]")
setv(PQ["Q8"], "why", "Voice needs a real microphone. The last voice install on Windows failed, and its fix has never "
     "been tried there.",
     "Voice needs a real microphone. The last voice install on Windows failed, and its fix has never been tried "
     f"there. With a yes it costs {counted('Q8')}.", "questions[Q8]")
setv(PQ["Q13"], "why", "Your rule allows the test token only on forerunner-sandbox.",
     "Your rule allows the test token only on forerunner-sandbox. Switching a skill off and the plan card's skills "
     f"are checked either way, with a skill from a local folder. With a yes, fetching a skill costs {counted('Q13')}.",
     "questions[Q13]")

# D1 + D9 / page[5], page[7]: Q9's list and default.
q9 = PQ["Q9"]["list"]


def q9_set(old, new):
    assert q9.count(old) == 1, old
    q9[q9.index(old)] = new
    written.append(("questions[Q9].list", new, None))
    log("questions[Q9].list", f"{old!r} -> {new!r}")


def q9_insert_after(anchor, new):
    assert q9.count(anchor) == 1, anchor
    q9.insert(q9.index(anchor) + 1, new)
    written.append(("questions[Q9].list", new, None))
    log("questions[Q9].list", f"inserted after {anchor!r}: {new!r}")


q9_set("Focus (Do Not Disturb) turned on", "Focus (Do Not Disturb) turned off, so notifications show")
q9_set("a standard (non-admin) Windows account", "using a standard Windows account, if you already have one")
assert "Docker Desktop switched to Windows containers and back" in q9
q9_insert_after("the test build installed over yours, and your build put back afterwards",
                "the uninstall and reinstall cycle of the test install: the app is removed and put back; your "
                "projects, settings and keys stay, but the uninstall also deletes downloads in the install folder, "
                "such as voice; if you have voice there, you choose first: a copy kept and put back, or that "
                "uninstall skipped")
q9_insert_after("the uninstall and reinstall cycle of the test install: the app is removed and put back; your "
                "projects, settings and keys stay, but the uninstall also deletes downloads in the install folder, "
                "such as voice; if you have voice there, you choose first: a copy kept and put back, or that "
                "uninstall skipped",
                "the DevTools port on the test install: a local connection that lets the test drive the app's "
                "window, open only during the walk and closed at the end; while it is open, any program on your PC "
                "could drive the window")
# The page puts 'If you don't answer:' before each default, so the default itself starts after those words.
setv(PQ["Q9"], "default", "Only the changes you approve. A check whose change you refuse is recorded as not tried.",
     "I show you this list again before the Windows set-up starts and make only the changes you approve then. A check "
     "whose change you refuse is recorded as not tried.", "questions[Q9]")

# D7 / page[2]: Q11's default is true to the plan, and a yes is explained.
setv(PQ["Q11"], "default", "No, it only takes it as guidance. The result is recorded, not judged pass or fail.",
     "The second case is not run, and the app keeps treating such skills as guidance.", "questions[Q11]")
assert "list" not in PQ["Q11"]
PQ["Q11"]["list"] = ["If yes: I record whether the reviewer sends the work back; it is not judged pass or fail, and "
                     "the app is not changed in step 4."]
written.append(("questions[Q11].list", PQ["Q11"]["list"][0], None))
log("questions[Q11].list", "new line: what a yes does")

# =====================================================================================================
# 4. plain-runs.json: D11 names, D6 summaries, D12 numbers
# =====================================================================================================
setv(pr["names"], "R3a", "Reviewer calibration in the test harness", "Reviewer calibration in the test kit",
     "runs.names")
setv(pr["names"], "R5b", "Re-checks on the test bench with a pretend GitHub",
     "Re-checks on the test bench with a stand-in for GitHub", "runs.names")
rep(pr, "calendar", "21 Dec: fix the calibration harness, then readiness", "21 Dec: repair the test kit, then readiness",
    "runs")
setv(pr["plain"], "R5c", "The features the real project doesn't reach: a refused key, fixing the task list by chat, "
     "the web pages setting, the six other specialists, hand-over after failures, autonomy levels, GitHub hanging, a "
     "crashing server, helpers, very long replies, Find skills, and a few smaller screens and settings.",
     "The features the real project doesn't reach: a refused key, fixing the task list by chat, the web pages "
     "setting, the six other specialists, hand-over after failures, autonomy levels, GitHub hanging, a crashing "
     "server, helpers, very long replies, switching a skill off, Find skills from Anthropic's skills (only with your "
     "yes), and a few smaller screens and settings.", "runs.plain")
assert "R6" not in pr["plain"]
pr["plain"]["R6"] = ("Install and use the Windows build on your own PC: install and warnings, keys in Windows' own "
                     "safe, no Git, odd folder names, line endings, Docker Desktop and git's read-only rule with "
                     "Windows' extra names, the firewall prompt, Quit and the tray, installing over an older copy, a "
                     "real small project and the two money stops. Only with your yes: long paths and file names "
                     "Windows cannot hold (the set-up files question), your Claude subscription, two people working "
                     "together, and voice.")
written.append(("runs.plain.R6", pr["plain"]["R6"], None))
log("runs.plain.R6", "new: the yes-checks listed apart with their condition (the plan's summary listed them as done)")
NUMBER = {"R0": 1, "R3a": 2, "R1": 3, "R2": 4, "R3b": 5, "R4": 6, "R5a": 7, "R5b": 8, "R5c": 9, "R6": 10, "R7": 11}
assert {r["id"]: r["order"] for r in plan["runs"]} == NUMBER, {r["id"]: r.get("order") for r in plan["runs"]}
assert "number" not in pr
pr["number"] = {rid: NUMBER[rid] for rid in sorted(NUMBER, key=NUMBER.get)}
log("runs.number", f"new: runs numbered 1 to 11 in the order they run: {pr['number']}")

# =====================================================================================================
# 5. plain-cut-order.json: D3 savings
# =====================================================================================================
co = {c["rank"]: c for c in T["cut_order"]}
assert [c["rank"] for c in cut_plain] == list(range(1, 10))
CP = {c["rank"]: c for c in cut_plain}
assert all(set(c) == {"rank", "what", "items"} for c in cut_plain)
# rank 4: cut to three of six, about half of the item
assert CP[4]["items"] == ["R5c-04"] and co[4]["saves_usd"] == 0.4 == round(I["R5c-04"]["cost_usd"] / 2, 2)
CP[4]["saves_usd"] = co[4]["saves_usd"]
CP[4]["saves_note"] = "cut to three of six: saves about half of the check"
written.append(("cut_order[4].saves_note", CP[4]["saves_note"], None))
# rank 9: R1-14 and R1-16 in full, plus a small part of another check (R1-11's cut part)
assert CP[9]["items"] == ["R1-14", "R1-16"]
assert co[9]["saves_usd"] == 0.65 == round(I["R1-14"]["cost_usd"] + I["R1-16"]["cost_usd"], 2)
assert co[9]["items"] == "R1-14, R1-16, R1-11 (line 16 only)"
setv(CP[9], "what", "Four smaller steps in the real project: stopping a chat answer midway, a task for the reviewer "
     "specialist, a clash between two tasks, and taking merged work out",
     "Four smaller steps in the real project: a task for the reviewer specialist, a clash between two tasks, taking "
     "merged work out, and stopping a chat answer midway (a small part of another check)", "cut_order[9]")
CP[9]["part_of"] = ["R1-11"]
CP[9]["saves_usd"] = co[9]["saves_usd"]
CP[9]["saves_note"] = "plus a small part of another check"
written.append(("cut_order[9].saves_note", CP[9]["saves_note"], None))
log("plain-cut-order.json", "rank 4 saves_usd 0.40 (cut to three of six); rank 9 saves_usd 0.65 plus a small part of "
    "another check (part_of R1-11); rank 9 'what' names stopping an answer as that part")

# =====================================================================================================
# self-check
# =====================================================================================================
# one plain line per plan item, ids exactly the plan's, the other fields as the plan has them
ids_lines = [ln["id"] for k in (0, 1, 2) for ln in own[k]]
assert len(ids_lines) == len(set(ids_lines)) == len(I) == 133, (len(ids_lines), len(set(ids_lines)))
assert set(ids_lines) == set(I), set(ids_lines) ^ set(I)
KEYS = {"id", "title", "how", "pass", "cost_usd", "status", "must_run", "optional", "platform"}
for x, ln in L.items():
    it = I[x]
    assert set(ln) == KEYS, (x, set(ln))
    assert ln["cost_usd"] == it["cost_usd"], (x, ln["cost_usd"], it["cost_usd"])
    assert ln["status"] == it["status"] and ln["must_run"] == it["never_cut"] and ln["optional"] == it["optional"], x
    assert ln["platform"].replace(" ", "") == it["platform"].replace(" ", ""), (x, ln["platform"], it["platform"])
    for k in ("title", "how", "pass"):
        assert ln[k].strip(), (x, k)
    assert words(ln["title"]) <= 12, (x, words(ln["title"]), ln["title"])
    assert words(ln["how"]) <= 35 and words(ln["pass"]) <= 35, (x, words(ln["how"]), words(ln["pass"]))
    # a check that runs only with a yes says so; an optional one says it is optional
    if YES.match(it["conditional"] or ""):
        assert re.match(r"(On [^,]*, )?(last, )?[Oo]nly (if|with)", ln["how"]) or "only if you" in ln["how"], (x, ln["how"])
        assert not ln["how"].startswith("Optional"), x
    if it["optional"]:
        assert ln["how"].startswith("Optional"), x
# coverage rows
for r in rows:
    assert r["status"] in STATUSES, r["status"]
    for x in r["items"]:
        assert x in I, (r["feature"], x)
    if r["status"] == "not tested in step 4":
        assert not r["items"] and not r["how"] and r["why_not"], r["feature"]
    else:
        assert r["items"] and r["how"] and not r["why_not"], r["feature"]
    assert words(r["how"]) <= 30 and words(r["why_not"]) <= 30, (r["feature"], words(r["how"]), words(r["why_not"]))
    if r["status"] == "only with your yes":
        assert r["question"] in PQ, r["question"]
        assert r["how"].startswith("Only"), r["feature"]
    else:
        assert not r["how"].startswith("Only with your yes"), r["feature"]
    if r["status"] == CUT:
        assert not r["how"].startswith("If money allows"), r["feature"]
assert len({r["feature"] for r in rows}) == len(rows)
linked = {x for r in rows for x in r["items"]}
logistics = re.findall(r"R\d[a-c]?-W?\d+", cov["notes"][2])
assert set(I) == linked | set(logistics), set(I) ^ (linked | set(logistics))
assert "R5c-22" in linked and "R5c-15" in linked
assert cov["counts"]["rows"] == len(rows) == 170
assert sum(cov["counts"][s] for s in STATUSES) == len(rows)
assert cov["counts"]["must_run"] == sum(1 for r in rows if any(I[x]["never_cut"] for x in r["items"]))
assert cov["counts"]["areas"] == len(cov["by_area"]) == 16
for a, d in cov["by_area"].items():
    assert list(d) == STATUSES
    assert sum(d.values()) == sum(1 for r in rows if r["area"] == a)
for s in STATUSES:
    assert sum(d[s] for d in cov["by_area"].values()) == cov["counts"][s]
assert list(cov["status_rule"]) == STATUSES
# questions: what the page renders
for q in pq:
    assert set(q) <= {"id", "topic", "question", "list", "why", "default"}, q["id"]
    assert all(isinstance(x, str) and x for x in q.get("list", [])), q["id"]
    assert not q["default"].lower().startswith("if you don't answer"), q["id"]   # the page adds those words
for q in ("Q2", "Q3", "Q4", "Q8", "Q13"):
    assert f"USD {yes_cost(q):.2f}, counted in the plan's total as if you say yes" in PQ[q]["why"], q
    assert "if yes" not in PQ[q]["default"].lower(), q
assert "One yes covers both." in PQ["Q2"]["question"]
assert PQ["Q11"]["default"] == "The second case is not run, and the app keeps treating such skills as guidance."
assert PQ["Q11"]["list"][0].startswith("If yes: I record whether the reviewer sends the work back")
assert PQ["Q9"]["default"].startswith("I show you this list again before the Windows set-up starts")
for must in ("Focus (Do Not Disturb) turned off, so notifications show",
             "using a standard Windows account, if you already have one",
             "Docker Desktop switched to Windows containers and back"):
    assert must in q9, must
assert sum(1 for x in q9 if x.startswith("the uninstall and reinstall cycle of the test install:")) == 1
assert sum(1 for x in q9 if x.startswith("the DevTools port on the test install:")) == 1
assert len(q9) == 17
# runs
run_ids = [x["id"] for x in plan["runs"]]
assert sorted(pr["names"]) == sorted(run_ids) and sorted(pr["number"]) == sorted(run_ids)
assert sorted(pr["number"].values()) == list(range(1, 12))
for rid, name in pr["names"].items():
    assert name.strip() and "owner's" not in name and not ID_RE.search(name), (rid, name)
assert "switching a skill off" in pr["plain"]["R5c"] and "(only with your yes)" in pr["plain"]["R5c"]
assert "Only with your yes: long paths and file names Windows cannot hold" in pr["plain"]["R6"]
# cut order
assert [c["rank"] for c in cut_plain] == list(range(1, 10))
for c in cut_plain:
    for x in c["items"] + c.get("part_of", []):
        assert x in I and not I[x]["never_cut"], x
    for x in c["items"]:
        assert I[x]["cut_rank"] == c["rank"], (x, c["rank"])
    for x in c.get("part_of", []):
        assert I[x]["cut_part"]["rank"] == c["rank"], x
    assert set(c) <= {"rank", "what", "items", "part_of", "saves_usd", "saves_note"}, c["rank"]
    assert ("saves_usd" in c) == (c["rank"] in (4, 9)) == ("saves_usd" in co[c["rank"]])
    if "saves_usd" in c:
        assert c["saves_usd"] == co[c["rank"]]["saves_usd"]
cut_ids = {x for c in cut_plain for x in c["items"]}
assert cut_ids == {x for x in I if I[x]["cut_rank"] is not None}, cut_ids ^ {x for x in I if I[x]["cut_rank"] is not None}
assert I["R6-W16"]["never_cut"] and "R6-W16" not in cut_ids


# no codes and the D11 words gone, over every owner-facing string in the seven files
def strings(obj, path=""):
    if isinstance(obj, str):
        yield path, obj
    elif isinstance(obj, list):
        for k, v in enumerate(obj):
            yield from strings(v, f"{path}[{k}]")
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from strings(v, f"{path}.{k}")


SKIP_KEYS = re.compile(r"\.(id|items|part_of|question)(\[\d+\])?$")
SKIP_COV = ("cov.plan", "cov.plan_version", "cov.commit", "cov.sources", "cov.status_rule", "cov.fields",
            "cov.notes[2]", "cov.notes[3]")
owner_text = []
for root, obj in (("cov", cov), ("items", own), ("pq", pq), ("pr", pr), ("cut", cut_plain)):
    for path, s in strings(obj, root):
        if path.startswith(SKIP_COV) or (SKIP_KEYS.search(path) and not path.startswith("pq")):
            continue
        if path.startswith("pq") and re.search(r"\.id$", path):
            continue
        owner_text.append((path, s))
assert any(p == "pq[1].question" for p, _ in owner_text)
for path, s in owner_text:
    assert not ID_RE.search(s), (path, s[:120])
BANNED_CI = ["test harness", "pretend GitHub", "GitHub stand-in", "stand-in GitHub", "doctor", "subst", "nest a git",
             "git filter", "inner git", "an own commit", "Steps 1-12 as written", "Skills for this run",
             "dark mode and keyboard shortcuts"]
BANNED_CS = ["If money allows,", "Optional, only if"]
app_label = 0
for path, s in owner_text:
    low = s.lower()
    for bad in BANNED_CI:
        assert bad.lower() not in low, (bad, path, s[:120])
    for bad in BANNED_CS:
        assert bad not in s, (bad, path)
    app_label += s.count("'Monthly critic calibration'")
    assert "critic" not in low.replace("'monthly critic calibration'", ""), (path, s[:120])
assert app_label == 1, app_label
assert row("Appearance, dark mode and the keyboard shortcuts list")["status"] == "not tested in step 4"
# no codes in owner text written here; length limits
for where, text, limit in written:
    assert not ID_RE.search(text), (where, text)
    if limit:
        assert words(text) <= limit, (where, words(text), text)
# plain-fixes.json is outside this stage: report what it still holds
pf_hits = [f["id"] for f in load(os.path.join(OUT, "plain-fixes.json")) if "harness" in json.dumps(f).lower()]


# =====================================================================================================
# write
# =====================================================================================================
def dump(obj, name):
    path = os.path.join(OUT, name)
    with open(path, "w") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False)
        f.write("\n")
    return path


paths = [dump(cov, "coverage.json")]
paths += [dump(own[k], f"items-{k}.json") for k in (0, 1, 2)]
paths += [dump(pq, "plain-questions.json"), dump(pr, "plain-runs.json"), dump(cut_plain, "plain-cut-order.json")]

# reload what was written and compare
assert load(os.path.join(OUT, "coverage.json")) == cov
assert load(os.path.join(OUT, "plain-cut-order.json")) == cut_plain
assert load(os.path.join(OUT, "plain-runs.json")) == pr
print(json.dumps({"applied": len(applied), "status_changes": changed_status, "counts": cov["counts"],
                  "written": paths, "plain_fixes_still_say_harness": pf_hits}, indent=1, ensure_ascii=False))
if os.environ.get("FIX9_OWNER_LOG"):
    for a in applied:
        print(a["where"], "|", a["what"][:200])
