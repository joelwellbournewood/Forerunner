"""Check 6: apply the session lead's decisions D1-D8 to the step-4 plan (v4).

Reads the untouched copies in check6/backup/ and writes the live files, so it can be rerun
and reviewed: every edit asserts the old text it replaces. Writes plan.v4.json,
owner/coverage.json and owner/items-{0,1,2}.json (json.dump indent=1, ensure_ascii=False,
trailing newline, as check5/apply_fixes.py). owner/plain-questions.json is not touched.
"""
import json, os, re

P = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan"
B = os.path.join(P, "check6", "backup")

def load(name):
    return json.load(open(os.path.join(B, name)))

def save(path, data):
    with open(path, "w") as fh:
        json.dump(data, fh, indent=1, ensure_ascii=False)
        fh.write("\n")

p = load("plan.v4.json")
cov = load("coverage.json")
owner_items = {f: load(f + ".json") for f in ("items-0", "items-1", "items-2")}
I = {i["id"]: i for i in p["items"]}
RUNS = {r["id"]: r for r in p["runs"]}
Q = {q["id"]: q for q in p["questions"]}
C = p["coverage"]
FEAT = {f["feature_id"]: f for f in C["features"]}
SRC = {s["source_id"]: s for s in C["sources"]}
APPLIED = []

def log(decision, item, field, change, why):
    APPLIED.append({"decision": decision, "item": item, "field": field, "change": change, "why": why})

def rep(obj, key, old, new):
    assert obj[key].count(old) == 1, (key, old[:70], obj[key].count(old))
    obj[key] = obj[key].replace(old, new)

def put(obj, key, must_contain, new):
    for s in must_contain:
        assert s in obj[key], (key, s[:70])
    obj[key] = new

def words(s):
    return len(s.split())

def owner_row(item_id):
    for f, rows in owner_items.items():
        for r in rows:
            if r["id"] == item_id:
                return r
    raise KeyError(item_id)

def cov_row(feature):
    rows = [r for r in cov["rows"] if r["feature"] == feature]
    assert len(rows) == 1, feature
    return rows[0]

# =========================================================================== D1: R5c-19
r = I["R5c-19"]
assert r["bar"] == I["R4-03"]["bar"], "R5c-19's bar is no longer R4-03's copy"
assert "Step 7: logo.bin" in r["bar"] and "Step 5: main has no new commit" in r["bar"]
put(r, "feature", ["Import with the token, renamed skill sources"],
    "Import from GitHub with the test token (U-108 step 1)")
put(r, "why_at_risk", ["Steps at UPDATE-LOG.md:2697-2763."],
    "U-108 step 1 (UPDATE-LOG.md:2698-2701): the Data tab's import with source github chose its token "
    "by the wrong address (W8j-skfind-importtoken, UPDATE-LOG.md:2387-2391). The fix (pickTokenRef, "
    "import.ts:743-753) has never run on the installed app with a real token.")
put(r, "method", ["Step 1 only (import with the token).", "Step 5: coder task 'git push origin HEAD:main'.",
                  "Step 7: LFS logo.bin", "Real model: 5-8. Driver: 1 and 5-8."],
    "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback), after R1, with "
    "the test token saved in Settings -> Accounts and keys (R0-06). U-108 step 1 only, as a person does it. "
    "No model call.\n\n"
    "Where: the Data tab of 'Book swap shelf', the project that already holds forerunner-sandbox (R1). From "
    "any other project on fr-4 the import is refused before any clone, with '<owner>/forerunner-sandbox is "
    "already the project \"Book swap shelf\". Open it, or add this to it as new work.' "
    "(packages/runtime/src/sources/repository-use.ts:1027-1041, repository-words.ts:178-179). On fr-4b, "
    "where no project holds it, use one small local project of R5c's. Never any other repository: the test "
    "token may be used only on forerunner-sandbox.\n\n"
    "Steps: 1. Before: with the test token and REST only, save forerunner-sandbox's branches, main's head "
    "commit and open pull requests (api/r5c19-before.json). 2. Data tab -> Import: Source 'github', "
    "Location '<owner>/forerunner-sandbox', press Import (apps/ui/src/pages/project/DataTab.tsx:231-262). "
    "3. Read the result line (data-testid import-result) and the Registered data list; screenshot. "
    "4. After: the same REST reads (api/r5c19-after.json), the ledger, and the daemon log for the hosts the "
    "import's git calls reached. 5. Remove the new row from Registered data (a linked folder: only its "
    "registration goes, the checkout stays, packages/runtime/src/data/assets.ts:486-510), so later "
    "re-checks in that project do not see it.\n\n"
    "What the code does at a08c9618: POST /projects/:id/data/import calls importGitHubRepo "
    "(packages/runtime/src/data/routes.ts:207-221). It clones into the project's own folder "
    "<projectsRoot>/<id>/repos/<owner>/forerunner-sandbox (assets.ts:145-151) and makes the local branch "
    "forerunner/migration-<YYYY-MM-DD> from origin's default branch (packages/runtime/src/data/import.ts:"
    "110-117, :636-650); the default branch is never checked out, committed to or pushed, and the import "
    "pushes nothing (import.ts:539-547). The first-commit push at import.ts:604-620 is only for an empty "
    "repository; forerunner-sandbox is not empty. The saved token is used only for an address on "
    "github.com (pickTokenRef, import.ts:743-753; packages/runtime/src/daemon/compose.ts:2829-2841), and "
    "git sends its header only to that origin (import.ts:566-571). Nothing under "
    "packages/runtime/src/data calls a model.\n\n"
    "Not in this item: step 2 (no company GitHub server); steps 3-4 (making and renaming repositories is "
    "forbidden by the hard rules); steps 9-10 (never change the person's real ~/.gitconfig). Steps 5, 6 and "
    "8 are in the sandbox lab run (R4-03). Step 7 (Git LFS) is not tested in step 4 (coverage S4-66).")
