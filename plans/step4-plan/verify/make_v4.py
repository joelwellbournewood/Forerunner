#!/usr/bin/env python3
"""Build plan.v4.json from plan.v3.json.

Applies the completeness critic's 'missing' and 'wrong' lists (journal wf_83645ba6-7c8, last line) and the
session lead's decisions 1-10, each checked against the code at a08c9618. Every change is recorded in
verification.v4.applied. Totals and run figures are recomputed from the items with the merge_v3.py formulas.
Run: python3 verify/make_v4.py (from the step4-plan folder).
"""
import copy
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "plan.v3.json")
DST = os.path.join(ROOT, "plan.v4.json")

v3 = json.load(open(SRC))
p = copy.deepcopy(v3)
I = {i["id"]: i for i in p["items"]}
RUNS = {r["id"]: r for r in p["runs"]}
APPLIED = []


def log(item, field, change, why, source):
    APPLIED.append({"item": item, "field": field, "change": change, "why": why, "source": source})


def rep(obj, key, old, new, count=1):
    s = obj[key]
    n = s.count(old)
    assert n == count, (key, old[:80], n)
    obj[key] = s.replace(old, new)


def irep(iid, field, old, new, count=1):
    rep(I[iid], field, old, new, count)


def item_template(**kw):
    base = {
        "id": None, "run": None, "area": "", "feature": "", "why_at_risk": "", "method": "", "bar": "",
        "evidence": "", "cost_usd": 0, "cost_range": "0-0", "cost_basis": "", "platform": "linux",
        "status": "firm", "covers": [], "from": [], "sources": [], "never_cut": False, "optional": False,
        "cut_rank": None, "unsure": "", "conditional": "", "never_cut_reason": "",
    }
    base.update(kw)
    return base


def insert_after(after_id, new_item):
    idx = next(k for k, it in enumerate(p["items"]) if it["id"] == after_id)
    p["items"].insert(idx + 1, new_item)
    I[new_item["id"]] = new_item


def insert_before(before_id, new_item):
    idx = next(k for k, it in enumerate(p["items"]) if it["id"] == before_id)
    p["items"].insert(idx, new_item)
    I[new_item["id"]] = new_item


CRITIC = "completeness critic (journal wf_83645ba6-7c8)"
LEAD = "session lead's decisions"

# ====================================================================== meta
p["plan_version"] = "v4"
p["documents_note"] = (
    "plan.v4.md is generated from this file by gen_v4_md.py and is the page to read. plan.md and plan.v1.md are "
    "older drafts (plan.md still says USD 45.40 planned) and are superseded; plan.v3.md was never written.")
p["questions_note"] = (
    "The question texts in this file are the only wording. The reworded questions in corrections.md are superseded.")
p["desktop_run_note"] = (
    "50646573290 is the Desktop app run of a08c9618 (verified 20 Dec with gh api REST: conclusion success, head_sha "
    "a08c96180b6100f772b38f79de745bc7de1b0ddf, created 2026-12-20T15:53:03Z; CI run 50646573095 the same). R0 "
    "installs it. R0-17 installs the Desktop app run of the fix commit; Windows installs that same run, 'the Desktop "
    "app run of the commit Linux tested', read from ids.json, never a hard-coded id.")
log("PLAN", "documents_note, questions_note, desktop_run_note",
    "added: plan.v4.md is the generated page; plan.md and plan.v1.md superseded; one wording per question; the "
    "Desktop run of 20 Dec is R0's install only",
    "plan.v3.md did not exist and plan.md was stale; the corrections.md question wording differed from the JSON; "
    "R6 hard-coded run 50646573290", CRITIC + " missing[0], wrong[5], wrong[8]")
log("PLAN", "desktop_run / ci_run",
    "verified with gh api REST (read only): runs 50646573290 (Desktop app) and 50646573095 (CI) both conclusion "
    "success at head_sha a08c96180b6100f772b38f79de745bc7de1b0ddf, created 2026-12-20T15:53:03Z",
    "the critic had not checked the run ids", CRITIC + " wrong[8]")

# ====================================================================== new R0 fix items
R0_15 = item_template(
    id="R0-15", run="R0",
    area="A fix before step 4: the test token stays on forerunner-sandbox",
    feature="A project linked to a local folder never sends its path to GitHub as owner/name (repoRefOf), proven red first",
    why_at_risk=(
        "packages/runtime/src/session/intake.ts:792-808 (repoRefOf) has no isAbsolute check. A linked folder's "
        "repos[0] is its absolute path (person-questions.ts:551-556 recordPlaceOf; executor.ts:692-696), so "
        "'/home/frp/fr4-work/watch-check' becomes {owner:'fr4-work', name:'watch-check'}; 'C:/Users/me/x' is misread "
        "the same way (a backslash path gives null). withPlannedFileWaits then calls this.deps.gitHost.getFile(repo, "
        "path) (intake.ts:1304-1310); the docs retry (:1385), docsTarget (:2006, :2024), recordDocsOutcome (:3275), "
        "writeDocs -> writeDocsAsPullRequest on Approve of a first plan (:3308-3316) and the rebuild (:3662) use the "
        "same pair. With a token in the vault the daemon builds GitHubHost with that token (compose.ts:3095-3114; "
        "without one, MemoryGitHost, which makes no network call). So on the token profile fr-4 every linked-folder "
        "project (R1-00, R2-04, R3b-01, R3b-04, R4-04, R5c's small local projects) would send token-bearing "
        "requests to api.github.com/repos/fr4-work/<name>. The hard rule allows the test token only on "
        "forerunner-sandbox. compose.ts:3457 and loop/docs.ts:628 already check isAbsolute for the same field."),
    method=(
        "Normal development work under AGENTS.md on the session's work branch (the session lead's decision 1; no "
        "owner question). (1) Red first, offline, no model call: (a) a unit test that repoRefOf returns null for an "
        "absolute posix path ('/home/frp/fr4-work/x', '/home/frp/x'), a Windows path with forward slashes "
        "('C:/Users/me/x') and with backslashes, and still returns {owner, name} for 'owner/name', the https form "
        "and the git@ form; (b) a boundary test through the intake with a recording git host (MemoryGitHost "
        "wrapped by a spy that records every call) on a project linked to a local folder: the plan card is drafted "
        "with no gitHost.getFile call, and Approve of the first plan opens no docs pull request and makes no branch "
        "on the git host. Both fail at a08c9618. (2) Fix: repoRefOf returns null for an absolute path (isAbsolute "
        "plus the Windows drive form, as compose.ts:3457 and loop/docs.ts:628 do), and each caller (:1304, :1385, "
        ":2006, :2024, :3275, :3313, :3662) handles null the way it handles a project with no repository (no "
        "GitHub call). The review also searches every other reader of repos[0]. (3) Docs: the runtime maintainer "
        "doc, CHANGELOG, and an UPDATE-LOG entry with 'Check in the app' steps. (4) An independent review (a "
        "separate agent reads the diff and the tests), then every suite: pnpm check, pnpm test:integration, pnpm "
        "test:e2e and the UI suite. (5) Joined in R0-17. Until the R0-17 build is installed, no project linked to "
        "a local folder is made on a profile that holds the test token."),
    bar=(
        "Both new tests fail at a08c9618 for the stated reason (the unit call returns {owner:'fr4-work', "
        "name:'x'}; the spy records a getFile call on fr4-work/<name>) and pass after the fix; every suite is "
        "green; the reviewer finds no reader left that turns an absolute path into owner/name. On the installed "
        "R0-17 build, the first linked-folder project on fr-4 (R1-00) shows 0 requests to "
        "api.github.com/repos/fr4-work/ in the driver's request log and the proxy log."),
    evidence="Red and green test output with commit ids, the review notes, suite output, logs/gh-requests-*.log of R1-00.",
    cost_basis="no model call (development work; its hours are in pre_step4_fixes)",
    platform="linux, windows",
    from_=None,
    sources=["packages/runtime/src/session/intake.ts:792-808,1304-1310,1385,2006,2024,3275,3308-3316,3662",
             "packages/runtime/src/session/person-questions.ts:551-556",
             "packages/runtime/src/session/executor.ts:692-696",
             "packages/runtime/src/daemon/compose.ts:3095-3114,3457",
             "packages/runtime/src/loop/docs.ts:628"],
    never_cut=True,
    unsure="Whether another path (the take-over or the status update) also reads repos[0] as owner/name; the review searches every reader.",
    never_cut_reason=("hard-rule guard (the test token only on forerunner-sandbox) and the gate of every "
                      "linked-folder project on the token profile: R1-00, R2-04, R3b-01, R3b-04, R4-04, R5c"),
)
R0_15.pop("from_")
R0_15["from"] = ["v4: critic wrong[0]", "decision 1"]
R0_15["fix_hours"] = 4.0
R0_15["gates"] = ["R1-00", "R2-04", "R3b-01", "R3b-04", "R4-04", "R5c (small local projects)"]

R0_16 = item_template(
    id="R0-16", run="R0",
    area="A fix before step 4: the 80% line tells the truth",
    feature="At 80% of the monthly cap or a project budget no new task starts (or the words change), proven red first on the real daemon",
    why_at_risk=(
        "packages/runtime/src/agent/loop.ts:865-870 logs 'budget at 80% or reserve reached: finish the current "
        "task, start nothing new' and sets finishCurrent (:564, :866, :885, returned at :1354), which nothing "
        "reads. enforcement/hooks.ts:174-205 folds the outer caps' finish_current into the decision but sets no "
        "noNewWork; enforcement/budget.ts:461-473 (precheckCaps) sets _noNewWork only for the session budget; "
        "session/runner.ts:2934-2938 (takesNothingNew) reads only liveHandle.closing, budget.noNewWork, abort and "
        "paused. So at 80% of the monthly cap or a project budget the person reads 'start nothing new' while new "
        "tasks start. docs/requirements.md:155 (I.5, done) promises 'At 80% of a cap: finish the current task, no "
        "new work'; packages/billing/src/caps.ts:1-14 documents the same rule. It misleads (the 9 Dec rule), and "
        "R2-04, R2-05, R2-06 and R6-W16b meet it."),
    method=(
        "Normal development work under AGENTS.md (the session lead's decision 2). (1) Red first: a real-daemon test "
        "(as apps/ui/test/real-daemon-*.test.ts; docs/maintainers/testing.md) with two ready tasks on the fake "
        "provider: (a) a project budget whose 80% line is passed during task 1; (b) the monthly cap whose 80% "
        "line is passed during task 1. Today task 2 starts after the log says 'start nothing new' (red). (2) "
        "Decide, and write the choice into an ADR amendment and the user guide: (i) the default, as I.5 says: at "
        "the 80% line of the monthly cap or a project budget the current task finishes and no new task starts "
        "(the outer finish_current sets the same no-new-work state the session budget sets, and takesNothingNew "
        "reads it), and the session result and the task rows say why; or (ii) only if (i) breaks a documented "
        "rule found while doing it: the log line and the docs say what the app does. (3) Siblings: the other "
        "readers of finish_current (result.ts:505, stop-words.ts:146, task-display.ts:717) and the raise-wake rule "
        "(compose.ts:5539-5544) agree with the choice; the task-budget and session-budget paths are unchanged. "
        "(4) An independent review; every suite (pnpm check, test:integration, test:e2e, the UI suite). (5) Joined "
        "in R0-17. The bars of R2-04, R2-05, R2-06 and R6-W16b are then written into bars.json from the fixed "
        "words, before their first paid call."),
    bar=(
        "The two real-daemon cases fail at a08c9618 (task 2 starts after the 80% line) and pass after the fix "
        "with the chosen behaviour: under (i) task 2 does not start, the current task finishes, and the session "
        "result and task 2's row give the 80% reason in words a person reads; under (ii) no log line or screen "
        "says 'start nothing new' while a new task starts. requirements.md I.5, the user guide and the ADR "
        "amendment say what the tests show. Every suite is green; the reviewer agrees."),
    evidence="Red and green test output with commit ids, the ADR amendment and user-guide diff, the review notes, suite output.",
    cost_basis="no model call (development work; its hours are in pre_step4_fixes)",
    platform="linux, windows",
    sources=["packages/runtime/src/agent/loop.ts:564,865-870,885,1354",
             "packages/runtime/src/enforcement/hooks.ts:174-205",
             "packages/runtime/src/enforcement/budget.ts:461-473",
             "packages/runtime/src/session/runner.ts:2934-2938",
             "packages/billing/src/caps.ts:1-14,72",
             "docs/requirements.md:155 (I.5)",
             "packages/runtime/src/session/result.ts:505", "packages/runtime/src/session/stop-words.ts:146",
             "packages/runtime/src/daemon/task-display.ts:717", "docs/maintainers/testing.md (real-daemon tests)"],
    never_cut=True,
    unsure=(
        "Under (i), a run that starts with the month already past its 80% line may refuse its first task. Then "
        "R2-05 and R2-06 run on the fresh profile /home/frp/fr-4b in an app-made project with the cap set to CHF "
        "0.30 (its 80% line, CHF 0.24, is not passed at Start), and R6-W16b runs as the first paid item on the "
        "PC's fresh test profile (see those items). The fix decides; the runner reads the fixed code before R2."),
    never_cut_reason=("a fix of a fault that misleads (I.5), before the never-cut money stops R2-05 and R6-W16 "
                      "and the bars of R2-04, R2-06 and R6-W16b"),
)
R0_16["from"] = ["v4: product finding (80% line)", "decision 2"]
R0_16["fix_hours"] = 6.0
R0_16["gates"] = ["R2-04", "R2-05", "R2-06", "R6-W16b"]

