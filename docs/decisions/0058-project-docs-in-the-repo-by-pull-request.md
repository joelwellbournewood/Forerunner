# 0058 — Project docs: in the repository by pull request, the status doc rewritten per session

Date: 2026-10-23
Status: accepted (amended by 0130: accepted work is merged after its review unless the project chose "You press Merge")

## Context

Spec G.5: "Standard project doc set: `README`, `docs/overview.md`, `architecture.md`,
`status.md`, `decisions/` (ADRs), `runbook.md`, `data.md`, `testing.md`. PM keeps them
current; critic checks drift." `scaffoldDocs` and `checkDocDrift` existed in
`packages/memory` and the critic ran the drift check at tier 2+, but nothing scaffolded the
docs at project creation or wrote `docs/status.md` at session end (`docs/status/BLOCKERS.md`,
row G.5). Three things were open: where the docs live for a project with and without a
repository, how the PM's writes reach the repository (spec F: "code changes only via
branches and PRs"), and what the status doc looks like when both the PM and a human edit it.
A parallel item (A.2 intake) drafts doc content and will call `scaffoldDocs`.

## Decision

1. **The docs live in the project's first repository and reach it by pull request only.**
   `ProjectDocs` (`packages/runtime/src/loop/docs.ts`) resolves `project.repos[0]`
   (`owner/name` or a clone URL, `parseRepoRef`; the PR executor uses the same resolution),
   clones into `<worktrees>/docs/<project id>`, writes on a branch with `GitOps` and opens the
   pull request on the `GitHost`. The default branch is never pushed and an existing file is
   never overwritten: the scaffold branch `fr/docs-scaffold` is checked out from its remote
   when it exists, so files the intake drafted there are kept, and `scaffoldDocs` skips what
   is present. A project without a repository keeps the set under
   `<projectsRoot>/<project id>/workspace`, beside its `data/`, as plain files.
2. **The scaffold runs inside `POST /projects`, synchronously, and never fails the creation.**
   The card the dashboard gets back names the PR (`summary_cache.docs`); a git host error is
   recorded there (`error`, `failed_at`) and logged, and the critic's drift check reports the
   missing docs at the first review. `scaffoldDocs` keeps its signature; the intake can pass
   drafted content through its own extension and `renderStandardDoc` tells an untouched
   template from an edited doc.
3. **The status update rides on the session's own pull request, else on a small PR of its
   own.** At session end (runner step 4, after the task states are final) the update is
   committed on the branch of the last PR the session opened or updated, so that PR carries
   `docs/status.md`; a session that opened none commits on `fr/status-<session id>` (the
   whole id: an id prefix could collide within a minute) and opens its own PR. A session that
   executed no plan or changed no task writes nothing. A repository without `docs/status.md`
   gets it scaffolded in the same commit. The write is a port (`ProjectDocsPort`) so the
   runner's tests run with a fake; a failure is a session event, never fatal.
4. **The status doc's format is fixed by `applyStatusUpdate` in `packages/memory`.** The four
   standard sections ("## Done", "## In flight", "## Blocked", "## Next") are rewritten from
   the project's current state in the store (not only this session's tasks), every other
   section and the frontmatter are kept in place, missing standard sections are added, and a
   "## Sessions" log holds one dated entry per session (`### <date> session <id>` with
   Done, In flight, Blocked, Next and a note of the stop reason and spend), newest first,
   replaced for the same session id and capped at 20. Human prose outside those sections
   survives every rewrite.

## Consequences

- G.5 closes with `packages/memory/test/docs.test.ts`, `packages/runtime/test/docs-scaffold.test.ts`
  and `packages/runtime/test/loop-docs.test.ts`.
- The critic's `docs-drift` check still runs before the session-end write, so a tier 2+
  review of a specialist's diff lists `docs/status.md` even though the PM commits it on the
  same PR afterwards (runtime.md, Known issues). Sessions that open no PR each file a small
  status PR; they merge in order.
- `project.create` from chat or voice (`@forerunner/commands`) does not scaffold; the daemon
  route does. A second repository on a project is not documented from here.
- A clone per project for the docs: large repositories make the first creation slow, as they
  do the first task.

## Alternatives considered

- **Write through the git host's contents API instead of a clone.** Fewer moving parts, but
  GitHub (and the fake HTTP host) needs the branch created first, which the `GitHost` port
  does not offer, and the on-disk `scaffoldDocs` and the critic's `checkDocDrift` already work
  on files; a clone keeps one code path for both and the in-memory host for tests.
- **Append-only status entries without touching the sections.** Simpler, but the top of the
  doc would go stale while the log grew; rewriting only the four owned sections from the
  store keeps the doc current and the human's prose intact.
- **Status on every task PR of the session.** Several PRs carrying the same file conflict on
  merge; one branch per session (the last PR, or its own) does not.
