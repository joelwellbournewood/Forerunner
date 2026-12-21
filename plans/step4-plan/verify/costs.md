# Step 4 plan: cost and time estimates, verification notes

Read only. No model calls, no keys read. Sources: plan.json (head a08c9618), step P's app
ledger (a copy of /home/frp/fr-p/data/state.sqlite + -wal, read and then deleted),
/tmp/frbench/live-broad/report.json, tests/live/spend.json, docs/status/gates.md,
docs/status/COST.md, /tmp/frbench/status-notes.md, map-driver.json notes, and the code at head.

## 1. Measured figures (all re-checked)

| Figure | Plan says | Measured | Where |
|---|---|---|---|
| Step P whole project | USD 3.824411, 158 rows | USD 3.824411, 158 rows, calls 05:50:03 to 06:39:40 UTC 10 Dec | cost_ledger in state.sqlite |
| Step P plan / re-plan | 0.0951 / 0.1238 | 0.0951 / 0.1238 (59 s / 87 s) | run table |
| Step P coder run | avg 0.059 (0.029-0.131) | avg 0.0590, 9 runs, 7-37 s | run table |
| Step P tester run | 0.172 (0.024-0.386) | 0.1721; completed runs 0.2081 and 0.3856 (+critic 0.0699, 0.0842); two killed runs 0.024, 0.071 | run table |
| Step P researcher run | 0.367 (0.189-0.620) | 0.3673; 0.4527 and 0.6202 ended budget_exceeded; 0.2077, 0.1886 completed | run table |
| Step P critic review | 0.065 (0.028-0.146) | 0.0649, 13 reviews | run table |
| Step P per task incl. reviews | - | coder tasks 0.060-0.292 (mean about 0.12); tests 0.843; research 1.761 | task table |
| Early check 6 Dec | USD 1.3763 | 1.3763; E1 0.010261, E2 0.127096, E3 0.04353, J1 0.238869, J3 0.409735, J4 0.083217+0.08191, J5 0+0.031339, J6 0.203233 | report.json ledger |
| Early check J4/J5 | pause 0.165, month 0.031 | both "partly": the mid-run pause and the mid-run month stop were never reached on the real model (coder finished CHF 0.022 inside CHF 0.08; asked a question at CHF 0.025) | report.json steps J4, J5 |
| Critic 1.1.0 calibration | subset 0.4733 + full 1.8459 | 0.4733 + 1.8459 = 2.3192 (200 calls, run 2026-10-20T18:17:27.641Z); Windows 0.4819 + 1.8712 | gates.md:39; spend.json |
| live-7 critic tiers | about 0.73 | 0.7249 (run 2026-10-26T02:14:44.786Z); first try 0.5077 ended at max_tokens | gates.md:165; spend.json |
| live-5 chat cache | (in R3a-05) | 0.0013 (run 2026-10-25T23:10:18.778Z) | gates.md:25; spend.json |
| live-6 researcher | (in R3a-05) | 0.0536 incl. review (run 2026-10-25T23:10:49.357Z) | gates.md:163; spend.json |
| live-1 phase 1 | about 0.04 per small task | 0.117 for 3 coder tasks + 3 reviews (2026-10-23T09:49:08.123Z) | spend.json |
| spend.json before step 4 | 1133 rows, USD 12.4189 | 1133 rows, USD 12.4189 | tests/live/spend.json |
| Critic prompt growth | 134 lines, 9405 bytes | 1.1.0 = 6093 bytes, 1.7.0 = 9405 bytes (+54%) | git show of evals/registry/critic/critic.md |
| CHF per USD | 0.80 | DEFAULT_CHF_PER_USD = 0.8; step P 3.824411 USD = 3.059529 CHF | packages/billing/src/rates.ts:24 |

Plan arithmetic re-checked: planned 45.4 = sum of run usd; items (non-optional) 40.4 + run
retry allowances 5.0; reserve 15; 60.4; margin 12.6; optional 8.1; never-cut items 15.7; sum of
the runs' stop_at (1.5x) = 68.09.

## 2. Items with cost_usd >= 0.5 and never-cut items, against the measurements

Within 2x of a measured bottom-up (no change): R1-00, R1-04, R1-05, R1-06, R1-07, R1-08, R1-09,
R1-10, R1-15, R1-16, R1-17, R2-01, R2-02, R2-03, R2-04, R2-05 (one try), R3a-01, R3a-02, R3a-03,
R3a-04, R3b-01, R3b-04, R3b-05, R3b-06, R3b-07, R4-01, R4-02, R4-03, R5a-02..06, R5b-01, R5b-02,
R5b-05, R5c-04, R5c-06, R6-W09, R6-W11, R6-19, R6-21. Zero-cost items R0-07, R1-20, R2-07, R6-W08.