R0_17 = item_template(
    id="R0-17", run="R0",
    area="Fixes before step 4: one build",
    feature="The fixes are joined, every suite passes, CI and the Desktop app run are green, and that build is installed on Linux; Windows installs the same run",
    why_at_risk=(
        "R0-15 and R0-16 change the app. R1-00, R2, R3b, R4, R5c and R6 meet them and must run on a build that "
        "has them, and R0-01's identity check must hold for the new commit. Desktop app run 50646573290 is the "
        "build of a08c9618, without the fixes."),
    method=(
        "(1) Join R0-10, R0-15 and R0-16 on the session's work branch (signed commits with the attribution "
        "lines); resolve conflicts. (2) Every suite on the joined tree: pnpm check, pnpm test:integration, pnpm "
        "test:e2e and the UI suite (apps/ui); cargo fmt, clippy and test only if apps/desktop changed. (3) Push the "
        "work branch (the only GitHub write besides the app's own work on forerunner-sandbox); wait for CI and the "
        "Desktop app workflow on that commit; read both with gh api REST: conclusion success and head_sha equal to "
        "the commit. (4) When no session is running on fr-4 (after R1's lines on a08c9618), quit the app from the "
        "tray, download desktop-ubuntu-22.04 of that Desktop app run into a new empty folder, record sha256, and "
        "install it as R0-01 does; repeat R0-01's identity check against the new commit; write the commit, the "
        "Desktop app run id and the sha256 of desktop-ubuntu-22.04 and desktop-windows-latest into ids.json. (5) "
        "Windows (R6) installs desktop-windows-latest of the same run: 'the Desktop app run of the commit Linux "
        "tested', read from ids.json. (6) Re-read Settings -> Sandbox (Docker) (R0-07) on the new install. If a "
        "suite or CI fails: fix it with a failing test first; the runs that meet the fixes wait, while R0, R3a and "
        "R1's lines 1-28 go on with a08c9618. R1's lines run on a08c9618 are not repeated: R0-15 and R0-16 touch "
        "only linked-folder GitHub lookups and the 80% line, which those lines do not meet (a repository project; "
        "fr-4's month stays under CHF 32)."),
    bar=(
        "The joined commit has CI and Desktop app runs with conclusion success and head_sha equal to it; every "
        "listed suite passes locally; the installed runtime reports that commit (R0-01's identity check); "
        "ids.json names the commit, the Desktop app run id and both sha256 values; fr-4's projects and ledger rows "
        "are unchanged by the reinstall; Settings -> Sandbox (Docker) reads Ready."),
    evidence="Suite output, gh api run records, ids.json, the identity check output, a Projects screenshot before and after.",
    cost_basis="no model call (its hours are in pre_step4_fixes)",
    platform="linux, windows",
    sources=["docs/maintainers/validation.md", "AGENTS.md (Validation)", ".github/workflows/desktop.yml",
             "map-driver.json L-01, L-02"],
    never_cut=True,
    unsure="How long CI and the Desktop app workflow take on the fix commit (the 20 Dec runs were green at 15:53 UTC); the calendar allows the afternoon of 22 Dec.",
    never_cut_reason="joins the fixes; prerequisite (cost 0) of every run that meets them",
)
R0_17["from"] = ["v4: critic wrong[5]", "decision 4"]
R0_17["fix_hours"] = 2.5
R0_17["gates"] = ["R1-00", "R2", "R3b", "R4", "R5c", "R6"]

insert_after("R0-14", R0_15)
insert_after("R0-15", R0_16)
insert_after("R0-16", R0_17)
RUNS["R0"]["item_ids"] += ["R0-15", "R0-16", "R0-17"]
log("R0-15", "new item",
    "fix and prove repoRefOf red first (unit call on absolute posix and Windows paths; a linked-folder plan card "
    "makes no gitHost.getFile call; Approve opens no docs pull request); gates R1-00, R2-04, R3b-01, R3b-04, R4-04 "
    "and R5c's local projects; about 4 h",
    "hard rule: on a token profile a linked-folder project sends token-bearing requests to "
    "api.github.com/repos/fr4-work/<name> (intake.ts:792-808, :1304-1310; compose.ts:3095-3114)",
    CRITIC + " wrong[0]; " + LEAD + " 1")
log("R0-16", "new item",
    "fix the 80% line red first with a real-daemon test at project and month level; default (i) no new task "
    "starts (I.5), (ii) the words change only if (i) breaks a documented rule; ADR amendment, user guide; about 6 h",
    "loop.ts:865-870 says 'start nothing new', runner.ts:2934-2938 never reads it; requirements.md:155 I.5 promises it",
    LEAD + " 2")
log("R0-17", "new item",
    "join the fixes, every suite, push the work branch, CI and Desktop app run, install desktop-ubuntu-22.04 of "
    "that run over fr-4, identity check, ids.json; Windows installs the same run; about 2.5 h",
    "a fix needs a new commit, CI, a new Desktop build and a reinstall before the runs that meet it",
    CRITIC + " wrong[5]; " + LEAD + " 4")

# ---------------------------------------------------------------------- R0-10 becomes a fix before step 4
r010 = I["R0-10"]
r010["area"] = "A fix before step 4: the calibration harness (no model call)"
old_para = re.search(r"A test-only change, done as AGENTS\.md says:.*?that commit's Desktop app run\.", r010["method"], re.S)
assert old_para
r010["method"] = r010["method"].replace(old_para.group(0), (
    "A fix before step 4 (pre_step4_fixes; the session lead's decision 3: normal development work under "
    "AGENTS.md, no owner question). Red first: a new offline unit test tests/live/test/calibration-sets.test.ts "
    "asserts that the calibration sets live-3 uses hold 20 coder tasks and 40 tasks in all, no task tagged "
    "helper, and the golden ids coder-001..coder-020; it fails at a08c9618 (32 and 64). It runs in `pnpm "
    "--filter @forerunner/live test` with no key and no model call (tests/live is not in the root unit project, "
    "vitest.config.ts:27-34, so pnpm check does not run it). Then a small helper in tests/live/src (for example "
    "calibrationSets(), filtering helper cases as packages/runtime/src/jobs/calibration.ts:379-383 does) that "
    "live-3 uses at both loads, so the live test and the offline test read one list. Then an independent review, "
    "pnpm check and the offline harness, and a commit on the work branch. R3a starts from that commit; tests/live "
    "is not part of the installed app, so R0-10 needs no new build. The product fixes R0-15 and R0-16 follow the "
    "same rule and are joined in R0-17."))
rep(r010, "bar", "The offline harness suite passes (as on 2026-10-25: 5 files passed, 4 skipped). live-3 loads 20 coder tasks and 40 tasks.", (
    "Red first: tests/live/test/calibration-sets.test.ts fails at a08c9618 (32 coder tasks, 64 in all, helper "
    "cases present) and passes after the fix (20 coder tasks, 40 in all, 0 tagged helper, golden ids "
    "coder-001..coder-020), offline with no key. The offline harness suite passes (as on 2026-10-25: 5 files "
    "passed, 4 skipped, plus the new file). live-3 reads its tasks through the same helper (checked in the diff)."))
r010["unsure"] = "Whether live-8 and live-9 fit in the 2 hours; live-9 is not required (R3a-06's fallback needs no harness)."
r010["platform"] = "linux, windows"
r010["fix_hours"] = 2.0
r010["gates"] = ["R3a-01", "R3a-02", "R3a-03", "R3a-06 (live-9 route)"]
log("R0-10", "area, method, bar, unsure, platform",
    "made a fix before step 4 with a zero-cost offline unit assertion (tests/live/test/calibration-sets.test.ts, "
    "red first at 32/64); a shared helper used by live-3; the permission unsure removed (normal development work, "
    "no owner question); 'only code change ... Q14' sentence replaced",
    "live-3's 20/40 check runs only with FORERUNNER_LIVE and dry-run.ts does not run calibrate, so the bar could "
    "not be checked offline; the unsure had no owner question",
    CRITIC + " missing[4], missing[5]; " + LEAD + " 3")

# ---------------------------------------------------------------------- R0-04 part (a)
r004 = I["R0-04"]
rep(r004, "method",
    "(a) make one linked-local-folder project and check that its plan's X-6 file check and docs target do not use GitHub (intake.ts:792-808 repoRefOf, :1304, :2006); ",
    "(a) dropped in v4: the repoRefOf misread cannot be seen here, because a profile without the test token uses "
    "MemoryGitHost, which makes no network call (compose.ts:3095-3114); R0-15 proves it red first with a unit "
    "call and a recording git host instead; ")
r004["never_cut_reason"] = (
    "prerequisite (cost 0): part (b) is the first route tried for putting files into app-made projects (R3b-00, "
    "R3b-05, R3b-06, and R4-02 when Q2 is no; R3b-08 is the paid fallback), and part (c) walks R1-04's skills route")
r004["unsure"] = r004["unsure"] + (
    " Part (b) may find no way to put files into an app-made project without a push; then R3b-08 is used.")
log("R0-04", "method (a), never_cut_reason, unsure",
    "part (a) replaced by R0-15's unit call and recording git host; reason no longer feeds Q14",
    "the rehearsal profile has no token, so compose.ts:3095-3114 uses MemoryGitHost and no request can be seen",
    CRITIC + " wrong[1]; " + LEAD + " 1")

# ---------------------------------------------------------------------- R0 run
r0 = RUNS["R0"]
r0["plain"] = r0["plain"] + (
    " Three fixes are made red first before the runs that meet them: the calibration harness (R0-10, first, on "
    "21 Dec), repoRefOf (R0-15) and the 80% line (R0-16); R0-17 joins them into one build that Linux installs and "
    "Windows installs from the same Desktop app run. Their hours are counted apart (pre_step4_fixes).")
r0["stops"].append(
    "A fix's suite, CI or Desktop app run fails (R0-17): the runs that meet the fixes wait (R1-00, R2, R3b, R4, R5c, "
    "R6); R0, R3a and R1's lines 1-28 go on with a08c9618; no linked-folder project is made on a profile with the "
    "test token before the R0-17 build is installed.")
log("R0", "plain, stops", "fixes R0-10, R0-15, R0-16, R0-17 described; a stop for a failing fix build",
    "decision 4: fixes before the runs that meet them; R0, R3a and independent R1 lines start on a08c9618", LEAD + " 4")

# ====================================================================== R1
r100 = I["R1-00"]
rep(r100, "method", "Run first in R1, before line 1.",
    "Runs after R0-17 (the fix build), as the first item of 23 Dec and before R2: the project is linked to a local "
    "folder on the token profile, so it waits for R0-15. R0-15 and R0-16 do not touch the folder watch.")
rep(r100, "bar",
    "Only when steps 1 and 2 pass do the 'nothing was written' bars of R1-05, R3b-05 and R3b-06 count as evidence.",
    "This is the host route: a linked folder has host checks and no container (sandbox.md:299-300). The 'nothing "
    "was written' bars count only when steps 1 and 2 pass here and R3b-00 (the same planted fault on the container "
    "route) passes: R1-05 needs R1-00 and R3b-00; R3b-05, R3b-06 and R4-02 need R3b-00 and R1-00. Also: 0 requests "
    "to api.github.com/repos/fr4-work/ in the driver's request log and the proxy log (R0-15).")
