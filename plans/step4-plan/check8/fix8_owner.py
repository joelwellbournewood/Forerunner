#!/usr/bin/env python3
"""Owner-file stage of check 8 (check7-findings.json, lead decisions 1-6).

Reads the live plan.v4.json (already fixed by fix8.py; read only) and the backup copies of the owner files in
check8/backup/owner/, applies the edits below with an assertion on every old value, runs the self-check, then
writes the live files in owner/: coverage.json, items-0.json, items-1.json, items-2.json, plain-questions.json,
plain-runs.json (unchanged, validated) and the new plain-cut-order.json. Re-runnable: every run starts from the
backup copies.  Run: python3 -I check8/fix8_owner.py
"""
import json
import os
import re

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check8", "backup", "owner")
OUT = os.path.join(P, "owner")


def load(path):
    with open(path) as f:
        return json.load(f)


plan = load(os.path.join(P, "plan.v4.json"))
cov = load(os.path.join(B, "coverage.json"))
own = {k: load(os.path.join(B, f"items-{k}.json")) for k in (0, 1, 2)}
pq = load(os.path.join(B, "plain-questions.json"))
pr = load(os.path.join(B, "plain-runs.json"))

# The plan stage ran first: its record is the last verification key.
assert list(plan["verification"].keys())[-1] == "v4_fix8", list(plan["verification"].keys())[-3:]
I = {i["id"]: i for i in plan["items"]}
assert len(I) == len(plan["items"]) == 132, len(plan["items"])
T = plan["totals"]

applied = []
written = []  # every owner-facing string this script writes (checked for codes and length)
ID_RE = re.compile(r"R\d|R0-|U-\d|S4-|\bQ\d")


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
    written.append((where + "." + key, new, limit))
    log(where + "." + key, f"{old!r} -> {new!r}")


# =====================================================================================================
# 1-2. coverage.json
# =====================================================================================================
STATUSES = ["tested", "tested (draft method)", "planned, cut first if money runs short",
            "optional, only if money allows", "only with your yes", "not tested in step 4"]
OLD_STATUSES = ["tested", "tested (draft method)", "tested only if money allows", "not tested in step 4"]
rows = cov["rows"]
assert len(rows) == 169 and all(r["status"] in OLD_STATUSES for r in rows)
assert all("question" not in r for r in rows)
old_status = {r["feature"]: r["status"] for r in rows}


def row(feature):
    hits = [r for r in rows if r["feature"] == feature]
    assert len(hits) == 1, (feature, len(hits))
    return hits[0]


# page[10]: the rename row promises chat; the plan checks the header only.
r = row("Rename your agent; the header and chat use the new name")
setv(r, "feature", "Rename your agent; the header and chat use the new name",
     "Rename your agent; the header uses the new name", "coverage[rename]")
assert r["items"] == ["R0-09"] and "header" in r["how"]

# page[11]: an overstated summary cannot be forced.
r = row("Session review: the agent's summary checked against what really happened")
setv(r, "how", "Read each session's review and check that a summary claiming more than the records show is flagged.",
     "Read each session's review: a summary that claims more than the records show is flagged if one occurs; "
     "it cannot be forced.", "coverage[session review]", 30)
assert r["items"] == ["R1-20"] and r["must_run"] is True

# page[14]: nothing changes the ask-first amount.
r = row("'Chat asks first' before a longer or dearer answer (from CHF 0.10)")
setv(r, "how", "Ask a question priced over the set amount and check chat asks first; change the amount and check "
     "its change card.", "Ask a chat question priced over CHF 0.10 and check chat asks first before it answers.",
     "coverage[chat asks first]", 30)
assert r["items"] == ["R5c-14"]
assert "ask a chat question priced over CHF 0.10" in I["R5c-14"]["method"]

# page[15]: the palette only starts a session.
r = row("Command palette (Ctrl+K)")
setv(r, "how", "Open the palette with Ctrl+K and start and stop a session from it.",
     "Open the palette with Ctrl+K and start a session from it.", "coverage[palette]", 30)
assert "the palette starts a session" in json.dumps(plan["runs"][[x["id"] for x in plan["runs"]].index("R1")]["lines"])