R1 as a whole: core project like step P (plans 0.31, 7 coder tasks x 0.12, 2 tester tasks
0.5-0.84, research capped at CHF 1.00 = USD 1.25) about 3.3-4.2, plus R1-00 0.8, R1-16 0.5,
R1-17 0.3, R1-18 0.3, R1-13 0.3, R1-14 0.15, R1-12 0.2, R1-11 0.3 = about 6.2-7.1, plus 10-20% for
skill text in every brief. Plan 7.89 + 2.0 retry = 9.89: 1.4-1.6x, inside 2x.

R3a-01: 2.32 measured at 1.1.0 for the same 100 reviews; the prompt grew 54% (about 830 tokens
per call x 200 calls); 3.0 is 1.3x. Run cap 6 is 2x, not 1.5x, and must be: live-3 runs the full
set only if remaining >= subset cost per review x 80 x 1.5 (tests/live/test/live-3-phase3.live.test.ts:209-218);
a 4.5 cap would refuse the full set once the subset passes about USD 0.62.

Off by more than 2x, or wrong against its own basis:

| Item | Plan | Measured / bounded | Change to |
|---|---|---|---|
| R6-W16 (never cut) | 0.45 (0.3-0.8) | one complete try = pause at CHF 0.30 + Continue gives the same amount again (+CHF 0.30, packages/runtime/src/session/budget-card.ts:25, 71-97) = up to CHF 0.60 = USD 0.75; Linux twin R2-01 = 1.1 (0.75-1.6); step P researcher runs 0.45 and 0.62 ended at the budget. The range's low end 0.3 cannot reach the pause. | 0.7 (0.5-1.0) |
| R6-W16b | 0.5 (0.3-0.8) | month binds at CHF 0.30 (USD 0.375), then after the raise the task goes on to its CHF 1.00 task budget (USD 1.25) and must end Done: the same task and budgets as R2-05 (1.1, 0.9-1.6). Basis "the month binds at about CHF 0.30" leaves out the run to Done. | 1.0 (0.6-1.4), or keep 0.5 and lower the task budget so the rest fits |
| R6-W15 | 2.5 (1.5-4.0) | basis compares with step P's 10-task project (research 1.761, tests 0.843). W15 is a three-line brief: plan 0.095 + 2-4 coder tasks x 0.06-0.29 + one chat change + a question (the full-review task is R6-W07's 0.4). Early check J1 (plan + 2 tasks + reviews + a send-back) = 0.2389. Bottom-up 0.6-1.1. | 1.2 (0.7-2.0) |
| R3a-05 | 0.4 (0.2-0.8), basis "see R3a-04" | live-5 0.0013 + live-6 0.0536 = 0.055 (gates.md:25,163; spend.json 2026-10-25T23:10:18.778Z and 23:10:49.357Z). 7x. Basis points at live-7, which is R3a-04. | 0.12 (0.06-0.3), run cap 0.5 |
| R3a-06 (optional) | 4.0 (2.0-6.0) | 20 coder runs, no critic: step P coder run 0.059 (0.029-0.131) -> 1.2 (0.6-2.6); live-1 0.039 per task incl. review. 3.4x the measured mean. Hours for writing live-9 (LoopEvalRunner + container port) are not counted anywhere. | 2.0 (1.0-3.5); add 2-3 h to R3a if kept |
| R6-22 (optional, Q3) | 3.0 (2-4) | 2 people x 2-4 small tasks (0.06-0.29 each, mean 0.12) + one plan 0.095 = 0.6-1.1. | 1.2 (0.7-2.0); optional_note "X-10 adds about USD 3" -> "about USD 1.2" |
| R5a-01 | 0.1 | E1 0.010261 for 18 turns; 3 runs = 0.031. 3x; tiny. | 0.05 (nit) |
| R3b-05 basis | "6 runs = 1.2-3.0" | method runs 3 on Linux; Windows run is in R6-19. Step P generator-type coder tasks incl. review 0.088 and 0.227. | basis: "3 Linux runs x 0.20-0.50 = 0.6-1.5"; cost 1.0 can stay (0.7 by the measured mean) |
| R3b-06 basis | "6 runs = 2.1-3.6" | method runs 3 on Linux; step P tester run + review 0.278 and 0.470. | basis: "3 Linux runs x 0.35-0.60 = 1.05-1.8" |
| R4-02 basis | "8 runs = 1.6-3.2" | method: 3 runs of each of 2 tasks = 6 on Linux; the Windows runs are in R6-W09. | basis: "6 Linux runs x 0.20-0.40 = 1.2-2.4" |

