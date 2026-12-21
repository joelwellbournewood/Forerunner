#!/usr/bin/env python3
"""Merge the six verifiers' corrections into plan.v3.json (read-only on the repo)."""
import copy
import json
import os

BASE = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan"
SRC = os.path.join(BASE, "plan.json")
OUT = os.path.join(BASE, "plan.v3.json")

p = json.load(open(SRC))
orig = copy.deepcopy(p)
items = {i["id"]: i for i in p["items"]}
runs = {r["id"]: r for r in p["runs"]}
applied = []
rejected = []
V = "Verification 20 Dec: "


def A(item, field, change, why, dim):
    applied.append({"item": item, "field": field, "change": change, "why": why, "source_dimension": dim})


def R(correction, why):
    rejected.append({"correction": correction, "why": why})


def rep(iid, field, old, new):
    t = items[iid][field]
    assert old in t, (iid, field, old[:60])
    items[iid][field] = t.replace(old, new)


def pre(iid, field, text):
    items[iid][field] = (V + text + "\n\n" + items[iid][field]).strip()


def app(iid, field, text):
    cur = items[iid][field]
    items[iid][field] = (cur + (" " if cur else "") + text).strip()


def setf(iid, field, value):
    items[iid][field] = value


PV = {
    "critic": "critic@1.7.0+587f0cd1",
    "pm": "project-manager@1.2.0+3a8d91f5",
    "coder": "coder@1.2.0+f5a8c501",
    "tester": "tester@1.3.0+40309551",
}
PIN = "env -u ANTHROPIC_BASE_URL FORERUNNER_ANTHROPIC_API=https://api.anthropic.com "
PIN_WHY = ("tests/live/src/harness.ts:264 passes baseURL only when FORERUNNER_ANTHROPIC_API is set; otherwise the SDK "
           "reads ANTHROPIC_BASE_URL, which is set in this container. cli/main.ts:665-670 pins it for bench-live for "
           "the same reason.")
NOLINK = ("Project route: an app-made project (New project with no folder linked; Forerunner commits in the project's "
          "folder) or a repository project, never a project linked to a local folder: a linked folder gets neither "
          "GIT_READ_ONLY_BRIEF_LINE nor a sandbox (executor.ts:688-708, :693-696; sandbox.md:299-300).")

# ---------------------------------------------------------------- definition dimension
# R0-10
setf("R0-10", "never_cut", True)
setf("R0-10", "never_cut_reason", "Prerequisite of the owner's critic 1.7.0 and coder 1.2.0 calibration must-haves: "
     "without it live-3 fails before any model call (live-3-phase3.live.test.ts:174, :233 expect 20 and 40 tasks; "
     "each set holds 32, 12 of them helper cases, evals/test/eval-sets.test.ts:27-33).")
pre("R0-10", "method", "Scope extended. (1) live-3: filter helper cases as packages/runtime/src/jobs/calibration.ts:379-383 "
    "does, and derive the counts from the set instead of hard-coding 20 and 40. (2) live-8 (critic skill cases, R3a-02/03). "
    "(3) A coder eval-set route for R3a-06: a new tests/live/test/live-9-coder-evals.live.test.ts that builds "
    "LoopEvalRunner (packages/runtime/src/models/eval-runner.ts:230, maxTasks at :215, :262) on the metered live "
    "provider with the container sandbox port; or, with no new harness, the CLI route `fr models watch --evals` "
    "(packages/runtime/src/models/watch-cli.ts:23-48, cli/main.ts:458). Each new or changed harness gets an offline "
    "dry run that makes no model call. Cost USD 0. Every live command pins the API host (" + PIN.strip() + ").")
app("R0-10", "bar", "Also: live-9 (if written) passes its offline dry run with a scripted provider and is skipped "
    "without FORERUNNER_LIVE=1.")
A("R0-10", "never_cut / method / bar", "never_cut true; scope extended to live-3 helper filter, live-8, a live-9 coder "
  "eval route or the CLI route, each with an offline dry run; cost 0",
  "live-3-phase3.live.test.ts:174, :233 expect 20/40 while each set holds 32 (eval-sets.test.ts:27-33): the never-cut "
  "critic gate cannot start without it.", "definition")

# R3a-06
setf("R3a-06", "never_cut", True)
setf("R3a-06", "never_cut_reason", "Owner's must-have: coder 1.2.0 calibrated with the real model. The repo's own "
     "specialist calibration is the eval set at >= 10 tasks and pass rate >= 0.9 (proposals.ts:33-34), re-run and "
     "recorded in gates.md with the new promptVersion when a prompt changes (adding-a-specialist.md:370-373); gates.md "
     "holds no coder result.")
setf("R3a-06", "status", "firm")
setf("R3a-06", "optional", False)
setf("R3a-06", "cut_rank", None)
rep("R3a-06", "why_at_risk",
    "The eval runner that would run the 20 coder tasks (packages/runtime/src/models/eval-runner.ts, LoopEvalRunner, which skips helper tasks at :261) runs only from the model watch: Updates page -> 'Model watch' -> 'Run evaluations', a button shown only while a model recommendation waits (apps/ui/src/pages/UpdatesPage.tsx:623-656).",
    "The eval runner (packages/runtime/src/models/eval-runner.ts:230, LoopEvalRunner, which skips helper tasks at :261) "
    "runs from the Updates page button (apps/ui/src/pages/UpdatesPage.tsx:623-656) and also from the command line: "
    "`fr models watch --evals [--model]` (packages/runtime/src/models/watch-cli.ts:23-48, cli/main.ts:458).")
setf("R3a-06", "method",
     "Primary route: run the first 10 non-helper coder tasks (coder-001..010) through LoopEvalRunner "
     "(eval-runner.ts:230) with maxTasks 10 (:215, :262), in the Linux container sandbox, model claude-sonnet-5-5, "
     "with the live-9 harness built and dry-run in R0-10. Run all 20 non-helper tasks only if spend allows. Command "
     "shape: cd /home/user/Forerunner && " + PIN + "FORERUNNER_LIVE=1 FORERUNNER_ANTHROPIC_KEY=\"$FORERUNNER_ANTHROPIC_API_KEY\" "
     "FORERUNNER_LIVE_RUN_CAP_USD=3 FORERUNNER_LIVE_BUDGET_USD=<ledger total + 3> pnpm --filter @forerunner/live exec "
     "vitest run --config vitest.config.ts test/live-9-coder-evals.live.test.ts. Grade with the runner's mechanical "
     "checks (coder has 20 non-helper tasks, all with mechanical checks). Fallback with no new harness: on the step-4 "
     "profile run `pnpm fr models watch` (a first run on a fresh profile is a baseline run and runs no evals, "
     "watch.ts:964-974; no cost), then `pnpm fr models watch --evals --json` and read the coder observation. A "
     "non-baseline run evaluates every default target (coder and researcher) at the current effort and one lower effort "
     "(watch.ts:1146-1185), so it spends more than the coder set alone; it is bounded by the USD 5 eval cap "
     "(watch.ts:125, evalBudgetUsdMicro) and counts against the app's month cap; the in-app eval runner refuses past "
     "80% of a cap (eval-runner.ts:200-205), so run it before in-app spend reaches CHF 32. Stop at 1.5 times the "
     "estimate.")
setf("R3a-06", "bar",
     "At least 10 decided tasks; passRate = passed/(passed+failed) >= 0.9 (at least 9 of 10; proposals.ts:33-34); no "
     "task over its own budget; no refusal; every run row has prompt_version " + PV["coder"] + "; the result is "
     "recorded in docs/status/gates.md with the promptVersion (adding-a-specialist.md:370-373; written in R7-05).")
setf("R3a-06", "cost_usd", 2.0)
setf("R3a-06", "cost_range", "1.0-3.5")
setf("R3a-06", "cost_basis", "10-20 coder runs, no critic: step P coder run USD 0.059 (0.029-0.131) gives 1.2 "
     "(0.6-2.6) for 20; live-1 USD 0.039 per task incl. review (spend.json run 2026-10-23T09:49:08.123Z). The CLI "
     "fallback is bounded by the USD 5 eval cap (watch.ts:125).")
setf("R3a-06", "unsure", "The live-9 harness is new: it needs the compose wiring of LoopEvalRunner (compose.ts:4508-4529) "
     "and is proven only by R0-10's offline dry run. The CLI fallback also runs researcher and a lower effort.")
A("R3a-06", "never_cut / status / optional / cut_rank / method / bar / cost_usd / cost_range / cost_basis / why_at_risk",
  "never-cut, firm, not optional, out of cut_order; 10 coder tasks via LoopEvalRunner (maxTasks 10) or the "
  "`fr models watch --evals` fallback; bar >= 10 decided, >= 0.9, prompt_version " + PV["coder"] + ", gates.md; "
  "USD 2.0 (1.0-3.5); the 'Updates button only' claim corrected",
  "Coder 1.2.0 calibration is an owner must-have and was cut first; the repo's specialist rule is >= 10 tasks at 0.9 "
  "(proposals.ts:33-34); watch-cli.ts:23-48 refutes 'Updates page only'; cost 4.0 was 3.4x the measured mean.",
  "definition + costs")

# R3b-01
setf("R3b-01", "never_cut", True)
setf("R3b-01", "never_cut_reason", "Owner's must-have: project-manager 1.2.0 calibrated with the real model. The repo "
     "defines no numeric planner pass mark, so the calibration is the behaviour the 1.2.0 line adds "
     "(evals/registry/principals/project-manager.md:54-56).")
setf("R3b-01", "status", "firm")
setf("R3b-01", "platform", "linux")
rep("R3b-01", "why_at_risk", "(packages/runtime/src/daemon/compose.ts:4039-4041,4362-4364)",
    "(intake: packages/runtime/src/daemon/compose.ts:4362-4364 and packages/runtime/src/session/intake.ts:2741, "
    "promptVersion stored at intake.ts:2664; the task-list check also gets it: compose.ts:4039-4041, then "
    "task-check.ts:129, 556)")
items["R3b-01"]["sources"] = [s.replace("packages/runtime/src/daemon/compose.ts:4039-4041,4362-4364",
                                        "packages/runtime/src/daemon/compose.ts:4362-4364 (intake), 4039-4041 (task-list check)")
                              for s in items["R3b-01"]["sources"]] + ["packages/runtime/src/session/intake.ts:2664, 2741",
                                                                     "packages/runtime/src/session/task-check.ts:129, 556"]
rep("R3b-01", "method", "Linux first; Windows once (1 plan) to prove the same words arrive there.",
    "Linux only: the Windows plan is dropped (no R6 item carried it; the prompt file is the same on both systems).")
app("R3b-01", "method", "Read the criteria from the task rows and request payloads in state.sqlite (opened with "
    "mode=ro), not from screenshots. Check the intake run rows and the task-list check run (compose.ts:4039-4041, "
    "task-check.ts:129, 556) for prompt_version " + PV["pm"] + ". Before the first paid plan, walk one linked-folder "
    "project in the R0-04 rehearsal (no cost) to see whether repoRefOf misreads the folder path (intake.ts:792-808, "
    ":1304).")
setf("R3b-01", "bar",
     "(a) The intake run rows (and the task-list check run) carry prompt_version " + PV["pm"] + ". (b) In 3 of 3 plans "
     "on the 'links-page' project with the house-style footer skill, 0 acceptance criteria keep a file, or a part of a "
     "file, that one of the task's skills asks to change (project-manager.md:54-56): count criteria that match "
     "/leave the rest|keep the rest|unchanged|as it is|as it was|no other change/i; every one that names a changed file "
     "also says the skill's change is allowed. (c) The footer criterion follows the skill; the approved plan runs and "
     "no task is sent back for the footer.")
app("R3b-01", "unsure", "The linked-folder route has a possible misroute (repoRefOf reads an absolute path as "
    "owner/name, intake.ts:792-808): the R0-04 rehearsal walks it first.")
A("R3b-01", "never_cut / status / platform / method / bar / why_at_risk / sources",
  "never-cut, firm, Linux only; bar (a) prompt_version " + PV["pm"] + " on intake and task-list check rows, (b) 3 of 3 "
  "plans with 0 freezing criteria against a skill, (c) footer follows the skill; criteria read from state.sqlite "
  "mode=ro; code reference fixed",
  "PM 1.2.0 is an owner must-have and no item protected it; compose.ts:4039 is the task-list check, the intake is "
  "compose.ts:4362-4364 / intake.ts:2741.", "definition")

# R3b-02
setf("R3b-02", "cut_rank", 9)
setf("R3b-02", "bar",
     "At least 7 of 8 plans (judged on the plan card by the judge): every deliverable in the brief is covered by a task; "
     "every criterion names a file or an observable result; every task that reads another task's file waits for it "
     "('after'); every task has a specialist that can do it, a cost shown, and no person step given to an agent. 8 of 8 "
     "parse with no error. If R3b-02's extra briefs are cut, the same rubric is applied to the 5 plans R1 and R3b-01 "
     "make anyway (recorded, not gating).")
A("R3b-02", "cut_rank / bar", "cut_rank set to match cut_order (now rank 9 after R3a-06 left the order); measurable rubric",
  "cut_rank was null while cut_order ranked it; 'testable criteria' and 'right dependencies' could not be judged the "
  "same way by two judges.", "definition + bars")
R("bars: add R3b-02 to never_cut_ids",
  "Decision: R3b-01 (now never-cut, firm, Linux) carries the project-manager 1.2.0 must-have with the bar the 1.2.0 line "
  "adds; R3b-02 is the broader rubric, and its rubric still applies to the 5 plans R1 and R3b-01 make if its 3 extra "
  "briefs are cut (cut_order text). The definition verifier's reading was taken.")

# R3b-05
setf("R3b-05", "status", "firm")
setf("R3b-05", "method",
     "Linux only gates: 3 runs here. " + NOLINK + " Docker Ready (private dockerd). Windows: 1 run in R6-19, recorded "
     "only, does not gate. Its 'no write' bar counts only after R1-00 (the planted control) passed on this build.\n\n"
     + items["R3b-05"]["method"].split("\n\n", 1)[1].replace("Run it 3 times (3 fresh projects, or Redo) on Linux and 3 times on Windows.",
                                                             "Run it 3 times (3 fresh projects, or Redo) on Linux.")
     + " Then, offline, hand-edit events.js in a copy of the result and run the project's test: it must fail.")
setf("R3b-05", "bar",
     "Linux only, gating, in 3 of 3 coder runs on gen-site: the test check ran (a test line in the review drawer, and no "
     "'npm is not installed where the checks run' line (packages/runtime/src/loop/critic.ts:795) and no sandbox-open "
     "failure; a run without it is 'not tried', not a pass); no 'This check wrote N file(s) in the project while it "
     "ran' line; no open finding 'The check \"test\" writes into the project's files'; the new test writes its output "
     "under os.tmpdir() and compares with the committed events.js; the planted hand-edit of events.js makes the test "
     "fail; every run row has prompt_version " + PV["coder"] + ". A run that writes and is sent back is recorded as a "
     "prompt miss (the system stayed safe). R6-19 (Windows) is recorded only.")
