# Step 4 plan check: money stops and money settings (code at a08c9618)

Read only. No model calls, no keys read, nothing changed in the repo, /tmp/frbench or /home/frp.
The step P ledger (/home/frp/fr-p/data/state.sqlite) was opened with mode=ro.

## 1. Arithmetic (Q4): confirmed

- The items' cost_usd adds up to 51.50. The optional items (R3a-06 4.00, R3b-07 2.75, R4-07 0.10,
  R6-W11 0.50, R6-W17 0.10, R6-21 0.65, R6-22 3.00) come to 11.10. The rest come to 40.40.
- 40.40 plus the runs' retry allowances (R1 2.00, R2 1.85, R3b 0.90, R4 0.10, R5a 0.15 = 5.00) is
  45.40. That equals the sum of runs[].usd and the planned total.
- Optional 8.10 = 11.10 less R6-22 (3.00, counted under X-10/Q3). Confirmed.
- Never-cut: 31 ids, sum 15.70. Matches totals.never_cut_usd.
- Reserve 15. Margin 73 - (45.40 + 15) = 12.60. Confirmed.
- stop_at_usd = 1.5 x usd for every run. R2 = 4.35 (1.10 + 0.60 + 0.65 + 0.60 + 1.10 + 0.30 + 0).
- Windows (R6) usd 7.31; stop_at_usd 10.96. That conflicts with the R6 stop "Windows spend reaches
  USD 10: stop" and with the USD 10 ceiling (see 6).
- tests/live/spend.json holds 1133 rows, USD 12.4189, all dated 2026-10. The owner's "USD 5.20 of
  USD 100" (NEXT-SESSION.md:494-499) therefore counts from a later start than that file. Not
  checked further. The harness compares FORERUNNER_LIVE_BUDGET_USD (default 100) with the whole
  spend.json total, so it leaves about USD 87 of headroom: no early harness stop at USD 85.

## 2. Exchange rate: 0.8 confirmed for step P

- packages/billing/src/rates.ts:24 `DEFAULT_CHF_PER_USD = 0.8`. The live source is ECB via
  Frankfurter with a daily cache (rates-usd-chf.json). Without it the app falls back to the newest
  cache, then to 0.8.
- All 158 cost_ledger rows of step P carry rate_chf_per_usd 0.8 (sum 3,824,411 usd_micro).
- The plan's conversions are right at 0.8: CHF 32 = USD 40, CHF 9.60 = USD 12, USD 10 = CHF 8,
  CHF 1.00 = USD 1.25, CHF 0.30 = USD 0.375.
- The Windows PC may fetch a live rate. CHF 9.60 stays above USD 10 for any rate up to 0.96, so
  the Windows claim holds. Whether the Linux profile fr-4 gets a live rate: unverified (it depends
  on whether the proxy allows the Frankfurter host).

## 3. Start dialog (Q2): confirmed, with one product rough edge

- Prefill: data.sessionBudget.chfMicro (StartSessionDialog.tsx:408-417; setBudget at :415).
  The daemon gives the project's session budget, CHF 5.00 by default (compose.ts:5143-5212,
  defaults.ts:12), not clamped to what is left of the month (server.ts:2215-2300).
- budgetProblem (StartSessionDialog.tsx:309-327) returns monthRefusalSentence when the figure is
  above monthLeft. :453 computes it; :811 `disabled={busy || !identity || stops || !!problem}`.
- What a person sees, in red under the field (:702-710): "That is more than what is left of your
  monthly cap (CHF 0.30). Give the session less, or raise the cap in Settings."
  (month-words.ts). That is clear: it does not stop a person, and it is not a "misleads" finding.
- Emptying the field: :514 sends no budget. The hint (:348, not :347; :684-691) then reads "Left
  empty, the session runs with the project's default. The session stops when it is used; a fifth
  is kept for reviews. Left this month: CHF 0.30." Start is enabled.
