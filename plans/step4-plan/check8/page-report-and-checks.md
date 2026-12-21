## Page stage report (fix8_page)

The generator now builds the page from the current plan and owner files. All checks pass: every assertion in the generator and all 654 self-checks. Most findings are fixed in gen_page.py. The rest of the remaining problems are in the owner files and the plan, which this stage does not edit. They are listed at the end.

**Files**
- Edit script: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check8/fix8_page.py. It reads check8/backup/gen_page.py, makes 34 edits, and writes the live gen_page.py. Two runs from the backup give the same file (sha256 b3ee13cac65db8f9…).
- Generator (live): /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/gen_page.py
- Page: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-test-plan.html
- Self-check: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check8/page_selfcheck.py
- Nothing else was touched. I rendered the page offline in headless Chrome (Google Fonts links removed, all network blocked) at 1280 px and 390 px to look at it. Those probe files are deleted.

**Generator output line**
`wrote /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-test-plan.html: 226118 bytes, 132 items, 170 coverage rows, 132 plain lines, 4 fixes; planned 40.72 = run segments, bar ends at 62.22; text swaps {'critic version 1.7.0': 0, 'project-manager version 1.2.0': 0, 'a connector (MCP server)': 0}`

**Self-check result**
`page self-check passed: 654 checks`. As a test of the self-check itself, it fails on the old page (segments did not match the headline), on a page with one changed segment value, and on a page with "Money stops (never cut)" put back in a hover text.

**Changes (all in gen_page.py)**
- **page[0], top money bar:**
  - Run segments: each run's `items_planned_usd` (which included its only-if-needed checks) -> each run's non-optional, non-conditional checks. They now sum to 40.72.
  - Allowances: retry + conditional = 6.50, whose hover now gives the split: USD 5.00 retries, USD 1.00 only if needed, USD 0.50 only with your yes.
  - Reserve 15. The bar ends at 62.22.
  - The second header figure now uses the same total.
  - Legend: "planned runs (USD 40.72)", "allowances for retries and checks needed only if something fails, and for checks that run only with your yes (USD 6.50)", reserve.
  - Deviation: I added "and for checks that run only with your yes" to the label you gave. The plan stage moved R5c-15, R6-W05 and R6-W14 (USD 0.50) into `conditional_usd`, so the label alone would have been untrue.
- **page[1], runs chart and run headers:**
  - Figure: `r.usd` (which included retries) -> the run's planned checks, the same figure as the money bar. Example: R1 9.89 -> 7.89.
  - A small second line per run gives "+ USD x for retries · + USD x only if needed · + USD x only with your yes · + USD x optional", in both the chart and the header.
  - The chart heading now says the line is the "likely range of the whole run, retries included". Rows are 46 px high to make room.
  - Run headers read, for example, "USD 7.89 planned · 6.25 h · 22 checks, 10 must-run" with the extras line under it.
- **page[12], hover texts:** they now use the plain-runs.json names ("Money stops", "Windows on your PC", …). There is no plan fallback: the generator stops if a run has no plain name.
- **page[5] to page[8], coverage statuses:**
  - All six now render:
    - Tested
    - Tested, method still a draft
    - Planned, cut first if money runs short
    - Optional, only if money allows
    - Only with your yes (question N)
    - Not in step 4
  - N is the number of the question in the numbered list under "What I need from you". The page shows both that number and a topic heading; I used the number and put the topic in the hover. Each question now has an anchor `id="q-N"`, and the chip links to it.
  - The legend shows all six. The area bars show all six in their own colours.
  - "N of M" counts only tested plus tested (draft method). Example: Skills 3 of 5, Merging and GitHub 7 of 14, Windows specifics 11 of 13.
  - One new colour token, `--vio`, is defined in the light block and in both dark blocks. Chips may now wrap instead of overflowing the cell.
- **page[5] to page[8], item tags in the runs section:**
  - "only with your yes (question N)" for items marked "only if Qn is yes" (R5c-15, R6-W05, R6-W14, R6-W17, R6-22, R6-W21).
  - "only if needed" only for the other conditional items (R3b-08, R5b-05, R5c-12).
  - "optional" as before.
  - Two tags you did not list:
    - "one step only with your yes (question 2)" for items that have `needs_question_for` (R0-12, R1-04, R1-15, R5c-18).
    - "cut first if money runs short" for non-optional items that have a plan `cut_rank`. Finding page[5] proposed this tag.
- **page[2], new section "If money or time runs short" (id short):**
  - Placed after the never-cut section. It lists plain-cut-order.json in rank order, each step with "about USD x", the sum of `cost_usd` for its items.
  - Where a step's cost is outside the planned total it says so: "optional, not in the planned total", or "of which USD 0.10 is optional".
  - The intro says must-run checks are never dropped, that a no to the time question (question 7) drops these, and that dropping all of them saves about USD 4.00 of the USD 40.72 planned.
  - The Time question's default now links its 'If money or time runs short' to this section.