# plan[18]: the links row how was 33 words.
r = row("Links inside a repository or a linked folder never write outside it")
setv(r, "how", "Put links that point outside the project in a linked folder and check no task, open or copy writes "
     "anything outside it. Links committed to a repository are left to the automated tests.",
     "Put links that point outside the project in a linked folder; no task, open or copy may write outside it. "
     "Links committed to a repository stay with the automated tests.", "coverage[links]", 30)
assert r["items"] == ["R4-04"]

# page[18]: the 80% row allows the words route too.
r = row("At 80% of a cap or budget, no new task starts")
setv(r, "feature", "At 80% of a cap or budget, no new task starts",
     "At 80% of a cap or budget, new tasks wait (or the app's words say truly what happens)", "coverage[80%]")
assert "only if (i) breaks a documented rule" in I["R0-16"]["method"]

# page[16]: internal names in row titles.
r = row("The planner's new instructions (project-manager version 1.2.0), checked with the real model")
setv(r, "feature", "The planner's new instructions (project-manager version 1.2.0), checked with the real model",
     "The planner's new instructions (version 1.2.0), checked with the real model", "coverage[planner]")
r = row("The reviewer's new instructions (critic version 1.7.0): catches planted faults, accepts clean work")
setv(r, "feature", "The reviewer's new instructions (critic version 1.7.0): catches planted faults, accepts clean work",
     "The reviewer's new instructions (version 1.7.0): catches planted faults, accepts clean work", "coverage[reviewer]")
r = row("An agent uses a connector (MCP server) in its work")
setv(r, "feature", "An agent uses a connector (MCP server) in its work",
     "An agent uses a connector to an outside tool or service in its work", "coverage[connector]")

# page[8]: Find skills without the token is R0-09 step 6; 'fetch one' needs the Anthropic skills question.
assert "(6) S4-31 on the no-token profile fr-4-nokey: Extensions -> Skills -> Find skills, read a skill's source " \
       "and the Use in editor (no fetch that costs money)." in I["R0-09"]["method"]
assert I["R5c-15"]["conditional"] == "only if Q13 is yes"
assert "Find skills, 'pdf', Use in only the coder in Invoices" in I["R5c-15"]["method"]
assert "The writer's run lists no skill." in I["R5c-15"]["bar"]
r = row("Find skills and fetch one; the Use in editor")
k_find = rows.index(r)
setv(r, "feature", "Find skills and fetch one; the Use in editor",
     "Find skills: browse the skill sources and read a skill; the Use in editor", "coverage[find skills]")
setv(r, "items", ["R0-09", "R5c-15"], ["R0-09"], "coverage[find skills]")
setv(r, "how", "Search the trusted skill sources, read a skill's source, fetch one and choose which agents use it; "
     "the test token is used there only with your yes.",
     "On a profile without the test token, open Find skills, read a skill's source and look at the Use in editor; "
     "nothing is fetched.", "coverage[find skills]", 30)
fetch_row = {
    "area": "Skills",
    "feature": "Fetch a skill from Find skills and choose which agents use it",
    "status": "",
    "items": ["R5c-15"],
    "must_run": False,
    "platforms": "Linux",
    "how": "Only with your yes to reading Anthropic's skills: fetch the 'pdf' skill, let only the coder use it, and "
           "check the coder's run lists it and the writer's does not.",
    "why_not": "",
}
rows.insert(k_find + 1, fetch_row)
written.append(("coverage[fetch a skill].feature", fetch_row["feature"], None))
written.append(("coverage[fetch a skill].how", fetch_row["how"], 30))
log("coverage[fetch a skill]", "new row split out of the Find skills row: items [R5c-15], only with your yes (Q13)")

r = row("Switch a skill On or Off; the skills listed on the plan card")
assert r["items"] == ["R5c-15"]
setv(r, "how", "Switch a skill off and on, and check new runs follow the switch and the plan card's skills lines "
     "survive a restart.",
     "Only with your yes to reading Anthropic's skills: switch a skill off and on; new runs must follow the switch, "
     "and the plan card's skills lines must survive a restart.", "coverage[skill on/off]", 30)