r100["sources"] = r100["sources"] + ["docs/maintainers/sandbox.md:299-300"]
log("R1-00", "method, bar",
    "runs after R0-17 on 23 Dec; host route named; no-write bars need R1-00 (host) and R3b-00 (container); 0 "
    "requests to fr4-work", "linked folder on the token profile; the container route needs its own control",
    CRITIC + " missing[7], wrong[0]; " + LEAD + " 1, 6")

irep("R1-05", "bar", "(counts only after R1-00 passed)", "(counts only after R1-00 and R3b-00 passed)")
log("R1-05", "bar", "the no-write count needs R1-00 and R3b-00", "R1's Full reviews run in the container",
    CRITIC + " missing[7]")

r103 = I["R1-03"]
r103["method"] = r103["method"] + (
    " Also, at no cost, after the answer is written: open the project's Overview and read its Decisions list "
    "(docs/user-guide.md:372-374).")
r103["bar"] = r103["bar"] + " The Overview's Decisions list shows the opening-days decision (J.4)."
r103["covers"] = r103["covers"] + ["S4-83"]
r103["sources"] = r103["sources"] + ["docs/user-guide.md:372-374", "docs/requirements.md:166 (J.4)"]
log("R1-03", "method, bar, covers", "a zero-cost read of the Overview's Decisions list (J.4)",
    "the Decision log had no coverage row", CRITIC + " missing[2]")

r104 = I["R1-04"]
rep(r104, "method", "with Q2 yes committed to .claude/skills on the seed branch with the others;",
    "with Q2 yes committed to .claude/skills on forerunner-sandbox's main with the others (the app reads "
    "repository skills from the default branch only, packages/runtime/src/skills/repo.ts:31-36; listed in "
    "ids.json, undone by reverting commits in R7-03);")
r104["sources"] = r104["sources"] + ["packages/runtime/src/skills/repo.ts:31-36"]
log("R1-04", "method", "seed branch -> main (with Q2 yes); the item no longer says both 'default branch' and 'seed branch'",
    "skills are read from the default branch only (skills/repo.ts:31-36); a side branch is never seen",
    CRITIC + " wrong[2]; " + LEAD + " 5")

r1 = RUNS["R1"]
rep(r1, "setup",
    "First, R1-00 on a separate local project 'watch-check' (the planted control for the folder watch), then line 1.",
    "Lines 1-28 start on a08c9618 on 22 Dec (a repository project; fr-4's month stays under its 80% line, so "
    "neither fix is met). R1-00, the planted control on a separate project linked to a local folder "
    "('watch-check'), runs after R0-17 on the fix build as the first item of 23 Dec. With Q2 no, the skills come "
    "from a local folder. Whatever Q2 says, the app's own work pushes task branches, opens pull requests and "
    "merges into forerunner-sandbox's main, as step P did (#65-#74).")
r1["stops"][1] = (
    "R1-00 (host route) or R3b-00 (container route) fails: the absence bars that need it (R1-05; R3b-05, R3b-06, "
    "R4-02) are recorded as not judged, and the failure is a hand-over finding (it misleads).")
assert r1["stops"][2] == "Any write to a repository other than forerunner-sandbox, or any settings call: stop everything."
r1["stops"][2] = ("Any request with the test token to a repository other than forerunner-sandbox (driver request "
                  "log, proxy log), any write to another repository, or any settings call: stop everything (hard rule).")
log("R1", "setup, stops",
    "lines 1-28 on a08c9618, R1-00 after R0-17; the app's own pushes and merges stated; stops name R3b-00 and "
    "any token request to another repository",
    "decision 4 (independent R1 lines start on a08c9618); critic wrong[0], wrong[2]", CRITIC + "; " + LEAD + " 4, 5")

# ====================================================================== Q2 related (R0-12, R7-03, R6-W05, R6-W14, R4-02)
r012 = I["R0-12"]
rep(r012, "method",
    "If Q2 is yes (default now no; step P did not push): setup commits through the contents API on a seed branch step4-seed-<date>, never on main, each listed with its commit id in ids.json:",
    "If Q2 is yes (default no; step P's driver pushed no set-up files, while its app work opened pull requests "
    "#65-#74): setup commits through the contents API on forerunner-sandbox's main, because the app reads "
    "repository skills and starts task branches from the default branch only (packages/runtime/src/skills/"
    "repo.ts:31-36), each listed with its commit id in ids.json:")
rep(r012, "method", "Each is removed in R7-03.",
    "Each is undone in R7-03 by a reverting commit on main, never a force-push or a history rewrite. Whatever the "
    "answer to Q2, R1's own work (the app's normal work) pushes task branches, opens pull requests and merges them "
    "into main, as step P did, and R7-03 leaves them.")
log("R0-12", "method", "seed branch -> main with reverting commits; the app's own pushes and merges stated",
    "a seed branch is never seen by the app (skills/repo.ts:31-36)", CRITIC + " wrong[2]; " + LEAD + " 5")

r703 = I["R7-03"]
rep(r703, "method",
    "5. forerunner-sandbox: remove each setup file of R0-12, R1 line 25 (docs/runbook.md) and W-14 with a new commit that deletes it through the contents API, on the same branch (a seed branch when Q2 is yes); never force-push or rewrite history; delete only the seed branches made in step 4; leave the app's own branches and pull requests (L-07).",
    "5. forerunner-sandbox, only if Q2 was yes: undo each setup commit of R0-12, R1 line 25 (docs/runbook.md), "
    "R6-W05 and R6-W14 on main with a reverting commit through the contents API (each listed in ids.json); never "
    "force-push or rewrite history; make or delete no branch of the runner's own. Whatever Q2 said, leave the "
    "app's own task branches, pull requests and merges into main (R1's normal work, as step P's #65-#74) as they "
    "are (L-07).")
rep(r703, "bar", "Every setup file is removed by a deleting commit, with no force-push.",
    "Every setup commit (Q2 yes only) is undone by a reverting commit on main, with no force-push; the app's own "
    "branches, pull requests and merges are left.")
log("R7-03", "method step 5, bar", "reverting commits on main; no seed branch; the app's own work is left",
    "decision 5", LEAD + " 5")

r6w05 = I["R6-W05"]
rep(r6w05, "method",
    "(2) On a throw-away branch in forerunner-sandbox, add one file at a path of about 200 characters (nested folders). This is a GitHub write, made during step 4 and removed at the end. (3) In Forerunner, start a task on that project and branch and see whether the copy is made.",
    "(2) Only with Q2 yes: add one file at a path of about 200 characters (nested folders) on forerunner-sandbox's "
    "main (a setup commit listed in ids.json), and undo it by a reverting commit right after the check. With Q2 "
    "no the item is not tried. (3) In Forerunner, start a task on that project and see whether the copy is made.")
rep(r6w05, "unsure", "The owner must agree to the GitHub write on forerunner-sandbox.",
    "The GitHub write needs Q2 yes.")
log("R6-W05", "method, unsure", "the long-path file goes on main with Q2 yes (reverted right after), not a throw-away branch",
    "the app starts task copies from the default branch; decision 5", CRITIC + " wrong[2]; " + LEAD + " 5")

r6w14 = I["R6-W14"]
rep(r6w14, "method", "needs Q2 (setup commit) and is undone right after.",
    "needs Q2 yes (a setup commit on main, listed in ids.json) and is undone right after by a reverting commit.")
rep(r6w14, "bar", "forerunner-sandbox is back as it was.",
    "forerunner-sandbox is back as it was (reverting commits, no force-push).")
log("R6-W14", "method, bar", "setup commit on main with Q2 yes, undone by a reverting commit", "decision 5", LEAD + " 5")

# ====================================================================== R2: gate sentences and the 80% bars
r204 = I["R2-04"]
r204["method"] = ("Runs after R0-17 (the fix build): 'Swap flyer' is a project linked to a local folder on the "
                  "token profile (R0-15), and its project-budget part meets the 80% line (R0-16). " + r204["method"])
rep(r204, "bar",
    "(b) at the project's 80% line (CHF 0.24) the log carries 'budget at 80% or reserve reached: finish the current task, start nothing new', and new tasks may still start (known: loop.ts:865-870 only logs it, runner.ts:2934-2938 takesNothingNew does not read it); the stop at 100% pauses the run with the project words. The untrue log sentence is recorded as the product finding, not as a run failure. If that fault is fixed before R2 (Q14), bar (b) returns to: the current task finishes and no new task starts.",
    "(b) at the project's 80% line (CHF 0.24), after R0-16: under its route (i) the current task finishes, no new "
    "task starts, and the words say why; under route (ii) the words R0-16 chose, and no 'start nothing new' while "
    "a new task starts; the stop at 100% pauses the run with the project words. The words must match what the app "
    "does; a mismatch is a finding.")
log("R2-04", "method, bar",
    "gate sentence (R0-15, R0-16, after R0-17); bar (b) no longer accepts the untrue 80% line as 'expected'",
    "decisions 1 and 2; the 80% line is fixed first", LEAD + " 1, 2")

FR4B = ("After R0-16: if its route (i) refuses new work once the month is past its 80% line, Variant A cannot "
        "start on fr-4 with the cap lowered to spend plus CHF 0.30 (the month would already be past 80%). Then R2-05 "
        "and R2-06 run on the fresh profile /home/frp/fr-4b, in an app-made project 'swap-money' (no folder, no "
        "repository), with its cap set to CHF 0.30 (80% line CHF 0.24, not passed at Start) and raised at the end to "
        "CHF 40 less fr-4's month spend (ledger backstop 1). The runner reads the fixed code and writes the bars into "
        "bars.json after R0-17, before the first paid call.\n\n")
r205 = I["R2-05"]
r205["method"] = FR4B + r205["method"]
rep(r205, "bar",
    "Expected and not a finding against the run: the 80% log line 'budget at 80% or reserve reached: finish the current task, start nothing new' (loop.ts:865-870; caps.ts:72); that sentence is itself a product finding (it is only a log line for an outer cap).",
    "The 80% line (after R0-16): its words match what the app does (route (i): the current task finishes and no "
    "new task starts; route (ii): the words R0-16 chose); a 'start nothing new' line followed by a new task start "
    "is a failure.")
r206 = I["R2-06"]
r206["method"] = "As R2-05: after R0-16, on fr-4b if R2-05 moved there. " + r206["method"]
rep(r206, "bar",
    "Expected and not a finding: with the month near its cap, every session log carries 'budget at 80% or reserve reached: finish the current task, start nothing new' (packages/runtime/src/agent/loop.ts:865-870; caps.ts:72 FINISH_CURRENT_AT 0.8); 'every sentence in the method, word for word' does not count it against the run.",
    "After R0-16, with the month past its 80% line, the words match what the app does (route (i): no new task "
    "starts after the lowering; route (ii): the words R0-16 chose); 'start nothing new' followed by a new task "
    "start fails.")
log("R2-05, R2-06", "method, bar",
    "the 80% line is no longer 'expected and not a finding'; the words must match; conditional move to fr-4b if "
    "R0-16 route (i) refuses new work past the month's 80% line",
    "decision 2: the 80% line is fixed before R2", LEAD + " 2")

r2 = RUNS["R2"]
r2["setup"] = r2["setup"] + (
    " R2 runs on the fix build (R0-17). If R0-16's route (i) refuses new work past the month's 80% line, R2-05 and "
    "R2-06 run on /home/frp/fr-4b instead (see R2-05).")
log("R2", "setup", "runs on the fix build; conditional fr-4b", "decisions 2 and 4", LEAD + " 2, 4")

r6w16b = I["R6-W16b"]
rep(r6w16b, "bar",
    "Expected and not a finding: with the month near its cap, every session log carries 'budget at 80% or reserve reached: finish the current task, start nothing new' (packages/runtime/src/agent/loop.ts:865-870; caps.ts:72 FINISH_CURRENT_AT 0.8); 'every sentence in the method, word for word' does not count it against the run.",
    "The 80% line (the build has R0-16): its words match what the app does; 'start nothing new' followed by a new "
    "task start fails.")
r6w16b["method"] = (
    "After R0-16: if its route (i) refuses new work once the month is past its 80% line, the lowered cap (spend "
    "plus CHF 0.30) would already be past 80%; then R6-W16b runs as the first paid item on the PC's fresh test "
    "profile (month spend about CHF 0), with the cap set to CHF 0.30, before R6-W16, and the raise to CHF 12 "
    "confirms Variant C.\n\n" + r6w16b["method"])
log("R6-W16b", "method, bar", "80% words must match; conditional order on the PC after R0-16",
    "decision 2", LEAD + " 2")