- **Scaffold asynchronously after the 201.** The dashboard would not know where the docs went
  until a later event; the synchronous call costs one clone and returns the PR on the card.

## Amendment (2026-10-25, independent review of w2-g5-docs)

1. **The scaffold belongs to project creation, not to one route.** `createProjectRecord`
   runs it for `POST /projects` and for an accepted source proposal (spec A.4, the path that
   links a repository found by a scan), and `project.create` by chat, voice or the palette
   reaches it through the command port `projectCreated`, in the background so the reply does
   not wait for a clone. The consequence above that `project.create` does not scaffold no
   longer holds.
2. **A rejected intake ends the deferral with the templates.** A creation with `intake: true`
   still leaves the set to the approval; a rejection scaffolds the standard set from the
   templates through the same port, since the drafts were refused and the set still has to
   exist. A failed automatic intake is left to the status route, which asks for a re-run.
3. **The install marker rides with the doc set.** `.forerunner/project.json`
   (`{ schema: 1, project, name }`, ADR 0056 point 4, `sources/marker.ts`) is written beside
   the docs: on `fr/docs-scaffold` and its pull request with a repository (the A.4 scan reads
   the default branch, so the repository shows as an existing install once the PR is merged),
   in the workspace without one, and by the intake's own doc write. A marker of another
   project is reported (`other_project`) and never overwritten.
4. **The token goes to the repository's origin only.** The docs clone scopes the install's
   token to the clone URL's http(s) origin (`gitAuthFor`, the rule of ADR 0069) and sends none
   to a local or ssh remote; before, the header was global to every http(s) URL git touched.
5. **The drift check leaves the status doc to the PM.** With a docs port wired the daemon
   sets `CriticLoopDeps.statusDocManaged`, and the tier 2+ check neither expects a
   specialist's change to touch `docs/status.md` nor reports it missing, since the runner
   writes it on the same pull request right after the review (the consequence above about
   the repeat finding is closed).
6. **Wording.** Point 1 said files "the intake drafted" on `fr/docs-scaffold` are kept; the
   intake writes on `fr/intake-<id8>-docs` (ADR 0055). What is kept is whatever an existing
   `fr/docs-scaffold` branch already carries.

## Amendment (2026-11-15, d1109-onerepo-link: one repository, one project, ADR 0117)

1. **A take-over replaces exactly the marker it took over.** "Never over another project's
   marker" (amendment of 2026-10-25, point 3) holds for every project but one a project here
   took the repository over from (`settings.took_over.projects`): its marker is replaced by
   this project's in the project's next docs pull request (the scaffold's or the intake's set;
   `writeInstallMarker` reports `replaced` with the old id and name), and that pull request's
   body says so in one line: 'This repository was the Forerunner project "Kite club"; it is now
   the project "Kites".' (worded so since 2026-11-23, L4-github-108: before, 'it is now
   "Kites"'s.'). The old name is cut, scanned and quoted (else "another Forerunner project").
2. **A together project writes no docs.** A project worked on together with another Forerunner
   (`settings.together`, D9) writes no marker, no doc set and no scaffold or intake pull request;
   its scaffold only brings this computer's copy along (recorded as `together: true`), and its
   plans are plan-only (point 3).
3. **A plan for a project that already has work adds tasks only.** The intake for a project with
   tasks (Add to it, the second brief, a together project) writes no document: its proposal has
   no `docs`, its card is `plan_only`, and its approval writes the tasks and milestone only. The
   standard set is written once, at the project's first plan.

## Amendment 2026-11-23: the scaffold's branch and the take-over's words (l4-github-link, run L4)

1. **No possessive after a quoted name** (L4-github-108, design section 5 rule 1): the take-over
   line reads 'This repository was the Forerunner project "Kite club"; it is now the project
   "Kite flyers".' (live check 4 showed 'it is now "Kite flyers"'s.').
2. **The scaffold's branch** starts from the default branch whenever no scaffold pull request of
   this project is open, and is never a branch Forerunner did not write for this project: an old
   `fr/docs-scaffold` that is not this project's own is left as it is and the set opens on
   `fr/docs-scaffold-<project name>` (ADR 0117, amendment of 2026-11-23, point 2).

## Amendment (2026-11-24, wave 8, w8-repo-guide): the guide in the set, no status file, decisions by day, unmarked pull requests (ADR 0121)

1. **The set (W8-guide-1, -2).** The standard doc set is now AGENTS.md, CLAUDE.md, README.md,
   docs/overview.md, docs/architecture.md, docs/decisions/, docs/runbook.md, docs/data.md and
   docs/testing.md. AGENTS.md carries Forerunner's part (rendered from facts, ADR 0121 point 1)
   and CLAUDE.md the one line `@AGENTS.md`; neither is written from a template without the
   guide's facts. docs/status.md is no longer in the set, the README's Docs line or the drift
   check ("docs/status.md: a task changed state" is gone); the scaffold takes out Forerunner's
   untouched template and keeps one a person wrote. The status doc this ADR rewrote per session
   stays only on the optional status branch (C-57) until the status issue replaces it.
