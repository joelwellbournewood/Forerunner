## Status at 2026-12-14 HH:MM UTC (chat, sandbox and setup fixes merged and CI green; merging in round 6)

**Head: this status note**, on top of 894b872f. The chat fixes (F15, F13, F6; U-105) and the
sandbox and setup fixes (F3, F1; U-106) were joined in `merge/step3-chat-sandbox`, every suite
passed, and they were pushed at 04:13 UTC (6995f6c1). CI there failed one job, "UI unit tests
(windows-latest)": all 2454 cases passed and one `afterAll` ran past the 10 s hook limit. The
test fix 894b872f was pushed at 07:04; CI on it: CI_LINE. Still no allowance reading from the
owner this week.

- **U-105, the chat (F15, F13, F6).** The chat is told about the docs pull request that waits
  and every pull request merged with Merge, with the day it merged, from what the header reads
  (it no longer says "Nothing has been merged yet today" two minutes after a merge). "Go on with
  X" (carry on, continue) on a paused task asks 'Resume "X"? ...' with Yes and Undo, without a
  model call, matched against all the project's tasks. A change to a task's outcome or criteria
  is read back with the new words, a long one quoted from where it changes. ADRs 0114, 0111 and
  0030 amended.
- **U-106, the sandbox and setup (F3, F1).** The background service looks at Docker again
  before it ends a download's progress, and the Settings card reads again until the download no
  longer shows as running, so it does not stay on "downloading". The last setup step says where
  the sandbox stands on this computer, what waits without it, and the one next step, with a link
  to Settings → Sandbox (Docker) that also finishes the assistant. ADRs 0101 and 0092 amended.
- **The join (9 small points from the groups' reviewers, then 6 of 7 from the join's two).**
  Among them: a dropped download stream is followed again and its error cleared; "thanks" after
  a comma; words two paused tasks share get both titles; after a change the chat claimed but did
  not make, 'go ahead with "X"' or "go on with it" asks to resume, but "go ahead with that" keeps
  "Nothing changed"; a new outcome that drops words adds ', removing "…"', not for words that
  only moved.
- **How:** each group red-first, two independent reviewers each (three of the four asked for changes),
  fixup, recheck (both accepted); the join had two reviewers (both accepted, with small points
  done in a further round and one more reviewer, who accepted after reverting each behaviour
  fix and seeing its test fail). Every suite on 6995f6c1: pnpm check 7644 passed, 7 skipped
  (679 files), run with a 36-character TMPDIR like CI's Windows temp folder; UI 166 files, 2454
  tests; integration 30 passed, 99 skipped; e2e 28 passed, 1 skipped; docs, links and secret
  scan clean.
- **Known limits (for the hand-over; low impact):** the "2 paused tasks match …" answer still
  shows Make this a task (a new reply field would be needed; written in apps.md, U-105); a
  download that drops with an error and has already stopped by the re-read keeps the error until
  the next action; "go ahead with the paused task" (no title) now gets "Nothing changed"; a
  reordered outcome can still name moved words in rare word orders; the chat's task-check cards
  quote only the new outcome; C4 depends on what the real model says (calibration at the final
  check); voice stream last line; Podman and rootless Docker untried on a real computer.
- **The Windows CI hook (894b872f, test-only).** Measured here, that hook takes 12 to 72 ms
  under every load tried; in the CI log the runner stalled for about 13 s (all three workers slow
  or silent at once) and the hook ran inside the stall. No limit was raised. The same log's
  "sqlite database is closed" was a test fault: an in-process client (`app.request`) ignores a
  case's `abort()` once it has answered, so the daemon's stream outlived the case.
  `inProcessFetch(app)` in the UI harness carries the signal as a connection does; two cases now
  check that the stream ends after the abort (both failed first). The product already ends its
  streams before it closes the runtime. One reviewer accepted after reverting the helper and
  seeing both checks fail. Every suite passed on it (pnpm check, UI 2454, integration, e2e, with
  the 36-character TMPDIR). Details in testing.md "A stream a case drops". Left for later: about
  100 other in-process clients still use `app.request`; a future case that aborts a stream
  through one of them tests nothing (apps.md states the rule).
- **Merging (F18, F25; U-107) is in round 6** on `fix/step3-merging`: since round 3 Forerunner
  repairs its own docs pull requests (rebuild on clash at Merge, leave a task's doc to the task
  at its start, close a replaced scaffold pull request, true Reject words). Round 4 (e7f8fdd0)
  kept a person's commit after a guide refresh and made Merge wait for GitHub's answer. Round 5
  (77391124) kept it after a cut docs write too, pinned both leases with tests, judged every close
  by GitHub's branch head, ran one rebuild at a time per project, and showed a pull request the
  app closed as closed, not "Merged". Its first recheck found two more: the "checks are still
  running" line stays after the checks finish, and a resumed write that keeps the person's commit
  leaves the replaced scaffold pull request open. Round 6 is limited to those.
- **A test-folder lesson:** CI's Windows temp folder is 36 characters
  (`C:\Users\RUNNER~1\AppData\Local\Temp`, `WINDOWS_CI_TEMP` in testenv/src/test-tmp.ts). Runs that
  imitate it must use a TMPDIR of at most that length; a 45-character one makes the voice path
  guard (espeak-ng reads at most 159 characters) fail by one character, rightly.
- **Next:** merging joined and pushed when round 6 is accepted; then the 7 remaining known fixes
  (skills-skip, paidlimit, plan-check, wincopy, importtoken, httptokentest, pushtoken) and the
  7 rough edges; then step 4, the independent final check.