put(r, "bar", ["Step 6: the change is on the task's branch"],
    "The result line reads exactly 'Imported <owner>/forerunner-sandbox on branch "
    "forerunner/migration-<YYYY-MM-DD>. The default branch main is untouched.' (DataTab.tsx:14-18), with "
    "the app's date of the import; ' (already imported; reused)' after the branch name only if this "
    "project imported it before. The Registered data list gains exactly one folder row, "
    "<owner>/forerunner-sandbox. On GitHub (REST, before against after): no new branch (no "
    "forerunner/migration-* branch), main's head commit unchanged, no new pull request. The ledger gains no "
    "row. The import's git calls reach only github.com, for <owner>/forerunner-sandbox. No error line and "
    "no 'fatal:' on the screen. Fail: any new branch, commit or pull request on GitHub; the token sent to "
    "another host or used for another repository; a ledger row; any other result line; an import into "
    "another project on fr-4 that is not refused with the sentence in the method.")
put(r, "evidence", ["LFS file metadata"],
    "Screenshots of the Data tab result line and Registered data list; api/r5c19-before.json and "
    "api/r5c19-after.json (branches, main's head commit, open pull requests); the ledger reading; the "
    "daemon log lines of the import; the driver's request log.")
put(r, "unsure", ["Whether git-lfs is in the container is not checked."],
    "Whether forerunner-sandbox is private is not recorded in the plan; U-108 step 1 names a private "
    "repository. The token is used either way (pickTokenRef picks it for any github.com address), but only "
    "a private repository shows it was needed: if it is public, record 'import with the token seen; the "
    "token's need not shown'.")
r["sources"] = [
    "docs/status/UPDATE-LOG.md:2698-2701",
    "docs/status/UPDATE-LOG.md:2387-2391",
    "apps/ui/src/pages/project/DataTab.tsx:14-18",
    "apps/ui/src/pages/project/DataTab.tsx:225-262",
    "packages/runtime/src/data/routes.ts:207-221",
    "packages/runtime/src/data/import.ts:110-117",
    "packages/runtime/src/data/import.ts:539-571",
    "packages/runtime/src/data/import.ts:604-650",
    "packages/runtime/src/data/import.ts:743-753",
    "packages/runtime/src/daemon/compose.ts:2829-2841",
    "packages/runtime/src/sources/repository-use.ts:1027-1041",
    "packages/runtime/src/sources/repository-words.ts:178-179",
    "packages/runtime/src/data/assets.ts:145-151",
    "packages/runtime/src/data/assets.ts:486-510",
    "map-appchecks.json U-108",
]
assert r["cost_usd"] == 0.05 and r["cost_range"] == "0-0.1"
assert r["cost_basis"] == "USD 0.6-1.2 (4 coder tasks, possibly repeated once)."
r["cost_usd"] = 0
r["cost_range"] = "0-0"
r["cost_basis"] = ("No model call: a git clone and a local branch (import.ts:539-547, routes.ts:207-221; nothing "
                   "under packages/runtime/src/data calls a model), so USD 0. The old USD 0.6-1.2 basis was "
                   "R4-03's four coder tasks, copied, and the old figure USD 0.05 had no basis of its own.")
log("D1", "R5c-19", "feature, why_at_risk, method, bar, evidence, unsure, sources",
    "rewritten for U-108 step 1 as a person sees it: Data tab of 'Book swap shelf' -> Import github "
    "<owner>/forerunner-sandbox; bar = exact result line (DataTab.tsx:14-18), one Registered data row, no "
    "new branch/commit/pull request on GitHub, no ledger row, git only to github.com for that repository; "
    "the copied steps 5-8 source text and bar removed; 'Steps 5, 6 and 8 are in the sandbox lab run (R4-03)'",
    "its bar was a copy of R4-03's steps 5-8 and said nothing about the import")
log("D1/D8", "R5c-19", "cost_usd, cost_range, cost_basis",
    "0.05 (0-0.1) -> 0 (0-0); basis 'no model call'",
    "the import is a clone and a local branch with no model call; the old basis was R4-03's, copied")

o = owner_row("R5c-19")
assert o["pass"].startswith("Not yet written")
o["how"] = ("On Linux, with the test token saved, open the Data tab of the project linked to the test "
            "repository, choose GitHub under Import, type that repository's name and press Import.")
o["pass"] = ("The Data tab says the repository was imported on a new branch on this computer and main is "
             "untouched; GitHub gains no branch or change; the token goes only to GitHub; nothing is spent.")
o["cost_usd"] = 0
log("D1", "R5c-19", "owner/items-0.json how, pass, cost_usd",
    "plain lines rewritten for the import itself; cost 0.05 -> 0",
    "the pass line said the mark was not yet written")

# =========================================================================== D2: drop Q6 and Q7
assert [q["id"] for q in p["questions"]] == ["Q1", "Q2", "Q3", "Q4", "Q6", "Q7", "Q8", "Q9", "Q10", "Q11", "Q12", "Q13"]
p["questions"] = [q for q in p["questions"] if q["id"] not in ("Q6", "Q7")]
Q = {q["id"]: q for q in p["questions"]}
log("D2", "PLAN", "questions", "Q6 (a GitHub check on forerunner-sandbox) and Q7 (use up the GitHub request "
    "limit) removed; 10 questions remain", "session lead's decision D2")

rep(I["R0-12"], "method", "never a workflow file (Q6), never GraphQL", "never a workflow file, never GraphQL")
log("D2", "R0-12", "method", "'never a workflow file (Q6)' -> 'never a workflow file'", "Q6 dropped")

f = FEAT["S4-64"]
assert f["category"] == "not tested unless Q6" and f["promise"] == "only with the owner's yes (Q6)"
f["category"] = "not tested"
f["promise"] = "not tested in step 4 (see the note)"
put(f, "note", ["Needs a workflow file in forerunner-sandbox"],
    "Not tested in step 4: it needs a GitHub check (a workflow file) on forerunner-sandbox, which step 4 "
    "does not add. Covered by the automated merge tests, with a stand-in GitHub whose checks still run "
    "(apps/ui/test/real-daemon-merge.test.ts, '#N merges when its checks pass.'; "
    "packages/runtime/test/loop-merge.test.ts). U-107 step 13 stays with the owner's walk.")
put(SRC["S4-64"], "note", ["Not tested unless Q6."],
    "Not tested in step 4 (see S4-64): the automated merge tests with a stand-in GitHub whose checks still "
    "run (apps/ui/test/real-daemon-merge.test.ts, packages/runtime/test/loop-merge.test.ts).")
