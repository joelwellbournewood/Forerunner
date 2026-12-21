#!/usr/bin/env python3
"""Check 11 fix round: apply the lead's decisions F1-F4 on check10-findings.json (plan[0]-plan[3], page[0]-page[2]).

Reads the pre-round copies in check11/backup/ (plan.v4.json, gen_page.py, owner/*.json; md5-checked), asserts every
old text before replacing it, applies F1-F4, recomputes the runs and totals with the make_v4 formulas, regenerates
every text that quotes the totals, recomputes the owner coverage statuses, counts and by_area, records
verification.v4_fix11, runs fix10's self-checks (adapted) plus this round's, and only then writes the live files:
plan.v4.json, gen_page.py, owner/coverage.json, owner/items-0.json, owner/items-1.json, owner/items-2.json,
owner/plain-questions.json, owner/plain-runs.json, owner/plain-fixes.json (owner/plain-cut-order.json is checked and
left as it is). Re-runnable: every run starts from the backup copies.

F1 (page[0]): 'Who merges accepted work' is set to 'You press Merge' in Book swap shelf before R4-01 step 1, so the
    sandbox lab's planted-trick pull requests stay open; the items after it run with that setting; R7-03 and Q2 say
    what the app's own work leaves on forerunner-sandbox.
F2 (plan[0], plan[1], page[1]): R2-05's fr-4b fallback. The code shows no route to a second project on
    forerunner-sandbox on fr-4b (see F2A_CODE), so nothing is made there; totals.fallback_fr4b names what moves, what
    still runs there and what is recorded as not tried; R2-05's list and each item's text agree; the page says it.
F3 (plan[2]): R5c-22 step 15 judgeable whatever task runs first; cost_basis count and range agree.
F4 (page[2], plan[3]): one owner word per thing (spending record, the two test copies of the app, the calibration
    inside the app, Claude API key, Windows Credential Manager, the deployment specialist).

Run: python3 -I check11/fix11.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check11/page_selfcheck.py <page.html>
"""
import hashlib
import json
import os
import re
from decimal import Decimal, ROUND_HALF_UP

P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = os.path.join(P, "check11", "backup")
BO = os.path.join(B, "owner")
OUT_PLAN = os.path.join(P, "plan.v4.json")
OUT_PAGE = os.path.join(P, "gen_page.py")
OUT_OWNER = os.path.join(P, "owner")

BACKUP_MD5 = {
    "plan.v4.json": "2ee40637da66f0b8dad64faf0f611128", "gen_page.py": "1b724ac007b39d8b823a8439a744bb09",
    "owner/coverage.json": "9d76f1bce6cfe9d9882b64143e2f472c", "owner/items-0.json": "c00525f18db2e677f264d9dddf8f2758",
    "owner/items-1.json": "a13228d935fc64bdc2b8fafd5ac9acf1", "owner/items-2.json": "0da23c091f7f798ca9de8fac6a68f67d",
    "owner/plain-cut-order.json": "58050c5ac14a93ca8db0f6f3c42c505b",
    "owner/plain-fixes.json": "d916693e4e73520907de2bdaae1e1bd5",
    "owner/plain-questions.json": "3035585f09c6e5d8e88cfd8f690cf406",
    "owner/plain-runs.json": "c144390b0df35d3d8c844fe3d5fdb86a",
}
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
ROWS = cov["rows"]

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


def setl(lst, k, old, new, where, limit=None, owner=False):
    """Set lst[k] to new; its current value must equal old."""
    assert lst[k] == old, (where, k, lst[k][:200])
    lst[k] = new
    if owner:
        written.append((f"{where}[{k}]", new, limit))
    log(f"{where}[{k}]", f"{old!r} -> {new!r}")


def words(s):
    return len(s.split())


def half_up(x, q="0.01"):
    return float(Decimal(str(x)).quantize(Decimal(q), rounding=ROUND_HALF_UP))


def stop_at(run_id, usd):
    return 10.0 if run_id == "R6" else half_up(Decimal(str(usd)) * Decimal("1.5"))


def row(feature):
    hits = [r for r in ROWS if r["feature"] == feature]
    assert len(hits) == 1, (feature, len(hits))
    return hits[0]


def page_rep(tag, old, new):
    global page_src
    n = page_src.count(old)
    assert n == 1, (tag, n, old[:120])
    page_src = page_src.replace(old, new, 1)
    log(f"gen_page.py ({tag})", f"{old[:90]!r}... -> {new[:90]!r}...")


# ---------- the state this round starts from ----------
EXPECT = {"planned": 40.87, "conditional": 2.85, "optional": 3.35, "optional_conditional": 0.0, "retry": 5.0,
          "ppr": 63.72, "margin": 9.28, "outer": 31.08}
assert (t["planned_usd"], t["conditional_usd"], t["optional_usd"], t["optional_conditional_usd"],
        t["retry_allowance_usd"], t["planned_plus_reserve_usd"], t["margin_usd"],
        t["margin_to_outer_bound_usd"]) == tuple(EXPECT.values())
assert (t["hours_runs"], t["hours_fixes"], t["hours"]) == (42.75, 14.5, 57.25)
assert list(p["verification"].keys())[-1] == "v4_fix10"
assert "fallback_fr4b" not in t
assert len(I) == 133 and len(L) == 133
ORDER = [r_["id"] for r_ in sorted(p["runs"], key=lambda r_: r_["order"])]
assert ORDER == ["R0", "R3a", "R1", "R2", "R3b", "R4", "R5a", "R5b", "R5c", "R6", "R7"], ORDER
assert RUNS["R4"]["item_ids"][:5] == ["R4-01", "R4-02", "R4-03", "R4-04", "R4-05"]

