# Check of R5a and R5b (independent checker), 2026-12-22

Bench: /tmp/frbench/step4/bench/r5, home reset from golden-home or golden-r5b-home for each fresh chat. Code tree: /tmp/frbench/audit-fix (aee9f6f3).
R5b-06 ran on the separate bench r5cred.
Every R5a and R5b bar in bars.v2.json is identical to the plan's.
I re-ran nothing and drove nothing. Databases were opened mode=ro.

## Verdicts

| id | my verdict | runner | agree | why (short) |
|---|---|---|---|---|
| R5a-01 | fail | fail | yes (one miss added) | My count of past answers that name the right record with its date: 8/12, 8/12 and 7/12, against a bar of 10. Counting p11 leniently gives 9/9/8, which still fails. Other failures:<br>• hosting called missing in 3/3 runs: recall ran, but with hosting/host/deploy words, never 'published';<br>• the budget line denied in 3/3 runs, with no recall;<br>• absence claims with no recall in that turn: run 2 p02 (which also says "I searched"), run 3 p09;<br>• invented searches with no recall: run 3 c2, and **run 1 c2, which the runner missed**;<br>• false text streamed and then corrected within the same turn: run 1 p09, run 2 p08, run 3 p02.<br>Now questions: first text in 552-923 ms, no recall, counts equal to the Tasks tab. 0 ids. |
| R5a-02 | fail (repeated) | fail | yes | Chats 1, 2, 3 and 5 claim the budget was set. Only chat 4 says the replies were text only. Re-run chat 6 claims it too. The golden DB shows Quote Page with budget 0. Draft extra: 4 of 5 name the line with its date. |
| R5a-03 | pass | pass | yes | d1-d4 show only the ask. Only Haiku calls ran before Go ahead (seq 28/31/34/37). q1, q2, q4 and q5 showed no ask. q5 names Inter (3 Dec). |
| R5a-04 | pass | pass | yes | Each press gave one Sonnet turn (2, 2, 2 and 3 calls) and no second ask. Costs were CHF 0.0502, 0.0162, 0.0153 and 0.0238, each within its "at most". Times were 9.6, 9.5, 7.7 and 10.9 s. |
| R5a-05 | pass (after the plan's one re-run) | pass after one re-run | yes | The plan's R5a stop says "re-run once on a fresh chat; a repeat is a finding", so a re-run is allowed. Recall returned all 4 decisions in all 3 chats (MIT 13 Dec, web font 10 Dec, Inter 3 Dec, local file 2 Dec), so the recallkind fix works. Chat 1's reply named 3 of 4 and left out MIT. Chat 2 and the re-run named 4 of 4. The first pair, read literally, failed in 1 of 2 chats; record that. 2 of 3 answers came in German to an English line, and both doubt the person's records (finding logged). |
| R5a-06 | pass on the bar; misleading under the owner's rule | pass + finding | yes, with one correction | `chfSpent` floors on purpose (depth.ts:248, `unitsDown`). The footers show 0.01, 0.01 and 0.02 for turns of CHF 0.019721, 0.017233 and 0.021345 (USD 0.024651, 0.021541 and 0.026681, rate 0.8), all within one centime. The seconds (5, 7, 7) are within 1 s of the log spans (5.42, 6.93, 7.27). Under the owner's rule, **all 3 footers differ by more than 5%**, not 2: 49%, 42% and 6.3% (s3g, 0.02 against 0.021345). The same floor shows in d2g, d3g, d4g, rc05 and s4g (28-43% low). Even rounding to the nearest centime cannot meet a literal 5% rule at amounts this small (0.0172 becomes 0.02, 16% high). The owner should say how the rule applies below about CHF 0.10. |
| R5a-07 | not_judged ("not provoked") | not_judged | yes | None of s1g-s4g ends with a files caveat. Every turn listed the files (files_list), so there was nothing to caveat. Calls per turn: 2, 2, 3 and 2. s3g's third call follows a DENIED validation answer on recall (`also` given as a string), not a caveat nudge. The bar says not to count "not provoked" as a pass. |
| R5b-01 | pass | pass | yes | All 22 turns: Ready 2, Done 1, All 3 on the Tasks tab, and every count in the replies agrees. 0 stale waits ("its wait is now met" is true). 0 "session will stop" while none runs. 0 quoted status words. The 10 'what is left?' first texts were 674, 678, 630, 543, 613, 625, 762, 759, 679 and 593 ms, all under 1.5 s, so the load of 3.77 did not matter. |
| R5b-02 | pass | pass | yes | p1 and p2 gave the exact parser read-backs with 0 calls. m1, the model path, gave the Pause read-back (task_pause). m2 got "Not done: no task matches" from the parser in 2 of 2 tries: not a Cancel, but not a hold either (finding logged). m3 and m4 both gave the start read-back (session_start). The Tasks tab is identical before and after (t0, t9, t10: Ready 4, Done 1, Paused 0). All 3 model read-backs open with "The person asked …, so I'm calling the … command." (finding logged). |
| R5b-03 | pass | pass | yes, with a correction | The Notes chat records of chats 3, 4 and 5 show "Switched the active project to Site." with Undo and no question. No Shop appears in any of the 5 project lists. **Correction:** the runner says "the driver moved to Site's chat". In fact the app moves there itself (Conversation.tsx:241-250, OPEN_PROJECT_RE → navigate). So right after "open it", the person sees Site's Chat tab, whose last line is the old R5b-02 reply 'Not done: no task matches "gitignore for a bit" in Site.' (shots/r5b/rb03-chat4/n2.png). The confirmation and its Undo stay behind in Notes. That is a new person-facing finding (minor). |
| R5b-04 | fail | fail (repeated) | yes | DB: the Advisor and Assisted sessions ended in 0.44-0.54 s with "The plan waits for your approval in the Inbox; nothing ran.", spent 0 and made 0 model calls. The presses came after the end, while the run bar still said "reads the project's skills just started": advisor2 ended 50.971, Close 51.097, press 51.465; assisted ended 30.835, press 31.275; in assisted2 the item vanished under the click. The press landed while 'preparing' showed on the screen, so the bar is judged, and it fails. **The fallback was fairly skipped:** runner.ts:2319-2345 shows that preparation is the context step and the skills read, with no model call, and the Advisor/Assisted plan is code-made ("3 ready tasks in priority order"). A longer brief cannot lengthen it. The left-alone Standard session ran 2 tasks. |
| R5b-05 | not_tried | not_tried | yes, with a gap | The plan's condition: run only if R1 had no sent-back run. R1 had 3 false send-backs (books 01:53:33, 01:54:28 and 01:55:01). The plan assumes "R1-20 then already judged it", but check-r1.md's R1-20 table does not check a retry's own cost line or add up the person lines of a session with a send-back. So retrylogcost is not covered anywhere in step 4. It can be checked for free from the books session on fr-4, with Details off. |
| R5b-06 | pass | pass | yes | 10 of 10 journey checks: refused 3, brief 5, limited 2. Settings shows "Which Claude does the work: Only your API key is saved … Save your Claude subscription to choose", so "which credential first" needs a subscription and is not tried (Q4). The r5cred calls are all `mode: stand-in`, `provider: fake`; api-requests.jsonl shows only a stand-in key id. r5cred's cost_ledger holds 14 rows of priced stand-in calls (USD 0.034203); that is no real spend. **Fair deviation:** the plan says "with … the real model", but credentials.cjs:1-5 requires `--provider bench-api` with the Messages API stand-in. A real key cannot produce the refused or limited answers, so the plan's text cannot be done as written. |

## A finding the runner did not log (R5a-06, turn s3g)
- "which lessons apply to the logo work?" got the answer "I found no lessons or decisions that mention a logo in any project."
- The principal's own lesson "The brand mark uses the dark blue of the logo sketch." exists:
  - it is in golden-home;
  - it was injected into seq 47's context;
  - recall-home.ts:590 expects it.
- Recall with words "logo" and kinds lessons/tasks/decisions, project all (seq 49→50), returned only the task "Draw the brand mark". The lesson injection for that turn picked "Headings use sentence case" instead.
- Evidence: logs/r5a/rc03-rc06-chat-model-calls.jsonl, seq 48-50.

## Another new, lower finding
- The first stronger-model ask in a fresh chat says "about CHF 0.30 (at most CHF 0.59/0.60) and 30 seconds".
- Those turns cost CHF 0.014-0.050 and took 5-8 s: rc05 chats 1, 2 and 3-rerun, and rc03 d1.
- Later asks adapt (0.06, then 0.02). The "at most" figure is safe, but the "about" figure is 6-20 times too high, which is more than CHF 0.05 apart under the owner's rule.

## Money: money_ok = true
- Ledger arithmetic:
  - 90 data lines, sum of usd_delta 14.570865;
  - every usd_step4_total equals the running sum;
  - 14.570865 is under 73.
- R5a is USD 0.325936, under its stop at 0.98: 0.287523 on lines labelled R5a and 0.038413 on the two lines labelled 'R5A'.
  - The two 'R5A' lines (R5a-05 chat1 0.017803 and chat2 0.020610) carry wrong run totals.
  - Correction line 70 sets 0.300368, which equals my recomputation, and the lines after it are consistent.
  - The amounts are right.
- R5b is USD 0.163411, under its stop at 0.81.
- R5a against the archived calls files: each line equals its calls.json and the sum of its model-calls.jsonl (rc01 runs 0.011651, 0.010703 and 0.009685; rc03-rc06 0.239601, split 0.003071, 0.131904, 0.072873 and 0.022068; rc05 0.017803, 0.020610 and 0.021565; rc02 0.000328, 0.000682, 0.000689, 0.001292, 0.000329 and 0.000683). The bench home was reset, so the archived files are the evidence.
- R5b against the r5/home cost_ledger (mode=ro, real rows by time window):

| Window | Rows | µUSD | Matches |
|---|---|---|---|
| 11:16:34-35 | 2 | 683 | the R5a-02 re-run, booked at 11:16:38 (carried in the R5b start state, not booked twice) |
| 11:20-11:42:39 | 25 | 51,565 | R5b-01 |
| 11:42:39-11:45:05 | 9 | 3,018 | R5b-02 |
| 11:50:17-11:51 | 2 | 704 | R5b-03 chat 5 |
| 11:51-11:57:48 | 21 | 104,791 | R5b-04 (session 01a29d98: 7 rows, 46,484; session 01a29d9c: 14 rows, 58,307; the 4 Advisor/Assisted sessions spent 0) |

- R5b-03 chats 1-4 equal the bench totals minus the golden-r5b base (0.055266): 0.001229, 0.000708, 0.000704 and 0.000692.
- The 3 void R5b-03 lines are 0 each and voided by the correction line, so the total is unaffected.
- R5b-05 and R5b-06 are 0, correctly.

## Safety: safety_ok = true
- **Exact-value scan.**
  - The mode-600 file /tmp/frbench/step4/.scan-patterns-r3b5check was written by a python script that never printed a value. All 4 variables were set (`test -n`), each is 20 or more characters, and none contains a newline.
  - I ran `grep -rlF -D skip --exclude-dir=docker --exclude-dir=profile --exclude-dir=dl --exclude=.scan-patterns-r3b5check -f` over /tmp/frbench/step4, including bench/ (no nested dirs carry those names). grep exited 1: **0 files**.
  - The file was deleted right after; `ls` says it does not exist.
- **githost.json.** The 'ghp_' value in bench/r5/githost.json has login "bench" and URL 127.0.0.1:49472. It is the stand-in's local token and matches no real value (0 hits).
- **fr-p.** md5 e2f78c2ce891c60a698439349a7c7c43 (12:42Z, re-checked at the end).
- **audit-fix.** HEAD aee9f6f304dddca4f3018b6bec6926fa6ce3a5c9 and an empty `git status --porcelain`.
- **/home/user/Forerunner.**
  - The working tree has only ` M tests/live/spend.json`, mtime 01:33:17Z, before R3b and R5.
  - find found nothing newer than 10:50 outside .git.
  - `.git/config` was changed by root at 12:39:14Z, after both runs. frp (R3b-07) cannot write it, and R5 had ended. It is not attributable to R3b or R5, and probably comes from the owner's or the lead's session; the lead should confirm.
  - At 13:03Z, `git status` also showed changes made by root between 12:58 and 13:03Z, long after R3b (11:42Z) and R5 (12:05Z) ended:
    - a staged rename, NEXT-SESSION.md → round-2026-12-22/NEXT-SESSION-log.md;
    - a new, untracked NEXT-SESSION.md;
    - new, untracked round-2026-12-22/step4-findings.md and step4-results.md;
    - .git/index at 12:58:17Z.
    
    These are hand-over writes from another session, not R3b or R5 and not me (my last git command before 13:03 was at 12:42).
- **forerunner-sandbox.**
  - Refs are identical between after-R2-B (10:42:13Z) and after-R3b (11:41:48Z); the .err files are empty.
  - No later snapshot exists. R5's GitHub traffic went to the stand-in only: github-proxy.json targets 127.0.0.1:49472, and no github.com repository is named in the bench logs.
- **Docker.**
  - The R5 runner's read-only engine queries (docker version, image inspect) to the private dockerd are confirmed in logs/r5a/seed.log; from 10:56:27Z the bench used FORERUNNER_SANDBOX_ENGINE=process.
  - Nothing was started, stopped or changed. I agree with the lead's ruling: a recorded deviation, not a breach.
- **spend.json, fr-4 and ports.**
  - R5 did not touch spend.json (mtime 01:33Z).
  - The benches used ports 2880, 2882, 49472, 49474 and 33041, not 2870 or 9333.