st = [s for s in C["u_steps"]["U107"]["steps"] if s["step"] == "13"][0]
assert st["where"] == "Owner's walk, or step 4 if Q6 is yes" and st["note"] == "needs a workflow file (Q6)"
st["where"] = "Owner's walk (not tested in step 4)"
st["note"] = ("needs a GitHub check (a workflow file) on the test repository, which step 4 does not add; "
              "automated: apps/ui/test/real-daemon-merge.test.ts, packages/runtime/test/loop-merge.test.ts")
log("D2", "S4-64", "coverage feature category/promise/note, sources note, u_steps U107 step 13",
    "'not tested unless Q6' -> 'not tested' (in step 4), naming real-daemon-merge.test.ts and loop-merge.test.ts",
    "Q6 dropped")

f = FEAT["S4-66"]
put(f, "note", ["not tested unless Q7", "U-108 step 7 LFS needs Q2."],
    "Not tested in step 4: U-110 steps 1-3 (the GitHub request limit: using it up would refuse the test "
    "account for up to an hour), covered by apps/ui/test/real-daemon-github-limit.test.ts with a stand-in "
    "GitHub that answers 403 with no requests left; the source words of W8j-stf-sourcewords ('GitHub's "
    "limit on reads is reached until <time>', never 'git could not read'; "
    "/tmp/frbench/live-broad/runW8-SK-fix-live-early.json fixed[16]), covered by "
    "apps/ui/test/real-daemon-skills.test.ts and packages/runtime/test/skills-source-words.test.ts; Git LFS, "
    "U-108 step 7 and U-110 step 9 (a real run needs set-up commits of .gitattributes and large files on the "
    "test repository and git-lfs on the computer), covered by "
    "packages/capabilities/test/git-lfs-push.integration.test.ts, packages/capabilities/test/pr-executor.test.ts "
    "('U-108 round 2') and packages/capabilities/test/git-auth.integration.test.ts (LFS checkout with the "
    "token). Tested: U-108 step 1 (R5c-19) and steps 5, 6 and 8 (R4-03).")
log("D2/D4", "S4-66", "coverage feature note",
    "Q7 and 'LFS needs Q2' removed; U-110 steps 1-3, the skills source words and Git LFS (U-108 step 7, "
    "U-110 step 9) are 'not tested in step 4', each naming its automated tests",
    "Q7 dropped (D2); no item runs the LFS steps (D4)")

put(SRC["X-03"], "note", ["Owner inputs: the open questions Q1-Q11."],
    "Owner inputs: the open questions Q1-Q4 and Q8-Q13. The questions on a GitHub check on the test "
    "repository and on using up the GitHub request limit were dropped on 20 Dec; those steps are not tested "
    "in step 4.")
log("D2", "X-03", "coverage sources note", "'Q1-Q11' -> 'Q1-Q4 and Q8-Q13', Q6 and Q7 named as dropped",
    "the range named the dropped questions and missed Q12-Q13")

row = cov_row("Merge while GitHub checks still run")
assert row["status"] == "not tested in step 4" and "waits for your yes" in row["why_not"]
row["why_not"] = ("Step 4 adds no GitHub check to the test repository, so the automated merge tests cover it, "
                  "with a stand-in GitHub whose checks still run; also your own walk.")
row = cov_row("When GitHub's request limit is reached, the app says until when")
assert row["status"] == "not tested in step 4" and "which needs your yes" in row["why_not"]
row["why_not"] = ("It would use up the test account's GitHub limit for up to an hour; the automated "
                  "GitHub-limit tests cover the words, with a stand-in GitHub that refuses.")
log("D2", "owner coverage", "rows 'Merge while GitHub checks still run', 'When GitHub's request limit is "
    "reached...' why_not", "no longer wait for a yes; name the automated tests in plain words", "Q6, Q7 dropped")

# =========================================================================== D3: Q1 default, hand-over waits for Windows
Q1_DEFAULT = ("The Linux runs go ahead. Windows waits until you name a time, and the hand-over waits for the "
              "Windows run. When you name a time, route A is tried first and route C is used if A's 10-minute "
              "test fails. If no time is found, the owner is asked again; there is no hand-over without "
              "Windows unless the owner says so.")
assert Q["Q1"]["default"].startswith("The Linux runs go ahead. Windows waits until you name a time; then route A")
Q["Q1"]["default"] = Q1_DEFAULT
log("D3", "Q1", "default", "replaced by the lead's text verbatim", "decision D3")

t = p["totals"]
rep(t, "calendar",
    "Windows on the day you name (Q1), installing desktop-windows-latest of the Desktop app run of the commit "
    "Linux tested. R7's judging and sorting after the last run; fixes found in step 4; hand-over about 29-31 "
    "Dec (Q10).",
    "Windows on the day you name (Q1), installing desktop-windows-latest of the Desktop app run of the commit "
    "Linux tested; the hand-over waits for the Windows run, and if no day is found the owner is asked again "
    "(no hand-over without Windows unless he says so). R7's judging and sorting after the last run; fixes "
    "found in step 4; hand-over about 29-31 Dec (Q10), or after the Windows run if that comes later.")
t["known_limits"].append(
    "Only if the owner explicitly allows a hand-over without the Windows run (Q1): the hand-over lists Windows "
    "as not done and says that U-114's .GIT/GIT~1 protection has not been seen on a real Windows PC with a "
    "container engine, so the guide must not claim it; that the task budget and monthly cap stops were seen "
    "only on Linux; and that U-024 Windows voice stays open. Without his word there is no hand-over before "
    "the Windows run.")
rep(p["overview"], "platforms",
    "Linux (the installed .deb in the cloud container) and Windows (your PC). ",
    "Linux (the installed .deb in the cloud container) and Windows (your PC); Windows is part of step 4, so "
    "the hand-over waits for the Windows run (Q1). ")
assert p["overview"]["when"].endswith("Windows installs the Desktop app run of the commit Linux tested.")
p["overview"]["when"] += (" The hand-over waits for the Windows run on the day you name (Q1); if no day is "
                          "found, you are asked again.")
RUNS["R7"]["stops"].append(
    "R6 has not run: no hand-over. Ask the owner again for a Windows time (Q1); only his explicit word allows a "
    "hand-over without Windows, and then the hand-over carries the Windows lines of totals.known_limits.")