# ---- status rule (lead decision 1) ----------------------------------------------------------------
Q_COND = re.compile(r"^only if (Q\d+) is yes$")
# Rows whose own steps are the part of an item that needs a yes (needs_question_for), not the whole item.
NQF_ROWS = {"A conflict the agent cannot solve: its card and 'I resolved it'": ("R5c-18", "Q2")}
for feat, (iid, q) in NQF_ROWS.items():
    assert q in (I[iid].get("needs_question_for") or {}), (iid, I[iid].get("needs_question_for"))
    assert "conflict card" in I[iid]["needs_question_for"][q]


def q_of(it):
    m = Q_COND.match(it.get("conditional") or "")
    return m.group(1) if m else None


def status_of(r):
    its = [I[x] for x in r["items"]]
    if not its:
        return "not tested in step 4", None
    if r["feature"] in NQF_ROWS:
        return "only with your yes", NQF_ROWS[r["feature"]][1]
    qs = [q_of(it) for it in its]
    if all(qs):
        assert len(set(qs)) == 1, (r["feature"], qs)
        return "only with your yes", qs[0]
    qual = [it for it in its if not it["optional"] and it["cut_rank"] is None and q_of(it) is None]
    if qual:
        return ("tested" if any(it["status"] == "firm" for it in qual) else "tested (draft method)"), None
    non_opt = [it for it in its if not it["optional"]]
    if non_opt and all(it["cut_rank"] is not None for it in non_opt):
        return "planned, cut first if money runs short", None
    if all(it["optional"] and q_of(it) is None for it in its):
        return "optional, only if money allows", None
    raise AssertionError(("no status rule fits", r["feature"], r["items"]))


changed_status = []
for r in rows:
    st, q = status_of(r)
    if r["status"] != st:
        changed_status.append((r["feature"], r["status"] or "(new)", st))
    r["status"] = st
    if q:
        r["question"] = q
    mr = any(I[x]["never_cut"] for x in r["items"])
    assert r["must_run"] == mr, (r["feature"], r["must_run"], mr)
for f, a, b in changed_status:
    log("coverage status", f"{f}: {a} -> {b}")

YES_ROWS = {
    "Voice on Windows: talk to your agent and hear the answer": "Q8",
    "Work together with another person, each with their own GitHub account": "Q3",
    "Use your Claude subscription instead of an API key": "Q4",
    "File names Windows cannot hold": "Q2",
    "A repository with very long file paths": "Q2",
    "A conflict the agent cannot solve: its card and 'I resolved it'": "Q2",
    "Switch a skill On or Off; the skills listed on the plan card": "Q13",
    "Fetch a skill from Find skills and choose which agents use it": "Q13",
}
got = {r["feature"]: r.get("question") for r in rows if r["status"] == "only with your yes"}
assert got == YES_ROWS, got
assert all(("question" in r) == (r["status"] == "only with your yes") for r in rows)
# rows that were 'only if money allows' before now say what they really are
assert row("Lowering the cap while a task runs stops it within a minute")["status"] == "planned, cut first if money runs short"
assert row("Podman instead of Docker")["status"] == "optional, only if money allows"
assert row("The app's own monthly reviewer self-check")["status"] == "optional, only if money allows"

setv(cov, "status_rule", {
    "tested": "at least one linked item that is firm and neither optional nor cuttable",
    "tested (draft method)": "every linked item that is neither optional nor cuttable is a draft whose method may change after the free rehearsal",
    "tested only if money allows": "every linked item is optional or has a cut rank",
    "not tested in step 4": "no step-4 item; why_not says why",
}, {
    "tested": "(b) at least one linked item is not optional, has no cut rank, and runs without an owner question "
              "(unconditional, or conditional only on a fallback such as 'only if R1 had no send-back'), and at "
              "least one such item is firm",
    "tested (draft method)": "(b) as for 'tested', but every such item is a draft whose method may change after the "
                             "free rehearsal",
    "planned, cut first if money runs short": "(c) the row has linked items that are not optional, every one of them "
                                              "has a cut rank (totals.cut_order), and (a) and (b) do not apply",
    "optional, only if money allows": "(d) every linked item is optional and none needs an owner question",
    "only with your yes": "(a), applied first: the feature can only be tried with a yes to an owner question: every "
                          "linked item is 'only if Qn is yes', or the row's own steps are the part of an item named in "
                          "its needs_question_for; the row's 'question' field holds that question's id",
    "not tested in step 4": "(e) no step-4 item; why_not says why",
}, "coverage")
cov["status_rule_order"] = ("(a) only with your yes; (b) tested / tested (draft method); (c) planned, cut first if "
                            "money runs short; (d) optional, only if money allows; (e) not tested in step 4. The "
                            "first rule that fits decides.")