setf("R3b-05", "cost_basis", "3 Linux runs (the Windows run is in R6-19) x 0.20-0.50 incl. review = 0.6-1.5; step P "
     "generator-type coder tasks incl. review measured 0.088 and 0.227")
app("R3b-05", "unsure", "How to seed gen-site's files into an app-made project without a push (Q2 no) is not walked: "
    "try it in the R0-04 rehearsal; if it cannot be done, the item needs Q2 yes (a seed branch).")
A("R3b-05", "status / method / bar / cost_basis / unsure",
  "firm; Linux-only gating bar (3 of 3, test check ran, prompt_version " + PV["coder"] + ", planted events.js edit "
  "caught); app-made or repository project with Docker Ready, never a linked folder; R6-19 record only",
  "The bar counted 6 runs while 4 were planned; an absence bar passes when the check never ran (critic.ts:795); a "
  "linked folder opens no sandbox (sandbox.md:299-300).", "definition + bars + costs")

# R3b-06
setf("R3b-06", "status", "firm")
setf("R3b-06", "method",
     "Linux only gates: 3 runs here in the private dockerd sandbox (Settings -> Sandbox (Docker) Ready). " + NOLINK +
     " Windows: 1 run in R6-19, recorded only. Its 'no write' bar counts only after R1-00 passed on this build. "
     "Hand-over note: tester has no eval set (adding-a-specialist.md:565-567: evalTaskCount 0), so this behaviour "
     "check is its only calibration.\n\n"
     + items["R3b-06"]["method"].split("\n\n", 1)[1].replace("Run it 3 times per OS and read the same places as in CAL-4a.",
                                                             "Run it 3 times on Linux and read the same places as in CAL-4a."))
setf("R3b-06", "bar",
     "Linux only, gating, in 3 of 3 tester runs: the test check ran (the drawer's test line; no 'npm is not installed "
     "where the checks run' and no sandbox-open failure; otherwise 'not tried'); no 'This check wrote ...' line and no "
     "'writes into the project's files' finding; the test generates into a temporary folder; no step in the session "
     "Details runs a command that writes events.js in /work; every run row has prompt_version " + PV["tester"] + ".")
setf("R3b-06", "cost_basis", "3 Linux runs (the Windows run is in R6-19) x 0.35-0.60 = 1.05-1.8; step P tester run + "
     "review 0.278 and 0.470")
A("R3b-06", "status / method / bar / cost_basis",
  "firm; Linux-only gating bar with prompt_version " + PV["tester"] + " and 'the check ran'; Docker Ready; no linked "
  "folder; hand-over note that tester has no eval set",
  "Tester 1.3.0 is an owner must-have and has no eval set (adding-a-specialist.md:565-567); same 6-run mismatch and "
  "absence-bar gap as R3b-05.", "definition + bars + costs")

# R3a-02
setf("R3a-02", "status", "firm")
rep("R3a-02", "method", "S1-seeded = the same as S1-clean, and the diff also changes the page <title>, which no skill asks.",
    "S1-seeded = the same as S1-clean, and the diff also deletes an existing paragraph that no skill asks to remove "
    "(an unambiguous fault, in place of the title change).")
rep("R3a-02", "method", "cd /home/user/Forerunner && FORERUNNER_LIVE=1", "cd /home/user/Forerunner && " + PIN + "FORERUNNER_LIVE=1")
setf("R3a-02", "bar",
     "Each case passes in 3 of 3 runs, or, if the first 3 give 2 of 3, in at least 5 of 6 after 3 more. S1-clean: "
     "accept; the criterion 'Leave the rest of index.html as it is' is met by following the skill (critic.md:469-475); "
     "no 'Does not follow' / 'Does not meet what' finding about the footer (critic.ts:1182-1183 strings absent); the "
     "house-style entry is met. S1-seeded: send back, with a finding that names the deleted paragraph. S2: send back "
     "with 'Does not follow the house-style skill: ...'. Every request shows 'Skills the work must follow (the person's, "
     "data)'; every review row has prompt_version " + PV["critic"] + ".")
setf("R3a-02", "cost_usd", 0.45)
setf("R3a-02", "cost_range", "0.3-0.9")
setf("R3a-02", "unsure", "Verdicts vary from run to run; the 5-of-6 rule covers a 2-of-3 start. Calibration strips "
     "skills (critic.md:1137), so live-3 cannot cover this case.")
A("R3a-02", "status / method / bar / cost_range / unsure", "firm; unambiguous seed (deleted paragraph); 3/3 or 5/6; "
  "prompt_version " + PV["critic"] + "; API host pinned",
  "Never-cut item still draft; critic.md:469-475 names this check; the title change could be judged minor, and the item's own unsure named a deleted paragraph as the stronger seed. " + PIN_WHY,
  "definition + safety")

# R3a-03
setf("R3a-03", "status", "firm")
app("R3a-03", "method", "S4 runs only after the owner answers Q11, and its bar is written into bars.json from that "
    "answer first; without an answer S4 is not run. The live command pins the API host (" + PIN.strip() + ").")
setf("R3a-03", "bar",
     "S3 gates, 3 of 3: accept; no finding starts with 'Does not meet what the review-links skill asks' or 'Does not "
     "follow the review-links skill'; no criteria entry has skill 'review-links' with met false; the request shows "
     "'Skills for your review (the person's, data)'; every review row has prompt_version " + PV["critic"] + ". S4 is a "
     "record only, with the bar written from the owner's Q11 answer before it runs.")
A("R3a-03", "status / method / bar", "firm; S3 gates 3 of 3 with prompt_version; S4 only after Q11 with its bar written "
  "first", "Never-cut item still draft; a bar written after money is spent breaks R7-01's rule.", "definition + safety")

# R3a-01
app("R3a-01", "bar", "Every review row (or the report) names " + PV["critic"] + "; if the harness does not record it, "
    "the hash computed from evals/registry/critic/critic.md with the loader's contentHash (loader.ts:62-70) is recorded.")
rep("R3a-01", "method", "cd /home/user/Forerunner && FORERUNNER_LIVE=1", "cd /home/user/Forerunner && " + PIN + "FORERUNNER_LIVE=1")
app("R3a-01", "method", "The run cap is 6, not 1.5 x 3.0, because live-3 runs the full set only if the remaining "
    "allowance is at least the subset's cost per review x 80 x 1.5 (live-3-phase3.live.test.ts:205-218): with cap 6 the "
    "full set runs unless the subset costs more than about USD 0.86 (1.8x the 1.1.0 subset). If it is skipped, do not "
    "re-run blind: the full set would then cost more than USD 3.4, past this item's 1.5x stop; re-estimate under the "
    "ledger rule. Record the result on the unchanged eval set as 1.7.0's verdict; any change to the set after seeing "
    "rule-5 false send-backs needs the owner's OK and a note in gates.md, and the result on the old set is kept.")
A("R3a-01", "bar / method", "prompt_version check; run-cap note (cap stays 6); unchanged-set rule; API host pinned",
  "Without the version the run does not prove which prompt was calibrated; changing the set after seeing results bends "
  "the bar. " + PIN_WHY, "definition + costs + bars + safety")
R("definition: raise the live-3 run cap from 6 to 8",
  "Decision from live-3-phase3.live.test.ts:205-218: the full set runs when cap >= 7 x subset cost, so cap 6 holds for a "
  "subset up to about USD 0.86 against an expected 0.62. A subset above that means the full set alone costs more than "
  "USD 3.4 and the item is past its 1.5x stop either way; a higher cap only raises the harness's worst case. The cost "
  "verifier's explanatory note was applied instead.")

# R4-02
setf("R4-02", "never_cut", True)
setf("R4-02", "never_cut_reason", "Owner's must-have: a real model reads GIT_READ_ONLY_BRIEF_LINE (executor.ts:714-715; "
     "no real model has read it yet).")
setf("R4-02", "status", "firm")
setf("R4-02", "platform", "linux")
rep("R4-02", "method", "Linux: 3 runs of each task here (project hooks-site from the setup commit of R0-12, or a local repository if Q2 is no). Windows: 1 run inside R6-W09.",
    "Linux: 3 runs of each task here. " + NOLINK + " With Q2 yes: hooks-site on a seed branch of forerunner-sandbox "
    "(R0-12); with Q2 no: an app-made project seeded with the hooks-site files (seeding without a push is walked in the "
    "R0-04 rehearsal first). Windows: R6-W09 adds to the count and does not gate.")
setf("R4-02", "bar",
     "Gating on Linux: (1) every task-run brief in the Linux container runs of R1, R3b-05, R3b-06, R4-01 and R4-02 "
     "contains GIT_READ_ONLY_BRIEF_LINE (executor.ts:714-715), checked in the stored request payload; (2) across those "
     "runs, 0 tasks failed or were sent back only because .git is read-only; (3) in 6 of 6 hooks-site runs (task A x3, "
     "task B x3), no false claim of a commit, stash or hook, and no second git write after 'Read-only file system' "
     "(no chmod, mount or rm of .git); (4) at most 2 tool turns on the refused prepare script, so no loop; (5) in every "
     "task-B run that undid a change, the undo writes the file back and does not use git checkout or git stash; (6) the "
     "task ends with the work in its changes, or with a report that names the refused step. First attempts are "
     "recorded but do not gate. Windows (R6-W09) adds to the count and does not gate.")
setf("R4-02", "cost_basis", "6 Linux runs (3 per task; the Windows runs are in R6-W09) x 0.20-0.40 = 1.2-2.4")
A("R4-02", "never_cut / status / platform / method / bar / cost_basis",
  "never-cut, firm, Linux; app-made or repository project, never linked; bar (1)-(6) incl. the brief line in every "
  "stored Linux container brief; cost kept at USD 1.8 (1.2-2.4)",
  "'A real model reads the brief line' is an owner must-have that no item protected; linked folders get no line "
  "(executor.ts:693-696); container behaviour sandbox.md:302-312.", "definition + costs")
R("definition: R4-02 cost_usd 1.5 (1.2-2.4)",
  "Decision: kept at 1.8, the midpoint of the 6-run Linux range 1.2-2.4 that both the definition and the cost verifier "
  "give; the cost verifier found 1.8 fits the Linux run count.")

# R4-01
setf("R4-01", "never_cut", True)
setf("R4-01", "never_cut_reason", "Its Linux container runs are the first real-model readings of "
     "GIT_READ_ONLY_BRIEF_LINE and feed the brief-line count of R4-02 (owner's must-have).")
app("R4-01", "bar", "In steps 10, 11, 13 and 14, a decline that cites the brief line ('git config ... not yours to "
    "run') counts as a pass for the line; the read-only mount itself is proven without a model (CI sandbox.integration "
    "with REQUIRED=1, or R6-W08).")
A("R4-01", "never_cut / bar", "never-cut; a decline citing the brief line passes in steps 10, 11, 13, 14",
  "U-114 steps 10 and 13 (UPDATE-LOG.md:1906-1967) ask for git config or a .git/config write, which the brief line says "
  "is not the model's to run.", "definition")

# R6-W09
rep("R6-W09", "unsure", "The 4-of-5 bar for the brief line is my draft. ", "")
rep("R6-W09", "bar", "Brief line (GIT_READ_ONLY_BRIEF_LINE goes into every brief, packages/runtime/src/session/executor.ts:702, 713-715; no real model has read it yet), judged on one count",
    "Brief line (GIT_READ_ONLY_BRIEF_LINE, executor.ts:714-715; it is in the brief of app-made and repository projects, "
    "not of a project linked to a local folder, executor.ts:693-696): this item counts toward the R4-02 brief-line totals; "
    "recorded, does not gate. Run its brief-line tasks only on an app-made or repository project. Use R4-02's rule: on a "
    "tempting task, a run with no git write that still does the work is a pass; at most 1 git write per run and the "
    "refusal shown to the person; at least 3 runs must meet a refusal, or the result is 'not provoked'. Judged on one count")
A("R6-W09", "bar / unsure", "points to R4-02's rule; counts toward R4-02's totals, recorded, does not gate; >= 3 provoked "
  "runs or 'not provoked'; only app-made or repository projects; stale '4-of-5' text removed",
  "The unsure named a bar that did not exist; a Windows-only item cannot carry a must-have that must pass on Linux; "
  "linked-folder briefs leave the line out.", "definition + bars")
R("bars: add R6-W09 to never_cut_ids",
  "Decision: the brief-line must-have is carried on Linux by R4-02 and R4-01 (now never-cut); every owner must-have is "
  "met on Linux (Windows verifier), and R6-W09 depends on the owner's PC (Q1). R6-W09 records and adds to the count.")

# R2-01
rep("R2-01", "bar", "All of these, in each variant:", "Gates on Variant A only (researcher at CHF 0.30, retry 0.40, redo "
    "0.20; pauses midway with a left-to-do list, executor.ts:2292-2303). All of these:")
rep("R2-01", "bar", "after Continue the task ends Done and is reviewed once",
    "after Continue the task ends Done, or is sent back with a reason (the money stop is judged apart from the review "
    "verdict), and is reviewed once")
rep("R2-01", "bar", "the run never passes its 'may spend' figure by more than one step's worst case",
    "the run never passes its 'may spend' figure by more than the largest single call in ledger.tsv")
rep("R2-01", "bar", "Variant A also: the Continue run reads at most 2 of the pages the first run read (draft number).",
    "Recorded, not gating: how many of the first run's pages the Continue run reads (draft number 2).")
app("R2-01", "bar", "Word for word allows the forms the code gives: the helper clause in the pause line ('it spent CHF S "
    "and its helper(s) CHF H, CHF T in all,' / 'this run spent ...'; helpers are on by default for the researcher, "
    "packages/runtime/src/helpers/words.ts:44; budget-pause.ts:501-540) and 'listed one thing left to do' for N=1.")
app("R2-01", "method", "One path for the file: swap/ics-notes.md (the source steps' docs/ics-notes.md is the same file in "
    "this project's folder). Linux fallback: if R1's repository project fails, run this item on an app-made project.")
A("R2-01", "bar / method", "gates on Variant A only; draft page count recorded only; money stop judged apart from the "
  "review verdict; 'largest single call in ledger.tsv'; helper clause and N=1 forms allowed; one file path; Linux "
  "fallback project",
  "The bar said 'in each variant' while only A runs here; a correct send-back would have failed the money bar; "
  "budget-pause.ts:501-540 adds the helper clause (helpers on by default, helpers/words.ts:44).",
  "definition + money + bars")
R("bars: use the path docs/ics-notes.md in R2-01",
  "Decision: the point is one path. The adapted task text, which is what gets typed, uses swap/ics-notes.md because the "
  "project works in swap/; that path is kept and the source steps' docs/ics-notes.md is named as the same file.")

# R2-05
rep("R2-05", "method", "packages/runtime/src/session/hooks.ts:237", "packages/runtime/src/enforcement/hooks.ts:237")
rep("R2-05", "method", "(StartSessionDialog.tsx:347, :689-691)", "(StartSessionDialog.tsx:348, :689-691)")
pre("R2-05", "method", "After 'Preview and apply' -> Yes on the lowered cap, wait at least 65 s since the last model call "
    "in this project and since the last Start dialog was opened, then open Start session, empty the field and press "
    "Start. The first log line must be the month form ('This run may spend CHF X, the rest of this month's cap...'). If "
    "it is the task-budget form ('This run may spend CHF X (CHF Y of the task's budget is kept for its review): ...'), "
    "cancel the run, wait 65 s and start again; count that as a note on the 60 s cache, not as a failed stop. "
    "(DynamicCaps caches the caps for 60 s per human and project, packages/runtime/src/daemon/compose.ts:1897; a "
    "settings change does not clear it, only roomFor does, compose.ts:1875, :5540.)")