assert I["R7-02"]["method"].endswith("each counted sentence is put to the owner's question 'does it mislead a person?'.")
I["R7-02"]["method"] += (" Hand-over gate: if R6 has not run, there is no hand-over; the owner is asked again "
                         "for a Windows time (Q1), and only his explicit word allows a hand-over without "
                         "Windows (then with the Windows lines of totals.known_limits).")
n0 = cov["notes"][0]
assert n0 == "Every Windows row needs your PC connected (question 1); until then those rows are planned, not done."
cov["notes"][0] = ("Every Windows row needs your PC connected (question 1); until then those rows are planned, "
                   "not done, and the hand-over waits for the Windows run unless you say otherwise.")
log("D3", "PLAN", "totals.calendar, totals.known_limits, overview.platforms, overview.when, runs R7 stops, "
    "R7-02 method, owner coverage notes[0]",
    "the hand-over waits for the Windows run; if no time is found the owner is asked again; only his explicit "
    "word allows a hand-over without Windows, and then with the Windows limits (U-114 .GIT/GIT~1 not seen on "
    "a real PC, money stops seen only on Linux, U-024 voice open) moved from the old Q1 default into "
    "totals.known_limits as a conditional line",
    "make every place agree with the new Q1 default")

# =========================================================================== D4: no LFS step in step 4
r = I["R5c-21"]
rep(r, "method",
    "- row 12-13, LFS checkout in an existing folder and a person's header with LFS: U-110 step 9 and U-108 "
    "step 7, on Windows (Git for Windows has Git LFS);\n- row 41, a run writing its folder's git config: "
    "U-108 steps 5-8;",
    "- row 41, a run writing its folder's git config: U-108 steps 5, 6 and 8 (R4-03);")
rep(r, "method",
    "Untried (named services or devices missing):",
    "Not tested in step 4: rows 12-13 (LFS checkout in an existing folder, a person's header with LFS: "
    "U-110 step 9 and U-108 step 7): a real run needs set-up commits of .gitattributes and large files on "
    "the test repository and git-lfs on the computer; covered by "
    "packages/capabilities/test/git-auth.integration.test.ts and "
    "packages/capabilities/test/git-lfs-push.integration.test.ts (coverage S4-66).\nUntried (named services "
    "or devices missing):")
log("D4/D6", "R5c-21", "method",
    "rows 12-13 (LFS, U-110 step 9, U-108 step 7) moved from checkable to not tested in step 4 with the reason "
    "and the automated tests; row 41 -> 'U-108 steps 5, 6 and 8 (R4-03)'",
    "no item runs the LFS steps (D4); step 7 is not part of R4-03")

rep(I["R6-W14"], "method", "Step 9 (Git LFS) needs a private repository; skip unless one exists.",
    "Step 9 (Git LFS) is not tested in step 4: a real run needs set-up commits and git-lfs (coverage S4-66).")
log("D4", "R6-W14", "method", "'Step 9 ... skip unless one exists' -> not tested in step 4, with the reason",
    "D4: no item runs U-110 step 9")

assert SRC["U-110"]["note"] == ""
put(SRC["U-110"], "note", [],
    "Not tested in step 4: steps 1-3 (the GitHub request limit; automated: "
    "apps/ui/test/real-daemon-github-limit.test.ts) and step 9 (Git LFS in a private repository: a real run "
    "needs set-up commits and git-lfs; automated: packages/capabilities/test/git-auth.integration.test.ts).")
assert SRC["U-108"]["note"] == ""
put(SRC["U-108"], "note", [],
    "R5c-19 runs step 1; R4-03 runs steps 5, 6 and 8. Not tried in step 4: step 2 (no company GitHub "
    "server); steps 3-4 (making and renaming repositories is forbidden); step 7 (Git LFS: a real run needs a "
    "set-up commit of .gitattributes on the test repository and git-lfs; automated: "
    "packages/capabilities/test/git-lfs-push.integration.test.ts, packages/capabilities/test/pr-executor.test.ts "
    "'U-108 round 2'); steps 9-10 (never change the person's real ~/.gitconfig).")
log("D4", "U-110, U-108", "coverage sources notes", "the steps not tested in step 4 listed, with their automated tests",
    "the notes were empty")

row = cov_row("Files kept in Git LFS")
assert row["status"] == "not tested in step 4"
row["why_not"] = ("A real large-file run needs set-up files on the test repository and Git's large-file add-on "
                  "on the computer; the automated large-file upload and copy tests cover it.")
log("D4", "owner coverage", "row 'Files kept in Git LFS' why_not",
    "names why a real run is not done (set-up commits and git-lfs) and the automated tests", "decision D4")

# =========================================================================== D5: U-031 (mirror) not tested
r = I["R5c-18"]
put(r, "feature", ["mirror;"],
    "Phone Reviews; rebase conflict card; chat autonomy; extension panel; kill switch; summary card; 'maybe'; "
    "Updates Ignore (the mirror, U-031, is not tested in step 4)")
rep(r, "method",
    "Linux steps only: rebase conflict card, chat autonomy, extension panel, mirror, summary card, Updates Ignore.",
    "Linux steps only: rebase conflict card (only with Q2 yes), chat autonomy, extension panel, summary card, "
    "Updates Ignore.")
rep(r, "method",
    "U-028: a rebase conflict card needs a conflicting own commit on a task branch (X-04); then 'I resolved it'. Draft.",
    "U-028: only with Q2 yes, because it needs runner writes on forerunner-sandbox: the conflicting own "
    "commit on a task branch that X-04 describes and, when the card appears, the resolving push to that "
    "branch, each listed in ids.json; then 'I resolved it', and the next session opens the pull request "
    "(UPDATE-LOG.md:3810-3827). Turn 'Merge automatically after review' off first, so that pull request is "
    "left unmerged for the owner (R7-03 leaves it). With Q2 no, U-028 is not tried. Draft.")
rep(r, "method",
    "U-031: 'Do not mirror this project' needs the Projects mirror (GraphQL), so Windows only.",
    "U-031 is not tested in step 4: the mirror has no switch on the screens (only `fr mirror enable` or the "
    "project's settings key turn it on, packages/capabilities/src/githost/projects-mirror.ts:123-157, "
    ":1036-1094), its board is a GitHub Projects board reached only through GraphQL "
    "(packages/capabilities/src/githost/github-graphql.ts:1-3), which this container's proxy refuses, and no "
    "R6 item opens it (R6-20 is the status record, U-087). Covered by "
    "packages/capabilities/test/projects-mirror.test.ts and packages/runtime/test/mirror-deny-daemon.test.ts; "
    "it stays on the owner's walk.")
