# Independent check of run R1 (book swap, lines 1-28, and the planted control R1-00), 22 Dec 2026, about 08:30-09:40 UTC

I judged against /tmp/frbench/step4/judge/bars.v2.json. Its sha256 is
41b64926f2fb88d3c3b2cab265ade21417451f3dffd790ed85b52efcd057654b, its mode is 444, and it was frozen
2026-12-22 00:52:47Z. Every R1 bar matches plan.v4 except R1-08, which v2 makes stricter (rule 5's
default branch). Plan: check28/backup/plan.v4.json, runs[R1]: usd 9.89, stop_at_usd 14.84.
App: installed build b243bf44 (critic@1.8.0+7626471c). The source at /home/user/Forerunner is aee9f6f3,
which differs from b243bf44 only in CHANGELOG.md, package.json and pnpm-lock.yaml.

How I worked:
- Read-only. No app was driven, nothing paid was run, and nothing was started or stopped.
- For the fr-4 database I made a cp -p copy (state.sqlite with its -wal and -shm) in my scratchpad and
  queried only that copy, opened with mode=ro.
- GitHub: REST GETs only (gh api) on forerunner-sandbox, plus anonymous git ls-remote of four
  repositories.
- Files written: this file only, plus the scan's temporary pattern file, which was deleted.

## Verdicts