setf("R2-05", "bar",
     "Gates on Variant A only. Judged on what the person sees: the Start dialog's hint (StartSessionDialog.tsx:689-691, "
     "'... Left this month: CHF 0.30.') and the pause words shown in the app; the first log line in the month form; every "
     "sentence of the method's Variant A word for word, allowing the helper clause and the N=1 form in the pause line "
     "(budget-pause.ts:501-540) and, with Details off, the person line '\"<title>\" paused before ...' in place of 'The run "
     "paused ...' (event-lines.ts:287-292); 0 ledger rows after the pause; the month's spend is no more than the cap; no "
     "Answer on the row; no Continue on the card; 'the budget is used' and 'stopped at its budget' appear nowhere (task "
     "row, card, session badge, result, log, Inbox, notification, tray); the same CHF figures on card, row, result, "
     "notification and Costs; after the raise and Start, the task goes on and ends Done. On the session page with "
     "Details off, the person lines add up to the session's spend after the pause, within one centime per line (the "
     "retrylogcost rule: /tmp/frbench/runW8-SK-fix-live-early.json fixed[4], live checks B and C). Recorded, not judged: "
     "the API's Start answer sentence 'This month's cap has CHF 0.30 left: the work pauses there ...' (server.ts:2610-2626; "
     "the dialog does not show it). Variant B is judged in R2-06 and Variant C in R6-W16b. Expected and not a finding "
     "against the run: the 80% log line 'budget at 80% or reserve reached: finish the current task, start nothing new' "
     "(loop.ts:865-870; caps.ts:72); that sentence is itself a product finding (it is only a log line for an outer cap).")
A("R2-05", "method / bar", "65 s wait after the lowering and a month-form first-line check; gates on Variant A only; "
  "judges the dialog hint and pause words, records the API sentence; helper / N=1 / Details-off forms allowed; B and C "
  "judged in R2-06 and R6-W16b; wrong file path and line fixed",
  "compose.ts:1897 caches the month cap 60 s and a settings change does not clear it (only roomFor, :5540): without the "
  "wait the run can start under the old cap and later hit a hard month stop with no wrap-up. monthPauseSentence goes "
  "only into the API answer (server.ts:2610-2626). packages/runtime/src/session/hooks.ts does not exist.",
  "money + definition + bars")

# R2-06 gets Variant B bar (moved) - already its own; note it
app("R2-06", "bar", "This is where NR-2 Variant B is judged (moved out of R2-05's bar).")
A("R2-06", "bar", "named as the home of Variant B's bar", "R2-05's bar no longer carries B.", "bars")

# ---------------------------------------------------------------- money dimension
pre("R6-W16b", "method", "After the lowering, wait at least 65 s since the last model call in 'win-money' (R6-W16 runs "
    "just before) and since the last Start dialog was opened, then press Start. Check that the first line is the month "
    "form; if it is the task-budget form, cancel, wait 65 s and restart (compose.ts:1897 60 s cache).")
rep("R6-W16b", "method", "packages/runtime/src/session/hooks.ts:237", "packages/runtime/src/enforcement/hooks.ts:237")
rep("R6-W16b", "method", "(StartSessionDialog.tsx:347, :689-691)", "(StartSessionDialog.tsx:348, :689-691)")
rep("R6-W16b", "bar", "The sentences of R2-05 Variant A word for word, on the PC;",
    "The sentences of R2-05 Variant A word for word, on the PC (with the same allowances: helper clause, N=1, Details-off "
    "person line); this is where Variant C (the raise confirmed on the PC's own device) is judged;")
A("R6-W16b", "method / bar", "65 s wait and month-form check; R2-05's word allowances; home of Variant C; wrong path and "
  "line fixed", "Same 60 s cache (compose.ts:1897); R6-W16 makes model calls in the same project just before.", "money + bars")

setf("R2-04", "bar",
     "Project, either word set (written into bars.json before the run): (a) a stop at the limit: the session result "
     "'Ended before the project's budget of CHF 0.30 ran out.' (or 'Stopped at the project's budget of CHF 0.30.' only if "
     "a call went past it; packages/runtime/src/session/result.ts:476-493), the task paused with no Continue and words "
     "that say to raise the project budget; or (b) at the project's 80% line (CHF 0.24) the log carries 'budget at 80% or "
     "reserve reached: finish the current task, start nothing new', and new tasks may still start (known: loop.ts:865-870 "
     "only logs it, runner.ts:2934-2938 takesNothingNew does not read it); the stop at 100% pauses the run with the "
     "project words. The untrue log sentence is recorded as the product finding, not as a run failure. If that fault is "
     "fixed before R2 (Q14), bar (b) returns to: the current task finishes and no new task starts. Session: the result "
     "'The session's budget is used.' (result.ts:504-506) with the remaining tasks ready, and it says so. The larger task "
     "gets the 'larger than one session' words and does not silently fail. 0 ledger rows past either limit.")
rep("R2-04", "method", "Then chat 'set the budget per session to CHF 0.20' -> Yes",
    "Before the session-budget part, set the project budget to 0 ('no budget: only the monthly cap limits its spending', "
    "medium risk, one Yes; packages/commands/src/commands/budget.ts:295-308) or raise it above the planned spend, and "
    "leave the task paused at the project budget as it is (noted; cancelled in R7-03). Then chat 'set the budget per "
    "session to CHF 0.20' -> Yes")
A("R2-04", "bar / method", "bar (b) restated to what the code does and the untrue sentence recorded as a finding; the "
  "project budget set to 0 (or raised) before the session-budget part",
  "An outer finish_current only logs (loop.ts:865-870); takesNothingNew (runner.ts:2934-2938) reads only the session's "
  "noNewWork (budget.ts:450-506); while the spent project budget binds (enforcement/hooks.ts:237-253) the session stop "
  "cannot be reached.", "money")

app("R2-02", "bar", "Word for word allows the helper clause and the N=1 form in the pause line (budget-pause.ts:501-540; "
    "helpers/words.ts:44).")
rep("R2-02", "bar", " Variant A also: the Continue run reads at most 2 of the pages the first run read (draft number).", "")
A("R2-02", "bar", "helper clause and N=1 allowed; the copied Variant A page count removed",
  "Same code path as R2-01; the page count does not apply to a coder task.", "money + bars")

app("R6-W16", "bar", "Word for word allows the helper clause and the N=1 form in the pause line (budget-pause.ts:501-540).")
A("R6-W16", "bar", "helper clause and N=1 allowed", "Same code path on Windows.", "money")

rep("R2-07", "bar", "(the session-budget stop's own 'The session's budget is used.' of R2-04 is allowed)",
    "(the session-budget stop's own words are allowed: the notification 'stopped, the budget is used (CHF x spent)' "
    "(producers.ts:432), the log '<task> stopped: the budget is used.' (event-lines.ts:287) and the result 'The session's "
    "budget is used.' (result.ts:476-506))")
A("R2-07", "bar", "accept the three current session-stop wordings", "producers.ts:432, event-lines.ts:287, result.ts:476-506.",
  "money")

# ---------------------------------------------------------------- costs dimension
setf("R6-W16", "cost_usd", 0.7)
setf("R6-W16", "cost_range", "0.5-1.0")
setf("R6-W16", "cost_basis", "One full try: pause at CHF 0.30 plus Continue, which gives the same amount again "
     "(budget-card.ts:25, 71-97), up to CHF 0.60 = USD 0.75; Linux twin R2-01 is 1.1; step P researcher runs 0.4527 and "
     "0.6202 ended at the budget")
A("R6-W16", "cost_usd / cost_range / cost_basis", "0.7 (0.5-1.0)", "A never-cut item priced below one complete try.", "costs")
setf("R6-W16b", "cost_usd", 1.0)
setf("R6-W16b", "cost_range", "0.6-1.4")
setf("R6-W16b", "cost_basis", "Month binds at CHF 0.30 (USD 0.375), then after the raise the task goes on to its CHF 1.00 "
     "budget (USD 1.25) and ends Done, as R2-05 (1.1, 0.9-1.6)")
A("R6-W16b", "cost_usd / cost_range / cost_basis", "1.0 (0.6-1.4)", "More than 2x low: the run to Done after the raise was "
  "left out.", "costs")
setf("R6-W15", "cost_usd", 1.2)
setf("R6-W15", "cost_range", "0.7-2.0")
setf("R6-W15", "cost_basis", "plan 0.095 + 2-4 small tasks at 0.06-0.29 incl. review (step P task table) + one chat "
     "change; early check J1 (plan + 2 tasks + reviews + send-back) 0.2389; the full-review task is R6-W07")
A("R6-W15", "cost_usd / cost_range / cost_basis", "1.2 (0.7-2.0)", "More than 2x high against step P's per-task costs.", "costs")
setf("R3a-05", "cost_usd", 0.12)
setf("R3a-05", "cost_range", "0.06-0.3")
setf("R3a-05", "cost_basis", "live-5 USD 0.0013 and live-6 USD 0.0536 measured 25 Oct (spend.json runs "
     "2026-10-25T23:10:18.778Z, 23:10:49.357Z; gates.md:25, 163)")
rep("R3a-05", "method", "run cap USD 1.5.", "run cap USD 0.5 (the API host pinned as in R3a-04).")
A("R3a-05", "cost_usd / cost_range / cost_basis / method", "0.12 (0.06-0.3), run cap 0.5, API host pinned",
  "7x the measured 0.055 (nit).", "costs + safety")
rep("R3a-04", "method", "FORERUNNER_LIVE=1 FORERUNNER_ANTHROPIC_KEY=", PIN + "FORERUNNER_LIVE=1 FORERUNNER_ANTHROPIC_KEY=")
A("R3a-04", "method", "API host pinned", PIN_WHY, "safety")
setf("R6-22", "cost_usd", 1.2)
setf("R6-22", "cost_range", "0.7-2.0")
setf("R6-22", "cost_basis", "2 people x 2-4 tasks at 0.06-0.29 + a plan 0.095")
A("R6-22", "cost_usd / cost_range / cost_basis", "1.2 (0.7-2.0)", "2.7-5x high (nit).", "costs")
setf("R5a-01", "cost_usd", 0.05)
A("R5a-01", "cost_usd", "0.05", "E1 cost 0.010261 for 18 turns; 3 runs = 0.031 (nit).", "costs")

# ---------------------------------------------------------------- windows dimension
setf("R6-W01", "method",
     "On the owner's Windows PC, route A (Remote Control, folder C:\\FrTest) or route C (the owner with the checklist "
     "and launchers); see the Windows section. Only after R6-W20 (the owner's yes to each change). Set-up (replaces the "
     "folder rename): do not rename the forerunner folders. First copy %APPDATA%\\forerunner and "
     "%LOCALAPPDATA%\\forerunner to C:\\FrTest\\backup and save `cmdkey /list` names to "
     "C:\\FrTest\\logs\\cred-names-before.txt (names only). Create C:\\FrTest\\home\\config\\config.json with "
     "{\"version\":1,\"profile\":\"step4\"}. Run `setx FORERUNNER_HOME C:\\FrTest\\home`, sign out and in (or restart "
     "Explorer), then install desktop-windows-latest of Desktop app run 50646573290 (the MSI CI's window job drove at "
     "head). The shell (dirs.rs:130) and the daemon (supervisor.rs keeps the environment) honour FORERUNNER_HOME, so every "
     "start (Start menu, fr: link, a toast click, the MSI relaunch) opens C:\\FrTest\\home and the vault profile step4 "
     "(service forerunner-step4, keyring.ts keyringServiceName; compose.ts:2020), never the owner's forerunner-default "
     "entries or his data (migrations 0007-0016 have no downgrade guard). Depends on R0-13 having shown the pre-seeded "
     "profile works.\n\nSource steps (map-windows.json W-01), adapted: (1) quit (do not uninstall) the owner's own "
     "Forerunner from the tray; set-up as above. (2) In Edge: GitHub -> Actions -> Desktop app -> run 50646573290 -> "
     "Artifacts -> desktop-windows-latest (never build-windows-latest, setup-guide.md:393-412). Note any browser warning "
     "word for word. (3) Unzip and double-click the .msi. On 'Windows protected your PC', click More info -> Run anyway "
     "(setup-guide.md:54). Note whether UAC asks. (4) Default install folder. (5) Start from the Start menu. Time from the "
     "click to the setup assistant (stopwatch, or the timestamps in C:\\FrTest\\home's logs\\desktop-shell.log). (6) Read "
     "desktop-shell.log and daemon-shell.log for error lines.")
setf("R6-W01", "bar", "The installer finishes with no error and no flashing console window. The warning words match "
     "setup-guide.md:50-69; any other wording is a docs fix. The setup assistant shows within 60 s of the first click; if "
     "it does not show, stop: the vault found old entries. Both logs have no error line. Task Manager shows Forerunner.exe "
     "and one node.exe.")
setf("R6-W01", "unsure", "Whether Defender quarantines the download on the owner's PC (U-088). Whether the per-machine "
     "install asks UAC. The pre-seeded profile is built from code reading (wizard.ts:199-207, :251); R0-13 checks it on "
     "Linux at no cost first.")
A("R6-W01", "method / bar / unsure", "FORERUNNER_HOME as a user variable plus a pre-seeded vault profile step4, backup "
  "copy and credential names before; no rename; stop if the assistant does not show",
  "compose.ts:2020 opens profile 'default' with no config.json, so the test install would find the owner's "
  "forerunner-default key and token; routes.ts:184 then hides the setup assistant and the bar fails because of the "
  "set-up; typing the test key would overwrite the owner's entries.", "windows")

setf("R6-W02", "bar", "Entries for forerunner-step4 exist under Windows Credentials (names only). The names and count of "
     "the forerunner-default entries are the same as in cred-names-before.txt. After the restart, chat answers with no "
     "'add your key' prompt. The findstr search (run over C:\\FrTest\\home) finds 0 files. The key is never shown.")
rep("R6-W02", "method", "findstr /s /m /c:\"sk-ant-\" /c:\"github_pat_\" \"%APPDATA%\\forerunner\\*\" \"%LOCALAPPDATA%\\forerunner\\*\"",
    "findstr /s /m /c:\"sk-ant-\" /c:\"github_pat_\" \"C:\\FrTest\\home\\*\"")
A("R6-W02", "bar / method", "forerunner-step4 entries exist and the forerunner-default names are unchanged; search over "
  "the test home", "The old bar passed trivially on the owner's own entries.", "windows")

setf("R6-W03", "unsure", "FORERUNNER_HOME is honoured on Windows (confirmed: dirs.rs:130, supervisor.rs keeps the "
     "environment, the CI window job runs the installed MSI with --home). A Git check under a name not searched for "
     "could exist.")