Net effect: planned 45.4 -> about 44.5 (R6-W16 +0.25, R6-W16b +0.5, R6-W15 -1.3, R3a-05
-0.28, R5a-01 -0.05; R2 unchanged); Windows planned 7.31 -> about 6.76; optional 8.1 -> 6.1 and
X-10 3 -> 1.2. The money freed is better moved into the reserve (section 3) than spent.

Windows consistency: R6 stop_at_usd is 10.96 (1.5 x 7.31) but its stops and Q-text say "Windows
spend reaches USD 10: stop". With the corrections, 1.5 x 6.76 = 10.1, so the two agree; the
optional Windows items (R6-21, R6-W11, R6-W17, R6-22) then start only while Windows spend plus
their 1.5x stays under USD 10.

## 3. Reserve USD 15

Owner's assumption: up to 3 tries of the two money stops, one full re-run of each calibration
after a prompt fix.

| Re-run | USD |
|---|---|
| R2-01 tries 2 and 3 (0.75-1.1 each) | 1.5-2.2 |
| R2-05 tries 2 and 3 (up to 1.25 each: task budget CHF 1.00) | 2.5 |
| less R2's retry allowance already in the plan | -1.85 |
| critic 1.7.0: subset + full again (gate needs the full set, gates.md:39) + skill cases R3a-02/03 | 3.15-4.55 |
| project-manager 1.2.0: R3b-01 + R3b-02 | 1.0-2.3 |
| coder 1.2.0: R3b-05 | 0.6-1.5 |
| tester 1.3.0: R3b-06 | 1.0-1.8 |
| less R3b's retry allowance | -0.9 |
| **owner's assumption, net** | **6.8 (low), 8.9 (mid), 12.1 (high)** |
| plan's own extras: R3b "2 of 3 -> 3 more runs" (R3b-05/06) | +2.4 |
| R6-W16 (never cut, Windows) tries 2 and 3 | +1.5 |
| **with those** | **12.8 (mid) to 16.0 (high)** |
| re-checks on the real model after other fixes (R7-02 says from the reserve) | 0.5-2 each |

Verdict: 15 covers the owner's assumption alone (leaving 3-8 for re-checks after other fixes),
but not reliably together with the plan's own 2-of-3 rule, the Windows money-stop retries and
two or three fix re-checks. Either a reserve of USD 20 (planned about 46 + 20 = 66, margin 7) or
earmark 9 for the owner's re-runs and 6 for fix re-checks, with anything beyond from Q5.

## 4. Is "stop at 1.5x" enforceable, and the worst overshoot

Machine-enforced today:
- tests/live: overall cap FORERUNNER_LIVE_BUDGET_USD against the whole ledger and the per-run cap
  FORERUNNER_LIVE_RUN_CAP_USD, checked before every call; overshoot at most one call's
  under-estimate (tests/live/src/budget.ts header).
- Task budgets: wrap-up then pause; a run passes its "may spend" by at most one step.
- Session budget: default CHF 5.00 = USD 6.25 (packages/billing/src/defaults.ts:11-12).
- Monthly cap per profile: Linux fr-4 CHF 40 = USD 50 (R0-08), 80% line CHF 32; Windows CHF 12 =
  USD 15. The cap is re-read within 60 s (R2-06), so it can be passed by the calls in that minute.
  Largest single calls measured: researcher 0.269 (step P), Opus tier-3 review 0.3395 (live-7).

Not enforced: the 1.5x stop itself (a person reading ledgers after each paid step); the bench
homes of R5a/R5b (no cap set; a fresh home gets CHF 150); the fallback profile fr-4b (R2 stops,
R5c setup: no cap set, so CHF 150 = USD 187.5); app work that keeps running while the session
is paused (allowance) or the runner misses a check.

Worst case if the manual rule fails and every app cap holds: Linux app 50 + Linux harness
10.08 (22.5 - 12.42) + Windows app 15 + Windows harness 1.5 + benches about 1-2 = about USD 78-79,
so about USD 5-6 over 73. With R0-08's raise to CHF 50 (USD 62.5) it is about USD 90-91, past the
Q5 default of 85. Benches and fr-4b without a cap are open-ended. Inside one activity, a missed
check costs at most one session budget (USD 6.25) or one task budget plus one step.

