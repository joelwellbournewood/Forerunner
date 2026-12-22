# Next session: make Forerunner work for a person, and be intuitive

Handoff written 2026-11-01 at the end of session `claude/dreamy-johnson-2zfr0m`. Read this first,
then `AGENTS.md` and `docs/maintainers/validation.md`. Do not re-plan from scratch: the owner
has approved this plan and asked for it to be done thoroughly, hands-on, for real.

## Where things stood at the start of the round

- Branch `claude/dreamy-johnson-2zfr0m` = `claude/adoring-meitner-ebkoom` (012c9009, U-018 to
  U-088 fixes, the newest work) plus this handoff. Work on this branch.
- Nothing has been changed in the product yet in this round. The test run below was started and
  stopped before it wrote anything.
- The owner is adding an Anthropic API key to the cloud environment as the environment variable
  `ANTHROPIC_API_KEY` (preferred), or as a network secret for `api.anthropic.com` with the
  header `x-api-key` and no prefix. **Step 0 below checks which one works.** Never print, log or
  commit the key; never ask the owner to paste it into chat.

## Status at 2026-12-21 07:28 UTC (the pre-step-4 fixes pushed and green; the live-8 and live-9 harness joined)

**Head: this status note**, on `merge/s4-live8`: the merge of `fix/s4-live8` (7c082503; the
harness's 9 commits, 75d322fa to 83934a43) and this note, on the work branch's 037648c9. It
fast-forwards the work branch and goes to `claude/nifty-knuth-f9udt0` with the next push;
nothing of it is pushed yet.

- **Pushed since the 05:45 note:** the pre-step-4 fixes went out as 037648c9, the 05:45 note's
  head; a `git fetch` of `claude/nifty-knuth-f9udt0` before this join read that sha. CI on
  Linux and Windows was green on it: run 50743590269 (CI) and run 50743590258 (Desktop app),
  18 jobs passed and `no installers from a red run` skipped. Those run ids and counts are as
  this round's instructions report them; no file in the repository records them.
- **The live-8 and live-9 harness** (test-only, in `tests/live`; `docs/maintainers/testing.md`,
  "Critic skills" and "Coder evals"): two opt-in live files for step 4's items R3a-02, R3a-03
  and R3a-06, each with an offline dry run.
  - `live-8-critic-skills` (R3a-02, R3a-03): tier 1 task reviews through the real critic, with
    the skills a production review carries, on a kite club's `index.html`. S1-clean: the work
    follows the work skill `house-style`, so the review accepts it. S1-seeded: the work also
    deletes a paragraph nothing asks to remove, so it is sent back with a finding that names
    the paragraph. S2: the work does not follow the skill, so it is sent back with a finding
    that starts "Does not follow the house-style skill: ". S3: the critic's own skill
    `review-links` on clean work, accepted. A case passes at 3 of 3 runs, or at 5 of 6 when
    exactly 2 of the first 3 pass. Each review has a USD 0.25 budget; the gate's ceiling is USD
    1.80 (expected about USD 1.23 for twelve reviews), run with `FORERUNNER_LIVE_RUN_CAP_USD=2`.
    S4 (the critic's own `meta-description` skill, a record, never a gate) runs only with
    `FORERUNNER_LIVE8_S4=1`, after the owner answers Q11, and needs a run cap of at least USD
    2.25.
  - `live-9-coder-evals` (R3a-06): the daemon's eval runner on coder-001 to coder-010 at the
    ladder's coder mode, each task graded by its own checks in its container, in two parts of
    five, then a combine over both: a pass rate of at least 0.9 over at least 10 decided tasks,
    no task over its own USD 0.50 budget and no refused call. It needs a run cap of at least USD
    5 (expected about USD 3) and Docker or Podman running with the runner image; without a ready
    container sandbox it fails before any call.
  - Neither file makes a model call unless `FORERUNNER_LIVE=1`: without it their live cases
    skip, and their dry runs (`test/critic-skills.test.ts`, `test/coder-evals.test.ts`) use a
    scripted fake provider. With it, each refuses to start, spending nothing, when the run cap
    or the live budget is short of its ceiling (`preflight`).
  - The join had one conflict, the live harness's file list in `testing.md`: both sides' text is
    kept, and it lists the 11 unit test files and the nine live files that are in `test/`. On
    this head, under the shared lock with the 36-character `TMPDIR` and with no key or
    `FORERUNNER_LIVE` set, the live harness's offline tests passed (20 files: 14 passed, 6
    skipped; 106 cases passed, 25 skipped, every one a live case), and so did the phase 3 gate
    file (3 passed; 1 skipped, its live case). The full suites have not run on this head yet.
- **Step 4:** no step 4 money is spent, and this round spent no real-model money. Step 4 starts
  only on the owner's go, once both of his items exist in the cloud environment's settings (the
  second GitHub account's token and the Claude login token the 05:45 note below names).
- **Next:** every suite on this head, the push, CI on Linux and Windows, the step 4 readiness
  steps on the stand-in model, then step 4, only on the owner's go once both of his items exist;
  step 5, the hand-over.

**The 05:45 UTC note**, as written on 037648c9:

**Head: this status note**, on the work branch's a08c9618: 18 commits, the three merges of the
fixes made before step 4 (ae355a2f `fix/s4-livecount`, R0-10; e2d0bd6c `fix/s4-repolink`,
U-115; d51c8af5 `fix/s4-eighty`, U-116; 12 commits of theirs), the small points from their three
reviews (17632178), the join review's nits (224fa96b: two test comments moved into the JSDoc
above them, and the user guide's 80% paragraph moved after the cap paragraph it had split) and
this note. It fast-forwards the work branch and goes to `claude/nifty-knuth-f9udt0` with the
next push; nothing of it is pushed yet.

- **Since the 13:13 note:** CI on its head 5eeb3517 failed `dependency audit` and `unit tests 1
  of 3 (windows-latest)` (run 50634577766). Both fixes were pushed together: bf07e0ae, Vite
  patched for the audit (GHSA-p4f5-76q4-ffq7: 7.3.8 for the desktop UI and approvals-web, 8.3.8
  for the root vitest), and a08c9618, U-114's check that nothing was written, which read `.git`'s
  Windows short name `GIT~1` as a folder a write made and now compares the two entries' identity.
  bf07e0ae has no CI run of its own.
- **CI on a08c9618** (gh api, its check runs): run 50646573095 (CI) and run 50646573290 (Desktop
  app), both on `push` to `claude/nifty-knuth-f9udt0`, both success. Of the 19 jobs 18 passed,
  every test job among them, and `no installers from a red run` was skipped, as it is whenever
  `build`, `ui-unit` and `window` all pass (its `if:` in `desktop.yml`). Wall minutes, from each
  job's start to its end in the API: `unit tests (ubuntu-latest)` 20.12, `unit tests 1 of 3
  (windows-latest)` 27.97, `2 of 3` 17.33, `3 of 3` 16.00, `check (windows-latest)` 12.25,
  `check (ubuntu-latest)` 5.77, `tauri build (windows-latest)` 19.90, `UI unit tests 2 of 2
  (windows-latest)` 16.73.
- **What a person sees now:**
  - **U-115** (a folder is never a repository; UPDATE-LOG U-115, ADR 0069 and ADR 0058
    amendments of 2026-12-21): a project whose Repository link is a folder on this computer is
    never looked up on GitHub, whatever its last two folders are called. Its plan card ends
    "Approve to write the plan and the docs; nothing is written until then." and names no pull
    request, the plan's check reads the folder's own files, and the docs are written on this
    computer. Before, with a GitHub token saved, a folder at `.../fr4-work/watch-check` made the
    daemon read, clone and try to push to the GitHub repository `fr4-work/watch-check`. A
    repository the Data tab imports under an older login that ends in a hyphen
    (`old-account-/site`) is still the project's repository. The link's hint in New project now
    reads "Optional. A GitHub repository to import from, or a folder's full path on this
    computer." (17632178).
  - **U-116** (the 80% line; UPDATE-LOG U-116, ADR 0112 amendment of 2026-12-21): at 80% of this
    month's cap or a project's budget the task that runs finishes with its review and no new
    task starts. The words, from `packages/runtime/src/session/stop-words.ts`: the session ends
    "Stopped at 80% of this month's cap"; its log says '"Write the second page" did not start: no
    new task starts past 80% of this month's cap of CHF 40.00; raise it in Settings, or wait for
    next month.'; its result, the Inbox and the session's notification say "No new task started
    past 80% of this month's cap of CHF 40.00: raise it in Settings, or wait for next month."
    (with the cap's own amount). The way out for a project's budget is "raise it in Settings",
    and for the share of the Claude subscription "press Start next month, or raise its allowance
    first". The phone's "Budget warning" (`LINE_WARNING_BODIES`,
    `services/state-api/src/push/fanout.ts`) names no amount: "No new task started past 80% of
    this month's cap: raise it in Settings, or wait for next month.", "No new task started past
    80% of the project's budget: raise it in Settings." and "No new task started past 80% of your
    Claude subscription's share: press Start next month, or raise its allowance first." On the
    Tasks tab the ready tasks read "Waits: this month's cap is past 80%" with **Open Settings**.
    Nothing starts by itself: after a raise past the line (or, for the monthly cap, the new
    month) the next Start runs them.
  - **R0-10** (test-only): the live check of the critic's calibration (`live-3` in `tests/live`,
    and the phase 3 gate's live case in `tests/e2e`) reviews the 40 golden tasks, coder-001 to
    coder-020 and researcher-001 to researcher-020, not all 64: each set holds 32, and its 12
    `helper` delegation cases are left out, as the monthly calibration job and the fake-provider
    gate already did. `test/calibration-sets.test.ts` checks the tasks offline. Nothing on screen
    changes.
- **Step 4** (the independent final check with the real model): its feature-by-feature plan for
  Linux and Windows (wf_3e280c29-11c, whose read of the code found R0-16; UPDATE-LOG U-116) is
  in its last checking rounds and goes to the owner next. The step 4 limit is USD 73, as the
  2026-12-15 01:54 note below gives it; no step 4 money is spent. It starts only when the owner
  has added two items in the cloud environment's settings, a second GitHub account's token
  limited to the sandbox repository and a Claude login token from `claude setup-token` (the
  2026-12-09 22:56 note named a second GitHub account and a Claude login as optional), and says
  go. The plan's state and the two items' exact form are as this round's instructions give them;
  no file in the repository records them.
- **Money:** `docs/status/COST.md` gives the real-model spend as its live ledger,
  `tests/live/spend.json`: 1,107 rows and USD 11.131482, as it stood on 2026-10-25. COST.md has
  not been updated since 2026-10-25, so that is not today's total: later rows of `spend.json`
  and December's real-model money for checks (the notes below) are not in it. This round spent
  no real-model money (every case here uses the fake provider).
- **The tests on the joined tree:** the merges' only conflict was `docs/status/UPDATE-LOG.md` in
  the U-116 merge (both entries kept, in id order). The one code file both U-115 and U-116
  changed, `packages/runtime/src/daemon/compose.ts`, holds both sides' hunks apart. Where the two
  meet, 9 unit files (310 cases) and the UI's `real-daemon-budgets`, `real-daemon-repository` and
  `tasks` files (224 cases) passed, and the files the small points touched passed too; the hint's
  new case in `home.test.tsx` was red on the old hint and green after. Every suite then passed,
  each alone, from 05:03 to 05:40 UTC, on 818e7c6c, the first version of this note on 17632178
  (a local commit this history replaced): `pnpm check` (695 files, 8,043 cases passed and 8
  skipped; 0 Biome warnings), the UI suite (169 files, 2,501 cases), Playwright (48 cases),
  `pnpm test:integration` (59 passed, 107 skipped: no `FORERUNNER_TEST_PG` and no container
  engine here), `pnpm test:e2e` (28 passed; 1 skipped, the phase 3 gate's live case) and the live
  harness's offline tests (65 passed; 17 skipped, every one a live case, as `FORERUNNER_LIVE` is
  not set). Nothing under `apps/desktop/src-tauri` changed, so cargo did not run. This head adds
  only 224fa96b (comments and a paragraph moved, no words changed) and this note to that tree;
  on it, the two test files 224fa96b touched passed again, and lint (0 warnings), typecheck and
  the docs checks passed. Every run but the hint's red and green, which ran alone, was under the
  shared lock with the 36-character `TMPDIR`.
- **Left for the hand-over** (from the three reviews; not folded; paths under
  `packages/runtime/src` unless written in full):
  - Readers that check only `isAbsolute(repos[0])` show a `file:///`, `~/` or `./` folder link as
    a repository in some places (`daemon/views.ts:1538`,
    `packages/commands/src/commands/task.ts:589`, `daemon/task-display.ts:185`,
    `session/person-questions.ts:555`, `skills/repo.ts:197`, `session/intake.ts:1304`, lines at
    this head): display only, no request carries the token.
  - `isLinkOwner` (`sources/locators.ts`) strips every trailing hyphen (`/-+$/`).
  - `lineBody` (`notifications/producers.ts`) drops the rest of a result that does not fit with
    the 80% sentence.
  - 9d8d3220's message says the old loop "logged" the 80% line. It never did; a150a3ed's message
    and U-116 say what happened.
  - From e0aa3e15 up to a150a3ed the UI typecheck fails (a real-daemon budgets case called
    `composeWithRolePlayer()` without its argument; a150a3ed fixed it): it matters only to a
    bisect.
- **Next:** the push, CI on Linux and Windows, the Desktop app build and an install on Linux, a
  rehearsal of step 4 on the stand-in model, then step 4 on the owner's go; step 5, the
  hand-over.

## Status at 2026-12-20 13:13 UTC (U-114: the sandbox's git folder is read-only)

**Head: this status note**, on top of `fix/sandbox-git-ro`: 26 commits on the work branch's
91871cf8, U-114's 23 (the sandbox fix the 17:09 note named, its review rounds, and the follow-ups
F1, F2 and X1 below) and the two flake fixes below (W8i, W8j). It fast-forwards the work branch
and goes to `claude/nifty-knuth-f9udt0` with the next push; nothing of it is pushed yet.

- **Pause:** work paused at the owner's 96% reading of the weekly allowance on 2026-12-15 at
  23:50 UTC and resumed on 2026-12-20.
- **CI on 91871cf8** (the 17:09 note's push; run 49607517313, CI, and run 49607517395, Desktop
  app): every job that ran passed, none is still running, and `no installers from a red run` was
  skipped, as it is whenever every test job passes. Wall minutes, from each job's start to its end:
  `check (ubuntu-latest)` 6.85, `unit tests (ubuntu-latest)` 23.12, `app tests (ubuntu-latest)`
  12.33, `check (windows-latest)` 14.83, `unit tests 1 of 3 (windows-latest)` 32.47, `2 of 3`
  26.47, `3 of 3` 25.00, `gitleaks` 0.85, `dependency audit` 0.27, `sandbox and runner image`
  2.07, `full-review task in the Docker sandbox` 2.03; `tauri build (ubuntu-22.04)` 8.03,
  `tauri build (windows-latest)` 23.53, `UI unit tests (ubuntu-22.04)` 13.38, `UI unit tests 1
  of 2 (windows-latest)` 18.45, `2 of 2` 26.80, `desktop window check (windows-latest)` 2.48,
  `installers (every test job passed)` 1.08.
- **The two splits, measured** (testing.md's 1.3 rule, the job's minutes times 1.3 against its
  `timeout-minutes`): `unit tests 1 of 3 (windows-latest)` 42.2 of 60, `2 of 3` 34.4 of 60 and
  `3 of 3` 32.5 of 60 (shard 3 took 40.28 minutes, 52.4 with the margin, before the split);
  `check (ubuntu-latest)` 8.9 of 45 (29.13 and 37.9 before) and `unit tests (ubuntu-latest)` 30.1
  of 45. The 17:09 note predicted 46.3, 32.0, 33.2, 9.8 and 29.4. No job is near its limit: the
  closest are `unit tests (ubuntu-latest)`, 14.9 minutes short of its 45, and Windows unit shard
  1, 17.8 short of its 60. Of the other jobs the longest with the margin is `UI unit tests 2 of 2
  (windows-latest)`, 34.8 of 60.
- **U-114 (a run's git folder is read-only), what it closes** (ADR 0126; UPDATE-LOG U-114): with
  Docker or Podman the task folder's `.git` is bound read-only over `/work/.git` in the run's
  container, so a run's commands there no longer write `.git/config`, a hook or Forerunner's
  Local only note (tried on Linux), and a `.git` file or link refuses to start the sandbox in
  words. On every tier a run's file tools (`write_file`, and Claude Code's Write, Edit, MultiEdit
  and NotebookEdit through the hooks) and the review's try samples are refused any path into a
  git folder, in any spelling git reads as one; on Linux Forerunner's own two writers also hold
  against a link a command swaps while they write. A named pipe where a file is written is
  refused at once. Forerunner's own git never looks into, or fetches into, a repository a run
  made inside its folder. What Forerunner keeps in the folder's `.git` steers no write outside
  it, which closes the U-113 row of `docs/status/BLOCKERS.md`, "A run rewrites what Forerunner
  keeps in its task folder's `.git`, and Forerunner follows it on this computer" (now under
  "Closed on 2026-12-15 (U-114)"). A run's brief says git only reads there and how to undo a
  change.
- **What stays open** (`docs/status/BLOCKERS.md`): the U-108 row, "A run writes its folder's git
  config, and Forerunner's git reads it on this computer", now only where a run can still write
  that config; and the new U-114 row, "A run's command, or a file tool's write a command
  redirects, writes its folder's git", items (1) to (10): in the process stand-in (tier 0 and 1
  while the container sandbox is not ready) and through Claude Code's Bash with host commands a
  command still writes `.git`; a `.git/config` a run wrote before U-114 stays; `.gitattributes`
  and `.lfsconfig` stay the run's to write; a file in a repository the run made in its folder is
  left out of the pull request with no word, and the person's own git there carries none of
  Forerunner's settings; a refused Local only note loses the run's Local only changes; the
  second mount of a Windows path is checked by its argv only; `/work/.GIT/config` (and
  `GIT~1/config` on Windows) on Docker Desktop for macOS and Windows and on Podman machine on
  Windows is not tried (item 8); on macOS and Windows `write_file` and the sandbox's writer open
  by path after their walk, and Claude Code's own file tools write by path on every computer, so
  a link swapped at that moment still reaches `.git` (items 9 and 10). In the container a run
  cannot commit, stash or check out, and a `prepare` that runs `git config` fails there. U-114,
  like U-113, is open until CI on this head is green and the owner has walked its "Check in the
  app" steps.
- **F1 and F2** (dace2dd3, cb4acf78):
  - F1: on CI's Linux integration job (`check (ubuntu-latest)`, where
    `FORERUNNER_HELPER_CONTAINER_REQUIRED=1`) the U-114 container cases of
    `sandbox.integration.test.ts` no longer skip quietly when the engine or an image is missing:
    the guard "U-114: the read-only git cases are required on this job > could run" fails with
    the reason; the step before them now pulls all three images (`buildpack-deps:bookworm-scm`,
    `node:22-bookworm-slim`, `node:22-bookworm`), three tries each, from `mirror.gcr.io` with a
    tag when Docker Hub refuses, and fails the job in words when none works. Red at 1ff4cb39:
    with the variable set on an engine that could pull nothing, the four cases skipped and the
    file passed (with no image, and with only the slim one); after it the guard fails with the
    reason (no images, the slim one only, no engine), and without the variable the cases still
    skip with the reason in their title. The step itself was tried under `bash -e`: all three
    pulled; with every Docker Hub pull answered 429, all three came from the mirror; with
    nothing pullable it ended with its `::error::` line and exit 1.
  - F2: U-114's step 16, a Mac with Docker Desktop, says it is not part of the owner's walk (the
    owner walks Linux and Windows): nobody has tried `/work/.GIT/config` on a Mac, and the gap
    stays open there (ADR 0126, What stays open; the U-114 row, item 8). Windows' steps 13 to 15
    stay in the walk.
