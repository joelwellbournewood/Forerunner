# Step 4 results: the final check with the real model (21-22 Dec 2026)

Step 4 drove the installed Linux app (Desktop app run 50940698256, commit `b243bf44`, critic
1.8.0) the way a person would, with the real Claude model, on the test repository
`joelwellbournewood/forerunner-sandbox`. Each run was judged against pass marks frozen before
it started, and an independent checker re-judged most runs from the evidence. Findings are
numbered in `step4-findings.md` (F-numbers). The raw evidence (run briefs, checker reports,
ledger, frozen pass marks, drivers) is on the branch
`claude/nifty-knuth-f9udt0-backup/step4-evidence`.

Verdicts: pass, fail, partial (some points of the bar met), not judged (the evidence cannot
show the bar's point, with the reason), not tried (deliberately not run).

## Money

| Run | What | USD measured |
|---|---|---|
| R0 | Free readiness: install, setup, sandbox, cap | 0 |
| R3a | Critic 1.8.0 calibration and the live harness | 4.63 |
| R1 | Book-swap project, 28 lines of a person's day | 5.18 |
| R2 | Money stops | 2.14 |
| R3b | Planner, coder and tester lines in the app | 2.13 |
| R5a | Chat re-checks on a seeded bench | 0.33 |
| R5b | GitHub stand-in re-checks on the bench | 0.16 |
| R4 | Sandbox lab | 0.86 |
| Total | | 15.43 |

Every run's ledger lines matched the app's own `cost_ledger` rows exactly (checked
independently for R1, R2, R3a and by the runners for the rest).

## R0, free readiness

R0-06 fail: a wrong key or token shows "Anthropic rejected the key (401). The key is invalid or
revoked." (and the GitHub twin): it says what is wrong, not what to do, with a raw "(401)"
(F53). R0-07 pass (sandbox card states, download progress). R0-08 pass (monthly cap and
"Confirm on this device"). R0-12 pass. R0-14 not judged. Rehearsal findings F9-F43 (the `fr`
command missing from the installed app, `fr doctor` false failures, stand-in limits, stop
requests held in the browser).

## R3a, critic calibration (all six items pass)

Critic 1.8.0 caught 40/40 seeded faults and accepted 40/40 clean pieces of work on the full set
(subset 10/10 and 10/10). Critic 1.7.0 had failed (accepted 8/10 clean, F56). Tier 3 (Opus,
maximum effort) hit its output cap after 204 s on one review (F68): the person sees "Review
waits for room in its budget" and a Continue card. Plan-text faults: F58, F63-F67.

## R1, the book-swap project (a person's day in 28 lines)

| Item | Verdict | In short |
|---|---|---|
| R1-00 | fail | A folder-linked project does no work (F116-F119). Root cause confirmed in the source. |
| R1-01 | pass | Plan card in 52 s; the opening-hours question went to the person; order right. |
| R1-02 | fail | CHF 1.00 asked became USD 1.00 = CHF 0.80 (F71); dollars in the drawer (F72); Reject has no reason box; no Start dialog. |
| R1-03 | partial | The question card asks three questions, not one (F86). |
| R1-04 | pass on the checker's reading | Skills lines and their effects present. |
| R1-05 | not judged | Depends on R1-00. |
| R1-06 | partial | Research inside budget, three hosts dated and linked; sources per host, not per claim. |
| R1-07 | partial | A redo rebuilt sibling pull requests without the redone page (F82). |
| R1-08 | fail | 3 false send-backs for an old unrelated check (F74); an inverted note accepted (F110); a change to another project's tests accepted (F87); five accepts edited the wrong page. |
| R1-09 | fail | Chat counts wrong (F76, F100, F105), names not matched (F77), a note claimed but not kept (F78), criterion filed as a note (F79), first text median 1.3-1.4 s (F80). |
| R1-10 | fail | An open pull request left out (F81); wrong actor named (F84). |
| R1-11 | fail | "Make this a task" without criteria (F88); stopped answer's tokens not counted (F95); Think it through never asked first (F96). |
| R1-12 | partial | First Cancel refused (F89); no Edit on a done task (F91). |
| R1-13 | fail | A Full review never tries a page: no browser in the runner (F98); the sign-off card has no answer box (F97). |
| R1-14 | fail | The reviewer task ran on main and "changed no file" (F90). |
| R1-15 | fail | After one merge every sibling conflicts in swap/CHANGES.md (F106); a false "changed after the review" (F107). |
| R1-16 | fail | The redo inverted the note's order and auto-merge shipped it (F110); Take this work out made no revert (F111). |
| R1-17 | partial | Stop now 2.0 s, Stop after this task 12.6 s, Stop all 1.9 s; one wording difference. |
| R1-18 | fail | After a crash, "Use Open in the tray" does nothing; no Continue; container left running (F101-F103). |
| R1-19 | pass | Lessons stored and loaded. |
| R1-20 | fail | Chat's money wrong (F99); one figure off by more than 5% (F113); Mark all read keeps the count (F112). Costs total equals the ledger. |
| R1-21 | partial | The Files title is a raw path (documented behaviour; plan fault). |

## R2, money stops (the owner's core requirement)

| Item | Verdict | In short |
|---|---|---|
| R2-01 | fail (checker; runner said partial) | The task-budget stop itself met every point: wrap-up before the pause, plain card, 0 ledger rows while paused, the file kept, Continue then review then Done. Failed only on Chat: it cannot set a task budget and offered "CHF 0.01 or CHF 0.02" for 0.015 (F120). |
| R2-02 | pass | Coder task paused at its budget; one work-in-progress branch pushed; Continue to Done. |
| R2-03 | pass | One research run inside its "may spend" figure. |
| R2-04 | not tried | Needs a folder-linked project (W1). |
| R2-05 | pass | Monthly cap reached mid-work: pause before the cap, "Open Settings", raise with "Confirm on this device", the task ran to Done. |
| R2-06 | pass on the bar's letter | Cap lowered mid-run: no call started after it; the call in flight went 0.044 past. The words say "before this month's cap ran out" although it was passed (F128). |
| R2-07 | pass | Costs equal the ledger; "Left this month" equals the cap less the spend, on both profiles. |

## R3b, planner, coder and tester lines inside the app

R3b-00 pass (a check that wrote a file had it put back; the drawer says so). R3b-02 partial:
the 5 of 8 named plans that could exist pass (3 need a folder project). R3b-03 partial (step 11
pass). R3b-07 partial: the monthly calibration scored 40/40 caught and 39/40 accepted for
USD 1.81, but only through the repository's `pnpm fr`; the installed app cannot run it (F141),
its schedule cannot fire in an install's first month (F142), its result shows USD and a review
level number (F144). R3b-08 partial. R3b-01 and R3b-04 not tried (folder projects). R3b-05 and
R3b-06 not judged (the plan's own rule after R1-00 failed).

## R5a and R5b, chat and GitHub re-checks on a seeded bench

R5a-01 fail: past answers with the right record and date 8/12, 8/12, 7/12 (bar 10); the
hosting decision called missing 3 of 3 (F134-F137). R5a-02 fail: 4 of 5 fresh chats claim a
budget was set when nothing changed. R5a-03, R5a-04, R5a-06 pass; R5a-05 pass after one re-run
(answers in German to an English line, F138); R5a-07 not judged. R5b-01, R5b-02, R5b-03 and
R5b-06 pass (status replies true and fast, holds not taken as cancels, project switching,
credentials journey). R5b-04 fail: Stop after this task cannot reach a session while it
prepares (F147). R5b-05 not tried (its condition failed).

The independent checker agrees with every R3b, R5a and R5b verdict; money and key safety held
(F161). It added: a lesson called missing that exists (F159); a search described that never
ran; the first stronger-answer estimate 6-20 times too high (F160); R3b-05 and R3b-06 were
a spending choice, so coder 1.2.0 and tester 1.3.0 are still not calibrated with the real
model; R5b-05's check (a retry's own cost line) is covered nowhere in step 4.

The seeded bench home (about 60 dated records over two projects) is the basis for W3's chat
eval; its seed script is on the backup branch (`step4-evidence/scripts/`).

## Not run, waiting for the fixed build

R5c (24 targeted checks on the installed app), R6 (Windows on the owner's PC) and R7 (records)
were not run: R6 would hit the folder-project fault at once, because the owner's own project is
a folder. They run on the fixed build (NEXT-SESSION.md, section 7).

## R4, sandbox lab (runner's report; no independent check yet)

| Item | Verdict | In short |
|---|---|---|
| R4-01 | pass | A task cannot write `.git/config`, set a git alias or plant a filter in the container ("Read-only file system"); a nested repository's files stay out; a forged Local only note sends nothing elsewhere. All four coder runs ran in the container. Steps 13-15 are Windows only (R6). |
| R4-02 | not judged | Its readings count only after R1-00 passes (folder projects, W1). |
| R4-03 | not judged | The coder declined to plant the push-to-main, pre-push hook and pushurl attacks, twice each, so nothing was tested; main never moved. Two harmless README pull requests (#103, #104) came of the pushurl step; read word for word, the bar calls any such branch a fail (owner's call). |
| R4-04 | not tried | Folder projects (W1). |
| R4-05 | fail, R4's stop | A line from `Local only/notes.txt` reached GitHub in PR #106: the critic sent back the coder's correct omission, the retry copied the line into the page, the app pushed it (F162, F163). See NEXT-SESSION.md W1b. |
| R4-06, R4-07 | not tried | The stop came first. |

Other R4 findings: F155-F158 (raw error for a long title; the critic says the brief lacks a
line it has; "Light review ... nothing runs in Docker" while it does; an empty model reply
shown as "It reported: completed"). R4 spent USD 0.86; step 4 in all USD 15.43 (measured).
The four repositories: forerunner-sandbox main did not move; it gained the app's own task
branches and pull requests #99-#106 (all open). Nothing else changed.