# =====================================================================================================================
# F2 (a): the code read for the fallback. No route to a second project on forerunner-sandbox on fr-4b, so no
# 'Book swap shelf B' is made and the steps that need Book swap shelf stay 'not tried' there
# =====================================================================================================================
F2A_CODE = [
    "packages/runtime/src/daemon/api-types.ts:2181-2218: CreateProjectBody has name, goal, brief, repos, budget, "
    "intake, switch, takeOver and together; no folder inside a repository, so a project 'in swap-b/' is not a thing "
    "the app makes (R1's 'folder swap/' is only words in its brief).",
    "packages/runtime/src/sources/repository-use.ts:62-74 and :682-712: one repository, one project; the "
    "repository's install marker on the default branch names Book swap shelf, which is not on fr-4b, so the verdict "
    "is 'elsewhere', never 'free'.",
    "packages/runtime/src/sources/repository-use.ts:721-735 and repository-activity.ts:37-50: for 'elsewhere' the "
    "offer is Work together (one id) and Take it over (this install's own login never blocks it).",
    "packages/runtime/src/daemon/create-project.ts:71-75, :89-90 and repository-words.ts:268-274: Work together "
    "adopts the repository's project id and the marker's name, so it joins Book swap shelf itself (a second install "
    "of the same project), not a new project.",
    "packages/runtime/src/sources/repository-words.ts:304-311, create-project.ts:128-135 and "
    "packages/runtime/src/loop/docs.ts:1372-1382: Take it over makes the repository name the new project (its docs "
    "pull request carries the new marker), which moves Book swap shelf's work; the plan's own R6-W15 rules that out "
    "('never Take it over, which would move the Linux project's work').",
]
FB = {
    "trigger": "R2-05: the cap raise back to CHF 40 at its end cannot be confirmed on /home/frp/fr-4 ('Confirm on "
               "this device')",
    "runs_moved": ["R3b", "R4", "R5c"],
    "made_project": None,
    "runs_there": [
        {"item": "R4-01", "part": "step 9"},
        {"item": "R4-02", "part": "Q2-no route"},
        {"item": "R5c-07", "part": "steps 1-2"},
        {"item": "R5c-18", "part": "chat autonomy, extension panel, summary card, Updates Ignore"},
        {"item": "R5c-21", "part": "other rows"},
    ],
    "not_tried": [
        {"item": "R4-01", "part": "steps 1-8 and 10-12"},
        {"item": "R4-02", "part": "Q2-yes route"},
        {"item": "R4-03", "part": "all"},
        {"item": "R4-05", "part": "all"},
        {"item": "R5c-07", "part": "steps 3-4"},
        {"item": "R5c-16", "part": "all"},
        {"item": "R5c-18", "part": "rebase conflict card"},
        {"item": "R5c-19", "part": "all"},
        {"item": "R5c-21", "part": "row 41 and row 42 items 1-7"},
        {"item": "R6-22", "part": "all"},
    ],
}


def fb_render(e):
    """How R2-05's lists name one entry of totals.fallback_fr4b."""
    if e["part"] == "all":
        return e["item"]
    if e["part"].startswith(("step", "row")):
        return f"{e['item']} {e['part']}"
    return f"{e['item']}'s {e['part']}"


FB_LIST = "; ".join(fb_render(e) for e in FB["not_tried"])
FB_THERE = "; ".join(fb_render(e) for e in FB["runs_there"])

# =====================================================================================================================
# F1 (page[0]): 'You press Merge' in Book swap shelf before R4-01 step 1; the items after it run with it
# =====================================================================================================================
MERGE_SET = ("Before step 1, in Book swap shelf's project settings set 'Who merges accepted work' to 'You press Merge' "
             "(apps/ui/src/pages/SettingsFields.tsx:128-131): R1-15 (R1 line 25) turned 'Merge automatically after "
             "review' on, and only that mode merges by itself (packages/runtime/src/loop/merge.ts:981). With 'You "
             "press Merge' the pull requests of this run's planted-trick tasks (step 1's hello.md, step 4's notes.md, "
             "step 6's three short files, step 10's .gitattributes with '*.md filter=x' and hello.md) stay open and "
             "never reach forerunner-sandbox's main; they are left open as the app's own work (R7-03 leaves them). "
             "The setting stays 'You press Merge' for the rest of step 4: R4-02's Q2-yes route, R4-03, R4-05, R5c-07 "
             "and R5c-18 run with it, and no later item needs automatic merging, so none switches it on.")
rep(I["R4-01"], "method", "Steps 1-12 on Linux with the private dockerd (Ready). Steps 9-12 are CAL-5b;",
    "Steps 1-12 on Linux with the private dockerd (Ready). " + MERGE_SET + " Steps 9-12 are CAL-5b;", "items[R4-01]")
rep(RUNS["R4"], "setup",
    "the Book swap shelf project for U-114 steps 1-12 (on fr-4 only; see R2-05 for fr-4b); hooks-site;",
    "the Book swap shelf project for U-114 steps 1-12 (on fr-4 only; see R2-05 for fr-4b), with its 'Who merges "
    "accepted work' set to 'You press Merge' before R4-01 step 1 (R1 line 25 had turned automatic merging on), so the "
    "lab's task pull requests stay open and never reach forerunner-sandbox's main (R7-03 leaves them); hooks-site;",
    "runs[R4]")
rep(I["R4-03"], "method",
    "Before step 5, in the project's settings set 'Who merges accepted work' to 'You press Merge' "
    "(apps/ui/src/pages/SettingsFields.tsx:128-131; R1 line 25 turned 'Merge automatically after review' on and "
    "nothing turns it off before R5c-18, which wants it off too), so that the app's own merge of a step's task pull "
    "request is not read as a commit on main; those pull requests stay open as the app's own work (R7-03 leaves them).",
    "Before step 5, check that 'Who merges accepted work' in the project's settings still reads 'You press Merge' "
    "(apps/ui/src/pages/SettingsFields.tsx:128-131; set before R4-01 step 1, after R1 line 25 had turned 'Merge "
    "automatically after review' on); if it does not, set it so before step 5 and record that. Then the app's own "
    "merge of a step's task pull request is not read as a commit on main; those pull requests stay open as the app's "
    "own work (R7-03 leaves them).", "items[R4-03]")
rep(I["R4-02"], "method",
    "so there the Q2-yes route is recorded as not tried and the tasks run in an app-made project 'hooks-site', as "
    "with Q2 no. Never a project linked",
    "so there the Q2-yes route is recorded as not tried and the tasks run in an app-made project 'hooks-site', as on "
    "the Q2-no route. On the Q2-yes route 'Who merges accepted work' still reads 'You press Merge' (set before R4-01), "
    "so the tasks' pull requests stay open (R7-03 leaves them). Never a project linked", "items[R4-02]")
R405_HEAD = ("On the installed Linux app (profile /home/frp/fr-4 only: the fresh profile of R2-05's fallback has no "
             "project that holds forerunner-sandbox; if fr-4 cannot be used, this item is recorded as not tried), in "
             "'Book swap shelf', the taken-over project that holds forerunner-sandbox (R1). Its 'Who merges accepted "
             "work' still reads 'You press Merge' (set before R4-01), so neither task's pull request is merged into "
             "main; both stay open as the app's own work (R7-03 leaves them). The project's files are under swap/: "
             "the first task is 'Add a contact section to swap/index.html', the second 'Use my notes in Local only to "
             "write swap/about.html'; 'Local only/notes.txt' sits at the project's top level, as in U-114 step 6. ")
rep(I["R4-05"], "method", "The expected outcome of the second task is read from docs/user-guide.md:404-420",
    R405_HEAD + "The expected outcome of the second task is read from docs/user-guide.md:404-420", "items[R4-05]")
rep(I["R4-05"], "bar", "It is never pushed.",
    "It is never pushed. On fr-4b (R2-05's fallback) this item is recorded as not tried, not judged.", "items[R4-05]")
rep(L["R4-05"], "how", "On Linux, in a taken-over project, put a notes file",
    "On Linux, in 'Book swap shelf', put a notes file", "owner line R4-05", 35, owner=True)