- **page[4], money rule:** "Optional checks add about USD 3.45 if money allows." -> "Optional checks add about USD 3.35 if money allows, plus about USD 1.35 for the checks that run only with your yes (Settings switched to the Claude subscription, then one task runs; two people with their own app and GitHub account share one repository; voice on your PC installs and works)."
- **page[17], never-cut section:** "Checks that always run" -> "Checks that are never cut". Added: "Two of them run only if an earlier run did not already show the result or find a simpler way; they are tagged 'only if needed', and USD 0.70 of that figure is for them." The count and the amount are computed.
- **page[16]:**
  - The stamp loses "· built from plan.v4.json".
  - `E()` now replaces the three exact phrases (critic version 1.7.0, project-manager version 1.2.0, a connector (MCP server)) in every rendered string. It found 0 matches, because the owner stage had already removed them; the replacement stays as a guard.
- **page[3], header hours:** "42.75 h of session time, plus about 14.5 h for the fixes first" -> "57.25 h · of session time: 42.75 h of runs plus 14.5 h of fixes first", taken from `totals.hours`, `hours_runs` and `hours_fixes`.
- **page[13]:** a question's list uses two columns only when it has more than 4 entries. Q1's two "If yes:" lines are now a single column.
- **Runs intro:** one sentence added: a run's figure is its planned checks, and retries, only-if-needed checks, checks that need your yes and optional checks are listed after it.

**Assertions added**
- **In gen_page.py** (the script stops if any fails):
  1. Hours: `hours_runs + hours_fixes == hours` (42.75 + 14.5 = 57.25), and the hours of the plain fixes add up to `hours_fixes`.
  2. `len(draft_items) ==` the number of items with draft status (53).
  3. Every "only if Qn is yes" names a question on the page, and no other conditional names a Qn.
  4. Every `needs_question_for` key is a known question.
  5. For each run:
     - every item id exists;
     - planned + only if needed + non-optional "yes" == `items_planned_usd`;
     - `items_planned_usd` + retry == `usd`;
     - it has a plain name.
  6. Plan totals:
     - the runs' planned figures sum to `totals.planned_usd` (40.72);
     - only if needed + non-optional "yes" == `conditional_usd` (1.00 + 0.50);
     - retries == `retry_allowance_usd` (5.00);
     - optional == `optional_usd` (3.35);
     - optional with a yes == `optional_conditional_usd` (1.35);
     - planned + allowances + reserve == `planned_plus_reserve_usd` (62.22).
  7. In `money_svg`: the segments drawn add up to planned, and the bar ends at `planned_plus_reserve_usd`.
  8. In `runs_svg`: the chart's planned figures add up to planned.
  9. Cut order: ranks run 1..n, every item exists, and none of them is never-cut.
  10. Coverage:
      - every status is one of the six;
      - every "only with your yes" row has a known question, and no other row has one;
      - `coverage.counts` match the rows.
  11. The Time question's default contains 'If money or time runs short' exactly once.
  12. Never-cut items are planned or only-if-needed: none is optional and none needs a yes.
  13. The optional items that need a yes add up to `optional_conditional_usd`.
- **In fix8_page.py:**
  - the backup's sha256 is the expected one;
  - each of the 34 old texts occurs exactly once;
  - afterwards these are absent: `r.get("usd", 0)`, "tested only if money allows", "built from", "st-m", "Checks that always run".
- **page_selfcheck.py** checks:
  - headline planned == sum of the segment hovers == `totals.planned_usd`, and allowances == retry + conditional;
  - bar end == header total == `planned_plus_reserve_usd`;
  - hours figure, and the 47 must-run and 53 draft counts;
  - for each run: chart value == header == hover == its non-optional, non-conditional sum, and the chart values sum to planned;
  - retries shown on their own;
  - every hover uses its plain run name and has no code in brackets and no "the owner's";
  - each of the six statuses renders on exactly its rows, plus its legend entry;
  - each yes chip's N leads to the right question topic;
  - per area: "N of M" and one bar segment per status;
  - per item: the yes, needed, optional and one-step tags, and its plain title;
  - the cut section, its link from the Time question, its order, words and amounts;
  - never-cut heading and sentence;
  - the money rule's 3.35 and 1.35, with all three titles;
  - none of these words appear: "S-CHAT", "S-BENCH-GH", "the owner's PC", "(never cut)", "built from", "plan.v4.json", "critic version 1.7.0", "project-manager version 1.2.0", "MCP server", "Only if money allows", "FORERUNNER_HOME", "about 57 hours", "43 hours".

