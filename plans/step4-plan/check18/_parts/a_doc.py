#!/usr/bin/env python3
"""Check 18 fix round: apply the lead's decisions M1-M11 on the step 4 plan.

Reads the pre-round copies in check18/backup/ (plan.v4.json, gen_page.py, owner/*.json including both revise-summary
files; every file md5-checked against check18/backup/MD5SUMS and against the sums written here; gen_v4_md.py and
step4-test-plan.r17.html are only md5-checked), asserts every old text before replacing it, applies M1-M11, recomputes
the runs and totals with the make_v4 formulas, regenerates every text that quotes the totals, counts or hours,
recomputes the owner coverage statuses, counts and by_area, records verification.v4_fix18, runs fix17's self-checks
(adapted) plus this round's, and only then writes the live files: plan.v4.json, gen_page.py, owner/coverage.json,
owner/items-0.json, owner/items-1.json, owner/items-2.json, owner/plain-questions.json, owner/plain-runs.json,
owner/plain-fixes.json, owner/revise-summary.json, owner/revise-summary.raw.json (owner/plain-cut-order.json is
checked and written unchanged). Re-runnable: every run starts from the backup copies, and every file is written in
the exact format of its backup copy.

M1: R2-04 sees the project's 80% words for sure: after the project-budget part, whichever of (a)/(b) came, with the
    project at or past CHF 0.24, one ready task and one more Start: the session ends at once with the words and runs
    no task (no model call), even while a task is paused at the project budget (confirmed in the join's code).
M2: R6-W16b adds a second small task (Low priority) before the first Start; after the cap pause and before the raise,
    one more Start ends at once with the month's 80% words (CHF 0.30) and runs no task; the small task is cancelled,
    then the raise wakes the research task. The research task stays paused through that Start (confirmed in code).
M3: R6-W02's method and bar add the second Windows test profile (C:\\FrTest\\home2, forerunner-step4b, findstr over
    both folders).
M4: the typing of the key and token goes on its own line above R6-W16b on the page (plain-runs before_check).
M5: route A's click 6, the Windows set-up and the money rule: if R6-W16b is cut for money, the cap is CHF 12 instead.
M6: the Windows stop-and-ask says what a yes and a no mean (the key typed again; a second, shorter window or not
    tried; the free checks either way); question 1 says a Windows fix needs a second, shorter window.
M7: the never-cut section names the Windows never-cut checks that wait on a no.
M8: every fix status is the same everywhere (R0-10, R0-15, R0-16 done and accepted by an independent review; R0-17
    being joined and checked now); R0-16's words are as in the accepted fix, joined in the step 4 build (re-read
    there: unchanged; the line numbers are the join's).
M9: route (ii)-only texts in runs[R2].setup, runs[R2].stops[2] and R2-05's Variant A sentence say so.
M10: (a) R3a-01 vs R3a-02/03 in R0-10 and the calendar; (b) R5c-23's allowance read; (c) the never-cut sentence counts
    the question-2 part; (d) revise-summary totals and calendar refreshed, gen_page.py has no revise fallback; (e) the
    fixes intro's gate; (f) one name per profile on the page; (g) question 6 lists every PC change of the second
    Windows profile; (h) the header and the Time question say 12 h of the fixes are already done.
M11: the other cheap nits of the findings (R2-04.unsure, R6-W16b.evidence, R0-16.unsure, R0-02's title, the setup
    assistant row).

Run: python3 -I check18/fix18.py
Then: python3 -I gen_v4_md.py; python3 -I gen_page.py <plan-dir> <page.html>; python3 -I check18/page_selfcheck.py <page.html>
"""