Fixes: set fr-4b's cap (CHF 40 less fr-4's month spend) before its first Start; set each bench
home's cap (about CHF 2); type a session budget in each Start dialog equal to what is left of
that run's 1.5x stop (not in R2-05, whose field must stay empty); make the CHF 50 raise depend on
Q5; before each Start add the item's 1.5x to the step total across all ledgers and do not start
if it passes 73 (or the Q5 limit). If any re-check runs on or after 1 January, the app's month
starts again at zero: the caps then no longer bound step 4's total.

## 5. Hours

Measured: step P drove the installed app for 46 min (Day 1, 05:30-06:16) + 26 min (Day 2,
06:18-06:44) for 47 steps, 10 tasks and USD 3.82; judging 28 min (06:45-07:13); set-up about
1 h before 00:48 plus 10 min at 04:29 (map-driver.json notes; status-notes.md:2148-2183). The
early check ran 11 bench steps in about 30 min (ledger 09:42-10:11, report 10:14; triage 28 min).
Model calls of the whole step P took 49 min.

| Run | Plan h | Judgement |
|---|---|---|
| R0 | 3.5 | tight: R0-10 code change red-first with review and pnpm check (12 min, status-notes 23:26 9 Dec), new live-8 file, driver walk on the stand-in for about 100 items, bars for 124 items, R0-09 screens. About 5 (4-6). |
| R3a | 2 | fits: 1.1.0 runs took 197 s + 783 s; live-7 about 6 min. Add 2-3 h if R3a-06 (new live-9 harness) is kept. |
| R1 | 6.25 | realistic to generous: about 2.5x step P's money, step P took 72 min driving + 28 min judging. |
| R2 | 2.5 | tight: 7 items, each money stop needs a run to the wrap-up, the pause, 10 screens, ledger, Continue or raise with device confirmation; up to 3 tries. About 3.5. |
| R3b | 3 | fits, tight with the 2-of-3 rule. |
| R4 | 3 | about 3.5 (about 20 container runs plus .git checks). |
| R5a, R5b | 1 + 1 | fit (bench pace 30 min for 11 steps on 6 Dec), plus worktree build. |
| R5c | 3 | tight: 21 items at 8.6 min each, with set-ups (tarpit proxy, connectors, phone, three autonomy levels). About 5. |
| R6 | 6 | owner-bound; route A untested. |
| R7 | 2.5 | about 3.5: 10 runs, a refuter per failure; one project took 28 min in step P. |

Total about 39-41 h, not 33.8, before fixes. Fixes are not counted: each misleading fault took
about 4-6 h with failing test first, reviews and every suite in step 3 (for example F19 and F20,
10 Dec 10:26-15:57), and some took several rounds over days (step3-merging r1-r6).

Allowance: last week the session ran from the reset (13 Dec 05:13) to the owner's 96% reading
(15 Dec 23:52): 66.6 h of continuous work, about 1.44 points an hour, so about 64 h to the 92%
line (the "62-87 h" range is optimistic at its top). This week work resumed 20 Dec 08:54 (check-in
327) and has run since, with today's planning workflows; no reading was found. If about 10-20 h
are used before R0, about 44-54 h remain before 92%, which holds the runs (about 40 h) but not the
fixes; those wait for 27 Dec 05:00.

The plan says only "Session time can pause when the weekly allowance runs low". It does not say
what happens mid-run, and the app keeps spending while the session is paused (a started session
runs to its end or its budget). It should say: read the allowance before each run; start a run
only if its hours x 1.5 points stay under 88%; at 88% finish the current item, press Stop all,
quit the app from the tray, stop dockerd, Xvfb and Chromium, write the ledger line; on Windows
ask the owner to quit Forerunner; resume after the reset with a ledger check that no row was added
during the pause; under pressure run the owner's musts first (R2-01, R2-05, R3a-01..03, R3b-01/02,
R3b-05/06, R4-01, R6-W09/W16), and plan R7's multi-agent judging, which uses the allowance faster,
after the runs.

## 6. App or harness faults seen while checking

- tests/live/test/live-3-phase3.live.test.ts:174 expects 20 coder tasks and :233 expects 40, but
  evals/registry/evals/coder and researcher hold 32 each (12 helper cases): the calibration fails
  before any call. Developer harness, not a person-facing fault; already R0-10.
- docs/status/COST.md was last changed 26 Oct (7f782289): it holds neither the 6 Dec early check
  (USD 1.3763) nor step P (USD 3.824411); the "USD 5.20 of 100" lives only in NEXT-SESSION.md and
  the status notes. A records gap for R7-05, not an app fault.