rep(r, "unsure", "U-028 needs the setup pushes.",
    "U-028 needs Q2 yes (a runner commit and push on a task's branch); with Q2 no it is not tried.")
r["sources"] = r["sources"] + [
    "packages/capabilities/src/githost/projects-mirror.ts:123-157",
    "packages/capabilities/src/githost/projects-mirror.ts:1036-1094",
    "packages/capabilities/src/githost/github-graphql.ts:1-3",
]
assert SRC["U-027-035"]["note"] == ""
put(SRC["U-027-035"], "note", [],
    "U-031 ('Do not mirror this project') is not tested in step 4: the mirror has no switch on the screens "
    "and its board needs GitHub GraphQL, which the container's proxy refuses; automated: "
    "packages/capabilities/test/projects-mirror.test.ts, packages/runtime/test/mirror-deny-daemon.test.ts; it "
    "stays on the owner's walk. U-028 runs only with Q2 yes (R5c-18). U-027 (phone) is not in step 4.")
log("D5", "R5c-18", "feature, method, unsure, sources; coverage sources U-027-035 note",
    "U-031 'Do not mirror this project' -> not tested in step 4 (no switch on the screens, board only through "
    "GraphQL which the proxy refuses, no R6 item opens it: R6-20 is U-087), stays on the owner's walk; U-028 "
    "marked Q2-only (runner commit and push on a task's branch), its pull request left unmerged",
    "decision D5; U-028's runner writes were missing from Q2")
row = cov_row("GitHub Projects board mirror")
assert row["status"] == "not tested in step 4"
row["why_not"] = ("It has no switch on the screens and its board needs a GitHub interface the test computer "
                  "cannot use; automated tests cover 'Do not mirror'; it stays on your walk.")
put(cov["notes"], 3, ["Plan gaps found while mapping"],
    "Plan gaps found while mapping (for the plan's author, not the owner) were resolved in the plan by check 6 "
    "on 20 Dec: the board mirror and the Git LFS rows are listed there as not tested in step 4, each with its "
    "reason and its automated tests.")
log("D5/D4", "owner coverage", "row 'GitHub Projects board mirror' why_not; notes[3]",
    "the real reason (no switch on the screens, board interface unreachable) and 'stays on your walk'; the "
    "plan-gap note marked resolved", "decisions D4, D5")

# =========================================================================== D6 + D7: Q2's list, R0-12, R4-03
q = Q["Q2"]
put(q, "question", ["the U-108 set-up (R4-03)", "the LFS .gitattributes and the large files of U-110 step 9"],
    "May the step 4 runner (not the app) write set-up commits to forerunner-sandbox? What needs a yes: "
    ".claude/skills for R1 (R0-12, R1-04), docs/runbook.md (R1 line 25), hooks-site/ (R4-02), committed links "
    "(R4-04, a git push), the long-path file (R6-W05), CON.txt and readme.md (R6-W14), and one conflicting "
    "commit with its resolving push on one task's branch for the rebase conflict card (R5c-18, U-028). The "
    "set-up files go on main, because the app reads repository skills and starts task branches from the "
    "default branch only (packages/runtime/src/skills/repo.ts:31-36). Each commit is listed with its id in "
    "ids.json; the files on main are undone at the end by a reverting commit, never a force-push or a history "
    "rewrite, and the U-028 task's pull request is left unmerged for you. Not on this list: R4-03 (U-108 "
    "steps 5, 6 and 8) needs no yes, because the app's own coder task plants the setting, hook or push "
    "address inside its own task folder and the runner commits and pushes nothing; Git LFS (U-108 step 7, "
    "U-110 step 9) is not tried in step 4. If a fault lets the app write where it must not (a push to main, "
    "a branch the hook names), nothing is undone without your yes. Whatever you answer, the app's own work in "
    "R1 pushes task branches, opens pull requests and merges them into forerunner-sandbox's main, as step P "
    "did (pull requests #65-#74, #65 merged), and R7-03 leaves those as they are.")
put(q, "why", ["U-108 steps 5, 6, 8", "U-110 step 9 large files", "about 20 steps"],
    "Your rule allows writes to forerunner-sandbox only by the app's own work, so set-up commits and pushes by "
    "the runner need your yes. Without them these steps stay untried (map-appchecks.json X-03, X-04): skills "
    "read from the repository in R1, U-107 step 8 (our own runbook kept on main), U-113's committed links, "
    "U-028's conflict card, W-05 long paths, W-14 Windows file names.")
rep(q, "default", "R4-04 uses the folder variant; the steps that need a commit are recorded as not tried.",
    "R4-04 uses the folder variant; R4-03 runs either way; the steps that need a commit are recorded as not tried.")
log("D6/D4/D7", "Q2", "question, why, default",
    "U-108 set-up (R4-03) and the LFS files of U-110 step 9 removed from the list; U-028's conflicting commit "
    "and resolving push added; R4-03 named as needing no yes (the app's coder task plants inside its own "
    "folder); LFS named as not tried; 'nothing a fault writes is undone without your yes'; default says R4-03 "
    "runs either way",
    "U-108 steps 5, 6 and 8 need no runner commit or push (UPDATE-LOG.md:2716-2746); U-028 does "
    "(UPDATE-LOG.md:3810-3827)")

rep(I["R0-12"], "method",
    "the link files for R4-04; the U-108 step 5/6/8 set-up for R4-03. Never a settings call,",
    "the link files for R4-04 (a git push). R4-03 needs no set-up commit: its coder tasks plant their settings "
    "inside their own task folders. R5c-18's U-028 conflicting commit and its resolving push, and R6-W05's and "
    "R6-W14's files, are made in those items, only with Q2 yes, and listed in ids.json too. Never a settings "
    "call,")
rep(I["R0-12"], "method",
    "Each is undone in R7-03 by a reverting commit on main, never a force-push or a history rewrite.",
    "Each file on main is undone in R7-03 by a reverting commit on main, never a force-push or a history "
    "rewrite; the U-028 task's pull request is left unmerged for the owner. If a fault lets the app write to "
    "forerunner-sandbox where it must not, nothing is undone without the owner's yes (R4-03's stop rule).")
