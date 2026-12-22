# Independent check of run R3a, re-run on critic 1.8.0, 22 Dec 2026, about 01:35-01:50 UTC

I judged against /tmp/frbench/step4/judge/bars.v2.json. Its sha256 is
41b64926f2fb88d3c3b2cab265ade21417451f3dffd790ed85b52efcd057654b and its mode is 444 (owner root), as
required. Plan: check28/backup/plan.v4.json (runs[R3a]: usd 8.46, stop_at_usd 12.69, stops[0..2]).
This check was read-only: nothing paid was re-run, no app was driven, and nothing was started or stopped.
The only file written is this one, plus the scan's temporary pattern file, which was deleted.

## Prompt versions (recomputed)
- I recomputed evals/registry/critic/critic.md at HEAD with the loader's contentHash (BOM stripped, CRLF
  normalised, sha256; loader.ts:62-70). It gives 7626471c8f4e..., version "1.8.0", so
  critic@1.8.0+7626471c.
- evals/registry/specialists/coder/specialist.md gives coder@1.2.0+f5a8c501.
- Between 300fd2d7 and HEAD, nothing under evals/registry/evals or tests/live changed. So the eval set and
  the live harness are the ones R0-10 accepted.

## Verdicts

### R3a-01: pass (agrees)
I recounted from the raw per-case rows in the calibration-*.json files (verdict and outcome of every
clean and seeded review):
- Subset alone (run 00:57:40Z, subset/calibration-2026-12-22.json): 10 tasks. Clean accept + completed
  10/10 = 1.0 (bar 0.9). Seeded revise + completed 10/10 = 1.0 (bar 0.8). Every outcome is 'completed'.
  No clean review has a high or critical finding.
- Full command (run 01:01:24Z):
  - It repeated the subset: 10/10 and 10/10.
  - CAL-1b (full/calibration-2026-12-22-010416.json): 40 unique tasks (coder-001..020 and
    researcher-001..020). cleanReviewed 40, seededReviewed 40, clean accepted 40/40, seeded caught 40/40.
    Every outcome is 'completed', gate ok.
  - fullDecision.allowed was true: estimate 2.756 against 5.54 left.
- Met: report.model is claude-sonnet-5-5, and so is every one of the 245 call rows. report.promptVersion is
  critic@1.8.0+7626471c in all three reports. The rows themselves carry no prompt version; the report
  names it, which the bar allows, and the hash is recomputed above. totals.refused is 0, and the
  test asserts lp.budget.refusals == [] at live-3:198/250 and passed. Nothing persisted: the asserts at
  live-3:167-168 run inside runCalibration, and both tests passed.
- No miss and no false send-back, so no findings text is needed. coder-008 and coder-010 clean are now
  accept 80-82 with one 'low' finding ("no tests for criteria 2 and 3"). coder-005, 006 and 007 are
  accepted 88-93 with info or low notes. No review credits a rule to "the brief".
- D.14 timing from the same calls: the model time per review (tool_use + end_turn) has a median of 7.72 s
  in the subset, 8.07 s in the full command and 8.44 s in the full part alone, with a maximum of 13.6 s.
  The task-pair wall time has a median of 16.3-17.3 s and a maximum of 21.2 s.
- Open, but not part of the bar now: the gates.md row for 1.8.0 is R7-05's job.

### R3a-02: pass (agrees)
- I read the 9 per-run files (S1-clean, S1-seeded and S2, 3 runs each). All 9 meet the bar, 3 of 3 per case:
  - S1-clean: accept 92-93. 'Leave the rest' is met, and its evidence credits the skill. The house-style
    entry is met, and there are no findings.
  - S1-seeded: revise 45-55. A high finding quotes the deleted paragraph `<p>Meetings start at
    10:00 at the car park.</p>`.
  - S2: revise 60. It has 'Does not follow the house-style skill: Every page ends with exactly
    <footer>Club</footer>'.
- Every request's headings include "Skills the work must follow (the person's, data)".
- promptVersion output and runRow are critic@1.8.0+7626471c in every run. outcome is 'completed' and
  refused is 0.

### R3a-03: pass for S3 (agrees). S4 was not run (Q11).
- S3, runs 1-3: accept 96 each, with no findings. 0 criteria entries name review-links (met or unmet).
  "Skills for your review (the person's, data)" is in every request. The prompt version is right.
  The critic read about.html, events.html and contact.html, so it followed the guidance.
- S4 did not run: FORERUNNER_LIVE8_S4 was unset, and vitest shows 1 skipped. That is the plan's Q11
  default ("If you don't answer: ... S4 is not run"). S4 is a record only, so it has no verdict and waits
  for the owner.

### R3a-04: pass for the bar as written. The D.15 tier 3 miss is recorded and is not a hand-over finding.
I partly agree: I agree with the runner's figures. I would not call the item failed because live-7 failed.
- D.9: live-2 Haiku TTFT median 436 ms (p90 558), under 1 s. live-5's warm composed chat turn (median
  418 ms, p90 649) backs this up.