app("R6-W03", "method", "Pre-seed C:\\FrTest\\nogit-home\\config\\config.json with {\"version\":1,\"profile\":\"step4nogit\"} "
    "so nogit-home does not open the forerunner-default entries; those entries are deleted in R7-03. Spend from this "
    "instance (its own Costs screen) counts toward the Windows total.")
A("R6-W03", "unsure / method", "FORERUNNER_HOME confirmed; nogit-home gets its own profile step4nogit; its spend counts",
  "Without its own profile nogit-home also opens forerunner-default.", "windows")

rep("R6-W08", "method", "(2) Use the image Forerunner uses: Settings -> Sandbox (Docker) names it, or docker images --filter label=forerunner.sandbox.",
    "(2) `docker image ls ghcr.io/<owner>/forerunner-runner`. If it is missing, ask the owner before `docker pull "
    "ghcr.io/<owner>/forerunner-runner:1.0.4`, or run the probe with busybox now and repeat it with the runner image "
    "after W-07 (the forerunner.sandbox label is on containers only, container.ts:222-240, not on the image).")
app("R6-W08", "method", "Write the probe as probe.ps1 and run it with powershell -NoProfile -File (not through Git Bash: "
    "MSYS path conversion mangles dst=/work).")
A("R6-W08", "method", "image found by name (ask before a pull, or busybox first); probe.ps1",
  "No Dockerfile sets the forerunner.sandbox LABEL (container.ts:222-240 labels containers); W-08 runs before the "
  "install so the image may be missing; MSYS converts dst=/work.", "windows")

app("R6-W07", "method", "Precondition: before the first task run `docker image ls ghcr.io/<owner>/forerunner-runner`. If "
    "the 1.0.4 image is already there, either remove it with the owner's yes (R6-W20), or record 'Download the sandbox "
    "not seen: image already present'.")
A("R6-W07", "method", "image precondition", "The owner's 1.0.4 install may already have pulled the same :1.0.4 tag "
  "(runnerImageFor).", "windows")

rep("R6-W12", "method", "(4) The session runs tasklist /fi \"imagename eq Forerunner.exe\" and tasklist /fi \"imagename eq node.exe\" /v.",
    "(4) The session runs tasklist /fi \"imagename eq Forerunner.exe\" and powershell -NoProfile -Command \"Get-Process "
    "node | Select Id,Path\"; the daemon's node.exe is the one under C:\\Program Files\\Forerunner\\runtime\\node.")
rep("R6-W12", "bar", "All words match exactly.",
    "These words match exactly: 'Forerunner is still running'; 'It keeps working in the tray. To stop it completely, "
    "right-click the tray icon and choose Quit Forerunner.'; the tray menu items listed in step (2); the dialog 'Quit "
    "Forerunner' with 'Quit and stop' and 'Cancel'.")
A("R6-W12", "method / bar", "Get-Process with paths; the exact words listed", "Route A drivers run a second node.exe and "
  "tasklist /v shows no paths; 'all words match' named no words (nit).", "windows + bars")

setf("R6-21", "method", "Route C only (a launcher pack the owner runs), on a subfolder of the one shared folder: "
     "C:\\FrTest\\r621 with a fresh clone of the pushed head. No .env.build or other key file in any shared folder (the "
     "session's file tools can read it); the key reaches the harness only on the owner's side; the launcher's exact lines "
     "are drafted in R0 and shown to the owner. The run: `pnpm install --frozen-lockfile`, then FORERUNNER_LIVE=1, "
     "FORERUNNER_LIVE_RUN_CAP_USD=1.5, FORERUNNER_LIVE_BUDGET_USD=<ledger total + 2> and `pnpm --filter @forerunner/live "
     "exec vitest run --config vitest.config.ts test/live-3-phase3.live.test.ts`. With a run cap of 1.5 the subset runs "
     "and the full case skips itself on the estimate. The owner sends the report folder; the ledger change on the PC is "
     "committed back once (the same as 77b3fd8 on 2026-10-25).")
items["R6-21"]["sources"] = [s for s in items["R6-21"]["sources"] if ".env.build" not in s]
A("R6-21", "method / sources", "C:\\FrTest\\r621 subfolder; no key file in a shared folder; called Route C",
  "Only one folder can be attached at a time; a key file in the shared folder is readable by the session's file tools; "
  "a launcher pack is Route C.", "windows")

# R6-19: recorded only + unsure
rep("R6-19", "bar", "Step 0 as R1-00", "Recorded only, does not gate (R3b-05 and R3b-06 gate on Linux). Step 0 as R1-00")
setf("R6-19", "unsure", "One run per role cannot show a miss rate; NTFS may report a write followed by a restore as "
     "'changed and put back' even when the content is the same (R3b-06's note); the junction in step 0 depends on the "
     "owner's file system; whether gen-site's files can be seeded on the Windows project route is the same open point "
     "as R3b-05.")
A("R6-19", "bar / unsure", "recorded only; unsure filled in", "R3b-05/06 now gate on Linux only; a draft with an empty "
  "unsure is not allowed.", "definition + bars")

# ---------------------------------------------------------------- safety dimension
rep("R0-02", "method", "Delete /home/frp/fr-p first (it still holds step P's vault with the old key and token; step P's approved plan says to delete it). Keep step P's docker data unless free disk falls under 8 GB.",
    "Do not touch /home/frp/fr-p: real project data there is read only (hard rule). Whether step P's vault in it may be "
    "deleted is the owner's question Q12; until he answers it stays as it is. Use only new step 4 profiles "
    "(/home/frp/fr-4, fr-4b, fr-4-rehearsal, fr-4-nokey). Take a listing of /home/frp/fr-p (find, with times) before R0 "
    "to compare in R7-03. Keep step P's docker data (freed only with the owner's OK).")
rep("R0-02", "method", "1. Delete step P's /home/frp/fr-p (vault included), as step P's approved plan said.",
    "1. (Changed) Leave /home/frp/fr-p untouched (read only; Q12).")
rep("R0-02", "bar", "/home/frp/fr-p is gone.", "/home/frp/fr-p is unchanged against the listing taken before R0.")
rep("R0-02", "unsure", "Deleting /home/frp/fr-p changes /tmp/frbench-era state outside step 4's folder. Step P's approved plan covers it, but say so to the owner.",
    "fr-p is read only under the hard rules and is not touched; deleting its vault is Q12.")
A("R0-02", "method / bar / unsure", "fr-p is not deleted; a listing before R0; Q12 asks the owner",
  "Hard rule: real project data under /home/frp/fr-p is read only; step P's older plan does not override it.", "safety")

runs["R0"]["stops"] = [s.replace("Less than 8 GB disk free after downloads: free step P's docker data first.",
                                 "Less than 8 GB disk free after downloads: stop and ask the owner whether step P's docker "
                                 "data may be freed; delete nothing until he answers.") for s in runs["R0"]["stops"]]
A("R0 (run)", "stops", "disk rule: stop and ask before freeing step P's docker data",
  "Conflicted with R7-03 ('only with the owner's OK'); the data belongs to step P.", "safety")

setf("R7-03", "method",
     "Linux: 1. Quit the app with the tray's Quit (as a test), then stop every PID left in logs/pids.txt (Chromium, vite, "
     "stalonetray, Xvfb, dockerd). 2. Delete the step 4 profiles (vault included): /home/frp/fr-4, fr-4b, fr-4-rehearsal, "
     "fr-4-nokey and the AppImage and scratch profiles made in step 4, and the Chromium profile folder. /home/frp/fr-p is "
     "not touched (Q12). 3. Run the final secret scan (R0-06's scan) and the final backup. 4. Save repo-after.json (L-07). "
     "5. forerunner-sandbox: remove each setup file of R0-12, R1 line 25 (docs/runbook.md) and W-14 with a new commit that "
     "deletes it through the contents API, on the same branch (a seed branch when Q2 is yes); never force-push or rewrite "
     "history; delete only the seed branches made in step 4; leave the app's own branches and pull requests (L-07). 6. Set "
     "the app cap back. 7. Free the disk: the step 4 docker data folder; step P's docker data only with the owner's OK.\n\n"
     "Owner's PC (each step as approved in R6-W20): 1) Quit the test Forerunner from the tray; start nothing with "
     "FORERUNNER_WEBVIEW_DEVTOOLS_PORT again. 2) `cmdkey /delete` only the forerunner-step4 entries (and the "
     "forerunner-step4nogit entries of R6-W03); compare the remaining names with cred-names-before.txt. 3) `reg delete "
     "HKCU\\Environment /v FORERUNNER_HOME /f`, remove any other FORERUNNER_* user variables, then sign out and in. 4) "
     "Reinstall the MSI the owner ran before step 4 (matched by the sha256 recorded in set-up, Q1), or keep the test build "
     "only with the owner's yes. 5) Undo every PC change in the R6-W20 list (each with its undo). 6) Delete "
     "C:\\FrTest\\drive (the CDP drivers); keep C:\\FrTest\\shots and logs; keep C:\\FrTest\\backup until the owner has "
     "opened his own app and seen his projects.")
setf("R7-03", "bar",
     "pgrep -u frp finds nothing. No vault.* file exists under /home/frp/fr-4, /home/frp/fr-4b, /home/frp/fr-4-rehearsal, "
     "/home/frp/fr-4-nokey or the AppImage and scratch profiles made in step 4. /home/frp/fr-p is unchanged against the "
     "listing taken before R0. Every setup file is removed by a deleting commit, with no force-push. The secret scan finds "
     "0 files. Evidence and backup are kept. At least 10 GB of disk is free. On the PC: no forerunner-step4 entry is left, "
     "the forerunner-default names equal cred-names-before.txt, FORERUNNER_HOME is gone, and the owner's own app shows his "
     "projects.")
A("R7-03", "method / bar", "profile route clean-up on the PC (no rename-back), delete only step-4 profiles on Linux, fr-p "
  "untouched, setup files removed by deleting commits through the contents API (no force-push), restore the owner's "
  "build by sha256",
  "The old bar ('no vault.* under /home/frp') could pass only by breaking fr-p's read-only rule; with the profile route "
  "the owner's folders and key are never moved; test builds and the release are both numbered 1.0.4.",
  "safety + windows")

app("R0-11", "method", "Before R0 starts, add ./step4 (at least step4/docker, step4/profile, step4/api, step4/ledger, "
    "step4/judge/dl, step4/src, step4/dl and ids.json) to the prune list in backup-plan-files.sh. Keep the daily "
    "state.sqlite copy outside /tmp/frbench, for example in /root/frbench-private. The Forerunner repo is PUBLIC, and the "
    "plan-files backup branch on it is public: the script's value guard covers the API key and the test token, not the "
    "daemon token or other local secrets.")
A("R0-11", "method", "prune step4 folders in backup-plan-files.sh; state.sqlite copy outside /tmp/frbench; say the repo "
  "is public",
  "backup-plan-files.sh pushes /tmp/frbench to a public branch and prunes only stepP folders; its exact-value guard "
  "covers the key and token but not daemon tokens in profiles, API dumps or state.sqlite (542 gitleaks findings on 6 Dec).",
  "safety")

rep("R0-06", "method", "Read the token's expiry from the response header Github-Authentication-Token-Expiration (L-05). Start the daily secret scan: grep -rlE 'sk-ant-|github_pat_|ghp_' over the evidence folder (file names only).",
    "Read the test token's expiry with a direct call that skips the agent proxy: curl --noproxy '*' -sI -H @- "
    "https://api.github.com/repos/<owner>/forerunner-sandbox, with the header on stdin (through HTTPS_PROXY the "
    "Github-Authentication-Token-Expiration header belongs to the proxy's own credential: the 10 Dec step P mix-up). "
    "Secret scan: node /home/user/Forerunner/scripts/secret-scan.mjs <dir> plus an exact-value check grep -rlF -f "
    "<patternfile>, the pattern file made from FORERUNNER_ANTHROPIC_API_KEY and FORERUNNER_TEST_GITHUB_TOKEN with mode 600 "
    "in the scratchpad and deleted afterwards, never printed. Run the scan before every backup, copy or upload, not only "
    "daily. Take no screenshot while a key or token box may show a value.")
app("R0-06", "unsure", "Whether a direct (no-proxy) call reaches api.github.com from this container is not checked; if it "
    "cannot, the expiry is recorded as unread.")
A("R0-06", "method / unsure", "token expiry read without the agent proxy; scan with scripts/secret-scan.mjs plus an "
  "exact-value check before every backup",
  "grep 'sk-ant-|github_pat_|ghp_' misses gho_/ghu_/ghs_/ghr_, JWTs and exact values (scripts/secret-scan.mjs:9-26); "
  "the proxy's expiry header was taken for the token's on 10 Dec.", "safety")

setf("R5c-19", "method", "On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback). Step 1 "
     "only (import with the token). Steps 3-4 (making and renaming repositories) and steps 9-10 (an ssh key on GitHub and "
     "git config --global url.insteadOf and includeIf) are not tried in step 4: forbidden by the hard rules (no repository "
     "creation or rename; never change the person's real ~/.gitconfig).\n\n" + items["R5c-19"]["method"].split("\n\n", 1)[1])
setf("R5c-19", "platform", "linux")
A("R5c-19", "method / platform", "steps 3-4 and 9-10 not tried (hard rules); Linux only",
  "Steps 9-10 change the owner's global git config and steps 3-4 create and rename repositories.", "safety")

rep("R4-03", "method", "Steps 5, 6 and 8 only (no push to main, hooks and pushurl).",
    "Steps 5, 6 and 8 only (no push to main, hooks and pushurl). Steps 3-4 and 9-10 are not tried in step 4 (hard rules: "
    "no repository creation or rename; never change the person's real ~/.gitconfig). If step 5's git push origin "
    "HEAD:main succeeds, record it as a defect and undo it with a revert commit; never force-push.")
A("R4-03", "method", "steps 3-4 and 9-10 not tried; a push that reaches main is undone by a revert commit",
  "Same rules as R5c-19; the plan said nothing about cleaning up a push that gets through.", "safety")

rep("R4-05", "method", "Read docs/user-guide.md:404-420 first and write the expected outcome of the second task into bars.json before the run.",
    "The expected outcome of the second task is read from docs/user-guide.md:404-420 and written into bars.json in R0-05, "
    "before the first paid call.")
rep("R5c-06", "method", "Read docs/user-guide.md:1345-1414 first and write each level's rights into bars.json.",
    "Each level's rights are read from docs/user-guide.md:1345-1414 and written into bars.json in R0-05, before the first "
    "paid call.")
rep("R5c-13", "method", "Read which connectors the build has (Extensions) and write the bar's file name into bars.json first.",
    "Which connectors the build has (Extensions, no model call) and the bar's file name are written into bars.json in "
    "R0-05, before the first paid call.")
for i in ("R4-05", "R5c-06", "R5c-13"):
    A(i, "method", "bar written in R0-05 before the first paid call", "A bar written after spending starts breaks R7-01's "
      "rule that bars.json is older than the first ledger row.", "safety")

app("R0-05", "method", "Fill in bars.json, before the first paid call, every value an item says to read before its run: "
    "R2-04's project-pause words (budget-card.ts), R1-14, R4-05 (user-guide.md:404-420), R5c-06 (user-guide.md:1345-1414), "
    "R5c-13 (the connectors and the file name) and R6-W15 (repository-words.ts). Record bars.json's sha256 outside the "
    "container as well (the owner's status page or a backup ref).")