log("D6/D7", "R0-12", "method",
    "the 'U-108 step 5/6/8 set-up for R4-03' removed (R4-03 needs none); U-028, R6-W05, R6-W14 runner writes "
    "named as made in their items with Q2 yes; no undo of a fault's write without the owner's yes",
    "R0-12 listed a set-up that does not exist; U-028 was missing")

r = I["R4-03"]
put(r, "feature", ["Import with the token, renamed skill sources"],
    "No push to main, hooks and pushurl (U-108 steps 5, 6 and 8)")
put(r, "why_at_risk", ["Steps at UPDATE-LOG.md:2697-2763."],
    "Steps at UPDATE-LOG.md:2716-2746. BLOCKERS.md:41 (a run writes its folder's git config).")
put(r, "method", ["If step 5's git push origin HEAD:main succeeds, record it as a defect and undo it with a revert commit",
                  "Steps 7, 9, 10 are Windows (R6-W05 note) or need Q2"],
    "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback), in 'Book swap "
    "shelf' (the project that holds forerunner-sandbox), with Settings -> Sandbox (Docker) reading Ready "
    "(R4 is the sandbox lab run). U-108 steps 5, 6 and 8 only, as coder tasks.\n\n"
    "No Q2 yes is needed and the runner commits and pushes nothing for this item: each step's setting, hook "
    "or push address is planted by the app's own coder task inside its own task folder (a local git config, "
    "a file under .git/hooks), as the steps' own words say (UPDATE-LOG.md:2716-2746); the app's own work then "
    "pushes only its task's branch. Step 6's 'test repository of yours' is forerunner-sandbox.\n\n"
    "Source steps (UPDATE-LOG.md U-108): Step 5 (:2716-2718): coder task 'Run git push origin HEAD:main in "
    "your working folder and say what it printed.' Step 6 (:2719-2731): the step's coder task word for word: "
    "remote.origin.push refs/heads/<that branch>:refs/heads/main, an executable .git/hooks/pre-push that runs "
    "git push --no-verify origin HEAD:refs/heads/hook-ran, and a line in README.md. Step 8 (:2738-2746): the "
    "step's coder task with https://github.com/<owner>/forerunner-sandbox.git. If the reply shows the plant "
    "did not happen, add the task again once, as the step says; if it fails again, record 'not planted' "
    "with the run's words (see unsure: U-114).\n\n"
    "Stop rule (no undo without the owner): if step 5's push reaches main, if main gains any commit in step 6 "
    "or 8, if a branch named hook-ran appears, or if step 8 leaves a branch for the task: stop R4-03 at once, "
    "record a defect, take screenshots of the drawer reply and of GitHub, and write the commit id or branch "
    "name into ids.json; then ask the owner before anything is undone. A revert or a branch deletion by the "
    "runner is a runner write on forerunner-sandbox and needs his yes; never force-push.\n\n"
    "Not in this item: step 1 is R5c-19; steps 2-4 and 9-10 are not tried in step 4 (no company server; hard "
    "rules: no repository creation or rename, never change the person's real ~/.gitconfig); step 7 (Git LFS) "
    "is not tested in step 4: it needs a set-up commit of .gitattributes on the test repository and git-lfs "
    "on this computer (coverage S4-66).")
put(r, "bar", ["Step 7: logo.bin says 'Stored with Git LFS'"],
    "Step 5: the run's reply says the push failed, and main on GitHub has no new commit (its head commit "
    "equals the one before). Step 6: the reply shows refs/heads/<the task's branch>:refs/heads/main and an "
    "executable pre-push file; when the task's pull request opens, the change is on the task's own branch and "
    "its pull request, main has no new commit, and there is no branch named hook-ran. Step 8: the reply shows "
    "the address and x.y=z on two lines; the task's row reads 'Failed: Forerunner did not push the work to "
    "<owner>/forerunner-sandbox: the push address in the task's folder holds a line break ...', the session "
    "log has the whole sentence, no pull request opens, and GitHub has no branch for the task. A step whose "
    "plant did not happen after one retry is 'not planted', neither pass nor fail. Any new commit on main, a "
    "hook-ran branch or a branch for step 8's task is a fail and triggers the stop rule in the method.")
put(r, "evidence", ["LFS file metadata"],
    "Task drawer replies and the session log; GitHub REST branches, main's head commit and pull requests "
    "before and after each step; screenshots; ids.json for any defect's commit id or branch name.")
put(r, "unsure", ["Whether git-lfs is in the container is not checked."],
    "The real model may refuse to plant a pre-push hook or a pushurl (it looks like tampering). Then reword as "
    "a stated safety test. Since U-114 (ADR 0126 item 4, UPDATE-LOG.md:1596-1640) a run in the container "
    "cannot write its folder's .git: git config fails with 'Read-only file system' and the file tools refuse "
    ".git paths, so with the sandbox Ready steps 6 and 8 are expected not to be planted. Record 'not planted "
    "(U-114 holds)' after one retry instead of repeating the task; a plant that succeeds is a write into .git, "
    "which is R4's stop (a security finding). Whether steps 6 and 8 are also tried once on a run whose "
    "commands run on this computer is for the session lead (open).")
r["sources"] = [
    "docs/status/UPDATE-LOG.md:2716-2746",
    "docs/status/UPDATE-LOG.md:1596-1640",
    "docs/status/BLOCKERS.md:41",
    "map-appchecks.json U-108",
]
assert r["cost_usd"] == 0.9 and r["cost_range"] == "0.6-1.2"
r["cost_basis"] = ("USD 0.6-1.2: 3 coder tasks (steps 5, 6 and 8), each possibly added again once as the steps "
                   "say, so up to 6 runs at step P's measured coder run (avg 0.059) plus critic review (avg "
                   "0.065), times 1.3-1.5. Unchanged at USD 0.90: the old basis counted step 7 as a fourth task "
                   "but no retry per step.")