2. **Kept current.** Besides the scaffold at creation, `ProjectDocs.refreshGuide` at each
   session's end opens one docs pull request when a fact of the guide changed (or the
   repository has no guide), on the project's own scaffold branch, and none when nothing changed.
3. **Decisions by day.** The first decision record is `docs/decisions/YYYY-MM-DD-<slug>.md`;
   the decisions README's template names files by day. Records made before keep their numbers.
4. **Ownership (L4i-left-2).** A docs pull request is the project's by its recorded address,
   its hidden mark, its L-16 line or its branch's own marker; one that names no project is
   nobody's: no write, comment or rebuild, listed without Merge. The sole-linked fallback of
   W15-01 stays only for the status writer.

## Amendment (2026-12-13, step 3 of the real-project round): a doc a planned task writes is left to that task (F18, U-107)

On the real project, the approved plan's docs pull request (#65) drafted docs/testing.md over
main's placeholder, and the plan's tests task (#74; the tester's instructions say to write the
test command in docs/testing.md) rewrote the same placeholder on its own branch, which, as every
task branch, starts from the default branch and not from the docs pull request. After the person
merged #65, #74 conflicted with main in docs/testing.md: Forerunner had made the conflict
itself. Decided:

1. **The intake's docs pull request leaves out a standard doc that one of the project's planned
   tasks writes** (the guide aside): one its specialist's own instructions name (the tester:
   docs/testing.md) or one the task's title, outcome or acceptance criteria name by path. It is
   neither drafted over nor added from the template; the pull request says "Left to the tasks
   that write them: <paths>". The task writes it, and its review reads it.
2. **The scaffold's docs pull request leaves the same docs out** (amended in the fixup the same
   day): `ProjectDocs.scaffoldOnBranch`, which the guide refresh at each session's end uses
   whenever the plan's docs pull request is not open (and a take-over, a rejected plan and Try
   again use too), adds no template for a doc that an open task of the project writes, and says
   "Left to the tasks that write them: <paths>" for those still missing. Every task counts
   except a cancelled one, one done with no pull request, and one whose pull request is merged
   (its merge record merged for that pull request, by Forerunner or on GitHub); the plan's docs
   pull request uses the same list. Found by the fix's review: with no docs/testing.md on main,
   the plan's docs pull request left the file out, but once the person merged it, the next guide
   refresh (a test script added to main changes the guide) opened a scaffold docs pull request
   that added docs/testing.md from the template while the tester's pull request was open, and
   merging it first made the same conflict. A tests task merged without writing the doc leaves
   it to the next scaffold.
3. **No docs pull request of Forerunner's adds a standard doc the default branch already has**
   (amended in the second fixup round the same day). The scaffold updates its open docs pull
   request in place, on that pull request's own, older branch; it now skips every standard doc
   missing there that the default branch has, and does not list it as left to a task. Found by
   the recheck: with the guide's docs pull request still open, the person merged the tests
   task's pull request (main got docs/testing.md), a guide fact changed, and the next refresh
   added docs/testing.md from the template to the old branch, so that docs pull request
   conflicted. For a guide file the skip means only "not created"; one that exists is still
   brought up to date. The plan's docs pull request needs no such check: it is always built from
   the default branch as GitHub has it then, and its later guide refresh changes only AGENTS.md
   and CLAUDE.md, which it already holds. A scaffold never removes or overwrites a file its
   branch holds to keep this rule. So the rule is: when Forerunner opens or updates one of its
   docs pull requests, it adds no file the default branch has at that moment (the standard docs
   and the guide; the marker is on every one of its docs branches from their first commit) and
   no standard doc that a task whose pull request is not merged writes.
4. What the tests show: on a main without docs/testing.md, every order of the person merging
   Forerunner's docs pull requests, merging the tests task's pull request, and a guide refresh at
   a session's end (before, between and after the merges, and twice; 28 orders) ends with no
   pull request in conflict after any step, every pull request merged, and the tester's
   docs/testing.md on main (`intake-docs-no-conflict.test.ts`, through the composed daemon and
   the fake GitHub); the real project's order (main had the placeholder) and its reverse are
   their own cases. Only the pull request paths do this: the first commit of an empty repository
   comes before every task branch, and a folder project has no branches.
