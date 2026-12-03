# 0117 — One repository, one project

Date: 2026-11-15
Status: accepted

## Context

The owner's decision D1 of 2026-11-09: "There should not be 2 projects in one repo. ... Make it
such that multiple projects are not done on one repo, in an intelligent way." And, answer 1 of
the same evening (D9): "if 2 people are working on the same project they should be able to work
seamlessly in the same git. Isnt this already built in cleanly?"

Before this decision every way of linking a repository or a folder made a project without
asking which project already used it. The bench walk of 2026-11-15
(`/tmp/frbench/fix-d1109-onerepo-link/before`) made "Shop" on Atlas's repository from New
project and "Shop two" on `bench/seeded` from chat, without a word. Sources compared raw
strings, so `https://github.com/O/site.git` and `o/site` were two links; the Data tab's import
cloned into a project whatever another project used. A second Forerunner (another person's, or
the person's own earlier install) working on one repository was a second project with its own
marker, its own docs pull requests and its own `fr/status`, so W15-01 (ADR 0106, amended) had to
keep two projects' pull requests apart, fail closed, and leave the second project's status in
the app with a note that blamed the setting.

## Decision

1. **One identity for a link** (`packages/runtime/src/sources/repository-use.ts`,
   `identityOf`). A GitHub repository is `github:<owner>/<name>` in lower case whatever the
   spelling (https, ssh, scp, `.git`, `www.`, a `/tree/...` tail, a schemeless
   `github.com/o/n`); a folder is its real path (lower case on Windows, `path.win32`), with its
   git root, its worktree's main tree (from the `.git` file's `gitdir` and `commondir`) and its
   origin's repository key read from `.git/config` as files. No git process runs in the person's
   folder. Two links are one when a key matches, or when one folder is inside the other with no
   git root of its own below the linked one. A URL on a host the install does not use is
   refused in words ('Forerunner works with repositories on github.com, not gitlab.com. Link a
   GitHub repository or a folder.').
2. **The index** (`RepositoryIndex`) reads every project row (at most 10,000; above it, words):
   a project uses every entry of its `repos`; a project joined into another counts as the kept
   one (`settings.joined_from`, written by d1109-onerepo-join); a removed project (the Undo of
   its creation, W15-36) uses nothing. `knows(id)` is true for a row here, an id joined into one
   and an id a project here took over.
3. **Every entry point asks before anything is written** (`RepositoryUse.check`): New project
   (`POST /projects` with or without `switch`, the chat's port), `project.create` from chat,
   voice and the palette (its plan, before any read-back, and its run, through the commands'
   `repositoryUse` port), Sources' accept, and the Data tab's GitHub import (`checkHere`, this
   computer only). A link a project here uses is refused with its name: 'o/site is already the
   project "Site". Open it, or add this to it as new work.' (409 `conflict`, `details.cause`
   `repository_in_use`). The New project dialog shows it with Open it, Add to it (when a brief
   or goal was typed) and Cancel; chat gets the sentence as the tool's answer; Sources say
   'Already the project "Site"' with Open; the import answers the sentence and clones nothing.
4. **Add to it is a plan of new work only** (OR-08). `POST /projects/:id/intake` on a project
   that already has tasks (or is worked on together) asks the planner for the plan-only form:
   the project's tasks as quoted data ("Already in the project (data, between the markers):",
   up to 40 titles with their status), the instruction "Plan only work that is not already in
   the project.", no documents (no second doc set in the repository); its card is marked
   `plan_only` and its approval writes tasks only. Such a card names no place documents go (no
   `docs_target`; the intake's answer has `docsTarget` null), so the Inbox's total line is the
   cost alone, never "the docs go to the project's repository as a pull request". An open plan
   answers 'A plan for "Site" waits for your answer. Answer it first.'
5. **The repository itself is read** when no project here uses it, with the person's token and
   the configured host only (never the page reader): `.forerunner/project.json` on the default
   branch (schema 1, a UUID) and the hidden marks of its pull requests in every state, newest
   first (`sort=updated`, 100), with who last updated each (`updatedAt`, `authorLogin`) and the
   token's own login. An id there that is not on this computer is another Forerunner's project:
   another person's, or the person's own earlier install.
6. **Work together first** (D9). 'o/kite is already the Forerunner project "Kite club", which is
   not on this computer; last active on GitHub on 3 Nov. Work on it together, or take it over if
   nobody works on it any more.' Work together makes the project here with that id (read from
   the repository at the press, never from the model or the request beyond matching it), the
   marker's name unless one here has it, and `settings.together`; nothing is written to GitHub
   then or later by that project: no marker, no doc set, no scaffold, intake or status pull
   request (its status stays in the app: 'Kept in the app: you work on "Kite club" together, so
   GitHub's copy is left as it is.'), its first plan is plan-only, and it never lists, pushes to
   or comments on the other Forerunner's pull requests; each install keeps its own tasks and
   merges its own. A removed together project comes back as the same row.