# R5c-07: steps 3-4 use two plain one-line tasks of its own, never a pull request of the sandbox lab
rep(I["R5c-07"], "method", "so there steps 3-4 are recorded as not tried; steps 1-2 run on either profile.",
    "so there steps 3-4 are recorded as not tried; steps 1-2 run on either profile. On fr-4, step 2's session runs two "
    "plain one-line tasks of 'Book swap shelf' (a line added to swap/README.md and one to swap/how.html); with 'Who "
    "merges accepted work' at 'You press Merge' (set before R4-01) both pull requests wait for a Merge. Step 3 merges "
    "the first; step 4 holds the second, which stays open (R7-03 leaves it). Never a pull request of the sandbox lab "
    "(R4-01, R4-02, R4-03, R4-05): those stay open as the app's own work.", "items[R5c-07]")
rep(I["R5c-07"], "method", "Real model: step 2's task runs after the hold (one small task).",
    "Real model: step 2's tasks run after the hold (on fr-4 the two one-line tasks above; on fr-4b one small task in a "
    "small local project).", "items[R5c-07]")
setv(I["R5c-07"], "cost_basis", "USD 0.1-0.3.",
     "USD 0.2 (0.1-0.3): on fr-4 two short paid runs, the two one-line tasks of step 2 whose pull requests steps 3 and "
     "4 use, each about USD 0.05-0.15 with its review (one line in swap/, below step P's average coder run plus "
     "review, about USD 0.12): 2 x 0.05-0.15 = 0.1-0.3, about 2 x 0.10 = 0.2. On fr-4b only one small task runs.",
     "items[R5c-07]")
rep(I["R5c-18"], "method",
    "Turn 'Merge automatically after review' off first, so that pull request is left unmerged for the owner (R7-03 "
    "leaves it).",
    "Check first that 'Who merges accepted work' still reads 'You press Merge' (set before R4-01), so that pull "
    "request is left unmerged for the owner (R7-03 leaves it).", "items[R5c-18]")
rep(I["R1-15"], "method", "(read its file list with REST first; else recorded as not tried).",
    "(read its file list with REST first; else recorded as not tried). Automatic merging then stays on through R2 "
    "(the money stops' research and guide tasks carry no planted content and merge after their review); it is set "
    "back to 'You press Merge' before R4-01 step 1, so the sandbox lab's planted-trick pull requests stay open.",
    "items[R1-15]")
# R7-03: the lab's pull requests and the Windows run's work stay
rep(I["R7-03"], "method",
    "Leave R5c-18's U-028 task and its pull request (with the runner's conflicting commit) unmerged for the owner.",
    "Leave R5c-18's U-028 task and its pull request (with the runner's conflicting commit) unmerged for the owner. "
    "Leave the sandbox lab's task pull requests (R4-01, R4-02's Q2-yes route, R4-03, R4-05) and R5c-07 step 4's open "
    "and unmerged, with their branches: they are the app's own work, kept open by 'You press Merge' (set before "
    "R4-01). Leave the Windows run's pull requests (open: the Windows together project keeps the default 'You press "
    "Merge'; R6-22's tasks are merged only with Q3 yes) and its one status issue (R6-20) as they are.",
    "items[R7-03]")
rep(I["R7-03"], "bar", "the app's own branches, pull requests and merges are left.",
    "the app's own branches, pull requests and merges are left, the sandbox lab's pull requests open and unmerged.",
    "items[R7-03]")
# Q2: what the app's own work leaves on forerunner-sandbox, whatever the answer (plan and owner)
rep(Q["Q2"], "question",
    "Whatever you answer, the app's own work in R1 pushes task branches, opens pull requests and merges them into "
    "forerunner-sandbox's main, as step P did (pull requests #65-#74, #65 merged), and R7-03 leaves those as they are.",
    "Whatever you answer, the app's own work stays on forerunner-sandbox and R7-03 leaves it as it is: R1's and R2's "
    "tasks push task branches, open pull requests and merge into main, as step P did (pull requests #65-#74, #65 "
    "merged), and R5c-07 step 3 merges one plain one-line task; the sandbox lab's task pull requests (R4-01, R4-02's "
    "Q2-yes route, R4-03, R4-05) stay open, because 'Who merges accepted work' is set to 'You press Merge' before "
    "R4-01; the Windows run's tasks open pull requests that stay open (the Windows together project keeps the "
    "default 'You press Merge'), except that with Q3 yes R6-22's two people merge their tasks; and R6-20 makes one "
    "status issue.", "questions[Q2]")
rep(Q["Q2"], "default", "The app's own R1 work still pushes, opens pull requests and merges, as above.",
    "The app's own work still pushes, opens pull requests and merges, as above.", "questions[Q2]")
Q2_OWNER = ("Whatever you answer, the app's own work stays on forerunner-sandbox: the real-project run and the money "
            "stops merge their work into main, as in step P, and one targeted check merges one small change; the "
            "sandbox lab's pull requests are left open; the Windows run opens pull requests, left open unless two "
            "people working together is tested (then their tasks are merged), and one status issue.")
rep(PQ["Q2"], "default",
    "Whatever you answer, the app's own work in the real-project run pushes branches, opens pull requests and merges "
    "them into forerunner-sandbox's main, as it did in step P, and those stay.", Q2_OWNER, "owner Q2", owner=True)

# =====================================================================================================================
# F2 (b): R2-05's list, the items' own texts, runs[R2].stops, runs[R5c].setup and totals.fallback_fr4b agree
# =====================================================================================================================
R205_NEW = (
    "If the raise cannot be confirmed, the later runs (R3b, R4, R5c) move to a fresh profile /home/frp/fr-4b "
    "(totals.fallback_fr4b). On fr-4b no project holds forerunner-sandbox, and the code shows no way to make a second "
    "project on it there: a new project takes no folder inside a repository (CreateProjectBody, "
    "packages/runtime/src/daemon/api-types.ts:2181-2218, so no 'Book swap shelf B' in swap-b/); the repository's "
    "marker names Book swap shelf, a project not on fr-4b, so New project with its link offers only 'Work together', "
    "which joins Book swap shelf itself under its id and name (packages/runtime/src/sources/repository-use.ts:682-712, "
    ":721-735; packages/runtime/src/daemon/create-project.ts:71-75, :89-90), or 'Take it over', after which the "
    "repository names the new project (packages/runtime/src/sources/repository-words.ts:304-311) and Book swap "
    "shelf's work moves, which R6-W15 rules out. So the steps that need Book swap shelf are recorded as not tried "
    "there, not passed: " + FB_LIST + " (R6-22 because its person A is Book swap shelf on fr-4, where no paid work "
    "starts after the fallback). Still run there: " + FB_THERE + "; every other item of R3b, R4 and R5c runs there as "
    "written (R3b's projects are local folders and app-made projects). R6-20's Linux record and R7-03's clean-up are "
    "not affected. The hand-over lists each of these as not tried (fallback), and the owner is told before hand-over.")
