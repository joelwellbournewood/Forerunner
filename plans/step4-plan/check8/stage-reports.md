## Plan stage report (fix8)

**Files**
- Script: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check8/fix8.py. It reads check8/backup/plan.v4.json, writes the live plan.v4.json, then reloads the written file and runs the self-check. Two runs from the backup give the same sha256 (2c805935…).
- Written: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/plan.v4.json
- Rebuilt: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/plan.v4.md (`python3 -I gen_v4_md.py`, 3762 lines)
- A structured diff against the backup shows only the changes below. `verification.v4_fix8.applied` holds 31 records. Nothing else under `verification` or `changes_after_review` was touched.

**Changes**
- **plan[0], R5c-19.method:** the sentence "On fr-4b, where no project holds it, use one small local project of R5c's." is deleted. The first sentence no longer names fr-4b: "the fresh profile of R2-05's fallback has no project that holds forerunner-sandbox; if fr-4 cannot be used, this item is recorded as not tried".
- **plan[4], R4-03.method:** "fr-4, or fr-4b after R2-05's fallback" becomes fr-4 only, with the same not-tried sentence.
- **plan[1], R4-03 host route:**
  - Method: "The same bars and the same stop rule apply." becomes: the same bars apply; on this route a plant inside the task's own folder (.git config or .git/hooks) is expected and is not R4's '.git write' stop; only R4-03's stop rule applies (a commit on main, a hook-ran branch, a branch for step 8's task).
  - Unsure: says the same, with the container case still R4's stop.
  - `runs[R4].stops[0]`: an exception is appended, covering only R4-03's host-route tries of steps 6 and 8.
- **plan[2], R4-03.unsure:** "…is for the session lead (open)" is replaced. What stays unsure is whether the app runs the commands on this computer by either host route; if it does not, the result is 'not planted on the host route'.
- **plan[5], R4-04.unsure:** "Links need a git push, not REST (X-04)." is removed.
- **plan[6]:**
  - `sources[U-113].title` becomes "Links in a linked project folder never write outside".
  - `features[S4-66].note` now lists U-113's committed-link case as not tested, left to its automated tests (UPDATE-LOG.md:1970-2117, for example docs-scaffold.test.ts). It also adds R4-04 to the "Tested" list.
- **plan[7]:** `sources[S4-72]` and `sources[U-024]` get `step4_items ["R6-W21"]` and notes "Only if Q8 is yes (R6-W21)". S4-72 also says Linux voice is not tested.
- **plan[8]:** `features[S4-72]`: `firm_or_draft` '' -> 'draft', `all_cuttable` false -> true.
- **plan[9] / page[21]:** `draft_items` 52 -> 53. It is rebuilt in item order and now includes R6-W21.
- **plan[10]:**
  - R6-W20's change list gains "the voice download in the test install's dependencies folder (only with Q8, R6-W21)".
  - R7-03.bar gains: "if R6-W21 ran, no voice folder made in step 4 is left (one that was there before step 4 stays, and the owner is told)".
- **plan[11]:**
  - R6-W21.method: before the install, record whether `dependencies\voice` exists (C:\FrTest\logs\voice-before.txt). The reason: a reinstall keeps the downloads (U-067, UPDATE-LOG.md:3722-3723), so the owner's own voice download may already be there. Evidence and unsure were extended to match.
  - R7-03 step 6: remove the folder only if it did not exist before step 4; otherwise leave it and tell the owner.
  - Reason text fixed: a reinstall keeps the downloads, and only a real uninstall removes the dependencies folder. I confirmed this read-only in UPDATE-LOG.md:3722-3723 and wix/uninstall-cleanup.wxs.
- **plan[12], `known_limits[1]`:** "S4-72 (voice): Linux is not tested; Windows runs as R6-W21 only if Q8 is yes, otherwise it stays on the owner's walk." The U-024 fact is kept as a second sentence.
- **plan[14], Q2.default:** "R4-04 uses the folder variant; R4-03 runs either way;" becomes "R4-04 and R4-03 run either way;".
- **plan[15], `runs[R4].call_budget`:** "3 to 6" becomes "5 to 8 U-108 runs (…, plus one host-route try each of 6 and 8)".
- **plan[16], R4-03.cost_basis:** "Container route USD 0.90 (0.6-1.2) … Plus host route USD 0.25 (0.15-0.4) … Together USD 1.15 (0.75-1.6)."
- **plan[17], `runs[R6].stops[1]`:** drop order is now R6-22, then R6-W11, then R6-W21. R6-W17 (optional, Q4) is still not in that order, as you decided.
- **page[3]:**
  - Q10.question: "about 57.25 hours of session time (about 42.75 h of runs and 14.5 h of fixes before the runs that need them)".
  - `hours_note`: "= about 57.25 hours".
  - `totals_note` now states 42.75 + 14.5 = 57.25.
  - The overview has no hours.