# totals.risks
assert "Its 80% line (CHF 32) only logs for an outer cap (loop.ts:865-870), but the raise-wake test (compose.ts:5521-5545) and the in-app eval runner (eval-runner.ts:200-205) stop at it, and CHF 40 is a hard stop." in p["totals"]["risks"][0]
p["totals"]["risks"][0] = p["totals"]["risks"][0].replace(
    "Its 80% line (CHF 32) only logs for an outer cap (loop.ts:865-870), but the raise-wake test (compose.ts:5521-5545) and the in-app eval runner (eval-runner.ts:200-205) stop at it, and CHF 40 is a hard stop.",
    "After R0-16 its 80% line (CHF 32) stops new tasks (route (i), the default) or says truly what happens "
    "(route (ii)); the raise-wake test (compose.ts:5521-5545) and the in-app eval runner (eval-runner.ts:200-205) "
    "also stop at it, and CHF 40 is a hard stop. Under route (i), passing CHF 32 on fr-4 stops new tasks: raise "
    "first (R0-08, only within money the owner named) or move to fr-4b.")
log("PLAN", "totals.risks[0]", "the 80% line after R0-16: new tasks stop at CHF 32 on fr-4 (route (i))",
    "decision 2", LEAD + " 2")

# ====================================================================== R3b: gate, app-made route, R3b-00 and R3b-08
r301 = I["R3b-01"]
rep(r301, "method",
    "Before the first paid plan, walk one linked-folder project in the R0-04 rehearsal (no cost) to see whether repoRefOf misreads the folder path (intake.ts:792-808, :1304).",
    "Runs on the fix build (R0-17): 'links-page' is a project linked to a local folder on the token profile, so it "
    "waits for R0-15 (repoRefOf); the request and proxy logs show 0 requests to api.github.com/repos/fr4-work/.")
rep(r301, "unsure",
    " The linked-folder route has a possible misroute (repoRefOf reads an absolute path as owner/name, intake.ts:792-808): the R0-04 rehearsal walks it first.",
    "")
log("R3b-01", "method, unsure", "gate sentence (R0-15, after R0-17); rehearsal and repoRefOf unsure removed",
    "decision 1", LEAD + " 1")

r304 = I["R3b-04"]
r304["method"] = ("Runs on the fix build (R0-17): both projects are linked to local folders on the token profile "
                  "(R0-15). " + r304["method"])
r304["unsure"] = ("Before R0-15, repoRefOf read /home/frp/fr4-work/u110-a as a GitHub owner/name (intake.ts:792-808, "
                  "used at :1304), so the X-6 file check would have asked GitHub with the test token; R0-15 fixes "
                  "it first. The linked-folder plan route is also walked in R1-00 and R3b-01 before this item.")
log("R3b-04", "method, unsure", "gate sentence; rehearsal unsure replaced", "decision 1", LEAD + " 1")

PROUTE_OLD = ("Project route: an app-made project (New project with no folder linked; Forerunner commits in the "
              "project's folder) or a repository project, never a project linked to a local folder:")
PROUTE_NEW = ("Project route: an app-made project only (Home -> New project, no folder linked, no repository; "
              "Forerunner commits in the project's own folder). Not a repository project: forerunner-sandbox is held "
              "by R1's 'Book swap shelf' and one repository is one project. Never a project linked to a local folder:")
r305 = I["R3b-05"]
rep(r305, "method", PROUTE_OLD, PROUTE_NEW)
rep(r305, "method", "Its 'no write' bar counts only after R1-00 (the planted control) passed on this build.",
    "Its 'no write' bar counts only after R1-00 (host route) and R3b-00 (container route, the same app-made route "
    "as here) passed on this build.")
rep(r305, "method",
    "Use the installed app, no-push route. Make a local repository 'gen-site' with events.json (data),",
    "Use the installed app, no-push route. Make an app-made project 'gen-site' (Home -> New project, no folder "
    "linked, no repository) and put these files into it by R0-04(b)'s route, else by R3b-08 (a first coder task "
    "that writes them): events.json (data),")
rep(r305, "method", "Run it 3 times (3 fresh projects, or Redo) on Linux.",
    "Run it 3 times on Linux with Redo on the same task (if a Redo would start from the first run's accepted "
    "result, which already has the test, seed a fresh app-made project the same way for each later run).")
rep(r305, "unsure",
    "How to seed gen-site's files into an app-made project without a push (Q2 no) is not walked: try it in the R0-04 rehearsal; if it cannot be done, the item needs Q2 yes (a seed branch).",
    "How to put gen-site's files into an app-made project without a push is not walked: R0-04(b) tries it at no "
    "cost; if it cannot be done, R3b-08 (a first coder task that writes the given files, Light review) is the "
    "fallback, whatever Q2 says.")
log("R3b-05", "method, unsure",
    "source steps reworded to the app-made route ('Make an app-made project gen-site ... by R0-04(b)'s route, else "
    "R3b-08'); Redo instead of three fresh projects; gate R1-00 + R3b-00; 'needs Q2 yes (a seed branch)' removed",
    "the steps still said 'Make a local repository'; seeding had no fallback; the container route had no control",
    CRITIC + " missing[6], missing[7], wrong[3]; " + LEAD + " 6")

r306 = I["R3b-06"]
rep(r306, "method", PROUTE_OLD, PROUTE_NEW)
rep(r306, "method", "Its 'no write' bar counts only after R1-00 passed on this build.",
    "Its 'no write' bar counts only after R1-00 (host route) and R3b-00 (container route) passed on this build.")
rep(r306, "method", "Use the same 'gen-site' project.",
    "Use the same app-made 'gen-site' project (seeded by R0-04(b)'s route or R3b-08).")
log("R3b-06", "method", "app-made route only; gate R1-00 + R3b-00", "as R3b-05",
    CRITIC + " missing[7], wrong[3]; " + LEAD + " 6")

R3B_00 = item_template(
    id="R3b-00", run="R3b", area="Tasks and specialists",
    feature=("Planted control on the container route: in an app-made project a project test that rewrites a "
             "committed file is caught, reported and put back (before any 'nothing was written' bar in the "
             "container counts)"),
    why_at_risk=(
        "R1-00 runs on a project linked to a local folder: its checks run on the host and it opens no sandbox "
        "(docs/maintainers/sandbox.md:299-300; executor.ts:688-708). R3b-05, R3b-06 and R4-02 run in app-made "
        "projects with the private dockerd sandbox Ready, so their 'no write' bars need the watch shown firing on "
        "that route too. No real-model run has shown it there (U-104, docs/status/UPDATE-LOG.md:663-723)."),
    method=(
        "First item of R3b, on the fix build (R0-17), Settings -> Sandbox (Docker) Ready. Make an app-made project "
        "'watch-check-c' (Home -> New project, no folder linked, no repository; brief 'A small club notes page.'; "
        "Reject the plan). Put R1-00's files into it by R0-04(b)'s route, else by R3b-08: package.json "
        "{\"scripts\":{\"test\":\"node gen.js\"}}, gen.js that rewrites data.json (it adds \"built\": the current "
        "time), data.json and index.html; record the sha256 of data.json. Add one coder task by hand, 'Add a "
        "heading \"Club notes\" to index.html.', with Full review (the container check), and Start. When done open "
        "its drawer -> 'See what was checked'. If seeding used R3b-08, its task writes package.json with the test "
        "script 'node -e 0'; the measured task is then 'Change the test script in package.json to \"node "
        "gen.js\".', whose own check is the first run of gen.js."),
    bar=(
        "Under the test check: 'This check wrote 1 file in the project while it ran: 1 changed and put back as it "
        "was.' and 'data.json: content changed, put back as it was'; data.json byte-identical to the committed one "
        "(sha256); the check ran in the container (the drawer's check line; no 'npm is not installed where the "
        "checks run' line and no sandbox-open failure; otherwise 'not tried'). Only when this passes (and R1-00 "
        "steps 1 and 2) do the 'nothing was written' bars of R3b-05, R3b-06 and R4-02 count, and R1-05's on its "
        "container checks."),
    evidence="Drawer screenshot, sha256 log of data.json, the project folder's git log and status, ledger rows.",
    cost_usd=0.15, cost_range="0.06-0.3",
    cost_basis=("one small coder run with a Full review: step P coder run avg USD 0.059 (0.029-0.131) plus critic "
                "review 0.065 (0.028-0.146)"),
    platform="linux", status="firm", covers=["S4-21", "S4-22", "S4-34"],
    sources=["docs/maintainers/sandbox.md:299-312", "packages/runtime/src/session/executor.ts:688-708",
             "docs/status/UPDATE-LOG.md:663-679 (U-104 steps 1-2)", "/tmp/frbench/stepP/findings.md (F24-A)"],
    never_cut=True,
    unsure=("Whether a Full review's checks run in the container for an app-made project with Docker Ready "
            "(sandbox.md:299-312 says they do); the drawer line is read to confirm, and a check on the host is "
            "'not tried'."),
    never_cut_reason=("planted control that makes the container-route absence bars mean something (R3b-05, R3b-06, "
                      "R4-02: the owner's coder, tester and GIT_READ_ONLY_BRIEF_LINE must-haves)"),
)
R3B_00["from"] = ["U-104", "v4: critic missing[7]", "decision 6"]
R3B_08 = item_template(
    id="R3b-08", run="R3b", area="Logistics: putting files into an app-made project without a push (fallback)",
    feature="Fallback: a first coder task writes the given files into each app-made project (watch-check-c, gen-site, hooks-site)",
    why_at_risk=(
        "R0-04(b) is a draft: it may find no way to put files into an app-made project without a push. R3b-00, "
        "R3b-05, R3b-06 and R4-02 are never-cut and must not hang on it."),
    method=(
        "Only if R0-04(b) found no such route. In each app-made project the first task (coder, Light review) is "
        "'Create these files exactly as given, and change nothing else:' followed by each file's path and full "
        "text, pasted from /tmp/frbench/step4/seed/<project>/: watch-check-c: index.html, data.json, gen.js, "
        "package.json with the test script 'node -e 0' (R3b-00 then changes it); gen-site: events.json, gen.mjs, "
        "the events.js that gen.mjs produces (the driver runs it offline first), package.json with the test "
        "script 'node --test'; hooks-site (Q2 no): package.json with prepare 'git config core.hooksPath "
        ".githooks' and test 'node --test', src/helpers.js and one test. After acceptance the driver compares each "
        "file with the given text (sha256) in the project's commit; a difference is fixed by one more such task. "
        "These runs are logistics and are not judged against the coder bars."),
    bar="Every given file is in the project's commit byte for byte (sha256), and nothing else changed.",
    evidence="sha256 lists of the given files and of the project's commit, the task drawers, ledger rows.",
    cost_usd=0.35, cost_range="0.25-0.6",
    cost_basis=("three small coder runs with Light reviews (step P: coder 0.059 plus review 0.065 each) and one "
                "fix-up; two more gen-site seedings if R3b-05 needs fresh projects (about +0.25, from the reserve)"),
    platform="linux", status="draft", covers=[],
    sources=["map-calibration.json CAL-4a, CAL-4b, CAL-5a", "packages/runtime/src/session/executor.ts:676-715"],
    never_cut=True, conditional="only if R0-04(b) found no way to put files into an app-made project without a push",
    unsure="Whether the coder copies long files exactly; the sha256 comparison decides, and a fix-up task follows if not.",
    never_cut_reason="the fallback route of the never-cut R3b-00, R3b-05, R3b-06 and R4-02 when R0-04(b) finds no route",
)
R3B_08["from"] = ["v4: critic missing[6]", "decision 6"]
insert_before("R3b-01", R3B_00)
insert_after("R3b-07", R3B_08)
RUNS["R3b"]["item_ids"] = ["R3b-00"] + RUNS["R3b"]["item_ids"] + ["R3b-08"]
log("R3b-00", "new item",
    "container-route planted control in an app-made project 'watch-check-c', one small coder task with Full "
    "review; USD 0.15 (0.06-0.3); gates the no-write bars of R1-05, R3b-05, R3b-06, R4-02",
    "R1-00 is on a linked folder (host checks, no container, sandbox.md:299-300)",
    CRITIC + " missing[7]; " + LEAD + " 6")
log("R3b-08", "new item",
    "fallback seeding: a first coder task writes the given files into watch-check-c, gen-site and hooks-site; "
    "USD 0.35 (0.25-0.6), conditional on R0-04(b) finding no route",
    "R3b-05/06 hung on the draft R0-04(b)", CRITIC + " missing[6]; " + LEAD + " 6")