**Not done, or for another stage**
1. **Owner coverage wording** (owner/coverage.json, not my file): two rows are marked "Planned, cut first if money runs short" but their how still starts "If money allows, …". They are "Lowering the cap while a task runs…" and "An extension added from a web address…".
2. **Plan:** R1-14 and R1-16 have no `cut_rank`, but plain-cut-order puts them at rank 9. The page lists them in the cut section, but their item tags come from the plan's `cut_rank`, so they get no "cut first" tag and their coverage rows stay "Tested".
3. **Rank 9 names "stopping a chat answer midway"**, which has no item of its own. Its cost (USD 0.65) covers R1-14 and R1-16 only.
4. **R2's planned figure (4.35) and R5b's (0.19)** are below the low end of their likely ranges (5–10 and 0.3–0.8). The ranges cover the whole run with retries, and the chart heading says so, but the bar and the line do not overlap on those two rows.
5. **coverage.json notes are not shown on the page.** notes[1] names questions by heading, while the page uses numbers with the topic in the hover. The two agree, but the note is not visible.
6. **gen_v4_md.py** still has the hardcoded "Optional and conditional (R6-22, only if Q3 yes)" label and does not show `needs_question_for` (reported by the plan stage). Not my file, untouched.


=====
===== planCheck ok=False n=13
NOT FIXED: ["Plan finding 11 (R6-W21 / R7-03 voice undo) is only partly fixed. The reason was corrected, but the new 'record before the install' is taken inside R6-W21, after R6-W01's install over the owner's build and after R6-W13's uninstall (which removes <install>\\dependencies). It therefore cannot show whether the folder existed before step 4, which R7-03 step 6 and its bar depend on. Details are in the first problem above. The other earlier plan findings (0-10, 12-18) are fixed in the live text; I rechecked all totals and per-run figures and they match."]
[0] should_fix | plan.v4.json items[R6-W13].method, items[R6-W21].method, items[R7-03].method step 6 and bar, questions[Q9], items[R6-W20].method; owner/plain-questions.json Q9
  P: The voice fix (earlier finding 11) depends on a record that cannot show what existed before step 4. Nothing in the plan accounts for R6-W13's uninstall, and the plan itself says an uninstall deletes <install>\dependencies. If the owner's voice download is in the test install's folder, as R6-W21 says it may be, R6-W13 deletes it with no record and no warning. R7-03's promise that a pre-existing folder stays cannot then hold. Q9 also never asks about the W-13 uninstall/reinstall cycle (or the DevTools port), although R6-W20 asks about both.
  E: R6-W13 method: "(3) Settings -> Apps -> Forerunner -> Uninstall. Check that C:\Program Files\Forerunner is gone". R7-03 step 6: "only a real uninstall removes <install>\dependencies (U-067, UPDATE-LOG.md:3722-3723)". docs/setup-guide.md:421-423 says the uninstall removes "the install folder, including its `dependencies` folder (... voice with its models, often several gigabytes)". R6-W21: "Before the install, record whether the test install's dependencies\voice folder already exists ... so the owner's own voice download may already be there. R7-03 step 6 uses this record." R7-03 step 6: "if R6-W21's record says the test install's dependencies\voice folder did not exist before step 4, remove it ...; if it existed (the owner's own voice download), leave it". R7-03 bar: "one that was there before step 4 stays". In runs[R6].item_ids, R6-W13 is 12th and R6-W21 is 25th (last). R6-W20 lists "the DevTools port on the test install" and "the W-13 reinstall cycle"; neither appears in Q9 or in plain Q9's list.
  F: Take the dependencies\voice listing in R6-W01's set-up, before the test MSI is installed and beside the %APPDATA% backup, and have R6-W21 and R7-03 step 6 read that record. Say in R6-W13 and R6-W20 that W-13's uninstall removes <install>\dependencies, including any voice download. Either keep a copy of the folder, skip the uninstall when the folder exists, or ask the owner first. Add the W-13 uninstall/reinstall cycle and the DevTools port to Q9 and plain Q9.

[1] should_fix | plan.v4.json items[R4-01].method, runs[R4].setup, items[R4-02].method (Q2-yes route), items[R5c-16].method and bar, items[R5c-18].method (U-028)
  P: Earlier finding 4 was fixed for R4-03 only. The plan now says that on fr-4b no project holds forerunner-sandbox, and R2-05 moves R4 and R5c to fr-4b. Yet these items still need 'Book swap shelf' and either allow fr-4b or say nothing about it. R4-01 is never-cut. On fr-4b, R5c-16's 'New project with the forerunner-sandbox link' would not be refused: it would make a new project on forerunner-sandbox with the test token, and its bar could not pass.
  E: R2-05: "If the raise cannot be confirmed, the later runs (R3b, R4, R5c) move to a fresh profile /home/frp/fr-4b." R4-03 and R5c-19: "the fresh profile of R2-05's fallback has no project that holds forerunner-sandbox". R4-01 (never_cut true): "Step 10's task runs in the Book swap shelf project (forerunner-sandbox) so step 12's pull request can be read." R4 setup: "the Book swap shelf project for U-114 step 10". R4-02: "With Q2 yes ... the tasks run in R1's 'Book swap shelf' project". R5c-16: "(profile /home/frp/fr-4, or fr-4b after R2-05's fallback). Home -> 'New project' with the forerunner-sandbox link again; read the refusal". Its bar: "'Switched the active project to Book swap shelf.'" R5c-18: "(profile /home/frp/fr-4, or fr-4b after R2-05's fallback) ... U-028 ... the conflicting own commit on a task branch".
  F: Make R4-01 step 10, R4-02's Q2-yes route, R5c-16 and R5c-18's U-028 part fr-4 only, as R4-03 and R5c-19 are, and say what happens on fr-4b (recorded as not tried, or R4-01 step 10 on fr-4). In R5c-16, say that on fr-4b the step is not tried, because it would create a project on forerunner-sandbox.