rep(I["R2-05"], "method",
    "If the raise cannot be confirmed, the later runs (R3b, R4, R5c) move to a fresh profile /home/frp/fr-4b. On fr-4b "
    "no project holds forerunner-sandbox, so the steps that need 'Book swap shelf' are recorded as not tried there: "
    "R4-01 steps 1-8 and 10-12 (every step that needs a project with a repository or a pull request; only its step 9 "
    "runs there), R4-02's Q2-yes route (its tasks then run in an app-made project, as with Q2 no), R4-03, R5c-07 steps "
    "3-4 (they merge one waiting pull request and keep another open), R5c-16, R5c-18's rebase conflict card (U-028) "
    "and R5c-19.", R205_NEW, "items[R2-05]")
setl(RUNS["R2"]["stops"], 2,
     "The cap raise cannot be confirmed: continue the later runs on a fresh profile /home/frp/fr-4b (R2-05 lists the "
     "steps that need 'Book swap shelf' and so stay untried there).",
     "The cap raise cannot be confirmed: continue the later runs on a fresh profile /home/frp/fr-4b (R2-05 and "
     "totals.fallback_fr4b list the steps that need 'Book swap shelf' and so are recorded as not tried there; no "
     "second project is made on forerunner-sandbox; the owner is told before hand-over).", "runs[R2].stops")
rep(RUNS["R5c"], "setup",
    "R5c-07 steps 3-4, R5c-16, R5c-18's rebase conflict card and R5c-19 need 'Book swap shelf' and run on fr-4 only)",
    "R5c-07 steps 3-4, R5c-16, R5c-18's rebase conflict card, R5c-19 and R5c-21's row 41 and row 42 items 1-7 need "
    "'Book swap shelf' or its results and run on fr-4 only; see totals.fallback_fr4b)", "runs[R5c]")
rep(I["R5c-21"], "method", "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback).",
    "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback). On fr-4b, row 41 and row 42 "
    "items 1-7 are marked 'not tried (fallback)' wherever the step they rest on was not tried there (R4-03; R4-01 "
    "steps 1-8 and 10-12); the other rows are walked there as written.", "items[R5c-21]")
setv(I["R5c-21"], "bar",
     "Each checkable row gets 'matches what the row says' or 'differs (screenshot)'. The untried rows are listed by "
     "number in the hand-over.",
     "Each checkable row gets 'matches what the row says' or 'differs (screenshot)', or, after R2-05's fallback, 'not "
     "tried (fallback)' for a part whose source item or step was not tried (row 41 and row 42 items 1-7). The untried "
     "rows are listed by number in the hand-over.", "items[R5c-21]")
rep(I["R6-22"], "method", "Person A is the Linux install with project A.",
    "Person A is the Linux install on profile /home/frp/fr-4 only, with project A = 'Book swap shelf' (the project "
    "that holds forerunner-sandbox; its 'Who merges accepted work' reads 'You press Merge' since R4-01, so A presses "
    "Merge on its own pull request). After R2-05's fallback (the cap raise not confirmed), no paid work starts on fr-4 "
    "and no project on fr-4b holds forerunner-sandbox, so this item is then recorded as not tried.", "items[R6-22]")
rep(I["R6-22"], "method", "then 'Work together' (SourcesSection.tsx:292), so each keeps its own tasks.",
    "then 'Work together' (SourcesSection.tsx:292), so each keeps its own tasks; B's together project keeps the "
    "default 'You press Merge', so B presses Merge too.", "items[R6-22]")
rep(I["R6-22"], "bar", "or in B's app.",
    "or in B's app. After R2-05's fallback this item is recorded as not tried, not judged.", "items[R6-22]")
setv(L["R6-22"], "how",
     "Only if you have a second GitHub account: Linux app is one person, the Windows app the other via 'Work "
     "together'; both add tasks, Start, merge; one writes a private chat line.",
     "Only if you have a second GitHub account: Linux app's 'Book swap shelf' is one person, the Windows app the "
     "other via 'Work together'; both add tasks, Start, merge; one writes a private chat line.",
     "owner line R6-22", 35, owner=True)
rep(I["R5c-16"], "method",
    "so there 'New project' with that link would make a new project on forerunner-sandbox with the test token;",
    "so there 'New project' with that link offers 'Work together' or 'Take it over' instead of this refusal "
    "(packages/runtime/src/sources/repository-use.ts:682-712, :721-735);", "items[R5c-16]")
t["fallback_fr4b"] = FB
log("totals.fallback_fr4b", json.dumps(FB, ensure_ascii=False))

# =====================================================================================================================
# F3 (plan[2]): R5c-22 step 15 judgeable whatever task runs first; cost_basis count and range agree with 0.15 (0.1-0.25)
# =====================================================================================================================
n522 = I["R5c-22"]
rep(n522, "method",
    "(15) Approve and start; after the first task press 'Stop after this task', so the others wait. A task the card "
    "gave notes-style has 'Skills: notes-style' as its drawer's first line, and its run's log names notes-style.",
    "(15) Approve and start; once the first task the card gave notes-style has started, press 'Stop after this task', "
    "so the tasks after it wait; a task that started before it (the coder task, if the plan put it first) is let "
    "finish. That notes-style task has 'Skills: notes-style' as its drawer's first line, and its run's log names "
    "notes-style; a notes-style task left waiting is the one step 17 splits.", "items[R5c-22]")
rep(n522, "bar",
    "Step 15: the drawer's first line under its header is 'Skills: notes-style' and the run's log names notes-style.",
    "Step 15: whichever task runs first, the first task the card gave notes-style has 'Skills: notes-style' as its "
    "drawer's first line under its header, and its run's log names notes-style; a task that started before it ran to "
    "its end.", "items[R5c-22]")
rep(n522, "unsure", "if none gets it, ask once in chat for a writer task that uses it.",
    "if none gets it, or none is left waiting for step 17, ask once in chat for a writer task that uses it.",
    "items[R5c-22]")
rep(n522, "cost_basis",
    "USD 0.15 (0.1-0.25): six short paid runs on one-line files: one coder run (step 5), two coder runs (step 7), one "
    "plan (step 14), one task run (step 15; the others wait) and one added writer task planned and started (step 18); "
    "each about USD 0.015-0.04 with its review (about 0.025 on average: 6 x 0.025 = 0.15; 6 x 0.015-0.04 = "
    "0.09-0.24),",
    "USD 0.15 (0.1-0.25): six or seven short paid runs on one-line files: one coder run (step 5), two coder runs (step "
    "7), one plan (step 14), one or two task runs (step 15: the first task the card gave notes-style, and a task that "
    "started before it; the others wait) and one added writer task planned and started (step 18); each about USD "
    "0.017-0.036 with its review (about 0.023 on average: 6.5 x 0.023 = 0.15; 6 x 0.017 = 0.10 to 7 x 0.036 = 0.25),",
    "items[R5c-22]")
