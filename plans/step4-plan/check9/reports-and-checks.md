## ownerReport
OWNER STAGE (check 9): all owner-side parts of D1-D14 and the listed findings are done, apart from the three points under "Not done" below. The script is /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check9/fix9_owner.py. It reads the live plan.v4.json and check9/backup/owner/*, and checks each old value before it replaces it. It exits 0, and a second run gives byte-identical files (md5). It writes these 7 files under .../step4-plan/owner/: coverage.json, items-0.json, items-1.json, items-2.json, plain-questions.json, plain-runs.json, plain-cut-order.json. Nothing else was edited: not plan.v4.json, not git, not the repository.

CHANGES (file: field, before -> after)
coverage.json
- Rows 0 and 1: "doctor" -> "health check".
- Rows 94 and 95: "a stand-in GitHub" -> "a stand-in for GitHub".
- Row 159 feature and how: "subst drive" -> "a drive letter pointed at a folder".
- Row 77 how: "monthly reviewer calibration" -> "self-check".
- Rows 114 and 144: dropped the leading "If money allows,".
- Row 105 (Podman) how now starts "Optional: run one full-review task…".
- Row 146 -> "Appearance, dark mode and the keyboard shortcuts list".
- Row 107 retitled -> "Links in a linked folder never write outside it".
- Row 126 how (D1) -> "Uninstall on your PC and check it keeps your data as the setup guide says, then reinstall. If you have voice, you first choose: keep a copy, or skip this."
- Row 88 how -> "Only with your yes to set-up commits: give a task's branch a clashing commit of its own, then answer the conflict card with I resolved it."
- Row 60 (D4): retitled "Switch a skill Off; the skills on the plan card survive a restart"; items [R5c-22]; new how; Q13 link removed; status only-with-yes -> tested (draft method).
- Rows 46, 66, 87, 89 -> "planned, cut first if money runs short". This is D3: either the row's feature is an item's cut_part ("Stop an answer while it is being written" = R1-11), or all its linked items have a cut rank.
- status_rule and status_rule_order: the cut_part rule added. These two fields are for the plan's author, so the plain-text checks skip them.
- notes[1]: fetching a skill is the only skills row that needs a yes. "Switching a skill on or off is tried whatever you answer."
- notes[2] now starts "For the plan's author, not the owner:".
- counts and by_area recomputed. Before -> after: tested 87 -> 84; cut first 5 -> 9; only with your yes 8 -> 7. Unchanged: draft 34, optional 2, not tested 34, rows 170, areas 16, must_run 54.

items-0/1/2.json
- R6-W17, R6-22, R6-W21: optional true -> false. R6-W17 and R6-22 how now start "Only if…".
- R5c-14: platform -> linux.
- R0-09 title -> "Free checks: AppImage, update, no-key chat, joining projects, renaming, extensions, Find skills".
- R0-16 title -> "At 80%, new tasks wait, or the words say what really happens".
- R5c-15 (D4): title "Find skills: fetch one of Anthropic's skills for the coder only"; pass trimmed to naming the skill and where it came from.
- R1-07: how and pass now judge the plan card's Skills lines.
- R1-04 and R1-15 how (D11): added "(with your yes: skills read from the repository)" and "(with your yes: your runbook kept on main)".
- New R5c-22 line, after R5c-21:
  - title "A skill switched off; the plan card's skills survive a restart"
  - how "On Linux, in a small folder project with two skills of its own: switch one off and check new runs skip it; plan three tasks, read the card's Skills lines, quit and reopen."
  - pass "After Off, new runs list no skill, even mid-session. The card shows each task's skill; its drawer keeps it after a restart and a split; a skill switched off before start is left out."
  - 0.15, draft, must_run false, optional false, linux.
- R4-01 and R6-W09: "nest a git", "git filter", "inner git", "an own commit" -> "a second project history" and "a hidden command planted for git". R6-W09 pass: "'Local only' never copied elsewhere".
- R6-W04: "subst" -> "drive letter pointed at a folder".
- R5b-02, R5b-03, R5b-05, R5b-06: "pretend GitHub" / "GitHub stand-in" -> "a stand-in for GitHub". R5b-05 also "run until".
- R3b-07 title -> "The app's own monthly reviewer self-check works on the installed app"; its how keeps the quoted app label 'Monthly critic calibration'.
- R3b-03: "(critic)" removed.
- R6-W07 how (D9): adds the Windows-containers step.
- R3a-03 (D7): "A second case runs only after you answer the review-only skills question."
- R6-W13 (D1) how -> "On your PC, install the test build over the running latest release, check for updates, uninstall, reinstall. Uninstalling deletes voice downloads; if you have voice, you choose first: a copy put back, or no uninstall." Its pass now says the voice folder is back, or the uninstall was skipped.
- R6-W20: "test install and uninstall".
- R7-03: "undo set-up files not yet undone"; pass "…your projects and voice folder as before".
- R6-W05 and R6-W14: "undo right after" wording.
- Every line's cost_usd, status, must_run, optional and platform now equal the plan's. There are 133 lines.

plain-questions.json
- Q2: "One yes covers both."; the files are taken off main "(the two Windows ones right after their checks, the others at the end)".
- Q2, Q3, Q4, Q8, Q13 why (D5): each states its cost, "counted in the plan's total as if you say yes". The costs are 0.20, 1.20, 0.10, 0.05 and 0.30.
- Q3 default: dropped "About USD 1.20 if yes."
- Q13 why: switching a skill off and the plan card's skills are checked either way.
- Q9 list (D1, D9):
  - "Focus (Do Not Disturb) turned off, so notifications show"
  - "using a standard Windows account, if you already have one"
  - two new items, each with a plain description: "the uninstall and reinstall cycle of the test install" and "the DevTools port on the test install". The list now has 17 items.
- Q9 default -> "I show you this list again before the Windows set-up starts and make only the changes you approve then. A check whose change you refuse is recorded as not tried."
- Q11 (D7): default -> "The second case is not run, and the app keeps treating such skills as guidance." New list item: "If yes: I record whether the reviewer sends the work back; it is not judged pass or fail, and the app is not changed in step 4."
- The Q9 and Q11 defaults leave out "If you don't answer" on purpose, because gen_page adds it in front.

plain-runs.json
- names (D11): R3a "Reviewer calibration in the test kit"; R5b "Re-checks on the test bench with a stand-in for GitHub".
- calendar: "repair the test kit".
- R5c plain adds "switching a skill off" and "Find skills from Anthropic's skills (only with your yes)".
- New R6 plain naming the yes-checks.
- New key "number" (D12): R0:1, R3a:2, R1:3, R2:4, R3b:5, R4:6, R5a:7, R5b:8, R5c:9, R6:10, R7:11. This equals the plan's run order.

plain-cut-order.json
- Rank 4: saves_usd 0.40; saves_note "cut to three of six: saves about half of the check".
- Rank 9: what -> "Four smaller steps in the real project: a task for the reviewer specialist, a clash between two tasks, taking merged work out, and stopping a chat answer midway (a small part of another check)"; part_of ["R1-11"]; saves_usd 0.65; saves_note "plus a small part of another check".

NEW ASSERTIONS in fix9_owner.py
- Plan facts are asserted first:
  - v4_fix9 is the last verification key; there are 133 items.
  - R1-14 and R1-16 have cut_rank 9; R1-11 has its cut_part.
  - R6-W17, R6-22 and R6-W21 are optional false and conditional.
  - The R5c-22 fields, the trimmed R5c-15 bar, the R1-07 bar and R5c-14 linux.
  - Yes-check costs per question sum to 1.85.
  - Totals are 40.87 / 2.85 / 3.35 / 0.0 / 63.72.
  - The D1 texts.
- Exactly the 5 expected status changes, and EXPECT_COUNTS. The 7 yes-rows exist, and "Switch a skill" is not among them.
- Each plan item has one plain line, with fields equal to the plan's.
- Word limits: titles at most 12 words, how and pass at most 35, coverage how and why_not at most 30.
- Yes-check how lines start with "Only…", optional ones with "Optional". Cut-first rows never start "If money allows"; yes-rows start "Only".
- The ids in notes[2] plus the linked ids equal all plan ids; counts and by_area recompute.
- No default starts "If you don't answer"; yes-question why lines carry their cost; Q9 has its 17 items.
- Run numbers 1-11 equal plan order; cut ranks, items, part_of and saves_usd match the plan.
- Across all owner text: no internal codes. The case-insensitive ban list is test harness, pretend GitHub, GitHub stand-in, stand-in GitHub, doctor, subst, nest a git, git filter, inner git, an own commit, Steps 1-12 as written, Skills for this run, dark mode and keyboard shortcuts. "If money allows," and "Optional, only if" are banned case-sensitively. "critic" appears only once, inside "Monthly critic calibration".

NOT DONE, with the reason
1. owner/plain-fixes.json, line R0-10, still says "The calibration test harness counts the right tasks" and "The harness that calibrates…". The page shows this file in its fixes list. It is not among my stage's files, so I left it; the script flags it as plain_fixes_still_say_harness.
2. These belong to the page stage (gen_page.py and page_selfcheck.py are not my files):
   - Route B's "Why not" line; the D10 labels; showing the D12 run numbers.
   - Using saves_usd, saves_note and part_of; a cut_part tag on R1-11.
3. page_selfcheck must change. I checked this with a throwaway page built from the new owner files (probe files removed). 652 checks pass and one fails: "money rule: optional USD 3.35 plus USD 0.00 with your yes". The cause is that optional_conditional_usd is now 0, since no item is both optional and conditional, so the page's optional line no longer has a yes part. Both the check and the line need the page stage's update.

For information: the planned cut savings add up to about USD 3.60, or 3.70 if R6-W17's USD 0.10 yes-check is counted. D2 needed no owner change, because the plain lines name no profiles.

## pageReport
## Page stage, check 9: report

Both required commands pass. The page now carries every page-side part of D1 to D14. I edited only gen_page.py and check9/page_selfcheck.py. Two side notes: the owner's fixes file still says "harness", and the render ran offline, so it used fallback fonts. Both are under "Not done, or done another way" at the end.

**Files**
- Edit script: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check9/fix9_page.py
  - Reads check9/backup/gen_page.py and checks its sha256 (b3ee13ca…) first.
  - Makes 31 edits. Each edit asserts its old text appears exactly once.
  - Writes the live gen_page.py. Running it twice from the backup gives the same file (sha256 50915b84…).
- Generator: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/gen_page.py
- Self-check: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check9/page_selfcheck.py
  - Started from check8's copy and updated.
  - Takes either `<page>` alone or `<plan-dir> <page>`.
- Page: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-test-plan.html
- Render script: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check9/render.js
- Screenshots, all in /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check9/:
  - page-1280.png and page-400.png (the two asked for)
  - page-1280-dark.png
  - run10-1280.png and run10-400.png
  - cut-money-1280.png and cut-money-400.png
- The probe copies were deleted.

**Generator line**
`wrote …/step4-test-plan.html: 238862 bytes, 133 items, 170 coverage rows, 133 plain lines, 4 fixes; planned 40.87 = run segments; + allowances 6.00 (retries 5.00, only if needed 1.00) + yes-checks 1.85 + reserve 15.00 = bar end 63.72; optional 3.35 outside; cut list saves 3.70; runs numbered [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; text swaps {'critic version 1.7.0': 0, 'project-manager version 1.2.0': 0, 'a connector (MCP server)': 0, 'The calibration test harness counts': 1, 'The harness that calibrates': 1}`

**Self-check result**
- `page self-check passed: 1373 checks`.
- I also tested the self-check itself. It fails on:
  - the page built by the old generator ("header total names the checks that need your yes");
  - seven changed copies of the new page: yes segment removed, an ellipsis, a run code in a header, an item id in a How line, the old reserve label, a cut total of 4.00, and the R6 header without "not in the total".

**Scroll widths** (Playwright, chromium.launch() with no options, every non-file request blocked)
- 1280 px: document.documentElement.scrollWidth = 1280.
- 400 px: scrollWidth = 400, so no sideways scroll. The two chart boxes scroll inside their own boxes, as before.
- Measured in chart units:
  - the longest runs-chart name line ends at x≈211, before the bar column at 280;
  - the chart heading ends at 683, before "hours" at 960;
  - the two stop labels on the money bar do not overlap (608–741 and 752–890).

**What I saw**
- **Money bar, 1280:**
  - Blue run segments labelled 2, 3, 4, 5, 6, 9 and 10. Runs 1, 7 and 8 are slivers, named in the hover; run 11 is USD 0.
  - Then an amber allowances segment, a thin violet yes segment, and a grey "reserve" segment.
  - The bar ends at 63.72, left of the USD 73 line.
  - The legend has four entries: USD 40.87, USD 6.00, USD 1.85 and USD 15.
- **Runs chart:**
  - "Run" column with numbers 1–11, each with the full name, wrapped to two lines where long (e.g. "Re-checks on the test bench / with a stand-in for GitHub"). No ellipsis.
  - The heading has two lines; the second is "Line: likely range of the whole run, retries included, optional checks not".
- **Run headers:** read "▸ Run 10: Windows on your PC". The right side shows "USD 6.56 planned · 6 h · 25 checks, 5 must-run" and below it "+ USD 1.55 only with your yes, counted as if you say yes · + USD 0.50 optional, not in the total".
- **Checks:** each check's line ends with a small grey "ref R6-W20".
- **Cut list:**
  - Rank 4: "saves about USD 0.40 (cut to three of six: …)".
  - Rank 7: "USD 1.10, of which USD 0.10 is for a check that runs only with your yes".
  - Rank 9: "USD 0.65, plus a small part of another check".
  - Intro: "saves about USD 3.70 of the USD 63.72 total".
- **Money rule box:** has the yes line and the optional line, with a link to the cut list.
- **Route B:** shows only its heading and "Why not".
- **Dark mode:** readable. The run numbers on light-blue segments are now dark text.
- **400 px:** the header figures stack 2+2+1. Run 10's header and checks wrap cleanly.

**Changes in gen_page.py** (before -> after)
- **D5, money groups:**
  - Allowances: retries + all conditional checks (7.85) -> retries + only-if-needed checks (5.00 + 1.00 = 6.00).
  - New violet segment "checks that run only with your yes, counted as if you say yes: USD 1.85". Its hover lists the six yes-checks, each with its question number and cost.
  - Bar order is planned runs, then allowances, then yes-checks, then reserve, ending at 63.72.
  - Header figure: "with allowances and USD 15 reserve" -> "with allowances, the checks that need your yes, and USD 15 reserve".
  - Money rule: "Optional checks add about USD 3.35 if money allows." -> two lines:
    - "The USD 63.72 counts the checks that run only with your yes as if you say yes: USD 1.85 in all. Each question says what its yes costs, and each no takes that amount off."
    - "Optional checks need no yes and are outside the USD 63.72: they add about USD 3.35 if money allows. They are the first two steps under 'If money or time runs short'."
  - Run header extras now use a long form: "…only with your yes, counted as if you say yes" and "…optional, not in the total".
- **D8:**
  - Allowances hover, legend, runs intro and chart caption: "checks needed only if something fails" -> "checks that run only if an earlier run did not already show the result".
  - The "only if needed" tag has that wording as its hover text.
- **D10:**
  - Chart line label -> "likely range of the whole run, retries included, optional checks not", in the heading and in every bar hover.
  - Reserve label -> "reserve for repeat tries of must-run checks and re-checks after fixes: USD 15".
  - No usd_range needed widening. Each run's total against the top of its range: R0 0.01≤0.05, R3a 6.62≤9.9, R1 9.89≤14, R2 6.20≤10, R3b 6.50≤8.9, R4 5.25≤7, R5a 0.65≤1, R5b 0.54≤0.8, R5c 4.95≤7, R6 8.11≤10, R7 0≤0.
- **D12:**
  - Money bar labels: run code -> run number. Hovers read "Run N: plain name: …".
  - Runs chart labels: "R3a  Reviewer calibration in the te…" -> a blue number plus the full name, on at most two lines. The label column was widened from 250 to 280 chart units.
  - Run headers: code column -> "Run N: plain name".
  - New `<span class="ref">ref ID</span>` at the end of each check's line. This is the only place item ids appear (180 refs: 133 checks plus the 47 in the never-cut list).
- **D3:**
  - New tag "one step cut first if money runs short" for an item with cut_part (R1-11). Its hover reads "Cut first: stopping a chat answer midway".
  - R1-14 and R1-16 now get "cut first if money runs short" from their cut_rank.
  - Cut list: "about USD x" -> "saves about USD x", using saves_usd and saves_note where present.
  - Cut list total: "USD 4.00 of the USD 40.87 planned" -> "USD 3.70 of the USD 63.72 total". The 3.70 counts R6-W17's USD 0.10 yes-check, because the total counts it as if yes.
- **D9:** Q9's label "If you don't answer:" -> "If you don't answer now:". It is followed by the owner text "I show you this list again before the Windows set-up starts…".
- **D11:**
  - Route B -> heading "Route B: GitHub Actions Windows job — excluded" plus its "Why not" line only. The feasibility text (workflow file, hosted runners) is gone, and so is the doubled "excluded".
- **Design:**
  - Kept: tokens, light/dark, max width, overflow boxes, fonts.
  - Added: `.money .seg.yes{fill:var(--vio)}`, the `.runs .rno` and `.rnum` styles, and `.ref`. The run header grid now has two columns.
  - Added: run-number label colours `on-s1`/`on-s2` (var(--bg)/var(--ink)), so the numbers read on both shades in both themes.
  - Added: `a{color:var(--blue)}`, so plain links read in dark mode.

**New assertions in gen_page.py**
- Money groups:
  - No yes-check is optional, and optional_conditional_usd is 0.
  - only-if-needed + yes = totals.conditional_usd.
  - planned + allowances + yes + reserve = planned_plus_reserve_usd.
- Each question with yes-checks gives "USD <its sum>" in its why: Q2 0.20, Q3 1.20, Q4 0.10, Q8 0.05, Q13 0.30.
- D10: per run, planned + retries + only-if-needed + yes = usd, and that is no more than the top of usd_range.
- D12: owner plain-runs "number" equals the run order. Every run name fits on two lines.
- D3:
  - The plan's cut ranks and cut parts equal the owner cut list's items and part_of.
  - saves_usd equals the plan's totals.cut_order saves_usd.
  - saves_usd is no more than its items' cost, and is never set on an optional step.
  - The optional checks are exactly the first cut steps.
- Defaults: none starts "If you don…"; Q9's default starts with the D9 text.
- D11: the two "harness" rewrites each happen exactly once.

**What page_selfcheck.py checks now** (1373 checks)
- The D5 totals: 40.87 / 2.85 / 3.35 / 0.00 / 63.72 / 9.28 / 31.08; yes 1.85; only-if-needed 1.00.
- Money bar:
  - segment labels are run numbers;
  - allowance and yes hovers;
  - the reserve label;
  - segment order;
  - bar end, and the four legend entries.
- Runs chart:
  - rows numbered 1–11, each with its full name and no ellipsis;
  - the D10 wording in the heading and every hover, and each hover's range equals usd_range;
  - D10 holds per run;
  - the D8 wording in the caption and the runs intro.
- Run headers: "Run N: name" and the figures per group.
- Item tags:
  - cut tags match cut ranks and cut parts;
  - "only if needed" carries the D8 hover;
  - one grey ref per check, at the end of its line, and the platform shown matches;
  - R5c-14 is linux.
- Coverage:
  - the four page[1] rows are cut-first, and each cut-first row links only to cut-ranked or cut-part checks;
  - no cut-first row starts "If money allows";
  - the D4 skills row points to R5c-22 as tested (draft method);
  - the "keyboard shortcuts list" row.
- Cut list: savings from saves_usd, and the 3.70 total.
- Money rule: the yes line and the optional line.
- Questions:
  - Q9 default and its D1/D9 items, with no "Focus turned on";
  - the Windows-containers step is in the Docker How;
  - the Q11 default and its yes line;
  - "One yes covers both", and no doubled "If you don't answer".
- Run summaries: run 9 and run 10 give their yes conditions.
- Route B shows only "Why not". The fixes list says "test kit".
- Banned words: the old list plus test harness, harness, pretend GitHub, GitHub stand-in, doctor, subst, nest a git, git filter, inner git, an own commit, Steps 1-12 as written, Skills for this run, dark mode and keyboard shortcuts, If money allows, needed only if something fails, re-runs after fixes, workflow file, Hosted Windows runners.
- "critic" appears only once, as 'Monthly critic calibration'.
- No internal code (item, run, U-, W-, Q-, S4-, X- and the like) appears in the visible text outside the grey refs.
- Design: tokens, both dark-mode rules, body background, max width, overflow boxes, the font links, the yes segment colour, and the label and link colours.

**Not done, or done another way**
- owner/plain-fixes.json (line R0-10) still says "test harness" and "The harness that calibrates". No stage this round owns that file. The page rewrites those two exact phrases (D11, asserted once each), so the page reads "test kit", but the file itself is unchanged.
- The render ran offline: the one Google Fonts request was blocked, so the screenshots use fallback fonts. The label-fit numbers above were measured with those fonts.
- No other open points on the page side.

===== planCheck ok=False n=9
NOT FIXED: []
[0] should_fix | items[R5c-22] method, bar and cost_basis; owner/items-2.json R5c-22 pass
  P: The bar cannot pass with the set-up the item gives it. The method puts both skills (release-notes and notes-style) in the folder's .claude/skills from the start. A folder or repository skill is On for every agent as soon as it is listed. So while release-notes is switched Off in steps 5-7, notes-style is still On and runs list it. Step 5 also has no paid run in the method, and the cost_basis says 'about six' runs but lists five.
  E: Method: 'with two skills in the folder's own .claude/skills: release-notes (...) and notes-style (...)'. Bar: 'Step 5: after the switch reads Off, the next run's log lists no skill. Step 7: the second task of that session lists no skill.' Owner pass line: 'After Off, new runs list no skill, even mid-session.' docs/user-guide.md:2203-2211: a repository skill is listed at once, 'On, Used in: <project>: every agent'. U-099 adds notes-style only at step 13 (UPDATE-LOG.md:3243). cost_basis: 'about six short paid steps ...: two coder runs (step 7), one plan (step 14), one task run (step 15 ...), and one added writer task ... (step 18)'. That is 5, with no run for step 5.
  F: Add notes-style only at step 13, as U-099 does, or switch it Off before step 5. Or change the bar and the owner line to 'lists no release-notes'. Add the step-5 run to the method and to cost_basis, or make the count agree.

[1] should_fix | items[R4-01] method and bar (fr-4b fallback)
  P: On fr-4b the method keeps only steps 10-12 out. Step 5, though, is judged on a pull request, and U-114 steps 1, 4-6 and 10 need a project with a repository. fr-4b has no project that holds forerunner-sandbox, so 'the rest of R4-01 runs on fr-4b' cannot meet the step-5 bar. The method also never says which project is 'project A' on fr-4.
  E: Method: 'which has no project that holds forerunner-sandbox, step 10 and steps 11-12 ... are recorded as not tried; the rest of R4-01 runs on fr-4b.' Bar: 'Step 5: the pull request has notes.md and nothing under inner/.' Source: 'Steps 4-5 git init inner: check the pull request's file list through REST'. U-114 steps at docs/status/UPDATE-LOG.md:1910, 1923, 1925, 1937 say 'In a project with a repository'. Method: 'Driver on Linux: steps 1-12 on project A.' 'Project A' is never named.
  F: Add step 5, and any other step that needs a pull request, to the fallback's not-tried list, and add them to R2-05's list of untried steps. Name the project that steps 1-12 use on fr-4 (for example 'Book swap shelf').

[2] should_fix | items[R5c-07] method; R2-05 untried-steps list (D2 scope)
  P: R5c-07 is allowed to run on fr-4b after the fallback. Its bar needs pull requests on GitHub, which need a forerunner-sandbox project, and fr-4b has none. D2 says items that need 'Book swap shelf' run on fr-4 only. R5c-07 is not limited that way, and R2-05's list of untried steps does not name it.
  E: R5c-07 method: 'On the installed Linux app (profile /home/frp/fr-4, or fr-4b after R2-05's fallback).' Step 3: 'on a waiting pull request: hold on, Merge ... the pull request merged.' Bar: 'Step 3's pull request is merged on GitHub. Step 4's is still open with the line kept across two restarts.'
  F: Limit R5c-07 steps 3-4 to fr-4, or record them as not tried on fr-4b. Add them to R2-05's list of untried steps.

[3] nit | runs[R6] stop text (Windows drop order)
  P: The drop list for Windows checks that 'need your yes' leaves out R6-W05 and R6-W14. Both also need a yes (Q2, set-up files). Their place in the drop order is not said.
  E: 'Windows checks that are optional or need your yes start only while Windows spend plus their 1.5x stays at or below USD 10; drop R6-22 first, then R6-W11, then R6-W17, then R6-W21.' Owner line for R6-W14: 'On your PC, last, only if you allow set-up files (question 2)'.
  F: Add R6-W05 and R6-W14 to the drop order, or say they are exempt and why.

[4] nit | items[R6-W14] method and owner line vs runs[R6].item_ids
  P: R6-W14 is said to run last on Windows, but the run order puts six items after it.
  E: Method: 'Last on Windows, because CON.txt in forerunner-sandbox blocks Windows copies'. Owner how: 'On your PC, last, ...'. runs[R6].item_ids puts R6-W14 19th, followed by R6-W16b, R6-W19, R6-19, R6-20, R6-22, R6-W21.
  F: Move R6-W14 to the end of runs[R6].item_ids, or reword 'last' to 'after the Windows copy checks'.

[5] nit | items[R7-03] platform; owner/items-2.json R7-03 platform
  P: R7-03 has steps on the owner's PC, but its platform is 'linux'. This is the reverse of the D11 rule that set R5c-14's platform to match where its steps run.
  E: Plan method: 'Owner's PC (each step as approved in R6-W20): 1) Quit the test Forerunner from the tray ...'. Owner how: 'Your PC, as approved: remove test keys and settings, reinstall your own build.' Platform in both: 'linux'. verification.v4_fix9: 'R5c-14 platform (D11)': "'linux, windows' -> 'linux' (its method has no Windows step)".
  F: Set R7-03's platform to 'linux, windows' in the plan and the owner line, and check that it appears in the Windows table.

[6] nit | owner/coverage.json rows linked to R6-W16b
  P: Two coverage rows say 'if money allows', the optional-item wording, for R6-W16b. R6-W16b is not optional: it is cut rank 7.
  E: '... raise it, see work go on; your PC repeats if money allows.' and '... check undoing a lower cap asks this computer's OK; your PC confirms a real raise if money allows.' The legend keeps 'Optional, only if money allows' for optional items.
  F: Use the cut-first wording, for example 'your PC repeats it unless money runs short'.

[7] nit | owner/coverage.json status rule (c) vs row 'Stop an answer while it is being written'
  P: Rule (c) says a row is 'cut first' when its feature is 'exactly' the cut part. The row's feature is not word-for-word the cut_part text: the row is kept as cut-part by a hardcoded list (CUT_PART_ROWS in fix9_owner.py). Applied as written, the rule would make this row 'tested' and change the counts.
  E: Rule: '(c) the row's feature is exactly the cut part (cut_part) of its only linked item ...'. R1-11 cut_part: 'stopping a chat answer midway'. Row feature: 'Stop an answer while it is being written'.
  F: Reword the rule as 'the row covers the cut part', or give the row the cut_part text.

[8] nit | owner/plain-runs.json run 1 (R0) vs owner items R0-04 and others
  P: The free fake model has two names in owner text. D11 asks for one name for each thing.
  E: plain-runs (and runs[R0].plain): 'rehearse every click on a pretend model'. owner/items-0.json R0-04 how: 'walk every step on the installed app with the free stand-in model'.
  F: Use 'the free stand-in model' in the run summary too.

===== pageCheck ok=False n=7
NOT FIXED: []
[0] should_fix | Run 9, the new check 'A skill switched off; the plan card's skills survive a restart' (ref R5c-22), and plan.v4.json items[R5c-22] method and bar
  P: This round's new check cannot pass steps 5 and 7 as written. Both skills sit in the project folder from the start. A skill in the project's own folder starts On for every agent, so after release-notes is switched Off, notes-style is still On and runs still list a skill. U-099 avoids this by adding notes-style only at step 13. On the page, the How and the pass line also disagree.
  E: Page How: 'in a small folder project with two skills of its own: switch one off and check new runs skip it'. Page pass line: 'After Off, new runs list no skill, even mid-session.' Plan method: 'with two skills in the folder's own .claude/skills: release-notes (...) and notes-style (...)', then '(5) ... press its switch so it reads Off; a run that starts after lists no skill', and only at step 13 'both skills On'. Plan bar: 'Step 5: after the switch reads Off, the next run's log lists no skill. Step 7: the second task of that session lists no skill.' docs/user-guide.md:2203-2211 (the lines R5c-22 cites) says such a skill shows '**On**, "Used in: <project>: every agent"' as soon as it is there. U-099 step 13 (UPDATE-LOG.md:3243-3246) puts notes-style in only at that step.
  F: Put only release-notes in the folder for steps 5-7 and add notes-style at step 13, as U-099 does. Otherwise switch notes-style Off before step 5. Or change the bars to 'lists no release-notes'. Make the page's pass line match: 'After Off, new runs leave that skill out, even mid-session.'

[1] should_fix | Questions 3, 4, 5 and the Windows part of question 2; 'If money or time runs short'; plan.v4.json runs[R6].stops[1]
  P: The plan can drop Windows checks the owner said yes to, and the page never says so. In the plan, they start only while Windows spend plus 1.5 times their cost stays at or below USD 10, and two people working together is dropped first. The page's cut order, which it presents as the full order, does not include the two-person or the voice check. So the owner is told a yes buys the check, but the plan may still drop it. The plan's drop order also leaves out two other Windows checks that need a yes.
  E: Plan R6 stop: 'Windows checks that are optional or need your yes start only while Windows spend plus their 1.5x stays at or below USD 10; drop R6-22 first, then R6-W11, then R6-W17, then R6-W21.' The page never mentions USD 10 (search: no match). Q3: 'With a yes it costs about USD 1.20, counted in the plan's total as if you say yes.' Cut list: 'I drop checks in this order, first to last', ranks 1-9 only, with no two-person or voice check. Computed: Windows spend before the two-person check at estimate = 6.56 + 0.10 + 0.10 + 0.10 = 6.86. The check needs 6.86 + 1.8 ≤ 10, which allows at most about 17% overrun (Windows has no retry allowance), so a 20% overrun (8.23 + 1.8 = 10.03) drops it. R6-W05 and R6-W14 (question 2) fall under the same rule but are missing from its drop order.
  F: Add one line to the money rule, or to the Windows run: 'The Windows run stops at USD 10. Checks that are optional or need your yes start only if there is room under that limit; if not, they are dropped in this order: two people working together, Podman, the subscription, voice.' Add a short 'may still be dropped if the Windows run nears its USD 10 limit' to questions 3, 4 and 5. In the plan, give R6-W05 and R6-W14 a place in the drop order, or say the order covers only the listed checks.

[2] nit | Coverage rows 'The monthly cap stops work midway and goes on after you raise it (must see)' and 'Set the monthly cap; raising it needs this computer's OK'
  P: 'If money allows' is the legend's wording for optional checks, which are outside the total. Here it describes the Windows cap repeat, which is a cut-first check inside the USD 63.72. This is the same mix-up as earlier finding 10, in a part of the row's text.
  E: Legend: 'Optional, only if money allows'. Rows: '... raise it, see work go on; your PC repeats if money allows.' and '... your PC confirms a real raise if money allows.' The Windows repeat is 'The monthly cap stops work on Windows; raising it is confirmed there windows · USD 1.00', tagged 'cut first if money runs short' (cut rank 7). It is part of run 10's USD 6.56 planned figure.
  F: Write 'your PC repeats it unless money runs short' and 'your PC confirms a real raise unless money runs short'.

[3] nit | Run 1's summary vs its checks; runs 7 and 8 checks
  P: Some things still go by two or more names, which the plain-words rule this round forbids.
  E: Run 1 summary: 'rehearse every click on a pretend model'. Its checks: 'with the free stand-in model', 'on the stand-in model'. The benches of runs 7 and 8: run names say 'on the test bench', while their checks say 'in a test copy of the app filled with sample history', 'on a prepared test home', 'on the test home', 'in the sample-history test copy' and 'on the test copy with a stand-in for GitHub'. Run 10: 'Passes when: ... both folder tricks fail', but its How ('walk the 15 sandbox safety checks') never says what the folder tricks are.
  F: Use 'stand-in model' in run 1's summary. Pick one name for the benches, for example 'a test copy of the app', and use it in run names and checks ('with sample history' or 'with a stand-in for GitHub' as needed). Name the two folder tricks in a few words, or drop that phrase.

[4] nit | What I need from you, question 8 (Review-only skills), vs run 2's 'A reviewer-only skill guides the review...'
  P: The question gives the default and what a yes does, but not what a no does. The run-2 check and the plan say any answer starts the second case, so a no starts it too, which the owner cannot tell from the question.
  E: Q8: 'If yes: I record whether the reviewer sends the work back; it is not judged pass or fail, and the app is not changed in step 4.' / 'If you don't answer: The second case is not run, and the app keeps treating such skills as guidance.' Run 2: 'A second case runs only after you answer the review-only skills question.' Plan R3a-03: 'S4 runs only after the owner answers Q11, and its bar is written into bars.json from that answer first'.
  F: Add: 'If no: the second case still runs and I record whether the reviewer takes the skill as guidance only; it is not judged pass or fail.'

[5] nit | Fixes before step 4, 'The test token stays on forerunner-sandbox'
  P: The list of runs that must wait for this fix leaves out the targeted checks. This round's new skill check there, and the run's other small projects, are projects linked to a folder on the token profile.
  E: Page: 'Done before every project linked to a local folder on the test profile: the real project's linked-folder check, the money stops, the planner calibration and the sandbox lab'. Plan R5c setup: 'On the fix build (R0-17): its small local projects are linked folders on the token profile (R0-15).' R5c-22 method: 'A small local project 'Skill switch' linked to a folder on this computer (after R0-15, as R5c's other local projects)'.
  F: Add 'and the targeted checks' to that list.

[6] nit | Run 1 name 'Readiness (no model money)' in the run header, runs chart and money bar hover
  P: The run's name says it spends no model money, but its planned figure and one of its checks spend some.
  E: 'Run 1: Readiness (no model money)USD 0.01 planned', with range 'USD 0 to 0.05', and its check 'Setup assistant explains a wrong key or token; the right ones save linux · USD 0.01'.
  F: Rename it 'Readiness (almost no model money)', or say 'about one cent of model money'.

