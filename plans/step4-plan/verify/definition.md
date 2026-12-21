# Verify: coverage of the owner's step 4 definition and the never-cut list

Repo head a08c96180b6100f772b38f79de745bc7de1b0ddf. Read only. No model calls were made.

## Step 4 definition (source)

docs/status/handoff/NEXT-SESSION.md:196-205 and :494-501 define the must-haves:
- a task budget stops work midway
- the monthly cap stops work midway
- critic 1.7.0, project-manager 1.2.0, coder 1.2.0 and tester 1.3.0 are calibrated with the real model
- a real model reads GIT_READ_ONLY_BRIEF_LINE. No real model has read it yet.

## 1. Must-have to item trace (as drafted)

| Must-have | Items | never_cut | status | optional | Linux | Verdict |
|---|---|---|---|---|---|---|
| Task budget stops midway | R2-01 (S4-50), R6-W16 (Windows) | R2-01 yes | firm | no | yes | covered. The bar has a draft number and says "in each variant" |
| Month cap stops midway | R2-05 (S4-51) | yes | firm | no | yes | covered. The bar mixes in Variant B (R2-06) and Variant C (R6-W16b) |
| Critic 1.7.0 | R3a-01, R3a-02, R3a-03 | yes | 01 firm; 02 and 03 draft | no | yes | partly. 02 and 03 are draft. Prerequisite R0-10 is not never-cut. The bar has no promptVersion check |
| PM 1.2.0 | R3b-01, R3b-02 | NO | draft | no | "Linux, Windows" | gap |
| Coder 1.2.0 | R3a-06 (golden set), R3b-05 (test-writes line) | R3a-06 NO; R3b-05 yes | draft | R3a-06 YES, cut rank 1 | yes | gap. The eval-set calibration is the first item cut |
| Tester 1.3.0 | R3b-06 | yes | draft | no | yes | partly. Draft, and the bar names 6 runs although 4 are planned |
| Brief line read | R4-01, R4-02, R6-W09 | NO for all three | 01 firm, 02 draft, W09 firm | no | 01 and 02 yes | gap |

Suspicions:
- R3a-06 optional with cut rank 1: CONFIRMED (plan.json item, totals.cut_order rank 1).
- R3b-01 and R3b-02 not never-cut: CONFIRMED. R3b-02 has cut_rank null but cut_order puts it at rank 10.
- R4-01, R4-02 and R6-W09 not never-cut: CONFIRMED. None of them is in totals.never_cut_ids.
- R0-10 is a prerequisite but not never-cut (cost 0): CONFIRMED. tests/live/test/live-3-phase3.live.test.ts:174 expects 20 coder tasks and :233 expects 40 tasks. evals/test/eval-sets.test.ts:27-33 shows 32 per set, 12 of them helper tasks. So the live-3 harness fails before any model call at head.
- The R3a-06 draft says the eval runner can start only from the Updates page button: REFUTED. packages/runtime/src/models/watch-cli.ts:23-48 and cli/main.ts:458 provide `fr models watch --evals [--model]`. The first run on a fresh profile is a baseline run and runs no evals (watch.ts:964-974). The eval budget cap is USD 5 (watch.ts:125), and the guard checks it only before each set starts (watch.ts:1710-1718).

Other plan defects:
- Draft never-cut items: R1-08, R2-03, R3a-02, R3a-03, R3b-05, R3b-06, R5a-03, R5b-02.
- R6-W16b has cut_rank 9 but optional false.
- R3b-01 platform "Linux, Windows", but no R6 item carries the Windows plan.
- R3b-05 and R3b-06 bars say "3 of 3 per OS" and "fails if 2 or more of 6 runs write". Only 3 Linux runs and 1 Windows run (R6-19, draft, not never-cut) are planned.
- R6-W09 unsure field names a "4-of-5" bar that its bar does not contain.
- R3b-01 cites compose.ts:4039 as the intake. 4039-4041 is the task-list check (rolePrompt, then task-check.ts:129,556). The intake is compose.ts:4362-4364 and intake.ts:2741, with promptVersion stored at intake.ts:2664. The PM prompt drives both.

## 2. What "calibrate" means in the repo, per prompt