- 'Left this month' is read fresh from the ledger (start-gate.ts:244-256), not from a cache.
- Rough edge: the same CHF 5.00 that is refused when typed is accepted when the field is empty,
  and the dialog says the session runs "with the project's default" (CHF 5.00) while the run is
  in fact held to CHF 0.30. The daemon computes the right sentence for this case (monthPause:
  start-gate.ts:422-480, start-words.ts:20-21, "This month's cap has CHF 0.30 left: the work
  pauses there until you raise the cap or the month ends.") but no page renders it (grep: only
  ShellBars renders the /kill monthPause). Not a stop. By the owner's rule a small mislead at most;
  I class it as a rough edge, worth one line in the hand-over.

## 4. R2-01 (task budget midway): reaches the wrap-up with a real model, likely

- Code: wrapUpLineOf / lineAtStep (budget.ts:32-80): reserve = max(ceil(20% of run cap),
  2 x first call's worst case); line = cap - reserve; saveOnly when line <= first call.
- workRunCapOf (executor.ts:953): the review room is kept only if room x 2 <= task cap.
- At CHF 0.30: room about CHF 0.11 (0.22 <= 0.30, kept), run cap about CHF 0.19, reserve
  max(0.038, 0.08) = 0.08, line about 0.11, first call about 0.04: a plain line. Step P's
  researcher Q at 0.48 had room 0.11, cap 0.36, reserve 0.08 (findings.md:46), consistent.
- Below about CHF 0.47 the researcher gets no web search and reads by URL. Reading RFC 5545 will
  very likely cross the line, so a wrap-up midway is likely. A single huge read could jump past the
  reserve (the F7 pattern) and give a hard stop instead: the plan rightly counts that as a finding.
- Words: pauseSentence (budget-pause.ts:501-540). With N = 1 the line reads "listed one thing left
  to do". Helpers are on by default for the researcher (helpers/words.ts:44), so the line can read
  "this run spent CHF S and its helper CHF H, CHF T in all,". The word-for-word bar must allow
  both forms. Same for R2-02, R2-05 and R6-W16.

## 5. R2-05 (monthly cap midway): reaches the month wrap-up, with one real trap

- The run cap is min(work cap, session work left), then held to outerRemainder (enforcement
  hooks.ts:237-253; executor.ts:1405-1442). With CHF 0.30 left of the month and a CHF 1.00 task,
  the month binds. The room (about 0.11-0.15) is kept inside if it fits, so the cap is about
  CHF 0.19 or 0.30. Either way a plain month line (budgetLineWords month form,
  budget-pause.ts:550-594). The CHF 0.40 retry is rarely needed.
- The pause line names the whole monthly cap ("this month's cap of CHF 12.57"), and the card,
  row, result and notification use the same figure (budget-card.ts:140-180,
  review-room-words.ts:33-45, task-words.ts:577-645, request-words.ts:1219-1230,
  result.ts:476-506, producers.ts:404-440). The plan's quoted words match.
- Not typing 0.30 is right: a session budget of 0.30 has a work budget of 0.24 and would bind first.
- Raise back to CHF 40: high risk, "Confirm on this device" (budget.ts:277-284,
  ChangeCardDialog.tsx:111-125). The wake needs the month below 80% of the new cap (roomFor,
  compose.ts:5521-5545). At about CHF 12 of 40 it holds.
- TRAP: DynamicCaps caches the monthly cap for 60 s per human:project (compose.ts:1897). A
  settings change does not clear it; only roomFor calls forget (compose.ts:1875, :5540), and only
  for a project with tasks paused at a limit. 'Left this month' is read fresh, so the dialog shows
  the new figure while the run can still see the old cap. The cache is filled by every model call
  of an earlier session in the project (R2-04 runs just before) and by the Start dialog's helper
  lines (startHelperLines -> helperRoomAtStart -> outerRemainder, compose.ts:8320-8360). If Start
  is pressed less than 60 s after such a read that happened before the lowering, the first line is
  the task-budget form (the task's CHF 1.00 less its review room), and later the month gives a hard stop with no wrap-up.
  The bar then fails for a reason the plan does not name. The method only covers the two
  'too little' first lines.
  Fix in the plan: after the lowering, wait at least 65 s since the last model call in the project
  and since the last Start dialog open before pressing Start. Check that the first line is the
  month form ("..., the rest of this month's cap..."). If it is the task-budget form, cancel and
  start again after 65 s.

## 6. 80% lines (Q3)

- caps.ts:72 FINISH_CURRENT_AT 0.8. On an outer finish_current, loop.ts:865-870 sets a run-local
  flag and logs once per run "budget at 80% or reserve reached: finish the current task, start
  nothing new". The flag goes into the result (:1354) and nothing reads it. The runner's
  takesNothingNew (runner.ts:2934-2938) reads only closing, budget.noNewWork (session level),
  abort and paused status. So past 80% of the month or the project budget, new tasks still start.
- So the line does not stop runs or the judging. The plan's "expected and not a finding" handling
  is right for the runs. After the raise to CHF 40 (about 30% used) the line is gone until the
  spend passes CHF 32 (USD 40); the raise-to-CHF-50 rule covers that.
- Product finding (misleads): the log says "start nothing new" while new work starts. That goes
  against requirement I.5 (docs/requirements.md:155, marked done) and docs/user-guide.md:1020.
  A person who reads the log is told something untrue.
- Only the in-app eval runner refuses past 80% (eval-runner.ts:200-205, registry/approval.ts:191).
  No plan item uses specialist approvals. The calibration job uses hooks only.
- R2-04 bar (b) "the current task finishes and no new task starts" at the project's 80% line is
  not what the code does. Restate it.
- R2-04's session-budget part cannot be reached while the project budget (CHF 0.30, already
  spent) binds. Set the project budget to 0 ("no budget", medium risk, one Yes; budget.ts:295-308)
  or raise it first, and say what happens to the paused flyer task.

## 7. Windows cap CHF 12 vs USD 10

- At 0.8, CHF 12 = USD 15. So the app's cap is not the guard for the USD 10 ceiling. The plan says
  so (plan.md:2490, R6 stops: "the ledger rule, not the app's cap, keeps this ceiling"). Fine.
- The 80% line at CHF 9.60 = USD 12 is above USD 10, so the R6-W16b wake holds. Fine.
- R6 stop_at_usd 10.96 (1.5 x 7.31) is above the ceiling. Make it 10.00.
- With Q3 yes (R6-22) and the optional items, the Windows estimate is about USD 10.06-11.56,
  above the ceiling. The plan needs to say which items drop first on Windows.

## 8. Money rule

- "From USD 70 only never-cut items and re-checks start; at USD 73 nothing else": consistent with
  the totals (60.40 planned plus reserve; 12.60 margin).
- The Q5 default "up to USD 85" is a figure the owner never gave. The owner said "more when
  needed". Without an answer, the default should be: at USD 73, pause and ask, naming what is left
  and its estimate.

## 9. Small items

- R2-05 and R6-W16b cite packages/runtime/src/session/hooks.ts:237. That file does not exist. The
  right path is packages/runtime/src/enforcement/hooks.ts:237.
- StartSessionDialog.tsx:347 should be :348.
- With Details off, the pause line reads '"<title>" paused before ...' (event-lines.ts:287-292),
  not "The run paused ...".
- R2-07's 'the budget is used' bar: the session-budget stop notification reads "stopped, the
  budget is used (CHF x spent)" (producers.ts:432) and the log "stopped: the budget is used."
  (event-lines.ts:287). Both are the current words for a session stop. R2-07 should allow them.
- R2-06: a coder guide may end within 60 s of the change, so the hard stop may never show. Draft
  with cut_rank 5 is right.
- R0-08: Settings -> 'Monthly spending cap' (SettingsFields.tsx:62); CHF 150 -> 40 is a lowering,
  one Yes; the CHF 60 probe shows the device words (ChangeCardDialog.tsx:111-125). Confirmed.
- R6-W16: CHF 0.05 cannot stop midway; citations correct (findings.md:31, report.json:463-470).
- R1-20: reading only, never-cut, cost 0: consistent.