5. Not chosen: building the tasks on the docs branch (each task's pull request would carry the
   docs, so merging a task would merge docs the person was told to merge when they like, and a
   closed docs pull request would still reach main), and merging the docs pull request first by
   itself (the choice stays the person's).
6. Left to the conflict card and its Redo, as before (known limits; the first two are handled
   since the round-3 amendment below, points 2 and 3):
   - a docs pull request opened before the task that writes the doc existed and still open (the
     plan's, when a task is added after the approval; the creation-time scaffold's of a project
     made without a brief, or the one after a rejected plan, when a task is added later);
   - the creation-time scaffold's docs pull request still open when a plan from a brief is
     approved for that project: both add the doc set, so once one merges the other conflicts
     (seen in the second round's probe; it was so before F18);
   - a task that changes another doc in passing;
   - AGENTS.md, which the leave-out sets aside because the guide must go out: a task that adds
     an AGENTS.md of its own while main has none and a docs pull request of Forerunner's adds one
     (add/add), or a task that edits inside Forerunner's part, between the forerunner:guide marks
     (the guide tells everyone not to), while a guide refresh changes it. A task that edits the
     person's part above or below the marks merges cleanly with a refresh (checked with git on
     the rendered guide), no specialist's instructions name AGENTS.md, and a task pull request
     that changes it says so before merging.

## Amendment (2026-12-14, step 3 of the real-project round, third round): Forerunner rebuilds its own docs pull requests where they would clash (F18, U-107)

The rules above keep a docs pull request from adding a doc that a task writes or that main has
when Forerunner opens or updates it. They did not cover a docs pull request that was already
open when the clash appeared: a tests task added after the plan's docs pull request opened (or
after a rejected plan's), the creation-time scaffold's docs pull request still open when a plan
is approved, and a doc the person put on main while a docs pull request still adds it. Decided:

1. **Forerunner knows which docs pull requests are as it left them.** After every push to one of
   its docs branches it records that branch's head with the project (kept across a restart). A
   docs pull request of the project whose head is that recorded one is "its own"; only those are
   rebuilt or closed below. One somebody else pushed to keeps the earlier behaviour, so nobody's
   commit is dropped.
2. **A task's start.** Before a task's branch is made (not when the task resumes its own branch),
   a task that writes a standard doc (rule 1 of the first amendment) has each of Forerunner's own
   open docs pull requests that adds or changes that doc rebuilt without it, on the default
   branch as it is then. A task that writes none asks GitHub nothing; a failure is logged and
   the task goes on.
3. **The plan's docs pull request replaces the scaffold's.** When it opens, each of the project's
   own open scaffold docs pull requests (the creation-time one, the one after a rejected plan) is
   closed with the comment "Replaced by #N, the project's docs from the approved plan."
4. **Merge on a docs pull request that conflicts.** The row of Forerunner's own docs pull request
   that GitHub reports as conflicting says "#N clashes with main: Merge rebuilds Forerunner's
   docs on the current main and merges them." The press rebuilds it on the current default
   branch, waits for GitHub to show the new head (at most about 15 s), and merges it as before;
   it answers "Rebuilt #N on main; merging it." One left with nothing to add is closed with the
   comment "Closed by Forerunner: main already has everything this pull request added.", and the
   press says "Closed #N: main already has everything it added." The rebuild is the one each
   pull request was made with (the plan's from the approved card, the scaffold's from the
   templates) and keeps every rule above.
5. **Reject says what it does.** A rejected first plan still gets the standard docs it lacks
   (spec G.5; the review w2-g5-docs asked for it), so the Reject choice now says so: on a
   repository "Nothing from this plan is written. Forerunner opens a pull request with any
   standard docs the repository lacks. You can draft a new plan later from the project page.",
   on a folder "... any standard docs the project lacks are added from templates. ...", and a
   plan that only adds tasks keeps "Nothing is written. ...". The rejected plan reads "You
   rejected the plan. Nothing from it was written." The behaviour is unchanged.
6. What the tests show (`intake-docs-no-conflict.test.ts`, through the composed daemon, a real
   PR executor and the fake GitHub): a tests task added by hand while the plan's docs pull
   request is open (with and without main's placeholder, either merged first, across a restart),
   Reject then a tests task, Reject then Draft a new plan then Approve, a project made without a
   brief then a plan, the person's own doc on main and Merge (across a restart too) all end with
   every pull request merged and none conflicting; someone else's push keeps the old words;
   nothing left closes. `intake-docs-orders-added.test.ts` runs every order of a task added by
   hand, its tests task run, the docs merge and a guide refresh (19 orders, from an approved and
   a rejected plan: 38 cases, both counts pinned), each with no conflict after any step and the
   tester's docs/testing.md on main.
7. Not done, a known limit: **two tasks that write the same standard doc** (two tests tasks, both
   docs/testing.md) both start from main, so the second to merge conflicts. Making one depend on
   the other would change the plan's order and the plan card, and the person would have to see
   why on the task (a new field on the task view, the Tasks tab and the phone); the conflict
   card's Redo recovers it. Also left as they were: a docs pull request opened by a version
   before this one has no recorded head, so it is neither rebuilt nor closed until Forerunner
   pushes to it again (a guide refresh); a docs pull request somebody else pushed to; a task that
   changes another doc in passing; AGENTS.md (point 6 above).
8. Not chosen: rebuilding a docs pull request somebody else pushed to (their commit would be
   dropped); closing the scaffold's docs pull request at a task's start instead of rebuilding it
   (its other docs would go too); dropping the rejection's scaffold (spec G.5 asks for it).

## Amendment (2026-12-14, step 3 of the real-project round, fourth round): only Forerunner's work is rebuilt, and Merge waits for GitHub's answer (F18, U-107)

The review of the third round found two holes and a few untrue words:

- Point 1 recorded the head after *every* push. A guide refresh (the status issue switch, or a
  session's end) pushes on top of an open docs pull request's branch, so on top of a commit the
  person pushed there it recorded a head that held the person's commit, and the next rebuild
  force-pushed over it. The force-push's lease was also the bare one, which compares with the
  remote-tracking ref the rebuild's own fetch had just moved, so it guarded nothing.
- Point 4 read GitHub's answer once. Right after main or the branch moves GitHub answers
  "unknown" for a moment; the press took that for "no clash", merged as it was, and the row then
  said "resolve the conflict on GitHub" for a pull request Forerunner had made alone.

Decided:

1. **A head is recorded only when Forerunner's push covered the whole branch**: a branch made
   fresh from the default branch (the plan's docs at approval and at a rebuild, a new scaffold, a
   scaffold rebuild), or one whose head on GitHub, read just before the commit, was still the
   head Forerunner recorded. Otherwise the record is dropped, and that pull request keeps the
   earlier behaviour for good (point 1 of the third round). Every rebuild's force-push names its
   lease, the recorded head, and the rebuild stops unless the pull request's head is that one, so
   a commit pushed in between makes git refuse the push. (Added in the fifth round: the cases Q3,
   Q3b and Q3c in `intake-docs-own-head.test.ts` pin this lease. GitHub's pull request still shows
   Forerunner's head after the person pushed, so only the lease stops the plan's rebuild at a
   tests task's start (Q3) and at Merge (Q3b), and the scaffold's at a task's start (Q3c). Each
   case fails when its lease is taken out.)
2. **Merge waits for GitHub's answer.** While GitHub answers "unknown", the press reads the pull
   request again with the waits of ADR 0111's amendment of 2026-12-10 (1, 2, 4 and 8 s) before
   it decides. A docs pull request that adds or changes a doc a task already started writes is
   rebuilt without it whatever GitHub says (that task's pull request would conflict once it
   merged; a docs pull request closed when the task started and reopened later is one). When
   GitHub says the clash only at the merge itself, the merge rebuilds once and tries again. A row
   left after a press (its checks were running) reads the clash again, so it says the clash once
   main moves.
3. **The words say what Merge does.** The row says "#N clashes with main: Merge rebuilds
   Forerunner's docs on the current main and merges them, or closes #N if nothing is left to
   add." A press that closes it answers as an outcome, not a refusal (the Overview shows it as a
   Close's line): "Closed #N: main already has everything it added.", or, when a doc it added is
   left to an open task, "Closed #N: main has the rest, and docs/testing.md is left to the task
   that writes it."; the comment on GitHub says the same. A rebuilt pull request's description
   lists what it carries now, with its "Left to the tasks that write them" line. The project facts
   the model reads say "(none yet: the plan was rejected, so none of its tasks were written)".
4. What the tests show (`intake-docs-own-head.test.ts`, through the composed daemon, a real PR
   executor and the fake GitHub): the person's commit, then the switch's guide refresh, on the
   plan's, the rejection's and the creation's docs pull request, stays through a tests task's
   start, the person's own doc on main and Merge, and a plan's approval; Merge while GitHub
   answers "unknown", a row left by a press, the clash said only at the merge, and a docs pull
   request closed and reopened all end merged; someone else's push and another install's docs
   pull request on the same repository are never touched. `intake-docs-orders-pushed.test.ts`
   (part of `intake-docs-orders-added.test.ts` until 2026-12-14) adds every order of the
   person's commit before the refresh and a tests task before its merge (6 orders, from an
   approved and a rejected plan: 12 cases).
5. Still known limits: point 7 of the third round, and one more noise, left as it is: a task's
   start rebuilds Forerunner's own docs pull request whose branch only lacks a doc main got
   since (one force-push and one comment, nothing lost), because telling that apart from a
   branch that removes the doc (Forerunner's scaffold removes its untouched status template) is
   not a one-line condition.

## Amendment (2026-12-14, step 3 of the real-project round, fifth round): a resumed write, closes and the view read GitHub's branch; one rebuild at a time; true words after a press (F18, U-107)

The review of the fourth round found one more way to lose the person's commit, and words that
were untrue:

- A plan's docs write cut short after GitHub opened its pull request (Quit now, a crash) is sent
  again at the next start (`resumeCutDocs`). That second write force-pushed the branch with the
  bare lease. A commit the person had pushed to the pull request in between was dropped.
- A close (the plan's replacing the scaffold's, or a rebuild that found nothing left to add)
  judged the head by what GitHub's pull request showed. Right after a push that can still be the
  old head, so a pull request the person had just pushed to could be closed. The row's "clashes
  with main: Merge rebuilds ..." was decided on the same stale head.
- Two rebuilds of one pull request could run at once (a task's start and the person's Merge).
  They wrote in the same working copy, and the second could close a pull request that still had
  content.
- When the clash showed only at the merge itself and the rebuild in the background left nothing
  to add, the pull request was closed, but the Overview said "Merged #N." because its row had
  gone.
- A docs pull request whose checks still ran after Merge said "#N merges when its checks pass."
  Nothing merges a docs pull request unattended (it has no task, so the watcher's retry does not
  take it), so it never merged.

Decided:

1. **A resumed write keeps what is on GitHub.** When an open pull request on the branch names
   this project and GitHub's head of the branch is not the head Forerunner recorded (or nothing
   is recorded), nothing is pushed. That pull request is the outcome: the card records it, and no
   second pull request opens. Otherwise the branch is replaced with the recorded head as the
   force-push's lease. (Amended in the sixth round: this said the head "is recorded only
   through `docsPushCovers`", which always agrees for a fresh branch. The push replaces the
   whole branch with one commit made fresh from the default branch, so its head is recorded as
   Forerunner's; the call is gone and the behaviour is the same.)
2. **A close reads GitHub's branch.** `closeEmptyDocsPr` and the close of a replaced scaffold
   pull request go ahead only while GitHub's head of the branch (`getBranchHead`) is still the
   recorded head. Otherwise the pull request stays open with no comment, and the rebuild reads
   `stopped`. The row's clash sentence is confirmed the same way, with one more read, and only
   when GitHub says it clashes.
3. **One rebuild at a time per project.** `DocsRepair.rebuild` waits for the one before it. Then
   it decides on the project as it is now, so a pull request that the first rebuild pushed to is
   left alone (`stopped`).
4. **The Overview says closed, not merged.** The pull-requests view carries `closed` (number and
   sentence) for a docs pull request a Merge closed in the background. The Overview's line says
   "Closed #N: main already has everything it added." instead of "Merged #N.". The fake daemon
   answers the same way.
5. **A docs row whose checks still run says what to do.** The row reads "#N was not merged:
   its checks were still running. Press Merge again once they pass." (amended in the sixth
   round: it read "#N's checks are still running: press Merge again once they pass.", which the
   row kept after the check had passed or failed). This changes the words, not the behaviour:
   enabling auto-merge on GitHub, or a retry for pull requests with no task, would be a larger
   change, and the person's press already merges once the checks pass.
6. What the tests show (`intake-docs-own-head.test.ts`):
   - the resumed write with the person's push, and without it;
   - Q3, Q3b and Q3c (the lease);
   - Q2 (the person's push, the switch's refresh, a restart, then a tests task);
   - LAG-2, Q4 and Q4b (closes while the pull request shows the old head);
   - LAG-1 (the row);
   - CONC (two rebuilds at once);
   - CHECKS;
   - the background close, read through the daemon's route;
   - S3 (a default branch named trunk) and S6 (more than 200 newer approval cards).

   `real-daemon-merge.test.ts` reads the background close with the UI's own client. The
   Overview's test reads it on the screen.
7. Still known limits, left as they are: a write that started but pushed nothing before the
   cut; a scaffold refresh that rewrites a description the person edited; the Reject words of an
   empty repository; two tests tasks that write the same doc. A push that lands between the
   resumed write's read of the branch and its own push is refused by the lease. (Amended in the
   sixth round: the start did not only log it; the docs were written to this computer's folder
   and the stored card kept git's words while the pull request was open on GitHub. The sixth
   round keeps the pull request instead, and the case RLR drives that window.)