7. **Take it over only when nobody else works on it**: no pull request carrying one of its marks
   (open, merged or closed) was updated by another GitHub account in the last 14 days
   (`ACTIVE_ELSEWHERE_DAYS`; the person's own account never blocks it). Otherwise the offer says
   'another GitHub account worked on it on 8 Nov. One repository is one project, so work on it
   together here.' (several ids: '... so link another repository.'), with no Take it over. A
   take-over records `settings.took_over` {projects, name, at}; the project's next docs pull
   request (the scaffold's or the intake's set) replaces exactly that marker
   (`writeInstallMarker(..., {replace})`, status `replaced`) and its body says so in one line
   ('This repository was the Forerunner project "Kite club"; it is now the project "Kites".',
   worded so since 2026-11-23, L4-github-108); any other
   project's marker is never overwritten. A marker naming the person's own removed project frees
   the repository the same way (`removed: true`). Nothing of the other project's on GitHub is
   pushed to, commented on, closed or listed.
8. **An existing project whose repository is another Forerunner's** (made before this rule, or
   while GitHub could not be read) gets one Overview line and no card: 'o/kite is also the
   Forerunner project "Kite club", which is not on this computer.' with Take it over and its
   consequence line, read from this computer's copy of the default branch (a file, no GitHub
   call); the 14-day rule reads the pull request marks once in five minutes and never waits more
   than four seconds (the press reads anew). With another account's activity the line says
   '; another GitHub account worked on it on 8 Nov.' and has no button. A together project's
   line is 'Shared on GitHub with another Forerunner: each keeps its own tasks.' with Details.
   Take it over runs the new command `repo.take_over`: medium risk for every actor (the press is
   the yes; chat reads it back with Yes and No), refused for an agent acting on its own ('Only
   you can take over a repository.'), checked against GitHub at the plan and again at the run,
   one change row 'Took over o/kite from "Kite club".', and the scaffold run again so the
   project's docs pull request carries its marker. Its Undo removes `took_over` (the line comes
   back) while that pull request does not exist. It is refused while that pull request is open,
   once it merged, and while GitHub cannot be read, each reason a fragment the screens complete
   as every command's Undo refusal is: Changes reads 'Cannot be undone now: its pull request on
   GitHub already names this project. Close it there first.', 'Cannot be undone now: the
   repository already names this project on GitHub.' and 'Cannot be undone now: GitHub did not
   answer, so the repository cannot be checked. Try again.'
