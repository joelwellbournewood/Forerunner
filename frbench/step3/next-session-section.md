## Status at 2026-12-10 HHMM UTC (step 3 started; F19 and F20 fixed and merged)

**Head: this status note**, on top of d54587d2. The owner read 84% at 10:23 UTC on 10 Dec, so
step 3 started at 10:24 in small pieces, each forecast before it starts, stopping before the
owner's 92% line. The first piece (F19 and F20) was merged at 15:57 UTC; a Windows fix for it (d54587d2) followed
at 16:3x. CI_LINE

- **F19 (merged 2e790b34; ADR 0111 amended; U-102).** Cause: `hostRefused` in
  packages/runtime/src/loop/merge.ts mapped any refusal matching /modified|head/ to head_moved,
  and GitHub answers 405 "Base branch was modified" right after another merge into main. Now a
  refusal while GitHub's head is still the reviewed head ("Base branch was modified", 409 "Head
  branch was modified", 405 "Pull Request is not mergeable" while GitHub recomputes) is re-read
  and retried for about 15 s. A real head move is still head_moved; GitHub reporting mergeable
  false is a conflict naming its files. If GitHub is still not ready the record is host_updating:
  "GitHub was still updating #67 after a change to main: press Merge on the Overview in a
  moment." (or "GitHub did not merge #67 yet: press Merge on the Overview in a moment, or merge
  it on GitHub."), the Overview keeps Merge, no card. The session log says the row's words. Stop
  all and Quit end the wait (an out-of-session merge registers with the kill switch); in a
  session the waits end inside the session's time.
- **F20 (merged e7468447; migration 0016 task.skills_seen; ADR 0124 amended; U-099 steps 20
  and 21).** Cause: every reader treated task.skills (named by the plan) as fixed. Now the task
  stores what the planner was shown (`change_card.skills_shown`, else what is on at Approve); a
  skill fetched or switched on for the task's specialist later (also while the plan card waits)
  joins the next Start or Redo, the "Skills for this run" line, the drawer, the card and the
  Start figure; a skill the planner was shown and left out stays out. If the skills read fails
  at Approve, skills_seen stays NULL (no false joins). Tasks stored before 0016 read their list
  alone; 0014 is in no tagged release, so no released user has such tasks.
- **Windows fix (d54587d2).** CI on e7468447 failed two Windows jobs (6 cases in
  packages/runtime/test/skills-late-join.test.ts, 2 F20 cases in
  apps/ui/test/real-daemon-skills.test.ts). Cause: packages/runtime/src/skills/record.ts cut a
  skill's source at 80 characters with no mark, and Windows temp paths are longer, so the line
  read "...\kite-s at 1376a8f". Now `skillPlaceWords` keeps the last 79 characters after "…" (the
  repository and folder stay readable), used by the run line and `skillWhereWords`. Reproduced on
  Linux with a 67-character TMPDIR: red before, green after.
- **How:** each fix red-first, two independent reviewers (behaviour; red-first and rules), one
  fixup (all must-fix items plus three small ones), an independent recheck that reverted each
  fix and saw its tests fail. Every suite on the merged tree here (15:32 to 15:57): pnpm check
  7512 passed; UI 166 files, 2412 tests; integration 30 passed (Postgres and Docker files
  skipped); e2e 28 passed.
- **Set aside (low impact):** host_updating is not retried by itself in automatic mode; the
  watcher's poll can be held about 15 s; a branch-protection "head branch is not up to date"
  refusal also waits 15 s and then says "GitHub did not merge #N yet" (check what GitHub sends
  for strict protection before the final check); a waiting merge counts as a run in Stop all's
  count; F20's plan-card figure for a late skill has no failing-without test; a skill joined late
  and then unticked disappears with no line.
- **New finding F25 (medium, pre-existing):** when a chain stops at #N, `mergeApproved` gives
  every later record "#M builds on #N, which is not merged yet", even one that does not build on
  #N (packages/runtime/src/loop/merge.ts).
- **Next in step 3:** F8/F7 (a research task cannot finish in its budget; cache breaks at the
  wrap-up line; Continue restarts from nothing), F24 (the reviewer accepts misses; with
  W8j-lce-critic-skillread), then F18, F15, F13, F6, F3, F1, F25, then the eight fixes and seven
  rough edges (section of 2026-12-09 22:56). About 44 h of step 3 left.
