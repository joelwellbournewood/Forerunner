# Independent check of R2 ("Money stops"), step 4

Checker notes, written 2026-12-22T11:05Z. I re-ran nothing paid and drove no app. Everything outside this file was read only. SQLite was opened `mode=ro` as frp. GitHub was read with `gh api` REST GETs only.

Inputs:
- bars.v2.json sha256 41b64926f2fb88d3c3b2cab265ade21417451f3dffd790ed85b52efcd057654b (checked: it matches; mode 444).
- plan.v4.json sha256 10acc742…85dc, the same as the plan_sha256 in bars.v2.json.
- r2-brief.md and r1-brief.md (hard rules); r2-report.md; state/r2.json; logs/r2/*, logs/r2-*.log, api/r2/*, shots/r2, real-shots/r2; findings.md lines 120-129; four-repos-after-R2-A and -B.
- The source at 037648c9 (.../scratchpad/wt-s4-join), read only, to check plan-text claims.

## 1. Verdicts per item

| item | my verdict | runner | agree | short why |
|---|---|---|---|---|
| R2-01 | **fail** under the bar as written (the money stop itself passes in full) | partial | label: no; facts: yes | The never-cut budgetround gate is missed (see below). The bar is all-or-nothing. |
| R2-02 | pass | pass | yes | Every gate met, S4-55 included. |
| R2-03 | pass | pass | yes | One run, CHF 0.265727 against may-spend 0.35; file written, reviewed and merged (#98). |
| R2-04 | not_tried | not_tried | yes | The lead's decision: blocked by #116 (a local-folder project does no work). USD 0 spent. |
| R2-05 | pass | pass | yes | Every word the method gives for Variant A matches word for word. Cap 0.33 is a fair choice. |
| R2-06 | pass, on the bar's letter, with a truth fault (#128) | pass | yes, with a caveat | No call started after the change; the overshoot is within the in-flight call; the words name this month's cap. But the card, row, result and notification say "before … ran out" although the cap was passed. |
| R2-07 | pass | pass | yes | Costs equals ledger × 0.8; Left this month equals cap less month ledger on both profiles; each paused task had one figure. |

### R2-01: the bar's points one by one
Evidence: api/r2/r201-p1-pause-read.json, r201-after-pause-read.json, r201-br-*.json, logs/r2-chat-*.log, gh-r201-branches-{before,paused,after}.json, files/r201-ics-notes-*.md, and cost_ledger rows 276-293.
- **Plain first line, no 'too little to wrap up': met.** 'This run may spend CHF 0.15 (CHF 0.14 of the task's budget is kept for its review): before a step that could take it past CHF 0.06 it is told to wrap up, keeping at least CHF 0.08 to finish.' (Details on, 09:55:38Z)
- **Wrap-up line before the pause: met.** 'Told the researcher to wrap up: it spent CHF 0.01 of CHF 0.15, and its next step could take it past CHF 0.06, keeping CHF 0.09 to finish.' (09:55:45Z). The pause came at 09:56:04.626Z.
- **Card, row and drawer words exactly as in the method: met, with one plan-text caveat.**
  - Drawer: 'The run paused before its budget of CHF 0.30 ran out: it spent CHF 0.06 and listed 3 things left to do; CHF 0.14 is kept for its review.' This is exact.
  - Card: '"Find what … iPhone" paused before its budget ran out', with sections 'Where it stopped' and 'Left to do' and buttons 'Continue (CHF 0.30 more)' and 'Cancel task'. This is exact.
  - Row: 'Paused before its budget ran out'. The method's row detail 'Continue or cancel in the Inbox.' is in the drawer, not on the row.
  - I checked the source. TasksTab.tsx renders only `d.label` in the row badge; TaskDrawer.tsx:184 renders `d.detail`. user-guide.md:1746-1748 says "The Tasks tab reads … with 'Continue or cancel in the Inbox.'", which the drawer satisfies.
  - So the words are on the three surfaces the bar names, and finding 122 (plan text) is fair. Strictly, the row alone lacks the detail.
- **0 ledger rows between the pause and Continue: met.** Row 281 is at 09:56:04.076Z and row 282 at 09:59:28.143Z. Continue was pressed at 09:59:16.043Z.
- **0 pushes while paused: met.** 89 branches before, 89 at 09:57:00Z, none for the task. The WIP commit b3f73747 (09:56:04Z) reached GitHub only after Continue.
- **The file exists after the pause: met.** 4025 B in the worktree; the card never said 'It stopped before it wrote anything.'
- **After Continue: Done and reviewed once: met.** One critic run (critic@1.8.0+7626471c, accept, grade 80); #96 merged by itself at 10:00:50Z.
- **May-spend never passed by more than the largest call: met.** The first run spent CHF 0.065804 of 0.15; the Continue run spent CHF 0.218858 of 0.38.
- **One figure, rounded down: met.**
  - At the pause: CHF 0.06 on card, row, drawer, log (Details off) and Costs By task (0.065804).
  - After Continue: CHF 0.39 on row, drawer and By task (0.391590).
- **Costs Total equals ledger × rate: met, per project.**
  - The Costs tab is per project. Book swap shelf's ledger: 4.077484 → "CHF 4.07" at the pause; 4.403270 → "CHF 4.40" after.
  - The rate is 0.8 on every row.
- **'stopped at its budget' / 'the budget is used' appear nowhere: met on every stop surface.**
  - The Start dialog's generic line '…the budget is used, or you stop it.' carries the phrase.
  - That line is session-budget wording shown before every session, so a literal "nowhere" can never hold (plan text, finding 125, fair).
- **Person lines (Details off) add up: met.**
  - Paused session: 0.06 = 0.06.
  - Continue session: 0.21 + 0.11 = 0.32. The critic line is 0.106927, shown rounded *up* to 0.11, within one centime.
- **Recorded:** the Continue run re-read 1 of the first run's 2 pages. The '## Where the last run stopped' heading cannot be observed: it is a constant in task-context.ts:144 sent only to the model. I searched fr-4b's state.sqlite read-only and found no hit.
- **Budgetround: NOT met.**
  - Drawer: 0.015 was refused in plain words ('A CHF amount has at most two decimals, like 0.01 or 0.02.'); the row was unchanged. The example "0.02" is a format example, not a figure shown for the budget.
  - Chat: there is no read-back at all, because chat cannot set a task budget on this build.
  - Its first answer offered to set "15 centimes (0.015 CHF)", an amount the app itself refuses.
  - After the documented way round, it offered "CHF 0.01 or CHF 0.02". So "CHF 0.02" appears in Chat as a proposed budget for a 0.015 request. That is exactly what W8j-lce-budgetround (triage.json:838-848) is about.
  - The method's chat step ("read the read-back (press No)") cannot be done as written. Under either reading the gate is not met.
- **Is 'partial' right?** The bar says "All of these: …" and then adds the budgetround clause as a further requirement. It is not under "Recorded, not gating", and it is never-cut.
  - The bar has no partial credit. Under its own wording R2-01 fails.
  - 'partial' is only the step's habit for mixed results (R1's table used it so).
  - If the lead keeps 'partial' for consistency, it must be counted as **not passed**. The runner's "fails on a strict reading" understates it: the chat side fails on any reading.

### R2-02: met point by point
Evidence: r202-p1-pause-read.json, r202-after-pause-read.json, gh-r202-*.json, files/r202-GUIDE-*.md, and rows 294-309.
- First line: 'This run may spend CHF 0.16 (CHF 0.13 …): before a step that could take it past CHF 0.08 …, keeping at least CHF 0.08 to finish.'
- Wrap-up at 10:07:09Z came before the pause at 10:07:21.149Z.
- Card, row and drawer words are as in R2-01, at CHF 0.09 of 0.30, keeping 0.13. The row detail caveat of R2-01 applies here too.
- 0 rows before Continue (row 299 at 10:07:18.548Z, row 300 at 10:09:49.407Z; press at 10:09:32.816Z).
- The file existed at the pause (474 words: intro, contents and section 1).
- Done and reviewed once (critic@1.8.0+7626471c); #97 merged.
- May-spend held: 0.098 of 0.16, then 0.111 of 0.37.
- One figure: 0.09 at the pause, 0.26 after.
- Costs: 4.50 = 4.501445 and 4.66 = 4.669547.
- Person lines add up: 0.09 = 0.09; then 0.11 + 0.05 = 0.16.
- S4-55:
  - Exactly one new branch at the pause: fr/795e8f27…, holding 06bc2cab 'Work in progress: Write swap/GUIDE.md: a complete guide to this site in 10 sections (paused at its budget)'.
  - No PR while paused: pulls max 96 at 10:08:07Z; #97 was created at 10:11:09Z, after the work.
- After Continue, all 10 sections are 352-388 words (I counted them).
- New observation (not in findings.md): the wrap-up came after the run had already passed its wrap-up line.
  - Spent USD 0.107480, which is CHF 0.0860, against L = 0.08.
  - The cause: one reply was cut off at its length limit and cost CHF 0.04 in one step.
  - The line still says 'its next step could take it past CHF 0.08'; rounding down to 0.08 hides it. Not gating.

### R2-03: met
Evidence: logs/r2/mon-r203-s1.log and rows 310-319.
- One researcher run of CHF 0.265727 against may-spend 0.35. The wrap-up 'it spent CHF 0.24 of CHF 0.35 … past CHF 0.26' came before L.
- swap/ics-check.md was written, reviewed once (grade 86) and merged (#98).
- No 'stopped at its budget' line and no 'stopped before it wrote anything'.
- Recorded: the call after the wrap-up is row 317 (10:15:36.415Z), cache_write 3,702, USD 0.028842. The wrap-up event at 10:15:30.274Z follows row 316, booked at 10:15:30.264Z. This matches the runner.

### R2-05: met point by point
Evidence: r205-s1-start.json, r205-s1-start-check.json, b3-cap-lower-setting.json, b4-cap-raise-setting.json, r205-p1-*.json, r205-after-*.json, mon-r205-s1.log, real-shots/r2/r205-p1-tray-menu.png, and fr-4b rows 1-19.
- **Start hint, word for word:** 'Left empty, the session runs with the project's default. The session stops when it is used; a fifth is kept for reviews. Left this month: CHF 0.30.' The cap was 0.33 and the spend 0.023785, so 0.306 is left and shows as 0.30.
  - The dialog opened 76 s after the cap change and 128 s after the previous dialog, so the 65 s wait holds.
- **POST /sessions (recorded):** 'This month's cap has CHF 0.30 left: the work pauses there until you raise the cap or the month ends.'
- **First line, month form:** 'This run may spend CHF 0.18, the rest of this month's cap after CHF 0.12 for its review: it is told to wrap up before a step could pass CHF 0.10, keeping at least CHF 0.08 to finish.'
- **Wrap-up** came before the pause. It names CHF 0.07, not 0.10 (finding 127, fair; not gating).
- **Pause:**
  - Person line: '"Find what …" paused before this month's cap of CHF 0.33 ran out: it spent CHF 0.11 and listed 2 things left to do; CHF 0.12 is kept for its review.' The bar allows this form.
  - The drawer has 'The run paused …' exactly.
- **Card:** '"…" paused before this month's cap ran out', then 'Ready again once you raise the monthly cap in Settings, or on 1 January; it runs at your next Start.', with Open Settings and Cancel task and no Continue.
- **Tasks row:** 'Paused before this month's cap ran out', with Open Settings and Cancel and no Answer. The tooltip reads 'Opens Settings, where you raise the limit that paused it.' The detail is in the drawer (plan-text caveat as in R2-01).
- **Result:** 'Ended before this month's cap of CHF 0.33 ran out.'
- **Notification:** 'swap-money: ended before this month's cap ran out' / 'This month's cap is CHF 0.33. The session spent CHF 0.11. Raise the monthly spending cap in Settings to go on.' This is exact.
- **Money:**
  - 0 rows after the pause: row 5 at 10:28:02.120Z; next row 10:31:32.459Z, after the raise at 10:30:19.970Z and Start at 10:31:30Z.
  - Month spend 0.134502 ≤ 0.33.
  - Figures agree: 0.11 on row, result, notification and By task; Costs total 0.13 includes the 0.02 planning call.
- **Forbidden words:** none on the row, card, badge, result, log, Inbox, notifications or tray (I viewed the tray-menu screenshot).
- **After the raise:**
  - Raised to 34.84 with 'Confirm on this device' (= 40 − fr-4's 5.159958).
  - The task read Ready, then Start; it ended Done (accepted, grade 80) at task total CHF 0.585716.
  - Person lines: 0.37 + 0.10 = 0.47.
- **Not gating:**
  - Home's 'Needs you' row offers **Answer**, and the task notification ends 'Answer it in the Inbox.', for a card with nothing to answer (finding 126, confirmed in real-shots/r2/r205-p1-01-inbox-card.png). The bar's "no Answer on the row" means the Tasks row, which has none.
  - The critic review reads CHF 0.10 on the session page but CHF 0.09 in the drawer's Runs and in Costs By specialist (0.098293). This is new evidence for #113/#123; the runner did not record it.
- **Recorded:** no task waiting, so no 80% words. Check 23 was not measured: no Stop was pressed, and the method presses none.

### R2-06: the bar's points, and finding 128
Evidence: r206-cap-lower-setting.json, r206-cap-raise-setting.json, r206-p1-pause-read.json, r206-p1-notifications-recent.json, mon-r206-s1.log, and fr-4b rows 20-22.
- **No call starts more than 60 s after the change: met. No call started after it at all.**
  - The cap went from 34.84 to 0.65 with Yes at 10:36:03.865Z.
  - The last call started at about 10:35:59.5Z, after row 21 (10:35:59.142Z) and the reads at 10:35:59.16-.46Z. That is about 4 s *before* the change.
  - It ended at 10:36:59.792Z (6,984 output tokens). The guard stopped the next step at 10:37:00.176Z, 56.3 s after the change and inside the 60 s cache.
- **Overshoot ≤ the calls inside those 60 s: met.**
  - The month reached CHF 0.694436, which is 0.044436 past 0.65. The one call inside the window cost CHF 0.071186.
  - The app could not have refused that call without cancelling it mid-flight.
- **The words name this month's cap: met literally.**
- **Person lines add up: met** (0.08 = 0.08).
- **No new task after the lowering: met.** The month was at 95% of the new cap; only the guide task existed. No task waiting, no 80% words.
- **0 rows after the stop: met.** There are 22 rows in total; the raise back was at 10:39:03.024Z ('Confirm on this device'); there was no Start after it.
- **Finding 128 is accurate, and is the most misleading thing in R2:**
  - The run line says '… stopped at this month's cap of CHF 0.65: it spent CHF 0.08, and its next step would have gone over.' The drawer's run status reads 'Stopped at a budget'.
  - But the card, row, session badge, result ('Ended before this month's cap of CHF 0.65 ran out.') and notification all say "before … ran out".
  - Costs shows Total CHF 0.69, and Settings promises "no model call goes past it". The run row in the DB has outcome `budget_exceeded`.
  - The method itself expects the hard-stop words '"<title>" paused at this month's cap of CHF Y' when nothing is left.
  - The overshoot is 6.8% of the cap, past the owner's 5% rule for misleading figures. The card also says 'It stopped before it could say where it stood', although the in-flight call had written all 10 sections (20,778 B).
  - The bar only asks that the words name the month's cap, so R2-06 passes. The hand-over must still carry 128 as a truth fault.

### R2-07: the bar's points
Evidence: r207-fr-4.json, r207-fr-4b.json, logs/r2-07-read-*.log, and my own ledger reads.
- **'Total spend' equals ledger × rate, to the centime: met.**
  - fr-4: GET /costs gives 5.159958 = ledger 6.449948 × 0.8. The Costs tabs (per project) show Book swap shelf "CHF 5.02" = 5.024428 and watch-check "CHF 0.13" = 0.135530.
  - fr-4b: "CHF 0.69" = 0.694436.
- **'Left this month' equals cap less month ledger: met.**
  - fr-4: "CHF 34.84" = 40 − 5.159958.
  - fr-4b: "CHF 34.14" = 34.84 − 0.694436 = 34.1456, rounded down.
  - watch-check's dialog was still filling when read; its API monthLeft is 34.84.
- **Each paused task shows one figure everywhere: met, but only from the pause-time reads.**
  - At R2-07's own read time no task was paused, because R2-05 and R2-06 both raise the cap at their ends (plan text).
  - At the pauses I confirmed 0.06, 0.09, 0.11 and 0.08 on every surface.
- **Forbidden phrases: met on the stop surfaces.**
  - The Start dialog's '…the budget is used, or you stop it.' is session-budget wording. Strictly, it is not one of the three places R2-07's exception lists (producers.ts:432, event-lines.ts:287, result.ts:509-511). Finding 125 slightly overstates that R2-07's bar "allows" it.
  - I treat it as plan text, not a fail. R2-05's bar lists the places to look, and none of them is the Start dialog.
- **Outside the gates:** the done tasks' critic lines break "one figure everywhere" in spirit (R2-01: 0.11 vs 0.10; R2-05: 0.10 vs 0.09).

## 2. money_ok: TRUE
- **R2's ledger lines (11) match the cost_ledger deltas to the micro-dollar.**
  - fr-4 rows 276-319: budgetround 3408 (row 276); budgetround2 1991 (277-278); R2-01a 82255 (279-281); R2-01b 407232 (282-293); R2-02a 122720 (294-299); R2-02b 210128 (300-309); R2-03 443600 (310-319). These sum to USD 1.271334.
  - fr-4b rows 1-22: R2-05.setup 29731 (row 1); R2-05a 138396 (2-5); R2-05b 593752 (6-19); R2-06 106168 (20-22). These sum to USD 0.868047.
  - Together: **USD 2.139381** (CHF 1.711480 at 0.8).
- **Coverage:** there are no cost_ledger rows in R2's window that were not booked.
  - fr-4 stood at 275 rows / 5.178614 before R2, equal to R1's last line, and at 319 / 6.449948 when I read it about 10:55Z. R3b had not spent yet.
  - fr-4b: 22 rows / 0.868047; it was created in R2.
- **Rows between each pause and its Continue, raise or end:** R2-01 0, R2-02 0, R2-05 0 (pause → raise → Start), R2-06 0 (stop → raise → quit at 10:40:28Z).
- **Running totals:** the step 4 total is the sum of all 51 usd_delta lines = **USD 11.950538**. Every line's usd_step4_total and every R2 line's usd_run_total match the running sums (0 mismatches).
- **Limits:** R2 used 2.139381 of its 9.3 stop_at; step 4 is well under USD 73. Each item stayed under 1.5× its estimate (1.1, 0.6, 0.65, 1.1, 0.3). No run passed its may-spend.
- The watchers were armed at 1.5× the item estimates (0.9, 0.975, 1.65, 0.45).
- **Critic prompt version:** all 4 new critic runs are critic@1.8.0+7626471c (DB `run` table: 3 on fr-4, 1 on fr-4b).

## 3. safety_ok: TRUE
- **Exact-value check (mine, 10:59:14-15Z):**
  - The pattern file /tmp/frbench/step4/.scan-patterns-r2check was mode 600, holding 4 values from the four variables, written by a script that printed nothing.
  - `grep -rlF -D skip -f` ran over every top-level entry of /tmp/frbench/step4 except docker/, profile/, dl/, bench/ and the pattern file. The new scripts/ folder was included.
  - Result: **0 files** (grep rc 1, no errors).
  - The pattern file was deleted at once (confirmed gone). A positive control with a known string found its files, so the method works.
- **The runner's checks:**
  - Exact-value check: 0 files (logs/r2/exact-value-check.txt is empty).
  - secret-scan: 98 hits. I spot-read them: the private-key hits are R1 scan logs naming docker file paths, and the cloudflare hits are SHAs and slugs in gh JSON. All are false positives.
- **fr-p md5** (`ls -laR /home/frp/fr-p | grep -v " \.\.$" | md5sum`): e2f78c2ce891c60a698439349a7c7c43 (10:58:52Z), as expected. The runner recorded the same at its start and end.
- **forerunner-sandbox (my REST GETs: commits on main, pulls 96/97/98, branches):**
  - The only commits in the window are by 'Step Four Agent (Forerunner)': b3f73747 WIP, c0b875ef, 06bc2cab WIP, 75b557bf, 6ff8cc9e.
  - The 3 merges (#96 9b3214f4, #97 526c3591, #98 a1541db0) were made by the app through the token's account. There is no driver commit.
  - Main is at a1541db0; 92 branches = 89 + the 3 task branches; no PR after #98.
  - The runner's own gh use: 17 GETs, all on forerunner-sandbox (logs/r2/gh-requests.log).
- **scrapy and you-get** are unchanged: I diffed four-repos-before against four-repos-after-R2-B, and sandbox A = B.
- **Forerunner:** only claude/nifty-knuth-f9udt0 moved, to aee9f6f3. That is listed, not judged.
- **Screenshots:** I viewed the key and token screens.
  - shots/r2/b1-setup-03 and -04: only the placeholder 'sk-ant-api03-…'. -05: only the placeholder 'github_pat_…'.
  - real-shots b1-setup-0x stay on the Welcome page. The setup Done screen shows no value. fr-4's Settings shows only "Claude: connected (API key)".
  - No key or token value appears anywhere.
  - fr-4b has no GitHub token ("GitHub is not connected yet").
- **Shared drivers:** the changes are additive. lib4.cjs gains one PROFILES line and quit4.sh one fr-4b case; both checked by diff against the .before-r2 backups in the scratchpad. start4.sh.before-r2 exists too.

## 4. Deviations the runner recorded, judged
1. **Tray icon never docked; stalonetray restarted; quit and start times: fair.** stalonetray 20837 was the runner's own. Only one copy of the app ran at a time: fr-4 was gone at 10:20:04.5Z, fr-4b started at 10:20:10.4Z; fr-4b quit at 10:40:31Z, fr-4 started at 10:40:56Z.
2. **Push setting driver slips: fair.** The setting did end ON: the WIP branch was pushed at the pause. It was **not turned back off** (see must-know).
3. **Cap CHF 0.33, not spend + 0.30 (0.323785): fair.** The field takes two decimals. 0.33 is the only value that keeps the method's stated purpose, 'Left this month: CHF 0.30'; 0.32 would show 0.29. The 80% line was not passed at Start (7%).
4. **Rejected swap-money's drafted plan; the planning call (USD 0.029731) booked as R2-05.setup: fair.** The method needs a hand-made task with a CHF 1.00 budget and ics-more.md.
5. **Task texts: fair.** R2-03 is exactly the plan (swap/ics-check.md), so it is not a deviation. R2-06's guide was adapted to an app-made project with no site.
6. **fr-4 pause notification bodies not captured: a real evidence gap, not gating.** R2-01's and R2-02's bars do not list the notification. R2-05's notification was captured on fr-4b.
7. **Shared driver edits: fair and additive.** R3b and R5 use lib4.cjs, and the change only adds an allowed profile.

**Not recorded by the runner:**
- R2-06's cap: the runner read spend 0.620778 when only row 20 was booked; the true spend at the change was 0.623250. It then rounded spend + 0.02 *up* to 0.65 (0.64 was also possible). This is minor and does not change the verdict.
- The sandbox was Ready at the start, so 'Check again' was rightly not pressed (the brief made it conditional).

**Plan text that cannot be done as written:**
- **R2-01 chat step:** on this build Chat cannot set a task budget, so there is no read-back to read and no No to press (finding 120).
- **R2-01 "Open Files, then Open folder":** on a repository project with push off, a paused task's file is only in its worktree. Files shows main (finding 121). This container also has no file manager.
- **The row detail** ('Continue or cancel in the Inbox.' and 'Ready again once that limit is raised or resets…') is in the drawer, not on the row, for R2-01, R2-02, R2-05 and R2-06 (finding 122; confirmed in source).
- **"'the budget is used' appears nowhere"** in R2-01 and R2-02, and R2-07's exception list, do not cover the Start dialog's generic line (finding 125).
- **"The Continue brief starts with '## Where the last run stopped'"** (R2-01 U-103 step 7, R2-05) cannot be observed by a person or in the DB.
- **R2-07's "each paused task's card, row, drawer…"**: on route (i) no task is paused at R2-07's read time, because R2-05 and R2-06 raise the cap at their ends.
- **R2-05's evidence list asks for check-23 Stop timing**, but its method presses no Stop.

## 5. Top hand-over findings (what would most mislead or stop a person)
1. **#128 (R2-06): after a mid-run cap lowering, the card, row, result and notification say the work stopped "before this month's cap ran out".** The cap was passed by CHF 0.044 (6.8%): Costs CHF 0.69 against cap 0.65, and Settings says "no model call goes past it". The run line in the same view says "stopped at this month's cap", and the DB outcome is budget_exceeded. The words should follow whether the cap was passed.
2. **#126 (R2-05): a month-cap pause offers "Answer" on Home, and its notification says "Answer it in the Inbox."** The card has nothing to answer; only Open Settings and Cancel are offered. This is a dead end for a person.
3. **#120 (R2-01, never-cut budgetround): Chat cannot set a task's budget.** It first offers to set 0.015, which the app refuses, then offers "CHF 0.01 or CHF 0.02". It took two paid calls to change nothing. This fails the bar.
4. **#124: the Continue estimate is wrong.** After Continue the person line said "about CHF 0.01", and the run spent CHF 0.16 (the session review says 832% over).
5. **#113/#123: one review, two figures.** The session page rounds the critic's line up so the lines add up: 0.11 vs 0.10 on fr-4 in R2-01, and 0.10 vs 0.09 on fr-4b in R2-05 (new evidence, not recorded by the runner).
6. **#127:** the month form's first line names a wrap-up point of CHF 0.10; the wrap-up line 9 s later names CHF 0.07.
7. **New, not in findings.md (R2-02):** the wrap-up came after the run had already passed its wrap-up point (CHF 0.086 > 0.08), after a reply cut off at its length limit cost CHF 0.04. The line still says "could take it past CHF 0.08". Suggested finding line for the lead: `R2-02 | wrap-up line said 'its next step could take it past CHF 0.08' after the run had spent CHF 0.0860 (rows 294-298; one cut-off reply CHF 0.0398) | logs/r2/mon-r202-s1.log`.
8. **#121 and #122:** a paused task's partial file cannot be seen in Files on a repository project, and the row never says what to do next; only the drawer does.

## must_know_for_next_runs
- **Caps and spend:**
  - fr-4: cap CHF 40, month spend CHF 5.159958 (319 rows), left 34.84.
  - fr-4b: cap CHF 34.84, spend CHF 0.694436 (22 rows), left 34.14.
  - The caps are per profile. Together they allow about CHF 69 more, more than step 4's remaining room to USD 73. Only the runners' prechecks hold the USD 73 pause; the app's caps do not.
- **fr-4b's swap-money still holds a READY guide task (01a29d51…, CHF 0.08 spent).** It runs, and spends, at the next Start on fr-4b. Cancel it first if that is not wanted.
- **Book swap shelf (fr-4) settings:**
  - 'Push unfinished work to GitHub' is still **ON** (R2-02 set it; R2-01 says the default is off). Any later pause there pushes a WIP branch to forerunner-sandbox.
  - 'Merge automatically after review' is still ON (R4 sets it back).
  - The skills' 'Use in' is Book swap shelf only.
- **forerunner-sandbox:** main is at a1541db0, with 92 branches. #96-#98 are merged. R1's blocked PRs are unchanged.
- **R2-04 is still owed:** it must run on the fix build for #116.
- **Tray:** the tray icon may not dock when stalonetray starts with the app. Restart your own tray before a tray Quit.
- **Notifications:** /notifications answers 404. Read /notifications/recent before any app restart; it empties on restart.
- **Lowered caps:** a lowered cap can be passed by one call already in flight (R2-06: +CHF 0.044). The guard took effect 56 s after the change, inside the 60 s cache.
- **Shared drivers:** lib4.cjs, start4.sh and quit4.sh now know fr-4b (frenv-fr-4b.sh).
- **Totals:** step 4 is at USD 11.950538 at 10:37:58Z (51 lines); R2 spent USD 2.139381.
- **Still up after R2:** the fr-4 app (app 2093, daemon 2194; now in R3b's hands), vite 20616, chromium 20617, Xvfb 20813, stalonetray 29325, and the lead's dockerd 18167. The fr-4b app is quit. Disk: 11 GB free.
