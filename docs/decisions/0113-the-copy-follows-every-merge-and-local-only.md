# 0113 — This computer's copy of a repository follows every merge, under one lock per copy, and a "Local only" folder never leaves this computer

Date: 2026-11-03
Status: accepted (the owner's decisions of 2026-11-02 on merging: "local_copy", "local_only_folder"
and "own_folder: No"); amended by 'merged-actions' (2026-11-08): the preview of a pull request,
which takes the copy's lock, Take this work out, and Autopilot asks

## Context

A repository project's files on this computer are Forerunner's clones: the copy under
`<worktrees>/docs/<project>` (the docs clone, which the Files tab, Open folder and the chat's docs
search read) and each task's worktree `<worktrees>/<task>`. Read in the code at `c5910a9`:

- The copy was brought to the default branch only as a side effect of the session's status write
  (`loop/docs.ts` `writeSessionStatus` → `refreshCopy`). A pull request merged on GitHub, or one
  merged between sessions, was missing from Files, Open folder and the chat until the next
  session ended (bench, 2026-11-03: a docs pull request merged on the fake host, two watcher
  polls later Files still listed README.md only). A project made from a brief had no copy at all
  until then: its Docs tab read README.md as "not written yet" while its plan waited (W6-25).
- The copy is also the clone the docs writes switch to their pull request branches. A refresh
  started by the watcher, by a merge or by a preview would have run git in the same clone while a
  docs write had it on another branch.
- There was no place for the person's own files: anything put in the copy is reset by a
  refresh's checkout or, in a worktree, committed and pushed with the task's work (`commitAll`
  stages with `git add -A`; `.gitignore` covered caches only). The Docker sandbox mounts only the
  task's worktree. Forerunner's own try folder (`.forerunner-try/`) was not kept out of git either
  (W6-26): a daemon that died during a review left it for the next commit.
- A folder copied into each run has its own risks: the copy back could overwrite what the person
  changed during the run, a crash leaves it half copied, an agent can plant a link (or a Windows
  junction) that a copy back would follow, `.git/info/exclude` stops `git add -A` but not
  `git add -f` or an agent's own commit, and the review's file list and the project's checks
  would read it as evidence.

## Decision