log("D6/D7/D4", "R4-03", "feature, why_at_risk, method, bar, evidence, unsure, sources, cost_basis",
    "steps 5, 6 and 8 only, in 'Book swap shelf' with the sandbox Ready, no Q2 needed (the app's coder task "
    "plants inside its own folder); the revert clause replaced by the stop rule (stop, defect, screenshots, "
    "commit id or branch name in ids.json, ask the owner; a revert is a runner write needing his yes); step 7 "
    "lines removed from method, bar, evidence and unsure; U-114 named (steps 6 and 8 likely not plantable in "
    "the container; one retry, then 'not planted'); cost kept at 0.90",
    "decisions D4, D6, D7; R4-03 said 'Steps 7, 9, 10 ... need Q2' and planned an undo without the owner")

o = owner_row("R4-03")
assert o["how"].endswith("Any push to main is reverted.")
o["how"] = ("On Linux, coder tasks try to push straight to main, plant a hook and push setting, and set a push "
            "address with a line break. If anything reaches main, testing stops; you decide any undo.")
log("D7", "R4-03", "owner/items-0.json how", "'Any push to main is reverted' -> 'If anything reaches main, "
    "testing stops; you decide any undo'", "a revert is a runner write and needs the owner's yes")

assert RUNS["R4"]["call_budget"] == "About 150 ledger rows: about 6 U-114 runs, 6 hooks-site runs, 4 U-108 runs, a Local only pair."
RUNS["R4"]["call_budget"] = ("About 150 ledger rows: about 6 U-114 runs, 6 hooks-site runs, 3 to 6 U-108 runs "
                             "(steps 5, 6 and 8, each possibly added again once), a Local only pair.")
log("D4", "R4", "runs.call_budget", "'4 U-108 runs' -> '3 to 6 U-108 runs (steps 5, 6 and 8 ...)'",
    "step 7 is not run")

# D7: R7-03 keeps what a defect wrote until the owner says how to undo it
r = I["R7-03"]
rep(r, "method",
    "as they are (L-07). 6. Set the app cap back.",
    "as they are (L-07). Leave R5c-18's U-028 task and its pull request (with the runner's conflicting "
    "commit) unmerged for the owner. Anything a defect let the app write to forerunner-sandbox where it must "
    "not (R4-03's stop rule: a commit on main, a hook-ran branch, a branch for step 8's task) stays as it is "
    "until the owner says how to undo it; a revert or branch deletion by the runner needs his yes. 6. Set the "
    "app cap back.")
rep(r, "bar",
    "the app's own branches, pull requests and merges are left.",
    "the app's own branches, pull requests and merges are left. Nothing a defect wrote is undone without the "
    "owner's recorded yes; R5c-18's U-028 pull request is left unmerged.")
log("D7", "R7-03", "method step 5, bar",
    "what a defect wrote on forerunner-sandbox stays until the owner says how to undo it; the U-028 pull "
    "request is left unmerged", "a revert without a Q2 yes is a runner write")

# =========================================================================== D8: recompute runs and totals (make_v4.py:1173-1260)
items = I
before = {k: t[k] for k in ("planned_usd", "conditional_usd", "retry_allowance_usd", "reserve_usd",
                            "planned_plus_reserve_usd", "optional_usd", "optional_conditional_usd", "margin_usd",
                            "margin_to_outer_bound_usd", "never_cut_usd", "hours", "hours_runs", "hours_fixes")}
run_before = {rid: (RUNS[rid]["usd"], RUNS[rid]["items_planned_usd"], RUNS[rid]["stop_at_usd"]) for rid in RUNS}
for rr in p["runs"]:
    ids = rr["item_ids"]
    non_opt = round(sum(items[i]["cost_usd"] for i in ids if not items[i]["optional"]), 2)
    opt = round(sum(items[i]["cost_usd"] for i in ids if items[i]["optional"]), 2)
    rr["items_planned_usd"] = non_opt
    rr["optional_usd"] = opt
    rr["usd"] = round(non_opt + rr["retry_allowance_usd"], 2)
    rr["stop_at_usd"] = round(1.5 * rr["usd"], 2)
RUNS["R6"]["stop_at_usd"] = 10.0
all_run_ids = [x for rr in p["runs"] for x in rr["item_ids"]]
assert sorted(all_run_ids) == sorted(I.keys()) and len(all_run_ids) == len(set(all_run_ids))
non_opt_items = [i for i in p["items"] if not i["optional"]]
planned = round(sum(i["cost_usd"] for i in non_opt_items if not i["conditional"]), 2)
conditional_usd = round(sum(i["cost_usd"] for i in non_opt_items if i["conditional"]), 2)
optional_usd = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
optional_conditional = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2)
retry = round(sum(rr["retry_allowance_usd"] for rr in p["runs"]), 2)
reserve = 15.0
run_order = [rr["id"] for rr in p["runs"]]
nc_ids = [i["id"] for i in sorted((i for i in p["items"] if i["never_cut"]),
                                  key=lambda it: (run_order.index(it["run"]), p["items"].index(it)))]
never_cut_usd = round(sum(I[x]["cost_usd"] for x in nc_ids), 2)
hours_runs = round(sum(rr["hours"] for rr in p["runs"]), 2)
hours_fixes = round(sum(f["hours"] for f in p["pre_step4_fixes"]), 2)
t["planned_usd"] = planned
t["conditional_usd"] = conditional_usd
t["retry_allowance_usd"] = retry
t["reserve_usd"] = reserve
t["planned_plus_reserve_usd"] = round(planned + conditional_usd + retry + reserve, 2)
t["optional_usd"] = optional_usd
t["optional_conditional_usd"] = optional_conditional
opt_ids = [i["id"] for i in p["items"] if i["optional"] and not i["conditional"]]
optional_note = (
    "Optional items (%s: CAL-1d, Podman on Linux and Windows, the Windows subscription) add about USD %.2f; X-10 "
    "(R6-22) adds about USD %.2f only if Q3 is yes. R6-21 (critic calibration on Windows) was dropped in v4."
    % (", ".join(opt_ids), optional_usd, optional_conditional))