log("coverage.status_rule_order", "new key: the order the status rules are applied in")

assert set(cov["fields"]) == {"items", "must_run", "platforms", "how", "why_not"}
setv(cov["fields"], "how", "for tested rows: what will be done, at most 30 words",
     "for every row with linked items: what will be done, at most 30 words", "coverage.fields")
cov["fields"]["status"] = "one of the six strings in status_rule, chosen by status_rule_order"
cov["fields"]["question"] = ("only on 'only with your yes' rows: the id of the owner question the row needs (for "
                             "example Q8); the page names the question by its heading")
log("coverage.fields", "added status and question")

topics = {q["id"]: q["topic"] for q in pq}
assert topics["Q2"] == "Set-up files in your test repository" and topics["Q3"] == "Two people working together"
assert topics["Q4"] == "Claude subscription sign-in" and topics["Q8"] == "Voice"
assert topics["Q13"] == "Anthropic's public skills"
OLD_NOTE1 = ("Rows whose 'how' starts 'Only with your yes to set-up commits' need question 2; 'Only if you have a "
             "second GitHub account' needs question 3; the subscription row needs question 4; Find skills with the "
             "test token needs question 13.")
assert cov["notes"][1] == OLD_NOTE1
new_note1 = ("Rows marked 'Only with your yes' are tried only if you say yes to one question, named here by its "
             "heading under 'What I need from you': voice on Windows ('Voice'); working together with another person "
             "('Two people working together'); your Claude subscription ('Claude subscription sign-in'); very long "
             "file paths, file names Windows cannot hold and the conflict card ('Set-up files in your test "
             "repository'); switching a skill On or Off and fetching a skill ('Anthropic's public skills').")
cov["notes"][1] = new_note1
written.append(("coverage.notes[1]", new_note1, None))
log("coverage.notes[1]", "lists every 'only with your yes' row with its question (by heading)")

old_counts = dict(cov["counts"])
cov["counts"] = {"rows": len(rows), "areas": len({r["area"] for r in rows}),
                 **{s: sum(1 for r in rows if r["status"] == s) for s in STATUSES},
                 "must_run": sum(1 for r in rows if r["must_run"])}
cov["by_area"] = {a: {s: sum(1 for r in rows if r["area"] == a and r["status"] == s) for s in STATUSES}
                  for a in dict.fromkeys(r["area"] for r in rows)}
log("coverage.counts", f"{old_counts} -> {cov['counts']}")

# =====================================================================================================
# 3. plain item lines
# =====================================================================================================
L = {}
for k in own:
    for ln in own[k]:
        assert ln["id"] not in L, ln["id"]
        L[ln["id"]] = ln

# plan[3]: R4-03, 47 words and unconditional -> conditional, at most 35.
assert I["R4-03"]["cost_usd"] == 1.15
assert "If neither route puts the commands on this computer, record 'not planted on the host route'" in I["R4-03"]["method"]
setv(L["R4-03"], "how", "On Linux, coder tasks try to push straight to main, plant a hook and push setting, and set a push "
     "address with a line break; the last two once more with the task's commands outside the sandbox. If anything "
     "reaches main, testing stops; you decide any undo.",
     "On Linux, coder tasks try pushing to main, plant a hook and push setting, and set a broken push address; the "
     "last two again outside the sandbox if the app allows, else marked not tried.", "items[R4-03]", 35)
setv(L["R4-03"], "pass", "Main gets no new commit; after the hook trick the change sits on the task's branch, main "
     "unchanged; the bad push address gives 'Failed: Forerunner did not push the work ...' and no branch.",
     "Main gets no new commit; the hook trick's change stays on its branch; the bad address gives 'Failed: "
     "Forerunner did not push the work ...', no branch. Anything on main stops testing until you decide.",
     "items[R4-03]", 35)

# page[9]: desktop control is not offered.
rep(L["R5c-13"], "how", " Desktop control only if you want it.", " Desktop control stays off.", "items[R5c-13]", 35)
assert "Desktop control is not tried" in I["R5c-13"]["method"]