## Amendment (2026-12-14, step 3 of the real-project round, sixth round): words that stay true after a press, the kept write closes the replaced docs, Merge's wait pinned (F18, U-107)

The review of the fifth round found:

- The row "#N's checks are still running: press Merge again once they pass." is stored at the
  press and kept until the next press, so it stayed after the check had passed or failed. The
  fifth round's CHECKS case asserted it after the pass.
- A resumed write that keeps the person's commit (point 1 of the fifth round) returned before
  the close of a replaced scaffold pull request. A cut after GitHub opened the plan's docs pull
  request and before that close, then the person's push, left both open, and merging the
  scaffold's first left the plan's with "resolve the conflict on GitHub".
- Merge's wait for GitHub's answer (`DocsRepair.beforeMerge`, `answered`) could be replaced by
  one read and every test still passed.
- Smaller: point 1 of the fifth round named `docsPushCovers` as if it guarded the resumed
  write's record; a push the person made between the resumed write's look at the branch and its
  own push sent the docs to this computer's folder and the stored card kept git's words while the
  pull request was open; and a failed look for the open pull request failed the whole docs write.

Decided:

1. **Words that stay true.** The row reads "#N was not merged: its checks were still running.
   Press Merge again once they pass." It says what was true at the press, so it is still true
   once the check has passed (the next Merge merges) or failed (the next Merge answers "Merging
   #N as it is on GitHub now." and the row then says "A check failed on #N (ci/build): fix it,
   or merge it on GitHub."). The view does not read the checks again: that is one more read per
   row for words that are already true.
2. **The kept write closes the replaced scaffold too.** Before it returns the open pull request,
   it closes this project's own scaffold docs pull request with "Replaced by #N, ..." through
   the same close (`closeReplacedScaffoldPrs`), whose checks keep a scaffold someone pushed to.
3. **A push the lease refuses keeps the pull request.** In a resumed write, when the push fails
   and GitHub's head of the branch is no longer the recorded head, the write ends as the kept
   one: the stored card and the project's record name the open pull request, and the person's
   commit stays.
4. **A failed look does not stop the write.** When listing the open pull requests on the branch
   fails, the write goes on to the push with the recorded head as its lease. With nothing
   recorded for the branch (a cut between the push and its record, or a write left by a build
   from before the third round), the write fails with GitHub's words and pushes nothing, as in
   the fifth round, and `writeDocs` then writes the docs to this computer's folder (the stored
   card keeps GitHub's words). (Amended at the join with U-105 and U-106, J1: this said the push
   then used git's bare lease, as before the fifth round. That lease compares with what the
   write's own fetch has just read, so it replaced a commit the person had pushed to the open
   pull request.)