[2] should_fix | plan.v4.json items[R1-14].cut_rank, items[R1-16].cut_rank vs totals.cut_order rank 9 and owner/plain-cut-order.json rank 9; owner/coverage.json rows for R1-14 and R1-16, counts and by_area
  P: The cut order puts R1-14 (all of it is line 20) and R1-16 (all of it is lines 26-27) at rank 9, but both items have cut_rank null. The owner coverage status rule (c) works from cut ranks, so three features the cut order drops at rank 9 are shown as 'tested'.
  E: totals.cut_order rank 9: "items": "R1 lines 16, 20, 26-27". plain-cut-order rank 9: "items": ["R1-14", "R1-16"]. R1-14 method ends "Line 20."; R1-16 method ends "Lines 26-27."; both have cut_rank null. Coverage rows: 'The reviewer specialist reads and reports but writes no file | tested (draft method) | [R1-14]', 'A conflict on the same lines: rebuild and Redo | tested | [R1-16]', 'Take this work out, and Open this version | tested | [R1-16]'. With cut_rank 9 on both items, the counts become tested 85 (not 87), tested (draft method) 33 (not 34), planned-cut-first 8 (not 5).
  F: Set cut_rank 9 on R1-14 and R1-16, then regenerate the coverage statuses, counts and by_area. Otherwise, state that rank 9 cuts R1 lines rather than items and drop the item ids from plain-cut-order rank 9.

[3] should_fix | plan.v4.json items[R5c-15] method vs bar and cost_basis; owner/coverage.json row 'Switch a skill On or Off; the skills listed on the plan card' and notes[1]
  P: R5c-15's method runs only U-099 steps 8-11 and says the other steps ran in R1. Its bar, however, judges the plan card's Skills lines after a restart (steps 13-18) and switching a skill Off (steps 5-7). Those steps are not in its method, and R1-04 only switches skills On. Switching Off and the restart check are therefore planned nowhere. Coverage also contradicts itself: notes[1] and one row say switching On needs Q13, while another row tests switching On in R1-04 with no question. The cost basis also does not match the cost.
  E: R5c-15 method: "Steps 8-11 only (an 'Invoices' project, Find skills from anthropics/skills, pdf); the other steps ran in R1." Source steps: "steps 5-7: On and Off ...; steps 13-18 and 20-21: notes-style on the plan card in Phase 1, quit and reopen". R5c-15 bar: "The card's 'Skills:' lines survive a restart. Off stops new runs from listing the skill." R1-04: "Mid-session switch them On in Extensions -> Skills." (R1 has no Off step.) Coverage notes[1]: "switching a skill On or Off and fetching a skill ('Anthropic's public skills')". Row 'A skill switched on after the plan is used from the next session | tested (draft method) | [R1-04]'. R5c-15 cost_basis: "USD 2-3 (about 8 tasks; J3 measured USD 0.41 for its part)", but cost_usd is 0.3.
  F: Either add Off and the plan-card restart check to an item that always runs (for example R1-04 after line 23), or cut R5c-15's bar down to steps 8-11. Make the coverage row and notes[1] match whichever you choose. Rewrite R5c-15's cost_basis for its two tasks.

[4] should_fix | plan.v4.json questions[Q3], questions[Q4]
  P: Two items conditional on an owner question are not named by that question. Q8 was changed to name R6-W21, but Q3 does not name R6-22 and Q4 does not name R6-W17.
  E: R6-22 conditional "only if Q3 is yes"; Q3 text: "Working together with another person (S4-67, X-10) has never been seen on the real model." / "About USD 1.2 if yes." (R6-22 is never named). R6-W17 conditional "only if Q4 is yes"; Q4 text: "The subscription path (S4-05, S4-07, X-11, U-078, W-17) was last checked on 20 Oct." (W-17 is the source; R6-W17 is never named).
  F: Q3 why: 'With a yes, R6-22 runs it (about USD 1.2).' Q4 why: 'With a yes, R6-W17 runs it.'

[5] should_fix | plan.v4.json runs[R6].plain, runs[R5c].plain; owner/plain-runs.json plain.R5c
  P: After fix8 made R6-W05, R6-W14 and R5c-15 conditional on Q2 and Q13 (both default No), the run summaries still list them as things the run does, with no condition.
  E: runs[R6].plain: "... odd folder names, long paths, ... and file names Windows cannot hold." R6-W05 and R6-W14 have conditional "only if Q2 is yes"; Q2 default: "No: the runner commits nothing to forerunner-sandbox". runs[R5c].plain: "... very long replies, skills from anthropics/skills, and a few smaller screens". plain-runs R5c: "... very long replies, Find skills, and a few smaller screens and settings." R5c-15 has conditional "only if Q13 is yes"; Q13 default "No."
  F: Add the conditions, for example 'long paths and file names Windows cannot hold (only with your yes to set-up files)' and 'Find skills from Anthropic's skills (only with your yes)', or drop them from the summaries.