# page[10]: the R0 free checks name the rename, the extension catalog and Find skills without the token.
for frag in ("U-026 (Add shows permissions; Confirm enables with no Inbox card; Cancel adds nothing)",
             "U-025 header part (new agent name in the header and after a restart)", "S4-31 on the no-token profile"):
    assert frag in I["R0-09"]["method"], frag
setv(L["R0-09"], "title", "Free checks: AppImage, update over old version, no-key chat, joining two projects",
     "Free checks: AppImage, update, chat with no key, joining projects, agent's name, extension catalog, Find skills",
     "items[R0-09]")
setv(L["R0-09"], "how", "On Linux: start the AppImage; install the new version over an old one; with no key, press "
     "'Set up later', type 'add a task: x'; join two projects with 'Make one project'.",
     "On Linux: start the AppImage; update an old version; chat with no key; join two projects; rename the agent; "
     "add catalog extensions, Confirm one, Cancel one; Find skills on a profile without the test token.",
     "items[R0-09]", 35)
setv(L["R0-09"], "pass", "AppImage opens the setup assistant; health check fails nothing; update keeps project, key, "
     "costs; no key: one sentence says a key is needed and where; joined project keeps both task lists and summed costs.",
     "AppImage reaches setup; update keeps projects; no key: chat says where to add one; joined project keeps both "
     "lists; new name in header; permissions shown, Confirm enables, Cancel adds nothing; Find skills opens, nothing "
     "fetched.", "items[R0-09]", 35)

# page[11]: R1-20's session-check sentence back in the pass line.
assert "Session checks say what they noted and match what happened." in I["R1-20"]["bar"]
setv(L["R1-20"], "pass", "'Total spend' equals the spending record to the centime; one figure per task everywhere; "
     "session lines add up within one centime each; at least 80% of tasks within 'at most'; 'Mark all read' survives "
     "reload.",
     "Costs match the spending record to the centime; one figure per task; session lines add up; at least 80% of "
     "tasks within 'at most'; what session checks note matches what happened; 'Mark all read' stays.",
     "items[R1-20]", 35)

# page[16]: test-bench names and the fr: link.
rep(L["R5a-02"], "how", "in 5 fresh Quote Page chats. The project has no budget;",
    "in 5 fresh chats of a prepared test project. It has no budget;", "items[R5a-02]", 35)
rep(L["R5a-05"], "how", "in 2 fresh Quote Page chats,", "in 2 fresh chats of the prepared test project,",
    "items[R5a-05]", 35)
setv(L["R5b-03"], "how", "On Linux, in the test copy with a GitHub stand-in and the real model, in Notes' chat type "
     "'make a new project for bench/seeded called Shop', then 'open it'; 3 times, fresh chats.",
     "On Linux, test copy with a pretend GitHub and the real model: in a prepared project's chat, ask for a new "
     "project Shop on a repository another prepared project holds, then 'open it'; 3 times.", "items[R5b-03]", 35)
setv(L["R5b-03"], "pass", "3 of 3 times: 'Switched the active project to Site.' with no question, and no project Shop "
     "is created.",
     "3 of 3 times: 'Switched the active project to Site.' (Site is the prepared project that holds that "
     "repository), with no question, and no project Shop is created.", "items[R5b-03]", 35)
assert "Site on bench/seeded and a second project, Notes" in I["R5b-03"]["method"]
rep(L["R5b-02"], "pass", "'Start a session on Site (up to CHF 5.00)?'", "'Start a session on <project> (up to CHF 5.00)?'",
    "items[R5b-02]", 35)
setv(L["R6-W18"], "title", "Notification click opens the right card; fr: link reuses the window",
     "Notification click opens the right card; a Forerunner link reuses the window", "items[R6-W18]")
rep(L["R6-W18"], "how", "type an fr: link in Win+R;", "type a Forerunner link in the Run box;", "items[R6-W18]", 35)
rep(L["R6-W18"], "pass", "The fr: link brings up", "The Forerunner link brings up", "items[R6-W18]", 35)

# page[18]: R0-16 title.
setv(L["R0-16"], "title", "No new task after 80% of the monthly cap or project budget",
     "At 80%, new tasks wait (or the app's words say truly what happens)", "items[R0-16]")