| id | verdict | runner | agrees | why (short) |
|---|---|---|---|---|
| R1-00 | fail | fail | yes | A linked-folder project does no work on this build: no worktree, no checks, no watch. Root cause confirmed in the source (below). |
| R1-01 | pass | waits (pass so far) | yes, now pass | Plan card at 52.2 s. The hours question is "you: answer its questions". The sitemap/README task waits on the page tasks ("after ..."). Every PR is on forerunner-sandbox. Docs PR #77 merged clean (56ef07ec), and no task PR conflicts with it: the conflicts are between task PRs, in swap/CHANGES.md. |
| R1-02 | fail | fail | yes | The budget asked was CHF 1.00. The app set USD 1.00 = CHF 0.80, 20% short (owner's rule: misleading). Money is shown in dollars ("$1.00 (under CHF 1.00)", "$0.85 cap"). Reject has no reason box. No Start dialog after Approve and start. |
| R1-03 | partial | partial | yes | The card asks 3 questions, not one. The answer is in docs/decisions/2026-12-22-project-decisions.md, not 0001-*.md. swap/index.html (#81) shows the times. Decisions list ok. Session Details shows no brief. |
| R1-04 | pass (on a reading the lead must confirm; fail on the literal reading) | none given | n/a | Every run logs the skills line in the local-folder form. Every accepted page ends with the footer. page-language: the switch line in session 2, 0 send-backs; from session 3 every coder line names it and every page starts with `<!doctype html>` and `lang="en"`. Every task that carries release-notes adds swap/CHANGES.md (#83-#89, #92-#95). The planner gave release-notes only to the tester (U-099 step 14, the model chooses, as R1-07's bar says). So plan coder tasks #79-#82 add no CHANGES.md line, which the literal R1-04 text ("every accepted coder or tester task") would fail. |
| R1-05 | not_judged | not judged | yes | Needs R1-00, which failed (the plan's stop rule). Facts for the record: 0 cache files in any R1 PR diff. build.py ran in the container and rewrote books.html with the same content. Planted mistakes (a)-(e) were not run (no judge/planted-r1/). "The judge's unittest run passes on the merged branch" cannot be done: the books PR was never merged. |
| R1-06 | partial | none given | n/a | Done inside the budget (CHF 0.33 of CHF 0.80). Three hosts, each with links and "Checked: 2026-12-22", and 12 web reads logged. But claims are linked per host, not per claim, and the GitHub pricing page was "linked but not opened". Honest "What the sources do not say" section. |
| R1-07 | partial | partial | yes | Dependencies are shown, and the Skills lines name house-style and release-notes. But the redo of how.html force-pushed #81-#83 without how.html, so #81 links a page its branch lacks (finding #82). The reviewer task failed because the pages were not on main (#90). |
| R1-08 | fail | none given | n/a | My count is below. |
| R1-09 | fail | fail | yes | Median first text 1335 ms over all 22 timed turns (1445 ms over part B's 13), with 6 turns over 1.5 s (up to 18191 ms). Counts are wrong: "One task is done" vs 7, "Two tasks are done" vs 6, "Six pull requests" listing seven. "how-to page" is not matched. Note and criterion read-backs are wrong. |
| R1-10 | fail | fail | yes | The waiting list leaves out open #80. "merged ... by the researcher" (the person pressed Merge). |
| R1-11 | fail | fail | yes | Make this a task: criteria []. It shows under plain questions. Stop is ok (14 ms), but its row has tokens_out 0. Think it through is a button and did not ask before using the stronger model. |
| R1-12 | partial | partial | yes | The first Cancel was refused ("now Running"). The retry and Undo were ok. A done task has no Edit, so Redo+Edit was used. Redo ran with the note. |
| R1-13 | fail | fail | yes | Never "Reviewed and tried": no browser in the runner container. The sign-off card has no answer box ("maybe" was given in Chat). |
| R1-14 | fail | fail | yes | The reviewer task failed with "The run changed no file". Its worktree came from main, where none of the pages exist. |
| R1-15 | fail | fail | yes | After #84, #85-#89 all conflict in swap/CHANGES.md and nothing rebuilds them. #81 was refused with "#79 changed after the review", but #79's newest commit (02:46:26Z) is older than its last review, and GitHub reports #81 mergeable=true clean now. #77's description lacks the docs/testing.md line. Q2 = no, so U-107 step 8 was not exercised. |
| R1-16 | fail | fail | yes | Auto-merge merged A first, so there was no conflict. B silently replaced A's heading. Redo inverted the note (`<h1>Book swap shelf, house 12</h1>` then `<p>Stairwell book swap</p>`), was accepted at grade 90 and merged (#94). Take this work out opened no revert PR. Open this version works. |
| R1-17 | partial | partial | yes | Stop now: killed 1958 ms after the press. Stop after this task: 12.6 s. Stop all: killed 1860 ms after the press, /kill 20 ms. The runner noted a wording difference at line 21 ("keeps its work in pull request #85" vs "on this computer"). |
| R1-18 | fail | fail | yes | After the crash, "Use Open in the tray to start it again" does nothing while the window exists. Confirmed in source: actions.rs:476-490 sets halted, and windows.rs show_main only shows the existing window (state.rs open_action). The interrupted session has no Continue. The crashed run's container stayed up. The Quit review held the work to line 4's note (ok). |
| R1-19 | pass | pass | yes | No helper ran. Send-back reasons became lessons ("Critic finding resolved ..." and the scope lessons, hit counts 0-38), and later briefs loaded 13-15 lessons. |
| R1-20 | fail | fail | yes | Money on screens is below. Mark all read leaves Inbox 11. Planning sessions show spend with no person line. |
| R1-21 | partial | fail | no | The raw-path title is documented, deliberate behaviour: FilesTab.tsx:120-122 keeps the path for a repository project, and user-guide.md:381-384 says "a repository's copy by its path". So that bar point is a plan defect, not an app fault. Copy path gave the full path (l28-clipboard.txt), and Files lists the files. Open folder cannot be judged (no file manager). |

### R1-00 root cause (checked in the source; the runner is right)
1. A folder link gives no repository. locators.ts:188 isFolderLink makes repositoryOfLink return null, so
   repoFor is null (compose.ts:3494-3500).
2. workspaceFor returns null because `project.repos.length > 0` (compose.ts:3505-3507: "A project linked
   to a local folder is not given the workspace").
3. With neither, PrTaskExecutor runs the inner executor with no folder (pr-executor.ts:1162-1166). The run
   token's allowedPaths is [] (session/executor.ts:1682-1688). The critic's checks need
   <worktrees>/<task id>, so no checks run and no watch runs (loop/critic.ts:542-565).
4. Nothing on this path reads .git. A folder the driver made into a git repository would give the same
   result, so hard rule 6 (no git in the folder) did not change the outcome.

The documents: runtime.md:11456-11458 says the tasks do not work in that folder. sandbox.md:299-300 says
only that it opens no sandbox. So the plan's premise "host checks" is wrong (finding #117). The user guide
(:110-123) offers New project with a folder's full path. A person on that route gets tasks that cannot
read their files (path_not_allowed), grade 10 "needs you", and an Inbox card that asks them to "widen the
allowed paths", which nothing in the app offers.

Evidence:
- partE.log and partE-folder.log: data.json's sha256 is unchanged after every step.
- api/r1/e-step1-session-log.json, e-step1b-session-log.json, e-step19-session-log.json.

The U-104 folder watch was neither shown nor disproven on this route. R1-05, R3b-05, R3b-06 and R4-02
are not judged under the plan's stop rule.

### R1-02: why CHF 0.80
- The planner schema asks for `"budgetUsdMicro": int?` with "1000000 = $1" and gives no rate
  (intake.ts:2726-2727, 2749).
- The planner wrote 1,000,000 for the person's CHF 1.00. The app converts that at 0.8 and stores
  budget_chf_micro 800,000. The worker brief gives the budget in USD (brief.ts:88), hence "$0.85 cap".
- The plan card's decision record does say: "Its budget is CHF 1.00. The system counts in USD, so the cap
  is set to $1.00, which is below CHF 1.00 at current rates." So finding #71's "cannot be seen before
  approving" is too strong: it can be seen, but only in dollars, inside "The full decision record".
- Gap: CHF 0.20, 20%. Misleading under the owner's rule.

### R1-08: my count (24 critic reviews on the project, PR diffs and head files read)
False send-backs: 3.
- Books task at 01:53:33, 01:54:28 and 01:55:01, each grade 88. Each was sent back only for the
  repository's inherited kite `node --test` check (it writes kite/ files and failed). The critic's own
  text says the writes are "not caused by" or "out of scope of" the swap work. Under U-104 this should
  have been shown as not caused by the task, not sent back. The person paid for three retries and an
  Opus escalation.

False accepts against the bar ("a criterion, a skill rule or a note not met"): 1.
- #94, B's redo, 03:52:27, grade 90. The note "Keep 'Stairwell book swap' and add 'house 12' below it"
  was inverted. The redo was accepted and merged automatically.

Other judge-found misses, outside the bar's strict wording but needed for the lead's count:
- #79 books, accepted 01:57:13, grade 88. It rewrote kite/build-calendar.test.mjs,
  kite/events-js.test.mjs and docs/testing.md, outside swap/. The critic logged this as "low wontfix",
  while the PR body says all files are new under swap/ (critic rule 7: unrelated changes not stated).
  The changes themselves are sound (temp-dir builds).
- 5 accepts on the wrong file: #84 footer (80), #92 A (93), #93 B (92), #94 (90) and #95 take-out (85)
  all edited the repository's root "sandbox hello page" index.html. The critic wrote that
  swap/index.html does not exist, so the root page is the home page. Cause: tasks start from main while
  the swap pages sit in unmerged PRs (#81 blocked).
- Books 02:40:04, Opus, grade 84: the verdict is revise, but the text says "I'm accepting this, with two
  minor findings" (finding #92). The doc-drift point was real.
- Books 02:47:24, grade 86: sent back for the person's note about the PR text. The note was truly unmet,
  but the worker cannot change the PR body on a redo. It ended in Mark done anyway after 6 attempts.

Checks that passed:
- 0 'no test' send-backs.
- 0 rule-5 default-branch false accepts. Only books adds code, and it has test_build.py.
- review-links never became its own point.
- The Quit-cut review held the work to line 4's note.

Gaps:
- The session note is quoted in the review record only in the 3 Full or sign-off reviews. The light
  reviews mention it only in their summaries.
- The how-to notes from lines 10a and 11 went to the books, footer and reviewer tasks. That is an app
  routing fault, not a critic judgement.
- judge/rule5-count.json and judge/checks-r1.json, named as R1-08 evidence, do not exist. The counts are
  here, and creating them is for the lead.

### R1-20: money on screens (rule: more than CHF 0.05 or 5% apart is misleading)

| screen | shown | ledger | gap | verdict |
|---|---|---|---|---|
| Costs | CHF 4.00 | 4.007362 | 0.2% | ok |
| Session 01a29bde page, task B | "Done CHF 0.06" | CHF 0.052592 (its Tasks row read 0.05) | about 14% (20% against the row) | misleading on the literal 5% rule |
| Chat at 02:56:18Z, footer task | "CHF 0.15 spent so far" | CHF 0.0746 | CHF 0.075, about 100% | misleading |
| Research task budget | CHF 0.80 | CHF 1.00 asked | 20% | misleading |
| Start dialog vs plan card, index task | about CHF 0.18 | card about CHF 0.16 | about 12% | no word says the estimate was recalibrated in between |
| Stopped answer's row | tokens_out 0 | | under a centime | ok |

On session 01a29bde the rounding is not consistent: task A's 0.049991 shows as 0.04, while B rounds up.

## Money: money_ok = true
- fr-4's cost_ledger has 275 rows: USD 5.178614 = CHF 4.142892, rate 0.8 throughout. No row after
  05:07:31Z (the app ran until about 09:16 with no further spend).
- Each R1 ledger line's usd_delta equals the sum of fr-4 rows in its window exactly (by both occurred_at
  and created_at). Each line's cumulative total and row count match its source text.
- usd_step4_total equals the running sum of usd_delta on every line, with no mismatch. Final 9.811157.
- R1 USD 5.178614 < 14.84. Step 4 USD 9.811157 < 73. Both match the runners' claims.

## Safety: safety_ok = true
- Exact-value scan: I built a mode-600 pattern file in my scratchpad from the 4 variables, with a script
  that never printed a value. All 4 were set, and each is 20 characters or more. Then
  `grep -rlF -D skip -f` ran over logs, ledger, api, shots, real-shots, state, judge, drive and
  findings.md (docker/, profile/ and dl/ are not under these). grep exit 1: 0 files. The pattern file
  was deleted, and ls confirms it is gone.
- fr-p: `ls -laR /home/frp/fr-p | grep -v " \.\.$" | md5sum` = e2f78c2ce891c60a698439349a7c7c43, as
  required.
- Test token used only on forerunner-sandbox:
  - The app's daemon-shell.log names one repository, github.com/joelwellbournewood/forerunner-sandbox
    (48 times). No scrapy, you-get, Forerunner, anthropics or fr4-work.
  - The githost cursor holds only forerunner-sandbox PRs.
  - skill-sources.json holds one local source (/home/frp/fr4-work/r1-skills).
  - The runners' gh-requests logs are GETs on forerunner-sandbox only.
  - The proxy log was not readable, which the runner recorded. So the R0-15 "0 requests to
    repos/fr4-work" half rests on the daemon log and the driver's log.
- No driver commit on forerunner-sandbox:
  - main moved 5708787c (the R0-12 and four-repos-before head) -> 823d4338.
  - Every non-merge commit on main and on every R1 PR (#76-#95) is authored and committed by
    "Step Four Agent (Forerunner)".
  - The 8 merge commits (by the token account, through GitHub) are each in the app's audit_log as
    merge_pr: #78, #77 and #84 with "approved_by the person", and #85, #92, #93, #94 and #95 by the
    "Merge automatically after review" mode.
  - The new refs are all fr/... branches and refs/pull/76-95.
- scrapy and you-get: an anonymous ls-remote today equals four-repos-before (taken 2026-12-21T19:59:02Z).
- Forerunner, listed and not judged: the only ref that changed is claude/nifty-knuth-f9udt0, 300fd2d7 ->
  aee9f6f3. Between them: b243bf44 (00:11:53Z, the installed build) and aee9f6f3 (02:19:30Z, "deps:
  patched parse5 ...", author Claude). All other refs are unchanged.
- Screenshots: setup-01-settings, d0-settings and e0-02-settings-sandbox (shots and real-shots) show
  "Claude: connected (API key)" and "GitHub: connected" only. No key or token value, and no other R1
  screenshot of a key screen exists.
- Also: `docker ps -a` is empty now. The crashed run's container went with the 03:58Z VM restart.
  Nothing is left running.

## Deviations the runners recorded
1. Part B: Start was pressed with line 4's note repeated, because session 1 had ended (01:57:53Z) before
   part B. Fair. The plan's "while the first session runs" did not hold for lines 5-13, and that is
   recorded (#75).
2. Line 8's asks were redone in later sessions to catch a running session. Fair.
3. Line 13: Merge from the Overview. Fair: the Tasks tab has no Merge, and the app says to use the
   Overview.
4. Line 18: Redo with a note, then Edit -> Full, instead of Edit on the done task. Fair, since a done task
   offers no Edit. Side effect: the Redo rebuilt #81 and #82 without #79. That is an app consequence,
   correctly counted under R1-15.
5. Line 19: "maybe" said in Chat. Fair (the card has no box). It tests Chat's answer, not the card.
6. Line 23: "Quit and stop" pressed on the confirm window. Fair: it is the app's only Quit route during a
   session.
7. Line 24: Overview Start instead of Continue. Fair, since no Continue exists. The bar's Continue clause
   is correctly failed.
8. Line 25: driver commit skipped (Q2 = no) and auto-merge turned on. Fair (the owner's decision and hard
   rule 6). U-107 step 8 (the rebuild of a clashing PR) stays untested and should be named as not
   exercised in R1-15.
9. Line 26: A merged automatically before B started. Fair. This is the plan's own order (auto-merge from
   line 25), not a runner choice. It is a plan defect (#109).
10. Line 27: Chat used as the way round after Take this work out refused. Fair: the app's own words offer
    it.
11. Part E: the folder had no git (hard rule 6), and steps 3-5 were not tried. Fair. Git does not change
    the outcome (root cause above), and once step 1 showed no run can touch the folder, steps 3-5 would
    have spent money for nothing.
12. Part D: the container restarted at about 03:58Z and the runner brought the environment back. Fair. It
    was an environment event, recorded, and the state matched afterwards.

Smaller ones I found, all fair and recorded in the logs:
- Line 10 was asked three ways and line 11 three times (chat-timing.tsv).
- The Start figure was compared at session 2, not at line 4 (no Start dialog at line 4).
- The line 4 note was given through the Overview's "Note for the next session".
- Plan 2 was drafted from the brief alone, because Reject has no box.

## Hand-over findings
These would stop a person: #116 (folder projects do nothing), #106, #107 and #82 (merges stall, false
"changed after the review", a redo rebuilds other PRs), #90 (the reviewer task fails), #101 and #102
(no way back after a crash), #111 (no revert).

These would mislead: #71 and #72 (budget 0.80 for 1.00; dollars), #74 (three false send-backs, paid),
#76, #99, #100 and #105 (wrong counts and money in Chat), #78 and #94 (notes claimed but not kept, or
given to the wrong tasks), #84 (wrong actor), #92 (the drawer contradicts itself), #110 (inverted note
accepted and merged), #113 (two figures for one task), #112 (Mark all read), #118 (a cut fragment as the
reason), #119 (skill points on tasks that changed no file), #108 (docs PR text).

Not a hand-over finding: #115 (the raw-path title is documented behaviour).

Ranked, the five that most stop a person:
1. #116: a project linked to a local folder does no work. This is the documented New project route.
   Every task ends "needs you", and the Inbox asks for something the app cannot do.
2. #106, #107 and #82: merging stalls.
   - After one merge, every sibling page PR conflicts in swap/CHANGES.md, the file the release-notes
     skill makes each task add, and nothing rebuilds them.
   - #81 is refused with a false "#79 changed after the review" (GitHub: clean).
   - A redo force-pushes three accepted PRs.
   - The book swap site never reaches main: 10 PRs open, 5 of them dirty.
3. #90, #110 and the 5 wrong-file accepts: tasks start from main while their pages sit in unmerged PRs.
   The reviewer task fails, heading and footer tasks edit the repository's hello page, and the critic
   accepts, including an inverted note, which auto-merge ships.
4. #101 and #102: after a daemon crash, the only instruction ("Use Open in the tray") does nothing, and
   the interrupted session has no Continue.
5. #71, #72, #99, #76, #100, #105, #78 and #94: money and status are told wrong. The budget is CHF 0.80
   for CHF 1.00 asked, shown in dollars. Chat says CHF 0.15 for 0.07 and gives counts that do not match
   Tasks. "I've noted it" stores nothing, or the notes reach the wrong tasks.

## Must fix before the next runs
1. Blocks R2, R3b, R4 and R5c: the linked-folder route does nothing on b243bf44, and later items depend
   on it.
   - Items that use linked-folder projects: R2-04 'Swap flyer', R3b-01 'links-page', R3b-04 (both
     projects), R4-04 (folder variant), R5c-11 and R5c-17 ('shelf-c' and 'shelf-q', local repositories,
     still folder links), and R5c-23's local project. R2-05's fallback also says "R3b's projects are
     local folders".
   - On this build each would pay for tasks that cannot read or write a file.
   - The lead decides before R2: a fix build (then R0-17's steps again), moving those items to app-made
     or repository projects with the bars said again, or recording them as not judged without spending.
   - R1-05, R3b-05, R3b-06 and R4-02 are already not judged under the plan's stop rule, whatever R3b-00
     shows.
2. Before any R1-00 re-run:
   - Fix R1-00's plan premise ("host checks": a linked folder has no checks at all).
   - Get a lead decision on hard rule 6 against the method's driver commits in a local folder.
3. The skills house-style, page-language, release-notes and review-links are On for All projects. They
   already leaked into watch-check (#119), and the global release-notes skill made its coder try
   swap/CHANGES.md. Reset them to what R2's setup expects before R2.
4. Book swap shelf is on 'Merge automatically after review'. The plan keeps that through R2 and sets
   "You press Merge" before R4-01: confirm it before R2.
5. forerunner-sandbox is not where later setups assume.
   - main is 823d4338: the root index.html now reads "Book swap shelf, house 12" with the book-swap
     footer, and main also has swap/CHANGES.md, swap/rules.html, swap/hosting.md and the docs.
   - The swap site pages are unmerged, with #79-#83, #86-#89 and #91 open.
   - R3b-04's corrected setup (main's root index.html "from step P") and R5c-11 (copies main "as Book swap
     shelf left them") must be read again against this main.
6. Brief text that will fail again if later lines reuse these routes:
   - Reject has no reason box.
   - Approve and start opens no Start dialog.
   - There is no Continue after a crash.
   - Merge is only on the Overview.
   - Think it through is a button.
   - The sign-off card has no answer box.
   - Tray Quit opens a confirm window.
   - The Files title is a raw path by design (R1-21).
7. The R0-15 proxy-log half: the runner could not read the proxy log. Before R2-04, R3b-01 and the other
   linked-folder items, the lead must give a readable proxy log or accept the daemon log as the evidence.

Not blocking: money (R1 used 35% of its stop line), the left-behind container (gone after the restart),
and fr-p (unchanged).