1. **The copy follows every merge.** `ProjectDocs.refreshCopy(project, { head? })` clones a
   missing copy, fetches, puts it on the default branch as the host has it and records when
   (`.git/forerunner-copy.json`). It runs after every merge the app makes or hears of
   (`ReviewedPrMerge.onMerged`: a session's, a retry's, Merge in the app, a merge the watcher saw
   on GitHub; and at the end of each Merge pressed in the app, so a docs pull request merged on
   the click, which has no task and no `onMerged`, shows at once too: wired when merge-in-app and
   merged-copy were merged together), at the git host watcher's read of the default branch's head each poll (a merge by
   anyone, a docs pull request merged on GitHub's website; a copy already at that head is not
   fetched again), when a repository is linked, while the plan from a brief is drafted (part of
   the draft's job, so the copy is there while the plan waits; added by the review of
   merged-copy, which found it came only at the watcher's first poll, up to a minute later),
   after the intake wrote its docs to the repository, and at a session's end as before. A refresh that moved the copy tells the
   project's screens, and the Files tab reads it again. Nothing is pushed.
2. **One lock per copy.** `ProjectDocs.withCopy`: the refresh, the scaffold, the status pull
   request's write, the fetch of the Docs tab's waiting docs and 'merged-actions''s preview run
   one at a time in the clone; a refresh waits for a docs write and the copy ends on the default
   branch.
3. **The Files tab says when.** `GET /projects/:id/files` carries `copy.updatedAt`; the tab reads
   "This computer's copy of <repo>. As merged on GitHub, updated 14:05." A checkout that could not
   run (a file the person changed in the copy that the merge changed too) keeps the time of the
   last real update.
4. **Local only.** One folder per repository project, `Local only`, in the project's copy, kept
   out of git through `.git/info/exclude` (whatever `.gitignore` holds), listed in the Files tab
   with one line, "Never uploaded. Agents can read and change it.", and its own Open folder. A
   repository whose default branch already tracks a path under `Local only/` gets no such folder;
   the tab says "No Local only folder here: this repository already has a folder of that name."
   A repository that **starts** tracking such a folder after the copy made one (a collaborator
   commits `Local only/notes.txt` on GitHub) never takes a file of the person's (amended by the
   review of merged-copy, 2026-11-08; bench W8 found the refresh's `checkout -B` replacing the
   person's notes.txt without a word, because git replaces ignored files by default). Before
   every checkout in the copy, each file or folder of the person's that the incoming branch would
   replace is renamed "<name> (yours)<ext>" (`keepLocalOnlyFromCheckout`), and the checkout runs
   with `--no-overwrite-ignore`, so any other ignored file in the way stops it instead (the copy
   then keeps the time of its last real update). A kept file the repository's matches byte for
   byte is dropped. The person's files left in the folder stay out of git (the copy's exclude keeps
   its line) and no run gets them; the tab says "No Local only folder here any more: this
   repository now has a folder of that name. Your files in it stay on this computer; the one
   named like the repository's is now "notes (yours).txt"." A task branch that already tracks a
   folder named Local only (before the copy's next refresh) gets no copy in either, so its pull
   request never replaces or deletes the repository's files.
5. **Each run gets it and gives it back** (`local-only.ts`, the PR executor around the inner
   run). Copied in: regular files only; a link or a junction is skipped with a log line; a path
   whose real location is outside the folder is refused. A marker in the worktree's `.git`
   records the copy in before the run (each file's hash). Copied back after the run, whatever it
   returned: only the files the run changed or added; a file the run deleted stays in the
   person's folder (nothing is lost); nothing is written through a link in the person's folder; a
   file the person changed since the copy in keeps the person's version and the agent's is kept
   beside it as `<name> (from <task title>)<ext>`, with one sentence first in the task's result
   ("You changed "notes.txt" in Local only during this run, so your version stays and the agent's
   is beside it as "notes (from Write the page).txt"."), never in the pull request or the commit.
   The worktree's copy is removed, so the review never reads it. A crash between the copy in and
   the copy back is recovered at the task's next run and at the daemon's start, by the same
   rules. It reaches the Docker sandbox because it is inside the worktree.
6. **Never uploaded, checked in code.** The worktree excludes `Local only/` and `.forerunner-try/`
   too (only the try's when the repository tracks a folder named Local only; a workspace project
   excludes the try's), and before every push of a task branch (the PR executor's, a rebuild's,
   the merge step's, 'budget-resume''s work-in-progress push) `GitOps.push` with `neverPush`
   refuses a branch whose tip or whose commits not yet on the host touch a path under those
   folders, with one sentence ("Forerunner did not upload the branch ...: it holds "Local
   only/notes.txt", files of Local only, which never leave this computer. Press Try again to redo
   the work without them."), because a forced add or an agent's own commit gets past an exclude.
   A repository's first push from a workspace leaves the try folder out.
7. **Not evidence.** The critic's file list (`projectFileList`), the untested-files note, the
   pages a change asks to be tried and the task's changed files leave Local only out; the
   critic's diff never has it (excluded, and gone from the worktree by the review).
8. **The brief says what it is.** A repository task's brief: "A folder named "Local only" in the
   project's folder, when there is one, holds the person's own files on this computer and is
   never uploaded: read or change them when the task needs it, and put their content into your
   work only when the task asks for it."
9. **No link to the person's own working folder** (the owner's "own_folder: No"): the copy stays
   under Forerunner's data folder.

## Consequences

- Files, Open folder and the chat's docs search show what is merged within one watcher poll of a
  merge on GitHub, at once after a merge in the app, and a project made from a brief has its copy
  while its plan waits.
- A person's file in Local only is never pushed, never shown to the critic as the work, and
  never lost: a clash keeps both versions.
- "Never uploaded" means never to the git host: what an agent reads from Local only goes to the
  model like the rest of the work. The user guide says so and asks the person to keep passwords
  and keys out of it (it said "keys you would never commit" until the merged-copy resume of
  2026-11-08).
- A refresh can wait behind a docs write (a fetch and a push); the watcher's poll waits with it.
- Open question for the owner (U-037): when the person changed a Local only file while a run used
  it, (a) the person's file wins and the agent's is kept beside it (built), (b) the agent's wins
  and the person's is kept beside it, or (c) the folder is read-only for the person while a run
  uses it.
- Known limits: the brief's line is given to every repository task, also for a repository that
  already tracks a folder named Local only (rare). A file the person put elsewhere in the copy
  (not in Local only) that the repository's `.gitignore` leaves out and that a merge then adds
  stops the copy's checkout rather than being replaced: the copy keeps its old time until the
  person moves the file, and the refresh logs it (the same as a tracked file the person changed
  that the merge changes too). The Files tab does not say why the time stopped moving (it does
  since the leftovers7-merge2 amendment at the end). (Until the
  review of merged-copy this said a repository that starts tracking a folder named Local only
  "keeps the person's folder until its checkout conflicts": it did not, git replaced the
  person's ignored files without a conflict. Decision 4 now keeps them.)

## Amendment: a pull request's preview, taking merged work out, and Autopilot asks ('merged-actions', 2026-11-08)

The owner's decisions of 2026-11-02, recorded here as decided: "pr_preview: 'Open this version'
on a waiting PR: its files on the PC to try before merging", "merging: ... 'Take this work out'
(revert PR naming later tasks that built on it)" and "autopilot_repo: Autopilot asks before
creating a repository (no silent creation)". Before, a waiting pull request could be looked at
only on GitHub; Done was final, Undo could not reach a merge, and nothing reverted a merged pull
request (a pull request the person merged on GitHub by squash or rebase has a merge commit with
one parent, or several copied commits, so `git revert -m 1` on the recorded commit would fail or
undo only part of it); and at Autopilot the agent created a repository with no card, from a
session's plan and from the chat.

1. **Open this version.** `POST /projects/:id/pull-requests/:number/preview` takes a pull request
   the Overview lists as waiting (a task's or a docs one) and, under this copy's lock
   (`withCopy`, decision 2), checks its head out into a second working folder of the copy's clone
   beside it (`<worktrees>/docs/previews/<project>/pr-<n>`, `git worktree add --detach`), never
   in the copy itself, so the copy stays on the default branch and the person's Local only files
   are never in the way of a checkout. When the default branch moved past the pull request, it is
   merged in there (never pushed): the folder holds what merging would give, and the row says
   "#7 as it would be merged. Changes here are not kept."; when the two do not merge cleanly the
   folder keeps the branch's own version and the sentence says so. Nothing runs there and Local
   only is not copied in. One preview per project: the next replaces it; it is removed when its
   pull request is merged (`onMerged`), closed (the watcher's `onPullRequestState`), or no longer
   open at the Overview's next read. The row carries it (`preview`), so it survives a reload, with
   Open folder.
2. **Take this work out.** On a merged task (its record `merged`; the Tasks row and the drawer,
   "Opens a pull request that takes its changes out of main; you merge it."),
   `POST /tasks/:id/take-out` reads the merge commit (the record's, else the host's) and how the
   pull request was merged, from git, not from the record's `method` alone
   (`PrTaskExecutor.takeOut`, `takeOutPlan`, in a clone of its own beside the task's worktree):
   a merge commit (two parents) is reverted with `-m 1`; one parent whose first-parent chain ends
   with copies of the pull request's own commits, each matched by patch id, is a rebase merge and
   those copies are reverted newest first; one parent whose change is the pull request's whole
   change is a squash and is reverted without `-m`; anything else (no head to compare with, a
   fast-forward, a commit that is no such shape) is refused with "#4 was merged in a way
   Forerunner cannot undo safely; undo it on GitHub." The branch (`<task branch>-take-out`, from
   the default branch) is pushed through the `neverPush` guard, never to the default branch, and
   a pull request "Take out: <title>" is opened whose body, like the answer, names the done tasks
   that built on it ("Later tasks built on it: ... Their work may need it: check them before you
   merge this."). A revert that conflicts with later work pushes nothing and files one Inbox
   notice per task (`take_out:conflict:<task>`, "... could not be taken out by itself. Later work
   changed the same lines in price.ts: undo it on GitHub by hand, or ask in Chat for a task that
   does it."), which asks nothing of a task. The merge record keeps the take-out
   (`take_out_pr_number`, `take_out_pr_url`, `take_out_state`; migration 0007), so the row reads
   "Taken out in #9 (waiting for you to merge)", then "Taken out in #9"; the Overview lists it
   under Waiting for you to merge in its own group with merge-in-app's Merge, which merges it as
   it is on the click (it has no record of its own); a take-out closed without merging offers the
   action again.
3. **Autopilot asks** (ADR 0097's amendment): the repository offer is filed at every level and
   `repo.create` is medium for every actor, so no level creates a repository without a yes; the
   offer holds no work and is not counted as a question in the project's line (C-60).

A take-out's merge is marked at once by the app's Merge; one merged or closed on GitHub is read at
the git host watcher's next poll (its `onDefaultBranchHead` runs for every repository project at
every poll, whether main moved or not, and `TaskTakeOut.settle` asks the host about each open
take-out: one request per open take-out per poll, none when none is open) and at the Overview's
next read of the pull requests. A one-commit pull request squash-merged and one rebase-merged leave
the same shape in git; its one commit is taken back either way and the take-out's words say
"merged", not which (`takeOutPlan`'s `sure`). The conflict notice is worded from its card (the
task's title and the files: `takeOutNoticeCard` in `request-words.ts`), so a title holding ": "
reads whole; the repository offer likewise (`repoOfferCard`). The take-out's clone beside the
task's worktree is removed once its push or conflict is done. The take-out record and the
preview (its `preview.json` and git worktree) are read back by a daemon started again on the same
home (`apps/ui/test/real-daemon.test.ts`, "a take-out and a preview survive a restart").

Known gaps: a Redo of a task
whose take-out is still open started its record again and forgot that take-out (its pull request
stayed open on GitHub, no longer listed as a take-out); closed by leftovers7-merge (R-pin, the
amendment below). A dependent pull request merged with a merge
commit that carried its dependency's commits (a dependency merged by GitHub through it) is
reverted whole by `-m 1`, the dependency's work included; Forerunner's own Merge merges the
dependency first, so this needs a merge made on GitHub.

## Amendment: the leftovers of wave 7, merge side ('leftovers7-merge', 2026-11-08)

1. **No Redo while a take-out is open.** A done task whose take-out pull request is open is not
   redone: its row offers no action and `task.reopen` refuses in one sentence ('"X" is being
   taken out in #9: merge or close #9 first, then redo it.'). A Redo's new pull request queues
   the task's merge record again, which kept the take-out; the take-out was then listed and
   settled nowhere. The merge record's graph now has `merged -> queued` (the redo's new pull
   request, made by `pin` and only there), and a record redone before this rule keeps its open
   take-out. Alternative considered: keep Redo and move the take-out to a record of its own (a
   schema change for a case the person can end with one Merge or Close).
2. **A merge commit that carried a dependency's work is not reverted whole.** A dependent pull
   request merged on GitHub with a merge commit whose merged side holds a commit of a task it
   built on (that task's branch on the host, or the commit its merge record reviewed) is refused
   with the unknown-shape sentence ("undo it on GitHub"); before, `git revert -m 1` took the
   dependency's work out of main too. Reverting only the dependent's own commits was left out:
   its branch can hold merge commits of its own (main brought in), which a plain revert cannot
   take back one by one.

## Alternatives considered

- **Refresh only at a session's end** (before): a merge on GitHub stayed invisible for hours.
- **Fetch the copy at every watcher poll**: a fetch per project every minute; the head the
  watcher reads already says when nothing moved.
- **Keep Local only outside the repository folder and mount it into the sandbox**: a second
  mount widens the sandbox's view and the process stand-in has no mount at all; inside the
  worktree it reaches both with the rules above.
- **Rely on `.git/info/exclude` alone**: an agent's `git add -f` or own commit uploads it.
- **Link the person's own working folder** (the owner said no).

## Amendment: the copy says when it stopped following ('leftovers7-merge2', 2026-11-08)

When this computer's copy cannot be brought to what is merged (a tracked file the person changed
that a merge changes too, a file of theirs in the way of a merged one, on Windows a path in
another letter case), the copy's record keeps why (`stopped`: `changed`, `in_the_way` or `other`,
with the files the refusal named) until a refresh succeeds, and `GET /projects/:id/files` carries
it (`copy.stopped`, with one line). The Files tab says "This computer's copy of o/r, not updated
since 14:05." and the line ("You changed README.md in this copy, and a merge changed it too: move
your change out of the way and the copy follows again.") instead of "As merged on GitHub,
updated 14:05" with a time that no longer moves. The person's files are still never touched: the
copy waits for them. A fetch that fails (GitHub not answering) is not a copy that stopped
following: the next poll fetches again, and nothing is said.

## Amendment: the copy's git says our line endings (R-copystuck on Windows, 2026-11-08)

This computer's copy is a folder the person uses with their own tools, so a git used there reads
and writes files as Forerunner's does: the copy's own config (`.git/config`) says
`core.autocrlf=false`, the setting every git command of Forerunner runs with. Git for Windows
sets `core.autocrlf=true` in its system config by default; a repository's own config beats it.
Before, a person who did what the Files line asks ("move your change out of the way") by putting
the file back with their own git got it written with CRLF line endings, Forerunner's git read the
file as still changed, and the copy never followed a merge again (the Desktop app workflow's
Windows run 42525106539 failed on exactly this).

- Every clone and every new repository Forerunner's git makes carries the setting from the start
  (`GitOps.clone`, `GitOps.init`): the copy, a project's folder, a task's worktree. A copy cloned
  before gets it at its next refresh, watcher check or docs write, and a project's folder at its
  next run (`GitOps.pinLineEndings`, which writes nothing when the config already says so). A
  pull request's preview is a working folder of the copy's clone and reads the same config.
- Only `core.autocrlf` is written: it is the one setting of Forerunner's git that changes the
  bytes read from or written to files. A repository's own `.gitattributes` still applies to both.
- A file whose only difference is its line endings (an editor that saved it with CRLF) still
  counts as the person's change: the copy keeps it and the Files line names it, and the person's
  own `git status` there now says the same. A copy that stopped because of a CRLF restore made
  before this change stays stopped until the person puts the file back once more.
- Alternatives considered: dropping `-c core.autocrlf=false` from Forerunner's git (every clone
  on Windows would then hold CRLF files the agents, the critic's diffs and the Local only copy
  compare byte for byte); `* -text` in `.git/info/attributes` (it would override the
  repository's own `.gitattributes`, which Forerunner's git honours); treating a CRLF-only
  difference as no change (the copy would overwrite what the person's editor saved).

## Amendment: git's words in any language ('leftovers7-tailmerge', 2026-11-09)

Why the copy stopped following (R-copystuck) is read from git's own message, and so is a push's
refusal. Git speaks the person's language, so on a git that prints in German the Files line fell
back to "Git could not bring it to what is merged" with no file. The copy's git, the task
branches' git and the empty repository's first push now run with git's messages untranslated
(`LC_ALL=C`, an empty `LANGUAGE`; `GitOpsOptions.untranslated`); nothing else about them changes,
and every other git call keeps the process's language. The stopped state is a file in the copy's
`.git` and is tested across a restart of the composed runtime.

## Amendment: folders made before the pin ('w15-merge', W15-11, 2026-11-09)

The amendment of 2026-11-08 pinned our line endings in every folder our git makes from then on.
Folders made before it kept the machine's `core.autocrlf` (on Windows, `true`): a task's worktree
that a later run reuses, an import's checkout, and a project's own folder until a task ran in it.
Each now gets the pin at its next use: a reused task worktree at its next run's fetch, an import
checkout at its fetch, a project's folder at its session-end commit. A failure to write it is
logged and changes nothing else. The critic's diff and the project checks' "scripts before" read
run git themselves and rely on the folder's config, which these pins set.

## Amendment: no copy of a repository with names this computer cannot hold (U-110, W8j-wf-wincopy, 2026-12-14)

On Windows, a repository holding a name Windows cannot hold as a file (`what?.md`, `a:b.txt`,
`CON.txt`, `readme.md` beside `README.md`) got no working copy: Git for Windows refuses the
checkout after the clone (exit 128, "invalid path"), leaving a folder whose every file reads as
deleted, so the docs, the Files tab and every task of that project failed, and two names in other
capitals overwrite each other in a checkout. Two ways were weighed. A copy with those paths left
out (a sparse checkout, said once on the project) does not work: Git for Windows refuses such
names in the index as well, so a sparse checkout that excludes them fails the same way, unless
`core.protectNTFS`, its guard for the `.git` folder, is turned off, which this app does not do on
the person's computer. Decision: a plain refusal that names the files. Every clone is made
without a checkout first; when the tree holds such names (Windows' rules, on Windows only) the
folder is removed and nothing is checked out, so there is never a half-written folder a run could
commit and push from. The project's Files tab says it in place of the copy's line ('Windows cannot
hold CON.txt, a:b.txt, readme.md and 1 more from alice/site, so this computer makes no copy of it:
rename them in the repository, then try again. Windows refuses ...'); a task's run waits for the
person with the same sentence on its card, before any model call; a merge that brings such names
to a copy that exists stops it as a changed file does, with the names. Renaming them in the
repository is the way on; the next refresh, merge or Start picks it up. Off Windows nothing
changes. The checkout that follows the clone carries the clone's token, as the clone's own
checkout did: a private repository's Git LFS files are downloaded during it (review of U-110; the
first version checked out without it, and such a copy failed). Round 2 of that review: git-lfs
took the token only about four checkouts in five, here and before U-110, because the token's
config left an empty entry on a second key for the repository's address and git-lfs picks one of
the two at random; that entry is gone, so git-lfs gets the token on every such checkout, unless
the person's own git config sets an extraheader at or inside the repository's address
(`tokenScope`, capabilities.md). Still open (BLOCKERS.md), both older than U-110: a later
checkout in a folder that exists runs without the token, so a Git LFS file that reaches the
default branch after the copy was made fails there; and git-lfs also sends a header the person's
own git config sets at or inside the repository's address (git does not). Written as `<repo>/`,
it goes beside the token on every LFS request, and a server that takes only one Authorization
header, as the test stand-in does, refuses every such checkout (40 of 40 in probes on 2026-12-14
and 15); written as `<repo>`, git-lfs now and then sends it in place of the token, and 5 to 13 of
40 checkouts failed; written at an address inside the repository's (`<repo>/info/lfs`), it
replaces the token on every LFS request. (`GitOps.clone` and `pathsCannotHold`, capabilities.md;
the copy, runtime.md; the sentence, platform-notes.md.)

## Amendment, 2026-12-22 (W1b, ADR 0127): the line under Local only

"Never uploaded. Agents can read and change it." was true of the files and misleading about what
they say: an agent that read the folder used its content in a pull request (F162, F163). The files still never leave this computer. The line now says both: "Stays on this
computer. Agents can read and change it, and use what it says in work that goes to GitHub."
Where this record quotes the old line, read the new one.