- **X1, U-114's own exchange case** (c30a9d8f, the test; 4e663517, the fix): "keeps exchanging a
  real folder with a link to .git" failed 2 in 7 runs at cb4acf78 on a working engine with the
  variable set (F1's run of record, and six runs of that case alone to measure the rate). A walk
  that gave up (`writeFileInFolder`'s `count()`, on a loop of links or a folder that keeps
  changing) reached `write_file` as a plain error ("too many links or changes on the way to
  sub/config", code ELOOP), where the case expects a refusal. It is now a refusal like the
  others, `refuse("loop", ...)` and `path_not_allowed` in every caller that writes for a run:
  `write_file` says "Forerunner did not write `sub/config`: the folders on the way to it kept
  changing while it was being written, or the links on the way lead round in a loop. ...", and
  the sandbox's writer (`ContainerSandbox.writeFile`, `ProcessSandbox.writeFile`, the review's
  try) "sandbox path refused (...; nothing was written)". Red first: a loop of links only the
  walk meets (`l1` a link to `missing/../m/../back`) failed with the plain error in
  `tree-paths.test.ts`, `security-hooks.test.ts` and `try-run.test.ts`, and in a new container
  case that ran at cb4acf78. After the fix the exchange case alone passed 30 of 30 runs on a
  private engine (one plain run each, no retry), and the whole file passed once with all 9
  container cases run.
- **Two flakes fixed on the way**, each red first:
  - W8i (400df419, 80353051): `e2e/connection.spec.ts`, "the connection pill says not connected
    ...", failed once in the full Playwright run at 7211f8e2 ("end-streams ended 0"); it passed
    alone there and at 91871cf8. Cause: the fake daemon kept a stream whose client had gone in
    the count `GET /__test/streams` reads until its next heartbeat, so the spec's wait could be
    met by the stream of the page `chat.spec.ts` had just closed. Now such a stream leaves the
    count at once, and the spec waits for its own window's `/events` answer first; every expect,
    timeout and step is as before. Red: a new case in `fake-daemon-streams.test.ts` failed 10 of
    10 at 7211f8e2. At 80353051 the fix's three full Playwright runs passed 48 of 48 each; the
    failed run of record was not re-run, and the full suite has not run on this head. Watch it on
    CI.
  - W8j (1ff4cb39): the UI suite's "live-early fixup 5: one GitHub limit holds four kept pull
    requests" failed once at 80353051 with two limit sentences a minute apart. Cause: a Start
    asked GitHub once for each kept pull request, and each refusal's time came from its own
    `Retry-After`. Now the first refusal holds the Start's other kept pull requests (`heldBy`),
    with no further ask, so all say its one time. Red: the test's GitHub host now makes each
    refusal's next `Retry-After` a minute longer (four sentences, 13:30 to 13:33), and
    `pr-executor.test.ts`'s new `heldBy` case pushed and opened; both green after, and
    `real-daemon-github-limit` and `real-daemon-github-waits` pass 31 of 31.
- **The tests and the private-engine runs that show it** (every run under the shared lock with
  the 36-character `TMPDIR`; each container case on a private dockerd of its own with
  `FORERUNNER_HELPER_CONTAINER_REQUIRED=1`):
  - UPDATE-LOG U-114, Tests, names each case and where it was red:
    `sandbox-git-run.integration.test.ts` (a task through the composed daemon's Start route on a
    real engine: at 91871cf8 five planted commands ran on this computer, none since),
    `sandbox.integration.test.ts`, `sandbox-container.test.ts`, `tree-paths.test.ts`,
    `security-hooks.test.ts`, `security-sdk.test.ts`, `try-run.test.ts`, `git.test.ts`,
    `pr-executor.test.ts`, `folder-git-fsmonitor.test.ts`, `loop-docs.test.ts`,
    `executor-brief.test.ts` and `handover-job.test.ts`.
  - Every suite (`pnpm check`, the UI suite, Playwright, integration, e2e, injection) ran at
    6932c200, 2c39d9ea and 7211f8e2, and all passed but the one Playwright failure at 7211f8e2
    above. In each integration run every container case ran and passed: both
    `sandbox-git-run` cases, the three adapter cases, the U-114 cases of
    `sandbox.integration.test.ts`, SK-8 and the two helper container cases; of those files only
    the "required on this job" guards skipped, as they do when the engine and images are there.
  - At cb4acf78 every container case of `sandbox.integration.test.ts` ran on a working private
    engine and the exchange case failed (X1); F1's red and green ran on another private engine,
    whose pulls all failed. X1's runs were on a private engine too: the loop case's red at
    cb4acf78, the 30 runs, and at 4e663517 the whole file, 9 passed and 1 skipped (the guard),
    all 9 container cases run.
  - Since 7211f8e2 each fix ran its own and its related files, lint (0 warnings), typecheck,
    `docs:check` and `docs:links`; every suite together has not run on this head yet. Each
    private dockerd was stopped by its pid and its folder removed.
- **Money:** this round spent no real-model money (every case uses the fake provider).
- **Corrections to the 17:09 note:**
  - "`tree-paths.test.ts` (0.3 s here)": the whole vitest run of that one file took under 0.3 s;
    its own cases take 10 to 25 ms.
  - "among them `pr-executor.test.ts` in shard 1": U-113 also added cases to shard 1's
    `git.test.ts`, `docs.test.ts` and `data-import.test.ts`, not only to `pr-executor.test.ts`.
    This head adds no unit file (693, cut 231, 231 and 231); the UI suite gains
    `fake-daemon-streams.test.ts`.
- **Review nits left for the hand-over list:**
  - `backIn`'s comment and `platform-notes.md` say a link comes back in "straight" by the
    folder's name; the walk also takes a detour such as `../x/../<folder>/sub` by its text, even
    where `x` does not exist (harmless: the write lands inside and is checked for `.git`).
  - The sandbox writer's loop words (`WRITE_REFUSED.loop`) say what happened, not what to do;
    only the review's try lines read them, never the agent.
  - The new `security-hooks.test.ts` loop case is gated by `canSymlink` only, so it can run on
    the Windows unit shards, where nobody has run it (the `tree-paths` and `try-run` loop cases
    skip on Windows): watch the shard, or give it the same gate.
  - `testing.md`, "The container cases on CI", says the guard names the image neither Docker Hub
    nor the mirror gave; for `node:22-bookworm-slim` the test's own pull tries Docker Hub only,
    so a local run with the variable names Docker Hub's refusal alone.
  - The exchange case's walk by path (`anchored: false`) rethrows anything but the git refusal,
    so a give-up there would now fail it with the loop's words (not seen in 31 runs; the test is
    unchanged).
  - `inGitFolder` takes a loop, or more than 40 links, for a git folder and refuses it in the
    git words (kept on purpose); a file where a folder goes (ENOTDIR) still throws the file
    system's own error from the walk; on macOS and Windows a kernel ELOOP, when a folder is
    swapped for a loop between two looks, still throws raw (`platform-notes.md`; not testable
    here).
  - Not reachable with Docker and the default settings: the critic's diff passes
    `--no-ext-diff` but not `--no-textconv`; `scriptsBefore` (`project-checks.ts`) runs git on
    this computer without `core.fsmonitor=false` (only rev-parse, log, merge-base and show); a
    person's own `submodule.recurse` or `submodule.active` could make Forerunner's checkout or
    `reset --hard` recurse into an initialized submodule (not probed).
  - Carried: a refused SDK PreToolUse step names no path; `read_file` still blocks on a named
    pipe (before U-114); there is no large-tree `status() -z -uall` test; the budget window edges
    in `real-daemon-helpers.test.ts`'s comment are not checked (a comment only).
  - `keptForGitHub` reads only the hold file's task and `waitsForGitHub`, not whether the branch
    still points at the held commit (`readHeld` does, and removes a stale hold), so under
    `heldBy` a stale hold reads as waiting for the limit until the first Start after it lifts;
    `runtime.md` and `capabilities.md` do not say so.
  - UPDATE-LOG U-110's Fix says "A Start before the limit lifts asks GitHub nothing for it"; such
    a Start still asks once, for its first kept pull request.
  - Only the kept pull requests at a Start are held: a run's own pull request later in that
    Start, or accepts refused at different minutes, take their own `Retry-After` and can give a
    second limit sentence (no test expects them grouped).
  - No CHANGELOG or UPDATE-LOG entry for `heldBy` (unreleased live-early work under U-110 and
    W8j); say if one is wanted.
- **Next:** every suite on this head before the push, then CI on this head (it measures the
  three pulls and the container cases in `check (ubuntu-latest)`). Then step 4, the final check
  with the real model, as the 01:54 note says. No versioned prompt was bumped by this change
  (nothing under `evals/registry/` changed since 91871cf8), so step 4 calibrates the versions
  named there: critic 1.8.0 (1.7.0 when this note was written; U-117 changed its test rule
  after R3a-01), project-manager 1.2.0, coder 1.2.0 and tester 1.3.0. A run's brief
  gains one line from code, `GIT_READ_ONLY_BRIEF_LINE`, which no real model has read yet.

## Status at 2026-12-15 17:09 UTC (U-113 joined; the Windows unit 3 of 3 and Linux check jobs split)

**Head: this status note**, on top of `merge/step3-u113`: the two CI splits (`fix/split-dbm` at
93dc7899 and `fix/split-check-linux` at 30ab54b8, each accepted by its review), then U-113's 14
commits (accepted at 944b0555, cherry-picked in order with no conflict), then one commit of the
reviewers' small points (3f0a2baf). It fast-forwards the work branch, c0f4b8ab, and goes to
`claude/nifty-knuth-f9udt0` with the next push.

- **The work branch after the 12:33 note: c0f4b8ab.** CI on it, run 49549365505, was green on
  every check (`docs/maintainers/testing.md`, "Windows unit 3 of 3 split"), so step 3 is at 27 of
  27 as that note said. The run also showed two jobs near their limits by the 1.3 rule; this head
  splits both (below).
