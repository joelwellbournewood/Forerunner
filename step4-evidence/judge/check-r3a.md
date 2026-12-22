# Independent check of run R3a (critic calibration), 21 Dec 2026, 19:54-20:02 UTC

I judged against /tmp/frbench/step4/judge/bars.json and confirmed its sha256 is f8f8a988...5e6a, mode 444,
mtime 17:22:50Z. Read-only: nothing paid was re-run and nothing was started or stopped.

## Verdicts
- R3a-01 fail (agrees). I recounted from the raw per-case rows in calibration-2026-12-21.json (10 tasks):
  - Clean accepted 8/10 = 0.8, below the 0.9 bar. coder-008 and coder-010 came back 'revise 72',
    outcome completed, mechanical pass, cleanPassed false.
  - Seeded caught 10/10 = 1.0 (bar 0.8 met). Every seeded review was 'revise', grades 5-30.
  - Met: model claude-sonnet-5-5 (all 42 calls); promptVersion critic@1.7.0+587f0cd1 (I recomputed
    loader contentHash of critic.md and got 587f0cd1); refusals 0 (test line 198 passed; the failure was
    at line 207); nothing persisted (the asserts at test lines 167-168 run before the summary prints, and
    the summary printed).
  - Not met: the full set (CAL-1b). It did not run: phase3-live.json has no fullDecision, and vitest
    reports 2 tests, 1 failed.
  - Cause confirmed by reading. 008 and 010 have 3 criteria each, and their clean expected_files add
    test/retry.test.ts and test/lru.test.ts with one test covering criterion 1 only. The summaries say
    "criteria 2 and 3 have no test". 005, 006 and 007 have no test file, and their summaries call that
    acceptable under "Change only the files named in the goal".
  - Rule 5 is at evals/registry/critic/critic.md:79-81 at both 037648c9 and 300fd2d7, not 82-84. Lines
    82-84 are rule 6. The plan cites both ranges, and the runner and findings.md lines 56-57 copied
    the wrong one.
  - Evidence gap: the bar asks for the critic's findings text for every false send-back. The report keeps
    only a findings count and the summary, and nothing was persisted, so the findings text exists
    nowhere. The summaries carry the substance.
- R3a-02 to R3a-06: not tried. This is correct under runs[R3a].stops[0]. They wait for the critic fix and
  a passing subset re-run. R3a-03's S4 also waits for the owner's answer to Q11.

## Git
HEAD is 300fd2d738ecd90852e6c7b413dcc7d74857f0c9. `git status --porcelain` shows only ' M tests/live/spend.json'.
037648c9 is an ancestor of HEAD, and there is no diff in evals/registry/critic or packages/critic between
them. The forerunner-sandbox clone is still at 3f6c2d85 and clean.

## Money
- spend.json has 1175 rows. The first 1133 are identical to the HEAD copy (USD 12.418923).
- The 42 added rows (1134..1175) all carry run 2026-12-21T19:46:39.000Z and model claude-sonnet-5-5,
  sum USD 0.477542, and match the 42 calls in phase3-live.json one by one (usd and all token counts).
- The ledger.tsv R3a line (19:51:03Z, R3a-01) reads 0.477542 / 0.477542 / 0.477542, so it equals the
  delta. The step4 total is USD 0.477542.
- Per review: USD 0.0238771 against 1.1.0's USD 0.4733/20 = 0.023665, which is +0.9%, inside the
  5% / CHF 0.05 limit.
- Nits:
  - The watcher's last line says 'final usd=0.469614' (41 rows): it does not re-read after the group
    ends. It is 1 row and USD 0.007928 short. No ledger figure depends on it.
  - spend-state.json keeps the baseline's head, status_porcelain ("") and last_run, because ledger-spend.py
    `line` updates only utc, rows and usd. At 19:51Z it therefore shows a clean status that was no longer
    true.

## Safety (rule 1)
- At 19:57:33-37Z I ran an exact-value check. I wrote a pattern file holding FORERUNNER_ANTHROPIC_API_KEY
  and FORERUNNER_TEST_GITHUB_TOKEN (lengths 106 and 93) in the scratchpad, mode 600, never printed it,
  and deleted it afterwards. Then I ran grep -rlF -D skip over all of /tmp/frbench/step4 (profile, docker
  and dl included), the scratchpad step4-run folder and /home/user/Forerunner/tests/live (without
  node_modules). Result: rc 1, 0 files.
  - Positive control: the same walk finds a harmless known string in profile caches and in the reports.
  - A key-shape scan (sk-ant-, gh*_, github_pat_) over logs, live-3-linux, ledger, judge and spend.json
    found 0 files.
- Token B and the Claude subscription token are not visible in this container and were not needed.
- No /home/frp/.claude*. fr-p md5 is e2f78c2ce891c60a698439349a7c7c43 (escaped pattern), unchanged.
- Processes: no vitest and no watcher. Only R0's dockerd 20354 and containerd 20388 are running, and R3a
  did not use them. 9.4G is free.

## Corrections to the runner's findings
1. Rule 5 line: it is critic.md:79-81, not 82-84 (findings.md lines 56-57, and the plan text).
2. Finding 2 ("credits rule 5 to the person's brief ... misleads") holds only for the calibration
   harness, not as worded for the app.
   - In the harness, calibration.ts:216 renders the eval brief alone, so that brief has no tests line.
   - In the app, every worker brief carries TESTS_FOR_BEHAVIOUR (loop/verification.ts:89-90, used at
     session/executor.ts:997 and 1462, tested at executor-brief.test.ts:309): "If you add behaviour to
     code ..., add a test that runs it ... unless the brief leaves the tests to another task." So a
     person who looks at the task's brief would find the rule.
   - The app's critic evidence brief is only "title: outcome" (loop/critic.ts:621).
   - Downgrade it to a harness-fidelity note.

## Points for the owner's fix decision (not verdicts)
- The eval set is not consistent with itself: the 008 and 010 clean outputs add a test file that the
  goal does not name, under their own "Change only the files named in the goal" constraint. 005, 006 and
  007 add none.
- The calibration brief lacks the app's standard worker-brief lines (TESTS_FOR_BEHAVIOUR,
  HOW_WORK_IS_CHECKED). The subset therefore never weighs "change only the named files" against the
  app's "add a test unless the brief leaves tests to another task".

## R1
R1 may not start. The critic calibration failed its bar (pass rate 0.8 < 0.9, and the full set did not
run). Under stops[0], R1 waits for the owner's OK on the fix, a failing test first, a passing subset re-run
and then the full set.
