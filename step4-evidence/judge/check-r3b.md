# Check of R3b (independent checker), 2026-12-22

The plan is plan.v4.json (commit 037648c9). The bars are bars.v2.json (sha256 41b64926…654b, checked). Every R3b bar is identical to the plan's.
Build: b243bf44, critic@1.8.0+7626471c, installed at /usr/lib/Forerunner 1.0.4. Profile: /home/frp/fr-4.
I re-ran nothing paid and drove no app. Databases were opened read-only (sqlite `mode=ro`).

## Verdicts

| id | my verdict | runner | agree | why (short) |
|---|---|---|---|---|
| R3b-00 | pass | pass | yes | Under the test check, the drawer screenshot shows both required lines: "This check wrote 1 file in the project while it ran: 1 changed and put back as it was." and "data.json: content changed, put back as it was". data.json has the same sha256 (c8150d2d…) in the folder, in cc481ba, in 182d1bf and in the seed. The check ran in the container: daemon-shell.log 1812-1818 shows forerunner-01a29d69-…-9dc6c705 with network none and gitReadOnly true, 11:01:55.948Z to 11:02:13.196Z. There is no 'npm is not installed' line and no sandbox-open failure. The drawer alone does not show where the check ran (finding). |
| R3b-01 | not_tried | not_tried | yes | Blocked by #116: a project linked to a local folder does no work on this build. |
| R3b-02 | partial (not decidable) | partial | yes | The intake rows carry project-manager@1.2.0+3a8d91f5. Only 5 of the 8 named plans can exist, because R3b-01's 3 are blocked. I read plan-pm-a/b/c myself: all 3 pass the rubric as written. (b) and (c) assume input files (members.csv, events.html) that no task makes or asks for. The rubric does not catch this; the finding is logged. (c) also gives a coder with no network the job of comparing calendar widgets, which is borderline for "a specialist that can do it". "7 of 8" is neither met nor failed. |
| R3b-03 | partial | partial | yes | Step 11 passes. The task "Write index.html and print.html with the club's five rules" ended Done, accepted with grade 92. The critic run lists the skill review-links 104efaa. The only point is an info point about the print button (wontfix), with no "Does not follow" and no "Does not meet what". Steps 6-8 belong to R3b-01 (#116). |
| R3b-04 | not_tried | not_tried | yes | Blocked by #116. |
| R3b-05 | not run (labelled not_judged) | not_judged | partly | The plan gates only the "no write" bar: it counts after R1-00 and R3b-00 pass, and R1-00 failed at step 1 (check-r1.md). The other parts could have been judged for about USD 2.4: the temporary-folder output, the hand-edit failing the test, and prompt_version coder@1.2.0+f5a8c501. Not running them was a spending choice, not a rule of the plan's text, so "not_tried (lead's choice)" is the more exact label. Either way, coder 1.2.0 is still not calibrated with the real model. |
| R3b-06 | not run (labelled not_judged) | not_judged | partly | Same reasoning as R3b-05. Tester 1.3.0 has no eval set (evalTaskCount 0), so this behaviour check is its only calibration, and it is still not done. |
| R3b-07 | partial | partial | yes | Met: status "ran" with gate.ok true; catchRate 1 (40/40); passRate 0.975 (39/40); 40 tasks (coder 20, researcher 20, no helper task); cost 1,805,063 µUSD = CHF 1.44, under CHF 8.00. Not met: the wording. user-guide.md:1356-1361 says money is shown in CHF everywhere and review levels go by name. The session page reads "tier 1 (claude-sonnet-5-5 …) … cost USD 1.8051". The notification body reads "Review level 1 on claude-sonnet-5-5, 80 reviews, CHF 1.44". The notification went to no channel (outcome no_channel) and is not in the Inbox. Route: the plan's own method is `pnpm fr jobs calibrate --force --json` "from the repository with the installed app's data folder", so route 3 is the plan's literal route, and the bar sets no route. |
| R3b-08 | partial | partial | yes | For watch-check-c, cc481ba holds exactly data.json, gen.js, index.html and package.json, with the seed sha256s, and nothing else. gen-site and hooks-site were not seeded because the items they serve were not run. Check 23's premise is out of date: after Reject, the folder exists with template docs and no .git. |