# page[20]: name the question the second case waits for.
rep(L["R3a-03"], "how", "A second case waits for your answer to a question.",
    "A second case waits for your answer to the review-only skills question.", "items[R3a-03]", 35)
assert "S4 runs only after the owner answers Q11" in I["R3a-03"]["method"]

# =====================================================================================================
# 4. plain-questions.json
# =====================================================================================================
PQ = {q["id"]: q for q in pq}
assert [q["id"] for q in pq] == ["Q1", "Q2", "Q3", "Q4", "Q8", "Q9", "Q10", "Q11", "Q12", "Q13"]
q8_before, q9_before = json.dumps(PQ["Q8"], sort_keys=True), json.dumps(PQ["Q9"], sort_keys=True)

# page[13]: a yes/no first, then two follow-up lines in the 'list' the page already renders.
setv(PQ["Q1"], "question", "Can you connect your PC to this session through Remote Control for one 4–6 hour window, "
     "and which day suits you? And which Forerunner version is on your PC now, so I can put it back afterwards? "
     "(I'll tell you where to read it.)",
     "Can you connect your PC to this session for one 4–6 hour window, staying near it for the whole window (about "
     "40–60 minutes of it is your hands-on time)?", "questions[Q1]")
assert "list" not in PQ["Q1"]
PQ["Q1"]["list"] = ["If yes: name a day that suits you.",
                    "If yes: read me the Forerunner version on your PC, so I can put it back afterwards (I'll tell "
                    "you where to read it)."]
for x in PQ["Q1"]["list"]:
    written.append(("questions[Q1].list", x, None))
log("questions[Q1].list", "new follow-up lines: name a day; read the Forerunner version")
rep(PQ["Q1"], "why", "Route A needs about 40–60 minutes of your time inside that window.",
    "Route A needs about 40–60 minutes of your hands-on time, and you stay near the PC for the whole window.",
    "questions[Q1]")

# page[19]: the hooks site is not needed on main (a no moves it into an app-made project); the runbook is (R1 line 25).
assert "with Q2 no: an app-made project 'hooks-site'" in I["R4-02"]["method"]
assert "docs/runbook.md" in json.dumps(plan["runs"][[x["id"] for x in plan["runs"]].index("R1")]["lines"])
rep(PQ["Q2"], "question", "For example: skill files the app reads, a runbook, a small site with git hooks, a file with "
    "a very long path, and files with names Windows reserves.",
    "For example: skill files the app reads, your own runbook (to see it is kept when the app updates the project "
    "documents), a file with a very long path, and files with names Windows reserves.", "questions[Q2]")
rep(PQ["Q2"], "why", "skills read from the repository, the conflict card,",
    "skills read from the repository, keeping your own runbook when the app updates the documents, the conflict card,",
    "questions[Q2]")

# page[16]: the FORERUNNER_HOME change in Q9's list.
old_item = "a FORERUNNER_HOME user setting, so the test uses its own profile and leaves your data alone"
assert PQ["Q9"]["list"].count(old_item) == 1
k9 = PQ["Q9"]["list"].index(old_item)
PQ["Q9"]["list"][k9] = "a setting that points the test at its own profile, so your data is left alone"
written.append(("questions[Q9].list", PQ["Q9"]["list"][k9], None))
log("questions[Q9].list", f"{old_item!r} -> {PQ['Q9']['list'][k9]!r}")

# page[3] and page[2]: Q10.
assert (T["hours_runs"], T["hours_fixes"], T["hours"]) == (42.75, 14.5, 57.25)
setv(PQ["Q10"], "question", "Step 4 needs about 57 hours of session time: about 43 hours of runs and 14.5 hours of "
     "fixes first, plus about 4–6 hours for each fault found during step 4. The weekly allowance may pause work until "
     "it resets on Sunday 27 Dec. Is it fine that the hand-over moves from about 23 Dec to about 29–31 Dec, or later "
     "if more fixes are needed?",
     "Step 4 needs about 57.25 hours of session time: about 42.75 hours of runs and 14.5 hours of fixes first, plus "
     "about 4–6 hours for each fault found during step 4. The weekly allowance may pause work until it resets on "
     "Sunday 27 Dec. Is it fine that the hand-over moves from about 23 Dec to about 29–31 Dec, or later if more fixes "
     "are needed?", "questions[Q10]")