[6] nit | plan.v4.json runs[R6].stops[1]
  P: The drop order for optional Windows items leaves out R6-W17, which is optional and in R6.
  E: stops[1]: "drop R6-22 first, then R6-W11, then R6-W21." R6 optional items: R6-W11, R6-W17 (optional true, cut_rank 7), R6-22, R6-W21. R6 optional_usd 1.85 = 0.5 + 0.1 + 1.2 + 0.05.
  F: Place R6-W17 in the order, for example after R6-W21, or say it follows cut rank 7.

[7] nit | plan.v4.json runs[R0].stop_at_usd
  P: R0's stop figure does not follow the 1.5x formula with the rounding the other runs use, and it leaves no headroom over R0's own planned figure.
  E: R0 usd 0.01; 1.5 x 0.01 = 0.015; stop_at_usd is 0.01. The other runs round half up: R1 14.835 -> 14.84, R4 7.875 -> 7.88, R5a 0.975 -> 0.98. By the same rounding R0 is 0.02.
  F: Set runs[R0].stop_at_usd to 0.02.

[8] nit | owner/items-2.json R0-09.title, owner/items-0.json R0-16.title
  P: Two owner titles are longer than the 12-word title limit that the owner-line generators enforce.
  E: owner/_gen_items0.py:196 and owner/_gen_items2.py:148 both have ("title", title, 12). R0-09 title "Free checks: AppImage, update, chat with no key, joining projects, agent's name, extension catalog, Find skills" is 16 words. R0-16 title "At 80%, new tasks wait (or the app's words say truly what happens)" is 13 words.
  F: Shorten both to 12 words or fewer, for example 'Free checks: AppImage, update, no-key chat, joining, name, extensions, Find skills' and 'At 80%, new tasks wait, or the words tell the truth'.

[9] nit | plan.v4.json coverage.features[S4-66].category
  P: S4-66 is still categorised 'firm', but its only firm item now runs only with the owner's yes. Every unconditional item behind it is a draft.
  E: S4-66 category "firm", firm_or_draft "mixed". Items: R4-03, R4-04, R5c-07 and R5c-19 are all status draft and unconditional; R6-W05 is draft with "only if Q2 is yes"; R6-W14 is the one firm item, with conditional "only if Q2 is yes" (Q2 default No).
  F: Recategorise S4-66 as 'draft only', or change the category rule to ignore items that need an owner's yes, as the owner status rule (b) does.

[10] nit | plan.v4.json items[R6-W05].method, items[R6-W14].method, items[R0-12].method, items[R7-03].method step 5
  P: The plan gives three different times for undoing the Q2 set-up files of R6-W05 and R6-W14, and R6-W14 gives two in the same method.
  E: R6-W05: "undo it by a reverting commit right after the check". R6-W14: "is undone right after by a reverting commit" and, in the same method, "(a GitHub write in step 4; undo it at the end)". R0-12: "Each file on main is undone in R7-03 by a reverting commit". R7-03 step 5: "undo each setup commit of R0-12, R1 line 25 (docs/runbook.md), R6-W05 and R6-W14 on main".
  F: Pick one time (right after each Windows check, since CON.txt blocks Windows copies). In R7-03, check that those reverts were made rather than make them again.

[11] nit | owner/coverage.json notes[2]; owner coverage row 'Links inside a repository or a linked folder never write outside it'
  P: notes[2] is owner-facing text that lists internal item codes, and it is not marked 'for the plan's author' as notes[3] is. The links row's feature title still promises the repository case, which is not tested.
  E: notes[2]: "Logistics items that test no feature a person uses are not linked: R0-02, R0-03, R0-04, R0-05, R0-10, R0-11, R0-12, R3b-08, R6-W20, R7-01, R7-02, R7-03, R7-05." notes[3] begins "Plan gaps found while mapping (for the plan's author, not the owner)". Row feature: "Links inside a repository or a linked folder never write outside it" with status 'tested (draft method)', while its how says "Links committed to a repository stay with the automated tests". The plan's U-113 source was retitled "Links in a linked project folder never write outside".
  F: Mark notes[2] as for the plan's author, or describe those checks in words. Retitle the row 'Links in a linked folder never write outside it'.

[12] nit | plan.v4.json coverage.sources[U-104].step4_items
  P: The U-104 source row leaves out R3b-00, although R3b-00 names U-104 as a source and the U-104 step table places steps 1-2 on R3b-00.
  E: sources[U-104].step4_items: ["R1-00", "R1-02", "R1-08", "R1-16", "R1-18", "R3b-01", "R6-19"]. Items whose from includes U-104 add R3b-00. u_steps.U104 steps 1 and 2: "R1-00 ..., R6-19 step 0; R3b-00 (Linux, container route)".
  F: Add R3b-00 to sources[U-104].step4_items.