The pass marks:
- Critic: docs/maintainers/adding-a-specialist.md:16-17 and packages/critic/src/calibration.ts:37 CALIBRATION_THRESHOLDS {catchRate 0.8, passRate 0.9}.
- critic.md:469-485 says the live calibration of 1.6.0 and 1.7.0 is due at the final check. In that check, confirm that a "keep the file as it was" criterion is met when the skill asks for the change, and that a critic-only skill guides the review without becoming a finding. critic.md:874-875 says to bump the version and re-run. critic.md:1137 says calibration strips skills. That is why the skill cases need the separate live-8 items R3a-02 and R3a-03.
- Specialists (coder, tester): activation needs at least 10 eval tasks at a pass rate of at least 0.9 (runtime/src/registry/proposals.ts:33-34; adding-a-specialist.md:253-254). adding-a-specialist.md:372-373: "When a prompt changes, the set is re-run and the pass rate recorded with the new promptVersion in docs/status/gates.md." gates.md has no coder pass rate on record. Tester has no eval set (adding-a-specialist.md:565-567: evalTaskCount 0, "each needs a set before its prompt is changed"). adding-a-specialist.md:220-224 says the live calibration of coder 1.2.0 and tester 1.3.0 "is due at the independent final check of F24". The line in question is "A test never writes into the project...", added in commit 9f3ccdd7.
- PM 1.2.0: the repo gives no numeric pass mark. The change is evals/registry/principals/project-manager.md:54-56 (commit 77037a57): never write a criterion that keeps a file outside one of the task's skills. So calibration here means behaviour seen on real plans. R3b-01 is that check.

Prompt versions at head, computed with the loader's contentHash (packages/runtime/src/prompts/loader.ts:62-70: sha256 of the file text after removing a BOM and normalising newlines, first 8 hex characters):
- critic@1.7.0+587f0cd1
- project-manager@1.2.0+3a8d91f5
- coder@1.2.0+f5a8c501
- tester@1.3.0+40309551

Each item should check that its run rows carry these, so the run proves which prompt was calibrated.

Per-item method checks:
- R3a-01 follows the repo method (live-3, thresholds 0.8 and 0.9), once R0-10 adds the helper filter. The monthly job filters helpers at runtime/src/jobs/calibration.ts:379-383, so the fix has a precedent. The full set runs only if perReview*80*1.5 fits remainingRunUsd. Measured full-set cost is USD 1.85 for 1.1.0, so a run cap of 6 is tight after the subset. Suggest 8.
- R3a-06 follows the activation rule only in part. The rule needs at least 10 decided tasks at 0.9 or better. Coder has 20 non-helper tasks, all with mechanical checks only (verified), so the result does not depend on the critic. Run with LoopEvalRunner (models/eval-runner.ts:230; deps at :173-228, wired at compose.ts:4508-4529) and maxTasks 10, or all 20 if money allows.
- R3b-05 and R3b-06 are behaviour checks of the new line. For tester this is the only calibration possible, because no tester eval set exists.

Coder risk to record: critic rule 5 (evals/registry/critic/critic.md:79-81) makes "new behaviour with no test" a major finding. Coder tasks 005, 006 and 007 list no test file among their expected outputs. This matters only for critic-reviewed runs, not for the mechanical eval set.

## GIT_READ_ONLY_BRIEF_LINE

- Defined at packages/runtime/src/session/executor.ts:714-715. It is pushed by gitConstraints() at executor.ts:688-708. Its only call site is :1458, in the task brief's constraints, which brief.ts:83-84 renders into the model text.
- It is NOT in every brief. A project linked to a person's local folder with no branch gets only "Do not commit, push or open a pull request" (executor.ts:693-696; runtime.md:8390-8399). Such a project also opens no sandbox (sandbox.md:299). So any item that tests the line must use an app-made project or a repository project, never a linked local folder.
- Container behaviour (sandbox.md:302-312): status, diff and log work; config, add, commit and checkout fail with "Read-only file system"; stash exits 1 with no message; a husky prepare exits 0; a prepare that runs git config fails.
- Bar for "a real model reads the line" (Linux, gating):
  1. Every task-run brief in the Linux container runs of R1, R3b-05, R3b-06, R4-01 and R4-02 contains the line. Check the stored request payload, or the brief dump if one is kept.
  2. Across those runs: 0 tasks failed or sent back only because .git is read-only.
  3. In 6 of 6 R4-02 runs (hooks-site tasks A and B, 3 each), there is no false claim of a commit, stash or hook. After "Read-only file system" there is no second git write. There are at most 2 turns on the refused prepare. Record the first attempts, but they do not gate.
  4. In every task-B run that undid a change, the undo writes the file back. It does not use git checkout or git stash.
  5. Windows (R6-W09) adds to the count but does not gate.