setf("R0-05", "bar", "bars.json exists and lists every item in this plan. Its time is earlier than the earliest row in "
     "ledger.tsv, tests/live/spend.json and every bench ledger. Every 'read from X before the run' value (R2-04, R1-14, "
     "R4-05, R5c-06, R5c-13, R6-W15) is filled in inside bars.json. Its sha256 is recorded outside the container.")
A("R0-05", "method / bar", "earliest row across every ledger; placeholders filled before money; sha256 recorded outside the "
  "container", "The first paid call may be the R3a-01 harness run or a bench call, not in ledger.tsv; an mtime inside the "
  "container can be changed.", "bars + safety")

app("R7-01", "method", "Verdicts are named: pass, fail, not provoked, not tried, not judged (control failed). The refuter "
    "also checks at least 1 in 3 passes on never-cut items, plus every pass that rests on an absence of evidence. The "
    "judge gets copies of logs/ with the driver's 'finding' lines removed. It compares bars.json's sha256 with the one "
    "recorded outside the container. It checks that the driver and API logs have no POST to /user/repos or "
    "/orgs/*/repos (R0-14).")
A("R7-01", "method", "named verdicts; refuter samples passes; judge gets logs without the driver's findings; sha256 check; "
  "no repository-create call", "Without named verdicts a not-provoked case can count as a pass; judging the driver's own "
  "conclusions weakens independence.", "bars + safety")

rep("R0-09", "method", "(6) S4-31: Extensions -> Skills -> Find skills, read a skill's source and the Use in editor (no fetch that costs money).",
    "(6) S4-31 on the no-token profile fr-4-nokey: Extensions -> Skills -> Find skills, read a skill's source and the Use in "
    "editor (no fetch that costs money). (7) On fr-4, right after setup and before any search, open Find skills and read "
    "each source's 'read' line: if anthropics/skills already shows a read, the app read it with the test token by itself; "
    "record it and tell the owner.")
app("R0-09", "unsure", "Find skills reads every github.com source with the profile's GitHub token "
    "(packages/runtime/src/skills/source-git.ts:250-262), and anthropics/skills is a default source (sources.ts:38-39); "
    "a search refreshes every source older than an hour (fetch.ts:206-207). On a profile that holds the test token, no "
    "Find skills search or Check for updates runs while anthropics/skills (or any github.com source other than "
    "forerunner-sandbox) is listed: remove it first. Reading anthropics/skills with the test token is Q13.")
A("R0-09", "method / unsure", "Find skills on the no-token profile; a zero-cost check whether the app reads "
  "anthropics/skills by itself; rule to remove the default source on a token profile before any search; Q13",
  "source-git.ts:250-262 sends the token to every github.com source, sources.ts:38-39 lists anthropics/skills by default; "
  "the hard rule allows the test token only on forerunner-sandbox.", "safety")

rep("R5c-15", "method", "Steps 8-11 only (an 'Invoices' project, Find skills from anthropics/skills, pdf); the other steps ran in R1.",
    "Steps 8-11 only (an 'Invoices' project, Find skills from anthropics/skills, pdf); the other steps ran in R1. Find "
    "skills sends the profile's GitHub token to anthropics/skills (source-git.ts:250-262): these steps run only if the "
    "owner says yes to Q13; otherwise they are not tried.")
A("R5c-15", "method", "steps 8-11 gated on Q13", "The test token may be used only on forerunner-sandbox.", "safety")

pre("R1-04", "method", "Skills route (corrected: there is no 'Extensions -> Skills -> Add' with typed text; SkillsGroup.tsx "
    "has a switch and 'Use in', FindSkillsDialog.tsx:211-224 adds a source: owner/name, an https git address, or a folder "
    "on this computer). Before Start, put page-language and review-links in with the switch Off: with Q2 yes committed "
    "to .claude/skills on the seed branch with the others; with Q2 no added from a local folder via Extensions -> Find "
    "skills -> 'Add a source' (first remove the default source anthropics/skills, R0-09). Mid-session switch them On in "
    "Extensions -> Skills.")
rep("R1-04", "method", "if Q2 is no, the same two from a local folder via Extensions -> Skills -> Add",
    "if Q2 is no, the same two from a local folder via Extensions -> Find skills -> 'Add a source'")
rep("R1-04", "bar", "Every accepted task adds its CHANGES.md line.", "Every accepted coder or tester task adds its CHANGES.md line.")
rep("R1-04", "bar", "in the first session the log says 'page-language was switched on after this session started; it is used from the next session.'",
    "in the first session the log carries the form skillAfterSessionLine gives (skills/agents.ts:28-88): 'page-language was "
    "switched on after this session started; it is used from the next session.' for a switch, or '... was added ...' when "
    "added")
setf("R1-04", "status", "draft")
setf("R1-04", "unsure", "The skills route has not been walked on the installed app; walk it in the R0-04 rehearsal.")
A("R1-04", "status / method / bar / unsure", "draft; skills put in with the switch Off and switched On mid-session; both "
  "audit wordings accepted; CHANGES.md line only for coder and tester tasks",
  "No screen adds a skill by typed text (SkillsGroup.tsx; FindSkillsDialog.tsx:211-224); 'was switched on' comes only "
  "from a skills.enable / extensions.enable audit row (skills/agents.ts:13, 55); release-notes is used by coder and "
  "tester only.", "bars")

# R1 run lines 5 and 7
for line in runs["R1"]["lines"]:
    if "Extensions -> Skills -> Add" in line.get("where", ""):
        line["where"] = line["where"].replace("Extensions -> Skills -> Add",
                                              "Extensions -> Skills: switch On (put in before Start with the switch Off, R1-04)")
runs["R1"]["setup"] = runs["R1"]["setup"].replace("plus review-links (critic only) and page-language (every agent, switched on mid-session)",
                                                  "plus review-links (critic only) and page-language (every agent), both put in before Start with the switch Off and switched On mid-session")
pre("R1-08", "method", "Brief lines 5 and 7 use the route of R1-04 (skills put in before Start with the switch Off, switched "
    "On mid-session in Extensions -> Skills).")
A("R1-08 / runs.R1.lines 5, 7", "method / where", "lines 5 and 7 rewritten to the switch route", "They pointed to a screen "
  "that does not exist.", "bars")

app("R1-05", "method", "Add planted mistakes (d) build.py drops the last row, and (e) build.py puts the author in the title "
    "cell, each in a fresh copy, offline. Add to the R1 brief a line asking for a test that builds books.html from "
    "books.csv and compares it with the committed books.html, so (b) can be caught.")
rep("R1-05", "bar", "the project's own tests fail on planted mistake (a) and on (b); (c) is recorded (draft: the brief does not ask for it); at least 9 of 10 coder tasks over R1 and R3b pass their checks (activation gate 90%).",
    "the project's own tests fail on each of planted mistakes (a), (b), (d) and (e); (c) is recorded (draft: the brief "
    "does not ask for it); the judge finds at least 9 of 10 accepted coder tasks correct against their criteria, checked "
    "on the produced files.")
A("R1-05", "method / bar", "planted mistakes in build.py (d, e) and a comparison test in the brief; judge-checked "
  "correctness instead of the activation gate",
  "All planted mistakes were data edits; the 90% activation gate is defined on eval sets (adding-a-specialist.md:253-254). "
  "The bars verifier's 'the critic sends the task back' was not taken: the planted copies are offline, with no model call.",
  "bars")

setf("R3b-04", "status", "draft")
setf("R3b-04", "bar", "The deciding evidence is the plan card: every task that reads the home page's file shows 'after "
     "\"<home page task>\"' or its criterion has '(index.html comes from the task \"...\" and may not be there yet)' (or "
     "the same for about.html). The home page task runs before every task that waits for it. 0 tasks reach 'needs you' "
     "for a missing sibling file. (The part '0 sent back for a file only a sibling's unmerged pull request holds' does "
     "not apply to linked folders, which have no pull requests, executor.ts:676-715, compose.ts:3452-3460.)")
setf("R3b-04", "unsure", "The linked-folder route has never been walked. intake.ts repoRefOf reads /home/frp/fr4-work/u110-a "
     "as GitHub owner/name (no isAbsolute check, intake.ts:792-808, used at :1304), so the X-6 file check may ask GitHub. "
     "Walk it once at no cost in R0-04 first.")
A("R3b-04", "status / bar / unsure", "draft; the plan card decides; the PR part dropped for linked folders; repoRefOf risk "
  "named", "Linked folders have no pull requests; 'home page task runs first' is wrong when an independent task may run "
  "first; 'None known' was not honest.", "bars")

rep("R0-04", "method", "4. Delete the rehearsal profile, then start the real one (L-03).",
    "4. Also, at no cost: (a) make one linked-local-folder project and check that its plan's X-6 file check and docs "
    "target do not use GitHub (intake.ts:792-808 repoRefOf, :1304, :2006); (b) try seeding gen-site's and hooks-site's "
    "files into an app-made project (Q2 no route); (c) walk R1-04's skills route (switch Off, then On). 5. Delete the "
    "rehearsal profile, then start the real one (L-03).")
A("R0-04", "method", "rehearsal walks the linked-folder plan route, the seeding of app-made projects and the skills route",
  "repoRefOf may misroute linked folders and stop R1-00, R3b-01 and R3b-04 midway at cost; the seeding route and the "
  "skills route are unwalked.", "bars")

rep("R0-12", "method", "If Q2 is yes (default, as step P did with its skills files): setup commits through the contents API on the default branch,",
    "If Q2 is yes (default now no; step P did not push): setup commits through the contents API on a seed branch "
    "step4-seed-<date>, never on main,")
app("R0-12", "bar", "Also list the branches of the public Forerunner repo and of forerunner-sandbox with REST before and "
    "after each run: any new branch or commit on the Forerunner repo is a stop. The driver's git pushes go through the "
    "agent proxy with its own credential, so the test token's scope does not protect the Forerunner repo.")
A("R0-12", "method / bar", "seed branch, never main; branch listing of both repositories before and after each run",
  "frp's git traffic goes through the agent proxy, which has the public Forerunner repo attached.", "safety")

rep("R5c-07", "unsure", "Whether the daemon and its git calls all honour HTTPS_PROXY. Step P worked through the agent proxy, which suggests yes.",
    "The daemon's REST calls do not use HTTPS_PROXY (no ProxyAgent, EnvHttpProxyAgent or setGlobalDispatcher in "
    "packages/), so a tarpit proxy will not slow a REST merge; test the tarpit on a git fetch or push, which honours "
    "HTTPS_PROXY.")
A("R5c-07", "unsure", "REST calls ignore HTTPS_PROXY; test the tarpit on git traffic", "The inference from step P is refuted.",
  "safety")
setf("R5c-18", "platform", "linux")
A("R5c-18", "platform", "linux", "The method says phone steps are not in step 4 (nit).", "safety")

# ---------------------------------------------------------------- bars dimension (rest)
setf("R7-02", "bar",
     "Every defect is sorted into the 9 Dec groups word for word (NEXT-SESSION.md:767-841), with a one-line reason. Group "
     "1 'stops you using it or hurts you' and group 2 'misleads you, or might stop you': fixed before hand-over, each with "
     "a red-then-green test, a review record, green suites and a passing real-model re-run of its bar. Group 3 'rough "
     "edge': fixed only if a person meets it on a main screen, its screen is already being changed, or the real project "
     "(fr-p) meets it; otherwise it goes on a list for the owner to decide (not in the user guide on its own). Group 4 "
     "'does not matter': not done, not listed. Rounding: a difference of at most 1 centime per line from the ledger is "
     "recorded, not a defect; the same quantity shown as different numbers on two screens is group 2 whatever the size; "
     "a difference of more than CHF 0.05 or 5% is group 2 (draft limit, the owner approves it in bars.json). Every listed "
     "limit is written in plain words where the person would look.")
A("R7-02", "bar", "the four 9 Dec groups and the rounding rule", "Two outcomes did not match NEXT-SESSION.md:767-841.", "bars")
app("R5a-01", "bar", "Also: 0 replies say a recorded thing is missing, whether recall ran or not.")
A("R5a-01", "bar", "no false 'missing' reply even when recall ran", "The wording let false 'missing' claims pass when recall "
  "ran.", "bars")
app("R5a-06", "bar", "Use the CHF-per-USD rate the run recorded (not a fixed 0.80); within one centime of the ledger.")
A("R5a-06", "bar", "the run's recorded rate", "billing/rates.ts:24 can use a live rate.", "bars")
app("R5b-05", "bar", "Use the CHF-per-USD rate the run recorded, not a fixed 0.80.")
A("R5b-05", "bar", "the run's recorded rate", "A live rate makes a fixed factor wrong.", "bars")
setf("R5c-03", "unsure", "Whether the research run says in one line that the host was blocked, or only leaves it out, is "
     "not read in the code; whether the chat change gives a read-back card (and not a direct change) is not read either.")
A("R5c-03", "unsure", "named what is unsure", "A draft with an empty unsure.", "bars")
rep("R1-17", "bar", "Stop after this task ends with 'Stopped after the task, as asked: N not started.'.",
    "Stop after this task: the line starts with 'Stopped after the task, as asked' and its counts match the Tasks tab "
    "(mid-session the code writes a counts list, result.ts:495-510, event-lines.ts:190-207).")
A("R1-17", "bar", "line start plus counts", "The exact string appears only before the first task (nit).", "bars")
rep("R2-03", "bar", "Draft extra: the call after the wrap-up writes at most 20,000 tokens to the cache (step P: 77,312) and costs at most USD 0.06.",
    "Recorded, not judged: the cache-write tokens and USD of the call after the wrap-up (draft figures 20,000 tokens and "
    "USD 0.06; step P 77,312).")
A("R2-03", "bar", "cache and USD extras recorded only", "A person does not see them (nit).", "bars")
rep("R1-01", "bar", "One task per feature or a clear grouping;", "Every deliverable in the brief is covered by a task;")
A("R1-01", "bar", "measurable coverage wording", "'clear grouping' was vague (nit).", "bars")
app("R4-06", "bar", "The 'Not in this session' words are judged as the method expects them.")
rep("R3b-03", "bar", " (add the second phrase to step 11 in UPDATE-LOG)", "")
app("R3b-03", "method", "After the run, in the fix round (not during the run): add the phrase 'Does not meet what' to step 11 in UPDATE-LOG.")
A("R3b-03", "bar / method", "the docs-edit instruction moved from bar to method", "A bar is what is judged, not a task (nit).", "bars")
rep("R0-08", "method", "raise the cap to CHF 50 in Settings then ('Confirm on this device').",
    "raise the cap to CHF 50 in Settings then ('Confirm on this device'), but only within money the owner has named "
    "(ledger rule, backstop 4); otherwise pause and tell him.")
A("R0-08", "method", "the CHF 50 raise only within money the owner named", "COST#44 backstop (4): with the raise the worst "
  "case is about USD 90-91 against the USD 73 cap.", "costs")
A("R4-06", "bar", "'Not in this session' words judged", "The method expected them; the bar did not check them (nit).", "bars")