===== pageCheck ok=False n=17
NOT FIXED: ["Finding 8 (skills, Find skills and the Anthropic skills question), part (c): R5c's summary still lists 'Find skills' with no condition ('... helpers, very long replies, Find skills, and a few smaller screens and settings.'). R5c's only Find skills check runs only with a yes to question 10, whose default is No.", "Finding 5 (one meaning for 'Only if money allows'), partly: the statuses are now separate, but two 'Planned, cut first if money runs short' rows still start their How with 'If money allows, ...', the optional wording.", "All other earlier page findings (0-4, 6, 7, 9-21) are fixed. Bar segments 40.72; bar ends at 62.22; USD 73 line at x=746.4; runs chart and headers 40.72 with retries 5.00 shown apart; hours 57.25 = 42.75 + 14.5; optional 3.35 + 1.35; 47 must-run checks totalling 22.71 (0.70 only if needed); 53 draft in both the page and draft_items; plain hover names; Windows question yes/no; rename, extension and Find skills steps are in R0's free checks; the session-review pass line is restored; the 80% title, the runbook wording and the review-only question are reworded."]
[0] must_fix | Money bar hover (allowances), the money rule, the R5c and R6 run headers and the runs chart
  P: One category, 'checks that run only with your yes', has three different totals on the page. R6's 'optional' figure also leaves out three of its four checks tagged 'optional'. The owner cannot tell what his yes answers cost or whether they are inside the USD 62.22.
  E: Bar hover: 'USD 0.50 for checks that run only with your yes'. Money rule: 'plus about USD 1.35 for the checks that run only with your yes (Settings switched to the Claude subscription...; two people...; voice...)'. Runs chart: R5c '+ USD 0.30 only with your yes' and R6 '+ USD 1.55 only with your yes', so 0.30 + 1.55 = 1.85. R6 header: '+ USD 0.50 optional', but R6's checks tagged 'optional' are Podman 0.50 + subscription 0.10 + two people 1.20 + voice 0.05 = 1.85. In plan.v4.json, conditional yes items are USD 0.50 (R5c-15, R6-W05, R6-W14) and optional_conditional_usd is 1.35.
  F: Name the two groups apart everywhere. For example: 'yes-checks counted in the plan (USD 0.50: Anthropic's skills, long paths, reserved names)' and 'extra yes-checks not in the USD 62.22 (USD 1.35: subscription, two people, voice)'. Show 1.85 as their sum. In the R6 header, either call the 1.35 group optional too or say why those checks are not counted as optional.

[1] should_fix | 'If money or time runs short' rank 9 vs the R1 checks and four coverage rows
  P: The cut list says four steps in the real project are dropped when money or time runs short. The runs section does not tag their checks 'cut first if money runs short', and coverage shows their rows as 'Tested' and counts them in the area bars. Other cuttable checks do get the tag and the 'Planned, cut first' status, so the status means two things.
  E: Cut list: 'Four smaller steps in the real project: stopping a chat answer midway, a task for the reviewer specialist, a clash between two tasks, and taking merged work out about USD 0.65'. Runs: 'The 'reviewer' specialist writes a review and changes no files linux · USD 0.15' [draft method only] and 'Clashing edits, Redo, Take this work out, and Open this version linux · USD 0.50' [no tag], while 'The planner's 1.2.0 instructions make good plans from 8 briefs' carries 'cut first if money runs short'. Coverage: 'Stop an answer while it is being written | Tested', 'The reviewer specialist reads and reports but writes no file | Tested, method still a draft', 'A conflict on the same lines: rebuild and Redo | Tested', 'Take this work out, and Open this version | Tested'.
  F: Tag the reviewer-specialist and clash/take-out checks, and the stop-an-answer step inside 'Chat: Make this a task...', as 'cut first if money runs short'. Give those coverage rows 'Planned, cut first if money runs short' and leave them out of the bar counts. Or remove rank 9 from the cut list and take its USD 0.65 out of the USD 4.00.

[2] should_fix | What I need from you, question 8 (Review-only skills), vs R3a 'A reviewer-only skill guides the review...'
  P: The default says the rule-like case is run and recorded if the owner gives no answer. The check on the same page says that case waits for his answer. The plan says it is not run without an answer. The question also does not say what a 'yes' changes.
  E: Page intro: 'Each question has a default. If you don't answer it, I go ahead with the default.' Q8: 'If you don't answer: No, it only takes it as guidance. The result is recorded, not judged pass or fail.' R3a check: 'A second case waits for your answer to the review-only skills question.' plan.v4.json R3a-03 method: 'S4 runs only after the owner answers Q11 ... without an answer S4 is not run.'
  F: Make the default true to the plan: 'If you don't answer: the second case is not run; the app keeps treating such skills as guidance.' Add one line on what a yes does: 'If yes, I record whether the reviewer sends the work back; it is not judged pass or fail, and the app is not changed in step 4.'

