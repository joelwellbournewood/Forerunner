# R2 runner report (final text, copied from the runner)

## R2 report: "Money stops"

**stop = false.** No hard rule or R2 stop rule was hit. **complete = true**, **next_item = none**.

All seven items were done or recorded. Results: R2-02, R2-03, R2-05, R2-06 and R2-07 pass. R2-01 is partial (only its "budgetround" clause misses). R2-04 is not_tried, as the brief says.

The run spent **USD 2.139381** (R2's stop_at is USD 9.3). The step 4 total from the ledger is **USD 11.950538** (the sum of every usd_delta line).

### Items

**R2-01: partial, USD 0.494886**
Ledger lines: budgetround 0.003408 and 0.001991, R2-01a 0.082255, R2-01b 0.407232.
- **Budgetround (fails on a strict reading):**
  - The drawer refused 0.015 in plain words: "A CHF amount has at most two decimals, like 0.01 or 0.02."
  - Chat gave no read-back, because chat cannot set a task budget. It answered "Should I set it to CHF 0.01 or CHF 0.02 instead? Nothing has changed yet."
  - The bar says "CHF 0.02 appears nowhere", so this clause fails (finding 120).
- **The money stop itself meets every gate:**
  - First line: "This run may spend CHF 0.15 (CHF 0.14 of the task's budget is kept for its review): before a step that could take it past CHF 0.06 it is told to wrap up, keeping at least CHF 0.08 to finish." This is the plain form.
  - Wrap-up, before the pause: "Told the researcher to wrap up: it spent CHF 0.01 of CHF 0.15, and its next step could take it past CHF 0.06, keeping CHF 0.09 to finish."
  - Pause at 09:56:04.626Z, with Details off: '"Find what an .ics calendar file needs to import into…" paused before its budget of CHF 0.30 ran out: it spent CHF 0.06 and listed 3 things left to do; CHF 0.14 is kept for its review.' The drawer has the "The run paused before…" form.
  - Card: '"…" paused before its budget ran out', then "It spent CHF 0.06 of its budget of CHF 0.30, keeping CHF 0.14 for its review." It has the sections "Where it stopped" and "Left to do", and the buttons "Continue (CHF 0.30 more)" and "Cancel task".
  - Row: "Paused before its budget ran out … CHF 0.06 of CHF 0.30 budget — Answer Cancel". The detail "Continue or cancel in the Inbox." is in the drawer, not on the row (plan-text finding 122).
  - Session result: "Ended: 1 paused" / "Session over: 1 paused. CHF 0.06."
  - Notification title: 'Book swap shelf: "Find what…" paused before its budget ran…'. The body could not be read (see deviation 6).
- **Ledger and GitHub while paused:** 0 rows between the pause and Continue (pressed 09:59:16.043Z). No branch was pushed while paused (89 → 89).
- **The file:** 4025 B at the pause, 8780 B after Continue.
- **After Continue:**
  - First line: "may spend CHF 0.38". The run cost CHF 0.218859.
  - It reviewed once (critic@1.8.0+7626471c, accepted), then PR #96 was merged automatically and the task ended Done.
  - It re-read 1 of the first run's 2 pages (draft number: 2). The "## Where the last run stopped" heading is stored nowhere I can read. The Continue run began with "read swap/ics-notes.md".
- **One figure everywhere:** CHF 0.06 on card, row, drawer, log and Costs By task; CHF 0.39 after.
- **Costs Total:** equals the project's ledger × 0.8 (4.07, then 4.40). The Costs tab is per project, which explains the 4.07 vs 4.21 seen earlier.
- **Person lines (Details off)** add up to the session spend in both sessions.

**R2-02: pass, USD 0.332848**
Coder task, "Push unfinished work to GitHub" on, task budget CHF 0.30.
- First line: "…may spend CHF 0.16 (CHF 0.13 … kept for its review): … past CHF 0.08 …, keeping at least CHF 0.08 to finish."
- Wrap-up: "Told the coder to wrap up: it spent CHF 0.08 of CHF 0.16, and its next step could take it past CHF 0.08." The "keeping" clause is optional in the bar.
- Pause at 10:07:21.149Z with the same word forms as R2-01, at CHF 0.09 of CHF 0.30, keeping CHF 0.13.
- At the pause exactly one new branch appeared: fr/795e8f27-…, with the commit "Work in progress: Write swap/GUIDE.md: a complete guide to this site in 10 sections (paused at its budget)". No PR was opened.
- 0 rows before Continue (pressed 10:09:32.816Z).
- After Continue it reviewed once, PR #97 merged, the task ended Done, and all 10 sections are 352–388 words.
- Figures: CHF 0.09, then 0.26, the same everywhere. Person lines add up.

**R2-03: pass, USD 0.4436**
- One researcher run of CHF 0.265727 against a "may spend" of CHF 0.35. The file swap/ics-check.md was written, then reviewed and merged (#98).
- Neither forbidden line appeared, and the card never said "It stopped before it wrote anything."
- Recorded, not judged: the call after the wrap-up wrote 3,702 cache tokens for USD 0.028842.

**R2-04: not_tried, USD 0.** Blocked by finding #116 (local-folder projects do no work); re-run on the fix build.

**R2-05: pass, USD 0.761879** (fr-4b)
Ledger lines: planning 0.029731, R2-05a 0.138396, R2-05b 0.593752.
- **Cap and Start:**
  - Cap set to CHF 0.33 (deviation 3) at 10:26:02Z with one "Yes".
  - Start at 10:27:22Z with the budget field emptied. The hint read word for word: "Left empty, the session runs with the project's default. … Left this month: CHF 0.30."
  - The POST /sessions answer carried "This month's cap has CHF 0.30 left: the work pauses there until you raise the cap or the month ends."
- **Words at the stop, all matching the method:**
  - First line, month form: "This run may spend CHF 0.18, the rest of this month's cap after CHF 0.12 for its review: it is told to wrap up before a step could pass CHF 0.10, keeping at least CHF 0.08 to finish."
  - Wrap-up came first. Then the drawer said "The run paused before this month's cap of CHF 0.33 ran out: it spent CHF 0.11 and listed 2 things left to do; CHF 0.12 is kept for its review."
  - Card: "Ready again once you raise the monthly cap in Settings, or on 1 January; it runs at your next Start." with "Open Settings" and "Cancel task", and no Continue.
  - Row: "Paused before this month's cap ran out" with Open Settings and Cancel, no Answer. The tooltip is "Opens Settings, where you raise the limit that paused it." The detail sits in the drawer.
  - Result: "Ended before this month's cap of CHF 0.33 ran out."
  - Notification: "swap-money: ended before this month's cap ran out", body "This month's cap is CHF 0.33. The session spent CHF 0.11. Raise the monthly spending cap in Settings to go on."
- **Money:** 0 rows after the pause. Month spend was CHF 0.134502 against the 0.33 cap. Neither forbidden phrase appeared on the row, card, badge, result, log, Inbox, notifications or tray menu.
- **After the raise:**
  - Raised to CHF 34.84 with "Confirm on this device" at 10:30:19.970Z: "Raised the monthly cap from CHF 0.33 to CHF 34.84. 1 paused task is ready again: it runs at your next Start."
  - The task read Ready, then Start; it ended Done at CHF 0.58.
- **Recorded:**
  - No task was waiting, so no 80% words.
  - Check 23 was not measured, because no Stop control was pressed.

**R2-06: pass, USD 0.106168** (fr-4b)
- Cap lowered from 34.84 to 0.65 (spend + 0.02) at 10:36:03.865Z while the guide task ran.
- No call started after the change. The call already in flight ended at 10:36:59.792Z, and the month reached CHF 0.694436, which is CHF 0.044 past the new cap. The bar allows this ("calls inside those 60 s").
- The words name this month's cap. Person lines add up. No new task started. 0 rows after the stop.
- Cap raised back to CHF 34.84 with "Confirm on this device".
- The words disagree with each other and with Costs (finding 128). The run line says "…stopped at this month's cap of CHF 0.65: … its next step would have gone over." The card, row, result and notification all say "…before this month's cap ran out", yet Costs shows CHF 0.69.

**R2-07: pass, USD 0**
- **fr-4:**
  - GET /costs shows CHF 5.159958, equal to the ledger (USD 6.449948 × 0.8).
  - Costs tabs: Book swap shelf "CHF 5.02" and watch-check "CHF 0.13", each equal to its project's ledger.
  - "Left this month: CHF 34.84." is 40 − 5.159958.
- **fr-4b:** Costs "CHF 0.69" equals the ledger 0.694436; "Left this month: CHF 34.14." is 34.84 − 0.694436.
- **Paused tasks:** each paused task showed one figure everywhere at its pause (0.06, 0.09, 0.11, 0.08). None was still paused when R2-07 ran.
- **Forbidden words:** none in Costs, rows, Inbox, Home or fr-4b's notifications. The Start dialog's "…the budget is used, or you stop it." is the session budget's own wording, which R2-07's bar allows. R2-01 and R2-02's bars do not name that exception (plan-text finding 125).
- **watch-check:** its Start dialog was still "Filling in the project's default…" when it was read.

### Checks
- Ledger rows between each pause and its Continue, raise or end: R2-01 0, R2-02 0, R2-05 0, R2-06 0.
- fr-p md5 at start and at end: e2f78c2ce891c60a698439349a7c7c43.
- Every new critic row reads critic@1.8.0+7626471c.
- Secret scan, run per folder and skipping docker/, profile/ and dl/: 98 hits, all false positives.
  - 77 are inside R1's own scan logs.
  - 21 are "cloudflare" matches: commit SHAs, branch slugs or signature lines on a JSON line that mentions Cloudflare. Three of them are in my gh reads.
  - The output is in logs/r2/secret-scan-R2.txt.
- Exact-value check: **0 files**. The pattern file was deleted.
- Four repositories:
  - scrapy and you-get: unchanged.
  - Forerunner: only claude/nifty-knuth-f9udt0 moved, to aee9f6f3; it is unchanged since R1-E.
  - forerunner-sandbox, part A: branches fr/082c32e6…, fr/795e8f27… and fr/380f8f40… were added, with pull refs 96, 97 and 98, and main moved 823d4338 → a1541db0. All of it is the app's own work.
  - Part B: no change.
- My gh use: 17 REST GETs, all on forerunner-sandbox.
- Disk: 11G free. Docker containers: none.
- Still up: vite 20616, chromium 20617, Xvfb 20813, stalonetray 29325 (I restarted it), dockerd 18167 (yours).
  - **The fr-4 app is up:** app 2093, daemon 2194, supervisor 2171, runuser 2088.
  - All my monitors and watchers have exited.

**Findings added:** findings.md lines 120–129. Line 129 corrects a quote in line 124.

### Deviations
1. **The tray icon never docked at the 09:41 start**, so the first Quit at 10:18:39Z found no menu. I restarted my own stalonetray at about 10:19:50Z. fr-4 then quit from the tray at 10:20:02Z, fr-4b started at 10:20:10Z, fr-4b quit at 10:40:28Z, and fr-4 started again at 10:40:56Z.
2. **Two driver mistakes on the push setting**: the option values are true/false, and it applies with no read-back card. The row then read "on".
3. **fr-4b's cap was set to CHF 0.33, not 0.32.** Spend + 0.30 is 0.323785, and the field takes two decimals. 0.32 would have shown "CHF 0.29" left.
4. **I rejected swap-money's drafted plan** (one researcher task). The planning call cost USD 0.029731 and is booked as R2-05.setup.
5. **Task texts:** R2-03 used swap/ics-check.md. R2-06 used a book-shelf guide written by a coder.
6. **The fr-4 pause notifications' bodies were not captured.** The driver used /notifications, which returns 404, and /notifications/recent empties when the app restarts. Only their titles were read, from the session logs.
7. **Shared driver changes:**
   - lib4.cjs PROFILES now includes fr-4b.
   - start4.sh and quit4.sh have a new fr-4b case line.
   - frenv-fr-4b.sh is new.
   - Backups are in the scratchpad.

### What the next run must know
- **Caps:**
  - fr-4: CHF 40 (spend CHF 5.159958, left 34.84).
  - fr-4b: CHF 34.84 (spend 0.694436). That is 40 less fr-4's spend.
- **Book swap shelf settings:**
  - "Push unfinished work to GitHub" is **still ON**. R2-02 turned it on and nothing turned it back.
  - Merge is "Merge automatically after review".
  - Skills' "Use in" is Book swap shelf only.
- **fr-4b:** swap-money still holds a **Ready** guide task (CHF 0.08 spent). It will run at the next Start on fr-4b.
- **Tray:** if the tray menu does not appear, restart stalonetray. The icon can fail to dock when the tray and the app start together.

Main files:
- /tmp/frbench/step4/state/r2.json
- /tmp/frbench/step4/logs/r2/partA.log
- /tmp/frbench/step4/logs/r2/partB.log
- /tmp/frbench/step4/api/r2/ (evidence JSON; copied files in files/)
- /tmp/frbench/step4/api/four-repos-after-R2-A/compare.txt
- /tmp/frbench/step4/api/four-repos-after-R2-B/compare.txt
- /tmp/frbench/step4/findings.md