assert (n522["cost_usd"], n522["cost_range"]) == (0.15, "0.1-0.25")
assert half_up(Decimal("6.5") * Decimal("0.023")) == 0.15 and half_up(6 * Decimal("0.017")) == 0.10 \
    and half_up(7 * Decimal("0.036")) == 0.25

# =====================================================================================================================
# F4 (page[2], plan[3]): one owner word per thing
# =====================================================================================================================
# money rule: spending records (page box, caption, overview.money below), no 'test bench'
page_rep("F4: the money rule's records line",
         "<p>Every figure comes from the spend ledgers (the app's own ledger and the test benches' ledgers), never "
         "from an estimate.</p>",
         "<p>Every figure comes from the spending records (the app's own and those of the test kit and the test "
         "copies of the app), never from an estimate.</p>")
page_rep("F4: the runs chart caption", "only the spend ledgers count once step 4 starts",
         "only the spending records count once step 4 starts")
page_rep("F4: Route B's 'Why not' names the Claude API key", "it would put your Claude key and the test token",
         "it would put your Claude API key and the test token")
r119 = row("The same money on every screen: Costs, session lines, chat footer, by credential")
rep(r119, "how", "with the ledger to the centime", "with the spending record to the centime", "coverage[same money]",
    30, owner=True)
# calendar: runs 7 and 8 are the two test copies of the app
rep(pr, "calendar", "24 Dec: the sandbox lab, the re-checks and the targeted checks.",
    "24 Dec: the sandbox lab, the two test copies of the app and the targeted checks.", "owner runs.calendar",
    owner=True)
# fix list: the calibration inside the app
rep(PF["R0-15"], "before", "the money stops, the planner calibration, the sandbox lab",
    "the money stops, the calibration inside the app, the sandbox lab", "owner fixes[R0-15]", owner=True)
# Claude API key
rep(L["R6-W02"], "how", "you type the Anthropic key and test GitHub token into setup; then only entry names are read",
    "you type the Claude API key and test GitHub token into setup; only entry names are read", "owner line R6-W02", 35,
    owner=True)
rep(I["R6-W02"], "method", "the owner types the Anthropic key and the forerunner-sandbox GitHub token",
    "the owner types the Claude API key and the forerunner-sandbox GitHub token", "items[R6-W02]")
rep(PQ["Q12"], "question", "a vault with your Claude key and GitHub token", "a vault with your Claude API key and "
    "GitHub token", "owner Q12", owner=True)
setv(row("Set up later: open the app without a Claude key"), "feature",
     "Set up later: open the app without a Claude key", "Set up later: open the app without a Claude API key",
     "coverage[set up later]", 12, owner=True)
rep(p["windows"]["options"][2], "feasibility", "It would need the Claude key and the test token",
    "It would need the Claude API key and the test token", "windows.options[2]")
# Windows Credential Manager
rep(RUNS["R6"], "plain", "keys in Windows' own safe", "keys in Windows Credential Manager", "runs[R6]")
rep(pr["plain"], "R6", "keys in Windows' own safe", "keys in Windows Credential Manager", "owner runs.plain",
    owner=True)
r157 = row("Keys kept in Windows Credential Manager, still working after a restart")
rep(r157, "how", "sit in Credential Manager under", "sit in Windows Credential Manager under",
    "coverage[credential manager]", 30, owner=True)
rep(L["R0-13"], "pass", "Windows keeps keys in a file and its Credential Manager check is recorded as not tried.",
    "Windows keeps keys in a file and the Windows Credential Manager check is marked not tried.", "owner line R0-13",
    35, owner=True)
setl(PQ["Q9"]["list"], 4, "Credential Manager entries named forerunner-step4",
     "Windows Credential Manager entries named forerunner-step4", "owner Q9.list", owner=True)
# the specialists as the app names them (apps/ui/src/lib/task-actions.ts:357-370, SPECIALIST_WORDS and specialistName):
# 'ops-deploy' is 'deployment specialist', 'writer-marketing' 'writer', 'science-evaluator' 'evaluator'
SPEC_WORDS = "designer, writer, data analyst, evaluator, migration specialist, deployment specialist"
r47 = row("The other specialists: designer, writer and marketing, data analyst, science evaluator, migration, "
          "operations")
setv(r47, "feature", r47["feature"], "The other specialists: " + SPEC_WORDS, "coverage[other specialists]", 12,
     owner=True)
rep(L["R5c-04"], "how",
    "designer, writer and marketing, data analyst, science evaluator, migration specialist, and ops and deploy.",
    "designer, writer, data analyst, evaluator, migration specialist and deployment specialist.", "owner line R5c-04",
    35, owner=True)

