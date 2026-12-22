# 0104 — Proportional verification: the critic reviews every task, the project's checks always run for code, a page is tried, and the person sees "Reviewed" or "Reviewed and tried"

Date: 2026-11-02
Status: accepted (the owner may still change it)

## Context

The first runs on the real Claude API (2026-11-01, `docs/status/handoff/round-2026-11-01/
live-reports/`) showed work marked Done that was not done or not checked:

- The planner put every coding task at tier 0 ("Checks only"). Tier 0 never called the critic;
  with no test command nothing ran, so "Build the three pages" became Done on a report that said
  "nothing here has been tested", and the specialist's brief still said "Acceptance criteria (the
  critic checks each)".
- "Members chart": the data file was missing; the specialist rightly made no chart and ended its
  report with "Questions for the person: Please add data/members.csv". The critic accepted (82),
  marking "every bar uses the exact number" met because there were no bars; the task was Done and
  the Inbox said "Nothing needs you".
- In most reviews the critic said it could not check a claim because the file was not in the
  request: it had the diff only, never the project's other files, and never a command's output.
- A deploy task edited down to a light review was accepted with a criterion "not verified".

The owner decided on 2026-11-01 (`docs/status/handoff/NEXT-SESSION.md`, "Owner decisions"):
verification of code tasks is proportional, set by the planner and enforced by the runner:
(1) the project's build, lint and tests always run for a code task and are never shown as a
level, and a task that adds behaviour adds tests; (2) the critic always reviews code tasks, with
read access to the project, not only the diff; (3) work a person will use is also tried, started
in its own environment and used as a person would, with screenshots and outputs as evidence the
critic judges; (4) deploys, data migrations, money and security keep the full review and the
owner's sign-off; (5) the person sees "Done" only after the right check passed, with "Reviewed"
or "Reviewed and tried" and the evidence one click away, and no "checks only" or tier words. In
the owner's words, automated checks "should be absolutely mandatory and not even mentioned in the
UI ... we will clearly need to boot things up in their own environment, and test them in an
agentic way".

## Decision

1. **The critic reviews every task an agent finished** (`SessionRunner`, `CriticLoop`). A task's
   review level is its risk tier, never below the light review (tier 1) and never below its
   specialist's `risk_tier_floor` from the registry (2, the full review, for `ops-deploy`,
   `migration-specialist` and `science-evaluator`). An accept of the work of `ops-deploy` or
   `migration-specialist` ends with the person's sign-off (`signoffRequired`, the critic's
   `SIGNOFF_RULE`); a revise of it goes through the retry ladder as any task's does, so a task the
   ladder handed to one of them (U-044) is not turned into a sign-off card by its rework
   (`loop/verification.ts`: `reviewTierOf`, `reviewFloorOf`, `signoffReasonOf`). The mechanical tier-0 close
   ("automated checks only") remains only for a runner composed without a critic (engine test
   worlds); the daemon always composes one.

2. **The project's own checks run for every code task, at every level, in the task's sandbox.**
   A change that touches anything but documentation and notes is code (`isCodeChange`). Its
   checks are the project's `settings.checks` plus the `build`, `lint`, `typecheck` and `test`
   scripts of the `package.json` at the root of the task's folder (`npm run --silent <name>`;
   npm's "no test specified" placeholder and empty scripts are not checks), run before the
   critic reads, in a lease of the task's sandbox (the container for a full review, the process
   sandbox below that), never on the host when a sandbox is wired. When they cannot run (no npm
   where they run, dependencies not installed, the sandbox refused) they are not run and the
   review says why (`ReviewEvidence.notChecked`); nothing fails for it. A failed required check
   blocks an accept at every level. Before, tier 1 only listed the commands as "not run".

3. **The critic reads the project.** For a task, the critic's token allows `read_file` and
   `list_dir` on the task's folder only (its `allowedPaths`, enforced by the hooks like every
   path), and the request lists the folder's files (up to 200). A review that may read gets up
   to 12 model calls and up to 180 s (the 30 s light-review target stays the target and is
   reported when missed).