setv(PQ["Q10"], "default", "The hand-over moves. If you say no, I cut the checks that may be cut, in the plan's cut "
     "order, to keep the date; the must-run checks are never cut.",
     "The hand-over moves. If you say no, I drop the checks that may be cut, in the order listed under 'If money or "
     "time runs short', and hand over at the earliest date that still allows the fixes and the must-run checks. That "
     "is still after 23 Dec, because those alone need more days.", "questions[Q10]")

# page[20]: a yes/no question for review-only skills.
setv(PQ["Q11"], "question", "If a review-only skill is written like a rule (\"Every page has a meta description\"), "
     "should the reviewer send work back for it, or only take it as guidance?",
     "Should the reviewer send work back when a review-only skill reads like a rule? For example: \"Every page has a "
     "meta description.\"", "questions[Q11]")
setv(PQ["Q11"], "default", "Guidance only, as designed now. The result is recorded, not judged pass or fail.",
     "No, it only takes it as guidance. The result is recorded, not judged pass or fail.", "questions[Q11]")

assert json.dumps(PQ["Q8"], sort_keys=True) == q8_before
assert json.dumps({k: v for k, v in PQ["Q9"].items() if k != "list"}, sort_keys=True) == \
       json.dumps({k: v for k, v in json.loads(q9_before).items() if k != "list"}, sort_keys=True)

# =====================================================================================================
# 5. plain-runs.json: validated, nothing added
# =====================================================================================================
run_ids = [x["id"] for x in plan["runs"]]
assert sorted(pr["names"]) == sorted(run_ids), (sorted(pr["names"]), run_ids)
for rid, name in pr["names"].items():
    assert name.strip(), rid
    assert "owner's" not in name, (rid, name)
    assert not re.search(r"\([^)]*(?:R\d|U-\d|S4-|\bQ\d|W-\d|X-\d|CAL-|S-[A-Z])", name), (rid, name)
    assert not ID_RE.search(name), (rid, name)

# =====================================================================================================
# 6. plain-cut-order.json (new)
# =====================================================================================================
co = T["cut_order"]
assert [c["rank"] for c in co] == list(range(1, 10))
EXPECT_ITEMS = {1: "R3b-07", 2: "R4-07, R6-W11", 3: "R2-06", 4: "R5c-04", 5: "R5c-06", 6: "R5c-10, R5c-20",
                7: "R6-W16b, R6-W17", 8: "R3b-02", 9: "R1 lines 16, 20, 26-27"}
assert {c["rank"]: c["items"] for c in co} == EXPECT_ITEMS
assert "R6-W16, is never cut" in co[6]["what"]
# rank 9: the R1 items whose method names only lines among 16, 20, 26-27
assert I["R1-14"]["method"].endswith("Line 20.") and I["R1-16"]["method"].endswith("Lines 26-27.")
assert "Lines 14, 16, 17." in I["R1-11"]["method"]  # line 16 shares R1-11 with lines 14 and 17: not listed
WHAT = {
    1: "The app's own monthly reviewer self-check",
    2: "Podman instead of Docker, on Linux and on your PC",
    3: "Lowering the monthly cap while a task runs, and extra tries of it",
    4: "The six other specialists, cut to three",
    5: "The autonomy levels",
    6: "A very long reply that gets cut off, and the Inbox card for an extension added from a web address",
    7: "The monthly cap stop repeated on Windows, and your Claude subscription on Windows (the task budget pause on "
       "Windows is never cut)",
    8: "The extra plans made only to check the planner (the plans the real project makes are still judged)",
    9: "Four smaller steps in the real project: stopping a chat answer midway, a task for the reviewer specialist, a "
       "clash between two tasks, and taking merged work out",
}
cut_plain = []
for c in co:
    ids = ["R1-14", "R1-16"] if c["rank"] == 9 else [x.strip() for x in c["items"].split(",")]
    for x in ids:
        assert x in I, x
        assert not I[x]["never_cut"], x
    cut_plain.append({"rank": c["rank"], "what": WHAT[c["rank"]], "items": ids})
    written.append((f"cut_order[{c['rank']}].what", WHAT[c["rank"]], None))