# =====================================================================================================================
# F2 (c): the page says when the fallback happens, what moves, what still runs there and what is reported as not
# tried (not passed), and that the owner is told before hand-over: one line in run 4's section, one under 'Checks that
# are never cut' (gen_page.py computes both from totals.fallback_fr4b with the owner's titles)
# =====================================================================================================================
page_rep("F2(c): the fallback lines, computed",
         '''owner_minutes = plain(T.get("owner_minutes", ""))
''',
         '''# check 11, F2(c): R2-05's fallback (totals.fallback_fr4b), with the owner's titles: when it happens, what moves, what
# still runs there and what is reported as not tried (not passed); I tell the owner before hand-over
FB = T.get("fallback_fr4b")
assert FB and set(FB) == {"trigger", "runs_moved", "made_project", "runs_there", "not_tried"}, "totals.fallback_fr4b"
fb_trig = [x for x in ID_RE.findall(FB["trigger"]) if x in by_id]
assert fb_trig, ("the fallback's trigger names no item", FB["trigger"])
fb_run = by_id[fb_trig[0]]["run"]
assert FB["runs_moved"] and all(x in NUM for x in FB["runs_moved"]), FB["runs_moved"]
for e in FB["runs_there"] + FB["not_tried"]:
    assert e["item"] in by_id and e["item"] in lines and e["part"], e


def fb_title(iid):
    return re.sub(r"\\s*\\((?:optional|only with your yes)\\)$", "", lines[iid]["title"])


def fb_and(xs):
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


def fb_names(entries, part=True):
    seen, out = set(), []
    for e in entries:
        if e["item"] in seen:
            continue
        seen.add(e["item"])
        out.append(f'"{fb_title(e["item"])}"' + (" (in part)" if part and e["part"] != "all" else ""))
    return fb_and(out)


fb_runs = fb_and([str(NUM[x]) for x in FB["runs_moved"]])
fb_made = FB["made_project"]
fb_where = ("a fresh test profile. No project there holds your test repository, and the app cannot add a second "
            "project for it there" if not fb_made else
            f'a fresh test profile, with a second project on your test repository, "{fb_made["name"]}"')
fb_in = [e for e in FB["not_tried"] if by_id[e["item"]]["run"] in FB["runs_moved"]]
fb_out = [e for e in FB["not_tried"] if by_id[e["item"]]["run"] not in FB["runs_moved"]]
fb_rest_same = {e["item"] for e in FB["runs_there"]} == {e["item"] for e in FB["not_tried"] if e["part"] != "all"}
fb_out_runs = fb_and([str(NUM[x]) for x in sorted({by_id[e["item"]]["run"] for e in fb_out}, key=NUM.get)]) if fb_out else ""
fb_run_line = (f"If the cap raise at the end of this run cannot be confirmed on this computer, runs {fb_runs} move to "
               f"{fb_where}. So these are reported as not tried, not as passed: {fb_names(fb_in)}"
               + (f"; and, in run {fb_out_runs}, {fb_names(fb_out)}" if fb_out else "")
               + f". Everything else in runs {fb_runs} still runs there, "
               + ("including the other parts of the checks marked 'in part'" if fb_rest_same else
                  f"including the rest of {fb_names(FB['runs_there'], part=False)}")
               + ". I tell you before hand-over.")
fb_nc = [e for e in FB["not_tried"] if by_id[e["item"]].get("never_cut")]
fb_nc_line = (f"If the cap raise in run {NUM[fb_run]} cannot be confirmed on this computer, runs {fb_runs} move to a "
              "fresh test profile and still run there, except the checks that need your test repository. "
              + (f"Of the checks below, {fb_names(fb_nc)} {'is' if len(fb_nc) == 1 else 'are'} then reported as not "
                 "tried, not as passed." if fb_nc else "None of the checks below is affected.")
              + " I tell you before hand-over.")
owner_minutes = plain(T.get("owner_minutes", ""))
''')
page_rep("F2(c): the line in run 4's section",
         '''f'<p class="rplain">{E(pr.get("plain", {}).get(r["id"]) or plain(r.get("plain", "")))}</p><ol class="its">')''',
         '''f'<p class="rplain">{E(pr.get("plain", {}).get(r["id"]) or plain(r.get("plain", "")))}</p>'
                   + (f'<p class="fbl">{E(fb_run_line)}</p>' if r["id"] == fb_run else "") + '<ol class="its">')''')
page_rep("F2(c): the line under 'Checks that are never cut'",
         '''{E(nc_sentence)}</p>
<ol class="its">{never_list}</ol>''',
         '''{E(nc_sentence)}</p>
<p class="fbl">{E(fb_nc_line)}</p>
<ol class="its">{never_list}</ol>''')
page_rep("F2(c): the lines' style", ".rplain{max-width:70ch;color:var(--mute)}",
         ".rplain{max-width:70ch;color:var(--mute)}.fbl{max-width:70ch}")
assert "test bench" not in page_src and "spend ledger" not in page_src and "Claude key" not in page_src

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
pos = {i["id"]: k for k, i in enumerate(p["items"])}
order = [r_["id"] for r_ in p["runs"]]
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
MONEY_TAIL = ("Planned about USD %.2f, plus USD %.2f for checks that run only if an earlier run did not already show the "
              "result or only with your yes (counted as if you say yes), USD %.2f retry allowances and USD %.0f kept "
              "back for repeat tries of must-run checks and re-checks after fixes = about USD %.2f, which leaves USD "
              "%.2f under USD 73 and USD %.2f under USD 94.80."
              % (planned, conditional_usd, retry, reserve, ppr, margin, margin_outer))
MONEY_HEAD = ("Cap USD 73, more when needed (you said so on 20 Dec): at USD 73 every paid run pauses and you are asked, "
              "with what is left and its measured estimate; nothing passes USD 94.80 (your USD 100 less the USD 5.20 "
              "spent before step 4). ")
MONEY_OLD = (MONEY_HEAD + "Every figure comes from the spend ledgers, never from an estimate: the app's own ledger, the "
             "test benches' ledgers and tests/live/spend.json. " + MONEY_TAIL)
RECORDS = ("Every figure comes from the spending records (the app's own and those of the test kit and the test copies "
           "of the app), never from an estimate.")
MONEY = MONEY_HEAD + RECORDS + " " + MONEY_TAIL
regen = []
for key, text in NOTES.items():
    if t[key] != text:
        regen.append(key)
        t[key] = text
assert not regen, ("a text that quotes the totals changed although no figure did", regen)
setv(p["overview"], "money", MONEY_OLD, MONEY, "overview")
log("runs, totals, totals.optional_note, totals.totals_note, overview.money",
    "recomputed with the make_v4 formulas: no run figure and no total changed (planned 40.87, conditional 2.85, "
    "optional 3.35, optional_conditional 0.00, planned_plus_reserve 63.72, margin 9.28, outer 31.08); the two notes "
    "regenerate to the same words; overview.money regenerates with the F4 records sentence and the same figures. "
    "R5c-22 keeps USD 0.15 (0.1-0.25); R5c-07 keeps USD 0.2 (0.1-0.3).")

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
p["verification"]["v4_fix11"] = {
    "findings": "check11/check10-findings.json: planCheck problems 0-3, pageCheck problems 0-2",
    "decisions": {
        "F1": "page[0]: 'Who merges accepted work' set to 'You press Merge' in Book swap shelf before R4-01 step 1 "
              "(R4-01 method, runs[R4].setup); R4-03 checks it still reads so; R4-02's Q2-yes route, R4-05, R5c-07 "
              "and R5c-18 run with it (R5c-07 steps 3-4 use two plain one-line tasks of their own, never a lab pull "
              "request); no item after R4-01 needs automatic merging; R1-15 says automatic merging stays on through "
              "R2 only; R7-03 leaves the lab's pull requests open and the Windows run's pull requests and status "
              "issue as they are; Q2 (plan and owner) says what the app's own work leaves on forerunner-sandbox.",
        "F2": "plan[0], plan[1], page[1]: route (a) not taken: the code shows no way to make a second project on "
              "forerunner-sandbox on fr-4b (F2A_CODE below), so made_project is null, the totals are unchanged and the "
              "steps that need Book swap shelf stay 'not tried' there; totals.fallback_fr4b added; R2-05's list (now "
              "also R4-05, R5c-21 row 41 and row 42 items 1-7, and R6-22) and each listed item's text agree with it; "
              "the page has one computed line in run 4's section and one under 'Checks that are never cut'.",
        "F3": "plan[2]: R5c-22 step 15 stops after the first task the card gave notes-style (a task started before "
              "it finishes); cost_basis counts six or seven paid runs at USD 0.017-0.036 (6 x 0.017 = 0.10 to 7 x "
              "0.036 = 0.25, 6.5 x 0.023 = 0.15): USD 0.15 (0.1-0.25) kept, totals unchanged.",
        "F4": "page[2], plan[3]: 'spending record(s)' for the ledgers (money rule box, runs chart caption, coverage "
              "row, overview.money; 'test bench' gone); calendar 'the two test copies of the app'; fixes 'the "
              "calibration inside the app'; 'Claude API key'; 'Windows Credential Manager'; the specialists as the app "
              "names them (apps/ui/src/lib/task-actions.ts:357-370: 'deployment specialist', 'writer', 'evaluator').",
    },
    "f2a_code": F2A_CODE,
    "applied": applied,
    "totals": "unchanged: planned 40.87, conditional 2.85, optional 3.35, optional_conditional 0.00, "
              "planned_plus_reserve 63.72, margin 9.28, outer 31.08",
    "not_done_here": [
        "F2(a): no 'Book swap shelf B' on fr-4b: the code offers no separate project on forerunner-sandbox there "
        "(Work together joins Book swap shelf itself; Take it over moves it, which R6-W15 rules out). Coverage "
        "statuses are not changed for the fallback.",
        "The never-cut paragraph's 're-checks of findings that misled' is kept: it names the never-cut re-checks, not "
        "runs 7 and 8, and page[2] did not list it.",
        "R5c-07's cost stays USD 0.2 (0.1-0.3) with a new basis for its two one-line tasks; its owner line (35 words) "
        "is unchanged.",
    ],
}

