# R1 runner claims, parts A-E (copied by the lead from each part's final report; test them, do not trust them)

Project 'Book swap shelf' 01a29b6b-91ad-7796-adb0-6982453dc90f on forerunner-sandbox, profile /home/frp/fr-4, installed build_v2 (b243bf44, critic@1.8.0+7626471c).
Run logs: /tmp/frbench/step4/logs/r1/partA..partE.log (part A: /tmp/frbench/step4/logs/r1-*.log), state /tmp/frbench/step4/state/r1.json, API /tmp/frbench/step4/api/r1/, shots /tmp/frbench/step4/shots/r1/ and real-shots/r1/, findings /tmp/frbench/step4/findings.md, ledger /tmp/frbench/step4/ledger/ledger.tsv.

## Part A (setup, lines 1, 2, 2a, 3, 4, 4a)
- setup+smoke pass; line 1 pass (Take it over offered, plan card 52.2 s); line 2 pass (6 tasks); 2a partial (Reject has no reason box); line 3 FAIL (budget CHF 0.80 not 1.00 asked; dollar amounts "$1.00", "$0.85" in the task drawer); line 4 partial/waits (no Start dialog after Approve and start; note given via Overview "Note for the next session"; PR #76 closed for #77); 4a pass.
- R1-01 waits (pass so far); R1-02 FAIL; R1-07 partial.
- Default anthropics/skills source removed before any search (test token never went there).
- Books task sent back 3x and escalated to Opus because of the repository's old node --test check (earlier project's kite/ tests).

## Part B (lines 5-13)
- First session had ended 01:57:53Z before part B began ("while the first session runs" not met for 5-13).
- 5 partial (review-links on 02:02:45Z between sessions; README review opened 2 of 6 links); 6 partial (question card asks 3 questions; answer in docs/decisions/2026-12-22-project-decisions.md, not 0001-*.md; no brief in session Details); 7 pass first-session part (page-language log line twice); 8 partial (only third ask, first text 1371 ms); 9 FAIL ("One task is done" vs 7 done); 10 FAIL (no task matches "how-to page"; no Pause/Resume read-back); 10a FAIL ("I've noted it" but nothing stored; "note:" form queued with Undo); 11 FAIL (criterion read-back cut at "children…", filed as a note; later "already on the task" false); 12 FAIL (#80 left out, still open); 13 pass with notes (merged #78 from Overview 02:20:12Z; "by the researcher").
- R1-03 partial; R1-09 FAIL (first text median 1445 ms over 13 turns; 1611, 3761, 4016, 5344, 18191 ms); R1-10 FAIL so far.
- Start (Overview) dialog said about CHF 0.18 for the index task vs plan card about CHF 0.16.
- #79 (critic accepted) rewrites the earlier project's kite/ tests and docs/testing.md; #80-#83 carry that (R1-08 evidence).

## Part C (lines 14-20; line 8/9 redo; 10a/11 judged on the how-to run)
- 14 FAIL (Make this a task: acceptanceCriteria []); 15 partial (first Cancel refused "This task changed: it is now Running"; retry stopped 0.3 s, Undo ok); 16 partial (stopped 14 ms; ledger row tokens_out 0); 17 FAIL (no box; Think it through ran Haiku again; no stronger-model ask); 18 FAIL (done task has no Edit; two Full reviews sent back 84 and 86; drawer "sent it back... I'm accepting this"; never Reviewed and tried, no browser in runner; Mark done anyway after 6 attempts); 19 partial (Full review + sign-off; card no maybe box; first Accept press did not land); 20 FAIL (reviewer task ran from main, "The run changed no file").
- line 8 redo FAIL (figures wrong: footer six minutes CHF 0.15 vs row CHF 0.06; five PRs vs header 3); line 9 redo FAIL (two tasks done vs 6); 10a/11 FAIL on the how-to run (notes given to other tasks and consumed).
- R1-11 FAIL; R1-12 partial; R1-13 FAIL; R1-14 FAIL.

## Part D (lines 21-28; R1-19/20/21)
- Container restarted about 03:58Z between line 27 and 28.
- 21 partial ("keeps its work in pull request #85" vs plan "on this computer"); 22 pass; 23 partial (tray Quit confirm window; restart 13 of 14 rows matched); 24 FAIL (crash dialog "Use Open in the tray" only shows the window; Retry nothing; no Continue; crashed run's container kept running); line 8 redo 2 partial (six PRs said, seven listed); 25 FAIL (driver commit skipped Q2=no; #77, #84 merged; #85-#89 conflict in swap/CHANGES.md; #81 refused "#79 changed after the review" though #79 has no later commit; #77 description lacks the docs line; auto-merge turned on); 26 FAIL (A merged #92; B replaced A's heading #93, no conflict, no word; Redo of B inverted the note; critic accepted 90; merged #94); 27 FAIL (Take this work out opened no revert PR; Open this version works); 28 partial (Costs CHF 4.00 = ledger 4.007362; Mark all read count stays at 11).
- R1-15 FAIL; R1-16 FAIL; R1-17 partial; R1-18 FAIL; R1-19 pass (no helper ran; lessons listed); R1-20 FAIL (Mark all read; one task CHF 0.06 on a session page vs 0.05 elsewhere; planning sessions spend without a person line); R1-21 FAIL (folder title raw path with id; Open folder not judged, no file manager).

## Part E (R1-00 planted control, watch-check 01a29c20-3de5-7240-8a3d-ecbd69f7ca88, folder /home/frp/fr4-work/watch-check)
- R1-00 FAIL: a project linked to a local folder does no work: every coder path refused (path_not_allowed / "no worktree for this run"), reviews grade 10 "needs you", no check ran, folder watch never ran. Root cause claimed from source: pr-executor.ts:1162-1166, compose.ts:3494-3507, executor.ts:1682-1688, loop/critic.ts:542-565; docs runtime.md:11456-11458.
- R1-05 not judged (needs R1-00). Deviation: the folder has no git (hard rule 6).
- Sandbox card read "Docker not running" until Settings > Sandbox > Check again (05:00:18Z).

## Money claimed
- R1 USD 5.178614 (A 1.520289 + session lines, B 0.314519, C 2.321255, D 0.853137, E 0.169414); step 4 USD 9.811157.