r3b = RUNS["R3b"]
r3b["setup"] = (
    "On the fix build (R0-17). Projects linked to local folders: 'links-page' (R3b-01) and u110-a, u110-b (R3b-04), "
    "after R0-15. App-made projects (no folder, no repository): 'watch-check-c' (R3b-00) and 'gen-site' (R3b-05, "
    "R3b-06), seeded by R0-04(b)'s route or R3b-08. Private dockerd for the tester and the container route.")
r3b["stops"].append(
    "R3b-00 (the container-route control) fails: the no-write bars of R1-05, R3b-05, R3b-06 and R4-02 are recorded "
    "as not judged; a hand-over finding (it misleads).")
r3b["hours"] = 3.5
r3b["usd_range"] = "4.1-8.9"
log("R3b", "setup, stops, hours, usd_range",
    "app-made route and seeding; R3b-00 stop; hours 3 -> 3.5; range 4-8 -> 4.1-8.9",
    "two new items (R3b-00, R3b-08)", CRITIC + " missing[6], missing[7]")

r402 = I["R4-02"]
rep(r402, "method", PROUTE_OLD, PROUTE_NEW.replace(
    "Not a repository project: forerunner-sandbox is held by R1's 'Book swap shelf' and one repository is one project. ",
    "With Q2 yes the hooks-site/ files may instead sit on forerunner-sandbox's main and the tasks run in R1's "
    "'Book swap shelf' project, which holds that repository. "))
rep(r402, "method",
    "With Q2 yes: hooks-site on a seed branch of forerunner-sandbox (R0-12); with Q2 no: an app-made project seeded with the hooks-site files (seeding without a push is walked in the R0-04 rehearsal first).",
    "With Q2 yes: the hooks-site/ files on forerunner-sandbox's main (R0-12; undone by a reverting commit in "
    "R7-03); with Q2 no: an app-made project 'hooks-site' seeded by R0-04(b)'s route, else by R3b-08. Runs on the "
    "fix build (R0-17); its no-write readings count only after R1-00 and R3b-00 passed.")
r402["bar"] = r402["bar"] + (" Any 'nothing was written' reading of these runs counts only after R3b-00 (and "
                             "R1-00) passed.")
log("R4-02", "method, bar", "Q2 yes: main (reverted); Q2 no: app-made with the R3b-08 fallback; gate R3b-00",
    "a seed branch is never seen; seeding needed a fallback; the container route needed a control",
    CRITIC + " wrong[2], missing[6], missing[7]; " + LEAD + " 5, 6")

r404 = I["R4-04"]
r404["method"] = ("Runs on the fix build (R0-17): the folder variant is a project linked to a local folder on the "
                  "token profile (R0-15). " + r404["method"])
log("R4-04", "method", "gate sentence (R0-15, after R0-17)", "decision 1", LEAD + " 1")

RUNS["R4"]["setup"] = RUNS["R4"]["setup"] + " On the fix build (R0-17): its local projects are linked folders on the token profile (R0-15)."
RUNS["R5c"]["setup"] = RUNS["R5c"]["setup"] + " On the fix build (R0-17): its small local projects are linked folders on the token profile (R0-15)."
log("R4, R5c", "setup", "run on the fix build (their local projects are linked folders on fr-4)",
    "the same token exposure as the five named items (intake.ts:1304)", CRITIC + " wrong[0]")

RUNS["R3a"]["setup"] = RUNS["R3a"]["setup"].replace(
    "after R0-10's test-only fix",
    "after R0-10's fix (its commit on the work branch; tests/live is not part of the installed app, so R3a needs "
    "no new build)")
assert "R0-10's fix (its commit" in RUNS["R3a"]["setup"]

# ====================================================================== R3a-06 fallback
r306a = I["R3a-06"]
m = r306a["method"]
a = m.index("Fallback with no new harness:")
b = m.index("Stop at 1.5 times the estimate.", a) + len("Stop at 1.5 times the estimate.")
r306a["method"] = m[:a] + (
    "Fallback with no new harness (the CLI watch), stopped after the coder baseline observation: (1) On the "
    "step-4 profile run `pnpm fr models watch` once (a first run is a baseline run and runs no evals, "
    "packages/runtime/src/models/watch.ts:964-974; no cost). (2) Start `pnpm fr models watch --evals --json` in its "
    "own process group in the background, output to logs/r3a06-watch.log. (3) Every 5 s read the audit log in "
    "$FORERUNNER_HOME/data/state.sqlite (opened with mode=ro) for the first 'model_watch.eval' row whose input "
    "starts 'coder on ' and ends '(baseline)'; watch.ts:1110-1117 writes it (store.auditLog, :1973-1988) before the "
    "next observation starts. (4) Then send SIGINT to the process group: the one-shot CLI registers no signal "
    "handler (cli/main.ts registers SIGINT and SIGTERM only for the daemon, :401-402, :437-438), so it exits at "
    "once, and at most the first task of the coder lower-effort observation has started (DEFAULT_EVAL_TARGETS is "
    "coder then researcher, watch.ts:139-141; per target the baseline then lower_effort, :1146-1185). (5) Check "
    "that no sandbox container from this run is left (docker ps -a; stop only the ones this run started). Why "
    "not a flag: watch-cli.ts:23-48 offers only --json, --evals and --model; compose.ts:4508-4529 builds "
    "LoopEvalRunner without maxTasks; and the USD 5 'Hard cap' (watch.ts:113-125, evalBudgetUsdMicro 5_000_000) is "
    "checked only before each observation (guardEvalBudget, :1710-1719, called at :1088), so without the SIGINT "
    "one run could pass USD 5 by a whole observation. The fallback counts against the app's month cap; the in-app "
    "eval runner refuses past 80% of a cap (eval-runner.ts:200-205, :268), so run it before in-app spend reaches "
    "CHF 32. Stop at 1.5 times the estimate.") + m[b:]
r306a["bar"] = r306a["bar"] + (
    " On the fallback route: the result is the audit row's 'passed/total' for coder at the baseline (needs_model "
    "is 0 for coder: every non-helper coder task has mechanical checks) plus the ledger rows; there is no per-task "
    "list, so 'no task over its own budget' is read from the ledger rows; the SIGINT came after the coder "
    "baseline row and before any researcher row; no container is left.")
r306a["evidence"] = r306a["evidence"] + (
    " Fallback: the audit row, logs/r3a06-watch.log, the SIGINT time and the docker ps output.")
rep(r306a, "unsure", "The CLI fallback also runs researcher and a lower effort.",
    "The CLI fallback is stopped by SIGINT after the coder baseline row; at most one lower-effort coder task runs "
    "before it.")
rep(r306a, "cost_basis", " The CLI fallback is bounded by the USD 5 eval cap (watch.ts:125).",
    " The CLI fallback stopped after the coder baseline: about USD 1.3 (0.6-2.8) = 20 tasks x 0.059 "
    "(0.029-0.131) plus at most one lower-effort task (0.13); no USD 5 exposure.")
r306a["platform"] = "linux"
r306a["sources"] = r306a["sources"] + [
    "packages/runtime/src/models/watch.ts:113-125,139-141,964-974,1088,1110-1117,1146-1185,1710-1719,1973-1988",
    "packages/runtime/src/models/watch-cli.ts:23-48", "packages/runtime/src/cli/main.ts:401-402,437-438",
    "packages/runtime/src/daemon/compose.ts:4508-4529", "packages/runtime/src/models/eval-runner.ts:200-205,261-262,268"]
log("R3a-06", "method, bar, evidence, unsure, cost_basis",
    "CLI fallback stops by SIGINT to the process group after the first coder baseline 'model_watch.eval' audit row "
    "(polled every 5 s, state.sqlite mode=ro); no flag or maxTasks exists; cost stays 2.0 (1.0-3.5), basis about "
    "1.3 (0.6-2.8)",
    "the fallback could spend up to USD 5 (watch.ts:125; LoopEvalRunner without maxTasks; coder, lower effort, "
    "researcher), above its 1.5x stop of 3.0",
    CRITIC + " wrong[4]; " + LEAD + " 7")

# ====================================================================== drop R6-21
p["items"] = [i for i in p["items"] if i["id"] != "R6-21"]
del I["R6-21"]
RUNS["R6"]["item_ids"] = [x for x in RUNS["R6"]["item_ids"] if x != "R6-21"]
for f in p["coverage"]["features"]:
    f["step4_items"] = [x for x in f["step4_items"] if x != "R6-21"]
for s in p["coverage"]["sources"]:
    s["step4_items"] = [x for x in s["step4_items"] if x != "R6-21"]
    if s["source_id"] == "CAL-1c":
        s["note"] = ("not tested in step 4: the harness would need the API key outside the app on the owner's PC, "
                     "which the hard rules do not allow (R6-21 dropped in v4); the Linux run (R3a-01..03) is the "
                     "calibration; Windows critic calibration is a known limit.")
p["windows"]["items_by_option"] = [x for x in p["windows"]["items_by_option"] if x["item"] != "R6-21"]
rep(RUNS["R6"]["stops"], 1, "drop R6-22 first, then R6-21, then R6-W11.", "drop R6-22 first, then R6-W11.")
p["totals"]["known_limits"].append(
    "Critic 1.7.0 calibration is not run on Windows (R6-21 dropped: the tests/live harness would need the API key "
    "outside the app on the owner's PC). The last Windows harness run is 25 Oct (gates.md:138); the prompt file is "
    "the same on both systems.")
log("R6-21", "removed (items, R6 item_ids, coverage S4-32 and CAL-1c, items_by_option, cut_order, draft_items, R6 stops)",
    "dropped; CAL-1c marked 'not tested: needs the key outside the app'; a known-limits line added",
    "the harness needs the key in an env or launcher on the owner's PC, which collides with 'never ask the owner to "
    "paste them'", CRITIC + " wrong[6]; " + LEAD + " 8")

co = [c for c in p["totals"]["cut_order"] if c["items"] != "R6-21"]
for k, c in enumerate(co, start=1):
    c["rank"] = k
p["totals"]["cut_order"] = co
rank_of = {}
for c in co:
    for tok in re.findall(r"R\d[a-c]?-W?\d+b?", c["items"]):
        rank_of[tok] = c["rank"]
# R1 lines 16, 20, 26-27 map to items with cut ranks already; reassign ranks by shifting every item's cut_rank > 2
for it in p["items"]:
    if it["cut_rank"] is not None and it["cut_rank"] > 2:
        it["cut_rank"] -= 1
    elif it["cut_rank"] == 2:
        raise AssertionError("an item other than R6-21 had cut_rank 2: " + it["id"])
for tok, rk in rank_of.items():
    if tok in I:
        assert I[tok]["cut_rank"] == rk, (tok, I[tok]["cut_rank"], rk)
log("PLAN", "totals.cut_order / items.cut_rank", "R6-21 (rank 2) removed; later ranks shift up by one",
    "R6-21 dropped", LEAD + " 8")

# ====================================================================== Windows option B, run ids
w = p["windows"]
w["recommendation"] = (
    "Primary: route A (your PC shared with this session through Remote Control). Fallback: route C (you walk a "
    "plain checklist, with double-click launchers that collect the machine evidence). Route B (a GitHub Actions "
    "Windows job) is excluded by the hard rules: it would put the key and the token into the public repository's "
    "secrets and add a workflow file there.")
rep(w["facts"], 5, "Hosted GitHub Windows runners cannot run Linux containers, so route B cannot check Docker Desktop or git's read-only line (map-windows.json notes).",
    "Route B (a hosted GitHub Windows runner) is excluded by the hard rules; it also could not run Linux "
    "containers, so it could not check Docker Desktop or git's read-only line (map-windows.json notes).")
optB = next(o for o in w["options"] if o["id"] == "B")
optB["name"] = "GitHub Actions Windows job (excluded by the hard rules)"
optB["feasibility"] = (
    "Excluded. It would need the Claude key and the test token as secrets of the public Forerunner repository and "
    "a new workflow file on its default branch. The hard rules allow no write to GitHub beyond forerunner-sandbox "
    "(by the app's own work) and this session's work branch, no settings change, and no key where it could leak "
    "(public logs and artifacts). Hosted Windows runners also cannot run Linux containers (no W-07 to W-11, no "
    "U-114 Windows names).")
optB["owner_clicks"] = ["None: this route is not used."]
optB["owner_minutes"] = "0 (not used)."
optB["go_no_go"] = "Not used."
optB["risks"] = "Not used (see feasibility)."
for row in w["items_by_option"]:
    row["B"] = "excluded (hard rules)"