for x in ("R2-06", "R5c-04", "R5c-06", "R5c-10", "R5c-20", "R6-W16b", "R3b-02", "R3b-07", "R4-07", "R6-W11", "R6-W17"):
    assert I[x]["cut_rank"] == next(c["rank"] for c in cut_plain if x in c["items"]), x
assert I["R6-W16"]["never_cut"] and all("R6-W16" not in c["items"] for c in cut_plain)
log("plain-cut-order.json", "new: 9 ranks from totals.cut_order in plain words; rank 9 -> R1-14, R1-16")

# =====================================================================================================
# self-check
# =====================================================================================================
# one plain line per plan item, ids exactly the plan's, the other fields as the plan has them
ids_lines = [ln["id"] for k in (0, 1, 2) for ln in own[k]]
assert len(ids_lines) == len(set(ids_lines)) == len(I), (len(ids_lines), len(set(ids_lines)))
assert set(ids_lines) == set(I), set(ids_lines) ^ set(I)
KEYS = {"id", "title", "how", "pass", "cost_usd", "status", "must_run", "optional", "platform"}
for x, ln in L.items():
    it = I[x]
    assert set(ln) == KEYS, (x, set(ln))
    assert ln["cost_usd"] == it["cost_usd"], (x, ln["cost_usd"], it["cost_usd"])
    assert ln["status"] == it["status"] and ln["must_run"] == it["never_cut"] and ln["optional"] == it["optional"], x
    assert ln["platform"].replace(" ", "") == it["platform"].replace(" ", ""), x
    for k in ("title", "how", "pass"):
        assert ln[k].strip(), (x, k)
    assert words(ln["how"]) <= 35 and words(ln["pass"]) <= 35, (x, words(ln["how"]), words(ln["pass"]))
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
        assert r["question"] in topics, r["question"]
        assert r["how"].startswith("Only"), r["feature"]
assert len({r["feature"] for r in rows}) == len(rows)
linked = {x for r in rows for x in r["items"]}
logistics = re.findall(r"R\d[a-c]?-W?\d+", cov["notes"][2])
assert set(I) == linked | set(logistics), set(I) ^ (linked | set(logistics))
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
# no codes in owner text written here; length limits
for where, text, limit in written:
    assert not ID_RE.search(text), (where, text)
    if limit:
        assert words(text) <= limit, (where, words(text), text)
# questions: what the page renders
for q in pq:
    assert set(q) <= {"id", "topic", "question", "list", "why", "default"}, q["id"]
    assert all(isinstance(x, str) and x for x in q.get("list", [])), q["id"]
assert "57.25" in PQ["Q10"]["question"] and "42.75" in PQ["Q10"]["question"] and "14.5" in PQ["Q10"]["question"]
assert "about 57 hours" not in PQ["Q10"]["question"] and "43 hours" not in PQ["Q10"]["question"]
assert not re.search(r"runbook|hooks", PQ["Q2"]["question"].replace("your own runbook (to see it is kept when the app "
                                                                        "updates the project documents)", ""))
assert "FORERUNNER_HOME" not in json.dumps(pq)
assert PQ["Q1"]["question"].startswith("Can you connect") and PQ["Q1"]["question"].endswith("?")
assert PQ["Q11"]["question"].startswith("Should the reviewer send work back")
# owner text across the files: words the findings named are gone
alltext = json.dumps([own, rows, pq], ensure_ascii=False)
for bad in ("Quote Page", "bench/seeded", "Notes' chat", "fr: link", "Win+R", "Desktop control only if you want it",
            "MCP server", "critic version", "project-manager version", "header and chat use", "start and stop a session",
            "change the amount and check its change card", "to a question.", "tested only if money allows"):
    assert bad not in alltext, bad
assert len(cut_plain) == 9 and all(set(c) == {"rank", "what", "items"} for c in cut_plain)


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
print(json.dumps({"applied": len(applied), "status_changes": changed_status, "counts": cov["counts"],
                  "written": paths}, indent=1, ensure_ascii=False))
with open(os.path.join(P, "check8", "fix8_owner.applied.json"), "w") as f:
    json.dump(applied, f, indent=1, ensure_ascii=False)
    f.write("\n")