- **U-113 (no file goes through a link a repository tracks)**, found in the review of c0f4b8ab:
  Forerunner writes no file through a link a repository tracks, nor outside the repository's
  folder or into its `.git` folder. It closes the writers that followed such a link: the docs
  pull request's documents, `.forerunner/project.json` and the intake's drafted docs; the
  take-over's rebuild, the guide refresh and the skills copy; in a project without a repository,
  the session's status update, the decision record of Inbox answers and the folder's
  `.gitignore` behind a link a run left (the status and the answers are refused with words in
  the log, and the session's work is still committed); on Windows, Local only's walk of a name
  with a backslash; and Local only itself: a repository that tracks `local only` in other
  capitals gets no Local only folder, and a Local only folder that is a link is given to no task
  (Files says why). The docs pull request names what it left out ("Not written: ..."). One guard
  serves them all, `packages/platform/src/tree-paths.ts`. U-113 is open until CI on this head is
  green and the owner has walked its "Check in the app" steps.
- **The `dependent-branches-merge` split** (f4b4afa5, 93dc7899; testing.md, "Windows unit 3 of 3
  split"): `unit tests 3 of 3 (windows-latest)` took 40.28 minutes on c0f4b8ab, 52.4 with the
  margin of its 60, bound by `dependent-branches-merge.test.ts` alone (2310.1 s). The file is
  three since, cut by whole describes, with the same 98 cases. Predicted at c0f4b8ab's file
  times, the three Windows unit jobs take 46.3, 32.0 and 33.2 minutes with the margin, so the
  longest leaves 13.7 of its 60; shard 1 is now the longest, bound by the sum of its file times,
  which the split does not change. The 12:33, 08:13 and 01:54 notes' limit, that
  `dependent-branches-merge.test.ts` alone bounds unit shard 3 and is the next file to split, is
  done: the file is split. The longest unit file is now `intake-docs-orders-added.test.ts`
  (1662.9 s at c0f4b8ab, in shard 1).
- **The Linux unit tests in their own job** (30ab54b8; testing.md, "The Linux unit tests in their
  own job"): `check (ubuntu-latest)` took 29.13 minutes on c0f4b8ab, 37.9 with the margin of its
  45, 21.59 of them the unit step. The unit tests now run in `unit tests (ubuntu-latest)`
  (`unit-linux`), the same step and command, with its own log scan and upload;
  `check (ubuntu-latest)` keeps its name and every other step. Predicted at that run's step times,
  `check (ubuntu-latest)` takes 7.5 minutes (9.8 with the margin) and `unit tests (ubuntu-latest)`
  22.6 (29.4 with the margin), each of 45. Both are predictions until CI on this head measures
  them.
- **U-113 with the splits:** U-113 adds one unit file, `packages/platform/test/tree-paths.test.ts`
  (0.3 s here), so the unit suite is 693 files, cut 231, 231 and 231: the new file lands in shard
  3 and no other file moves (the sequencer's cut, computed on this head). It also adds cases to
  other unit files, among them `pr-executor.test.ts` in shard 1; the predictions above leave
  their time out.
- **From the review of the splits** (3f0a2baf): the check that only `unit-linux` and
  `unit-windows` run the unit tests reads each step's run text, so the tests put back into
  `check-linux` as a `run: |` block or as `pnpm typecheck && pnpm test:unit` turn it red (the old
  check stayed green on both); testing.md's artifact paragraph has the file's wrap again and the
  shard sizes after the split and at this join, and it says that the unit job's 0.07 minutes for
  the log scan, upload and end, read from the scan step of `check (ubuntu-latest)`, which also
  scans the repository, errs high.
- **Money:** this join spent no real-model money (every case uses the fake provider).
- **Still open: the sandbox finding** (`docs/status/BLOCKERS.md`, the rows "A run writes its
  folder's git config, and Forerunner's git reads it on this computer" of U-108 and "A run
  rewrites what Forerunner keeps in its task folder's `.git`, and Forerunner follows it on this
  computer" of U-113). The sandbox mounts a task's whole folder with its `.git`, so a run can set
  git settings that Forerunner's git then runs or follows on this computer, and can rewrite the
  Local only marker or the `.git` file. On 2026-12-15 the owner was asked whether to fix it before
  step 4. The plan: the task folder's `.git` read-only inside the container, `.git` writes refused
  in the file tools, `-c diff.ignoreSubmodules=all`, and the Local only marker's `source`
  checked; first estimate 13 to 17 hours. Not started.
- **Review nits left for the hand-over list** (Local only, U-113):
  - `plainFolder` compares the folder's real path with its name in the expected capitals, so on a
    disk that folds capitals a project's folder named `local only` is refused, and nothing says
    why.
  - `LOCAL_ONLY_LINKED_LINE` has no real-daemon case.
  - `LOCAL_ONLY_TRACKED_LINE` says "a folder of that name" for a link and for a name in other
    capitals.
  - A Local only folder (the marker's `source`) that becomes a link during a run drops the run's
    Local only changes, with only a line in the log.
  - `neverPushedIn` reads `git log` without `-z`, so a name in the history with `"` or `\`
    escapes the history check.
  - `plainFolder`'s `realpathSync.native` has not been tried on unusual Windows volumes (a
    `subst` or network drive), where the real path may not end in the folder's own name.
- **Next:** CI on this head (it measures the split jobs); then the sandbox fix, if the owner
  agrees; then step 4 as the 01:54 note says.

## Status at 2026-12-15 12:33 UTC (4775831f's Windows CI failures fixed, U-108 joined; step 3 at 27 of 27 once CI is green)

**Head: this status note**, on top of the fixes for the Windows CI failures on 4775831f (below),
which sit on the join of U-108 (`fix/step3-tokens` at 8d0b7380) onto the join of U-109 and U-110
at 4775831f. 4775831f went to `claude/nifty-knuth-f9udt0` at 09:50 UTC; its note, the 08:13
section below, was written before the U-108 join was done: where it says the U-108 join is in
progress, this section is that join. This head goes to the work branch with the next push, and
step 3 is at 27 of 27 once CI on it is green.

- **CI on 4775831f:** the push of 4775831f at 09:50 UTC ran CI, and three Windows test jobs
  failed, from two causes. No other job failed.
  - **Unit tests 2 of 3:** the hostile-repository import case (`data-import-github.test.ts`, a
    tree holding `../escape.txt` and `.git/config`) met the Windows-names check before git's
    refusal: the check read `..` as a name Windows cannot hold, so the import was refused with
    "Windows cannot hold ../escape.txt ..." instead of git's own refusal.
  - **Unit tests 3 of 3 and UI unit tests 2 of 2:** a test (`windows-names-copy.test.ts`, and
    `real-daemon-wincopy.test.ts` in the UI suite) could not create a root name `a:b.txt` in its
    stand-in repository on Windows, because Git for Windows reads `a:` as a drive letter and
    refuses the path, even with `core.protectNTFS` off. Linux git holds it, so both were green on
    Linux.
- **This head fixes both** (Windows CI has not run the fixes yet; the next push's CI does):
  - the import case: ece9d40f (capabilities: Local only's walk skips a tracked path with a "." or
    ".." name) and d809317a (platform: the names check leaves "." and ".." to git, so a ".." tree
    ends with git's refusal on Windows too);
  - the drive-letter name: 1904e31a (testenv: the stand-in refuses a path Git for Windows reads
    as a drive, on every computer): the fixtures use `ab:c.txt`, and the stand-in refuses a name
    like `a:b.txt` on Linux too, so a Linux run catches it;
  - from the review of those fixes: 1a5a4b6d (test(capabilities): the Windows-only clone case
    reads git's failing exit instead of throwing), afb7c901 (test(ui): the copy's listing also
    checks for "ab", the name a stray write of ab:c.txt lists as on Windows) and 3d3d9c5f (docs:
    the CHANGELOG leaves out fixes to behaviour no release had; where CON.txt was seen on
    Windows).
- **U-108, what it does for a person:** your GitHub token goes only to the GitHub server it is
  for (the Data tab's import from a company server, a skill source that moved). A clone, fetch or
  push goes where your own git's `insteadOf` sends it, so when your git sends GitHub to ssh it
  works over ssh with your own key. A push to an address with a line break or another control
  character, which a run can write into its folder's git, is refused with words; Forerunner's own
  push of a task never goes to the default branch and runs no hook; and a task's Git LFS files are
  uploaded with your token before the push.
- **Where U-108 meets the work already joined** (each checked on the joined code):
  - The push's Git LFS upload (U-108) with U-110's token scope: 20 pushes for each place a
    person's own header can sit. One for the repository's address (with or without a slash, or
    `/info`) never reached the upload: 20 of 20 pushes went through. One for its Git LFS address
    (`.../info/lfs`) went with the upload instead of the token on 10 of 20 (10 failed); one with
    a slash went with the token on all 20, and one below it instead of the token on all 20 (all 40
    failed). Git's own requests carried only the token in every case. No setting can fix it
    (git-lfs reads an empty value as no header), so the CHANGELOG, the user guide,
    `docs/status/BLOCKERS.md` and U-108 name it. A new case in
    `git-auth.integration.test.ts` shows the upload's settings give git-lfs only the token on the
    Git LFS address; a change that adds an empty entry there turned it red.
  - U-110's checkout after the clone (so Git LFS gets the token) goes by the address the clone
    used: where your `insteadOf` sends the clone to ssh, the checkout carries no token either. A
    change back to the plain address turned the `git.test.ts` case red. U-108's 12 setups
    (clone, fetch, push, branch delete) all pass on the joined code; with the ssh rule in a file
    your config includes with `includeIf`, the clone goes over ssh and the token stays in the
    environment of your own ssh command, sent nowhere (ADR 0007; the user guide now says so).
  - No clash found elsewhere: U-110's names Windows cannot hold and GitHub's limit (their unit
    cases, `windows-names-copy.test.ts` and `pr-executor.test.ts`, pass in the full check); the
    skill source read clones with no checkout (the U-112 with ci-win-skillsauth case passed); a push
    refused for its address fails with that sentence and is not kept for GitHub's limit
    (`pr-executor.test.ts`); every git call with the token goes through `gitAuthFor` and `GitOps`.
- **Windows CI** (`docs/maintainers/testing.md`, "The shards after the U-108 join"): 690 unit
  files cut 230, 230 and 230 (two new files in shard 1, three files at the cuts moved on), and
  the UI suite 168 files, 84 and 84, unchanged. Predicted from 72de8ccb's file times, the jobs
  with the margin are 28.3, 16.9 and 33.0 minutes (unit) and 26.9 and 25.3 (UI); on a runner 1.5
  times slower the longest is unit shard 3 at 47.5, 50.0 with the clone's assumed cost: no new
  shard.
- **Step 3: 27 of 27 once CI on this head is green** (U-108's three, pushtoken, importtoken and
  httptokentest, added to the 24).
- **Money:** this join spent no real-model money (every case uses the fake provider).
- **Next:** step 4 as the 01:54 note says.
- **Known limits, written down where named:** the person's header for the Git LFS address
  (above; `docs/status/BLOCKERS.md`); `dependent-branches-merge.test.ts` alone bounds unit shard
  3: at its slowest time measured (2081 s), with the local 2.3% more and the clone's assumed cost,
  the job is 52.5 of its 60 minutes with the margin. It is the next file to split.

## Status at 2026-12-15 08:13 UTC (U-109 and U-110 joined; step 3 at 24 of 27 once CI is green)

**Head: this status note**, on top of the join of U-109 and U-110 (`merge/step3-sg`) onto
72de8ccb. It goes to `claude/nifty-knuth-f9udt0` with the next push.

- **The work branch after the 01:54 note: 72de8ccb** (U-111, U-112 and the Windows CI split). CI
  on it (runs 49468081690 and 49468081702, started 05:04 UTC): all 18 checks done at 05:27 UTC,
  17 passed and "no installers from a red run" skipped as designed; the installers were built.
- **This push:**
  - U-109 (agents may skip skills the person switched on), `fix/step3-skills` at de3ccbd8: a
    task's specialist gets the text of each skill the task has in its instructions when it
    starts, so it follows them without choosing to read them; the session log says which skills
    it got in full.
  - U-110, `fix/step3-github` at 145b45e1: a paid task whose pull request GitHub's limit refuses
    is done with its work kept, and the next Start after the limit opens the pull request with no
    model call; a task whose check names a file another task of the plan writes waits for that
    task; on Windows a repository with names Windows cannot hold makes no broken copy, and the
    Files tab names the files to rename.
  - Where they meet the work already joined (no fault found; each pinned by a real-daemon case):
    - U-109 with U-112 (13ebfd05, `apps/ui/test/real-daemon-skills.test.ts`): a run whose skills
      read holds past the wait, or gives up on starts with the skills read before, still quotes
      release-notes in its first request, and the log says the wait, the read and the full text in
      that order. A change to the read's fallback to the copy's last fetch
      (`RepoSkills.readRepository` in `packages/runtime/src/skills/repo.ts`) turned the second case
      red.
    - U-110 with U-107 and U-112 (da7b0888, `real-daemon-github-limit.test.ts`): the paid task
      kept for GitHub's limit is not listed as a pull request waiting; after the limit it opens one
      pull request, Merge merges it once, and the start check lists no pull request waiting.
    - U-110 with U-111 (484be438 and 35281715, `real-daemon-plan-files.test.ts`): a task the plan
      check made wait reads 'Waiting for "..."' and "It runs once that is done.", offers Pause,
      Edit, Change what it waits for and Cancel, no Answer, and makes no Needs-you card. The
      Overview's Next shows three lines, the ready tasks before the waiting ones, so the case
      pauses the about and contact pages and the styles while the home page runs: Next then names
      the sitemap's and the README's wait the same way. A change that gave a waiting row Answer
      turned the case red, and so did one that worded a waiting task as Ready in Next (the first
      version of this check never ran: the waiting tasks were in Next's "and 3 more").
    - U-110's token scope: every git call with the token on 72de8ccb goes through `GitOps.git`;
      `git-auth.integration.test.ts` (a header the person set for the repository's address loses
      on clone, push and fetch) passed alone, 5 of 5. No new case was needed.
  - From the review of the join (ae6ded9b): U-109's step 4 says to make sure the project is
    ticked; testing.md's skills journey line says what the journey checks; ADR 0113 says Git LFS
    gets the token on every such checkout. From the check of the join (346d0177): testing.md's
    file times for UI shard 1 come from its own step (a later approvals-web step logs three files
    under the same names), so its sum is 2958.6 s and its predicted sum after the join 3174 s.
  - Windows CI (`docs/maintainers/testing.md`, "The first run of the split"): on 72de8ccb the
    unit shards took 19.12, 10.95 and 23.02 minutes and the UI shards 20.07 and 18.63 (the slowest
    29.9 with 30% more, of 60). After this join the unit suite is 688 files (230, 229 and 229) and
    the UI suite 168 (84 and 84). Predicted at 72de8ccb's file times, the longest job is 33.9
    minutes with the margin (49.0 on a runner 1.5 times slower): no new shard.
  - Step 3: 24 of 27 done once CI is green on this push (U-109's one and U-110's three added to
    the 20).
- **Not in this push:** U-108 (the GitHub token: pushtoken, importtoken, httptokentest) on
  `fix/step3-tokens`, accepted by review at 8d0b7380 (06:07 UTC). Its join onto this branch,
  `merge/step3-t` (66abf2e8), is in progress; it merged this branch at 7b077f58, which this head
  replaces.
- **Money:** this join spent no real-model money (every case uses the fake provider).
- **Next:** finish U-108's join on this head with every suite, then step 4 as the 01:54 note
  says.
- **Known limit, Windows CI:** `dependent-branches-merge.test.ts` alone bounds unit shard 3: at
  its slowest time measured (2081 s) the job is 49.0 minutes with the margin, and 51.4 of its 60
  with an assumed 112 s more for U-110's clone (four more git starts on each of its 187 clones that
  check out; locally no slowdown was measured). It is the next file to split.

## Status at 2026-12-15 01:54 UTC (U-111 and U-112 joined; Windows CI split; step 3 at 20 of 27)

**Head: this status note**, on top of the join of U-111 and U-112 (`merge/step3-ow`) and the
Windows CI split (`fix/ci-win-margin`). It goes to `claude/nifty-knuth-f9udt0` with the next push.

- **The work branch after the 13 Dec note: 2d9dab5f**, pushed at 2026-12-14 20:06 UTC. CI on it:
  all 16 checks done at 20:47 UTC, 15 passed and "no installers from a red run" skipped as
  designed; the installers were built (Desktop app run 49380677035). Since f4a314a6 it holds:
  - U-105 (chat; F15, F13, F6): the chat knows about a docs pull request that Merge merged (no
    more "Nothing has been merged yet today"); 'go on with "X"' on a paused task asks 'Resume
    "X"? It is ready again. It runs at your next Start.' with Yes and Undo; a change's question
    and its done line quote the new words.
  - U-106 (sandbox; F3, F1): Settings → Sandbox (Docker) stops saying "downloading" when the
    download ends; the setup's last step says where the sandbox stands and what waits without it.
  - U-107 (merging; F18, F25): the plan's docs pull request leaves a doc a planned task writes to
    that task ("Left to the tasks that write them: docs/testing.md"), so the two merge in any
    order; when a chain stops, only the pull requests that build on the stopped one say so. For
    a strict "branch is not up to date" refusal GitHub documents only the 405, so nothing was
    decided on its words; Forerunner brings the branch up to date when it can read the rule
    (ADR 0111).
  - Windows test fixes, nothing a person sees: 894b872f (a stream a case drops ends in the
    daemon; the UI job's closing hook had timed out on Windows at 6995f6c1), 861509b5 and
    d9059d0e (two cases now wait for the reads and for the status board; red on Windows at
    894b872f).
  - d12c59dd (red on Windows at 90042934): Quit waits for a skills read going on, so no git is
    left running in a project's folder of the app (on Windows that folder could not be moved or
    deleted until the read ended).
- **This push:**
  - U-111 (Overview): a plan waiting for approval shows once, above the tabs, with **Open the
    plan**; your files name the folder ("Atlas's folder"), with the full path on hover; a task
    paused at this month's cap or the project's budget offers **Open Settings** and **Cancel**;
    after Stop now the log says the task keeps its work and the next Start reviews it without
    running it again.
  - U-112 (silent waits): a start's session starts at once and its row says "reads the
    project's skills"; the Start dialog waits at most 3 s for that read; a task's start that
    waits longer says 'Waiting for GitHub to read the project's skills before "X" starts.'; Quit
    waits for a Merge from the press ("Finishing a merge on GitHub; Forerunner quits when it is
    done.") and the next start merges it; if GitHub gives up, the row says after the restart
    "The Merge you pressed before quitting did not go through: GitHub did not answer. Press
    Merge again."
  - Where U-112 meets the Quit fix: the case "U-112 with ci-win-skillsauth" in
    `apps/ui/test/real-daemon-quit.test.ts` quits while GitHub hangs on a Merge and a skills read
    runs a slow git. The lost press is kept before the process is asked to end, the close waits
    for that git, and after the restart the row says the Merge did not go through. No fault was
    found; two reviews and a checker accepted the join.
  - Windows CI in more shards (`docs/maintainers/testing.md`): `unit tests 1 of 2
    (windows-latest)` took 41.1 of its 60 minutes on 2d9dab5f (53.4 with 30% more). The unit
    tests are now three shards, the longest files first: at most 44.7 minutes predicted with the
    margin (48.6 on a runner 1.5 times slower). The Desktop app's `UI unit tests
    (windows-latest)` took 42.55 minutes on f4a314a6 (55.3 by the 1.3 rule); it is now two
    shards, 27.8 and 30.7 minutes predicted with the margin. The first CI run of this push
    measures them.
  - From the reviews of the join and of the split: the U-112 case where GitHub gives up now
    checks that Quit keeps the lost press before the process is asked to end (red with POST
    /shutdown not waiting); the join case's slow git is plain git until the case names the
    project's copy; testing.md's margins and rounding say their one rule each.
  - Step 3: 20 of 27 done (the 12 findings of the real project, the reviewer's skills with F24,
    and the seven rough edges: U-111's four and U-112's three).
- **Not in this push:**
  - U-109 (agents may skip skills the person switched on): a task's run gets its skills' text in
    its brief. Accepted by its check on `fix/step3-skills` (de3ccbd8).
  - U-108 (the GitHub token: pushtoken, importtoken, httptokentest) on `fix/step3-tokens` and
    U-110 (GitHub's request limit, a plan check that needs another task's file, Windows file
    names) on `fix/step3-github`: both in their third fix round. U-108's second round (19344537)
    had a hole its review found: a push address with line breaks, which a run can write into its
    folder's git config, could make Git LFS run a command that sees the token. It was never
    pushed; the third round (4bdda6f3) refuses such an address.
- **Money:** real-model money for checks, USD 5.20 of the USD 100. No allowance reading from the
  owner this week; work pauses at the owner's 92% line; the next weekly reset is Sunday
  2026-12-20 at about 05:00 UTC.
- **Next:** join U-108, U-109 and U-110, each with every suite. Then step 4, the independent
  final check (real model up to USD 73): it must see a task budget and the monthly cap stop work
  midway, and it calibrates critic 1.8.0 (1.7.0 when this note was written; U-117 changed its
  test rule after R3a-01), project-manager 1.2.0, coder 1.2.0 and tester 1.3.0 with the real
  model. Then step 5, the hand-over, about Wednesday 2026-12-23.
- **Known limits, each written down where named:**
  - Quit and skills (`docs/status/BLOCKERS.md`, "Open review findings of 2026-12-14"): git that
    Find skills, Fetch, Check for updates or Update starts inside a request is not waited for at
    Quit; a skills read has no time limit of its own, so a hung fetch holds Quit until the 8 s
    exit deadline; a read asked during Quit's earlier waits still starts (and is waited for);
    after the close, a project with no read since the daemon started and a list kept on disk
    reads as unreachable.
  - Merging (ADR 0058, the limits named at the join, J3): in a repository whose checks
    run only on pushes to main, Merge never merges a pull request ("its checks were still
    running"), and the person merges it on GitHub; after a Merge that found a failed check, the
    row keeps "A check failed on #N ..." after the check passes, until the next press or a
    restart of the daemon.
  - Windows CI (`docs/maintainers/testing.md`): `dependent-branches-merge.test.ts` alone bounds
    unit shard 3 (2081 s on the slowest runner measured, 49 minutes with the margin) and is the
    next file to split when cases are added to it; `two-installs-feed-tail.test.ts` alone bounds
    UI shard 2 (30.7 minutes with the margin) and is split by its describes when it nears the
    limit.

## Status at 2026-12-13 20:46 UTC (F24 merged and CI green; the medium findings being fixed)

**Head: this status note**, on top of f4a314a6. F24 (the reviewer accepted real misses, U-104)
was joined, every suite passed on f4a314a6 and it was pushed at 19:45 UTC. CI on f4a314a6: all
16 checks done at 20:29 UTC, 15 passed and "no installers from a red run" skipped as designed,
on Windows and Linux; the installers were built (Desktop app run 49155246821). Android was not
needed (no phone source changed). Still no allowance reading from the owner this week.

- **F24 part A (tests that write into the project).** `packages/runtime/src/loop/folder-watch.ts`
  watches every check run (marker checks, configured checks and package test scripts): at most
  5000 files and 6 folders deep, never follows links, puts back tracked files a check changed,
  and never deletes a file the before-snapshot could not see (the 5001-file deletion is fixed).
  `packages/critic/src/check-writes.ts` makes the finding in code: medium when the task's own
  change adds or edits the writing test or a rewritten file, otherwise low and worded "(not
  caused by this task)"; it stays open until a run writes nothing, and a model restatement
  cannot lower it. The verification record keeps the list (`wrote`) and the drawer shows it.
  critic.md, coder 1.2.0 and tester 1.3.0 say a test never writes into the project.
- **F24 part B (the review gets the task's skills and the person's notes).** The evidence has a
  fenced "Skills the work must follow (the person's, data)" section with each skill's text (at
  most 1000 tokens a skill, 2000 in all, priced); every skill needs a verdict
  (`submit_review` refuses a review without one) and a skill not met is a high finding. Only the
  person's notes are shown (not the intake brief, not the agent's notes); a note given in chat
  is now stored as the person's, and the Start dialog's note for a session reaches the review of
  the runs in that session. The person's skills and notes come before the plan's wording
  (critic, worker and planner prompts; project-manager 1.2.0). The critic's own skills are
  review guidance, not work rules.
- **F24 part C (an accepted review shows its points).** The task row and the drawer show an
  accept's points (at most 3, then "and N more in the review"); the drawer's sentence says only
  what the review covered. An accept that restates an earlier finding no longer hides it; an
  accept that marks a criterion met resolves its "Acceptance criterion not met" finding; notes
  alone carry nothing.
- **The join (critic 1.7.0; ADRs 0028, 0042, 0104, 0119 and 0124 amended; one U-104 entry with
  21 Check in the app steps).** Where the parts meet: A's "not caused by this task" finding is
  not a point on later accepted rows; accepting does not close A's finding, and a met skill
  entry fixes a skill finding; skill entries are not counted as criteria; person-only notes.
  Tests: `packages/critic/test/f24-join.test.ts` and the real-daemon "F24 join" case.
- **How:** each part red-first, two independent reviewers (all six asked for changes), fixup,
  recheck (A and C accepted; B's recheck asked for one more test, done in the join). The join
  had two reviewers; one found the Start dialog's note never reached the review (fixed in
  5db29a60, recheck accepted with three revert runs). Every suite on f4a314a6 (19:22 to 19:45):
  pnpm check 7634 passed, 7 skipped (679 files); UI 166 files, 2424 tests; integration 30
  passed, 99 skipped; e2e 28 passed, 1 skipped; docs, links and secret scan clean.
- **Known limits (for the hand-over; low impact):** a link a check creates is left unnamed in
  the list; hard links are not told apart; a model restatement in other words at the same
  severity keeps the model's words; a check that makes files unreadable (chmod 000) reports them
  as unreadable without saying so; earlier model-written findings carry over unless the accept
  names their ids; the review takes the Start note of the reviewed run's session, while queue
  notes come from every session of the task (the owner may want one rule); the email command
  path queues the model's summary of a mail as the person's note; chat notes stored before this
  change stay marked as the agent's; critic 1.8.0 (1.7.0 when this note was written; U-117
  changed its test rule after R3a-01), project-manager 1.2.0, coder 1.2.0 and tester 1.3.0 are
  calibrated with the real model at the independent final check.
- **Now (since 19:26 UTC): the medium findings**, base f4a314a6, each group red-first with two
  reviewers, fixup and recheck: `fix/step3-chat` (U-105: F15 "nothing merged yet today" after a
  docs merge, F13 "go on with" a paused task, F6 a changed criterion read back without its
  words), `fix/step3-sandbox` (U-106: F3 the sandbox card stuck on "downloading", F1 the setup
  Done screen's fixed Docker line), `fix/step3-merging` (U-107: F18 the docs pull request and a
  task writing the same file, F25 every later record "builds on #N" after a chain stops, and
  what GitHub sends for a strict "branch is not up to date" refusal, from its documentation).
- **Next in step 3:** join the three groups, then the eight fixes and seven rough edges (section
  of 2026-12-09 22:56).

## Status at 2026-12-13 12:42 UTC (F8 and F7 merged; F24 being fixed)

**Head: this status note**, on top of bab6c454. Work resumed at 05:10 UTC on 13 Dec after the
weekly reset (no allowance reading from the owner yet this week). F8 and F7 were merged and
pushed at 11:57 UTC; CI on bab6c454: all 16 checks done at 12:39 UTC, 15 passed and "no
installers from a red run" skipped as designed, on Windows and Linux; the installers were
built (Desktop app run 49106601394). Android was not needed (no app source changed).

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

## Status at 2026-12-10 17:36 UTC (step 3 started; F19 and F20 fixed and merged)

**Head: this status note**, on top of 0959a3ce. The owner read 84% at 10:23 UTC on 10 Dec, so
step 3 started at 10:24 in small pieces, each forecast before it starts, stopping before the
owner's 92% line. The first piece (F19 and F20) was merged at 15:57 UTC; a Windows fix for it
(d54587d2) and a docs follow-up (0959a3ce) were pushed at 16:54. CI on 0959a3ce: all 15 checks
passed on Windows and Linux at 17:34 UTC and the installers were built (Desktop app run
48598603980); Android was not needed (no app source changed). Stopped here at 17:36 UTC: no new
reading from the owner, and my estimate is about 89 to 90%, so the rest of step 3 waits for the
weekly reset; the Sunday task resumes this session at 05:10 UTC on 13 Dec.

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
  skipped); e2e 28 passed. Again on d54587d2 (16:33 to 16:54): pnpm check 7513 passed, UI 2412,
  integration 30, e2e 28; an independent reviewer accepted the Windows fix (it reproduced the
  failure with a long TMPDIR and found no other Windows path risk; F19's tests all ran on
  Windows already).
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

## Status at 2026-12-10 07:16 UTC (steps 1 and 2 done; paused before step 3 to keep under the 92% line)

**Head: this status note**, on top of b09f70ab. Step 1 (A01 joins) was done at 00:51 UTC and
every CI job passed on Windows, Linux and Android. Step 2 (the real project) was done at 07:15
UTC. Step 3 is about 51 h and would cross the owner's 92% line (the owner read 78% at about
23:00 UTC on 9 Dec; my estimate is now 87 to 91%), so work is paused until the weekly reset on
Sunday 13 Dec (about 05:00 UTC; a scheduled task resumes this session at 05:10) unless the owner
gives a reading with clear room.

- **The real project** ("Kite club season" on `forerunner-sandbox`): the installed 1.0.4 .deb
  on Linux, real model, no-push route (the club's dates in the brief and the house-style skill
  from a local folder, because the push of the club files was refused and the owner did not
  answer by 05:30). Ten tasks, ten pull requests (#65 to #74), all merged. **USD 3.824411** in
  all (the app's ledger, 158 rows; GET /costs and every Costs-tab and task figure agree; the
  Costs tab shows CHF 3.05 for CHF 3.0595, cut to the centime as designed). Real-model money
  for checks: USD 5.20 of the USD 100.
- **The finished site, judged without trusting the app** (workflow wf_4c907c6d-16d: four judges,
  every defect re-checked by a refuter): the page is right over file:// with no network at
  1280x800 and 375x740 (eight days, Next club day on 1 Mar, 2 Aug and 4 Oct and at the edges,
  the two answers exactly, filter, calendar links); the nine .ics files are valid and every
  instant is right across the 28 March change. The tests are not reliable: two of them
  regenerate events.js and the .ics files while others read them (7 of 200 runs fail; a wrong
  time planted in an .ics is overwritten and never caught). kite/index.html and kite/events.html
  were edited for the links but break the house style. The research notes give no iPhone source.
- **Findings** (F0 to F24; full text with evidence in `frbench/stepP/findings.md` in the
  `plan-files` backup branch). Step 3 takes these first, with the eight fixes and seven rough
  edges below:
  - **F8/F7 (stops use): a research task cannot finish in its budget.** It paused at its budget
    twice with nothing written (it re-read the whole RFC 5545 each run) and finished only after
    a note; CHF 1.40 against a plan of CHF 0.48. Its wrap-up call is the most expensive one
    (cache read about 3k, cache write about 98k tokens, USD 0.27), because the prompt cache
    breaks at the wrap-up line. Continue restarts from nothing.
  - **F19 (stops use): a false "changed after the review" refusal at Merge.** On #67 the
    record's reviewed_head_sha (1052a813) equalled the GitHub head and GitHub said clean, yet
    the chain merge stopped with head_moved. Suspects in packages/runtime/src/loop/merge.ts:
    the local-sha check (about line 440), the own_change_id comparison after bringing the base
    in (about line 465) and the hostRefused /modified|head/ match (about line 640).
  - **F20 (important): a skill added after the plan is never used by the planned tasks**, not
    even after Redo with a note naming it, and nothing says so. task.skills is fixed by the plan
    (resolveRunSkillsFor `declared`, packages/runtime/src/skills/resolve.ts about line 495). This
    is the open item "agents may skip skills you switched on", seen for real.
  - **F24 (important): the reviewer accepted real misses** with grades 80 to 92: tests that
    rewrite the files they check, two edited pages that break the house-style skill the task had,
    and research without the sources the brief asked for. Related: W8j-lce-critic-skillread.
  - Medium: F18 (the take-over docs pull request and the tests task both write docs/testing.md,
    so the app makes its own conflict); F15 (chat: "Nothing has been merged yet today" two
    minutes after a merge); F13 ("go on with" a paused task gets "Nothing changed", no Resume);
    F6 (a chat change to what done looks like is read back without the new words); F3 (Settings
    keeps saying "downloading" after the sandbox download ends); F1 (the setup Done screen's
    fixed Docker line).
  - Small: F4 (chat price about 7 times the real cost), F9 (session log "promised 4 tasks" for
    one), F11 (chat-added titles cut at about 80 characters), F14 (stale tray status), F16 ("My
    earlier answer was wrong." with no earlier answer shown), F17 ("Make this a task" on every
    plain answer), F21 ("nothing merged since the last session" counts only other installs'
    merges), F23 (the stored plan summary says "$5.15" while its number is USD 1.80; not seen on
    a screen yet), F0, F10, F12.
  - Worked as a person would want: the plan in a minute and a change as one new card; chat
    budgets and changes read back with Undo; Stop in 0.4 s; tray Quit warned, stopped in 3 s and
    said so after reopening; a Merge pressed just before Quit finished; chain merges in order;
    Redo from the task list and from an Inbox conflict card; the Start dialog's "Left this
    month" always matched the ledger. No helper ran in the 17 work runs (still unmeasured).
- **The bench is gone after a restart**: the installed app, its data
  (/home/frp/fr-p) and dockerd lived in this container. The project's repository state is on
  GitHub (`forerunner-sandbox` main 5708787); the judging copy and outputs are in
  `frbench/stepP/judge` (logs and screenshots are not backed up).
- **The order from here is unchanged**: 3. fix what the project found (above, first) plus the
  eight fixes and seven rough edges (about 51 h); 4. the independent final check (about 33 h,
  up to USD 73); 5. the hand-over, about Tue 22 Dec (19 to 29 Dec).

## Status at 2026-12-09 22:56 UTC (usability first: the step-5 list ranked, A01 stopped, a real project next)

**Head: this status note**, on top of 969124ea (nothing else has joined this branch since 8 Dec).
The owner's line stays at 92% of the weekly allowance. The owner said at about 23:00 UTC that
usage was about 78% (my estimate had been 86%) and asked to keep working, so the order below
starts now. The allowance resets on Sunday 13 Dec at about 05:00 UTC; a scheduled task resumes
this session at 05:10 UTC if work stops at 92% before then.

- **The owner changed the plan (9 Dec, 21:27 UTC: "Agreed, a good plan").** In their words before
  it: tiny rounding differences (0.04 against 0.05, 0.23 against 0.22) do not matter; only a very
  different value does; the same number should show everywhere, and a correct exact number should
  exist somewhere. The aim is that "everything on the screen is more or less correct, within
  reason, and the thing works and can be used." **The step-5 plan of record v9 (15 bundles,
  about 222 h, hand-over 5 Jan) is superseded** by the order below.
- **The ranked list.** Every open item was ranked by what it does to the person (workflow
  wf_a2404210-7f8; data `frbench/triage/final-rows.json` and `frbench/triage/result.json` in the
  `plan-files` backup branch; the owner's page is https://claude.ai/artifact/AjZrzCng2rbsSpy9Vm7w9R).
  Groups: 1 stops you using it or hurts you; 2 misleads you, or might stop you; 3 a rough edge;
  4 does not matter. Of the 182 open step-5 items: group 1, none; group 2, six (about 17 h);
  group 3, 42 (about 58 h); group 4, 134 (about 127 h). 99 of them came from reading code, 55
  from reviewing tests and CI, 21 from the bench and 7 from the real model. All eight A01 items
  are group 4.
- **The eight fixes before the hand-over.** The six group-2 items:
  - W8j-skchk-pushtoken: no test proves a coding agent cannot push straight to the main branch.
  - W8j-skfind-importtoken: with a company GitHub server, a short-name import sends the token to
    public github.com.
  - W8j-skfind-httptokentest: no end-to-end test that skill downloads send the token only to
    its own server.
  - W8j-lce-paidlimit: paid work is marked failed when GitHub's request limit blocks opening the
    pull request.
  - W8j-lce-critic-skillread: a skill switched on for every agent may not reach the task
    reviewer.
  - W8j-wf-wincopy: on Windows, a repository with file names Windows cannot hold cannot be worked
    on.

  And two the ranking added (no step-5 item covered them):
  - Agents may skip skills the person switched on (about 4 h).
  - A plan can give a task a check that needs a file only another task's unmerged pull request
    creates (about 3 h; with stand-ins, two tasks were each sent back four times for this).
- **Seven rough edges are added (owner, 9 Dec, about 22:58 UTC: "that's a good new plan. Let's
  do that").** They are group 3, but a person meets them on the main screens (about 11 h):
  W8j-lce-plan-answer (Overview shows a waiting plan twice, with Open and Answer),
  W8j-lce-folder-id (Overview shows an internal folder path with a code instead of a name),
  W8j-lce-stopkept-words (after Stop, nothing says the finished work was kept),
  W8j-stf-startgate and W8j-sg-skillreadwait (Start sits silent while GitHub is slow),
  W8j-mgsk-mergehang (a Merge pressed just before quitting can silently not happen) and
  W8j-lce-captask-answer (a task stopped by the monthly cap shows Answer with nothing to answer).
- **The other groups 3 and 4 are set aside.** A group-3 item is fixed only when its screen is
  being changed for something else, or when the real project meets it; the rest go on a list
  after the hand-over for the owner to decide. Group 4 is not done.
- **A01 (money rounding) was stopped at 22:47 UTC** during its fixup2 round, to save allowance.
  Branch `fix/sk-carried-rest-a01`, head b6cbf424, backed up to
  `claude/nifty-knuth-f9udt0-backup/a01`. Up to c9506019 it passed every suite after fixup1; the
  six commits a1b8214e to b6cbf424 (figures under a centime read "less than CHF 0.01"; a review's
  claims ignore quoted task titles) are not validated and had no independent check. **Rule:** A01
  joins this branch only if every suite passes on the merged tree; there is no further
  independent round. If the merged tree fails and the cause is not quick, merge c9506019 instead
  under the same rule, or drop A01 and say so on the dashboard.
- **The order from Sunday** (about 109 h, 78 to 146; hand-over about Wed 23 Dec, 20 to 30 Dec):
  1. A01 joins, as above (about 4 h).
  2. A real project (about 13 h; what was step P): a small real project on the installed Linux
     app with the real model, on `forerunner-sandbox`, at most USD 25. First check that the test
     repository's GitHub token still works there, then write the project and every line to be
     typed, and put that on the dashboard before any money is spent.
  3. Fix what it finds, the eight fixes and the seven rough edges above (about 51 h), each with a
     failing test first, an independent review and every suite.
  4. The independent final check (about 33 h; real model up to USD 73), which must see a budget
     and the monthly cap stop work midway.
  5. The hand-over (about 8 h). Then the owner installs the build and walks the six steps on
     Linux and Windows, then the phone review.
- **Owner questions keep their defaults:** no Helpers row (HL-12), full local test runs, no cloud
  sessions, gitleaks as is. Optional before about 18 Dec: a second GitHub account, a Claude login,
  and the cap for the final check (USD 73, or 45).
- **Real-model money:** USD 1.38 of the USD 100 spent.

## Status at 2026-12-08 14:10 UTC (steps 1 to 4 merged; green on Windows, Linux and Android; step-5 plan of record v9; paused before the 92% line)

**Head: this status note**, committed on top of dea163df (pushed 11:01 UTC; every commit signed).
The weekly allowance resets on Sunday 13 Dec at about 05:00 UTC; a scheduled task resumes this
session at 05:10 UTC. The owner's line stays at 92%. This window stopped early on purpose: there
is no usage reading since 6 Dec (17% at 16:20), the 92% line was forecast for about 18:00 to
19:00 UTC, and no step-5 stage fitted safely before it.

- **Merged since 6 Dec:** step 1, the Stop fix (61f647aa, 6 Dec 22:10); step 2, live-early
  (8c61e015, 7 Dec 12:56); step 3, helpers-core (960dba1e, 7 Dec 19:21); step 4, helpers-visible
  (350e3949, 8 Dec 07:18, logged under U-101 in baf73769). Each had a fix, an independent review,
  fix-up rounds until an independent check passed, and a merge that ran every suite (the helper
  container case on a real Docker engine).
- **Windows was red on baf73769** (CI 48009542949): helpers-copy.test.ts planted a git config with
  native `C:\` paths, which git rejects as a config file. Fixed in f1214b7c (testenv/src/git-config.ts:
  forward-slash, quoted forms Git for Windows parses). The next CI run (48023368569) then failed
  the Android keystore case at 20.6 s (2.2 to 5.0 s in 16 earlier runs). The investigation found a
  runner stall of about 40 s on that machine (other workers slowed 4 to 90 times in the same
  seconds), not a code change. 63f54297 bounds every keytool call (120 s, named, timed, password
  redacted; test first) and the real-keytool case prints its call timeline when it fails. No
  timeout was raised and CI was not re-run. Both merged at dea163df.
- **Green everywhere on dea163df:** CI 48045574878 (every job, gitleaks included), Desktop app
  48045575090 (installers, Windows window check, UI unit tests on both; done 11:42), and the
  plan's Android baseline, android.yml 48057932767 started by workflow_dispatch (build and
  emulator tests, green 12:34; the last green Android run before it was 47467218358 on 5 Dec).
- **Step 5 (sk-carried-rest) is planned, not started. Plan of record: v9**,
  `frbench/step5-bundle-plan-v9.json` (copy: `frbench/step5-plan-of-record.json`) in the
  `plan-files` backup branch (`claude/nifty-knuth-f9udt0-backup/plan-files`); its run record is
  `frbench/runW8-step5-plan-v8-result.json` (the four layer sweeps, v8, recheck v8, v9, recheck
  v9 = pass). 189 items (182 open, 5 already fixed, 2 outside step 5), 74 never cut by the
  definition (money, security, privacy, writing to the person's work, a false sentence the person
  reads, and a missing test of any of these), 15 bundles plus the conditional C01, two lanes,
  three merge trains. Lane A runs in series from A01 (money rounding); lane B (B01 the two-person
  cause, bisect capped at 14 runs; B02 tooling) runs beside it with no shared file. All 74
  never-cut items are in A01 to A08 and are done when train T2 merges: the stop line. About
  222 h (210 to 251); no bundle's fix is above 10 h (nine are at 10.0). Calendar (central): T1
  Tue 15 Dec, T2 Tue 22 Dec, T3 Wed 30 Dec, step F Mon 4 Jan, step P and the hand-over Tue 5 Jan;
  best case hand-over Wed 30 Dec, worst Sun 17 Jan; if narrowed to the stop line, Tue 29 Dec
  (23 Dec to 4 Jan). The android.yml baseline the plan puts first is done (above).
- **How the plan was checked, and the lesson for step 5.** Rechecks of v5, v6, v7 and v8 each
  found never-cut sites the plan had not placed: the critic's skill check at the tool and the
  hook (v5), three of the five change dialogs (v6), test configs, money tests and a Skills
  sentence (v7), and in v8 a sandboxed check runner that shows a secret in check output
  (loop/critic.ts sandboxCheckRunner) and a CI job that uploads logs unscanned. v8 added four
  independent layer sweepers over all 74 items, which found 159 more sites. v9's recheck passed;
  its one non-never-cut note (B01 is not a narrowing candidate) was applied by hand. **Lesson:**
  the plan's file lists are a floor. Each bundle's fixer and its independent reviewer derive the
  rule's sites from the code themselves, at every layer (callers, alternate runners, UI call
  sites, docs, tests and test configs, CI uploads, scripts), and the review fails a bundle that
  leaves one out.
- **The session lead's decisions for step 5** (in the plan's `lead_decisions`): D1 the never-cut
  definition applies to every item (the triage marks are a floor); D2 the two-person app fix, if
  any, is the conditional bundle C01 in T3; D3 pause points after every stage, backed up to
  `claude/nifty-knuth-f9udt0-backup/<bundle>`, and no stage starts if it would cross 92%; D4
  every sweep run by git grep at baf73769; D5 each train's head is pushed to a backup ref and
  ci.yml, desktop.yml and android.yml are started there by workflow_dispatch; the main-line push
  waits for the Windows and Linux test jobs and for android.yml (every train changes app code;
  AGENTS.md's definition of done); D6 no pipelining (usage, not wall time, is the limit); D7 each
  Windows half gets a windows-latest test where it can; D8 15 bundles, no fix above 10 h.
- **Owner questions, each with its default** (the dashboard lists them): stop step 5 at the T2
  line (default no); build the Performance page's Helpers row, HL-12 (default not built: the eight
  specialists other than the coder and the researcher keep helpers off); what closing a change
  dialog does while its Inbox card waits (Settings change, credential policy, email mode, Create
  a repository, Changes undo; default: the user guide's rule on all five, closing answers No and
  each dialog says so; needed before A08; the never-cut part is fixed either way); GitHub checks
  replacing local runs (no); the gitleaks merge-commit step (keep as is); a cloud trial (no).
  Still asked: the weekly usage figure and the GitHub plan (Free or Pro).
- **Carried items** are in `frbench/helpers-visible-leftovers.md` (SK-hv-1 to 25, NEW-1 to 8) and
  are placed in the plan: NEW-6 (apksigner has no time bound) and NEW-7 (keystore refusal wording
  not pinned) in B02; NEW-8 is never cut and in A04 (CI's secret scan of test logs reads folders
  the run already removed, so it can never fail; the Windows unit shards upload no test logs).
- **CI facts:** pushes to `claude/*-backup/**` do not start CI, so a backup ref is tested with
  workflow_dispatch. On a hand-started run gitleaks scans every ref and is red from the
  `plan-files` backups (old bench files); read the job list, not the run's conclusion. The
  backup script no longer stores `*.out` files.
- **Real-model money:** USD 1.38 of the USD 100 spent (6 Dec). Step F may use about USD 73.6;
  step P about USD 25.

## Status at 2026-12-06 13:00 UTC (skills part 4 merged; real-model check done; live-early planned; stop fix running)

**Head: 9cc1aee7** (pushed; every commit signed; this note is committed on top). Work resumed at
05:15 UTC after the weekly reset at 05:00. Usage was 11% at 12:59 UTC; the owner's line stays at
92% (owner, 1 Dec: "ok lets say 92%").

- **Windows is green again.** W8j-win-skfindred, the first fix after the reset: f83fefa3 (a git
  skill source is read without a checkout, so a name Windows cannot hold never stops it) and
  0e86b11e (the skills list says a project's skills are still being read and looks again when the
  read ends); independent review pass. CI 47620865729 and the Desktop app 47620865717 on 0e86b11e
  passed on Windows and Linux; the Desktop app's Windows UI unit tests took 41 of their 60 minutes.
- **Skills part 4 (skills-agents) is merged** at 9cc1aee7 and logged under U-099 with this note. The
  fix (wf_a429f7b6-874) took the branch from c108ffe4 to 7fd4024d: the project manager names which
  of a specialist's skills each task gets (migration 0014, `task.skills`; the plan card's and the
  drawer's "Skills:" line), and it verified the words, copy-in, ceiling, preload, chat, critic,
  cloud runner and injection items the stopped run had built. Its review was fix-needed with two
  blocking findings: B1, the parts a split adds lost the plan's skills; B2, three of SK-36's four
  injection checks were not built. The fix-up added 78753e7c (each part keeps the task's list) and
  96351a35 (the critic told to approve, the plan's drop rule and budget, the task check's fence).
  The independent check of the fix-up (wf_f73fdf7e-3e3) passed. The merge (wf_c63e8159-977):
  `pnpm check` 644 files, 7085 passed, 7 skipped; UI 137 files, 2247 tests; Playwright 48; the cloud
  runner 78; integration with Postgres 119 passed, 5 skipped; e2e 28; injection 136 of 136, the 22
  skill cases among them; the bench skills journey 22 of 22, a walk with a skill on for one
  specialist only: 13 of 13; smoke 25 of 25; migration 0014 on an old SQLite store (6 of 6 checks)
  and on Postgres (schema 13 to 14); 23 commits signed. CI 47650772446 and the Desktop app
  47650772499 on 9cc1aee7 were running when this note was written.
- **The model key works in new sessions only.** The owner gave a new key on 6 Dec (about 09:40
  UTC). This session's environment was read when it started (05:11) and its key test still gets
  401, so real-model checks run in a separate cloud session (session_01RnhAjgSyV2Z76gdRnQa32t,
  "Forerunner real-model check"), which reports back to this one. The owner raised the budget for
  real-model checks to USD 100 in total ("feel free to increase budget for checks up to 100").
- **The early real-model check is done**, at 7fd4024d (skills-agents before its fix-up), on the
  stand-in GitHub, for USD 1.38 of its USD 30 cap: 245 model calls (chat 76, specialist 97, critic
  69, intake 3). Report `/tmp/frbench/live-broad/report.json`.
  - Works: a plan from one line, then the work runs; a run on a repository stopped by the person.
  - Mostly works: thinks longer or hands over to a stronger model; chat changes tasks; one
    repository, one project; skills with the real model; the monthly cap; first look.
  - Partly, not good enough yet: remembers past work (3 of 12 past answers carried the record's
    date; recall was called on 3 of 12); pause at a budget and continue.
  - Not reached on the real model: a pause in the middle of work at a task budget (after the
    wrap-up line), and a stop in the middle of work at the monthly cap. Step F checks both.
  - 27 findings (triage wf_09904a24-fe4, `/tmp/frbench/live-broad/triage.json`): 21 make the new
    area **live-early** (11 never cut), planned before helpers-core; 3 were merged into those as
    duplicates; 3 went to sk-carried-rest (W8j-lce-budgetround, W8j-lce-critic-skillread,
    W8j-lce-stopkept-words).
- **Five repeats** (wf_5278c914-859, `/tmp/frbench/regressions-trace-2026-12-06.json`): five
  live-early items repeat earlier items that were closed as fixed: W8j-lce-retrylogcost
  (L4-money-110), W8j-lce-goaheadfloor (L4-chat-201), W8j-lce-factdates and W8j-lce-absentwords
  (L4-chat-101), W8j-lce-openoffered (L4-chat-104). None came back after a later change: each was
  closed when only part of it was done, and none was re-checked on the real model before it was
  called fixed (the key was refused until 6 Dec). live-early's fix note
  (`/tmp/frbench/live-early-fixnote.md`) binds four rules for these five:
  1. Fix the whole rule the earlier finding named, on every path.
  2. The test must be able to fail: never assert words the test's own scripted reply supplies; use
     real prices, a long history, a centime edge, and an invariant where there is one.
  3. Show it fail on the base first, and on the commit before the earlier fix where you can.
  4. Write a live_check step that measures the earlier finding's own bar on the real model (for
     example LC-C10: at least 10 of 12 past answers dated), so step F measures it again.
- **Step P, a real project (owner, 6 Dec, about 09:50 UTC), verbatim:** "we will use linux and
  windows.  before handover, but after completing the build, you should allocate about $25 US and
  plan and then run a real project using Forerunner to test it yourself in a real environment. That
  means you should design a small project and figure out how you will prompt Forerunner to do that
  project. Try to test many features in an organic way, and then actually produce the final output
  of the project and then critique it and then take notes of everything that worked and didn't
  work along the way. So try to do like a true end-to-end small project once the build is
  finished." The plan is `/tmp/frbench/plan-step-P.md` (P-1 design, P-2 run on Linux, P-3 the
  project's output and its critique, P-4 notes, P-5 never-cut findings fixed before G). Of the USD
  100, the early check used 1.38, P gets about 25, and F gets the rest.
- **Platforms: Linux and Windows, no Mac.** G's checklist and G2 are walked on both.
- **Running at this note**: the stop fix (wf_be90143c-5ea, on 9cc1aee7, in
  `/tmp/frbench/wt-sk-stopfix`; script `.claude/worktrees/_wf-scripts/forerunner-sk-stopfix.js`):
  W8j-sgfu-stopmiss, W8j-sgfu-laterow and W8j-sgfu-stopcleanup, then W8j-wf-firstfail, then
  W8j-ci-uiwinsplit (the split of `apps/ui/test/real-daemon.test.ts`), then three reviews, and a
  fix-up and a second review if one is blocking.
- **Plan files**: sk-carried-rest has 119 items, 23 never cut (the stop fix's items among them);
  live-early 21; helpers-core 12; helpers-visible 10. Routing re-run order now ends: ...
  route-sk-winred.cjs, route-sk-winfix.cjs, route-sk-agents.cjs, route-live-early.cjs. Do NOT
  re-run place-sk-areas.cjs.

**To continue:**

1. Read the stop fix's result; merge it the same way as an SK area; CI and the Desktop app green on
   Windows and Linux.
2. Each SK area from here:
   `node /tmp/frbench/build-sk-area.cjs <key> <wave> <base, 40 hex> "<base note>" <fix note file>`
   writes `.claude/worktrees/_wf-scripts/forerunner-sk-<key>.js` (fix, review on the bench, fix-up;
   no merge). live-early is wave 46 with `/tmp/frbench/live-early-fixnote.md` (its script there now
   was built at 10:56 on 0e86b11e: build it again on 9cc1aee7, or on the head after the stop fix,
   before live-early starts), helpers-core 47, helpers-visible 48, sk-carried-rest 49, each with its
   own note. After a fix-up, an independent check of it; then
   `node /tmp/frbench/build-sk-merge.cjs <key> <origin head> <previous fix branch or ->` and the
   merge.
3. Order: live-early, helpers-core, helpers-visible, sk-carried-rest, then F (the real-model final
   check, in a session with the new key; it re-checks what the early check found and the two paths
   it did not reach), P, G, G2 (walked on Linux and Windows) and H (the phone).
4. Keep the real-model check session until live-early is merged (its container holds the
   evidence), then archive it.
5. Each check-in as before: key test, journals, reports, routing, merges, WIP patches and backup
   branches, usage, CI and the Desktop app on Windows and Linux, status note, plan-file backup,
   dashboard, short owner status.

## Status at 2026-12-05 14:50 UTC (wave 8 W8h to W8j merged; skills parts 1 to 3 merged; paused before the 92% line; part 3 red on Windows)

**Head: 77a583c1** (pushed; every commit signed and verified by GitHub; this note is committed on top). CI on e01c51ba (the split
jobs) passed on Windows and Linux: check (ubuntu-latest) 15 of its 45 minutes, app tests
(ubuntu-latest) 27 of 45, check (windows-latest) 10 of 60, unit tests 1 and 2 of 2 (windows-latest)
18 and 26 of 60. **CI on 8b716ba4 (skills part 3) is red on Windows only**: `unit tests 1 of 2
(windows-latest)` failed three cases that merge added (W8j-win-skfindred below, the first fix after the
reset). Every other job passed: check (ubuntu-latest) 14 minutes, app tests (ubuntu-latest) 14, check
(windows-latest) 12, unit tests 2 of 2 (windows-latest) 28; the SK-8 container case (a run's skill copy in
the Docker sandbox) ran and passed in check (ubuntu-latest). The Desktop app run on 8b716ba4: both tauri
builds and the Linux UI tests passed; the Windows UI job was still running at the stop. CI on 77a583c1
(docs and ci.yml comments only) was running at the stop; it is expected to show the same Windows failure. Weekly usage reached 90% at 14:33 UTC, so the work stopped before the owner's 92% line (owner,
1 Dec: "ok lets say 92%"); work continues after the reset on Sunday 2026-12-06 at 05:00 UTC (a continuation is scheduled
for 05:10 UTC).

**The real-model check (plan step F) is blocked.** The Anthropic key in the environment
(`FORERUNNER_ANTHROPIC_API_KEY`) has been refused by api.anthropic.com with 401 authentication_error
since 4 Dec at about 21:50 UTC, when the early check stopped at its first call, and at every
check-in since. Step F, and the early real-model check the owner approved ("yes check.",
at most USD 2.00, no new step after USD 1.70, the app's monthly cap at CHF 1.60, the stand-in GitHub
only), wait for a working key. Test it with the status-only check (prints the HTTP status, never the
key); never print, log or commit the key, never ask the owner to paste it.

- **Merged this week** (each area fixed, reviewed independently on the bench, fixed up where the
  review found blocking problems, and merged with the full validation: unit, UI, Playwright,
  integration, e2e, injection, smoke):
  - W8h areas 4 to 8 (3b15e9f0 to f8e8bb60, 2 Dec);
  - W8i, 10 areas (7544f563 to 3ca9f16b, 3 Dec);
  - W8j, 5 parts (4 Dec): every budget the person sets is kept in CHF (84b8305a), Quit waits for
    what it must finish (6afcf07a), the Start dialog tells the truth (64312082), the carried items
    (9f0d2587), plain words (d639a9e5);
  - SK part 1, the carried never-cut items (54776bf5); part 2, agents use the skills the person
    switches on (38a13a69, logged as U-099; docs aea8f536);
  - C-1: a server that listens and then crashes is told with its crash (08995cfe, 58f46fa1;
    U-100; the check step fe933779);
  - a run reads its project's skills once (581c5f7a);
  - the cloud-runner overnight case: the Linux failure was the test's own clock (it moved the
    simulated clock about 8 hours per real second while a run worked, so a 30-minute run timeout
    fired after a few hundred ms of real work on a busy runner); not a product fault, no person
    affected, no money; the test now holds the clock while the session works (8b003557, review ok);
  - CI: the Linux and Windows checks are split into jobs that fit their limits; no limit was raised
    (e01c51ba);
  - a test case that had become ten times slower since the skills-run merge stops its session again, and the docs
    say what the Windows pool message is (aed4da55, 61a1b11a);
  - SK part 3, finding and fetching skills (16518b63, logged under U-099 with e75401c4, merged with origin in
    8b716ba4; every commit signed and verified; red on Windows, see above);
  - the CI split's review (verdict fix-needed: one false sentence) and its doc fix: the Windows unit
    shards can move a file near the cut, and the CI times are as measured (77a583c1; ci.yml comments only).
- **In progress at the stop**:
  skills-agents (SK part 4) stopped at c108ffe4, backed up as
  `claude/nifty-knuth-f9udt0-backup/sk-skills-agents`; nothing uncommitted (WIP patch
  `/tmp/frbench/wip-skills-agents-140.patch` is empty). Its branch starts at fix/skills-find (ee965bf0)
  and has 11 commits of its own: Use in names each agent one way and only agents there are, and the
  after-start line says what the person did; one skills copy per run, never in git status; planning
  and the task check carry the project manager's skills, priced (SK-29); chat and a task's review use
  their skills, priced (SK-30, SK-31); every agent the Used in line names loads the skill, and the cloud
  runner says it uses none; the injection channel covers chat, the critic, planning and the task check
  (SK-36); the API-key and subscription cases (SK-35); ADR 0124 says what is left unbuilt; lint and
  typecheck fixes; apps.md. **Not built**: plan skills (SK-26), the migration (SK-27), the plan card
  and drawer (SK-32). Its validation, bench step and report were not finished, and it has had no
  independent review.
- **Plan files and scripts**: `/tmp/frbench/phaseE.json` (indent 1) and `wave8-plan.json` (indent 2,
  areas mirrored) hold the SK areas still to do: skills-agents, helpers-core, helpers-visible,
  sk-carried-rest (95 items, 17 never cut, 11 major). Every leftover was routed by a tagged, idempotent script
  (`frbench/route-sk-*.cjs`; back up, run twice, compare md5). Order when one is re-run:
  route-sk-winstopghost.cjs (with
  `SG_DONE=W8j-sg-planfigrace,W8j-sg-poolmsg,W8j-sg-siblingrecord`), then route-sk-skillsfind-review.cjs,
  route-sk-cloudrunner-review.cjs, route-sk-sgfollowup.cjs, route-sk-mergeskfind.cjs, route-sk-citime.cjs and
  route-sk-sgfureview.cjs, then route-sk-winred.cjs.
  Do NOT re-run place-sk-areas.cjs.
- **First in sk-carried-rest** (may be built as their own small fix before helpers-core, after
  W8j-win-skfindred, which goes first of all, see step 3 below): two never-cut
  Stop problems the person meets, W8j-sgfu-stopmiss (Stop just after a session starts can answer
  'stopped' while the agent keeps working and spending) and W8j-sgfu-laterow (for a project linked to
  GitHub the session row can appear up to a minute late, with nothing to press Stop on; the independent
  review confirmed the first by experiment: Stop answered 'stopped' while both tasks ran and CHF 0.04 was
  spent), then W8j-sgfu-stopcleanup (the review's blocking finding on aed4da55: the plan-figure case's
  cleanup passes slowly instead of failing when its Stop misses), then W8j-ci-uiwinsplit: the Desktop app's Windows UI test job takes 54 to 55 of its 60 minutes, almost all
  of it apps/ui/test/real-daemon.test.ts; split the file, never raise the limit. Reports are
  `frbench/runW8-SK-*.json`; the session log is `frbench/status-notes.md`.

**To continue (Sunday 6 Dec, after the reset):**

1. Restore `/tmp/frbench` from `claude/nifty-knuth-f9udt0-backup/plan-files` if it is missing
   (`git fetch origin 'refs/heads/claude/nifty-knuth-f9udt0-backup/*:refs/remotes/origin/backup/*'`,
   then `git archive origin/backup/plan-files frbench | tar -x -C /tmp`, and
   `git archive origin/backup/plan-files workflow-scripts | tar -x -C /tmp/frbench`; copy the
   `forerunner-phase-e6-SK2.js` and `merge-sk-*.js` files to `.claude/worktrees/_wf-scripts/`).
2. Key test (status only). If it works, run the early real-model check with the caps above
   (script `forerunner-live-early-chat-wf_f8bfb8b5-925.js` in the workflow scripts).
3. Then, before any other work, make CI green on Windows again (W8j-win-skfindred, its own small fix on
   claude/nifty-knuth-f9udt0: fix, independent review, push, CI green on Windows and Linux). Two
   SK-14 cases in packages/runtime/test/skills-sources.test.ts write a fixture file named `what?.md`,
   which Windows cannot create (ENOENT), so they never reach their checks there; build the fixture so it
   exists on every computer and keep every assertion. The case 'a project whose read hangs shows its last
   list ...' in packages/runtime/test/skills-find-repo.test.ts got an empty list instead of two entries on
   Windows: find whether the test or the product is at fault, and fix the product if a person would see no
   skills. The failure lines are in
   `/tmp/frbench/ci-8b71-unit1-win-failures.txt`; the full log is
   `gh api repos/joelwellbournewood/forerunner/actions/jobs/145697143586/logs`.
4. skills-agents: do NOT simply resume SK2 (wf_4ba92a5a-1ca): its fix stage starts over in a fresh
   worktree and would reset the branch. Build a continuation agent that checks out
   `claude/nifty-knuth-f9udt0-backup/sk-skills-agents` (c108ffe4), applies
   `/tmp/frbench/wip-skills-agents-140.patch` (empty at this stop: everything is committed),
   and finishes the area's items in order (never-cut first; what is done is in the commits'
   subjects), then the review and the merge (`node /tmp/frbench/build-sk-merge.cjs skills-agents
   <origin head> fix/skills-find`, copy to `_wf-scripts`, launch with scriptPath).
5. Then the first items of sk-carried-rest as their own small fix (W8j-sgfu-stopmiss,
   W8j-sgfu-laterow, W8j-sgfu-stopcleanup, W8j-ci-uiwinsplit), then helpers-core, helpers-visible and
   the rest of sk-carried-rest the same way (fix, independent review,
   fix-up if blocking, per-area merge), then F (needs a working key), G (hand-over), G2 and H
   (phone).
6. Each check-in: key test, journals, reports, routing, merges, WIP patches and backup branches,
   journals copied, usage, CI and the Desktop app on Windows and Linux, status note, plan-file
   backup, dashboard (https://claude.ai/artifact/RvYzCVB4ueAM6P8B2PeaXY), short owner status.

## Status at 2026-12-02 09:00 UTC (wave 8 through W8g merged, W8h half merged; paused at the weekly limit)

**Head: 0402fb6** (pushed; every commit signed). CI run 379 on it is green on Windows and Linux.
The Desktop app run 127 built on Linux; its Windows job failed three timing-sensitive UI tests in
`apps/ui/test/real-daemon.test.ts` ("a task a session is running"), which passed in CI's own Windows
check on the same commit and have failed now and then on Windows since W8g; a re-run was requested,
and finding the cause is the first item of the next area (below). Weekly usage was 89% at 07:44 UTC;
work stops at the owner's 92% line (owner, 1 Dec: "ok lets say 92%") and continues after the reset on
Sunday 2026-12-06 at 05:00 UTC (a continuation is scheduled for 05:10 UTC).

- **This week merged**: W8c (79b383b, 29 Nov), W8d (e156a1d), W8e (be996f5, 30 Nov), W8f
  (065fe44, 1 Dec), W8g (63948f9, 1 Dec 22:06: w8g-github-work, w8g-own-devices, w8f-feed-tail,
  w8g-start-money, w8g-journey-tail), the dependency audit fix (af78b12: patched cross-spawn,
  react-router and ws after advisories published 1 Dec; CI and the Desktop app no longer run for the
  session's backup branches `claude/nifty-knuth-f9udt0-backup/**`), and W8h areas 1 to 3 (0402fb6,
  2 Dec 07:16: w8h-github-work-rest, w8h-github-words, w8h-own-devices-rest). Each area was fixed,
  reviewed on the bench independently, fixed up where the review found blocking problems, and
  merged with the full validation (audit, unit, UI, Playwright, integration, e2e, injection 108/108,
  smoke journey 25/25).
- **The machine was replaced on 1 Dec at about 10:26 UTC.** The plan files came back from the
  backup branch; W8g's first build (about 5 hours, not yet pushed) was lost and redone from its
  saved reports in about 11 hours. Since then every area branch is pushed to
  `claude/nifty-knuth-f9udt0-backup/w8g-*` and `.../w8h-*` at each check-in, and each run's journal is
  copied to `/tmp/frbench/journals/` before the plan-file backup. Two later container restarts lost
  nothing (resumed from the journal).
- **W8h** (run `wf_d7627aa5-b94`, script `.claude/worktrees/_wf-scripts/forerunner-phase-e6-W8h.js`)
  has 8 areas, split for size on 1 Dec (`frbench/split-w8h-areas.cjs`): 1 to 3 merged; 4
  `w8g-start-tail` fixed at 3599e20 (branch `fix/w8g-start-tail`, backed up), its review was
  running when work stopped; 5 `w8h-start-tests` (8 items; first: the Windows test flake,
  W8h-flake-win); 6 `w8f-words-fake` (22 items, 9 never cut) and 7 `w8h-words-redo` (23 items)
  must each be split again before they start (an area of more than about 8 items runs out of room; at 09:00 they hold 23 and 28 items, and w8h-start-tests 11);
  8 `w8f-chat-tail` (6 items, 2 never cut). Every leftover of W8g and W8h was routed by a tagged,
  idempotent script in `frbench/` (route-w8g-*-redo.cjs, route-w8h-*.cjs) into a later area; the
  open never-cut items are listed in `frbench/w8h-never-cut.json` (34).
- **The owner's decisions this week**: wrap-up at 92% weekly usage; D10 (agents use skills as
  declared; helpers per sub-agent read, draft, check and research, with a subset of the parent's
  skills; defaults HQ-1 a and HQ-2 a stand unless the owner answers); the feature status table is
  information only. Asked what "a result is three lines at most" means: it is the session summary
  (design section 5 rule 1), not the work: files, reports ("The whole report"), Details and Chat
  answers are as long as the task needs; no rule changed.

- **2 Dec 09:35 UTC, at the stop:** W8h was stopped at the 92% line during area 4's fix-up (`w8g-start-tail`): its review found one blocking problem (the person's other computer was promised a pull request it cannot open); the fix-up had built it (224442e, rewritten from 01d632d, backed up as `claude/nifty-knuth-f9udt0-backup/w8h-fixup-w8g-start-tail-2`) but had not finished its validation, so the resume reruns the fix-up from that branch. The Desktop app run 127's Windows job passed on re-run (the window check too): the UI failure on 0402fb6 was the timing flake routed as W8h-flake-win.

**To continue (Sunday 6 Dec, after the reset):**

1. Restore `/tmp/frbench` from `claude/nifty-knuth-f9udt0-backup/plan-files` if it is missing
   (`git fetch origin 'refs/heads/claude/nifty-knuth-f9udt0-backup/*:refs/remotes/origin/backup/*'`,
   then `git archive origin/backup/plan-files frbench | tar -x -C /tmp`), and the workflow scripts
   (`git archive origin/backup/plan-files workflow-scripts | tar -x -C /tmp/frbench`, then copy the
   `forerunner-phase-e6*.js` files to `.claude/worktrees/_wf-scripts/`).
2. Check the Desktop app on 0402fb6 (run 127's re-run, or the next run); a red Windows UI run is the
   flake routed as W8h-flake-win unless it fails in a new place.
3. Resume W8h: if the run's journal is still at
   `~/.claude/projects/<session>/subagents/workflows/wf_d7627aa5-b94/journal.jsonl` (or put back from
   `/tmp/frbench/journals/`), resume with `resumeFromRunId: wf_d7627aa5-b94` after removing stale
   worktrees; otherwise restore the area branches from the backup refs and build a sub-run of the
   areas left with `node build-wave8-args.cjs` (base 0402fb6).
4. Split `w8f-words-fake` and `w8h-words-redo` before they start, never-cut items first.
5. Merge each finished W8h area as 1 to 3 were (full validation, smoke, signatures, push; CI and the
   Desktop app on Windows and Linux). Then SK (skills-run, skills-find, skills-agents, helpers-core,
   helpers-visible), F (final check), G (hand-over), G2 and H (phone).

## Status at 2026-11-25 06:10 UTC (wave 8 W8a and W8b merged; paused at the weekly limit)

**Head: 25010cf** (pushed, 45 signed commits since 8299aa3). CI run 340 and Desktop app run 95
on it were running when this was written (8299aa3 had CI 339 and Desktop app 94 green). Weekly
usage was 81% at 05:18 UTC; work paused here, as the owner asked, and continues after the reset on
Sunday 2026-11-29 at 05:00 UTC (a continuation is scheduled for about 05:30 UTC).

- **Wave 8 (D9, working together through GitHub)** was re-planned on 24 November (workflow
  `wf_c1e0c5cc-9d7`, four independent checks, all 51 findings taken in): 12 areas in five
  sub-runs, `frbench/wave8-plan.json`; the areas are in `frbench/phaseE.json`.
- **W8a merged at 8299aa3** (24 Nov): `w8-two-homes` (two Forerunners side by side in tests and on
  the bench), `w8-issue-host` (the GitHub issue and comment port with both stand-ins),
  `w8-repo-guide` (the repository guide and doc ownership).
- **W8b merged at 25010cf** (25 Nov): `w8-status-write` (one pinned status issue per project, one
  comment per Forerunner, no costs; the status pull request is gone; ADR 0122), `w8-together`
  (Work together from the Overview and from chat; Add to it drafts in the background and survives
  a Quit), `w8-l4-leftovers` (run L4's start, session and money words). Every area was fixed,
  reviewed on the bench (each review found blocking problems, all fixed in the fix-ups), merged
  with the full validation (unit, UI, Playwright 40, e2e 25, live harness, injection 93) and the
  smoke journey. Two container restarts during W8b (00:20 and 01:35 UTC) lost nothing: the run
  resumed from its journal, and an unfinished fix-up's test was kept as a patch.
- **W8b's leftovers are collected but not yet placed**: `frbench/leftovers-W8b-raw.json` (87 raw
  items from the fix, fix-up, review and merge reports, many repeated). Never cut:
  **L4-money-105** (a review-only pass is priced at the whole remaining estimate, `runner.ts`
  priceNow; the fixer deferred it because runner pricing was outside its area's regions, and the
  review accepted that) goes to the W8c-W8e area that owns runner pricing and the start check.
  Below the cut line and carried: W8-join-3 (a joined project's docs pull requests listed as
  information only), the status board's 'Waiting for Claude' line and 30-minute refresh test,
  L4i-left-17/-19/-21/-23/-24 and the rest named in the reports.
- **The owner's itemized to-do list** (150 items) is on the status dashboard and in
  `frbench/todo-data.cjs`.

**To continue (Sunday 29 Nov, after the reset):**

1. Restore `/tmp/frbench` from `claude/nifty-knuth-f9udt0-backup/plan-files` if it is missing.
2. Check CI and the Desktop app on 25010cf (runs 340 and 95, or later); fix any red first.
3. Place W8b's leftovers from `frbench/leftovers-W8b-raw.json` into the W8c-W8e areas the way
   W8a's were (`place-w8a-leftovers-part1.cjs` and `-part2.cjs`: dedupe, route by file ownership in
   `wave8-plan.json` shared_files, tag "(W8b leftovers)", L4-money-105 never cut).
4. Build and run W8c: `node build-wave8-args.cjs W8c 25010cf "<note>"`, then W8d and W8e, one at a
   time, with the same post-processing (stage reports, merge, push, signatures, CI and the Desktop
   app on Windows and Linux, leftovers, plan-file backup, dashboard).
5. Then F (`runL4-plan.json` final_check plus wave 8's final_check_additions; live budget used so
   far USD 16.50 of 40), G, G2 and H as described below.

## Status at 2026-11-24 10:30 UTC (run L4 complete; wave 8 being re-planned)

**Head: c15d75e** (pushed). CI run 337 on it is green on Windows and Linux; the Desktop app
workflow run 93 was still running when this was written (run 92 on 0c89b72 was green). Weekly
usage: 55% at 08:05 UTC, rising about 1% an hour; work wraps up at about 86% and continues after
the reset on Sunday 2026-11-29 at 05:00 UTC.

- **Run L4 is complete.** Nine sub-runs, L4a to L4i, 15 areas, merged one at a time from 22 to
  24 November, each fixed, reviewed independently on the bench, fixed up where the review found
  a blocking problem, merged with the full validation and the smoke journey, then pushed and
  green in CI. The fixers made 166 fixes and the reviews' fix-ups 50 more. The last sub-run, L4i
  (`l4-starts-carried`, `l4-chat-final`, `l4-github-carried`, with the owner's Close button for
  a cancelled task's pull request), merged at c15d75e: 39 signed commits; after the merge 6297
  unit, 1548 UI, 40 Playwright, 25 e2e, 63 live-harness and 92 injection cases passed, and the
  smoke journey 25 of 25.
- **0c89b72** gave three git-heavy cases in `packages/runtime/test/loop-docs.test.ts` the 60 s
  timeout the runtime's other git cases use (CI 335 on Windows ran one past the 20 s default;
  no assertion changed).
- **Leftovers of run L4's last sub-run**: `frbench/leftovers-L4i.json` (67 raw items, many
  repeated across stages). Never cut: the phone's plain "start" (remote watcher) skips POST
  /sessions' refusals, the monthly cap among them (phase H, or wave 8 if an area touches the
  remote watcher); W15-01's sole-linked rule lets the scaffold and Try again write into another
  project's unmarked open `fr/docs-scaffold` pull request (wave 8). Early: the UpdatesPage
  `me?.id ?? "human"` race behind one `e2e/updates.spec.ts` failure. Decided: an Assisted chat
  task's description is read back only when the model wrote it (the L4h-left-1 rule).
- **Wave 8 re-plan, under way** (workflow `wf_c1e0c5cc-9d7`): readers wrote
  `frbench/wave8-codemap.md`, `frbench/wave8-oldplan-mapped.json` and
  `frbench/wave8-leftovers-classified.json`; a planner writes `frbench/wave8-plan.json` (about
  10 areas in sub-runs of two or three, the run L4 area shape), four independent checkers test
  it (code truth, the owner's decisions and words, validation, security and money, completeness
  and size) and the planner revises it. The frame is `frbench/wave8-replan-brief.md` and the
  owner's D9: each person runs their own Forerunner with their own keys and budgets; one project
  per repository; the pinned status issue is where each Forerunner announces its work.
- **Owner items** (none blocking): a second GitHub account for wave 8's live two-person check;
  requirements F.1 to F.7 re-based on GitHub (asked once the plan is checked); the decisions the
  owner can overrule are listed in the plan files' decisions and on the status dashboard.

**To continue:**

1. Restore `/tmp/frbench` from `claude/nifty-knuth-f9udt0-backup/plan-files` if it is missing
   (as in step 1 below).
2. If `frbench/wave8-plan.json` has its `check_answers`, the re-plan finished; else resume the
   workflow from its script with `resumeFromRunId: wf_c1e0c5cc-9d7`.
3. Put wave 8's areas into `frbench/phaseE.json`, build each sub-run's workflow copy from
   `forerunner-phase-e6.js` the way `build-runL4-args.cjs` does, and run the sub-runs one at a
   time, with the same post-processing as run L4 (save the stage reports, check the merge, the
   push and the signatures, CI and the Desktop app on Windows and Linux, place the leftovers,
   back up the plan files).
4. Then F (the final check: `runL4-plan.json` final_check plus wave 8's additions; live budget
   used so far USD 16.50 of the owner's USD 40), G, G2 and H as described below.

## Status at 2026-11-17 16:50 UTC (run C done, live check 4 done, run L4 planned; paused at the weekly limit)

Session `claude/nifty-knuth-f9udt0` paused here because the owner asked to stop at 90% of the
weekly usage limit (82% when this was written; the limit resets on Sunday 2026-11-22 at 05:00
UTC). A continuation is scheduled for that morning. **Head: 4cf11fd**; CI 315 and the Desktop
app workflow 80 are green on Windows and Linux (the window job drove the installed app).

- **Run C is complete**: sub-runs C1 to C6 and C4b (15 areas) built the owner's decisions D1 to
  D8 of 2026-11-09 and the answer of 2026-11-16 (a task's budget counts its work, the critic's
  reviews and the fixes). D9 (working together needs only GitHub) is wave 8's.
- **Live check 4** (run `wf_29412894-90f`, on 4cf11fd): USD 4.47 of its USD 7 cap, 32 steps
  with the real model and forerunner-sandbox (all its pull requests closed or merged). 103
  findings, each checked against the code: 98 real (24 major, 46 minor, 28 words), 2 the model
  alone, 3 not real. Result: `frbench/live4/result.json` in the plan files.
- **Run L4 is planned** (triage run `wf_9df91932-254`): live check 4's findings and the 121
  leftovers of run C and run L3 became 190 items (102 fix, 34 words, the rest already fixed, not
  a problem, accepted, live only or later), in 11 areas and 8 sub-runs (L4a `l4-cred-engine`;
  L4b `l4-selftasks-check` + `l4-chat-depth`; L4c `l4-money-pause` + `l4-chat-answers`; L4d
  `l4-cred-screens`; L4e `l4-github-link` + `l4-github-merge`; L4f `l4-selftasks-chat`; L4g
  `l4-starts-sessions`; L4h `l4-chat-carried`). Plan: `frbench/runL4-plan.json`; the areas are
  also in `frbench/phaseE.json`. Nothing of run L4 is built yet.
- **The owner's answers of 2026-11-17** (in `owner-decisions-2026-11-09.md`): every chat
  read-back waits until the person answers it (no 10-minute lapse); while a failed task's card
  is open, chat reads back every change first; chat's fixed lines stay English. One question is
  open, with today's behaviour kept: a Close button for a cancelled task's pull request still
  open on GitHub (L4-github-130).
- **Machine**: the container restarted four times on 16-17 November, likely when two agents ran
  heavy test suites at once. The fix workflow now reuses saved stages (`existingFixes`,
  `existingReviews`, `existingFixups`), runs areas one at a time (`sequential`), and agents run
  one heavy command at a time under `flock /tmp/frbench/heavy.lock`.

**To continue** (the scheduled continuation does this):

1. If `/tmp/frbench` is missing (a new machine), restore the plan files and the workflow
   scripts: `git fetch origin claude/nifty-knuth-f9udt0-backup/plan-files`, then
   `git archive FETCH_HEAD frbench | tar -x -C /tmp` and
   `git archive FETCH_HEAD workflow-scripts | tar -x -C <scratch dir>`; copy
   `forerunner-phase-e6.js` to `.claude/worktrees/_wf-scripts/`.
2. Check the weekly usage, the head (4cf11fd or later) and CI.
3. Build each sub-run's settings with `node build-runL4-args.cjs <L4a..L4h> <base sha>`, which
   writes `.claude/worktrees/_wf-scripts/forerunner-phase-e6-<name>.js`, and launch that file
   with the Workflow tool. L4a's file is built on 4cf11fd already.
4. After each sub-run: save its results, check the merge and the push, wait for CI and the
   Desktop app on Windows and Linux, remove the worktrees, place its leftovers into the later
   run L4 areas or a `leftovers-L4<x>.json`, back up the plan files, then build the next one.
5. Then wave 8 (re-planned around D9), F (the final check: `runL4-plan.json` final_check, about
   USD 4), G, G2 and H as described below. The live-check budget used so far is about USD 16.50
   of the owner's USD 40.

Owner items (not blocking): delete the merged backup branches under
`claude/nifty-knuth-f9udt0-backup/` (all but `plan-files`); create the forerunner-registry
repository.

**Owner's to-do of 2026-11-18: a new app icon.** The owner's words: "make the icon better. The
icon sucks. It's like a little weird yellow and blue half boob against some strange background
... I want to have a very cool, graphically simple red diamond against a black background."
The icon today is Tauri's stock logo (yellow and blue rings), never replaced.

- **Design:** after seeing a first set of drafts, the owner asked the same day: "make the diamond
  more of a kite shape ... add some ... extra elements to the design ... give it some more form
  ... more like mahogany than like this bright red." So: a kite (short top, long bottom) in
  mahogany tones, with facets and a lit edge. **Chosen by the owner (2026-11-18):** the cut
  stone (eight facets around a table), "no sparkle, slightly redder hue, background is not pure
  black but rather a dark creme", then: "cream fading outward to tan near the edges, rounded
  square feathered / blended to fit the overall icon shape"; after seeing it, "try no icon
  feathered", then "make it fade to tan only near the edges, with a 'square' shape. now its
  like a radial fade." and finally "ok go back to the circle fade version". The master is
  `docs/design/icon/forerunner-icon.svg` (1024 x 1024): a crisp rounded square (no feathering)
  with a radial fade from cream at the centre to tan at the edges. `forerunner-icon-square-fade.svg`
  is the square-edged fade the owner tried and set aside. **The owner confirmed this master as final on 2026-11-18 ("Done, confirmed.").** The icon tools
  may not draw SVG blurs: render the master to a 1024 x 1024 PNG with the pre-installed
  Chromium (Playwright, transparent background) and feed that PNG to `tauri icon`, then look at
  the 16 px and 32 px results.
- **Where:** every file in `apps/desktop/src-tauri/icons` and `apps/mobile/src-tauri/icons`
  (PNGs, `icon.ico`, `icon.icns`, the `Square*Logo` and `StoreLogo` files), generated from the
  master with the Tauri CLI's `tauri icon` (in `apps/desktop`); the browser tab of `apps/ui`
  has no icon yet, so add one from the same master. Check `scripts/release-files.test.ts`.
- **The running dot** (`with_running_dot` in `apps/desktop/src-tauri/src/tray.rs`: blue with a
  white ring, lower right) stays, and must still read on the new icon (it did in the drafts).
- **Done when:** `cargo test` and the release-files test pass, the Desktop app workflow's window
  check is green, and a U-entry "Check in the app" says: the taskbar, the Start menu, the tray
  (with and without the running dot), the window and the installer all show the red diamond.
- **When:** a small change of its own between run L4 rounds, and before the owner's installer
  (G) at the latest.
- **Built 2026-11-22:** branch `fix/app-icon` (e049cf1, c682a4a, eae564a; independent review approved,
  no blocking findings) merged after run L4 round L4a. `scripts/app-icon.test.ts` failed on the stock
  icons and passes now. Left: the owner's check in the app (taskbar, Start menu, tray with and without
  the running dot, window, installer, Android launcher, browser tab), a favicon for
  `apps/approvals-web`, and the owner's choice about an Android adaptive icon
  (`/tmp/frbench/leftovers-icon.json`).

## Status at 2026-11-16 11:00 UTC (run C steps 1 to 4 merged; C4b next)

Session `claude/nifty-knuth-f9udt0` resumed on 2026-11-15 at 05:35 UTC after the weekly reset
and works through the roadmap below. **Head: a866c38** (run C step 4 merged); CI and the
Desktop app workflow were running on it when this was written. Since the pause:

- **Live check 3** (run `wf_a988b75f-218`, on 7d6b34a): USD 2.04 of its USD 3 cap, 40 steps,
  27 findings. The 4 major ones: a pull request closed on GitHub was merged through its
  dependent; a merge card stayed after the merge on GitHub; chat said it asked for a yes it
  never asked for; finished research paused instead of being reviewed. All 13 major and minor
  findings were real in the code. Result: `live3-result.json` in the plan files.
- **Run L3** (wave 23, run `wf_d49abaae-666`, six areas): live check 3's fixes, merged at
  7aa7add with CI and the Desktop app green. 16 of its leftovers went into run C's later areas,
  13 to the triage after live check 4 (`leftovers-L3.json`).
- **Run C step 2** merged at b5fb66f: one repository is one project (with Take it over and Work
  together), chat looks up anything recorded, and a task too big for its session runs in its
  turn and wraps up cleanly. **Step 3** merged at 46c516d: only the person starts a session,
  prepared work joins a running session if it fits, a session the person started goes on by
  itself after a credential wait, and chat thinks longer but asks first before a stronger model
  or an answer over CHF 0.10. Windows CI failed once on 46c516d (two tests closed the daemon
  while a session still ended); fixed in ba9874a (`settleSessions` and `removeHomes` in
  `packages/runtime/test/helpers.ts`), reviewed independently.
- **Step 4** merged at a866c38 (run `wf_ab42b5f3-91e`, 4 hours): Make one project, for two
  projects on one repository made before the rule, with Undo (Work together for a project
  already here went to wave 8); and the agent keeps its task list right between tasks (a
  split, a missing step, a duplicate, each with Undo; by itself from Standard up, asking first
  at Advisor and Assisted; added work joins only if it fits). Unit 5,620, the full suite and
  the bench smoke 25 of 25 green.
- Each step's leftovers are placed by `workflow-scripts/place-cN-leftovers.cjs`: into a later
  area when one owns the code, otherwise into `leftovers-CN.json` for the triage after live
  check 4.
- **The owner answered run L3's question on 2026-11-16:** "yes it should count critics reviews,
  and fixes." A task's budget counts its work, the critic's reviews and the fixes, as one
  figure. Designed and checked adversarially (run `wf_5df2fe4b-667`), it is **sub-run C4b**
  (`d1116-budget-all`, wave 24, one area, 13 items), built after C4 and before C5, whose areas
  rewrite the same engine regions (`d1116-budget-all-design.json`, `place-c4b.cjs`). Live
  check 4 gets LC-C32 (USD 0.15; estimate USD 7.20, cap USD 7 unchanged).

## Status at 2026-11-09 23:45 UTC (wave 15 and run C step 1 merged; paused until 2026-11-15)

**Paused by the owner's request** ("let some things finish if they are ongoing, but then stop
and schedule to continue next weekly reset on sunday morning"): run C's first sub-run (C1) and
the spec revision for the owner's latest answers finished tonight; nothing new starts. A
scheduled message resumes this session on Sunday 2026-11-15 at 05:30 UTC (after the weekly
reset), with the steps in "Roadmap from 2026-11-15" below. **Head: 53b7bab** (C1 merged);
CI and the Desktop app workflow were running on it at the pause: check them first.

The weekly limit reset on 2026-11-08 at 05:00 UTC and the work resumed then, on the included
plan (no paid extra usage). Session `claude/nifty-knuth-f9udt0` carries on; its scheduled
check-ins pick the work up if a run stops.

- **Merged and pushed at 7d54fff** (wave 13, the last of wave 7). CI and the Desktop app
  workflow (Windows and Linux builds, the installed-app check and the real-window check) are
  green on it. On the way: wave 14's merge (ce13bb1) failed one Windows UI test, a real bug
  fixed in 29e0c81 (below); wave 12's Desktop app run hit a flaky Windows Playwright test
  (`e2e/extensions.spec.ts:67`, net::ERR_ABORTED) that passed on the re-run. Merged so far:
  - phase C (verification, continuity, GitHub result, research on the web);
  - phase E wave 5 (answers, screens, noise, bench) and wave 6 (stops, asking, decisions,
    verification);
  - wave 7 group 1 (the merge record, ADR 0111; the budget stop, ADR 0112; desktop polish, with
    Ctrl- and Shift-click on the app's own links acting as a plain click);
  - wave 7 group 2 (dependent branches, credential limits);
  - wave 7 group 3: Merge in the app, with a per-project "Who merges accepted work" setting
    ("You press Merge" by default; no autonomy level merges by itself any more); the credential
    chooser; cost (prompt caching, honest estimates); this computer's copy following every merge,
    with its Local only folder (ADR 0113);
  - wave 7 group 4: a task paused at a budget keeps its work as a commit on its own branch and
    continues from it, with one Inbox card ("Continue (CHF N more)" or "Cancel task"; at the
    month cap or the project's budget it goes on by itself once that limit is raised or
    resets); research on the API key searches the web (at most 10 searches a task, priced in
    the estimate). ADRs 0112 and 0107 are amended;
  - wave 7 group 5: "Take this work out" on a merged task opens a pull request that removes its
    changes from main (merge, squash and rebase merges; you merge it); "Open this version" puts
    a waiting pull request's files in a folder on this computer; no repository is created
    without a yes, at any level; research reads any public website, or only (or never) the
    sites listed per project, on both credentials, never this PC or the home network. ADRs 0097,
    0107 and 0113 are amended;
  - wave 12 (two of its three areas, independently reviewed and fixed up in wave 14):
    same-titled tasks get their own branch and pull request; a run cut short by a crash leaves
    nothing behind; a merge made later by the retry pass files an Update; the rebuild card
    offers Merge and Redo; a review refused at a budget or by a credential pauses or waits
    instead of failing; under "Wait" only the tasks that must wait wait; recovery says what a
    session did and spent; the plan card's estimate equals the Start dialog's;
  - wave 14: the agent browser drops Chromium's own sandbox only when the browser says the
    sandbox cannot start (W6-30); a stored "only these websites" rule never reads as "any
    website"; the Overview's research line follows a change made in chat; the subscription's
    hook no longer sends Claude Code a replacement it rejects for file reads; a stopped run's
    late cost and each model's cost are booked; credential waits keep a start until it runs, end
    when another credential can do the work, and the Start dialog says the wait; the chooser
    reads a decision already recorded; rebuilds owed survive a restart; one folder lock for
    rebuilds and merges, so a merge never takes an unrebuilt head; a chain of three is rebuilt
    whole; a pull request that stops being mergeable gets a card whose Redo does the task again
    from main; Files says when this computer's copy stops following; a merge made later raises
    a desktop notification. Fix-ups from the reviews: one repository card whatever the order;
    the rebuild card's Redo starts from main; after a crash the session page shows the ledger's
    spend; a conflict resolved on GitHub offers Merge only on the reviewed head;
  - 29e0c81 (found by the Desktop app workflow on Windows): every folder Forerunner's git makes
    says `core.autocrlf=false` in its own git config. Before, on Windows, a file the person put
    back with their own git came back with CRLF, read as their change, and the project's copy
    never followed a merge again. ADR 0113 amended;
  - wave 13: a redo from main that changes nothing closes its pull request instead of leaving
    an empty one offered for Merge; "I resolved it" finishes the person's rebase instead of
    aborting it; a paused redo keeps its work; a merge held by changes left in a task's folder
    says why; git's messages are read in one language; on the subscription a resolved secret's
    value in a file an agent reads is redacted; opening the Start dialog starts nothing later;
    New task's "runs on" line follows the typed words; a paused review's card says the work is
    done; the words of every screen and card checked against design §5 (money under a centime,
    "Waiting for you" naming the card kinds, no branch ids); Settings and the budgets in CHF;
  - F2: the real window on Windows CI, and Docker full review on Linux;
  - test temp files go in one folder per run, removed at its end.
- **The owner's decisions of 2026-11-02** are built in waves 7 and 8: merging, Autopilot, the
  local copy, the Local only folder, the PR preview, credentials, budgets, web search, the site
  rules, Ctrl-click, the status issue, the standard repository guide and collaboration. Their
  full text is in the plan files backup below. Each is recorded in its ADR as it is built; the
  user-guide entries are checked in phase G.
- **Group 6 was four waves.** Every leftover of groups 1 to 5 (246 items, 210 after merging
  duplicates) was checked against the code at fa1a86f (`wave7g6-triage.json` in the plan
  files): 42 real problems, 34 new polish items, 14 live-check steps, 11 owner questions, 2 for
  wave 8, the rest already fixed or not a problem.
  - **Wave 12** (run `wf_294ae3cd-fb8`) merged leftovers7-merge (11 of its 16 problems) and
    leftovers7-session (all 10) at ca2c58d, with the full suite and the bench smoke green. The
    run then broke: the session's working folder fell back to `/home/user` while it ran, so no
    new agent worktree could be made. The independent reviews did not run, and leftovers7-web
    never started. Lesson: while a workflow runs, no shell command of the session lead may end
    outside `/home/user/Forerunner`.
  - **Wave 14** (run `wf_8c348d94-071`) merged leftovers7-web, the independent reviews of the two
    wave 12 areas with their fix-ups (the reviews found 4 blocking problems, all fixed), and
    leftovers7-merge2 at ce13bb1: 35 commits, all signed; the full suite (4,904 unit tests,
    952 UI tests, integration, e2e, the live harness dry run, the injection suite, Playwright)
    and the bench smoke (25 of 25) green. Reports: `wave7g6c-*.json` in the plan files.
  - **Wave 13** (run `wf_06cd7061-9f6`, on ce13bb1, merged at 7d54fff: 64 commits, all signed;
    4,975 unit tests, 1,022 UI tests, integration, e2e, the live harness dry run, the injection
    suite, Playwright and the bench smoke green), four areas:
    polish-words (53 items: the 46 planned plus the sentences waves 12 and 14 added) and
    polish-screens (24), with separate files; and two small logic areas for what the wave 14
    reviewers found but did not block on: leftovers7-tailmerge (10: a redo whose run changes
    nothing leaves an empty pull request offered for Merge; a person's half-done conflict
    resolution is aborted; a merge waiting for a rebuild says nothing; git messages read in one
    language) and leftovers7-tailrun (16, first a security gap: on the subscription a secret's
    value in a repository file reaches the model unredacted; also the Start dialog recording a
    wait when the person only looked, the New task line ignoring the typed words, and a paused
    review costing a second specialist run). One session-lead decision in it: opening the Start
    dialog records no wait; pressing Start does. Three areas needed a fix-up after review (7
    blocking problems, all fixed). Left open, for the fix wave after live check 2: about 40
    smaller items (most are words), among them a commit the person makes in a task's folder
    that a later rebuild drops silently, the "runs on" line promising a start that no recorded
    wait makes, a paused task's Cancel line promising a set-aside of nothing, cards saying
    "main" whatever the default branch is called, and the review-only pass for a paused
    review (TR-15, not built). Reports: `wave7g6d-*.json` in the plan files.
- **Live check 2 is done** (run `wf_58b8e5c3-702`, on 7d54fff, USD 4.03 of its USD 7.25 cap:
  github 1.10, run 1.37, research 1.56). Three journeys with the real model (github on
  forerunner-sandbox: merging, chains, squash, take-out, conflicts, the copy; run: credentials,
  budgets, costs, stops, the Start dialog; research: web search and the site rules, asking,
  verification), then each finding checked against the code without the model: 27 real, 2 not,
  about 16 words. The worst: a project with "Status pull request" on writes into another
  project's open status pull request on the shared `fr/status` branch; a reply cut at the output
  cap is retried at four times the size with no budget check, so a task wraps up at a fifth of
  its budget; finished research pauses at its budget instead of being reviewed; changing the web
  search offer mid-run rewrites the prompt cache; chat cannot change the site rule but says it
  did; the critic is not told the site rule and, after a pause, sees none of the pages the work
  rests on; a chain of three with a busy middle gets a false conflict card. Skipped at the cap:
  the extra steps 5.2 to 5.4 and 7.2 to 7.6 (they are in live check 3).
  **The GitHub test token has expired** (GitHub answers 401). The github journey ran through
  this environment's agent proxy, which puts this session's GitHub App identity in place of any
  GitHub token (forerunner-sandbox only; the proxy also adds "Generated by Claude Code" to pull
  request bodies). Live check 3's GitHub steps need a new token from the owner, or the owner's
  OK to use the session's identity again. Results: `live2-result.json` in the plan files.
- **Wave 15**, the fix wave for live check 2 and wave 13's leftovers. Triage (run
  `wf_98580df5-e48`, then an adversarial check and a revision): 148 items, 78 to fix in five
  areas (`wave15-triage.json`, `wave15-areas.json` in the plan files).
  - **Run A merged and pushed at 3600089** (run `wf_442cea1d-150`, 6.5 hours): w15-merge,
    w15-run, w15-review and w15-chat, each reviewed (1 to 3 blocking problems each, all fixed
    up); 83 signed commits; unit 5,102, UI 1,050, integration, e2e, the live harness dry run,
    injection 59 of 59, Playwright 35 and the bench smoke 25 of 25 green; CI and the Desktop
    app workflow green on Windows and Linux. Among its fixes: a project never writes into or
    lists another project's status pull request; a person's commit in a task's folder is never
    dropped by a rebuild; no false conflict card on a chain of three; a reply cut at the output
    cap no longer wraps a task up at a fifth of its budget; finished research is reviewed, not
    paused; web search keeps the prompt cache; a paused review runs without the specialist
    again (TR-15); chat can change the site rule and treats card words as data. Reports:
    `wave15a-*.json`.
  - **Run B merged and pushed at 7d6b34a** (run `wf_2d03ff9e-2a4`, 4.2 hours): w15-tail (6:
    a Redo or Try again never drops a commit the person made in a task's folder, the task
    holds and says so; a removed project starts nothing from any path; the conflict re-read's
    timer stops; the plan card names an empty site list; run A's owed tests) and w15-words (22
    of 25 wording items; 3 small ones left). Both reviewed and fixed up; 38 signed commits;
    unit 5,159, UI 1,092, integration, e2e, the live harness, injection, Playwright 35 and the
    bench smoke 25 of 25 green; CI and the Desktop app workflow green on Windows and Linux.
    Reports: `wave15b-*.json`.
  - **Live check 3** (wave 15 with the real model, cap USD 3) runs on 7d6b34a in its own session
    (`session_01RnhAjgpiRyyCw2BQVPP536`, "Live check 3 (real model, forerunner-sandbox)"), which
    sees the renewed token; it waits for the owner's yes there. Brief and inputs:
    `live3/BRIEF.md` and `live3/steps.json` in the plan files. If it has not run by the resume,
    the resumed session runs it (a fresh container sees the token).
- **The owner's decisions of 2026-11-09** (verbatim with the session lead's reading:
  `owner-decisions-2026-11-09.md` in the plan files): the GitHub test token is renewed (a
  session started after the update sees it; this container still has the old value);
  forerunner-sandbox #5 closed. D1: one repository belongs to one project. D2: every project
  lists its sessions. D3: chat looks up anything recorded and thinks longer when it helps,
  showing what it does while it works. D4: a task larger than one session runs anyway and
  wraps up cleanly to continue next time. D5: one credential choice (which Claude first, and
  go on, ask first or wait when it runs out; a refusal follows the same rule and says so;
  when the app says it waits, nothing moves). D6: only the person starts a session (Start,
  Approve and start, Continue, "run it now" in chat, a schedule they set, or an optional
  per-project "start by itself" setting, off); everything else prepares work, which joins a
  running session only if it fits the budget that session promised; a session the person
  started goes on by itself after a credential wait inside it; no reminder notifications. D7:
  the agent keeps its own task list right during a run and in chat, by itself from Standard
  and asking first at Advisor and Assisted. D8: a running session is unmistakable on every
  screen. These answer U-078, W6-23, the Tasks-row question, W15-111, W15-112 and W15-148.
  Deleting the old test folders in /tmp and the four merged backup branches was approved but
  refused by the session's safety check; the owner deletes the branches.
- **Run C builds D1 to D8** (`runC-plan.json` in the plan files; designed by
  `wf_ef0febb7-27d` and `wf_ceaac685-bab`, reconciled by `wf_1daa8169-849`, each with an
  adversarial check): 14 areas, 158 items, in six sub-runs that each build only on earlier
  ones: C1 chat-guard, oversize-start, sessions; C2 onerepo-link, chat-recall, oversize-pause;
  C3 starts-engine, chat-depth; C4 onerepo-join, selftasks-run; C5 cred-engine, run-visible;
  C6 cred-screens, selftasks-chat (waves 17 to 22 for ports). ADRs 0114 to 0120, U-089 to
  U-096. About 30 to 42 hours of agent work, then live check 4 (cap USD 6). The areas and rules
  are in `phaseE.json` (C2 to C6 already revised for the answers below). **C1 merged and
  pushed at 53b7bab** (run `wf_15a781ce-056`, 4.5 hours): d1109-chat-guard (what chat reads from
  any record is data, wrapped and scanned; a change chat is asked for after reading a record is
  read back first, Stop all too; records are a channel of the injection suite; no chat turn
  waits on GitHub), d1109-oversize-start (a task larger than one session starts with a
  warning, never refused), d1109-sessions (every project lists its sessions, one CHF figure
  each). Two areas needed a fix-up after review (3 blocking problems, all fixed); unit 5,225,
  UI 1,120, integration, e2e, the live harness, injection 65 of 65, Playwright 35 and the bench
  smoke 25 of 25 green; 33 signed commits. Reports: `runC-C1-*.json`. Left by the reviews, for
  C2 and later: the chat read-backs are counted in the Inbox badge; `resolveProject` and
  POST /chat accept another person's project (collaboration); the held task's 'Took' line can be
  written before its claim; the budget card's Continue still offers the whole estimate (C2's
  oversize-pause); a few session-list words (`runC-C1-merge.json` problems_left).
- **The owner's answers to the ten questions (2026-11-09 evening)**, recorded in
  `owner-decisions-2026-11-09.md`: (1) every person runs their own Forerunner with their own
  API key and subscription, and two people on one repository work in ONE project through
  GitHub (D9: no shared database required; wave 8 is re-planned around it); (2) chat thinks
  longer as needed but asks first before a stronger model or an answer over CHF 0.10, the model
  chosen by the need; (3) a yes to the API key covers all work until the stop ends; (4) one order
  for every call, the person's, in one clean options menu; (5) a task too big for its session
  runs in its normal turn and wraps up to continue (C2 removes C1's "after the work that fits"
  hold); (6) the monthly critic calibration stays and shows on the run bar; (7) the agent only
  suggests changes to tasks the person wrote; (8) one credential setting for all projects; (9)
  with "start by itself" on, pull request comments and CI results start nothing; (10) the five
  old sandbox pull requests were closed. A revision of run C's C2 to C6 specs and a wave 8
  re-plan brief (`wave8-replan-brief.md`) were made from them (run `wf_bcf2e096-ae5`, checked
  adversarially): 10 owner questions stay open, each with a default built meanwhile.
- **The plan files are on GitHub:** branch `claude/nifty-knuth-f9udt0-backup/plan-files`
  (refreshed after wave 13 merged). It holds the wave 7 and 8 specs, the owner's decisions,
  the leftovers and their triage, each wave's results, the collaboration audit, the workflow
  scripts and the resume recipes. Its README says how to restore them and resume, on this
  machine or a fresh one. Delete it once wave 8 is merged.
- **Backup branches to delete:** the four `claude/nifty-knuth-f9udt0-backup/fix-*` branches
  (merge-in-app, credential-chooser, cost, merged-copy) are fully merged (checked
  2026-11-09; SHAs in `backup-branch-shas.txt`). The session's safety check refuses the
  deletion, and a new session would not act on a permission relayed to it: the owner deletes
  them on GitHub's Branches page, or confirms in the session "Delete four merged backup
  branches".
- **Roadmap from 2026-11-15** (in order; each step merged with CI and the Desktop app workflow
  green on Windows and Linux before the next):
  1. Check CI and the Desktop app workflow on 53b7bab (or the docs commit after it) and live
     check 3 if it ran (triage its findings into run C's later sub-runs or a small fix wave).
     The revised C2 to C6 areas are already in `phaseE.json`.
  2. Live check 3 on 7d6b34a if it has not run (cap USD 3).
  3. Run C, C2 to C6 (about 5 to 7 hours each; C2's base is 53b7bab or later): C2 onerepo-link, chat-recall, oversize-pause
     (with the hold removed); C3 starts-engine, chat-depth; C4 onerepo-join, selftasks-run;
     C5 cred-engine, run-visible; C6 cred-screens, selftasks-chat. Args from
     `workflow-scripts/build-runC-args.cjs`. **Done (2026-11-16):** steps 1 and 2 (live check 3,
     then run L3), C2, C3 and C4. Next: C4b (`d1116-budget-all`, the owner's answer of
     2026-11-16; `node build-runC-args.cjs 4 <head>`, index 4 is C4b), then C5 (index 5) and C6
     (index 6).
  4. Live check 4 with the real model (cap USD 7 since run L3, estimate USD 7.20 with C4b's
     LC-C32), then the triage of its findings with `leftovers-L3.json`, `leftovers-C2.json`,
     `leftovers-C3.json`, `leftovers-C4.json` and `leftovers-C4b-design.json`, and one fix run.
  5. Wave 8 re-planned from `wave8-replan-brief.md` (collaboration through GitHub: one project
     per repository across people, the status issue as the noticeboard, claims, the repository
     guide), then built.
  6. F (an independent final check, one fresh agent per journey, the real model where it
     matters), G (the hand-over: the ADRs, UPDATE-LOG, CHANGELOG, requirements J.9 and J.10,
     validation.md, the installer, the owner's checklist; remove the CLAUDE.md paragraph), G2
     (the owner installs on Windows and walks the checklist; fix what it finds), H (the phone).
- **Session-lead write-ups left for phase G** (the area agents may not edit them): the
  UPDATE-LOG entries (U-028, U-037, U-078, L-15, L-22 from group 3; U-042, C-36, W6-7, W6-23,
  C-30, C-37 from group 4's budget resume; group 4's web search entries; Q7 from group 1;
  group 5's take-out, preview, repository offer and site-rule entries: Q6, C-60, C-66, C-70,
  C-71, W6-29, W6-30, R-9), docs/requirements.md J.9 and J.10, and the CHANGELOG lines. Each
  area's suggested words are in its result file.
- **Cost estimate for waves 7 and 8,** from what earlier rounds used: about USD 2,200 at API
  prices (1,800 to 2,700), about three quarters of one week's included limit. Used so far
  since the estimate (group 3's remaining work about 115, group 4 about 160,
  group 5 about 160, the group 6 triage about 90, wave 12 about 80, wave 14 about 130, wave 13
  about 160, the copy fix about 15, live check 2's agents about 60, the wave 15 triage about
  40, run A about 170, run B's triage about 40, the run C designs about 130, run B about 120,
  rough: about USD 1,470). The
  owner's decisions of 2026-11-09 add run C: waves 7 and 8 now come to about USD 2,800 to
  3,000 in all, roughly 30% over the estimate (told to the owner on 2026-11-09).
- **API spend for live checks:** about USD 10 of the owner's USD 40 (USD 4.03 of it live
  check 2); live check 3 (USD 3) and live check 4 (USD 6) would bring it to about USD 19.
  Since then: live check 3 spent USD 2.04 (about USD 12 in all); live check 4's cap is USD 7.
- **Open owner questions** (today's behaviour stays until answered; the decisions of
  2026-11-09 above close U-078, W6-23, the Tasks-row question and the three of the wave 15
  triage, and run C's plan lists the 21 it opens, `owner_questions`): 9 on collaboration
  (`collab/owner-summary.md`) and 6 from waves 5 and 6 (`owner-questions-wave56.md`), both in
  the plan files; from group 3, U-078 (does "Wait" also hold a refused API key's work, as built;
  should running commands be a hard need for code tasks on a project with dependencies) and
  U-037 (a Local only file changed by the person during a run: the person's version wins, as
  built). ADRs 0100 and 0113 give the options. From group 4, W6-23: should a task whose
  estimate alone is more than the session's work budget also get an Inbox card? As built it
  gets the Start dialog's warning and a line in the session's result, and no card, since it
  never ran. The group 6 triage adds 11 (`wave7g6-triage.json` owner_questions), several of
  them sharper forms of U-078 and W6-23: whether Redo or Try again on a Tasks row starts work;
  what "Wait" holds when a credential rests, is refused or reaches a plan-share or monthly cap;
  whether a large Local only folder is copied into every run; what the time on the Files line
  means; whether a conflicting take-out offers to draft a revert task; how the project line
  counts taken-out work. Wave 12 adds two for the session lead or the owner: how stale the
  Overview's view of GitHub's branch rules may be (a cache would save about 4 GitHub calls a
  look but show a rule change up to a minute late), and whether Merge on the rebuild card should
  merge a rebuilt pull request whose own change differs from the reviewed one (today it goes
  back to the person, as the Overview's Merge does). The wave 15 triage adds three: two
  projects on one repository, both with "Status pull request" on, share `docs/status.md`
  (wave 15 builds only the safety part: no project writes into or lists another's pull
  request); should a project have a list of its sessions; and design §3.9's "the open cards in
  full" read as this project's cards only. Plus the expired GitHub test token (above).

## Progress, and the plan from here (approved by the owner, 2026-11-01 evening)

Session `claude/nifty-knuth-f9udt0` (the branch to work on) did steps 0 to 3 below and fix
waves 1 (session engine, Tasks screen) and 2 (Inbox, chat): merged, pushed, CI green on Windows
and Linux at c316eba. The walks found 132 problems, grouped into 67 (4 blockers, 46 major).
The real model ran for the first time (two live walks, about USD 1.20). It showed that a plan
from a brief was rejected 5 times out of 6, among other things (scratch reports were in
/tmp/frbench of that session: live1-report.md, live2-report.md, handoffs.json).

The owner approved this plan for the rest of the round. **Done means:** a person goes from a
brief to finished work they can open, with the real model on their own PC, without the app
getting stuck or saying anything untrue; each of the owner's 8 complaints has a "Check in the
app" step that passes on their machine. The owner's own install "boots up, but you can't really
get a project into a workable state": that is the test the round must pass. The owner will use
an API key first (the priority) and a Claude subscription too; Docker Desktop runs on their PC,
so full-review tasks will run in the Docker sandbox there.

**Quality rules (the evidence of this round; do not trade them for usage):** a failing test
first, never a weakened test; the full suite at every stage (fixer, reviewer, merge: the fixers'
full runs surfaced 53 existing tests changed by the design, the merges 5 bugs that exist only
when two areas meet); an independent reviewer who walks the app on the bench before anything
merges (every area came back with blocking findings that all tests passed); one merge at a time,
then the full suite and a bench walk; CI on Windows and Linux (it caught 3 timing failures the
local suite missed); the real model for anything that depends on how it behaves; helpers always
on the current code; one agent per journey for walks (27 of the 67 problems were found by a
single walk, including the owner's complaints 1 and 2).

- **A. Running:** wave 3 (progress and navigation: one-sentence status, Stop all only while
  something runs, the project switcher, the 30 s queued start; system text and wording); the live
  fixes (plan rejected for a long reason or a fenced doc, right-sized plans for short briefs,
  true failure words, chat told about planning, raw markdown, the bench on the real model); live
  walks on GitHub (`joelwellbournewood/forerunner-sandbox`) and on steering.
- **B. Merge and confirm:** wave 3, then the live fixes, one at a time with full validation; a
  real-model walk brief → plan → approve → session → result; exit when plans pass first time and
  are the right size.
- **C. Wrong or stuck work:** answers to a person task reach the next task's brief (the coder
  asked the same 7 questions again: `task-context.ts` uses the dependency's planned outcome);
  nothing is Done without a check (the planner chose tier 0 with no checks, and the specialist is
  told "the critic checks each"); plans only contain work this install can run (on an API key the
  researcher and science-evaluator get no web tools and have no stand-in, so their tasks go to the
  person; Docker-only tasks say so on the plan card); the result is visible (the project folder
  with Open folder, the last task's work committed); what the GitHub walk finds; re-check the
  findings of the walk that ran on pre-wave-2 code.
- **D. Live coverage (helpers, about USD 5):** one small real project per specialist not yet run
  live (researcher, writer-marketing, designer, data-analyst, migration-specialist,
  science-evaluator, reviewer; ops-deploy up to its Docker wait); real API errors (overloaded,
  rate limit, no credit, no network) through the bench's failure injection. Findings go to E.
- **E. Leftovers sweep:** about 35 collected items, real problems first (what misleads, blocks or
  contradicts), polish batched into one agent; same pipeline.
- **F. Independent final check:** fresh agents, one per journey (Tasks tab; a chain with a
  failure and a restart; chat steering; Inbox; wording and navigation; start / stop / settings;
  a real-model end-to-end walk that also covers the first project; a larger real-model project of
  about 10 tasks with dependencies, a planted failure and a daemon restart, about USD 3-5, since
  the live walks so far had 3 to 5 tasks); at most two fix rounds; then full validation and CI.
- **F2. The real desktop window, on Windows CI:** every walk drives the UI in Chromium, but the
  desktop shell opens links, files and windows its own way (the owner's complaint 1 was such a
  bug). `scripts/installed-check.ps1` already installs the MSI and checks the service starts; add a
  job that starts the installed app with WebView2 remote debugging and drives the core journey
  through it with the stand-in model (brief, plan, a session, a card answered, PR and file links,
  notifications if reachable). On a Linux runner (Docker with Linux containers), run a task that
  needs a full review in the real Docker sandbox end to end with the stand-in model: nobody has
  run that path hands-on, and it is the one the owner's PC will use
  (`packages/runtime/test/sandbox.integration.test.ts` covers only the adapter).
- **P. A real project, run by the session itself (owner, 2026-12-06: "before handover, but after
  completing the build"; the plan puts it after F and before G):** design a small real project,
  plan how to prompt Forerunner for it, run it with the real model for about USD 25, use many
  features as a person would, produce the project's final output, critique it, and note
  everything that worked and did not along the way. Never-cut findings are fixed before G; the
  rest go in the hand-over notes. The plan is `/tmp/frbench/plan-step-P.md`.
- **G. Hand-over:** UPDATE-LOG U-entries with commits, tests and "Check in the app"; CHANGELOG,
  requirements, gates evidence; what was and was not tested; remove the CLAUDE.md WIP paragraph;
  the Desktop app workflow installer; the owner's checklist, walked on Linux and on Windows: (1)
  remove the old install and its data, install fresh; (2) a first project from a brief; (3)
  answer a question and see work continue; (4) steer from chat, open the result and its PR in
  forerunner-sandbox; (5) with Docker Desktop, a task that needs a full review; (6, optional)
  switch Settings to the Claude subscription and run one task (the subscription path last ran
  live on 2026-10-20, through a test harness).
- **G2. Fix what the owner's checklist finds,** with the same pipeline, until the checklist passes
  on the owner's PC, on Linux and on Windows (owner, 2026-12-06: "we will use linux and windows.";
  no Mac).
- **H. The phone, last (after every desktop phase above, G2 included):** first map, screen by
  screen, what carries over from the
  desktop (the daemon's words and fields, ADR 0102, design §3 and §5); then the same rigour for
  `apps/ui/src/mobile` and `apps/mobile` (walks in phone emulation, fixes that show the daemon's
  words, the Android workflow's emulator scenarios, a check on the owner's phone). Known gaps: the
  phone Inbox shows the old options, count and reply box; Reviews "Approve" maps to Mark done
  anyway without the ADR 0102 confirmation; Reviews links use `target=_blank`.

Owner decisions of 2026-11-01, late evening:
- **Limits for the rest of the round:** up to 90% of the weekly Claude usage in total, and at most
  USD 40 of Anthropic API spend for live checks (about USD 1.40 spent by then). Near either
  limit, stop at a clean point and write where things stand here.
- **Verification of code tasks (to record as an ADR in phase C; the owner may still change it):**
  proportional, set by the planner and enforced by the runner. (1) The project's build, lint and
  tests always run for a code task and are never shown as a "level"; a task that adds behaviour to
  a project without tests adds them. (2) The critic always reviews code tasks, with read access to
  the project, not only the diff. (3) Work a person will use (a page, an app, a CLI, an API) is
  also tried: started in its own environment (the Docker sandbox on the owner's PC) and used as a
  person would, with screenshots and outputs as evidence the critic judges. (4) Deploys, data
  migrations, money and security keep the full review and the owner's sign-off. (5) The person
  sees "Done" only after the right check passed, with "Reviewed" or "Reviewed and tried" and the
  evidence one click away; no "checks only" or tier words. The owner's words: automated checks
  "should be absolutely mandatory and not even mentioned in the UI ... we will clearly need to
  boot things up in their own environment, and test them in an agentic way".
- **Research on an API key:** give the researcher and the science-evaluator web access on the
  API-key path through Forerunner's own fetch/search capability, within the network rules (phase C).
- **GitHub token:** the owner kept FORERUNNER_TEST_GITHUB_TOKEN as it is; the app reports it
  reaches 4 repositories with admin rights. Agents link and touch only forerunner-sandbox. A
  first commit (README.md, main at f6aa072) was pushed there so tasks can branch; the app's
  failure on an empty linked repository is a phase C blocker of its own (pr-executor.ts branches
  from `origin/<base>` without checking it exists; project docs are not scaffolded, silently).

Out of scope this round: voice, email, extensions, the GitHub Projects mirror (the cloud GitHub
proxy blocks GraphQL, so it cannot be tested from a cloud session), peers and teams, the cloud
runner. The owner's old Forerunner install is not kept: no upgrade check.

## What the owner says (verbatim, the target of this round)

1. Clicking PR on the task list tends to do nothing.
2. "I can't figure out what Needs me, Mark failed, Cancel, or Depends on is supposed to do."
3. It seems hard to have a dynamic interaction with the system.
4. A large number of features don't work as intended.
5. The workflows get easily stuck or blocked.
6. The "Not in this session" display has tons of text and is confusing (a 7-line chain of
   `"X" waits on "Y" (ready)`).
7. The summaries of the last session and the decisions are verbose, confusing, badly written,
   full of irrelevant information.
8. The chat never seems to know anything.

Then: "this app is busted as hell ... really test its functionality in an agentic way,
genuinely, trying to make it do small tasks ... It needs to be real ... bring this whole thing
together ... get it to not only work well, but be intuitive as well ... very thoroughly."

## Root causes already confirmed in the code (this branch)

- **PR link (1):** `apps/ui/src/pages/project/TasksTab.tsx:334` is a plain `<a target="_blank">`.
  The desktop window only opens a link in the browser when it navigates in place
  (`apps/desktop/src-tauri/src/windows.rs:102`, `on_navigation`); `target="_blank"` asks for a
  new window, which the shell ignores. `apps/ui/src/components/ExternalLink.tsx` does it right.
  Same bug: `SandboxSettingsCard.tsx:165`, `UpdatesPage.tsx:400`, `project/PeersSection.tsx:77`.
- **Task buttons (2):** `apps/ui/src/lib/task-transitions.ts` turns the raw state graph into
  buttons ("Needs me" = move to `needs_human`), with no explanation of what each does or what
  happens next.
- **Chat knows nothing (3, 8):** `packages/runtime/src/conversation/agent.ts:581` sends the model
  ONE user message (the volatile facts plus the current line): no earlier turns. `context()`
  (`:959`) gives project names with a 160-character goal and last-session text, counts of unread
  messages and running sessions, open requests, and keyword-matched doc chunks and lessons. No
  task list, no session results, no failures and their reasons. Fast model, thinking off at low
  effort (`:663`), at most 4 turns (`:665`). There are two chats (project Chat tab and the side
  panel). U-084 (Chat cannot see or change tasks) is open.
- **Stuck work (5):** a session plans once, at its start, from the tasks whose dependencies are
  already done (`packages/runtime/src/session/runner.ts:808`), then runs that fixed list
  (`:981`). Tasks unblocked during the session are not picked up, so a 7-step chain needs 7
  manual starts, and a failure stops everything behind it. To confirm on the bench (also: is a
  task "done" only after a PR merge?).
- **Walls of text (6, 7):** `summarize()` (`runner.ts:2397`) glues about 15 sentence templates,
  each added by a separate fix (U-009, U-039, U-040, U-045, U-072, ...); `summarizeWaiting`
  (`:2490`) and `StartSessionDialog.tsx:263` are the U-040 fix that produced the "Not in this
  session" block. Decisions are Inbox answers re-filed with the machine-written `request.why`
  as the question (`packages/runtime/src/wiring/state-ports.ts:268`).
- **Too broad (4):** 8 top-level screens, 8 project tabs, voice, phone, email, extensions, all
  built before the core loop worked (228 requirements in the spec).

## Why previous rounds failed (do not repeat)

- An audit became ~60 tickets fixed in isolation by parallel agents. Each fix was locally right
  and added a sentence, a button or a setting; nobody owned a screen, so screens got worse.
- "Done" meant tests green, and the browser tests run against a hand-written fake daemon
  (`apps/ui/playwright.config.ts`, `apps/ui/test/fake-daemon.ts`). Nobody drove the real UI on
  the real daemon through a whole journey and looked at it.
- No design target: reviewers checked against the 228-requirement spec, not against what a
  person needs on a screen.

## The plan (approved by the owner)

0. **Check the key, cheaply.** `test -n "$ANTHROPIC_API_KEY" && echo set`, then
   `curl -sS -o /dev/null -w "%{http_code}\n" https://api.anthropic.com/v1/models -H "x-api-key: $ANTHROPIC_API_KEY" -H "anthropic-version: 2023-06-01"`
   must print 200. If the variable is absent, the owner may have used a network secret: note
   that `api.anthropic.com` is in `NO_PROXY` here (direct, not through the proxy that adds
   secrets), so check whether a request without the header gets 200; if neither works, tell the
   owner plainly and carry on with the stand-in for mechanics. Do not fake live results.
1. **Bench (1 agent).** Real daemon + real UI in Chromium + a role-playing stand-in model with
   failure injection and a model-call log, plus a live mode on the real API with the same log.
   Committed under `testenv/src/bench/` and `scripts/bench/` so it stays useful.
2. **Walks (7 agents, hands-on through the UI, read-only on the code):** first project as a
   newcomer; every Tasks-tab control; a 7-task chain with a planted failure and a daemon restart;
   chat and steering (with what the model was given); everything that needs the person; every
   screen and every system-written text plus the information architecture; start / stop /
   restart / settings. Real model for model-dependent journeys, stand-in for planted failures.
3. **Synthesis (1 agent):** 5 to 7 fix areas with root causes; the design target in
   `docs/design/core-experience.md` (each screen's one job, plain action labels with one-line
   explanations, empty / running / failed / stuck states, writing rules with before/after
   examples, what is primary and what moves behind "More" (hide, never delete), how a session
   should behave). Give the owner a short summary; do not wait long for approval: the owner
   asked for action.
4. **Fix by area, one owner each, in worktrees:** session engine (keep going while tasks
   unblock, stop clearly at a real blocker, recover after failure and restart); Tasks screen
   (links, plain actions, dependencies by name, Reopen U-080); chat (one chat, conversation
   history, the project's tasks, results and failures in context, commands to change tasks and
   dependencies, U-084); the needs-me loop (one place, each card says what and why in one
   sentence, answering resumes work); everything the system writes (one voice, length limits:
   summary, waiting list, decisions, notifications, intake and decision-doc prompts; U-086,
   U-087); navigation (primary screens vs "More"). Each owner reproduces first (failing test at
   the boundary the person uses, `docs/maintainers/validation.md`), re-walks their journeys on
   the bench and attaches before/after screenshots.
5. **Independent check:** fresh agents who wrote none of the fixes walk every journey on the
   merged result (real model where it matters), try to break it, and send failures back (at most
   two rounds). Then the full validation the repo requires: `pnpm check`,
   `pnpm test:integration`, `pnpm test:e2e`, the UI suite (`cd apps/ui && pnpm vitest run --config vitest.config.ts`)
   and Playwright, and for desktop changes `cargo fmt --check`, `cargo clippy`, `cargo test`.
6. **Owner tries it:** push, run the Desktop app workflow for an installer, and give the owner a
   five-step checklist (the core journeys), not a list of tickets. Log each problem found as a
   U-entry with a "Check in the app" line.

The workflow script for steps 1 to 3 is `docs/status/handoff/real-walkthrough.workflow.txt`
(a Workflow tool script, saved as .txt because it is not plain JavaScript and the linter would reject it: pass its text as `script`, or copy it to a .js file outside the repo and pass `scriptPath`). It was written for this environment; check the
ports and the journey list before running it.

## Environment facts (learned the hard way)

- 4 CPUs, 15 GB RAM: at most two workflow agents run at once; one bench per agent at a time.
- `pnpm install --frozen-lockfile` works (about 20 s).
- Start the real daemon: `FORERUNNER_HOME=/tmp/frbench/<name>/home npx tsx packages/runtime/src/cli/main.ts daemon --provider fake --port <p>`.
  `pnpm fr -- daemon ...` fails with "too many arguments". The token is in
  `<home>/runtime/daemon.json`.
- Start the UI against it: `cd apps/ui && VITE_DAEMON_URL=http://127.0.0.1:<p> VITE_DAEMON_TOKEN=<token> npx vite --port <u> --strictPort --host 127.0.0.1`.
  The setup assistant opens first; "Set up later" skips it.
- Never `pkill -f` a pattern that appears in your own command line: it kills your own shell.
  Stop processes by their PIDs.
- No Docker here: tasks at risk tier 2 and above wait for a Docker sandbox (U-079). The owner's
  Windows machine may not have Docker either; check what a person sees.
- GitHub: the cloud GitHub proxy serves only repositories attached to the session (attach
  `joelwellbournewood/forerunner-sandbox` with the add_repo tool for live GitHub checks) and
  rejects GraphQL whatever the token. The owner put a fine-grained token for forerunner-sandbox
  only in the environment as `FORERUNNER_TEST_GITHUB_TOKEN` (7-day expiry from 2026-11-01): enter
  it in the app's UI from the environment, never print it. Otherwise test projects without a
  repository (they work in their folder, U-037) and the pull-request flow with the fake GitHub in
  `testenv/src/githost`.
- The Anthropic key: `ANTHROPIC_API_KEY` set in the environment never reaches a session (the name
  is held back), so the owner stored it as `FORERUNNER_ANTHROPIC_API_KEY`. Pass it to the app as
  a prefix on the bench start only:
  `ANTHROPIC_API_KEY="$FORERUNNER_ANTHROPIC_API_KEY" node scripts/bench/start.mjs ... --provider bench-live`.
  A session reads environment variables when it is created: a running session does not see a
  change; start a new one. Network secrets are never attached to `api.anthropic.com`.
- Auto-mode refuses scanning environment values or the proxy status for credentials; do not work
  around it. Check a named variable with `test -n "$NAME"` only.