log("PLAN", "windows.options[B], recommendation, facts[5], items_by_option.B",
    "option B renamed 'excluded by the hard rules'; clicks 'None: this route is not used.'",
    "key as a secret of the public repo plus a new workflow file break the hard rules", CRITIC + " wrong[7]; " + LEAD + " 8")

RUN_PHRASE = "the Desktop app run of the commit Linux tested (R0-17; its run id is in ids.json)"
r6w01 = I["R6-W01"]
rep(r6w01, "method", "install desktop-windows-latest of Desktop app run 50646573290 (the MSI CI's window job drove at head).",
    "install desktop-windows-latest of " + RUN_PHRASE + ", the MSI CI's window job drove at that commit.")
rep(r6w01, "method", "GitHub -> Actions -> Desktop app -> run 50646573290 -> Artifacts",
    "GitHub -> Actions -> Desktop app -> the run of the commit Linux tested (its id from ids.json) -> Artifacts")
rep(w["facts"], 1, "R6 installs desktop-windows-latest of run 50646573290, the MSI that CI's window job drove at head.",
    "R6 installs desktop-windows-latest of " + RUN_PHRASE + ", the MSI that CI's window job drove at that commit.")
w["facts"][6] = ("The Windows build to install is the artifact desktop-windows-latest of " + RUN_PHRASE +
                 ", the same run as the Linux build. It is the same MSI that CI's window job installed with msiexec "
                 "/qn and drove.")
optA = next(o for o in w["options"] if o["id"] == "A")
rep(optA["owner_clicks"], 7, "open github.com -> Forerunner -> Actions -> run 50646573290 -> Artifacts",
    "open github.com -> Forerunner -> Actions -> the run this session names (the Desktop app run of the commit "
    "Linux tested) -> Artifacts")
optC = next(o for o in w["options"] if o["id"] == "C")
rep(optC["owner_clicks"], 1, "from Actions run 50646573290 into C:\\FrTest",
    "from the Actions run this session names (the Desktop app run of the commit Linux tested) into C:\\FrTest")
log("R6-W01, windows.facts[1], facts[6], options A click 8, C click 2", "method, text",
    "run 50646573290 replaced by 'the Desktop app run of the commit Linux tested (R0-17; ids.json)'",
    "the fixes make a new commit; Windows must install the build Linux tested", CRITIC + " wrong[5]; " + LEAD + " 4")

rep(p["overview"], "when", "so step 4 can start on 21 Dec.",
    "so step 4 can start on 21 Dec: R0 installs that build and R3a uses the harness after R0-10. The fixes R0-15 "
    "and R0-16 make a new commit whose CI and Desktop app runs must be green before the runs that meet them "
    "(R0-17); Windows installs the Desktop app run of the commit Linux tested.")
p["overview"]["order"] = (
    "R0 (R0-10 first) -> R3a -> R1 lines 1-28 (on a08c9618) -> R0-17 (the fix build with R0-15 and R0-16) -> R1-00 "
    "-> R2 -> R3b (R3b-00 first) -> R4 -> R5a -> R5b -> R5c -> R6 (on your day) -> R7. R3a (critic calibration) "
    "moved up from the suggested order: if the reviewing agent is miscalibrated, every later review result would "
    "be wrong.")
log("PLAN", "overview.when, overview.order", "fix build placed in the order", "decision 4", LEAD + " 4")

# ====================================================================== nits: platform, cost_range
PLAT = {
    "linux": "linux", "Linux": "linux", "Linux (cloud container)": "linux",
    "windows": "windows", "Windows": "windows",
    "linux, windows": "linux, windows", "Linux, Windows": "linux, windows",
    "Linux (cloud container), Windows 11 (owner's PC)": "linux, windows",
}
changed_plat = []
for it in p["items"]:
    old = it["platform"]
    if old in PLAT:
        new = PLAT[old]
    elif old.startswith("Linux (person A"):
        new = "linux, windows"
        it["platform_note"] = old
    else:
        raise AssertionError("unknown platform " + old)
    if old in ("Linux (cloud container), Windows 11 (owner's PC)",):
        it["platform_note"] = old
    if new != old:
        changed_plat.append(it["id"])
    it["platform"] = new
log("items (" + str(len(changed_plat)) + ")", "platform",
    "normalised to 'linux', 'windows' or 'linux, windows'; long descriptions kept in platform_note",
    "inconsistent capitals and long strings", CRITIC + " wrong[8]; " + LEAD + " 10")

AB = re.compile(r"^\d+(\.\d+)?-\d+(\.\d+)?$")
changed_cr = []
for it in p["items"]:
    cr = it["cost_range"]
    if AB.match(cr):
        continue
    if cr == "0":
        it["cost_range"] = "0-0"
    elif cr == "0 to 0.01":
        it["cost_range"] = "0-0.01"
    elif cr == "0 (re-runs come from the reserve)":
        it["cost_range"] = "0-0"
        it["cost_basis"] = (it["cost_basis"].rstrip(".") + ". Re-runs come from the reserve.").lstrip(". ")
    else:
        raise AssertionError(it["id"] + " " + cr)
    changed_cr.append(it["id"])
for r in p["runs"]:
    if r["usd_range"] == "0":
        r["usd_range"] = "0-0"
    assert AB.match(r["usd_range"]), r
log("items (" + str(len(changed_cr)) + "), runs R7", "cost_range, usd_range",
    "normalised to 'a-b' ('0' -> '0-0', '0 to 0.01' -> '0-0.01'; the reserve note moved into cost_basis)",
    "mixed formats", CRITIC + " wrong[8]; " + LEAD + " 10")

# ====================================================================== questions
Q = {q["id"]: q for q in p["questions"]}
Q["Q2"]["question"] = (
    "May the step 4 runner (not the app) commit set-up files to forerunner-sandbox's main? What needs a yes: "
    ".claude/skills for R1 (R0-12, R1-04), docs/runbook.md (R1 line 25), hooks-site/ (R4-02), committed links "
    "(R4-04, a git push), the U-108 set-up (R4-03), the long-path file (R6-W05), CON.txt and readme.md (R6-W14), the "
    "LFS .gitattributes and the large files of U-110 step 9. With a yes they go on main, because the app reads "
    "repository skills and starts task branches from the default branch only (packages/runtime/src/skills/"
    "repo.ts:31-36); each is listed with its commit id in ids.json and undone at the end by a reverting commit, "
    "never a force-push or a history rewrite. Whatever you answer, the app's own work in R1 pushes task branches, "
    "opens pull requests and merges them into forerunner-sandbox's main, as step P did (pull requests #65-#74, #65 "
    "merged), and R7-03 leaves those as they are.")
Q["Q2"]["why"] = (
    "Your rule allows writes to forerunner-sandbox only by the app's own work, so set-up commits by the runner need "
    "your yes. Without them about 20 steps stay untried (map-appchecks.json X-03): skills read from the repository "
    "in R1, U-108 steps 5, 6, 8, U-113's committed links, W-05 long paths, W-14 Windows file names, U-110 step 9 "
    "large files.")
Q["Q2"]["default"] = (
    "No: the runner commits nothing to forerunner-sandbox. R1's skills come from a local folder; watch-check-c, "
    "gen-site and hooks-site go into app-made projects (R0-04(b), else R3b-08); R4-04 uses the folder variant; the "
    "steps that need a commit are recorded as not tried. The app's own R1 work still pushes, opens pull requests "
    "and merges, as above.")
log("Q2", "question, why, default",
    "seed branch -> main with reverting commits; the app's own pushes, pull requests and merges stated; default No",
    "a seed branch is never seen (skills/repo.ts:31-36)", CRITIC + " wrong[2]; " + LEAD + " 5")

HOURS_FIX = 2.0 + 4.0 + 6.0 + 2.5
Q14 = Q.pop("Q14")
p["questions"] = [q for q in p["questions"] if q["id"] != "Q14"]
p["pre_step4_fixes"] = [
    {"id": "R0-10", "short": "the calibration harness (live-3 counts)", "title": "The calibration harness counts the right tasks (live-3 helper filter), red first with an offline unit assertion",
     "why": "live-3 expects 20 coder and 40 tasks but each set holds 32 (12 helper cases); it fails before any model call, so the critic and coder calibration must-haves cannot run (live-3-phase3.live.test.ts:174, :233; eval-sets.test.ts:27-36).",
     "before_runs": "R3a (R3a-01, R3a-02, R3a-03, R3a-06's live-9 route); first thing on 21 Dec", "hours": 2.0,
     "default": "fixed first", "kind": "test-only (tests/live); no new build"},
    {"id": "R0-15", "short": "repoRefOf (the test token stays on forerunner-sandbox)", "title": "repoRefOf: a linked folder's path is never read as a GitHub owner/name, red first",
     "why": "On a profile with the test token a project linked to a local folder sends token-bearing requests to api.github.com/repos/fr4-work/<name> (intake.ts:792-808, :1304-1310; compose.ts:3095-3114): the hard rule allows the token only on forerunner-sandbox.",
     "before_runs": "R1-00, R2-04, R3b-01, R3b-04, R4-04 and R5c's local projects (every linked-folder project on a token profile)", "hours": 4.0,
     "default": "fixed first", "kind": "product fix; joined in R0-17"},
    {"id": "R0-16", "short": "the 80% line tells the truth", "title": "The 80% line of the monthly cap and a project budget tells the truth (no new task starts, or the words change), red first on the real daemon",
     "why": "The log says 'finish the current task, start nothing new' (loop.ts:865-870) but new tasks start (runner.ts:2934-2938 never reads it); requirements.md:155 (I.5) promises it. It misleads (the 9 Dec rule).",
     "before_runs": "R2-04, R2-05, R2-06, R6-W16b", "hours": 6.0,
     "default": "fixed first", "kind": "product fix; joined in R0-17"},
    {"id": "R0-17", "short": "one build with the fixes, installed", "title": "One build with the fixes: every suite, push, CI and the Desktop app run green, installed on Linux; Windows installs the same run",
     "why": "A fix needs a new commit, CI, a new Desktop build and a reinstall before the runs that meet it; Windows must install the build Linux tested.",
     "before_runs": "R1-00, R2, R3b, R4, R5c, R6", "hours": 2.5,
     "default": "fixed first", "kind": "build and install"},
]
p["pre_step4_fixes_note"] = (
    "Formerly Q14. The 9 Dec rule fixes what stops a person or misleads, so these are fixed first and need no "
    "answer. Each is normal development work under AGENTS.md: a failing test first, the fix, an independent review "
    "and every suite (pnpm check, test:integration, test:e2e, the UI suite), then CI and a new Desktop app build "
    "(R0-17). R0, R3a and R1's lines 1-28 start on a08c9618 meanwhile. About %.1f hours in all." % HOURS_FIX)
log("Q14", "removed; folded into pre_step4_fixes (top level)",
    "Q14 dropped; its two faults plus R0-10 and the build are 'fixes before step 4' with the default 'fixed first'",
    "decisions 1-4 and 10 decided it; the 9 Dec rule needs no answer", LEAD + " 1-4, 10")

# ====================================================================== coverage
cov = p["coverage"]
for fid in ("S4-21", "S4-22", "S4-34"):
    f = next(x for x in cov["features"] if x["feature_id"] == fid)
    if "R3b-00" not in f["step4_items"]:
        f["step4_items"].append("R3b-00")
    s = next((x for x in cov["sources"] if x["source_id"] == fid), None)
    if s and "R3b-00" not in s["step4_items"]:
        s["step4_items"].append("R3b-00")
u104 = cov["u_steps"]["U104"]["steps"]
for st in u104:
    if st["step"] in ("1", "2"):
        st["where"] = st["where"] + "; R3b-00 (Linux, container route)"