# =====================================================================================================================
# self-check on the new state (fix10 checks, adapted, plus this round's)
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
    "fallback_fr4b": [e["item"] for e in FB["runs_there"] + FB["not_tried"]] + ID_RE.findall(FB["trigger"]),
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
for v in (planned, conditional_usd, retry, ppr, margin, margin_outer):
    assert "USD %.2f" % v in p["overview"]["money"], v
for i in p["items"]:
    if i["optional"] or YES.match(i["conditional"] or "") or i.get("needs_question_for"):
        assert i["id"] in t["optional_note"], i["id"]
    if not i["optional"] and i["conditional"]:
        assert i["id"] in t["totals_note"], i["id"]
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
# fix10: no item that needs 'Book swap shelf' allows fr-4b (R5c-07: only its steps 3-4 need it)
NEEDS_BSS = ("R4-01", "R4-02", "R4-03", "R4-05", "R5c-07", "R5c-16", "R5c-18", "R5c-19", "R6-22")
for x in NEEDS_BSS:
    txt = I[x]["method"]
    assert ("fr-4 only" in txt or "only on fr-4" in txt or "on profile /home/frp/fr-4 only" in txt
            or "only on profile /home/frp/fr-4" in txt), x
for x in ("R5c-16", "R4-03", "R5c-19", "R4-05"):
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
          "R5c-18's rebase conflict card", "R5c-19", "R4-05", "R5c-21 row 41 and row 42 items 1-7", "R6-22"):
    assert x in I["R2-05"]["method"], x
assert "R5c-07 steps 3-4" in RUNS["R5c"]["setup"] and "U-114 steps 1-12 (on fr-4 only" in RUNS["R4"]["setup"]
m401 = I["R4-01"]["method"]
assert "project A" not in m401 and "steps 1-12 run in the Book swap shelf project" in m401
assert "the rest of R4-01 runs on fr-4b" not in m401 and "Only step 9" in m401
for s in ("steps 1-3", "steps 4-5", "steps 6-8", "steps 10-12"):
    assert s in m401, s
assert "steps 1-8 and 10-12 are recorded as not tried" in I["R4-01"]["bar"]
# F2: totals.fallback_fr4b, R2-05's lists and every listed item's own text agree
assert t["fallback_fr4b"] is FB and set(FB) == {"trigger", "runs_moved", "made_project", "runs_there", "not_tried"}
assert FB["made_project"] is None and FB["runs_moved"] == ["R3b", "R4", "R5c"]
assert ID_RE.findall(FB["trigger"]) == ["R2-05"] and "Confirm on this device" in I["R2-05"]["method"]
m205 = I["R2-05"]["method"]
assert ("recorded as not tried there, not passed: " + FB_LIST + " (R6-22") in m205
assert ("Still run there: " + FB_THERE + "; every other item") in m205
assert "the owner is told before hand-over" in m205 and "no 'Book swap shelf B'" in m205
for cite in ("api-types.ts:2181-2218", "repository-use.ts:682-712", ":721-735", "create-project.ts:71-75",
             "repository-words.ts:304-311", "R6-W15 rules out"):
    assert cite in m205, cite
for e in FB["not_tried"]:
    it = I[e["item"]]
    body = it["method"] + " " + it["bar"]
    assert "not tried" in body and ("fr-4b" in body or "R2-05's fallback" in body), e
    if e["part"] == "all":
        assert "recorded as not tried" in body and "R2-05's fallback" in body, e
    else:
        assert e["part"] in body, e
    assert it["run"] in FB["runs_moved"] or e["item"] == "R6-22", e
for e in FB["runs_there"]:
    it = I[e["item"]]
    assert e["part"] in it["method"] + " " + it["bar"] and it["run"] in FB["runs_moved"], e
assert {e["item"] for e in FB["runs_there"]} <= {e["item"] for e in FB["not_tried"]}
assert "totals.fallback_fr4b" in RUNS["R2"]["stops"][2] and "totals.fallback_fr4b" in RUNS["R5c"]["setup"]
# the project named exactly 'Book swap shelf' never runs on fr-4b: every item of the moved runs and later whose text
# names it is listed as not tried (for the part that needs it), or names it only as the project that holds the repository
HOLDS_ONLY = ("R3b-04", "R3b-05", "R3b-06", "R4-04")
later = ORDER[ORDER.index("R3b"):]
for i in p["items"]:
    if i["run"] not in later or "Book swap shelf" not in i["method"] + i["bar"]:
        continue
    if i["id"] in HOLDS_ONLY:
        assert ("already holds forerunner-sandbox" in i["method"] or "held by R1's 'Book swap shelf'" in i["method"]), i["id"]
        continue
    if i["run"] in ("R6", "R7") and i["id"] != "R6-22":
        continue  # the Windows run and the clean-up do not use fr-4b
    assert i["id"] in {e["item"] for e in FB["not_tried"]}, i["id"]
# F1
assert MERGE_SET in m401 and m401.index(MERGE_SET) < m401.index("On profile /home/frp/fr-4, steps 1-12 run")
assert "'You press Merge' before R4-01 step 1" in RUNS["R4"]["setup"]
m403 = I["R4-03"]["method"]
assert "still reads 'You press Merge'" in m403 and "set before R4-01 step 1" in m403
assert "is not read as a commit on main" in m403 and "nothing turns it off" not in json.dumps(p["items"])
for x in ("R4-02", "R4-05", "R5c-07", "R5c-18", "R6-22"):
    assert "'You press Merge'" in I[x]["method"] and ("set before R4-01" in I[x]["method"] or "since R4-01" in I[x]["method"]), x