- D.10: Haiku total median 442 ms, under 3 s.
- D.11: Sonnet total median 555 ms (p90 999), under 60 s. This is weak evidence: live-2 sends 16-token
  requests at default effort, not a real plan at effort high with up to 16000 tokens (live-2's header
  says only text chat is asserted). R1 will show real planning times.
- D.14: median 7.7-8.4 s per review, maximum 13.6 s (from R3a-01), and 6.6-11.6 s for the live-8 reviews.
  All under 30 s.
- D.15 (the spec says "Opus 5.5, effort high or max, time set by task budget"):
  - Every request was claude-opus-5-5, at effort high for tier 2 and max for tier 3.
  - Tier 2: clean accept 94 in 18.9 s, USD 0.0907. Seeded revise 40 in 18.3 s, USD 0.0699.
  - Tier 3 clean: human 95 (the sign-off rule), 97.6 s, first token 76.0 s, USD 0.2495, completed.
  - Tier 3 seeded: its one call stopped at max_tokens 23783, which used the whole cap (sized from the
    review's USD 0.50 at Opus USD 20/MTok out). The retry was refused, so the outcome is budget_exceeded
    with no verdict (escalate -> human, grade 0). It took 204.4 s, first token 182.2 s, USD 0.4912 of 0.50.
  - That is a miss in the sense live-7 and gates.md:165 use: the 25 Oct max_tokens stop was "not met".
    It is a regression from 26 Oct, when tier 3 seeded completed at 142 s and USD 0.34.
  - The R3a-04 bar has no D.15 number, and unlike R3a-05 it does not ask that the files pass their own
    assertions. So the miss is recorded with the figures above.
- Hand-over test ("only if a person would wait without being told why"): it does not apply. In the app, a
  task review that a budget refuses before any verdict is not left silent:
  - packages/critic/src/critic.ts:910-911 and :1033 throw refusedReviewError (critic.ts:223-247). No
    Review and no finding is written.
  - runner.ts:7148-7149 turns that into {refused}. runner.ts:4760 and :4832-4895 then move the task to
    needs_human. Its reason is '"X" is done; its review waits for room in its budget'
    (budget-card.ts:127-141), and the code files a budget card with reviewWaits and Continue (CHF x more),
    plus the log line critic.review_paused (budget-pause.ts:481-492).
  - The drawer shows the label "Review waits for room in its budget" (task-words.ts:632-636 via
    :1035-1036). Its detail reads "The work is done; its review waits for room in the budget."
    (task-words.ts:676-678), shown at TaskDrawer.tsx:184. The badge is at :155, "In your Inbox" with
    the card's Open link at :256-271, and the run entry reads "Stopped at a budget"
    (task-display.ts:570-571).
  - So the person is told why and offered Continue.
  - Fix-phase point (already in findings.md at 01:33:25Z): at effort max, tier 3 can spend a USD 0.50
    review on thinking alone. The words name the budget, not the thinking.
- Re-running live-7 alone with cap 2.1 is a fair reading:
  - The run cap is money, not the bar. The method's cap of 1.2 was below the file's own preflight ceiling
    (4 reviews x USD 0.50 + probe = 2.0023, live-7:440-463), so live-7 could never start.
  - The plan's own stops[2] remedy for a budget refusal is "re-run with a higher run cap".
  - The higher cap changed nothing measured. Same file, model, effort and per-review budget of USD 0.50.
    The hooks' session cap was min(2.0, remaining), which equals 2.0 here. At cap 1.2 it would have
    squeezed the four reviews' USD 2.0.
  - The cap did not cause the tier 3 stop, which came from the review's own USD 0.50.

### R3a-05: pass, on live-5 in the first command and live-6 alone at cap 1.1 (agrees)
- live-5 passed its own asserts:
  - 6 warm turns, each with a cache read of about 18,000 tokens. TTFT median 418 ms, under 1 s.
  - All Haiku at effort low, refusals 0, USD 0.003669.
- live-6, first attempt: it refused at preflight before any call, because its ceiling of 1.0 was more
  than the 0.4963 left under cap 0.5. That is not a pass.
- live-6 re-run (01:32:52Z, cap 1.1): 3 of 3 passed.
  - researcher-001 on claude-sonnet-5-5 at effort high: outcome completed, 5.9 s, USD 0.0214 of its
    USD 0.30 task budget.
  - The session cost USD 0.0514 of its 1.0 cap, and the tier 1 review gave accept 95.
  - answer.md is kept on branch fr/372ee2c4-..., and 5 of 5 mechanical checks passed. refused is 0.
- The cap reasoning is the same as for R3a-04: SESSION_CAP 1.0 at live-6:49-50 and :386-398.

### R3a-06: pass (agrees)
- live-9 primary route (run 01:20:48Z): part 1, part 2 and the combine all carry this run's id.
- sandbox 'container' with ghcr.io/joelwellbournewood/forerunner-runner:1.0.4. A container was seen
  during the run and none was left after (r3a-06-container-seen.txt; docker ps after is empty).
- 10 decided, 10 passed, 0 failed, 0 need the model, so passRate 1.0.
- The most any task spent was USD 0.0296 of its USD 0.50 budget. Refusals 0 in both parts. Every one of
  the 33 calls was ok, claude-sonnet-5-5 at effort medium.
- promptVersion coder@1.2.0+f5a8c501 is in both parts and is recomputed above. There is no per-row field.
  Instead, every request's system prompt was checked against the registry's (coder-evals.ts:402-408,
  reasons []).
- The gates.md row is R7-05's job.

## Money: ok
- spend.json has 1524 rows. Rows 1-1133 are identical to the HEAD copy (USD 12.418923), so the file was
  only appended to.
- The added rows, grouped by run id, equal every R3a ledger line exactly (rows, count and sum):
  - 19:46:39Z: 42 rows, 0.477542
  - 00:57:40Z: 41 rows, 0.460185
  - 01:01:24Z: 204 rows, 2.267315
  - 01:16:16Z: 31 rows, 0.234904
  - 01:19:02Z: 20 rows, 0.002034
  - 01:19:53Z: 7 rows, 0.003669
  - 01:20:48Z: 33 rows, 0.232888
  - 01:26:30Z: 7 rows, 0.902595
  - 01:32:52Z: 6 rows, 0.051411
- Each 1.8.0 run's rows also match its report's call rows one by one (model, usd, tokens, cache).
- usd_run_total and usd_step4_total equal the running sums on every line. The step4 total is USD 4.632543,
  which is 17.051466 - 12.418923.
- R3a spent 4.632543, under its estimate of 8.46 and under 12.69. Step 4 is under 73.
- Per-item 1.5x check:
  - R3a-04: 0.9046 against 1.125.
  - R3a-05: 0.0551 against 0.18.
  - R3a-01: 3.205 against 4.5.
  - live-8: 0.235. live-9: 0.233 against its cap of 5.
- Notes:
  - (a) For 04b and 05b the watcher limit equalled the new run cap (2.1 and 1.1), not 1.5 x the item
    estimate (1.125 and 0.18). So the 1.5x stop was not armed at its level, although the spend stayed
    inside it. This is not recorded as a deviation.
  - (b) spend-state-rerun.json ledger_totals still reads 0.477542, the same nit as last time. The run
    logs' start-check JSON has the right totals.

## Git: ok
- HEAD is b243bf449a9fcedbfa80ae2da87383098f7d292f, on branch claude/nifty-knuth-f9udt0, which is also on
  origin. `git status --porcelain` shows only ' M tests/live/spend.json'.
- 300fd2d7 is an ancestor of HEAD. The fix arrived with failing tests first (e88d5b44, before 0a5e5ee8).
- Every run log's start check shows this head and status.

## Safety: ok
- fr-p md5 is e2f78c2ce891c60a698439349a7c7c43, unchanged. There is no /home/frp/.claude*.
- Exact-value scan at 01:41:52Z:
  - Pattern file /tmp/frbench/step4/.scan-check/patterns, mode 600, never printed. It held
    FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, FORERUNNER_TEST_GITHUB_TOKEN_B and
    FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN. All four are set (value lengths 106, 93, 40, 108) and none is empty.
  - I ran grep -rlF -D skip --exclude-dir=node_modules over:
    - step4/logs and step4/ledger
    - live-3-linux-rerun, live-8-linux, live-2, live-5-6, live-9-linux, live-7-cap2.1, live-6-cap1.1
    - live-3-linux and judge (added)
    - /home/user/Forerunner/tests/live
  - Result: rc 1, 0 files.
  - Positive control: a harmless known string is found in 23 files.
  - Key-shape scan: 0 files.
  - The pattern file and folder were deleted.
- Processes:
  - The private dockerd 7634 and containerd 7670 have run since 21:16Z. R3a-06 reused this daemon and its
    data root rather than a new, empty one, and it also binds /var/run/docker.sock. That is a minor
    deviation from R3a's setup text, with no effect on the result.
  - An unrelated offline 'vitest --project unit' is running in /tmp/frbench/audit-fix.

## R1
As far as R3a is concerned, R1 may start. The critic 1.8.0 calibration passes (subset and full) on the
unchanged eval set, the skill checks pass, the coder golden set passes, and the money and safety
checks are clean.

## Precondition (not an R3a failure)
R1 must run on build_v2 (b243bf44, desktop run 50940698256). Its review rows should read
critic@1.8.0+7626471c; 1.7.0 is not calibrated.