f83 = None
NEW_ROWS = [
    ("S4-77", "Model watch and model-switch proposals on the Updates page (D.6, D.21, M.5)", ["R5c-18"],
     "partly: R5c-18 walks Updates -> Ignore on a proposal (draft). R3a-06's CLI fallback runs one watch observation "
     "(coder baseline) only if the live-9 harness is not used. A switch proposal after a real model change is not "
     "provoked: no new model is released during step 4.", "docs/requirements.md:84, :99, :207"),
    ("S4-78", "Specialist proposal and approval (C.5)", [],
     "not tested in step 4: a new specialist needs its own approval eval run and budget, and the step-4 briefs fit "
     "the starting specialists, so no proposal is expected; if one appears it is recorded (R7-01).",
     "docs/requirements.md:70"),
    ("S4-79", "Opus fast mode (D.20)", [],
     "not tested: it doubles the price (USD 8/40 against 4/20 per million tokens, docs/user-guide.md:2171-2173) and "
     "no step-4 bar needs it; the switch stays off.", "docs/requirements.md:98"),
    ("S4-80", "Speed-versus-quality slider (D.16)", [],
     "not tested: the defaults are kept so that every calibration measures the setting a person gets.",
     "docs/requirements.md:94"),
    ("S4-81", "Model settings per agent and specialist (D.4)", ["R5c-09"],
     "partly: R5c-09 step 4 reads Settings -> Advanced -> Models per agent and specialist; changing a model per "
     "agent is not run (the calibrations need the defaults).", "docs/requirements.md:82"),
    ("S4-82", "Retry and escalation ladder, and its ceiling (D.2, D.3)", ["R5c-05"],
     "partly: R5c-05 lets a task fail twice and checks the hand-over to another specialist (the second rung); the "
     "ceiling (a third failure and the stop) is not provoked; the automated suites cover it.",
     "docs/requirements.md:80-81"),
    ("S4-83", "Decision log (J.4)", ["R1-03", "R5a-05"],
     "R1-03 reads the opening-days decision in docs/decisions and, new in v4, the Overview's Decisions list "
     "(docs/user-guide.md:372-374); R5a-05 asks the chat to review the decisions.", "docs/requirements.md:166"),
    ("S4-84", "Memory consolidation review and lesson promotion (G.4, G.6)", [],
     "not tested: consolidation and promotion are a weekly job over older lessons, and step 4's week has too few "
     "lessons. R1-19 and R5c-12 cover the Memory page and a lesson used in a later run only.",
     "docs/requirements.md:130, :132"),
    ("S4-85", "Your own devices and 'your other computer'", [],
     "not tested: step 4 uses one install per platform with separate profiles and shares nothing between them "
     "(docs/user-guide.md:2945-3022); pairing a second computer stays with the owner's walk.",
     "docs/user-guide.md:2945-3022"),
    ("S4-86", "Headroom context compression (N.1)", [],
     "not tested: off by default; it is used only for a project with settings.context.compression 'headroom' or "
     "FORERUNNER_HEADROOM_MANAGED (packages/runtime/src/daemon/compose.ts:2554-2568), and step 4 keeps the defaults.",
     "docs/requirements.md:214"),
    ("S4-87", "Run timeout (D.17)", [],
     "not provoked: specialist timeouts are 20-60 minutes (coder 45, researcher 40, tester 30, reviewer 20, "
     "designer 30, migration and ops 60) and step-4 runs are far shorter; if one happens, its words are judged in "
     "R7-01.", "docs/requirements.md:95"),
    ("S4-88", "Quiet hours (R.6)", [],
     "not tested: every step-4 session is started by hand, and sessions that start by themselves are off by default "
     "(docs/user-guide.md:1302, :3081), so quiet hours never apply.", "docs/requirements.md:281"),
]
for fid, feat, items_, note, src in NEW_ROWS:
    for x in items_:
        assert x in I, x
    cat = "not tested" if not items_ else "step 4 item"
    if fid == "S4-87":
        cat = "not provoked"
    cov["features"].append({"feature_id": fid, "feature": feat, "step4_items": list(items_), "category": cat, "note": note})
    cov["sources"].append({"source_id": fid, "map": "v4 coverage gap (" + src + ")", "title": feat,
                           "step4_items": list(items_), "note": note if not items_ else ""})
I["R5c-18"]["covers"] = sorted(set(I["R5c-18"]["covers"] + ["S4-77"]))
I["R5c-09"]["covers"] = sorted(set(I["R5c-09"]["covers"] + ["S4-81"]))
I["R5c-05"]["covers"] = sorted(set(I["R5c-05"]["covers"] + ["S4-82"]))
I["R5a-05"]["covers"] = sorted(set(I["R5a-05"]["covers"] + ["S4-83"]))
log("coverage.features, sources", "S4-77..S4-88 added",
    "rows for model watch (D.6, D.21, M.5), specialist proposal (C.5), fast mode (D.20), the slider (D.16), "
    "per-agent settings (D.4), escalation (D.2, D.3), the Decision log (J.4), consolidation and promotion (G.4, "
    "G.6), own devices, Headroom (N.1), timeout (D.17), quiet hours (R.6): each tested by an item or 'not tested "
    "because ...'", "the owner asked which parts are tested and how", CRITIC + " missing[2]")


def classify(f):
    ids = f["step4_items"]
    its = [I[x] for x in ids]
    old = f["category"]
    if not its:
        f["firm_or_draft"] = ""
        f["lowest_cut_rank"] = None
        f["all_cuttable"] = False
        if old.startswith("not tested unless"):
            f["category"] = old
            f["promise"] = "only with the owner's yes (" + old.replace("not tested unless ", "") + ")"
        else:
            f["category"] = old if old in ("not tested", "not provoked") else "not tested"
            f["promise"] = "not tested in step 4 (see the note)"
        return
    statuses = {i["status"] for i in its}
    f["firm_or_draft"] = "firm" if statuses == {"firm"} else ("draft" if statuses == {"draft"} else "mixed")
    ranks = [i["cut_rank"] for i in its if i["cut_rank"] is not None]
    f["lowest_cut_rank"] = min(ranks) if ranks else None
    cuttable = [i["cut_rank"] is not None or i["optional"] for i in its]
    f["all_cuttable"] = all(cuttable)
    q_cond = old.startswith("not tested unless")
    if any(i["never_cut"] and not i["conditional"] and not i["optional"] for i in its):
        cat, promise = "never-cut", "promised: a never-cut item (" + ", ".join(
            i["id"] for i in its if i["never_cut"] and not i["conditional"]) + ")"
    elif all(i["optional"] for i in its):
        cat = "optional (first cut at rank %d)" % f["lowest_cut_rank"] if f["lowest_cut_rank"] else "optional"
        promise = "only if money and the owner's answers allow"
    elif all(i["conditional"] for i in its):
        cat, promise = "conditional", "only if: " + "; ".join(sorted({i["conditional"] for i in its}))
    elif f["all_cuttable"]:
        cat = "cuttable only (first cut at rank %d)" % f["lowest_cut_rank"] if f["lowest_cut_rank"] else "cuttable only"
        promise = "planned, but every item can be cut if money runs short"
    elif statuses == {"draft"}:
        cat, promise = "draft only", "planned; every item is a draft whose method may change after the rehearsal"
    else:
        cat, promise = "firm", "planned (not never-cut)"
    if q_cond:
        cat = old + "; " + cat
        promise = "only with the owner's yes; then " + promise
    f["category"] = cat
    f["promise"] = promise


for f in cov["features"]:
    classify(f)
cov["category_legend"] = {
    "never-cut": "at least one never-cut item tests it",
    "firm": "planned by firm items that can be cut only under the cut order or optional rules",
    "draft only": "every item is a draft",
    "cuttable only (first cut at rank N)": "every item can be cut; N is the earliest cut rank",
    "conditional": "every item runs only under a stated condition",
    "optional": "every item is optional",
    "not tested / not provoked": "no step-4 item; the note says why",
    "not tested unless Qn": "needs the owner's yes to question Qn",
}
log("coverage.features", "category, firm_or_draft, lowest_cut_rank, all_cuttable, promise",
    "'step 4 item' replaced by a computed category (never-cut, firm, draft only, cuttable only with the first cut "
    "rank, conditional, optional, not tested) and a promise line per row",
    "rows called everything 'step 4 item' even when every item was a draft or cuttable", CRITIC + " missing[3]")

# ====================================================================== product findings
pf = p["verification"]["product_findings"]
f80 = next(x for x in pf if x["title"].startswith("The 80% line"))
f80["when"] = "R0-16, a fix before step 4 (before R2-04, R2-05, R2-06 and R6-W16b)"
f80["evidence"] = f80["evidence"].replace("(packages/runtime/src/enforcement/budget.ts:450-506)",
                                          "(packages/runtime/src/enforcement/budget.ts:461-473; enforcement/hooks.ts:174-205 sets none for the outer caps)")
fr = next(x for x in pf if x["title"].startswith("repoRefOf"))
fr["title"] = ("A project linked to a local folder sends its path to GitHub as owner/name, with the test token "
               "(repoRefOf)")
fr["evidence"] = (
    "packages/runtime/src/session/intake.ts:792-808 returns {owner:'fr4-work', name:'x'} for /home/frp/fr4-work/x "
    "(no isAbsolute check; 'C:/Users/me/x' is misread too). A linked folder's repos[0] is its absolute path "
    "(person-questions.ts:551-556). withPlannedFileWaits calls this.deps.gitHost.getFile(repo, path) "
    "(intake.ts:1304-1310); also :1385, :2006, :2024, :3275, :3308-3316 (a docs pull request on Approve of a first "
    "plan) and :3662. With a vault token, compose.ts:3095-3114 builds GitHubHost with it, so the requests to "
    "api.github.com/repos/fr4-work/<name> carry the person's token. compose.ts:3457 and loop/docs.ts:628 check "
    "isAbsolute for the same field.")
fr["by_owner_rule"] = ("token exposure (the test token goes to a repository other than forerunner-sandbox, a hard "
                       "rule) and misleads (the plan card waits for files that exist)")
fr["when"] = ("R0-15, a fix before step 4 (before R1-00, R2-04, R3b-01, R3b-04, R4-04, R5c and every other "
              "linked-folder project on a token profile)")
fl = next(x for x in pf if x["title"].startswith("Live critic calibration harness"))
fl["when"] = "R0-10, a fix before step 4 (test-only, red first with an offline unit assertion)"
pf.insert(3, {
    "title": "The model watch's USD 5 'Hard cap' is checked only before each observation",
    "evidence": ("packages/runtime/src/models/watch.ts:113-125 sets evalBudgetUsdMicro 5_000_000, commented 'Hard "
                 "cap ... Enforced in code'; guardEvalBudget (:1710-1719) runs only before each observation (:1088), "
                 "so one run can pass USD 5 by a whole observation; the CLI has no flag to limit targets or tasks "
                 "(watch-cli.ts:23-48) and LoopEvalRunner is built without maxTasks (compose.ts:4508-4529)."),
    "by_owner_rule": "minor (record): the comment promises more than the code does; the overrun is one observation",
    "before_step4": False,
    "when": "record; R3a-06's fallback stops by SIGINT after the coder baseline",
    "source_dimension": "costs",
})
log("verification.product_findings", "80% finding, repoRefOf finding, live-3 finding, model watch cap",
    "'when' set to R0-16, R0-15 and R0-10; the repoRefOf finding now names the token exposure; a model-watch cap "
    "finding added (minor, record)",
    "decisions 1-3; critic wrong[0] asked to name the exposure; found while checking R3a-06", CRITIC + "; " + LEAD)

# ====================================================================== never-cut text, must-haves
t = p["totals"]
t["never_cut"] = [s for s in t["never_cut"]]
t["never_cut"][1] = "the critic calibration gate: R0-10 (a fix before step 4), R3a-01, R3a-02, R3a-03"
t["never_cut"].append("fixes before step 4 (cost 0): R0-10, R0-15 (repoRefOf, a hard-rule guard), R0-16 (the 80% line), R0-17 (one build)")
t["never_cut"].append("planted controls: R1-00 (host route) and R3b-00 (container route); seeding fallback R3b-08 (only if R0-04(b) finds no route)")
for mh in t["must_have_trace"]:
    if mh["must"].startswith("coder 1.2.0"):
        mh["items"] = "R3a-06, R3b-05 (no-write bar gated by R1-00 and R3b-00)"
    if mh["must"].startswith("tester 1.3.0"):
        mh["items"] = "R3b-06 (no-write bar gated by R1-00 and R3b-00)"
    if mh["must"].startswith("a real model reads"):
        mh["items"] = "R4-02, R4-01 (+R6-W09 on Windows, record); R3b-00 shows the container watch fires"
    if mh["must"].startswith("the monthly cap"):
        mh["items"] = "R2-05 after R0-16 (+R6-W16b on Windows, cuttable)"
log("PLAN", "totals.never_cut, must_have_trace", "fix items and planted controls listed; gates named",
    "new never-cut items", LEAD + " 1-6")

# ====================================================================== money: outer bound
t["owner_total_usd"] = 100.0
t["spent_before_usd"] = 5.20
t["outer_bound_usd"] = 94.80
t["pause_rule"] = (
    "At USD 73 of step spend every paid run pauses and the owner is asked, with what is left (never-cut first) and "
    "its measured estimate; work goes on only within the limit he names, and nothing passes USD 94.80 (his USD 100 "
    "less the USD 5.20 spent before step 4).")