4. **A page is tried as a person would use it** (`loop/try-it.ts`, `@forerunner/capabilities`
   `browser/try-page.ts`). When a change made or changed an HTML page (or a stylesheet or script
   of a folder with an `index.html`), at most three pages are opened in a fresh headless
   Chromium (never an agent's profile) from a loopback server that serves the task's folder and
   nothing else; every other request is blocked (the network is off). At 1280 and 390 pixels wide
   it records whether the page opened, its title, the text on it, linked files that did not
   load, errors on the page and a screenshot, stored under `<data>/evidence/<task>/<review>/`.
   The critic gets it as verified evidence. A page that did not open or threw an error (not
   explained by a blocked request) is a high finding: no accept. A smaller problem (a linked file
   that did not load, a console error) is a low finding the critic weighs against the brief (a
   stylesheet a later task writes is not this task's fault). No Chromium: the review says the page
   was not tried, and the person sees "Reviewed", not "Reviewed and tried". The try runs on the
   host for every level in this version, with the network off; trying inside the Docker sandbox
   and trying a CLI or an API are later work. (Done in ADR 0110: a command line tool is run and
   an API is called in the task's sandbox lease, a page is opened with Chromium's own sandbox
   on, the project's tests run whatever the language.)

5. **Work that waits for the person is never Done.** A report that ends with "Questions for the
   person:" is shown to the critic as such, and the code turns an accept into a `human` verdict
   (`ASKS_PERSON_RULE`); the loop then files the report's questions as one Inbox card and the task
   waits in `needs_human`, as a report that needs the person's answers already did after a revise
   (U-022). The critic's prompt (critic 1.2.0) says a deliverable that is not there is never met
   whatever the reason, a part of the task left undone is a major finding, a criterion the worker
   could not verify and nothing verifies is not met, new behaviour in code comes with a test, and
   numbers are counted from the evidence.

6. **The specialist is told the truth.** Every brief says how the work is checked (the project's
   build, lint and tests, a page opened in a browser, the critic reading the work and the
   project's files against each criterion) and asks for a test with new behaviour. A task with no
   criteria is held to its outcome ("The work itself shows this outcome …"), in the brief and in
   the review, instead of "The outcome described in the goal is achieved and verified."

7. **What the person sees.** A done task the critic reviewed shows "Reviewed and tried" (a page
   was tried) or "Reviewed" in the Tasks tab, and the task drawer opens the evidence: the checks
   with their output, what was tried with its screenshots, and what could not be run and why. The
   review level is chosen as "Light review" or "Full review" (with the person's sign-off as the
   third choice); "Checks only" is no longer offered or shown, and a stored tier 0 reads as a
   light review. Each review keeps a `verification` record (checks, tries, what was not checked)
   in its evidence; `GET /tasks/:id/evidence?file=` returns a screenshot of the task's own
   evidence folder and nothing else.

8. **Small fixes found on the way.** A `doc_drift` that starts with "none" ("none (docs/testing.md
   still says …)") is no drift (it had turned an accept into a revise). A finding the model gave no
   action for asks to "Resolve it and show the evidence" instead of repeating itself ("X -> Fix:
   X"). A session whose planned tasks all wait for the person is not graded 100.

9. **What a review measures is the task's work, and only a new measurement closes it**
   (amendment of 2026-11-02, after the independent review walked the bench). A retry that
   changed no file had no changed files (on the workspace path every run is committed, so the
   diff of a run that changed nothing is empty), so `isCodeChange` and `pagesToTry` saw nothing:
   no check ran, no page was tried, the model accepted, and the accept resolved the earlier
   "Check failed: test" and "Tried index.html" findings. A task whose test still failed, or
   whose page still threw, was "Done · Reviewed". Now:
   - The review's changed files are the task's over all its attempts (`CriticLoop.filesOfTask`:
     this run's, then the `task.files` events of the task's earlier runs); a run that changed
     nothing is told so in the evidence, and its checks and tries run on the task's files again.
     A "Check failed" finding still open runs the project's checks again whatever changed, and a
     page a "Tried" finding names is tried again first.
   - A finding the runtime measured ("Check failed: <name>", "Tried <page>: <problem>",
     `@forerunner/critic` `measured.ts`) is resolved by this review's own re-run that passed (the
     check ran and passed, the page was tried without that problem), whatever the verdict, and by
     nothing else: not by an accept, not by the model's list of resolved findings. An accept with
     such a finding still open (its check could not run this time) is refused by the store as
     before (B.4), and the person gets the "rework, accept or cancel" card.
   - **A failure the task did not cause.** For a page the code can tell: the try records the
     files of the folder the page asked for (`pageFiles`), and an error on a page that opened is
     the task's only when the task changed one of the files that run on it (the page, a script,
     data it reads, a file it asked for that the task deleted; stylesheets, images and fonts run
     nothing). Otherwise it is a low finding "… (not caused by this task)" and the try's output
     says so ("not caused by this task: it changed none of the files that run on this page"),
     which the person reads under **See what was checked**; it never sends the task back. For a
     test the code cannot tell whose change broke it, so the failed check still blocks, and its
     finding asks the specialist, who knows what it changed: "if it failed before this task, say
     so and why under 'Questions for the person:'". Such a report is not accepted (the check
     failed) and goes to the person as one question card (U-022), instead of a ladder of reruns
     that cannot fix it.
   - npm is looked for where the checks run: in the review's sandbox lease (`npm --version`),
     whose environment is not the daemon's, never only on the daemon's PATH. A check whose
     command cannot start there is a failed check with the reason as its output, never a failed
     review (the real-daemon case met "spawn npm ENOENT" as "the critic review failed").
   - The Edit dialog sends a review level the person left as it is as stored (a planner's tier 0
     stays 0, read as the light review), except a deploy or a migration below the full review,
     which Save raises to it while the form says so; the level shown and the level sent are
     always the same, also when Who does it changes. Settings use the review levels' names
     (Sandbox, Models, Performance, the calibration's and the handover's level): no tier number
     on a person's screen.

## Consequences

- Every finished task costs one critic call more than a tier-0 task did; the light review stays
  on the critic's tier-1 model.
- A project whose test fails before any task (or a page that throws before any task) is met by
  every later code task: a page error the task did not cause is only told; a failed test sends
  the task back once with its output, and the specialist's question brings it to the person.
  Every review of a code task runs the project's checks, so each retry pays their time again.
- A project whose `package.json` has scripts but no installed dependencies gets no automatic
  checks until they are installed in the task's folder; the review says so.
- A page task needs a Chromium to be "Reviewed and tried"; the desktop install finds Playwright's,
  Edge or Chrome as the agent browser does (`resolveChromiumExecutable`).
- The deploy and migration floor applies to the review; the run itself follows the stored tier,
  so a deploy task a person lowered to a light review runs in the process sandbox and then waits
  for the person's sign-off. The Edit dialog offers such a task no light review; raising the
  stored tier when a task is created is left to the planner.

## Alternatives considered

- **Run the acceptance criteria as checks at tier 0:** criteria are prose; a model would have to
  turn them into commands, which is the critic's job anyway.
- **Keep tier 0 and only fix the planner's choice:** the planner can still choose it, and the owner
  asked for the check to be enforced by the runner, not left to a prompt.
- **Try pages from `file://`:** module scripts fail there for reasons a person serving the folder
  would not meet, and file requests cannot be confined as simply as a loopback server's.
- **Let the try reach the network:** a person's browser would, but the review's token allows no
  domain; requests to other sites are reported as blocked and the critic is told so.

## Amendment 2026-12-13 (U-104 part A, F24: checks that write into the project)

In the owner's kite club project (10 Dec 2026) the generator's test rewrote kite/events.js and
nine calendar files while another test read them: about 1 run in 30 failed, and a wrong time
planted in a committed file was overwritten by every run and never caught. The runtime noticed
only for marker checks, in a note of at most five names with no count (events.js was always the
cut tenth), compared size and time only, and left the regenerated files in the folder, where the
critic then read the generator's output. Its old look at the folder also deleted a person's file
once a check's deletion pulled the 5001st file into the look after the run.

1. Every check of a review (the marker checks, the configured checks and the package.json
   scripts) and the kept-work check run inside one watch of the task's folder (`FolderWatch`).
   Running the checks never changes or loses the work: a file whose content the run changed or
   deleted is put back from a copy kept before the run (byte for byte; up to 1 MiB a file, 64 MiB
   a review), a same-content rewrite is told apart, new files are removed only when proven new
   (git-ignored paths left out; a build, lint or typecheck script's output left in place), and a
   file the look before the run could not see (past 5000 files, deeper than six folders, a dot
   path) is never removed. Git is used only to list the ignored paths, at most two calls a check.
2. The check's result carries the files (`wrote`), the verification record keeps them whole
   beside the cut output, and the drawer's "See what was checked" lists every file with what
   became of it.
3. The finding is the code's (ADR 0028's amendment of this date): medium when the check runs
   tests and the task's change adds or edits a test or one of the files written, else low. It is
   a measured finding (point 9): only a later run of that check that writes nothing resolves it,
   and while it is open every review runs the checks, as for a failed check.
4. The watch never follows a link (the fixup of the same date). A check is the agent's code: in
   the container it runs confined, but the watch puts the work back on the person's computer, so
   a link the check makes must never choose what the watch deletes or writes. The looks before
   and after the run take no link for a file and walk into no linked folder (a link "loop -> ."
   had the watch take every file of the work for a new one and delete it); a new file is removed
   only when it is a file of its own in a folder of the project; a file or a folder of the work
   the run replaced with a link loses the link (never what it points at) and the work is written
   back in its place, never through the link (a link to a file outside had the watch write the
   work's bytes there). On Windows a junction counts as a link.
5. "The project has more than 5000 files, so the review did not look for new files the run
   made; any are left in place" is said only with a check whose run wrote into the files the
   review watched. Said under every check of a large project, it told the person and the critic
   of new files no run had written.

## Amendment 2026-12-21 (U-117, critic 1.8.0: the test rule; for the owner to confirm at hand-over)

Point 5 has the critic's prompt say that new behaviour in code comes with a test. Critic 1.7.0
said it with one exception, keyed to the brief ("unless the brief leaves the tests to another
task"), and called a change with no test a major finding; it said nothing of a test that runs
only part of the behaviour. The live calibration subset of 21 Dec 2026 (R3a-01, 19:46 UTC,
`critic@1.7.0+587f0cd1`) caught 10 of 10 seeded defects and accepted 8 of 10 clean outputs,
under the 0.9 bar: clean coder-008 and coder-010, whose briefs say "Change only the files named
in the goal" with a goal that names one source file, added a test for criterion 1 only and were
sent back at 72 ("criteria 2 and 3 have no test"), while clean coder-005, coder-006 and
coder-007, under the same limit and with no test at all, were accepted. The review also credited
the test rule to the brief ("The brief says new behaviour needs a test that runs it"); no brief
says so. These are new rules, written into critic 1.8.0 (step 5 and one line under "Rules") and
proposed for the owner to confirm at hand-over; they are not yet the owner's decision:

1. **A partial test is at most minor where none is asked for, and never alone a send-back.**
   Where nothing asks for tests, a test that runs part of the new behaviour is at most a minor
   finding, and a minor test point (here or under rule 3) never sends the work back on its own:
   "A minor test point is never alone a send-back." A minor finding blocks nothing in code, but
   the code never turns a revise into an accept, so a review could still send work back for such
   a point through its grade; the prompt is where that is ruled out. A change with no test, or
   with one that runs none of the behaviour, stays a major finding where no limit leaves tests
   out, so the production miss of 2026-11-01 (a "title: outcome" brief, no test) is still sent
   back. New against 1.7.0, which named only the missing test. R3a-01 sent clean coder-008 and
   coder-010 back as "revise 72" with one finding each, and their summaries say criteria 2 and 3
   have no test; the 1.7.0 report kept only the count of findings, so that finding's severity
   was not recorded.
2. **An explicit limit to files that are not tests leaves tests out, like "another task" did.**
   A brief, a criterion, the person's words, a note or a skill the work must follow that
   explicitly limits the change to files that are not tests ("change only src/a.ts") leaves
   tests out: a missing or partial test is then no finding. Only an explicit limit counts; an
   outcome that lists the files it makes is not meant as one. A test added under such a limit is
   never widened scope on the brief's or a criterion's limit alone; a limit the person wrote
   themselves still applies (point 4 of the prompt's review order: the person's words, notes and
   skills come before the plan's wording).
3. **Asked-for tests are judged as the ask, case by case.** Tests the brief, a criterion, the
   person's words, a note or a skill the work must follow ask for are that ask, whatever a file
   limit says: a test or a case the ask names and the work lacks is unmet (a criterion that names
   "ms, s, m and h" is not met with a case missing, and an unmet criterion sends the work back),
   and a gap the ask does not name is minor at most (and, as in rule 1, never alone a
   send-back). The critic's own review skills are guidance and never an ask.
4. **The project's conventions decide how tests are written, never whether.** A line on how tests
   are written or run, or on what the code lets a test do ("so the test can use node:test mock
   timers"), asks for no test and leaves none out.
5. **The rules are the review's own.** Every rule in the critic's prompt is one of Forerunner's
   review rules, "the review rules": a review never credits one to the brief, the goal, a
   criterion, the person's words, a note, a skill, the plan, the project or the worker, and
   quotes a line as a section's only when that section has it. The user guide says what "the
   review rules" are.

The worker's own line (`TESTS_FOR_BEHAVIOUR` in `packages/runtime/src/loop/verification.ts`,
point 6) is not changed: it still asks for a test with new behaviour "unless the brief leaves the
tests to another task". A worker under a file limit that adds a test, or does not, is accepted
either way. Calibration measures only rules 2 and 3 (all 20 golden coder briefs carry a file
limit); the "no limit" case of rule 1 is watched in real use (`docs/status/BLOCKERS.md`). The
offline tests pin the prompt's words; the live R3a re-run on critic 1.8.0 is what shows the
model follows them, and U-117 stays open until it passes.