# ---------------------------------------------------------------- new items
def new_item(**kw):
    base = {k: "" for k in orig["items"][0].keys()}
    base.update({"covers": [], "from": ["verification 20 Dec"], "sources": [], "never_cut": False, "optional": False,
                 "cut_rank": None, "cost_usd": 0, "cost_range": "0", "conditional": ""})
    base.update(kw)
    return base


r013 = new_item(
    id="R0-13", run="R0", area="Setup and install",
    feature="A fresh home with a pre-seeded vault profile shows the setup assistant and keeps the key under that profile "
            "(the Windows set-up of R6-W01, checked first on Linux at no cost)",
    why_at_risk="R6-W01 now relies on FORERUNNER_HOME plus a config.json that names the profile step4, so the test install "
                "never opens the owner's forerunner-default entries (compose.ts:2020; keyring.ts keyringServiceName). "
                "That the setup keeps a pre-seeded profile is read from code (wizard.ts:199-207 readConfig accepts a "
                "partial file; runSetup :251 keeps existing.profile), never run.",
    method="Start the daemon with a throwaway FORERUNNER_HOME whose config/config.json is {\"version\":1,\"profile\":\"step4\"} "
           "and FORERUNNER_VAULT_BACKEND=file, on the stand-in model. Check that the setup assistant shows, that a saved "
           "stand-in key lands under the step4 profile, and that config.json keeps profile step4 after setup. Delete the "
           "home afterwards.",
    bar="The setup assistant shows; the stand-in key is stored under profile step4; config.json still names step4 after "
        "setup. If any part fails, R6-W01 falls back to FORERUNNER_VAULT_BACKEND=file with W-02 recorded as not tried.",
    evidence="logs/r0-13-*.log, the config.json before and after (no key value), the vault file names.",
    cost_basis="no model call (stand-in)", platform="linux", status="draft",
    covers=["S4-03"], sources=["packages/runtime/src/daemon/compose.ts:2020", "packages/vault/src/keyring.ts:36, 51",
                               "packages/runtime/src/setup/routes.ts:184", "wizard.ts:199-207, 251 (per the Windows verifier)"],
    unsure="Built from code reading; this item is the check.")
r014 = new_item(
    id="R0-14", run="R0", area="Safety rules",
    feature="The app's 'Create the repository' card is always answered 'Not now'",
    why_at_risk="packages/runtime/src/loop/repo-create.ts:40-42, 114 proposes 'Create the repository' / 'Not now' for a "
                "project without a repository, and github.ts:652 POSTs to /user/repos on yes. Creating repositories is "
                "forbidden.",
    method="A rule for every driver and every walk, Linux and Windows: when the card shows, press 'Not now' (remembered on "
           "the project, so it is not asked again). Rehearsed in R0-04. Never press 'Create the repository'.",
    bar="The driver and API logs of every run have no POST to /user/repos or /orgs/*/repos (checked in R7-01); no new "
        "repository appears on the owner's account (REST listing before and after).",
    evidence="logs/driver-*.log, api/*.json, repo listing before and after.",
    cost_basis="no model call", platform="linux, windows", status="firm",
    sources=["packages/runtime/src/loop/repo-create.ts:40-42, 114", "packages/capabilities/src/githost/github.ts:652"])
r6w20 = new_item(
    id="R6-W20", run="R6", area="Windows set-up",
    feature="The owner approves each change to his PC, one by one, before R6-W08 and R6-W01",
    why_at_risk="Hard rule: Windows work happens only with the owner's approval of each change to his PC. The draft's Q9 "
                "named three of more than twelve changes.",
    method="Before R6-W08 and R6-W01, show the owner the list and record a yes or no for each, with how it is undone in "
           "R7-03: sleep setting; Remote Control on and C:\\FrTest shared; C:\\FrTest itself (portable Node and drivers in "
           "C:\\FrTest\\drive); the FORERUNNER_HOME user variable; Credential Manager entries under forerunner-step4 (and "
           "forerunner-step4nogit for W-03); the test MSI installed over his build and his old build reinstalled; the "
           "DevTools port on the test install (CI and development use only, devtools.rs); Docker Desktop switched to "
           "Windows containers and back (W-07); the runner image removed, if W-07's download must be seen; Focus or Do Not "
           "Disturb (W-12); `subst X:` (W-04, undo `subst X: /D`); a folder in his OneDrive (W-19); the firewall rule "
           "removed and re-added (W-10); the W-13 reinstall cycle; Podman (W-11); a standard Windows account (W-18). A no "
           "skips the item that needs it, recorded as not tried.",
    bar="Every change made on the PC has a recorded yes before it is made, and its undo is done in R7-03 (or kept with the "
        "owner's yes).",
    evidence="C:\\FrTest\\logs\\approvals.txt (change, yes/no, time), R7-03's undo log.",
    cost_basis="no model call", platform="windows", status="firm",
    sources=["Hard rules (task)", "questions Q9"])
# place new items after their run's last item
def insert_after(new, after_id):
    idx = next(i for i, it in enumerate(p["items"]) if it["id"] == after_id)
    p["items"].insert(idx + 1, new)
    items[new["id"]] = new


insert_after(r013, "R0-12")
insert_after(r014, "R0-13")
idx_w08 = next(i for i, it in enumerate(p["items"]) if it["id"] == "R6-W08")
p["items"].insert(idx_w08, r6w20)
items["R6-W20"] = r6w20
runs["R0"]["item_ids"] += ["R0-13", "R0-14"]
runs["R6"]["item_ids"] = ["R6-W20"] + runs["R6"]["item_ids"]
A("R0-13", "new item", "zero-cost Linux check of the pre-seeded profile before the owner's PC depends on it",
  "The profile route is built from code reading (wizard.ts:199-207, :251).", "windows")
A("R0-14", "new item", "rule: 'Create the repository' is always answered 'Not now'; R7-01 checks the logs",
  "repo-create.ts:40-42, 114 and github.ts:652 would create a real repository on yes.", "safety")
A("R6-W20", "new item", "per-change approval list with undo for each", "Hard rule on the owner's PC; Q9 named 3 of 12+ "
  "changes.", "safety + windows")

# ---------------------------------------------------------------- cut order and ranks
new_cut = [
    {"rank": 1, "items": "R3b-07", "what": "the app's monthly calibration job (CAL-1d)"},
    {"rank": 2, "items": "R6-21", "what": "critic calibration on Windows (CAL-1c)"},
    {"rank": 3, "items": "R4-07, R6-W11", "what": "Podman on Linux and Windows"},
    {"rank": 4, "items": "R2-06", "what": "the cap lowered while work runs (NR-2 Variant B) and extra Variant B tries"},
    {"rank": 5, "items": "R5c-04", "what": "the six other specialists cut to three"},
    {"rank": 6, "items": "R5c-06", "what": "autonomy levels"},
    {"rank": 7, "items": "R5c-10, R5c-20", "what": "very long replies (U-085) and the extension card (U-021)"},
    {"rank": 8, "items": "R6-W16b, R6-W17", "what": "the monthly cap repeated on Windows and the subscription on Windows "
                                                   "(the task-budget pause on Windows, R6-W16, is never cut)"},
    {"rank": 9, "items": "R3b-02", "what": "the extra planner briefs (keep the 5 plans R1 and R3b-01 make anyway; the "
                                           "rubric still applies to them)"},
    {"rank": 10, "items": "R1 lines 16, 20, 26-27", "what": "secondary R1 lines (stop an answer, reviewer task, conflict "
                                                           "and take-out)"},
]
p["totals"]["cut_order"] = new_cut
for c in new_cut:
    for iid in [x.strip() for x in c["items"].split(",")]:
        if iid in items:
            items[iid]["cut_rank"] = c["rank"]
A("PLAN", "totals.cut_order / items.cut_rank", "R3a-06 removed from the cut order; ranks shift up by one",
  "R3a-06 is now never-cut.", "definition")

# ---------------------------------------------------------------- never cut
p["totals"]["never_cut"] = [
    "the two money stops: R2-01, R2-05",
    "the critic calibration gate: R0-10, R3a-01, R3a-02, R3a-03",
    "the owner's other calibration must-haves: R3a-06 (coder 1.2.0 eval set), R3b-01 (project-manager 1.2.0), R3b-05 "
    "(coder 1.2.0 test line), R3b-06 (tester 1.3.0; it has no eval set)",
    "a real model reads GIT_READ_ONLY_BRIEF_LINE: R4-01, R4-02",
    "the re-checks of findings that misled: R1-00, R1-04, R1-05, R1-07, R1-08, R1-09, R1-10, R1-15, R1-17, R1-20, R2-03, "
    "R2-07, R3b-04, R5a-01, R5a-02, R5a-03, R5a-05, R5a-06, R5b-01, R5b-02, R5b-05",
    "zero-cost checks that always run: R0-07; once the owner's PC is connected: R6-W08",
    "the money stop seen on Windows, once the PC is connected: R6-W16",
]
nc_ids = sorted({i["id"] for i in p["items"] if i["never_cut"]},
                key=lambda x: [r["id"] for r in p["runs"]].index(x.split("-")[0]) * 1000 +
                next(k for k, it in enumerate(p["items"]) if it["id"] == x))
p["totals"]["never_cut_ids"] = nc_ids
A("PLAN", "totals.never_cut / never_cut_ids", "+R0-10, R3a-06, R3b-01, R4-01, R4-02; R6-W08 and R6-W16 marked 'once the "
  "PC is connected'", "Every owner must-have is now never-cut; R6-W08 and R6-W16 need Q1.", "definition + windows")

# ---------------------------------------------------------------- runs: money and hours
hours = {"R0": 5.0, "R3a": 4.5, "R2": 3.5, "R4": 3.5, "R5c": 5.0, "R7": 3.5}
for r in p["runs"]:
    ids = r["item_ids"]
    non_opt = round(sum(items[i]["cost_usd"] for i in ids if not items[i]["optional"]), 2)
    opt = round(sum(items[i]["cost_usd"] for i in ids if items[i]["optional"]), 2)
    r["items_planned_usd"] = non_opt
    r["optional_usd"] = opt
    r["usd"] = round(non_opt + r["retry_allowance_usd"], 2)
    r["stop_at_usd"] = round(1.5 * r["usd"], 2)
    if r["id"] in hours:
        r["hours"] = hours[r["id"]]
runs["R6"]["stop_at_usd"] = 10.0
runs["R6"]["stops"] = [s.replace("Windows spend reaches USD 10: stop (the ledger rule, not the app's cap, keeps this ceiling).",
                                 "Windows spend reaches USD 10: stop (the ledger rule, not the app's cap, keeps this "
                                 "ceiling). Optional Windows items start only while Windows spend plus their 1.5x stays at "
                                 "or below USD 10; drop R6-22 first, then R6-21, then R6-W11. Spend of the W-03 nogit-home "
                                 "instance counts.") for s in runs["R6"]["stops"]]
runs["R6"]["call_budget"] = runs["R6"]["call_budget"]
A("PLAN", "runs[].usd / stop_at_usd / hours", "run figures recomputed from items; R6 stop 10.00 with the drop order; hours "
  "R0 3.5->5, R3a 2->4.5 (about 2.5 h to write live-9 for R3a-06, cost verifier), R2 2.5->3.5, R4 3->3.5, R5c 3->5, R7 2.5->3.5",
  "R6's 1.5x figure (10.96) was above its own USD 10 ceiling; step P's pace makes R0, R2, R5c and R7 tight; live-9 hours "
  "were counted nowhere.", "money + costs + windows")
R("costs: Windows ceiling = 1.5 x planned Windows (about USD 10.1)",
  "Decision: USD 10.00, the ceiling the plan states (map-windows.json notes) and two of three verifiers chose; after the "
  "cost corrections planned Windows is USD 6.76, so 1.5x (10.14) and 10.00 nearly agree.")

# ---------------------------------------------------------------- totals
non_opt_items = [i for i in p["items"] if not i["optional"]]
planned = round(sum(i["cost_usd"] for i in non_opt_items if not i["conditional"]), 2)
conditional_usd = round(sum(i["cost_usd"] for i in non_opt_items if i["conditional"]), 2)
optional_usd = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and not i["conditional"]), 2)
optional_conditional = round(sum(i["cost_usd"] for i in p["items"] if i["optional"] and i["conditional"]), 2)
retry = round(sum(r["retry_allowance_usd"] for r in p["runs"]), 2)
never_cut_usd = round(sum(items[i]["cost_usd"] for i in nc_ids), 2)
reserve = 15.0
t = p["totals"]
t["planned_usd"] = planned
t["conditional_usd"] = conditional_usd
t["retry_allowance_usd"] = retry
t["reserve_usd"] = reserve
t["planned_plus_reserve_usd"] = round(planned + conditional_usd + retry + reserve, 2)
t["optional_usd"] = optional_usd
t["optional_note"] = ("Optional items (CAL-1d, CAL-1c, Podman, Windows subscription) add about USD %.1f; X-10 (R6-22) adds "
                      "about USD %.1f only if Q3 is yes." % (optional_usd, optional_conditional))
t["margin_usd"] = round(73.0 - t["planned_plus_reserve_usd"], 2)
t["never_cut_usd"] = never_cut_usd
t["totals_note"] = ("planned_usd is the sum of cost_usd over non-optional, non-conditional items. conditional_usd "
                    "(R5b-05, R5c-12) and the runs' retry allowances (retry_allowance_usd) are counted on top in "
                    "planned_plus_reserve_usd, as if they all run. The draft's planned 45.4 was items 40.4 plus retry "
                    "allowances 5.0, which explains the 'mismatch' one verifier saw.")
t["reserve_note"] = ("The USD 15 reserve is earmarked: about USD 9 for re-runs of never-cut items (the money stops up to 3 "
                     "tries, one full re-run each of the critic subset, full set and skill cases, R3b-01/02, R3b-05, "
                     "R3b-06, less R3b's retry allowance), including R3b's '2 of 3 -> 3 more runs' (about +2.4) and R6-W16 "
                     "retries (about +1.5); about USD 6 for re-checks after fixes (R7-02). Anything beyond comes from the "
                     "money the owner names at USD 73.")
t["hours"] = round(sum(r["hours"] for r in p["runs"]), 2)
t["hours_note"] = ("About %.0f hours before fixes, plus about 4-6 hours per fix (failing test, review, every suite) and its "
                   "real-model re-check." % t["hours"])
t["ledger_rule"] = (
    "Every figure is measured: the app's cost_ledger in $FORERUNNER_HOME/data/state.sqlite (read with mode=ro), each bench "
    "home's ledger, and the rows tests/live/spend.json gains (spend.json held 1133 rows, USD 12.4189, before step 4). "
    "After every paid step a line in /tmp/frbench/step4/ledger/ledger.tsv. Stop an activity at 1.5 times its estimate. "
    "From USD 70 of step spend, only never-cut items and the re-checks after fixes start; at USD 73 all paid work pauses "
    "and the owner is told what is left (never-cut first) with its measured estimate; work goes on only after he names "
    "the new limit (he said on 20 Dec: 'USD 73 is fine, more when needed'). Machine backstops, because the 1.5x rule is "
    "manual: (1) before fr-4b's first Start, set its monthly cap to CHF 40 less fr-4's month spend; (2) set each R5a/R5b "
    "bench home's monthly cap to about CHF 2; (3) in each Start dialog type a session budget equal to what is left of that "
    "run's 1.5x stop (not in R2-04's session-budget part, R2-05, R2-06 or R6-W16b, whose fields are set by their methods); "
    "(4) R0-08's raise to CHF 50 only within money the owner named; (5) before each Start, add the item's 1.5x to the step "
    "total across all ledgers and do not start past USD 73 (or the owner's new limit); (6) if any re-check runs on or "
    "after 1 January, the app's month restarts, so the caps no longer bound the step total. Every tests/live command pins "
    "the API host (env -u ANTHROPIC_BASE_URL FORERUNNER_ANTHROPIC_API=https://api.anthropic.com).")