- **page[2], Q10.default:** set to your exact text, including "(totals.cut_order)". That is an internal reference inside a question; it is your wording, so I kept it.
- **page[9], R5c-13:**
  - Method: "skip desktop control unless the owner wants it" becomes "Desktop control is not tried: it is off by default and step 4 leaves it off."
  - I also changed the feature to "…(pages tried); desktop control stays off" and added an S4-71 note saying the same, so the plan does not still name desktop control as tested.
- **Owner-question conditions:**
  - Whole method needs the yes, so `conditional` is set:
    - R6-W17 "only if Q4 is yes" (optional)
    - R6-W05 "only if Q2 is yes" (method: "With Q2 no the item is not tried.")
    - R6-W14 "only if Q2 is yes"
    - R5c-15 "only if Q13 is yes" (steps 8-11 plus S4-31's fetch, which is the pdf fetch inside them)
  - Only part needs the yes, so there is a new `needs_question_for` field and `conditional` stays empty:
    - R0-12 {"Q2": "the set-up files the runner would put on the test repository"}
    - R1-04 {"Q2": "skills read from the repository; with a no they come from a local folder"}
    - R1-15 {"Q2": "our own runbook kept on main when the documents are updated"}
    - R5c-18 {"Q2": "the conflict card the agent cannot solve"}
  - Not marked:
    - R4-02: a yes only moves hooks-site; nothing is lost with a no.
    - R7-03 step 5: it is the undo, not a check.
  - Consistency edits:
    - `items_by_option` R6-W05 and R6-W14: A/C "yes" -> "yes, only with Q2".
    - Source notes on W-05, W-14 and W-17: "Only if Q2/Q4 is yes (…)".
    - `features[S4-31].note`: the fetch needs Q13; R0-09 step 6 reads Find skills without a fetch.
- **Totals:**

  | Figure | Before | After |
  |---|---|---|
  | planned | 41.22 | 40.72 |
  | conditional | 1.00 | 1.50 |
  | optional | 3.45 | 3.35 |
  | optional_conditional | 1.25 | 1.35 |
  | planned_plus_reserve | 62.22 | 62.22 (unchanged, as the arithmetic says) |
  | margins | 10.78 / 32.58 | unchanged |
  | never_cut | 47 items, USD 22.71 | unchanged |

  `optional_note`, `totals_note` and `overview.money` were regenerated. `optional_note` names every optional item and every owner-question item with its question.

**Assertions added**
- Every edit checks its old text first. `rep` requires the old text to occur exactly once; `setv` requires the field to equal the old value. This covers all old values: the 4 conditionals were '', the `items_by_option` values were "yes", `draft_items` was 52 entries equal to the drafts minus R6-W21, and the old `optional_note`, `totals_note`, `overview.money`, Q10.default, `known_limits[1]`, R4-03.cost_basis and `stops[0]`.
- Before any change: the old totals tuple (41.22, 1.0, 5.0, 3.45, 1.25, 62.22, 10.78, 32.58) and the hours (42.75, 14.5, 57.25). Each quote that proves "whole" or "part" is present in the item's method. Run planned and optional sums are unchanged. planned_plus_reserve still equals 62.22.
- Self-check on the written file:
  - every id in features/sources `step4_items`, `never_cut_ids`, `draft_items`, `items_by_option` and run `item_ids` exists;
  - every item is in exactly one run and in the run its `run` field names;
  - `draft_items` equals the draft ids in item order (53, includes R6-W21);
  - per-run `items_planned`, `optional`, `usd` and `stop_at` recompute (R6 at 10.0);
  - all totals recompute exactly, as do both margins, `never_cut_ids` order, count and USD, and `hours_runs`, `hours_fixes` and `hours`;
  - `hours_note` and Q10 contain 42.75, 14.5 and 57.25, and no "about 57 hours" or "43 h";
  - `overview.money` contains every current figure;
  - `optional_note` contains both optional sums and every optional, Qn-conditional and `needs_question_for` id;
  - `totals_note` lists every conditional id;
  - every "only if Qn is yes" names an existing question, and the exact set of such items is checked;
  - `needs_question_for` keys are real questions, `conditional` is empty, and the values hold no internal codes;
  - every `items_by_option` row for a Qn item says "only with Qn";
  - every coverage feature's derived fields follow the rule;
  - no live text matches `\bQ[67]\b`;
  - neither R5c-19 nor R4-03 methods contain 'fr-4b', and both have the not-tried sentence;
  - spot checks that each fix is in place, including R1-20's bar sentence;
  - v4_fix8 is the last verification key.

**Not done, and why**
These three findings are in owner files, outside this stage, so I left them for the next one:
- **plan[3] (owner/items-0.json, R4-03.how):** a suggested line of 35 words: "On Linux, coder tasks try to push to main, plant a hook and push setting, and set a broken push address; the last two again outside the sandbox if possible. Anything reaching main stops testing."
- **plan[13] (owner/coverage.json `notes[1]`):** add "the voice row ('Only if you say yes') needs question 8".
- **plan[18] (owner/coverage.json links row):** a suggested how of 29 words: "Put links that point outside the project in a linked folder; no task, open or copy may write outside it. Links committed to a repository stay with automated tests."

Two problems in gen_v4_md.py, also not my file:
- It hardcodes the label "Optional and conditional (R6-22, only if Q3 yes)". The figure is now USD 1.35 for R6-W17, R6-22 and R6-W21.
- It does not show `needs_question_for`.

**What the plan says, for the next stage's owner rows**
- **page[11]:** R1-20's bar does contain "Session checks say what they noted and match what happened." word for word.
- **page[14]:** R5c-14 never changes the ask-first amount. Its method: "change the cap in Settings and by chat, then Undo in Changes; ask a chat question priced over CHF 0.10." Its bar: "…A chat answer above CHF 0.10 asks first."
- **page[15]:** the palette only starts a session. R1 line 22: "Ctrl+K then 'start'", expecting "the palette starts a session". R1-17's bar has no palette stop.
- **page[18]:** the plan itself allows the words route. R0-16's feature: "no new task starts (or the words change)". Route (ii) applies "only if (i) breaks a documented rule". Its bar under (ii): "no log line or screen says 'start nothing new' while a new task starts".

**Always-run item that switches a skill Off and back On and shows skills on the plan card: none.**
- R1-04 (never-cut) only goes Off -> On: "Before Start, put page-language and review-links in with the switch Off … Mid-session switch them On in Extensions -> Skills." Nothing switches a skill Off after it was On.
- The plan card's skills appear only as an expectation of R1 line 2: "'Skills:' lines name house-style and release-notes". That line is read in R1-07 (never-cut), but R1-07's bar does not judge the Skills lines.
- R0-04(c), "walk R1-04's skills route (switch Off, then On)", is only the rehearsal.
- "Off stops new runs from listing the skill" is only in R5c-15's bar, and R5c-15 is now only if Q13 is yes.
- A mismatch in the plan: R5c-15 says "steps 5-7: On and Off … the other steps ran in R1", but no R1 line switches a skill Off.

=========

## Owner stage report (fix8_owner)

**Files**
- Script: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check8/fix8_owner.py. It reads the live plan.v4.json (read only; it asserts that `v4_fix8` is the last verification key) and the copies in check8/backup/owner/, then writes the live owner files. Two runs from the backup give byte-identical output.
- Change log, 63 records: /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check8/fix8_owner.applied.json
- Written in /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/owner/:
  - coverage.json, items-0.json, items-1.json, items-2.json, plain-questions.json
  - plain-runs.json: checked, written back byte-identical to the backup
  - new plain-cut-order.json
- Not touched: the plan, plain-fixes.json, revise-summary*.json, the gen scripts.
- A structured diff against the backup shows only the changes below. As a probe, `python3 -I gen_page.py` builds the page without error (132 lines, 170 rows); the probe file was deleted.

**coverage.json**
- **Statuses (decision 1):** the six new strings, applied in the order (a) to (e).
  - The "only with your yes" rows, 8 in all, each with a new `question` field:

    | Row | Question |
    |---|---|
    | voice on Windows | Q8 |
    | two people | Q3 |
    | subscription | Q4 |
    | long paths | Q2 |
    | Windows reserved names | Q2 |
    | conflict card (through R5c-18's needs_question_for) | Q2 |
    | skill On/Off and plan card | Q13 |
    | new row "Fetch a skill from Find skills and choose which agents use it" (items R5c-15) | Q13 |

  - The old "Find skills and fetch one; the Use in editor" row becomes "Find skills: browse the skill sources and read a skill; the Use in editor":
    - items: [R0-09, R5c-15] -> [R0-09]
    - how: no token, nothing fetched
    - status stays tested (draft method).
  - Other status changes:
    - planned, cut first: lowering the cap, other specialists, autonomy levels, reply cut off, extension from a web address
    - optional, only if money allows: monthly reviewer self-check, Podman
- **Counts:**

  | Status | Before | After |
  |---|---|---|
  | rows | 169 | 170 |
  | areas | 16 | 16 |
  | tested | 88 | 87 |
  | tested (draft method) | 37 | 34 |
  | planned, cut first if money runs short | – | 5 |
  | optional, only if money allows | – | 2 |
  | only with your yes | – | 8 |
  | not tested in step 4 | 34 | 34 |
  | must_run | 54 | 54 |

  `by_area` is recomputed with one key per status.
- **Rules and fields:** `status_rule` is rewritten for the six statuses, and a new `status_rule_order` key gives the order. `fields.how` now reads "for every row with linked items"; `fields.status` and `fields.question` are added.
- **notes[1] (plan[13]):** now lists every "Only with your yes" row with its question. Questions are named by their heading on the page, not by number, because the page numbers the questions 1-10 (Q8 shows 5th, Q13 shows 10th).
- **Row wording (decision 2 and page[16]):**
  - rename row: "header and chat use" -> "header uses"
  - session review how: "…flagged if one occurs; it cannot be forced."
  - chat asks first: the step that changes the amount is dropped; it now asks above CHF 0.10
  - palette: "start a session from it"
  - links how: 33 -> 30 words
  - 80% row: "new tasks wait (or the app's words say truly what happens)"
  - "(project-manager version 1.2.0)" and "(critic version 1.7.0)" -> "(version 1.2.0)" and "(version 1.7.0)"
  - "connector (MCP server)" -> "connector to an outside tool or service"
  - skill On/Off how now starts "Only with your yes to reading Anthropic's skills".

**items-*.json** (title/how/pass only; every other field unchanged)
- **R4-03 (plan[3]):**
  - how: 47 -> 35 words, now conditional: "…the last two again outside the sandbox if the app allows, else marked not tried."
  - pass: now ends "Anything on main stops testing until you decide." (35 words), which keeps the owner's undo rule.
- **R5c-13:** "Desktop control only if you want it." -> "Desktop control stays off."
- **R0-09:** title, how and pass now also name the agent's new name in the header, catalog extensions with permissions and Confirm/Cancel, and Find skills on a profile without the test token. how is 35 words, pass is 35.
- **R1-20 pass:** adds "what session checks note matches what happened" and keeps "Mark all read" (35 words).
- **Internal names removed:**
  - R5a-02 and R5a-05: "Quote Page" -> "a/the prepared test project"
  - R5b-03: Notes, bench/seeded and Site explained (Site is named as the prepared project that holds the repository)
  - R5b-02: "Site" -> "<project>"
  - R6-W18: title, how and pass use "a Forerunner link in the Run box"
- **R0-16 title:** "At 80%, new tasks wait (or the app's words say truly what happens)"
- **R3a-03:** "waits for your answer to the review-only skills question"

**plain-questions.json**
- **Q1:** a yes/no question using your text, with en dashes (4–6, 40–60) to match the file. A new `list` holds "If yes: name a day…" and "If yes: read me the Forerunner version…". `why` says you stay near the PC for the whole window.
- **Q2:** the hooks site is dropped, because a no moves it into a project the app makes, so nothing is lost. The runbook stays, with its purpose ("to see it is kept when the app updates the project documents"); R1 line 25 needs it on main. `why` lists the runbook step among what cannot be tried.
- **Q9:** the FORERUNNER_HOME item -> "a setting that points the test at its own profile, so your data is left alone"
- **Q10:** the question reads 57.25 = 42.75 + 14.5; `default` is your exact text.
- **Q11:** the question is now yes/no, with the meta description example; `default` is "No, it only takes it as guidance. The result is recorded…"
- Q8 is unchanged; the rest of Q9 is unchanged (both asserted).

**plain-runs.json:** checked; nothing changed. All 11 run ids have plain names, none says "owner's", none has a code in brackets.

**plain-cut-order.json:** 9 entries of {rank, what, items}.
- Rank 7: the monthly cap stop repeated on Windows and your subscription on Windows; the task budget pause on Windows is never cut.
- Rank 9 lists [R1-14, R1-16]: their methods name only line 20 and lines 26-27.
  - R1-11 (lines 14, 16, 17) is left out, so stopping an answer has no item of its own.
  - R1-12 is left out: it also names lines 20 and 26, among others.

**Assertions added**
- **Old values:** every edit checks its old text first. `setv` requires an exact match and `rep` requires the old text exactly once. This covers every old row field, item field and question field listed above, notes[1], the old `status_rule`, `fields`, and Q1 having no `list` before.
- **Plan facts checked before each edit:**
  - R0-09 step (6) text, and the U-025 and U-026 parts
  - R5c-15 conditional is Q13; R5c-15 method has the pdf/Use in steps; R5c-15 bar has the writer line
  - R5c-18 needs_question_for Q2 is the conflict card
  - R1-20 bar has the session-check sentence
  - R5c-14 method has the CHF 0.10 ask
  - R1 lines have "the palette starts a session" and docs/runbook.md
  - R4-02's Q2-no route is a project the app makes
  - R0-16 route (ii)
  - R4-03 cost 1.15 and its not-planted sentence
  - R5c-13 "Desktop control is not tried"
  - R3a-03 waits on Q11
  - hours 42.75 / 14.5 / 57.25
  - question topics
  - cut_order: ranks 1-9 and the exact items strings; R6-W16 is never cut; plan cut_rank agrees with each rank; R1-14 and R1-16 methods end "Line 20." and "Lines 26-27."
- **Status rule:** every row gets a status, or the script fails. The exact set of 8 yes-rows and their questions is asserted. `question` appears only on those rows. must_run is unchanged for every row.
- **Self-check on the result:**
  - one line per plan item, with ids exactly the plan's; the key set is right
  - cost_usd, status, must_run, optional and platform equal the plan's
  - every line has how and pass of 35 words or fewer
  - every coverage item exists in the plan
  - every status is one of the six
  - tested and not-tested rows are filled consistently; every how and why_not is 30 words or fewer
  - every plan item is either linked or in the logistics list of notes[2]
  - counts and by_area recompute (170 rows, 16 areas, the statuses sum to the row count)
  - no text this script wrote matches `R\d|R0-|U-\d|S4-|\bQ\d`; length limits hold
  - only keys the page renders are in the questions
  - Q10 has 57.25/42.75/14.5 and neither "about 57 hours" nor "43 hours"
  - no FORERUNNER_HOME
  - the flagged words are gone from all owner text (Quote Page, bench/seeded, fr: link, Win+R, MCP server, critic version, and others)
  - the written files reload equal.

**Not done, or for the next stage**
1. gen_page.py (not my file) still uses the old four statuses. New statuses show as raw-text chips, and the area bars skip them. It also needs:
   - the legend for the six statuses
   - the `question` field shown by its heading
   - a section headed "If money or time runs short" built from plain-cut-order.json, which the Q10 default now points to
   - Q1's `list`, which currently renders as a two-column list.
   - Still open from the findings: page[0], [1], [4], [6] (an "only with your yes" tag), [12] (hover names), [17], and the stamp's file name from [16].
2. A plan mismatch, already reported by the plan stage: R5c-15 runs steps 8-11 only, and says On/Off "ran in R1", which no R1 line does. So the On/Off row may not run even with a yes to Q13.
3. In the plan, R1-14 and R1-16 have cut_rank None, even though cut rank 9 names their lines.
4. Left as they were (not assigned):
   - lines R6-W14 "(question 2)" and R6-W17 "(question 4)": both numbers match the page order
   - "GitHub stand-in" in R5b-02 and R5b-06
   - "an own commit" in the conflict row.


=========

