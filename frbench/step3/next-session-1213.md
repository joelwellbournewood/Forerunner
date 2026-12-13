## Status at 2026-12-13 HH:MM UTC (F8 and F7 merged; F24 being fixed)

**Head: this status note**, on top of bab6c454. Work resumed at 05:10 UTC on 13 Dec after the
weekly reset (no allowance reading from the owner yet this week). F8 and F7 were merged and
pushed at 11:57 UTC; CI_LINE

- **F8 (merged 38c776e7; ADRs 0112, 0107 and 0003 amended; U-103).** Cause: the brief of the run
  that goes on (`whereTheLastRunStopped`, packages/runtime/src/session/task-context.ts) carried
  only the newest stopped run's note and files (after a hard stop, nothing) and never the pages
  read; the page reader's cut note was false ("2048 KiB"). Now it lists what every run that
  stopped since the task last finished did (pages with the parts read, failed pages, searches,
  notes or last words, files changed) inside the data fence; the researcher writes its answer
  file early and grows it; `web_fetch` reads a long page in parts of 12,000 characters under a
  true note with an `offset`, and a later part reads as one in the session log and the drawer.
- **F7 (merged bab6c454; ADRs 0112 and 0107 amended; U-103).** Cause: dropping the web_search
  offer voids the prompt cache, but the loop priced that call as cached (task Q's wrap-up wrote
  77,312 tokens, USD 0.2030, against a reserve of about a third), and the reserve was fixed at
  the first call. Now a call whose tools differ is priced with nothing cached; the offer stands
  while the drop, priced at the next call's size (`largestStepTokens` included), fits below the
  line; the line is the cap less the larger of the first reserve and two steps at today's size
  (`lineAtStep`), the steps priced as cached reads. Words: "keeping at least CHF X to finish";
  the wrap-up line names the line that applied. Cost: a file-writing research task needs about
  CHF 0.47 for web search on an API key (owner told; default stands unless they object).
- **How:** each red-first, two independent reviewers, fixup, recheck (F7 needed two fixups: an
  untested price term, and three sentences that promised the drop always comes before the
  wrap-up; they now say "usually"). Merge: both 2026-12-13 amendments kept in ADRs 0112 and 0107,
  one U-103 entry, and the promise that a run can still write carries the condition the recheck
  found. Every suite on bab6c454 (11:06 to 11:57): pnpm check 7562 passed, 7 skipped; UI 166
  files, 2414 tests; integration 30 passed, 99 skipped; e2e 28 passed, 1 skipped; long-TMPDIR
  path tests 131 passed.
- **Known limits (low impact, in the docs):** one step that reads several times more pages than
  all before it, on a small budget, can still stop a run at its budget (pre-existing, rarer now);
  a five-minute page read just before the wrap-up can do the same; the first-step case pins
  drop <= wrap-up, not the documented example exactly; F8 nits (the room under the 4,000-token
  cap is thin for addresses over about 270 characters; "from character 0" could read "from the
  start"; the schema test checks 16,001, not 15,001).
- **F24 (in progress).** Mapped at 10:47 by four readers, each checked by a skeptic
  (/tmp/frbench/step3/f24-understand.json on this machine; summary here). The critic saw (a) and
  (c) and filed them info or low (only medium blocks; an accept stores findings wontfix, hidden
  from the row and drawer); it never read the house-style skill for (b) (it gets a worker-worded
  listing of the critic's own skills, never the task's; critic.md never mentions skills), and the
  planner wrote criteria that froze the files against the skill. holdFolder's rewrite note is
  free text (marker checks only, five names, size and mtime), and holdFolder can delete a
  pre-existing file past its 5000-file cap (proven in scratch). Fix in three parts, each
  red-first with two reviewers, fixup and recheck: A `fix/f24-tests-write` (a test run that
  writes into the project is a code finding, medium for the task that changed a test or the
  rewritten file, low otherwise; files put back; no deletion past the snapshot; package test
  scripts watched; the drawer shows the list), B `fix/f24-review-skills` (the review carries the
  text of the task's skills, fenced, and the person's notes; a verdict per skill is required;
  the person's skills and notes come before the plan's wording, in the critic, worker and
  planner prompts: owner default, overrulable), C `fix/f24-accepted-notes` (an accepted review's
  points show on the task row and in the drawer; an accept no longer hides a restated high).
- **Next in step 3:** join F24 (A, B, C), then F18, F15, F13, F6, F3, F1, F25, then the eight
  fixes and seven rough edges (section of 2026-12-09 22:56). Before the final check: what GitHub
  sends for a strict branch-protection "head branch is not up to date" refusal (F19 nit).