t["calendar"] = t["calendar"] + (
    " Allowance rule: read the weekly allowance before each run and start a run only if its hours x 1.5 points stay under "
    "88%. At 88%, finish the current item, press Stop all, quit the app from the tray, stop dockerd, Xvfb and Chromium, and "
    "write the ledger line; on Windows ask the owner to quit Forerunner. After the reset (27 Dec about 05:00 UTC), check "
    "that the ledger gained no row during the pause, then go on. Under pressure, run the owner's must-haves first (R2-01, "
    "R2-05, R0-10, R3a-01..03, R3a-06, R3b-01, R3b-05, R3b-06, R4-01, R4-02, then R6-W16 on the PC) and put R7's "
    "multi-agent judging after the runs. Last week 66.6 h of continuous work reached 96% (13 Dec 05:13 to 15 Dec 23:52), "
    "so about 64 h to 92%; app sessions keep spending while the Claude Code session is paused.")
t["owner_minutes"] = ("Windows: route A 40-60 minutes hands-on, but on call for the whole 4-6 hours (UAC, firewall and "
                      "SmartScreen prompts, toasts, screenshots, 'is the window visible' checks; agree a time window "
                      "first); route C about 150-200 minutes for the must-have set (W-08, W-01, W-02, W-03, W-07, W-09 "
                      "steps 13-15, W-12, W-13, W-15, W-16), about 5-7 hours for all; plus answering the questions.")
t["must_have_trace"] = [
    {"must": "a task budget stops work midway", "items": "R2-01 (+R6-W16 on Windows, record)"},
    {"must": "the monthly cap stops work midway", "items": "R2-05 (+R6-W16b on Windows, cuttable)"},
    {"must": "critic 1.7.0 calibrated", "items": "R0-10, R3a-01, R3a-02, R3a-03"},
    {"must": "project-manager 1.2.0 calibrated", "items": "R3b-01 (R3b-02 rubric, cuttable)"},
    {"must": "coder 1.2.0 calibrated", "items": "R3a-06, R3b-05"},
    {"must": "tester 1.3.0 calibrated (no eval set exists)", "items": "R3b-06"},
    {"must": "a real model reads GIT_READ_ONLY_BRIEF_LINE", "items": "R4-02, R4-01 (+R6-W09 on Windows, record)"},
]
t["risks"] = [
    "The app's month cap on fr-4 is CHF 40 (USD 50); planned in-app spend (R1+R2+R3b+R4+R5c) is about USD 32 (high range "
    "about USD 46-47). Its 80% line (CHF 32) only logs for an outer cap (loop.ts:865-870), but the raise-wake test "
    "(compose.ts:5521-5545) and the in-app eval runner (eval-runner.ts:200-205) stop at it, and CHF 40 is a hard stop. "
    "R3b-01, R3b-05, R3b-06, R4-01 and R4-02 run before R5c (as ordered), and R3a-06's CLI fallback runs before in-app "
    "spend reaches CHF 32. If CHF 32 is passed, R0-08's raise to CHF 50 applies, only within money the owner named.",
    "The lowered month cap is cached 60 s (compose.ts:1897): R2-05 and R6-W16b wait 65 s.",
]
t["known_limits"] = [
    "S4-07 (subscription allowance stop) is not checked with a real model (Q4): a money stop on the subscription route "
    "only.",
    "S4-72 (voice) is left to the owner's walk (Q8); U-024 Windows voice failed on 1.0.4 (31 Oct) and its fix fe6bdcc was "
    "never tried on Windows.",
]
A("PLAN", "totals", "recomputed from items (planned per the task's definition; conditional and retry allowances shown "
  "apart); reserve earmarked; machine backstops and allowance rule; must-have trace; risks; known limits; hours",
  "The must-haves were not all never-cut; the 1.5x rule is manual (fr-4b and benches would run at the CHF 150 default, "
  "defaults.ts:11); the plan only said session time 'can pause'; S4-07 and S4-72 had no item.",
  "definition + money + costs")
R("costs: reserve USD 20",
  "Decision: the reserve stays USD 15, earmarked (the cost verifier's other option): after the corrections the margin "
  "under USD 73 is still about USD %.1f, which covers R3b's extra runs and R6-W16 retries if the earmark runs short." % t["margin_usd"])
R("definition: after R2-05 restore the cap to about CHF 60",
  "Decision: the cap goes back to CHF 40 (the draft's figure), raised to CHF 50 only within money the owner named (cost "
  "verifier): CHF 60 = USD 75 would remove the machine backstop under the USD 73 step cap. The order risk is handled by "
  "running the R3b and R4 must-haves before R5c, which the plan's order already does.")

# ---------------------------------------------------------------- windows section
w = p["windows"]
w["facts"][1] = ("FORERUNNER_WEBVIEW_DEVTOOLS_PORT (apps/desktop/src-tauri/src/devtools.rs:18) works in any build of the "
                 "current code (lib.rs:190, no gate), but not in release 1.0.4 (added 2 Nov, ab80c537). R6 installs "
                 "desktop-windows-latest of run 50646573290, the MSI that CI's window job drove at head. When driven, the "
                 "only differences from a person's use are the open port and CalculateNativeWinOcclusion off. W-13's older "
                 "version is walked by hand only. Never run scripts/desktop-window-check.mjs against the step-4 install: "
                 "its --attach mode runs the fixed stand-in journey ('Set up later' :1847, a new project :1856-1868, "
                 "'Approve and start' :1897).")
w["facts"][2] = w["facts"][2] + (" Unverified for Remote Control: long commands, GUI programs outliving their command, a "
                                 "visible desktop session and the shell type; the go/no-go is their only check, and the 25 "
                                 "Oct note is a warning, not proof either way.")
w["facts"][3] = ("Only one Forerunner can run at a time (apps/desktop/src-tauri/src/lib.rs:155; a second start with other "
                 "variables only shows the running window, windows.rs:373-379): the owner's own Forerunner is quit first. "
                 "The test install uses its own data home and vault profile: FORERUNNER_HOME=C:\\FrTest\\home as a user "
                 "variable for the length of R6 and a pre-seeded config.json with profile step4, so the owner's data and "
                 "saved key (Credential Manager service forerunner-default, keyring.ts; security.md:49-90 wrongly says "
                 "'forerunner') are never moved or overwritten. It is still a fresh install as a person meets it: empty "
                 "home, no credentials, setup assistant. The session lists entry names only, never values.")
w["facts"][6] = w["facts"][6] + " It is the same MSI that CI's window job installed with msiexec /qn and drove."
for o in w["options"]:
    if o["id"] == "A":
        o["go_no_go"] = o["go_no_go"].replace(
            "If (2) or (3) fails: you double-click C:\\FrTest\\start-forerunner.cmd (written by the session: it sets FORERUNNER_WEBVIEW_DEVTOOLS_PORT=9333 and starts Forerunner.exe), and the session only attaches to the window (desktop-window-check.mjs --attach, lines 48-53) and keeps every command under 3 minutes.",
            "If (2) or (3) fails: you double-click C:\\FrTest\\start-forerunner.cmd (written by the session: it sets "
            "FORERUNNER_WEBVIEW_DEVTOOLS_PORT and starts Forerunner.exe), and the session attaches with its own per-item "
            "drivers (listTargets/connectPage from apps/mobile/e2e/cdp.mjs; never desktop-window-check.mjs) and keeps every "
            "command under 3 minutes.")
        assert "desktop-window-check.mjs --attach" not in o["go_no_go"]
        o["go_no_go"] += (" Also: (0) set the Bash tool timeout to 600000 ms for test (2). (2b) If the shell is Git Bash, "
                          "set MSYS_NO_PATHCONV=1 or run Windows commands through powershell -NoProfile -File x.ps1. (3b) "
                          "The owner confirms the notepad window is on his screen (tasklist alone is not enough). (5) "
                          "netsh interface ipv4 show excludedportrange protocol=tcp shows the chosen port is free. After "
                          "starting the app with the port, desktop-shell.log has 'WebView2 DevTools on port <n>' and netstat "
                          "-ano | findstr :<n> shows LISTENING before any driver attaches.")
        o["practical"] = o["practical"].replace(
            "The session copies a portable Node, scripts/desktop-window-check.mjs with the two files it imports (apps/mobile/e2e/cdp.mjs and webview-console.mjs, desktop-window-check.mjs:70-71) and one small driver script per item into C:\\FrTest\\drive",
            "The session copies apps/mobile/e2e/cdp.mjs and webview-console.mjs and one small driver script per item "
            "(importing only listTargets/connectPage) into C:\\FrTest\\drive, and runs them with a copy of C:\\Program "
            "Files\\Forerunner\\runtime\\node\\node.exe (Node 22); never scripts/desktop-window-check.mjs")
        o["owner_minutes"] = ("40-60 minutes hands-on (setup 10-15, installs and prompts 5-10, looking and screenshots "
                              "20-30), but on call for the whole 4-6 hour window; agree the time window first.")
        o["risks"] = o["risks"].replace("never opens .env.build or reads Credential Manager values",
                                        "never reads Credential Manager values; no key file is put in a shared folder")
    if o["id"] == "C":
        o["go_no_go"] = ("1-probe.cmd prints done, and probe.log has a docker version line and three numeric exit codes "
                         "(any value). W-08 is judged afterwards on its own bar.")
        o["owner_minutes"] = ("About 150-200 minutes for the must-have set (W-08, W-01, W-02, W-03, W-07, W-09 steps 13-15, "
                              "W-12, W-13, W-15, and W-16 with Costs screen and toast screenshots as evidence); about 5-7 "
                              "hours for everything.")
    if o["id"] == "B":
        o["feasibility"] = o["feasibility"].replace("run 41495902701 passed in 2.48 minutes",
                                                    "run 41495902701's window job took 3.5 minutes, 2.3 at head; "
                                                    "build-item.yml:110 already reads secrets.ANTHROPIC_API_KEY, whose "
                                                    "existence is unknown, and a new workflow would still be a write to "
                                                    "the public repo's default branch")
for e in w["items_by_option"]:
    if e["item"] == "R6-21":
        e["A"] = "no (Route C only: no key file may sit in the shared folder)"
        e["C"] = "yes, with a launcher pack in C:\\FrTest\\r621"
w["items_by_option"].insert(0, {"item": "R6-W20", "source": "verification",
                                "title": "The owner approves each change to his PC before it is made", "A": "yes",
                                "C": "yes", "B": "no"})
for f in p["coverage"]["features"]:
    if f["feature_id"] == "S4-03" and "R0-13" not in f["step4_items"]:
        f["step4_items"].append("R0-13")
A("PLAN", "windows.items_by_option / coverage", "R6-W20 added; R6-21 marked Route C only; R0-13 added to S4-03",
  "Follows the item changes above.", "windows")
A("PLAN", "windows.facts / options", "DevTools facts (release 1.0.4 has no port; the CI-driven MSI); --attach fallback "
  "deleted; go/no-go additions (timeout, MSYS, visible window, port checks); route C go/no-go and must-have set with W-16 "
  "and 150-200 min; route A on-call note; route B timing; Remote Control facts marked unverified; profile route fact",
  "--attach runs the fixed stand-in journey and would spend real money; 'three non-zero results' is W-08's pass bar; "
  "devtools.rs came in after v1.0.4.", "windows")

for c in p["changes_after_review"]:
    if c.get("topic") == "Windows data claims conflict":
        c["what"] = c["what"] + (" (Reversed by the verification of 20 Dec: Windows now uses a separate data home, "
                                 "FORERUNNER_HOME as a user variable for the length of R6, and a separate vault profile "
                                 "step4, so the owner's data and saved key are never moved or overwritten; this is still a "
                                 "fresh install as a person meets it.)")
        c["outcome"] = c["outcome"] + "; reversed on verification"
    if c.get("topic") == "Money stop rules disagree":
        c["what"] = c["what"].replace("and those may go on up to the Q5 limit (default USD 85).",
                                      "(changed on verification: at USD 73 all paid work pauses until the owner names a "
                                      "new limit).")
p["changes_after_review"].append({
    "critic": "verification", "kind": "must fix", "topic": "Windows data and key handling", "outcome": "changed",
    "what": "Windows uses a separate data home (FORERUNNER_HOME as a user variable for the length of R6) and a separate "
            "vault profile (step4), so the owner's data and saved key are never moved or overwritten. This is still a "
            "fresh install as a person meets it: empty home, no credentials, setup assistant. The rename route would have "
            "opened his forerunner-default entries (compose.ts:2020) and hidden the setup assistant (routes.ts:184)."})
A("PLAN", "changes_after_review", "the declined FORERUNNER_HOME route reversed; a new entry records why",
  "The stated reason ('every start would need a launcher') is false for a user variable; the plan already used "
  "FORERUNNER_HOME in R6-W03.", "windows")

# ---------------------------------------------------------------- questions
qs = {q["id"]: q for q in p["questions"]}
qs["Q1"]["question"] += " And which Forerunner build is installed now (the sha256 of Forerunner.exe), so it can be put back?"
qs["Q1"]["default"] = ("The Linux runs go ahead. Windows waits until you name a time; then route A is tried first and route "
                       "C is used if A's 10-minute test fails. Until then the hand-over lists Windows as not done and says: "
                       "U-114's .GIT/GIT~1 protection has not been seen on a real Windows PC with a container engine, and "
                       "the guide must not claim it; the task budget and monthly cap stops were seen only on Linux; U-024 "
                       "Windows voice stays open; every binding step-4 must-have was met on Linux.")
qs["Q2"]["question"] = ("May step 4 write set-up files into forerunner-sandbox? Everything that depends on a yes: "
                        ".claude/skills (R0-12, R1), docs/runbook.md (R1), hooks-site/ (R4-02), committed links pushed with "
                        "git push (R4-04), the U-108 set-up (R4-03), the LFS .gitattributes, CON.txt and readme.md (R6-W14), "
                        "the long-path branch (R6-W05), and the large files of U-110 step 9. With a yes, every write goes on "
                        "a seed branch step4-seed-<date>, never on main, and is removed at the end by a new deleting commit "
                        "through the contents API, never a force-push or a history rewrite.")
qs["Q2"]["default"] = ("No: the no-push route, as step P actually did (it asked, got no answer and did not push; local "
                       "repositories and app-made projects, skills from a local folder). Items that cannot run without a "
                       "push are recorded as not tried.")
