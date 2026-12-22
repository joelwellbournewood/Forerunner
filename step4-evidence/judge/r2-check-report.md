# final text copied from the agent

I checked R2 and agree with the runner on every item except the label for R2-01, which fails under its own bar. The money and the safety checks both come out clean. My notes are in `/tmp/frbench/step4/judge/check-r2.md`. The bars file's sha256 matches (41b64926…).

## Verdicts

| item | my verdict | runner | agree | why |
|---|---|---|---|---|
| R2-01 | **fail** (the money stop itself passes) | partial | facts yes, label no | The never-cut budgetround gate is missed (below). |
| R2-02 | pass | pass | yes | Every gate met, including exactly one work-in-progress branch at the pause and no pull request while paused. |
| R2-03 | pass | pass | yes | One run, CHF 0.27 against CHF 0.35 allowed; the file was written, reviewed and merged (#98). |
| R2-04 | not_tried | not_tried | yes | The lead's decision: blocked by #116 (local-folder projects do no work). Nothing spent. |
| R2-05 | pass | pass | yes | Start hint, first line, card, row, tooltip, result and notification all match the method word for word. |
| R2-06 | pass on the bar's letter | pass | yes, with a caveat | No call started after the change; the overshoot is within the one call already running. Finding 128 is a real truth fault. |
| R2-07 | pass | pass | yes | Costs equals ledger × 0.8 and "Left this month" equals cap less spend on both profiles. |

- **R2-01, budgetround clause:** the drawer refused 0.015 in plain words. But Chat cannot set a task budget, so the read-back the method asks for never appears. Its first answer offered to set 0.015, which the app refuses; its second offered "CHF 0.01 or CHF 0.02". So CHF 0.02 shows up as a proposed budget, which is exactly what this gate guards against. That fails on any reading, not just a strict one.
- **R2-01, is 'partial' right:** the bar says "All of these", and the budgetround clause is not under "Recorded, not gating", so it has no partial credit. If you keep 'partial' to match R1's table, count R2-01 as not passed.
- **R2-01, row wording:** the row detail "Continue or cancel in the Inbox." is in the drawer, not on the row. The source at 037648c9 confirms the row only shows the status label, so finding 122 is fair as plan text.
- **Pause wording overall:** every pause matches the bar word for word, apart from that row detail sitting in the drawer for R2-01, R2-02, R2-05 and R2-06.
- **R2-06 overshoot:** the cap was lowered at 10:36:03.865Z. The last call started about 4 s before that and ended at 10:36:59.8Z; the next step was stopped 56 s after the change, inside the 60 s allowance. The month passed the new cap by CHF 0.044, less than that one call's CHF 0.071.
- **R2-06, finding 128:** the card, row, result and notification say the work stopped "before this month's cap ran out". In fact Costs shows CHF 0.69 against the CHF 0.65 cap, and the run line says "stopped at". Settings promises "no model call goes past it". The method itself expects "paused at this month's cap" in this case. The bar only asks that the words name the month's cap, so it passes, but this is the most misleading thing in R2.
- **R2-05 cap of 0.33:** fair. Spend + 0.30 is 0.3238, and the field takes two decimals; only 0.33 shows "Left this month: CHF 0.30" as the bar asks.
- **R2-07:** at R2-07's own read time no task was paused, so "one figure everywhere" rests on the pause-time reads. I confirmed those: 0.06, 0.09, 0.11 and 0.08 on every screen. The Start dialog's "…the budget is used, or you stop it" is not in R2-07's list of allowed places, but it is session-budget wording; I treat it as plan text (finding 125).

## money_ok: true
- **R2 lines:** all 11 match the cost_ledger exactly. fr-4 rows 276-319 total USD 1.271334; fr-4b rows 1-22 total USD 0.868047; together USD 2.139381.
- **Coverage:** no cost_ledger row in R2's window is unbooked.
- **Rows between each pause and its Continue, raise or end:** 0 for R2-01, R2-02, R2-05 and R2-06.
- **Step 4 total:** the sum of all 51 usd_delta lines is USD 11.950538, with no mismatched running total.
- **Limits:** every item stayed under 1.5× its estimate and no run passed its allowed spend.
- **Critic version:** all 4 new critic runs are critic@1.8.0+7626471c.

## safety_ok: true
- **Exact-value check:** 0 files. The pattern file was mode 600 and deleted right after; a control string confirmed the search works.
- **fr-p md5:** e2f78c2ce891c60a698439349a7c7c43, as expected.
- **forerunner-sandbox:** every commit in the window is the app's own (5 agent commits and 3 merges of #96-#98), with no driver commit. Main is at a1541db0 with 92 branches.
- **scrapy and you-get:** unchanged.
- **Screenshots:** the key and token boxes show only placeholders, and fr-4b has no GitHub token.

## Deviations
- **All 7 recorded deviations are fair:** the tray restart, the push-setting driver slips, the 0.33 cap, the rejected plan, the task texts, the missing fr-4 notification bodies (an evidence gap, not a gate), and the additive driver edits (checked against the backups).
- **Not recorded:** for R2-06 the runner read the spend before one row was booked and rounded spend + 0.02 up to 0.65. It doesn't change the verdict.
- **Plan text that cannot be done as written:**
  - Chat has no task-budget read-back to answer No to.
  - Files cannot show a paused task's file on a repository project with push off.
  - The row detail sits in the drawer.
  - "appears nowhere" cannot hold while the Start dialog shows its generic line.
  - The "## Where the last run stopped" heading cannot be observed in the app or the database.
  - No task is paused when R2-07 reads.
  - R2-05 asks for Stop timing but presses no Stop.

## Top findings
1. **#128:** the "before this month's cap ran out" wording after the cap was passed (above).
2. **#126:** a month-cap pause shows "Answer" on Home and "Answer it in the Inbox." in its notification, but the card has nothing to answer.
3. **#120:** Chat cannot set a task budget and offers CHF 0.02 for 0.015.
4. **#124:** after Continue the session said "about CHF 0.01", then spent CHF 0.16.
5. **#113/#123:** one review shows two figures. There is new evidence on fr-4b the runner didn't record: the R2-05 critic line reads CHF 0.10 on the session page but CHF 0.09 in the drawer and Costs.
6. **New, not in findings.md:** in R2-02 the wrap-up line came after the run had already passed its wrap-up point (CHF 0.086 against 0.08), because one cut-off reply cost CHF 0.04. A suggested finding line is in my notes for you to add.

## must_know_for_next_runs
- **fr-4b still holds a Ready guide task** in swap-money; it will run and spend at the next Start on fr-4b.
- **Book swap shelf's "Push unfinished work to GitHub" is still ON:** any later pause there pushes a work-in-progress branch to forerunner-sandbox. Merge-after-review is still on.
- **Caps:** fr-4 is CHF 40 (CHF 5.16 spent); fr-4b is CHF 34.84 (CHF 0.69 spent). Together they leave about CHF 69, more than step 4 has left before USD 73. Only the runners' prechecks hold that line, not the app's caps.
- **R2-04 is still owed** on the fix build.
- **App quirks:** restart your own stalonetray before a tray Quit. `/notifications` returns 404, and `/notifications/recent` empties when the app restarts.
- **Shared drivers:** `lib4.cjs`, `start4.sh` and `quit4.sh` now also allow fr-4b.