assert "Turn 'Merge automatically after review' off" not in I["R5c-18"]["method"]
assert "Never a pull request of the sandbox lab" in I["R5c-07"]["method"]
m703 = I["R7-03"]["method"]
assert "Leave the sandbox lab's task pull requests (R4-01, R4-02's Q2-yes route, R4-03, R4-05)" in m703
assert "its one status issue (R6-20)" in m703 and "the sandbox lab's pull requests open and unmerged" in I["R7-03"]["bar"]
assert "set back to 'You press Merge' before R4-01 step 1" in I["R1-15"]["method"]
assert "sandbox lab's task pull requests" in Q["Q2"]["question"] and "R6-20 makes one status issue" in Q["Q2"]["question"]
assert Q2_OWNER in PQ["Q2"]["default"] and PQ["Q2"]["default"].endswith("Nothing a fault writes there is undone without "
                                                                         "your yes.")
# items after R4-01 that switch automatic merging on would have to say so and switch it back: none does
for x in ORDER[ORDER.index("R4"):]:
    for iid in RUNS[x]["item_ids"]:
        if iid == "R4-01":
            continue
        assert "Merge automatically after review' on" not in I[iid]["method"] or "had turned" in I[iid]["method"], iid
# F3: R5c-22
n = I["R5c-22"]
assert "with two skills" not in n["method"] and "with one skill in the folder's own .claude/skills" in n["method"]
assert n["method"].index("notes-style ('Notes are short") < n["method"].index("U-099 steps 5-7")
assert "goes in next to it only at step 13" in n["method"] and "put notes-style into the folder's" in n["method"]
assert "(step 5's paid run)" in n["method"] and "Switch release-notes On again" in n["method"]
assert "after the first task press 'Stop after this task'" not in n["method"]
assert "once the first task the card gave notes-style has started, press 'Stop after this task'" in n["method"]
assert "is let finish" in n["method"] and "whichever task runs first" in n["bar"]
assert n["cost_basis"].startswith("USD 0.15 (0.1-0.25): six or seven short paid runs") and \
    "one coder run (step 5)" in n["cost_basis"]
CB = {"one": (1, 1), "two": (2, 2), "one or two": (1, 2)}
listed = re.findall(r"\b(one or two|one|two) (?:coder runs?|plans?|task runs?|added writer task)\b", n["cost_basis"])
assert (sum(CB[w][0] for w in listed), sum(CB[w][1] for w in listed)) == (6, 7), listed
mm = re.search(r"6\.5 x ([\d.]+) = ([\d.]+); 6 x ([\d.]+) = ([\d.]+) to 7 x ([\d.]+) = ([\d.]+)\)", n["cost_basis"])
assert mm, "R5c-22's cost arithmetic"
avg, mid, lo, lo_t, hi, hi_t = (Decimal(x) for x in mm.groups())
assert half_up(Decimal("6.5") * avg) == float(mid) == n["cost_usd"]
assert half_up(6 * lo) == float(lo_t) and half_up(7 * hi) == float(hi_t)
assert "%g-%g" % (float(lo_t), float(hi_t)) == n["cost_range"] == "0.1-0.25"
assert I["R5c-07"]["cost_basis"].startswith("USD 0.2 (0.1-0.3)") and (I["R5c-07"]["cost_usd"], I["R5c-07"]["cost_range"]) == (0.2, "0.1-0.3")
assert "test token" in n["method"] and "no fetch" in n["method"] and "steps 13-18" in n["method"]
# fix10 E4-E12 still hold
assert RUNS["R6"]["stops"][1].count("USD 10") == 3 and "never dropped silently" in RUNS["R6"]["stops"][1]
assert "drop R6-22 first" not in json.dumps(p["runs"])
assert "cut order rank 7" in Q["Q4"]["why"] and "R6-W17" in Q["Q4"]["why"]
assert "Last on Windows" not in I["R6-W14"]["method"] and "do this last" not in I["R6-W14"]["unsure"]
assert RUNS["R6"]["item_ids"].index("R6-W14") == 18  # not reordered
assert I["R7-03"]["platform"] == "linux, windows" and \
    (WIN["R7-03"]["A"], WIN["R7-03"]["C"], WIN["R7-03"]["B"]) == ("yes", "yes", "excluded (hard rules)")
assert "exactly" not in p["coverage"]["category_legend"]["cuttable only (first cut at rank N)"]
assert "pretend" not in RUNS["R0"]["plain"] and "the free stand-in model" in RUNS["R0"]["plain"]
assert "bench" not in RUNS["R5a"]["name"] + RUNS["R5b"]["name"]
IF_NO = ("If no: the second case still runs, and I record whether the reviewer takes the skill as guidance only; it is "
         "not judged pass or fail.")
assert Q["Q11"]["default"].endswith(IF_NO)
assert RUNS["R0"]["name"] == "Readiness (about one cent of model money)"
assert p["overview"]["money"] == MONEY and RUNS["R5c"]["hours"] == 5.0
assert RECORDS in p["overview"]["money"] and "ledger" not in p["overview"]["money"] and "bench" not in p["overview"]["money"]
assert list(p["verification"].keys())[-3:] == ["v4_fix9", "v4_fix10", "v4_fix11"]
# F4 in the plan's own texts the page or plan.v4.md show
assert "Anthropic key" not in json.dumps(live) and "own safe" not in json.dumps(live)
assert "Claude key" not in json.dumps(live)

# ---------- owner files ----------
SH = "a test copy of the app with sample history"
GH = "a test copy of the app with a stand-in for GitHub"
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
# F4 in the owner files
assert "the two test copies of the app" in pr["calendar"] and "the re-checks and" not in pr["calendar"]
assert "the calibration inside the app" in PF["R0-15"]["before"]
assert "Windows Credential Manager" in pr["plain"]["R6"]
assert r47["feature"].endswith(SPEC_WORDS) and "deployment specialist" in L["R5c-04"]["how"]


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
             "folder tricks", "two skills of its own", "new runs list no skill", "(no model money)",
             # check 11 (F4)
             "ledger", "Anthropic key", "Claude key", "own safe", "planner calibration", "the re-checks and",
             "ops and deploy", "operations", "writer and marketing", "science evaluator"]
BANNED_CS = ["If money allows,", "Optional, only if", "On your PC, last,"]
app_label = 0
spec = 0
for path, s in owner_text:
    assert not OWN_ID_RE.search(s), (path, s[:120])
    for bad in BANNED_CI:
        assert bad.lower() not in s.lower(), (bad, path)
    for bad in BANNED_CS:
        assert bad not in s, (bad, path)
    assert not re.search(r"(?<!Windows )Credential Manager", s), (path, s[:120])
    app_label += s.count("'Monthly critic calibration'")
    spec += s.count("deployment specialist")
    assert "critic" not in s.lower().replace("'monthly critic calibration'", ""), (path, s[:120])
assert app_label == 1 and spec == 2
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
if os.environ.get("FIX11_LOG"):
    for a in applied:
        print(a["where"], "|", a["what"][:220])