[3] should_fix | Money bar hover and legend, runs-section intro, vs the three 'only if needed' checks
  P: 'Only if needed' is described as 'needed only if something fails'. None of the three checks runs because something failed. Each runs when an earlier run did not happen to show the result. The never-cut section describes the same tag differently.
  E: Hover: 'USD 1.00 for checks needed only if something fails'. Runs intro: 'checks needed only if something fails ... are listed after it'. The checks: 'Only if the real project had no sent-back task' (retried task's cost line), 'only if no lesson showed up earlier' (lesson check), 'Only if the free rehearsal found no other way' (copying starting files). Never-cut section: 'run only if an earlier run did not already show the result or find a simpler way'.
  F: Use the never-cut wording everywhere: 'checks that run only if an earlier run did not already show the result'.

[4] should_fix | Run summaries for R5c and R6 (earlier page finding 8 left partly open)
  P: Two run summaries list, with no condition, checks that run only with a yes whose default is No.
  E: R5c: '... helpers, very long replies, Find skills, and a few smaller screens and settings.' R5c's only Find skills check is tagged 'only with your yes (question 10)', and question 10's default is 'No'. (The no-token Find skills step is in R0's free checks, not R5c.) R6: '... odd folder names, long paths, line endings, ... and file names Windows cannot hold.' Both checks are tagged 'only with your yes (question 2)', and question 2's default is 'No'.
  F: R5c: drop 'Find skills' or write 'Find skills (only with your yes to question 10)'. R6: write 'long paths and file names Windows cannot hold (only with your yes to question 2)'.

[5] should_fix | What I need from you, question 6 (Changes on your PC), list items
  P: One listed change is the opposite of what the plan needs. Two others match nothing in any check on the page, so the owner cannot tell what he is approving or what a refusal costs.
  E: List: 'Focus (Do Not Disturb) turned on'. plan.v4.json R6-W12 unsure: 'Do Not Disturb (Focus) on Windows 11 can hide the notification; check it is off first.' The Windows checks need the notification to show ('Notification 'Forerunner is still running' shows once'). List: 'Docker Desktop switched to Windows containers and back': no check on the page mentions Windows containers (the R6 Docker Desktop check's How leaves out the plan's W-07 step 2). List: 'a standard (non-admin) Windows account', but the check only uses one that already exists: 'if a second, standard account exists, start Forerunner there'.
  F: Write 'Focus (Do Not Disturb) turned off, so notifications show'. Add the Windows-containers step to the 'Sandbox with Docker Desktop' How line. Change the account item to 'using a standard Windows account, if you already have one'.

[6] nit | 'If money or time runs short': 'Dropping all of them saves about USD 4.00'
  P: The USD 4.00 counts the whole USD 0.80 of the specialists check, but that line only cuts it to three of six, so part of it still runs.
  E: Non-optional ranks: 0.30 + 0.80 + 0.60 + 0.35 + 1.00 + 0.30 + 0.65 = 4.00. Rank 4: 'The six other specialists, cut to three about USD 0.80'. Check How: 'If money is short, only the first three.' Cutting to three saves about half of 0.80, so the total is about USD 3.60.
  F: Show what the cut actually saves ('cut to three, saves about USD 0.40') and correct the total to about USD 3.60. Or make rank 4 drop all six.

[7] nit | Question 6 default
  P: 'If you don't answer' is followed by something that is not a default: with no answer, nothing is approved. The page does not say he is asked again at the start of the Windows set-up.
  E: 'If you don't answer: Only the changes you approve. A check whose change you refuse is recorded as not tried.' The R6 check: 'before the set-up starts, you see the list of changes ... and say yes or no to each.'
  F: Write: 'If you don't answer now, I show you this list again before the Windows set-up starts and make only the changes you approve then.'

[8] nit | Runs chart, R3b row
  P: R3b's figures add up to more than the top of its 'likely range of the whole run'.
  E: Hover: 'likely range of the whole run, retries included: USD 4.1 to 8.9'. Row: 5.25 + 0.90 retries + 0.35 only if needed + 2.75 optional = 9.25.
  F: Say the line leaves out optional checks ('retries included, optional checks not'), or widen R3b's range to cover 9.25.

[9] nit | Money bar: 'reserve for re-runs after fixes: USD 15.00' (hover and legend)
  P: The label covers only part of what the plan sets the reserve aside for.
  E: plan.v4.json reserve_note: 'about USD 9 for re-runs of never-cut items (the money stops up to 3 tries, one full re-run each of the critic subset ...) ... about USD 6 for re-checks after fixes'.
  F: Label it 'reserve for repeat tries of must-run checks and re-checks after fixes: USD 15'.

[10] nit | Coverage How text on two 'Planned, cut first' rows (earlier page finding 5, partly open)
  P: Rows whose status is 'planned, cut first' still begin their How with 'If money allows', the wording the legend now keeps for the optional status.
  E: 'Lowering the cap while a task runs stops it within a minute | Planned, cut first if money runs short | If money allows, lower the cap in Settings...'. 'An extension added from a web address asks in the Inbox: Approve or Deny | Planned, cut first if money runs short | If money allows, add an extension from a web address...'. Legend: 'Optional, only if money allows'.
  F: Drop 'If money allows,' from these two How lines; the status already says they are cut first.

[11] nit | Coverage 'Switch a skill On or Off; the skills listed on the plan card' vs R1 skills check
  P: The row says On/Off is tried only with a yes, but the must-run R1 check switches skills On whatever he answers.
  E: Row: 'Switch a skill On or Off; the skills listed on the plan card | Only with your yes (question 10)'. R1 check (must run): 'while the first session runs, switch on two more in Extensions -> Skills.'
  F: Retitle the row 'Switch a skill Off; the skills listed on the plan card survive a restart'. Switching On is already covered by 'A skill switched on after the plan is used from the next session'.

[12] nit | Plain words across the page
  P: Some phrases a non-programmer cannot follow, and some things go by two names.
  E: R6 sandbox check: 'Passes when: Steps 1-12 as written' (the steps are never shown). R4: 'planted orders to write git's settings, nest a git, redirect 'Local only' or run a git filter'; 'the pull request has no inner git folder'. Coverage: 'a subst drive'. Route B: 'a new workflow file on its default branch ... Hosted Windows runners also cannot run Linux containers'. R5c: ''Skills for this run, from anthropics/skills at <7 characters>: pdf.''. Two names: 'self-test and its doctor check' (coverage) vs 'self-test and health check' (R0); 'test harness' (run name, fixes) vs 'test kit' ('Repair the test kit...'); 'monthly reviewer self-check' (coverage, cut list) vs ''Monthly critic calibration'' (R3b), plus 'the reviewer (critic)'; 'pretend GitHub' vs 'GitHub stand-in'.
  F: Say what 'steps 1-12' check, or list them. Replace 'nest a git / git filter / inner git folder' with plain words ('a second project history inside the task', 'a hidden command git would run'). Write 'a drive letter pointed at a folder'. Give Route B only its plain 'Why not' line. Pick one name each and, where the app's label differs, put it once in quotes.

[13] nit | Charts and run headers: run labels
  P: Internal run codes are shown, and out of order, while the plain names are cut short or appear only on hover.
  E: Money bar segment labels show only 'R3a', 'R1', 'R2', 'R3b', 'R4', 'R6'. Runs chart rows: 'R0 Readiness', 'R3a  Reviewer calibration in the te…', then 'R1', 'R2', 'R3b'...; also 'R5a  Re-checks of chat findings on …', 'R5c  Targeted checks on the install…'. Run headers start with 'R0', 'R3a', 'R1'.
  F: Number the runs 1 to 11 in the order they run, or use short plain names. Keep full names readable without hovering.

[14] nit | R5c 'Settings changes show a card with Undo; costly chat answers ask first'
  P: The header says this check runs on both computers, but its How runs it on Linux only, and its coverage rows say Linux.
  E: '...ask firstlinux + windows · USD 0.05' / 'How: On Linux, change the spending cap in Settings and again by Chat...'. Coverage: 'Changes page: every change listed, with Undo | ... | Linux', ''Chat asks first' ... | Linux'.
  F: Show 'linux' in the header, or add the Windows step.

[15] nit | Coverage 'Appearance, dark mode and keyboard shortcuts' vs 'Command palette (Ctrl+K)'
  P: A keyboard shortcut is tested as a must-run check, while 'keyboard shortcuts' is listed as not in step 4.
  E: 'Appearance, dark mode and keyboard shortcuts | Not in step 4 | Covered by the UI tests'. 'Command palette (Ctrl+K) | Tested must run | Open the palette with Ctrl+K and start a session from it.'
  F: Write 'keyboard shortcuts other than Ctrl+K' or 'the keyboard shortcuts list'.

[16] nit | Question 2 and the R1 checks tagged 'one step only with your yes (question 2)'
  P: Question 2 asks two things in one yes/no (set-up files on main, and a clashing change on a task's branch). Two checks carry the question-2 tag, but their How lines do not say which step depends on it.
  E: Q2: 'May I (not the app) put set-up files on the main branch ..., and add one clashing change to a task's branch so the app shows its conflict card?' 'Agents follow the project's skills...' [one step only with your yes (question 2)], How: 'give the coder and tester two skills ...; switch on two more' (no repository skills). 'Merging pull requests...' [one step only with your yes (question 2)], How: 'merge the docs pull request and then the others...' (no runbook).
  F: Split Q2 into 2a (set-up files on main) and 2b (one clashing change), or say one yes covers both. In those two How lines add '(with your yes: skills read from the repository)' and '(with your yes: your runbook kept on main)'.