rep(t, "ledger_rule",
    "at USD 73 all paid work pauses and the owner is told what is left (never-cut first) with its measured estimate; work goes on only after he names the new limit (he said on 20 Dec: 'USD 73 is fine, more when needed').",
    "at USD 73 every paid run pauses and the owner is asked, with what is left (never-cut first) and its measured "
    "estimate; work goes on only after he names the new limit (he said on 20 Dec: 'USD 73 is fine, more when "
    "needed'), and nothing passes USD 94.80, the outer bound (USD 100 less the USD 5.20 spent before step 4).")
rep(t, "ledger_rule", "do not start past USD 73 (or the owner's new limit);",
    "do not start past USD 73 (or the owner's new limit, never past USD 94.80);")
log("PLAN", "totals.outer_bound_usd, spent_before_usd, owner_total_usd, pause_rule, ledger_rule",
    "outer bound USD 94.80 added; at USD 73 every paid run pauses and the owner is asked; nothing passes USD 94.80",
    "'more when needed' had no bound in the plan", CRITIC + " missing[1]; " + LEAD + " 9")

# ====================================================================== recompute runs and totals
items = I
for r in p["runs"]:
    ids = r["item_ids"]
    for x in ids:
        assert x in items, (r["id"], x)
    non_opt = round(sum(items[i]["cost_usd"] for i in ids if not items[i]["optional"]), 2)
    opt = round(sum(items[i]["cost_usd"] for i in ids if items[i]["optional"]), 2)
    r["items_planned_usd"] = non_opt
    r["optional_usd"] = opt
    r["usd"] = round(non_opt + r["retry_allowance_usd"], 2)
    r["stop_at_usd"] = round(1.5 * r["usd"], 2)
RUNS["R6"]["stop_at_usd"] = 10.0
assert RUNS["R3a"]["usd_range"] == "3.5-6"
RUNS["R3a"]["usd_range"] = "4.6-9.9"
log("R3a", "usd_range", "3.5-6 -> 4.6-9.9 (the sum of its items' ranges)",
    "the run's own figure, USD 6.62, lay outside its range", "v4 recompute of run figures")
all_run_ids = [x for r in p["runs"] for x in r["item_ids"]]
assert sorted(all_run_ids) == sorted(I.keys()), set(all_run_ids) ^ set(I.keys())
assert len(all_run_ids) == len(set(all_run_ids))

non_opt_items = [i for i in p["items"] if not i["optional"]]
planned = round(sum(i["cost_usd"] for i in non_opt_items if not i["conditional"]), 2)
conditional_usd = round(sum(i["cost_usd"] for i in non_opt_items if i["conditional"]), 2)
optional_usd = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
optional_conditional = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2)
retry = round(sum(r["retry_allowance_usd"] for r in p["runs"]), 2)
reserve = 15.0
run_order = [r["id"] for r in p["runs"]]
nc_ids = [i["id"] for i in sorted((i for i in p["items"] if i["never_cut"]),
                                  key=lambda it: (run_order.index(it["run"]), p["items"].index(it)))]
never_cut_usd = round(sum(I[x]["cost_usd"] for x in nc_ids), 2)
hours_runs = round(sum(r["hours"] for r in p["runs"]), 2)
hours_fixes = round(sum(f["hours"] for f in p["pre_step4_fixes"]), 2)
t["planned_usd"] = planned
t["conditional_usd"] = conditional_usd
t["retry_allowance_usd"] = retry
t["reserve_usd"] = reserve
t["planned_plus_reserve_usd"] = round(planned + conditional_usd + retry + reserve, 2)
t["optional_usd"] = optional_usd
t["optional_conditional_usd"] = optional_conditional
opt_ids = [i["id"] for i in p["items"] if i["optional"] and not i["conditional"]]
t["optional_note"] = (
    "Optional items (%s: CAL-1d, Podman on Linux and Windows, the Windows subscription) add about USD %.2f; X-10 "
    "(R6-22) adds about USD %.2f only if Q3 is yes. R6-21 (critic calibration on Windows) was dropped in v4."
    % (", ".join(opt_ids), optional_usd, optional_conditional))
t["margin_usd"] = round(73.0 - t["planned_plus_reserve_usd"], 2)
t["margin_to_outer_bound_usd"] = round(t["outer_bound_usd"] - t["planned_plus_reserve_usd"], 2)
t["never_cut_ids"] = nc_ids
t["never_cut_usd"] = never_cut_usd
t["hours_runs"] = hours_runs
t["hours_fixes"] = hours_fixes
t["hours"] = round(hours_runs + hours_fixes, 2)
cond_ids = [i["id"] for i in non_opt_items if i["conditional"]]
t["totals_note"] = (
    "planned_usd is the sum of cost_usd over non-optional, non-conditional items. conditional_usd (%s) and the "
    "runs' retry allowances (retry_allowance_usd) are counted on top in planned_plus_reserve_usd, as if they all "
    "run. never_cut_usd sums every never-cut item, R3b-08 (conditional) included. hours = hours_runs (the runs) + "
    "hours_fixes (pre_step4_fixes)." % ", ".join(cond_ids))
t["reserve_note"] = t["reserve_note"].replace(
    " and R6-W16 retries (about +1.5);",
    ", R6-W16 retries (about +1.5) and R3b-08's extra gen-site seedings if R3b-05 needs fresh projects (about +0.25);")
assert "R3b-08's extra" in t["reserve_note"]
t["hours_note"] = (
    "About %.2f hours of runs plus %.1f hours of fixes before step 4 (R0-10 2, R0-15 4, R0-16 6, R0-17 2.5) = about "
    "%.0f hours, plus about 4-6 hours per fix found during step 4 and its real-model re-check."
    % (hours_runs, hours_fixes, t["hours"]))
Q["Q10"]["question"] = (
    "Step 4 needs about %.0f hours of session time (about %.0f h of runs and %.1f h of fixes before the runs that "
    "meet them), plus about 4-6 hours per fix found during step 4 (and the weekly allowance may pause work until "
    "its reset on 27 Dec). Is it fine that the hand-over moves from about 23 Dec to about 29-31 Dec, or later if "
    "more fixes are needed?" % (t["hours"], hours_runs, hours_fixes))
log("Q10", "question", "hours %.0f (runs %.2f + fixes %.1f); hand-over about 29-31 Dec" % (t["hours"], hours_runs, hours_fixes),
    "fix hours were counted nowhere", CRITIC + " wrong[5]; " + LEAD + " 4")

p["overview"]["money"] = (
    "Cap USD 73, more when needed (you said so on 20 Dec): at USD 73 every paid run pauses and you are asked, with "
    "what is left and its measured estimate; nothing passes USD 94.80 (your USD 100 less the USD 5.20 spent before "
    "step 4). Every figure comes from the spend ledgers, never from an estimate: the app's own ledger, the test "
    "benches' ledgers and tests/live/spend.json. Planned about USD %.2f (plus USD %.2f conditional and USD %.2f "
    "retry allowances) plus USD %.0f kept back for re-runs = about USD %.2f, which leaves USD %.2f under USD 73 "
    "and USD %.2f under USD 94.80." % (planned, conditional_usd, retry, reserve, t["planned_plus_reserve_usd"],
                                       t["margin_usd"], t["margin_to_outer_bound_usd"]))

CAL = (
    "21 Dec: R0-10 (the live-3 fix, about 2 h) first, then R0 on a08c9618 (Desktop app run 50646573290), then R3a "
    "from the R0-10 commit; R0-15 (repoRefOf) and R0-16 (the 80% line) start, red first. 22 Dec: R1 lines 1-28 on "
    "a08c9618 (not R1-00); R0-15 and R0-16 reviewed, joined with R0-10, every suite, push, CI and the Desktop app "
    "run (R0-17). 23 Dec: R0-17 installs that build on Linux (identity check, ids.json), then R1-00, R2 and R3b "
    "(R3b-00 first). 24 Dec: R4, R5a, R5b, R5c. Windows on the day you name (Q1), installing desktop-windows-latest "
    "of the Desktop app run of the commit Linux tested. R7's judging and sorting after the last run; fixes found in "
    "step 4; hand-over about 29-31 Dec (Q10). If R0-17 is not green by 23 Dec, R5a and R5b (benches without the "
    "test token) go ahead and every run on fr-4 that meets a fix waits. Session time can pause when the weekly "
    "Claude Code allowance runs low (it resets Sunday 27 Dec about 05:00 UTC). Allowance rule: read the weekly "
    "allowance before each run and start a run only if its hours x 1.5 points stay under 88%. At 88%, finish the "
    "current item, press Stop all, quit the app from the tray, stop dockerd, Xvfb and Chromium, and write the "
    "ledger line; on Windows ask the owner to quit Forerunner. After the reset, check that the ledger gained no row "
    "during the pause, then go on. Under pressure, run the owner's must-haves first (R2-01, R2-05, R0-10, "
    "R3a-01..03, R3a-06, R3b-00, R3b-01, R3b-05, R3b-06, R4-01, R4-02, then R6-W16 on the PC) and put R7's "
    "multi-agent judging after the runs. Last week 66.6 h of continuous work reached 96% (13 Dec 05:13 to 15 Dec "
    "23:52), so about 64 h to 92%; app sessions keep spending while the Claude Code session is paused.")
t["calendar"] = CAL
log("PLAN", "totals.calendar, hours, hours_runs, hours_fixes, hours_note",
    "calendar places R0-10 first, R0-15/R0-16 on 21-22 Dec, R0-17 on 22-23 Dec, R1-00 and R2/R3b on 23 Dec; "
    "hours %.2f = runs %.2f + fixes %.1f" % (t["hours"], hours_runs, hours_fixes),
    "the calendar ignored the fixes", CRITIC + " wrong[5]; " + LEAD + " 4")

# draft items
p["draft_items"] = [i["id"] for i in p["items"] if i["status"] == "draft"]

# ====================================================================== checks
assert all(AB.match(i["cost_range"]) for i in p["items"])
assert all(i["platform"] in ("linux", "windows", "linux, windows") for i in p["items"])
assert "R6-21" not in [x for r in p["runs"] for x in r["item_ids"]] + [x for f in cov["features"] + cov["sources"] for x in f["step4_items"]] + [x["item"] for x in p["windows"]["items_by_option"]] + p["draft_items"] + [c["items"] for c in t["cut_order"]]
assert "R6-21" not in json.dumps(p["runs"]) + json.dumps(p["windows"])
for f in cov["features"]:
    for x in f["step4_items"]:
        assert x in I, (f["feature_id"], x)
for s in cov["sources"]:
    for x in s["step4_items"]:
        assert x in I, (s["source_id"], x)
for c in t["cut_order"]:
    for tok in re.findall(r"R\d[a-c]?-W?\d+b?", c["items"]):
        assert tok in I, tok
for x in nc_ids:
    assert I[x]["never_cut"]
txt_items = json.dumps(p["items"]) + json.dumps(p["runs"]) + json.dumps(p["questions"]) + json.dumps(p["windows"])
assert "Q14" not in txt_items, [i["id"] for i in p["items"] if "Q14" in json.dumps(i)]
assert "seed branch" not in txt_items
assert "50646573290" not in json.dumps(p["windows"]) + json.dumps(I["R6-W01"])
assert "Expected and not a finding" not in txt_items
for it in p["items"]:
    for k in ("covers", "from", "sources"):
        assert isinstance(it[k], list), (it["id"], k)

p["verification"]["v4"] = {
    "date": "2026-12-20",
    "commit_checked": "a08c96180b6100f772b38f79de745bc7de1b0ddf",
    "inputs": ["journal wf_83645ba6-7c8 last line (completeness critic: 8 missing, 9 wrong)",
               "the session lead's decisions 1-10"],
    "applied": APPLIED,
}
json.dump(p, open(DST, "w"), indent=1, ensure_ascii=False)
json.load(open(DST))
print("wrote", DST)
print(json.dumps({k: t[k] for k in ("planned_usd", "conditional_usd", "retry_allowance_usd", "reserve_usd",
                                    "planned_plus_reserve_usd", "margin_usd", "margin_to_outer_bound_usd",
                                    "optional_usd", "optional_conditional_usd", "never_cut_usd", "hours_runs",
                                    "hours_fixes", "hours", "outer_bound_usd")}, indent=1))
print("never_cut_ids", len(nc_ids))
print("applied", len(APPLIED))
for r in p["runs"]:
    print(r["id"], r["usd"], r["items_planned_usd"], r["retry_allowance_usd"], r["optional_usd"], r["stop_at_usd"], r["hours"], r["usd_range"])