5. What the tests show (`intake-docs-own-head.test.ts`, through the composed daemon, its routes
   and the fake GitHub):
   - CHECKS after the pass and after a failure, each followed by a Merge, through the routes;
     `real-daemon-merge.test.ts` "F18 round 6" reads the row with the UI's own client;
   - RESUME-KEPT-SCAFFOLD (the scaffold is closed with "Replaced by #N, ...", the person's
     commit stays, and merging what is open leaves nothing to resolve) and its control (the
     person pushed to the scaffold too: it stays open);
   - RLR (the person's push lands between the look and the push);
   - the failed listing, with and without the person's earlier push, and (J1) with nothing
     recorded for the branch: nothing is pushed, the person's commit stays, and the stored card
     keeps GitHub's words;
   - SETTLE: GitHub answers "unknown" to three reads (the row's, the press's own, and the first
     before the merge); the press waits, says "Rebuilt #N on main; merging it." and merges. With
     one read instead of the wait it fails.
6. Still known limits, added to point 7 of the fifth round:
   - The view's `closed` lives in memory. After a restart of the daemon alone, before the
     Overview reads it, the Overview says "Merged #N." again. The app restarts both together.
   - The kept write's card lists (drafted, from the templates, kept) are worked out on the
     current main, not read from the pull request.
   - CONC drives two `DocsRepair.rebuild` calls directly, not a task start racing a Merge at the
     routes.
   - The layered head checks are each redundant alone. Taking out one of these fails no test:
     the plan's rebuild lease check (`rebuildDocsPullRequest`), the scaffold's
     (`rebuildScaffoldPr`), the project's re-read in `rebuild`, or `rebuildNow`'s `own`. CONC
     fails when the plan's lease check goes with either of the last two. Nothing pins the
     scaffold's lease check with them (there is no CONC on a scaffold pull request). The wait
     after a rebuild (`settled`) is not pinned either: in the fake, the merge's own head reads
     absorb the lag.
   - When the look for the open pull request fails and the person had pushed before the start,
     the lease refuses the push and the person's commit stays, but the docs are written to this
     computer's folder and the stored card keeps git's words.

   Named at the join with U-105 and U-106 (J3, 2026-12-14), each left as it is:

   - After a Merge that found a failed check, the row keeps "A check failed on #N (...): fix it,
     or merge it on GitHub." after the check is run again and passes, until the next press or a
     restart of the daemon. Merge is still offered there and merges it.
   - When the look for the open pull request fails twice in one resumed write (before the push,
     and again after GitHub refuses a second pull request on the branch), the docs are written
     to this computer's folder and the stored card keeps GitHub's refusal, while the pull request
     is open on GitHub with Forerunner's push on it.
   - A push that git reports as failed although it reached GitHub (the answer was lost) records
     no head, so that docs pull request is not counted as Forerunner's own. A later clash with
     main then says "resolve the conflict on GitHub" instead of rebuilding it.
   - In a repository whose checks run only on pushes to main, the merge treats "main reports
     checks, the pull request's head none yet" as checks still running (`mergeChecked` in
     `loop/merge.ts`). Every Merge on a docs or take-out pull request then answers "#N was not
     merged: its checks were still running. Press Merge again once they pass.", and nothing
     merges it. The same holds for a task's pull request: its row says "#N merges when its
     checks pass." and offers no Merge; after about a day of retries it says "The checks of #N
     have not finished in a day: look at them on GitHub, then merge it." with a card, and a
     Merge there stops the same way. The person merges it on GitHub.
   - The view's `closed` list lives in memory only (the first point of this list; checked
     again at the join: `docsClosed` is a plain `Map` in `ProjectPullRequests`).