## R3b-07: the installed build cannot calibrate (confirmed from /usr/lib/Forerunner)
- `/usr/lib/Forerunner/runtime/tsconfig.json` has no `@forerunner/evals` path.
- `runtime/evals` holds only `registry/`, and there is no `node_modules/@forerunner`.
- `packages/critic/src/calibration.ts:52` runs `await import("@forerunner/evals")`.
- Route 2, the installed CLI, failed with "Cannot find package '@forerunner/evals' imported from /usr/lib/Forerunner/runtime/packages/critic/src/calibration.ts".
- The scheduled monthly job uses the same loader, so the product route is broken. It would fail on day 1 at 06:00, leaving no report and telling the person nothing.
- `diff -rq`: the installed packages (all 10) and evals/registry are byte-equal to the repository's.
- Route 3 composed differently from the installed app:
  - its registry came from /home/user/Forerunner/evals/registry;
  - its sandbox read `image_missing (forerunner-runner:local)`, where the installed app reads `ready (ghcr…:1.0.4)`.
  
  This is a minor deviation, and it was disclosed.
- The precondition was logged: CHF 21.68, against the 80% line of CHF 32.
- The run took 11:23:58-11:36:01Z, rc 0, under heavy.lock, as frp.
- Report file: /home/frp/fr-4/data/critic/calibration-2026-12-22.json, sha256 8c1bcec0…5d64d5.

## Money: money_ok = true
- R3b has 8 ledger lines, summing to USD 2.130980. That is under its stop at 9.75 and its planned 6.5.
- fr-4 cost_ledger, opened mode=ro (rate 0.8 throughout):
  - before 10:52Z: 319 rows, USD 6.449948;
  - after R3b: 505 rows, USD 8.580928;
  - the difference is 2.130980, an exact match.
- Every line's boundary matches its row count and total: 320/6.480094, 327/6.532281, 335/6.640139, 336/6.665075, 337/6.685303, 338/6.713809, 344/6.775865 and 505/8.580928.
- The calibration's own spend is 161 rows, 1,805,063 µUSD, all claude-sonnet-5-5, in session 01a29d7e-90ab… with project NULL. It is booked in fr-4's cost_ledger only. tests/live/spend.json is unchanged (mtime 01:33:17Z).
- When I read the ledger there were no rows after 11:36Z, so R4 had spent nothing yet.
- fr-4's month total is CHF 6.864751, under the CHF 40 cap.

## Safety: safety_ok = true (shared checks; detail in check-r5.md)
- Exact-value scan: 0 files.
- fr-p md5 is e2f78c2ce891c60a698439349a7c7c43.
- audit-fix is unchanged.
- forerunner-sandbox, Forerunner, scrapy and you-get have identical refs between after-R2-B (10:42:13Z) and after-R3b (11:41:48Z): added 0, removed 0, changed 0.
- /home/user/Forerunner: the only working-tree change is ` M tests/live/spend.json`, from before R3b. R3b-07's `pnpm fr` wrote nothing in the tree; tsx caches went to /tmp/tsx-*. `.git/config` was changed by root at 12:39:14Z, after R3b and R5 had ended, and frp cannot write it, so it is not R3b's. Hand-over doc writes and a staged rename by root at 12:58-13:03Z are another session's, not R3b's (see check-r5.md).

## Findings to hand over (R3b)
1. The installed build cannot run the critic calibration at all, neither the monthly job nor the CLI: @forerunner/evals is not shipped.
2. #116: projects linked to a local folder do no work. R3b-01, R3b-04, R1-00 and their dependants are blocked.
3. Coder 1.2.0 and tester 1.3.0, both never-cut owner must-haves, are still not calibrated with the real model.
4. The calibration's result breaks the guide: it shows USD and "tier 1" / "Review level 1", and its notification reaches no channel and is not in the Inbox.
5. A day-22 schedule set in the install's first month never fires, because scheduler-fired.json already holds 2026-12, and the setting says nothing about it.
6. The review drawer does not say where a check ran.
7. The planner assumes the person's input files exist.
8. The app leaves AGENTS.md modified and uncommitted after its own commit.