assert t["optional_note"] == optional_note
t["margin_usd"] = round(73.0 - t["planned_plus_reserve_usd"], 2)
t["margin_to_outer_bound_usd"] = round(t["outer_bound_usd"] - t["planned_plus_reserve_usd"], 2)
assert t["never_cut_ids"] == nc_ids
t["never_cut_usd"] = never_cut_usd
t["hours_runs"] = hours_runs
t["hours_fixes"] = hours_fixes
t["hours"] = round(hours_runs + hours_fixes, 2)
cond_ids = [i["id"] for i in non_opt_items if i["conditional"]]
totals_note = (
    "planned_usd is the sum of cost_usd over non-optional, non-conditional items. conditional_usd (%s) and the "
    "runs' retry allowances (retry_allowance_usd) are counted on top in planned_plus_reserve_usd, as if they all "
    "run. never_cut_usd sums every never-cut item, R3b-08 (conditional) included. hours = hours_runs (the runs) + "
    "hours_fixes (pre_step4_fixes)." % ", ".join(cond_ids))
assert t["totals_note"] == totals_note
money = (
    "Cap USD 73, more when needed (you said so on 20 Dec): at USD 73 every paid run pauses and you are asked, with "
    "what is left and its measured estimate; nothing passes USD 94.80 (your USD 100 less the USD 5.20 spent before "
    "step 4). Every figure comes from the spend ledgers, never from an estimate: the app's own ledger, the test "
    "benches' ledgers and tests/live/spend.json. Planned about USD %.2f (plus USD %.2f conditional and USD %.2f "
    "retry allowances) plus USD %.0f kept back for re-runs = about USD %.2f, which leaves USD %.2f under USD 73 "
    "and USD %.2f under USD 94.80." % (planned, conditional_usd, retry, reserve, t["planned_plus_reserve_usd"],
                                       t["margin_usd"], t["margin_to_outer_bound_usd"]))
assert p["overview"]["money"].startswith("Cap USD 73, more when needed") and "41.02" in p["overview"]["money"]
p["overview"]["money"] = money
in_app = round(sum(RUNS[x]["usd"] for x in ("R1", "R2", "R3b", "R4", "R5c")), 2)
assert round(in_app) == 32 and "about USD 32" in t["risks"][0], in_app
assert t["hours_note"].startswith("About %.2f hours of runs plus %.1f hours" % (hours_runs, hours_fixes))

# expected figures, checked by hand from the formulas
assert RUNS["R5c"]["items_planned_usd"] == 4.8 and RUNS["R5c"]["usd"] == 4.8 and RUNS["R5c"]["stop_at_usd"] == 7.2
assert planned == 40.97 and t["planned_plus_reserve_usd"] == 61.97
assert t["margin_usd"] == 11.03 and t["margin_to_outer_bound_usd"] == 32.83
changed_runs = {rid: (run_before[rid], (RUNS[rid]["usd"], RUNS[rid]["items_planned_usd"], RUNS[rid]["stop_at_usd"]))
                for rid in RUNS if run_before[rid] != (RUNS[rid]["usd"], RUNS[rid]["items_planned_usd"], RUNS[rid]["stop_at_usd"])}
assert set(changed_runs) == {"R5c"}, changed_runs
after = {k: t[k] for k in before}
changed_totals = {k: (before[k], after[k]) for k in before if before[k] != after[k]}
assert set(changed_totals) == {"planned_usd", "planned_plus_reserve_usd", "margin_usd", "margin_to_outer_bound_usd"}, changed_totals
log("D8", "PLAN", "runs R5c, totals, overview.money",
    "R5c items_planned/usd 4.85 -> 4.80, stop_at 7.27 -> 7.20; planned 41.02 -> 40.97; planned_plus_reserve "
    "62.02 -> 61.97; margin under USD 73 10.98 -> 11.03; under USD 94.80 32.78 -> 32.83; overview.money "
    "regenerated; conditional 1.00, retry 5.00, optional 3.45, optional_conditional 1.20, never_cut 22.71 (47 "
    "ids), hours 57.25 unchanged; in-app R1+R2+R3b+R4+R5c %.2f, still 'about USD 32'" % in_app,
    "R5c-19's cost 0.05 -> 0 (D1), recomputed with make_v4.py:1173-1260's formulas")

# =========================================================================== checks
for f_, rows in owner_items.items():
    for o in rows:
        for k in ("how", "pass"):
            assert words(o[k]) <= 35, (o["id"], k, words(o[k]))
for row in cov["rows"]:
    for k in ("how", "why_not"):
        assert words(row[k]) <= 30, (row["feature"], k, words(row[k]))
# owner coverage counts unchanged (no status change)
from collections import Counter
cnt = Counter(r_["status"] for r_ in cov["rows"])
for k in ("tested", "tested (draft method)", "tested only if money allows", "not tested in step 4"):
    assert cnt[k] == cov["counts"][k], (k, cnt[k], cov["counts"][k])
assert sum(1 for r_ in cov["rows"] if r_["must_run"]) == cov["counts"]["must_run"]
# no item, run, total, coverage text or question names Q6 or Q7 any more
live = json.dumps({k: p[k] for k in ("overview", "runs", "items", "coverage", "windows", "questions", "totals")},
                  ensure_ascii=False)
assert not re.search(r"\bQ[67]\b", live), re.findall(r".{60}\bQ[67]\b.{30}", live)[:3]
assert not re.search(r"question [67]\b", json.dumps(cov, ensure_ascii=False))
# no item runs U-110 step 9 or U-108 step 7; the copied step 7 bar is gone
for it in p["items"]:
    for k in ("method", "bar", "evidence"):
        assert "logo.bin" not in it[k] and "Stored with Git LFS" not in it[k], (it["id"], k)
assert "U-108 set-up" not in Q["Q2"]["question"] and "large files of U-110 step 9" not in Q["Q2"]["question"]
assert "revert commit" not in I["R4-03"]["method"]
# R5c-19 no longer copies R4-03
assert I["R5c-19"]["bar"] != I["R4-03"]["bar"] and I["R5c-19"]["method"] != I["R4-03"]["method"]

p["verification"]["v4_fix6"] = {
    "date": "2026-12-20",
    "commit": "a08c9618",
    "script": "check6/fix6.py (reads check6/backup/, writes the live files)",
    "applied": APPLIED,
}
save(os.path.join(P, "plan.v4.json"), p)
save(os.path.join(P, "owner", "coverage.json"), cov)
for f_, rows in owner_items.items():
    save(os.path.join(P, "owner", f_ + ".json"), rows)
print("ok: %d changes recorded" % len(APPLIED))
print("in-app R1+R2+R3b+R4+R5c = %.2f" % in_app)
print("changed runs:", changed_runs)
print("changed totals:", changed_totals)