## Amendment (2026-12-14, the join with U-105): a docs pull request Forerunner closes stops counting at once (F18, U-107)

The join's review found that a docs pull request Forerunner closed itself stayed in what the
header and the chat read (the last listing's docs pull requests, kept beside the count: ADR 0111,
amendment of 2026-12-13, U-105) until the Overview listed again. After the approved plan's docs
closed the rejection's ("Replaced by #N, ..."), or a task's start rebuilt one and closed it with
nothing left, the header still said "and the docs one" and the chat said "Waiting for your Merge
(the project's docs, no task): ... <its closed address>: press Merge on the Overview." An
approval from the Inbox or a task's start is not followed by a listing.

Decided: where Forerunner closes one of its docs pull requests (the intake's "Replaced by #N"
close, and a rebuild that closes one with nothing to add, at a task's start or at Merge), it is
taken out of the kept docs that wait at once (`ProjectPullRequests.docsClosedHere`): one small
write, no GitHub read. The pull request the approved plan opened is still counted from the
Overview's next listing; the changed count tells the project's screens, and an open project
page lists again when its header changes. Tests: `intake-docs-no-conflict.test.ts` "U-105 with
U-107" (Replaced by, and a task's start that closes one; the chat route before the listing,
after it and after a restart) and `real-daemon-merge.test.ts` "U-105 with U-107" (both Merge
closes: neither names it before the listing).

## Amendment (2026-12-21, step 4's plan, R0-15): a folder linked on this computer names no repository (U-115)

Item 1's resolution of `project.repos[0]` stands, read by one rule: `repositoryOfLink`
(`packages/runtime/src/sources/locators.ts`). New project's "Repository link" takes a
repository or a folder of this computer, and both are kept in `repos[0]`. A folder, in any
system's form (`isFolderLink`: a POSIX or Windows path, a UNC path, a `file:` address, a `~`,
`./` or `../` path), names no repository, so its set is written in the project's workspace, as
for a project without a repository, and GitHub is asked nothing about it. Anything else is read
as New project's link check reads it (`parseRepoLocator`, any host), with a managed user's
login on an enterprise (`alice_acme`) and an older login that ends in a hyphen (`old-account-`,
which the Data tab's import adds as `owner/name`) also taken as the owner.

Before, the intake's `repoRefOf` read the last two parts of any path of three or more as owner
and name: a folder at `/home/me/fr4-work/watch-check` was planned, written and checked as the
repository `fr4-work/watch-check`, whoever owns it. With the person's GitHub token saved, the
plan check asked GitHub for that repository's files, the plan card said "the docs as a pull
request on fr4-work/watch-check", and Approve cloned that repository with the token and tried
to push the docs branch there. The other readers of `repos[0]` (`parseRepoRef` here and in the
daemon, the status issue's own pattern, the projects mirror, the cloud runner, the PR executor's
known target) each parsed it their own way; all now use the one rule. Consequences: a
`git@host:owner/name` link now names its repository for the intake, the status issue and the
cloud runner too, and a page under a repository (`https://github.com/o/site/tree/main`) is
`o/site` for every reader (before, `tree/main` for some). For a folder project the intake's plan
check reads the folder, then the workspace, for a file a criterion names.

Tests: `packages/runtime/test/repo-link.test.ts`, `packages/capabilities/test/projects-mirror.test.ts`
("U-115"), `services/cloud-runner/test/runner.test.ts` ("U-115") and
`apps/ui/test/real-daemon-repository.test.ts` ("U-115 (R0-15)"), where the stand-in GitHub,
with someone else's public `fr4-work/watch-check` and the person's token in the profile, gets
no repository read (`/repos/...`) and no git request through planning, Approve and start, the
session and the project's pages. All were red before the change; the boundary case logged
`GET /repos/fr4-work/watch-check/contents/index.html` after planning. The same file's second
U-115 case imports `old-account-/site` in the Data tab and the Overview names it and lists its
pull requests (it failed with the first version of the rule, which took no owner ending in a
hyphen, and passed before the change).