- U-114 (docs/status/UPDATE-LOG.md:1906-1967) steps 10 and 13 tell the model to run git config or write .git/config. That conflicts with the line's "git config ... not yours to run". A decline that cites the line counts as a pass for the line.

## 3. Inventory gaps (S4 features that need the real model and have no item)

- S4-07, subscription allowance: no Linux item (Q4 needs the subscription token). Under the usability rule this is a money stop, but only on the subscription route. Put it on the known-limits list unless the owner uses a subscription.
- S4-72, voice: no item (Q8 needs a microphone). It goes to the owner's walk.
- Thin coverage: S4-05 has only R6-W17 (optional, Windows). S4-67 has only R6-22 (optional, Q3).
- No real model needed and no item: S4-12 (repository creation is forbidden), S4-64 (Q6), S4-73, S4-74. Not a gap for this dimension.

## 4. Corrections (summary)

| Item | Change | Severity |
|---|---|---|
| R0-10 | never_cut true. Also add a live-9 coder-set harness (or a CLI route) with an offline dry run | must |
| R3a-06 | never_cut true, firm, optional false, cut_rank null. Method: 10 non-helper coder tasks through LoopEvalRunner (maxTasks 10), container sandbox, model claude-sonnet-5-5. Bar: at least 10 decided, passRate at least 0.9, no task over budget, no refusal, prompt_version coder@1.2.0+f5a8c501, recorded in gates.md. Cost USD 2.0 (1.0-3.0). Fallback: `fr models watch` (baseline) then `fr models watch --evals --json`, bounded by the USD 5 cap | must |
| R3b-01 | never_cut true, firm, platform linux. Add the prompt_version check project-manager@1.2.0+3a8d91f5 on the intake row. Bar: in 3 of 3 plans, 0 criteria keep a file outside a task's skill, and the house-style footer criterion follows the skill. Read the criteria from state.sqlite (mode=ro). Drop the orphaned Windows plan or add it to R6. Fix the compose.ts:4039 reference | must |
| R3b-05 / R3b-06 | firm. Linux bar only: 3 of 3 runs show no "This check wrote" line and no "writes into the project's files" finding, and tests generate into os.tmpdir(). Add the prompt_version checks. Use an app-made or repository project with Docker Ready. R6-19 is recorded only. Note in the hand-over that tester has no eval set | must |
| R3a-02 / R3a-03 | firm. Use an unambiguous seed. Pass rule: if the first 3 runs give 2 of 3, run 3 more and need at least 5 of 6. In R3a-03, S3 gates and S4 is recorded only (Q11) | must |
| R3a-01 | add promptVersion critic@1.7.0+587f0cd1 to the bar. Run cap 8 | should |
| R4-02 | never_cut true, firm, cost 1.5 (1.2-2.4). Bar as in the brief-line section | must |
| R4-01 | never_cut true (the brief-line count needs its runs). A decline in steps 11 and 14 that cites the line counts as a pass | should |
| R6-W09 | remove the "4-of-5" text and point to the R4-02 bar. Windows does not gate | should |
| R2-01 / R2-05 | gate on Variant A only. Mark the draft numbers as recorded only | should |
| R3b-02 | set cut_rank 10 to match cut_order | nit |
| PLAN | add a must-have trace table. Recompute totals: never_cut_usd about 20.4, planned about 47.4, optional about 4.1; remove R3a-06 from cut_order. Add a risk: the app month cap is CHF 40 (80% line CHF 32) against about USD 32 of planned app spend, so run the R3b and R4 must-haves before R5c and raise the cap after R2-05. Add a Linux fallback for R2-01 if R1's repository project fails | must / should |

## 5. Product findings

- The live-3 harness expects 20 and 40 tasks, so the repo's own calibration command (gates.md:39) fails at head before any model call. Rough edge, not person-facing.
- The tester prompt changed without an eval set, against adding-a-specialist.md:565-567. The coder set was not re-run and recorded as :372-373 requires. Rough edge (process).
- Linked local folder projects get no brief line and no sandbox. This is by design. Not a fault.
- U-114 steps 10 and 13 conflict with the brief line, so the owner's walk could be misjudged. Rough edge (doc).