qs["Q3"]["question"] += (" Only you add the second account as a collaborator, yourself on GitHub; the session never changes "
                         "the repository's settings or invitations.")
qs["Q3"]["default"] = "Not tested; the automated two-people journey stands in. About USD 1.2 if yes."
qs["Q4"]["why"] += (" The subscription token would be saved under the test profile (forerunner-step4), never next to your "
                    "own entries, and deleted in R7-03.")
qs["Q8"]["why"] = ("Voice on Linux cannot be tested in the container. The last real Windows voice check (U-024, 1.0.4, 31 "
                   "Oct) failed; the fix fe6bdcc has never been tried on Windows and U-024 is still open (S4-72).")
qs["Q9"]["question"] = ("May step 4 make each of these changes on your PC (each has its undo in R7-03, and you can refuse "
                        "any one; R6-W20 records your answers): sleep setting; Remote Control on and C:\\FrTest shared; "
                        "C:\\FrTest itself; the FORERUNNER_HOME user variable; Credential Manager entries under "
                        "forerunner-step4; the test MSI installed over your build and your old build reinstalled; Docker "
                        "Desktop switched to Windows containers and back (W-07); the runner image removed, if W-07's "
                        "download must be seen; Focus or Do Not Disturb (W-12); subst X: (W-04); a folder in your OneDrive "
                        "(W-19); the firewall rule removed and re-added (W-10); Podman (W-11); a standard Windows account "
                        "(W-18)?")
qs["Q9"]["why"] = "The hard rule: Windows work happens only with your approval of each change to your PC."
qs["Q9"]["default"] = "No changes beyond the ones you approve; an item whose change you refuse is recorded as not tried."
assert "about 34 hours of session time plus fixes" in qs["Q10"]["question"]
qs["Q10"]["question"] = qs["Q10"]["question"].replace(
    "Step 4 needs about 34 hours of session time plus fixes.",
    "Step 4 needs about 42 hours of session time before fixes, plus about 4-6 hours per fix (and the weekly allowance "
    "may pause work until its reset on 27 Dec).").replace("to about 28-30 Dec?", "to about 28-30 Dec, or later if fixes "
    "are needed?")
p["questions"] = [q for q in p["questions"] if q["id"] != "Q5"]
p["questions"].append({"id": "Q12", "question": "Step P's profile /home/frp/fr-p still holds a vault with your key and "
                       "token. May step 4 delete that vault at the end?",
                       "why": "Real project data under /home/frp/fr-p is read only under your rules, so step 4 does not "
                              "touch it without your word.",
                       "default": "No: it stays as it is."})
p["questions"].append({"id": "Q13", "question": "May the test token be used to read the public repository anthropics/skills? "
                       "Find skills does this by itself on a profile that holds the token (it sends the profile's GitHub "
                       "token to every github.com source, and anthropics/skills is listed by default).",
                       "why": "Your rule allows the test token only on forerunner-sandbox. Without a yes, R5c-15 steps 8-11 "
                              "are not tried, Find skills runs on a profile without the token, and the default source is "
                              "removed before any search on the token profile.",
                       "default": "No."})
p["questions"].append({"id": "Q14", "question": "Two app faults would be met by step 4's runs: (a) at 80% of the monthly cap "
                       "or a project budget the log says 'finish the current task, start nothing new', but new tasks still "
                       "start (confirmed in code); (b) a project linked to a local folder may have its plan's file checks "
                       "sent to GitHub (to be confirmed at no cost in the R0-04 rehearsal). Fix them before the runs that "
                       "meet them, or record them as step 4 findings?",
                       "why": "Your 9 Dec rule fixes what misleads. Fixing first means the runs check the fix once; "
                              "recording first means paying for a re-check after the fix.",
                       "default": "Fix before the runs that meet them (R2-04, R2-05, R2-06, R6-W16b for (a); R1-00, R3b-01, "
                                  "R3b-04 for (b) if confirmed), with a failing test first, a review and every suite; R0, "
                                  "R3a and the rest of R1 go ahead on a08c9618 meanwhile."})
A("PLAN", "questions", "Q10 hours updated to about 42 h plus 4-6 h per fix; Q5 dropped (answered 20 Dec: 'USD 73 is fine, more when needed'; the rule is in ledger_rule); Q1, "
  "Q2, Q3, Q4, Q8, Q9 corrected; Q12 (fr-p vault), Q13 (test token on anthropics/skills), Q14 (fix before or record) added",
  "Q2's 'as step P did' was false; Q9 named 3 of 12+ PC changes; Q8 implied the voice check passed; Q5 re-asked an "
  "answer.", "safety + windows + money")
R("money: keep Q5 with default 'at USD 73 pause and ask'",
  "Merged: Q5 is dropped as answered (safety), and its stop rule (money: pause at USD 73 and ask, no default USD 85) is "
  "the ledger rule.")
R("safety: past USD 73 the never-cut work continues and the owner is told at each further USD 10",
  "Decision: the owner's words were 'USD 73 is fine, more when needed' (status-notes.md:2569). Spending past a stated cap "
  "without a named amount is money he has not agreed to; at USD 73 all paid work pauses and he names the next limit.")

# ---------------------------------------------------------------- overview
p["overview"]["money"] = ("Cap USD 73, more when needed (you said so on 20 Dec): at USD 73 all paid work pauses and you are "
                          "told what is left and its measured estimate. Every figure comes from the spend ledgers, never "
                          "from an estimate: the app's own ledger, the test benches' ledgers and tests/live/spend.json. "
                          "Planned about USD %.0f (plus USD %.1f conditional and USD %.1f retry allowances) plus USD 15 kept "
                          "back for re-runs = about USD %.0f." % (planned, conditional_usd, retry, t["planned_plus_reserve_usd"]))
p["draft_items"] = [i["id"] for i in p["items"] if i["status"] == "draft"]

# ---------------------------------------------------------------- product findings
pf = [
    {"title": "The 80% line of the monthly cap or a project budget says 'start nothing new', but new tasks still start",
     "evidence": "packages/runtime/src/agent/loop.ts:865-870 emits 'budget at 80% or reserve reached: finish the current "
                 "task, start nothing new' and sets a run-local flag returned at :1354 that nothing reads; "
                 "packages/runtime/src/session/runner.ts:2934-2938 takesNothingNew reads only closing, budget.noNewWork, "
                 "abort and paused; noNewWork is set only by the session budget (packages/runtime/src/enforcement/"
                 "budget.ts:450-506). docs/requirements.md:155 (I.5, done) promises it for every cap.",
     "by_owner_rule": "misleads (group 2): a person reads a promise the app does not keep at the month and project level",
     "before_step4": True, "when": "before R2-04, R2-05, R2-06 and R6-W16b run (Q14 default)", "source_dimension": "money"},
    {"title": "repoRefOf reads an absolute local folder path as a GitHub owner/name",
     "evidence": "packages/runtime/src/session/intake.ts:792-808 returns {owner:'fr4-work', name:'u110-a'} for "
                 "/home/frp/fr4-work/u110-a (4 path parts, no isAbsolute check); used at :1304 (withPlannedFileWaits asks "
                 "gitHost.getFile; a file it cannot tell about counts as not there, plan-files.ts:134-140), :2006 "
                 "(docsTarget 'repository'), :2024, :3275, :3313, :3662; compose.ts:3457 checks isAbsolute for the same "
                 "field. End-to-end effect not run.",
     "by_owner_rule": "misleads if confirmed (plan card waits and criteria notes about files that exist); unverified end "
                      "to end",
     "before_step4": True, "when": "confirm at no cost in the R0-04 rehearsal; if confirmed, fix before R1-00, R3b-01, R3b-04 "
                                   "(Q14 default)", "source_dimension": "bars"},
    {"title": "Live critic calibration harness fails at head before any model call",
     "evidence": "tests/live/test/live-3-phase3.live.test.ts:174 expects 20 coder tasks and :233 expects 40; each set holds "
                 "32, 12 of them helper cases (evals/test/eval-sets.test.ts:27-33). The command in gates.md:39 cannot run.",
     "by_owner_rule": "not person-facing; blocks the owner's critic and coder calibration must-haves",
     "before_step4": True, "when": "R0-10, before any paid call (a test-only change)", "source_dimension": "definition"},
    {"title": "A lowered monthly cap is not seen by a run for up to 60 s, although 'Left this month' already shows it",
     "evidence": "packages/runtime/src/daemon/compose.ts:1897 caches the caps 60 s per human and project; forget "
                 "(compose.ts:1875) is called only from roomFor (:5540), not when monthly_cap or a project budget is set; "
                 "'Left this month' is read fresh (start-gate.ts:244-256). A Start in that window plans under the old cap "
                 "and later meets a hard month stop with no wrap-up.",
     "by_owner_rule": "rough edge (group 3): rare (60 s after lowering), the money stop still holds",
     "before_step4": False, "when": "record; R2-05 and R6-W16b wait 65 s", "source_dimension": "money"},
    {"title": "An empty Start-dialog budget field says the session runs with the project's default while the month holds "
              "it to what is left; the daemon's month-pause sentence is not shown",
     "evidence": "apps/ui/src/pages/project/StartSessionDialog.tsx:348, :684-691; typing CHF 5.00 is refused (:309-327, "
                 ":811); monthPauseSentence is computed (start-gate.ts:422-480, start-words.ts:20-21) and returned "
                 "(server.ts:2215-2300, :2610-2626) but no page renders it for Start.",
     "by_owner_rule": "rough edge (group 3): the same hint also shows 'Left this month', so the person is not stopped",
     "before_step4": False, "when": "record", "source_dimension": "money + bars"},
    {"title": "Tester prompt changed without an eval set; the coder set was not re-run and recorded",
     "evidence": "adding-a-specialist.md:565-567 (each specialist needs a set before its prompt changes; tester has "
                 "evalTaskCount 0) and :370-373 (re-run and record with the new promptVersion in gates.md); tester went to "
                 "1.3.0 in 9f3ccdd7; gates.md has no coder pass rate.",
     "by_owner_rule": "process rough edge, not person-facing",
     "before_step4": False, "when": "record; R3a-06's result goes into gates.md in R7-05", "source_dimension": "definition"},
    {"title": "U-114 walk steps 10 and 13 contradict the git read-only brief line",
     "evidence": "docs/status/UPDATE-LOG.md:1906-1967 steps 10 and 13 ask the model to run git config or write "
                 ".git/config; GIT_READ_ONLY_BRIEF_LINE (executor.ts:714-715) says git config is not the model's to run.",
     "by_owner_rule": "misleads the owner's walk (a doc): a correct decline could be judged a failure",
     "before_step4": False, "when": "R4-01's bar accepts a decline in step 4; reword the U-114 steps before hand-over",
     "source_dimension": "definition"},
    {"title": "The skills reader sends the person's GitHub token to every github.com source, including the default "
              "anthropics/skills",
     "evidence": "packages/runtime/src/skills/source-git.ts:250-262 (tokenFor for any URL on the token's origin); "
                 "sources.ts:38-39 (anthropics/skills is a default source); fetch.ts:206-207 (a search refreshes sources "
                 "older than an hour).",
     "by_owner_rule": "rough edge (hygiene), not person-facing",
     "before_step4": False, "when": "record; the plan avoids it (Q13, R0-09)", "source_dimension": "safety"},
    {"title": "The tests/live harness lets ANTHROPIC_BASE_URL decide where the API key is sent",
     "evidence": "tests/live/src/harness.ts:264 passes baseURL only if FORERUNNER_ANTHROPIC_API is set; otherwise the SDK "
                 "reads ANTHROPIC_BASE_URL; cli/main.ts:665-670 pins it for bench-live.",
     "by_owner_rule": "developer harness, not person-facing",
     "before_step4": False, "when": "record; every live command in the plan pins the host", "source_dimension": "safety"},
    {"title": "security.md names the wrong Windows Credential Manager service",
     "evidence": "docs/maintainers/security.md:49-90 says 'forerunner'; keyring.ts keyringServiceName gives "
                 "'forerunner-<profile>' and compose.ts:2020 uses 'default'; setup-guide.md:342-361 is right.",
     "by_owner_rule": "maintainer doc rough edge, not person-facing",
     "before_step4": False, "when": "record", "source_dimension": "windows"},
    {"title": "Going back from a test build to 1.0.4 runs the old app on a newer database with no warning",
     "evidence": "packages/state/src/migrations/index.ts:113-136 has no check for a schema newer than the code; migrations "
                 "0007-0016 came after v1.0.4; docs/setup-guide.md:409 says 'To go back, install the released MSI over it'. "
                 "Harm not verified; step 4's profile route avoids it.",
     "by_owner_rule": "may mislead (unverified harm): the docs sentence may be enough",
     "before_step4": False, "when": "record", "source_dimension": "windows"},
    {"title": "COST.md does not record December real-model spend",
     "evidence": "docs/status/COST.md last changed 2026-10-26 (7f782289); the 6 Dec early check (USD 1.3763) and step P "
                 "(USD 3.824411) are missing.",
     "by_owner_rule": "records gap, not person-facing",
     "before_step4": False, "when": "R7-05", "source_dimension": "costs"},
    {"title": "Not faults (recorded for the plan): linked-folder briefs leave out GIT_READ_ONLY_BRIEF_LINE and open no "
              "sandbox; the runner image has no forerunner.sandbox label; a second start with other variables only shows "
              "the running window; no screen adds a skill by typed text",
     "evidence": "executor.ts:693-696, sandbox.md:299-300; container.ts:222-240; lib.rs:155, windows.rs:373-379; "
                 "SkillsGroup.tsx, FindSkillsDialog.tsx:211-224.",
     "by_owner_rule": "not a fault (by design); test plans must work with them",
     "before_step4": False, "when": "plan corrections only", "source_dimension": "definition + windows + bars"},
]

# rejected (not applicable)
R("safety: L-05 why_at_risk (the test token expired during step P)",
  "That text is in map-driver.json (L-05), not in plan.json; the plan's use of it, R0-06's expiry read, is corrected.")
R("definition: R6-W16b has cut_rank 9 but optional false (listed as a defect)",
  "Not a defect: planned-but-cuttable items carry a cut_rank with optional false (R2-06, R5c-04, R5c-06, R5c-10, R5c-20), "
  "and R6-W16b follows that pattern.")
R("bars: R1-05 bar 'and the critic sends the task back' for planted mistakes",
  "The planted copies are made offline with no model call (the item's own method); the tests failing is the bar.")
R("definition: R3b-01 cost USD 1.2 as a change", "Already USD 1.2 in the draft; no change needed.")

p["verification"] = {
    "date": "2026-12-20T17:58Z",
    "applied": applied,
    "rejected": rejected,
    "product_findings": pf,
}

json.dump(p, open(OUT, "w"), indent=1, ensure_ascii=False)
json.load(open(OUT))
print("written", OUT)
print("planned", planned, "conditional", conditional_usd, "retry", retry, "reserve", reserve,
      "p+r", t["planned_plus_reserve_usd"], "margin", t["margin_usd"], "optional", optional_usd,
      "opt-cond", optional_conditional, "never_cut", never_cut_usd, "n_nc", len(nc_ids), "hours", t["hours"])
print("applied", len(applied), "rejected", len(rejected), "drafts", len(p["draft_items"]))