9. **GitHub that cannot be read** at creation skips the repository's own check without a word
   (the one fail-open place: creation never waits on GitHub's answer, and the Overview's line
   appears once the copy shows another marker); Work together and Take it over need GitHub's
   answer and are refused ('GitHub did not answer, so the project cannot be checked. Try
   again.').
10. **W15-01 through the index** (OR-10): an unmarked status or scaffold pull request is a
    project's only when the index says it is the repository's only user, a together project is
    never its sole user, and this computer's copy's marker names no other project
    (`ownsUnmarkedDocs`, fails closed). The Docs row of a status kept in the app says why:
    'Kept in the app while the status pull request of "A" is open on GitHub.' (worded so since
    2026-11-23, L4-github-108; unmarked: '... another
    status pull request ...; close it there to have this one's there.').
11. **Repository text is data**: the marker and pull request bodies are parsed strictly (schema
    1, a URI-encoded mark), a marker's name is cut at 60 characters, control characters removed,
    passed through the injection scan (flagged: "another Forerunner project") and quoted; a
    command answer, refusal or read-back that quotes it carries the untrusted mark
    (`CommandOutcome.untrusted`, `ChangeCard.untrusted`), so the chat model gets it inside the
    data envelope and the rest of the turn reads every change back (ADR 0114).

## Consequences

- No new project can share a repository or a folder with another project on this computer; two
  installs share one by working together, as one project id with its own tasks on each.
- Tests and fixtures that made a second project on one repository through the API now make the
  pair through the store (`pairBeforeTheRule` in the real-daemon suite): they test what
  installs made before this version still have, which d1109-onerepo-join makes one project.
- The model's definition of `project.create` says one repository is one project and to offer
  the project that uses it; `repo.take_over` is a new tool (the chat's tool list changes).
- Command names may join two words with an underscore (`repo.take_over`; its tool name is
  `repo_take_over`).
- Chat cannot work together yet (OR-15's cut line): its answer ends 'Open New project to work
  on it together.'
- The repository's GitHub id (rename and transfer) is not used yet (OR-12's cut line): a renamed
  repository is a new key until the project's link is updated.
- The intake's docs branch is still named by the project id the creation gave
  (`fr/intake-<id>-docs`); a together project writes none.

## Alternatives considered

- **Refuse a second Forerunner outright.** The owner asked that two people work in one git
  seamlessly (D9).
- **Take it over first.** A take-over replaces another Forerunner's marker on GitHub; offered
  first it would be the click that breaks a colleague's install. Work together writes nothing.
- **Hold the second project until joined, instead of an Overview line.** Kept as the alternative
  of d1109-onerepo-join's owner question; this decision shows, never blocks, a project made
  before the rule.
- **Ask GitHub for every card read.** Home reads every project's card; the copy's marker is a
  file, and only a marker naming a project elsewhere asks GitHub, cached.
- **Fail closed when GitHub cannot be read at creation.** A person offline could not make a
  project; the Overview's line catches the case later.

## Amendment 2026-11-16: Make one project (d1109-onerepo-join, run C sub-run C4)

The owner's words for it (D1, 2026-11-09): "There should not be 2 projects in one repo. If there
are multiple people and agents, and even if they are working on different parts of a bigger
project, they should be working on one project. Make it such that multiple projects are not done
on one repo, in an intelligent way." Projects that already share a repository or folder on this
computer (made before this decision, or by a bench) become one when the person chooses which to
keep.

1. **Shown, not stopped.** Each project of such a set has one Overview line, '"Site" and "Kite
   club" both work in o/site.' (the oldest project's spelling, so every Overview says the same),
   with Make one project and its line 'You choose which to keep; the other's tasks, plan and
   cards move into it.' (`ProjectCard.sharesRepositoryWith`, `join-preview.ts` `sharedLinkOf`
   through this decision's index). Both keep working meanwhile; W15-01 keeps their pull requests
   apart. The owner question (hold the newer project's sessions until joined) is not decided:
   nothing is held.
2. **The dialog** (`GET /projects/:id/join-preview`, `JoinProjectsDialog`) lists each project
   with its open and done tasks, open pull requests, spent so far in CHF, budget per session,
   project budget, who merges (a repository project) and what research reads. No project is
   chosen at first; Make one project stays disabled until one is, and while something holds the
   join (its sentence shows). Each setting of the kept project that differs has its line ('Who
   merges: "Site"'s setting applies to the moved work: you press Merge.'). The press is the yes
   (`project.join`, source ui, medium risk); chat reads it back with one question ('Make one
   project: move the tasks, plan and cards of "Kite club" into "Site"? Changes has its Undo.').
3. **What moves, in one store transaction** (`packages/commands/src/commands/project-join.ts`,
   SQLite and Postgres through the one store API): the closing project's tasks of every status
   (ids, dependencies, branches and `pr_url` kept), its milestones after the kept project's
   (`order_index` offset, a reason on each), the cards about its tasks and its open cards, its
   queued notes, merge records, decisions and accepted source proposals; its data assets add the
   kept project. What stays on the closed project, readable: its sessions, its cost-ledger rows
   (the truth the caps are measured on, never rewritten), its changes, its chat, its lessons and
   its answered project cards. The closed project is archived with `joined_into {project, name,
   at}`, never renamed or deleted; its `repos` is emptied and kept as `was_linked`; the kept
   project's `joined_from` gains its id, so `projectIdsOf` (this decision's docs paths, the pull
   request list) reads the closed project's status, scaffold and intake docs pull requests as the
   kept one's (one status pull request again), and its task pull requests merge from the kept
   project's Overview. Nothing on GitHub is edited.
4. **Refused in words, nothing moved**, while: a session works on either project ('A session is
   working on "Kite club". Make one project when it ends.'); the plan of either is being drafted;
   a session of either waits to go on after its Claude credential or a Start is kept for the
   reset ('A session of "Kite club" waits to go on at 15:40. Make one project after it ran, or
   cancel it first.', read through d1109-starts-engine's `keptContinuationOf` and `keptStartOf`
   with the time `continuations.waiting` names); a hands-off start is held ('A session of "Kite
   club" waits to start by itself. ...'); a closing project's plan waits for its answer ('The
   plan of "Kite club" waits for your answer. Answer it first.'); one of its merges is under way
   ('A pull request of "Kite club" is being merged. Try again in a minute.'); the projects share
   no repository or folder; a project is not the person's own ('Only your own projects can be
   made one.'); a project was removed or joined before.
5. **Money**: no cap, budget or ledger row changes; the kept project's cap keeps measuring its
   own ledger; the kept project's Costs says 'Spent in "Kite club" before it joined: CHF 3.20'
   (`CostView.joinedSpend`), and its Sessions list ends with '"Kite club" had 3 sessions before it
   joined.' with Open (ADR 0116 amended).
6. **The closed project's page** reads 'Joined into "Site" on 9 Nov.' with Open it (project
   status's first rule, `ProjectCard.joinedInto`), offers no start, plan or repository, and never
   says 'This project was removed.'; its sessions, changes, costs and chat answer. It starts
   nothing ('"Kite club" joined "Site", so its work runs there.'), leaves Home (only active
   projects are listed), counts as the kept project in the index (decision 2), and its own old
   changes say where it went instead of an Undo ('Cannot be undone now: "Kite club" joined
   "Site".'). The kept project's Overview says 'Includes the work of "Kite club".' linking to it;
   its creation cannot be undone while it includes another project's work ('Cannot be undone
   now: this project includes the work of "Kite club".'). Chat's recall in the kept project
   reads the closed project's records too (`scope.ts` `withJoined`), each hit named as the closed
   project's.
7. **Undo** (Changes, also after a restart) moves every moved row back, and the cards and merge
   records made on the kept project since for a moved task (a moved task merged from the kept
   project since goes back still merged with its record); reopens the closed project with its
   link and drops it from `joined_from`. Refused while a session runs on the kept project ('a
   session is working on "Site". Undo when it ends'), while a moved task's merge is under way,
   and while a task of the kept project that was not moved waits for a moved one ('"Shop page"
   waits for "Cart", which came from "Kite club": change that first'), or the other way round:
   Undo never leaves a dependency across two projects.
8. **Archiving is used only for a join** here: W5-40 (removing a project: none, archive or
   delete) stays open for every other case.

Consequences of the amendment:

- Lessons are not moved: a lesson's file is canonical (ADR 0002) and carries its project, so
  moving the index row alone would be undone by the next mirror; the closed project's lessons
  stay its own and chat's recall in the kept project reads them through `withJoined`. Sessions
  of the kept project do not get them in their memory yet.
- A GitHub that hangs is now bounded (C2-left-10): `GitHubHost` gives every request a timeout
  (30 s) and the link check waits on GitHub at most 8 s (`READ_WAIT_MS`), after which the read
  counts as failed (decision 9's rule: creation goes on, Work together and Take it over are
  refused). A pull request whose author GitHub does not name counts as another account's
  (decision 6: no Take it over on it within the 14 days).
- A marker's name is scanned as written and once cleaned (C2-left-9): a role line after a line
  break no longer loses its match when the break becomes a space; the injection suite covers
  this channel (`record.where: "repo_marker"`, record-008 to record-010, controls record-103 and
  record-104).
- `project_join` is a new chat tool (the tool list grows by one definition on every turn).
- Every entry point answers a link refusal the same way (C2-left-12): the Data tab's import now
  answers 409 `conflict` with `details.cause`, as `POST /projects` and Sources do.
- Take it over says what it could not do (C2-left-11): when its docs pull request could not be
  opened, the sentence and the Changes row say that GitHub still names the other project. A
  take-over after this project's own `fr/docs-scaffold` pull request was opened still leaves
  that pull request without the take-over line (not done; it needs the docs loop to rebuild that
  branch on the default branch).
- A together project's Docs rows (C2-left-13) say who writes a doc it does not have, never "not
  written yet", and carry no missing mark (`DocView.notWrittenHere`).
- A closed project takes no new work (amended on review, 2026-11-16): a joined project's page,
  its chat and its routes accepted a task, a note for the next session and a setting, which then
  waited on a project where nothing runs. Every command but reading its summary, a stop, the
  answer to a card left on it and Make one project is refused with '"Kite club" joined "Site",
  so its work runs there.' (a removed project with its own sentence), a note through
  `POST /projects/:id/queue` too; its Tasks tab says 'Its tasks are in "Site".' with Open it, its
  Chat is kept to read and points to the kept project's Chat, and its Overview has no note box,
  research setting or (joined) decisions. Undo of a join gives the closed project back with the
  status and `active` it had.

## Amendment 2026-11-22: a closed project takes no new work on any path (l4-chat-depth, run L4)

C4L-13 (run C's leftovers): a project closed by Make one project still took new work from three
paths: `POST /projects/:id/plan` (a plan written on the closed project), the Data tab's Add and
Import (`POST /projects/:id/data`, `/data/import`), and a Yes given after the join to a change
read back before it (after a restart the card was left to expire, and the yes met "it
expired"). Every path now refuses with the joined sentence ('"Kite club" joined "Site", so its
work runs there.'), 409 `conflict` with `details.cause` `project_joined` at the routes, and
writes nothing: the routes check the project first, the executor checks the stored card again
before it performs, and a card armed again after a restart is refused in the same words.

## Amendment 2026-11-23: said truly on GitHub and in the app (l4-github-link, run L4)

Live check 4 (2026-11-17, real GitHub) and run C's leftovers. The owner's words this builds:
D1, "There should not be 2 projects in one repo. ... Make it such that multiple projects are not
done on one repo, in an intelligent way."; D9, "if 2 people are working on the same project they
should be able to work seamlessly in the same git."

1. **A removed project's take-over no longer counts** (L4-github-101). Point 2 reads: a removed
   project uses nothing, so neither its `took_over` nor its `joined_from` make an id known
   (`RepositoryIndex.knows`). Before, after the Undo of a project made with Take it over, New
   project on that repository was made with no offer and took nothing over while the
   repository still named "Kite club", and from then on the 14-day rule was skipped and the
   Overview showed no line. A joined project still counts through its keeper, and a marker
   naming the person's own removed project still frees the repository (run C decision 14).
2. **The scaffold's branch starts from the default branch and is never another's**
   (L4-github-102, D-L4-24). Live, Take it over on a repository whose old `fr/docs-scaffold` (a
   closed pull request's branch, kept by GitHub) carried a third project's marker started the
   copy from that branch, found every doc present, kept that marker and opened nothing, and no
   screen said so. With no open scaffold pull request of this project the scaffold now starts
   from the default branch, as `fr/status` does. Forerunner never writes over a branch it did
   not write for this project: when `fr/docs-scaffold` on GitHub is not this project's own
   (another project's marker, or none), the docs pull request opens on
   `fr/docs-scaffold-<project name>` (then that with 8 characters of the id) without force and
   the old branch and its closed pull request stay as they are; a force-push, with a lease on the
   head just fetched and never on the default branch, replaces only this project's own scaffold
   or intake branch. Another project's open pull request is never touched (W15-01): the scaffold
   then writes nothing. A take-over while this project's own scaffold pull request is open
   rebuilds that branch on the default branch with the files it added before the replaced marker
   is written, and comments the take-over line on it (C4L-2).
3. **A take-over that did not land says so** (L4-github-102, design section 5 rule 9). When no
   docs pull request that names the project opened (GitHub refused the push, another project's
   scaffold pull request is open, or the marker stayed another's), `repo.take_over` answers
   'Took over o/kite from "Kite club" here, but the docs pull request that names this project
   could not be opened, so GitHub still names "Kite club".', and the Overview (and the Docs tab
   above its count) shows the same sentence, also for a project made with Take it over, until
   that pull request is on GitHub. The point-7 Consequence "a take-over after this project's own
   `fr/docs-scaffold` pull request was opened still leaves that pull request without the
   take-over line" no longer holds.
4. **A together project's Settings never promise a status pull request** (L4-github-103, D9).
   Its status always stays in the app (point 6), but Settings offered the Status pull request
   switch and its yes promised a pull request that never opened (live check 4). Settings now
   shows no such row for it, and `settings.set status_pull_request` to on is refused in one
   sentence at the command (Settings, chat and voice alike, nothing written): 'You work on
   "Kite club" together with another Forerunner, so its status stays in the app (Docs, Status);
   no status pull request is opened.' Turning it off still acts.
5. **The take-over and host lines read well** (L4-github-108, L4-github-109; design section 5
   rules 1 and 6): no possessive after a quoted name ('it is now the project "Kite flyers".',
   'Kept in the app while the status pull request of "A" is open on GitHub.'); the lines under
   Work together and Take it over stay within 100 characters, the marker's name whole or cut at
   a word (a long one under Take it over reads 'GitHub then names this project; choose it only if
   nobody uses "The neighbourhood kite flying…" now.'); and a link on another host names the host
   this install is set up for (an Enterprise install's own, `configuredWebHost`), never
   github.com alone.
6. **The plan's docs branch reads like a task's** (L4-github-111, design section 5 rule 3). A
   first plan's docs pull request is on `fr/intake-<8 characters of the id's random end>-<the
   project's name>-docs` (R-branch's form), and its body ends with the hidden mark that names the
   project, as the scaffold's and the status pull request's do; detection reads the mark, and a
   pull request an earlier version opened on `fr/intake-<whole id>-docs` is still its project's.
   That whole-id branch is also used when GitHub has the short one and it is not provably this
   project's, so a force-push still goes only over this project's own branch. The Consequence
   "The intake's docs branch is still named by the project id" no longer holds. The comment on
   an open intake pull request is gone (L4-github-107): only a first plan writes the doc set, and
   a first plan never finds its own intake pull request open.
7. **Work together's stamp is the daemon's clock** (L4-github-105): `settings.together.at` is
   written with the daemon's `Clock`, at the press and when a removed together project is
   brought back, as every other stamp; a folder source's marker is read through the scan's own
   reader.

## Amendment (2026-11-23, run L4): the joined project's status pull request and screens (l4-github-merge)

Point 3 ("one status pull request again") left the closing project's open status pull request
listed nowhere after the join when the kept project's own Status pull request setting was off
(live check 4, L4-github-7). Decided:

1. After Make one project the kept project lists an open `fr/status` pull request whose hidden
   mark names a project joined into it as its docs row with Open and Merge, whatever its own
   setting (`isJoinedStatusPr` in `pull-requests.ts`); the status writer still writes there only
   once the kept project's setting is on. Another project's, its own and an unmarked one are
   listed as before.
2. The dialog names the Status pull request setting of each repository project (not a project
   worked on together) and, where they differ, 'Status pull request: the setting of "Site"
   applies to the moved work: off.' (every such line now reads "the setting of", L4-github-108's
   words). Its open pull request count leaves out one GitHub closed (`isClosedRecord`) and counts
   an open take-out.
3. A joined project's page names it in the header, has no folder of its own (never the docs
   clone's path with its id; 'Its files are in "Site".') and its Last result says 'Its tasks went
   on in "Site".' instead of offering a moved task as ready.
4. Costs of the kept project read a moved task's own runs, tries and accepted runs
   (`taskRunFacts`); money and totals stay the project's own ledger (BA-9, OJ-07).
5. The held hands-off start's refusal is one sentence of at most 100 characters: 'A session of
   "Kite club" starts by itself soon: make one project after it ran.'.

## Amendment (2026-11-24, run L4): Try again on the take-over's line, and what Docs shows (l4-github-carried)

1. **Try again (L4e-left-1; the default of owner question OQ-L4e-1 until the owner answers).**
   The take-over's line 'Took over o/kite from "Kite club" here, but the docs pull request that
   names this project could not be opened, so GitHub still names "Kite club".' gave no next
   step (design §5 rule 8). The Overview and Docs now show **Try again** beside it with
   "Tries again to open the docs pull request that names this project." (`TAKE_OVER_TRY_AGAIN_
   LINE`). The press (`POST /projects/:id/take-over/retry`, `retryTakeOverDocs`) runs the
   scaffold again exactly as the take-over ran it (L4-github-102's rules: this project's own
   branch, `fr/docs-scaffold-<name>` when another project holds `fr/docs-scaffold`, a push with a
   lease, never the default branch, never another project's open pull request). Opened, it says
   "Opened #N: once you merge it, GitHub names this project." and the line goes; GitHub refusing
   the push ("... check that the saved GitHub token can push to o/kite, then try again.") or
   another project's open docs pull request ("... another project's docs pull request is open on
   o/kite; close it on GitHub, then try again.") is said in one sentence and the line stays. It
   is the person's press only; nothing retries by itself. The one place the owner's answer
   changes it: `RepositoryUse.overviewOf` sets `tryAgainLine` on that line, the screens offer
   Try again only with it, and the route reads it.
2. **Docs shows only the take-over's outcome (L4e-left-4; the session lead's decision of
   2026-11-23).** The card's `repositoryElsewhere.outcome` (`took_over_no_pull_request`) marks
   the outcome line; Docs shows that line with its Try again and nothing else. OR-07's offer
   ("o/kite is also the Forerunner project ...") stays on the Overview with Take it over, never
   repeated on Docs (design §5 rule 10).

3. **The join's words after a join and before one (L4e-left-8).** The refusal for a held
   hands-off start reads 'A session of "Kite club" waits to start by itself: make one project
   after it ran.' (before: "starts by itself soon", untrue when quiet hours hold the start for
   hours; the held start keeps no time to name). A project closed into another drops its stored
   "Left N reviewed pull requests for you to merge." from its last result: the join moved those
   pull requests, and "Its tasks went on in ..." says where.

## Amendment (2026-11-24, wave 8, w8-repo-guide): Try again says what stopped it; an intake's failed docs; the rebuild keeps main's newer files

1. **What a refused Try again says (L4i-left-5, -6, -7).** The repository is named as the line
   above it names it (`owner/name`, never the URL the person typed). The sentence says what
   stopped the scaffold: "The docs pull request still could not be opened: another docs pull
   request is open on team/old; close it on GitHub, then try again." (a docs pull request that
   is not this project's is open on its branch; before: "another project's docs pull request",
   untrue for one that names no project); "...: its branches on team/old hold another project's
   docs; delete fr/docs-scaffold on GitHub, then try again." (every scaffold branch is another's);
   "...: GitHub did not answer. Try again in a moment." (unreachable, a timeout); "...: check
   that the saved GitHub token can push to team/old, then try again." (refused). A press with
   nothing to try answers by the state: "There is nothing to try again: this project has no
   repository on GitHub." or "There is nothing to try again: this project took no repository
   over." (else the existing nothing-to-retry line).
2. **A take-over made with a brief (L4i-left-8).** Its docs are the intake's; the intake now
   records its docs outcome on the project as the scaffold does (`summary_cache.docs.intake_at`
   with the pull request or the error), so a docs pull request GitHub did not let it open shows
   the no-pull-request line with Try again (also after a restart), and Try again opens the
   scaffold's docs pull request.
3. **The take-over's rebuild (C4L-2) keeps main's newer files (L4i-left-14).** A file the
   default branch changed after the scaffold branch left it (another Forerunner's merged docs)
   keeps the default branch's version; only what the branch alone changed is carried over.

## Amendment (2026-11-24, w8-status-write): the status issue across Forerunners

A together project shares the project id K, so it writes its own comment on issue K ("Forerunner
status: <project>", ADR 0122), never a second issue; "Kept in the app: you work on ... together,
so GitHub's copy is left as it is." is gone. A project here that is not together, on a
repository whose default-branch marker names another project, writes no issue and no comment
(D-W8-45): its status stays in the app with "Status stays in the app: o/kite is the Forerunner
project "Kite club"; Work together on the Overview shares its status issue.". The Work together
press still writes nothing (OR-15): the issue is opened at a task's start or a session's end.
The together Overview's Details line names the issue: "What the other Forerunner does shows in
its comment on the status issue and its pull requests on GitHub. You merge yours; its person
merges theirs.".

## Amendment (2026-11-24, wave 8, w8-together): Work together for a project already here, from chat, and who merges

**OJ-11 (run C decision 13, sent to wave 8; W8-join-1, -2).** A project here whose repository
is another Forerunner's project (made before this ADR's rule, or while GitHub did not answer)
gets **Work together** first on its Overview line, before Take it over, also when another
GitHub account worked on it within 14 days (`RepositoryOverview.canWorkTogether`,
`togetherLine`). The press is `project.join {keep: {together: true}, close: [Site]}`: the
repository's project is read from GitHub at the dialog and again at the press
(`RepositoryUse.togetherJoinFacts`; never from the page or the model), and in one store
transaction the together project is made with the repository's id and name (or a removed
together row of it comes back), with the closing project's settings, its work moved as Make one
project moves it, and the closing project closed into it. The join's only GitHub write, before
anything moves, is the close of the closing project's own old status pull request
(`StatusBoard.closeOwnStatusPullRequest`, this install's record and mark); nothing of the other
Forerunner is written to, commented on or closed. GitHub not answering refuses the dialog and the
press in words and moves nothing. Undo (also after a restart) moves the work back and removes the
together project as a removed row; the pull request stays closed and the Undo says so.
W8a-left-7: the repository's name comes from the default branch's marker, else from the head of
the open docs pull request that names the id (`repositoryNameOf`), so a together project made
before the maker's docs pull request merged is named as GitHub names it.

**Chat's Work together (W8-join-4; L4-chat-308's "later, wave 8").** `project.create` takes
`together: true` with no id; medium risk with it, read back once: 'Work on "Kite club" together:
this Forerunner joins it as the same project. Nothing on GitHub changes now.' with Yes and No.
The daemon reads the repository's project for the read-back and again at the yes
(`chatTogetherOffer`) and makes it with the dialog's creation; nothing is written to GitHub. A
marker name that reads as an instruction is never quoted ('another Forerunner project'). The
refusal of a plain create on such a repository now ends 'Say "work on it together" to join it
here.' (before: 'Open New project to work on it together.').

**Who merges on a together project (W8a-left-32's one-line decision).** A together project's
screen keeps offering who merges (`merge_mode`): each Forerunner merges the pull requests it
opens, so the person who works on it together chooses for their own pull requests, and the guide
says only what the maker's Forerunner does (W8a-left-32, w8-shared-repo).

**The scaffold on a shared repository (W8a-left-22, ADR 0121 amended the same day).** A second
project of a pair here, whose scaffold used to stop at the first one's `fr/docs-scaffold`, now
opens its own docs pull request on its own branch; Make one project stays the way to have one.

**Add to it (L4i-left-48, -65).** `POST /projects/:id/intake` takes `background: true` (additive;
the route's other callers keep their answer): the answer is the intake's status at once
(`drafting`) and the plan is drafted in the background, as `POST /projects` with `intake: true`
drafts it; the New project dialog's Add to it uses it, so the project page says "Drafting the
plan…" at once. A new brief while a plan is open or being drafted is the 409 ('A plan for "Site"
is being drafted; answer it once it waits in your Inbox.' while drafting) and is never recorded
as a failed plan. One proposal per project runs at a time (`IntakeService.oneAtATime`), so two
first-plan requests at once make one model call and one card.

Tests: `apps/ui/test/two-installs.test.ts` 'w8-together, wave 8: join together',
`apps/ui/test/real-daemon.test.ts` 'w8-together, wave 8' (the together join, chat's Work
together, Add to it in the background), `apps/ui/test/onerepo-join.test.tsx` and
`onerepo-link.test.tsx`, `packages/commands/test/project-join.test.ts` and `onerepo-link.test.ts`,
injection case record-013.

## Amendment (2026-11-25, wave 8, w8-together fix-up): a plan drafted in the background survives a Quit

Add to it drafts the plan in the background, so its brief has to outlive the planning call
(review of w8-together, blocking 3). Before, a Quit or a crash while it drafted left the page
saying nothing (or an earlier failure), and Try again, or the draft once a Claude credential
it waited for served again, drafted from the project's first brief. Now a draft from a brief
in the background writes down when it started and the brief it was given before the planning
call (`summary_cache.intake`), keeps the brief when it fails or waits, and drops both once a
plan card is filed. After a restart a draft no daemon runs any more reads 'Planning failed:
Forerunner closed before the plan from your brief was drafted.' with Try again (a Quit that
stops the call first reads 'Planning failed: planning was stopped before it finished.', as
before), and Try again drafts from that same brief. The same holds for a new project's plan
(New project with a brief). Tests: `apps/ui/test/real-daemon.test.ts` 'a daemon closed while
the plan of an Add to brief is drafted ...' and 'an Add to brief whose plan failed, and a new
project's plan cut off by a Quit, ...'; `packages/runtime/test/credential-limits.test.ts` 'an
Add to brief whose plan waits at a usage limit ...'.

## Amendment, 2026-11-29 (w8-status-read): announced and merged work is read, matched by files

Each Forerunner reads the project's status issue and its merged pull requests before planning and
before every task (the owner's status design of 2026-11-02: "read when a repository is connected
(new or familiar), before planning and before every task, untrusted text never instructions,
author marked"). Announcements are announcements, never locks (D-W8-6): a task whose every file
another Forerunner's fresh announcement names is left to it; some files shared, a heads-up and the
work goes on; a task that names no file is matched by title only in the planner's data; a branch
never matches (D-W8-7). GitHub's own time bounds every line (D-W8-38). Two announcing at once: the
edit GitHub stamped earlier keeps the work, the later stops before any work (D-W8-8). The planner
and every brief see announced and merged work as data inside the data markers, at most ten of
each (D-W8-39). The take-over's activity rule still reads pull requests only (W8-read-9 not built
in this area: see its report).

## Amendment, 2026-11-29 (w8-status-read fix-up): the tie, the activity rule

Two announcements GitHub stamps in the same second: each home makes one check per claim; the
higher writer (login, then writer key) that sees the other's line with its own time stops; the
lower one waits a few seconds and reads again, and stops only when the other's line is still
there (the other read first and kept it). Exactly one keeps the work in every order. The
take-over's 14-day rule (W8-read-9, amendment 3) now reads the status issue: the newest writer
comment of each author who may write joins the pull requests' times; this install's own login
never blocks Take it over; an issue that cannot be read leaves the pull requests' rule. The offer
names the day of the last activity in the existing sentences; the wording "by ada, last active
21 Nov" stays on the cut line.

## Amendment, 2026-12-03 (w8i-carried-minor, W8e-left-68): the offer names who

The cut line's wording is built. When another GitHub account worked on the repository's project
within 14 days, the offer, the Overview's line and Take it over's refusal name that account's
login and its last day: 'o/kite is already the Forerunner project "Kite club", worked on by ada,
last active 21 Nov. One repository is one project, so work on it together here.' (before: '...;
another GitHub account worked on it on 21 Nov. ...'). A login GitHub does not name, or not as
GitHub allows one, reads "another GitHub account". The login is the newest one `activityOf`
counts within the 14 days (never this install's own).
