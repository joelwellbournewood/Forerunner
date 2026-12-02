# 0122 — The status issue: one pinned issue per project, one comment per Forerunner

Date: 2026-11-24
Status: accepted

## Context

The owner's status design of 2026-11-02, carried word for word (D-W8-2): "GitHub issue page
only: one pinned issue per project ('Forerunner status: <project>', hidden marker), summary
rewritten after each session, 'Working on now' updated when a task starts and ends, each
person/agent/install its own comment edited in place, read when a repository is connected (new or
familiar), before planning and before every task, untrusted text never instructions, author
marked, no costs; stays in the app with one sentence when issues are off / no permission /
offline. No docs/status.md in repositories (remove the untrue template)."

The owner's answer 1 of 2026-11-09 (D9) made the issue the main channel between two people's
Forerunners: "if multiple people will be running it they will be using their own api and
subscription and running it on their pc." and "if 2 people are working on the same project they
should be able to work seamlessly in the same git."

Before this decision a repository project's status went to `docs/status.md` on `fr/status` with
a standing pull request only when the person turned `status_pull_request` on (C-57, ADR 0106
point 3), else it stayed in the app; a together project's always stayed in the app ("Kept in the
app: you work on ... together, so GitHub's copy is left as it is."). So two Forerunners of one
project told each other nothing on GitHub but their pull requests. The status pull request also
took an unmarked status pull request as the project's own when the project was the only one
linked here (the sole-linked fallback), so a project could write into another project's pull
request, and with it on, the session's note ("Ended. Spent CHF 0.09.") reached GitHub (R11).

## Decision

1. **One issue per project, keyed by the project id K** (the marker's `project`). Title
   `Forerunner status: <project>`; the body's first line `<!-- forerunner:status v1 key=K -->`;
   the label `forerunner:status` when the repository allows it. It is found by the stored number,
   then the open issues carrying the marker of K, then the title, each opened by someone with
   write access; the lowest number wins. It is opened by the first Forerunner that starts a task or
   ends a session on the repository, never when a repository is linked and never at the Work
   together press (OR-15). Two opening at once: the higher number is closed by its own writer with
   one line ("Closed: #N is this project's status issue."). It is pinned while fewer than three
   issues are pinned; otherwise it works unpinned and Settings says so. Code:
   `packages/runtime/src/loop/status-board.ts`, `status-board-words.ts`.

2. **One comment per Forerunner, edited in place.** The writer is this runtime's device row (the
   install id) and the token's login; the comment's first line is
   `<!-- forerunner:status-writer v1 key=K writer=W -->` where W is the first 16 hex characters of
   SHA-256 over the device row id and K, never the row id itself (D-W8-35): the hidden markers are
   the one place an id is written. Two installs with one login keep two comments (D-W8-15). The
   header is `**<agent> (Forerunner)** · <login> · updated <time UTC>`, then the sections that
   have lines: Working on now (`- "title" · files x · since 21:00 · until 22:30 UTC`), Waiting for
   Merge (`- #12 "title" · files x`), Paused (what is done and left from the handoff, and whether
   the checks pass on the kept work; a pause that got no further waits for its owner's answer),
   then the Last session line (`Last session (2 Nov 20:59 UTC): did 1 task: "...". Next: "...".`).
   Compose registers the device row whenever the board is wired (`registerDevice`), so a
   `startServices: false` runtime that can reach GitHub has its install id; the cloud runner
   composes it unwired.

3. **No money, email, mention or chat on GitHub.** Every quoted text (a task title, the handoff,
   a Next line, the project's name in the title) passes `redactQuoted`, which removes money
   figures (a number beside CHF, USD, EUR, $, € or £) and email addresses and drops an @mention's
   @, and nothing else ("Fix the cost page" stays). The runner's `endedNote` ("... Spent CHF x.")
   stays the app's (docs/status.md in the app's folder) and is never sent.

4. **Which issue a project writes (D-W8-45).** Only issue K, and only while the default branch's
   `.forerunner/project.json` names K or none. A project whose repository's marker names another
   project and which is not together writes no issue and no comment; its Settings row and Docs
   row say "Status stays in the app: o/kite is the Forerunner project "Kite club"; Work together
   on the Overview shares its status issue." A together project shares K and writes its own
   comment on issue K.

5. **When.** A task's start (it may open the issue), each task boundary (a task that ended leaves
   Working on now), a session's end (it may open the issue; the body is rebuilt), every 30
   minutes while a task runs, and Quit (Working on now cleared, best effort, within 5 s; then
   nothing of the writer runs). Writes coalesce: one pending text per writer and issue, kept in
   this install's data folder beside the app's status (`status-issue.json`, read the same way
   after a restart; no migration), sent once when GitHub answers (a retry after a minute, and
   whenever Settings or the Docs tab asks where the status is). A text whose content is the one
   last sent is not sent again and reads nothing.

6. **The body is a view** rebuilt by any writer, at most once per 30 s, from the comments that
   pass the one writer filter (`writerFilter`, D-W8-37: a valid marker for K, the header naming the
   login that wrote it, and that login's write access read with `getRepoPermission`; a refused
   read counts as none). It quotes each writer's parsed lines, redacted again, between
   `<!-- forerunner:status-quote -->` markers; it never copies a comment whole, and a comment can
   only make Forerunner more careful.

7. **Tamper and loss (W8-write-8).** This writer's comment is known by its stored id, its login and
   its writer key; a comment by another login carrying this writer key is that login's and is
   never edited. GitHub's REST comment names no editor, so an edit by anyone is found by comparing
   the comment's body with the text this writer last sent; the person is told once (an Update) and
   the comment gets this writer's text again. A deleted comment is written again; a closed issue
   is never reopened ("The status issue #12 was closed on GitHub; reopen it there to use it
   again."); a deleted issue gets one new issue and the person is told once.

8. **When GitHub cannot be written (W8-write-7)**, the status stays in the app with one sentence in
   Settings and the Docs tab: "Status stays in the app: issues are turned off on owner/repo.",
   "Status stays in the app: Forerunner may not write issues on owner/repo (the GitHub key needs
   Issues: read and write).", "Status on GitHub: last updated 14:05; it updates when GitHub
   answers." Otherwise Settings says "Status on GitHub: issue #12 (pinned)" and the Docs tab "In
   the app; also on GitHub: issue #12".

9. **The switch (W8-write-10; D-W8-13, owner question 7 of 2026-11-02, decided by the session lead
   from the brief's proposal; the owner can overrule).** Not locked; on by default with a
   per-project switch, Settings' "Status issue on GitHub" (`settings.set status_issue`; one place:
   `statusIssuePolicy`). Off, this install writes no issue and no comment for the project and its
   status stays in the app ("Status stays in the app: the status issue is turned off for "Team
   site" in Settings."). On a public repository Settings adds "Everyone who can see this repository
   can read it." The status issue's state (on, switched off, issues off) is one of the guide's
   facts (D-W8-44), never its number; a change of it gives one docs pull request.

10. **The status pull request goes (amendment 2).** `fr/status`, the `status_pull_request`
    setting, its Settings row, the held mark and the together "Kept in the app" note are removed;
    `statusInApp` stays as the app's status writer and keeps this computer's copy of the
    repository current at each session's end. An open status pull request an earlier version of
    this install opened for the project (its mark and a `docs.status_written` record of one of the
    project's sessions) is closed by this install with one line, at its first status write
    (`closeOwnStatusPullRequest`, also the one GitHub write w8-together's join makes); one of
    another project, an unmarked one or one without this install's record is never touched.
    U-087 is closed as superseded.

## Consequences

- Two Forerunners of one project see each other's work on GitHub: the issue's comments and their
  pull requests. w8-status-read reads the comments with `parseWriterComment` and the same writer
  filter before planning and before every task; w8-github-feed shows them.
- The Projects mirror's cost field is a separate path and is dropped by the owner's question 7
  default; see the area's report for where it stands.
- A pair of projects made here before the one-repository rule writes one issue each while the
  repository's marker names neither (the cut line of W8-write-9); a join leaves one.
- The cloud runner writes no status comment yet (its runner row would be its writer).

Supersedes ADR 0106's status part (point 3, C-57's status pull request) and C-57's setting;
amends 0117 (the status issue across Forerunners).

## Amendment 2026-11-24: the start sends what waited; a 404 is read again (fixup-w8-status-write)

Point 5's "sent once when GitHub answers" held only while the daemon ran: a text Quit or a lost
connection left waiting was sent at a restart only when a screen asked. The daemon's start now
sends it (`StatusBoard.resumeAll`, called by compose once the device row is registered; GitHub
still out, the minute's retry sends it later). The start and Quit's clear belong to the install's
daemon only (`ComposeOptions.statusDaemon`, default the daemon): an `fr` one-shot composed beside a
running daemon neither sends nor clears, so it never takes the daemon's live Working on now lines
off GitHub.

GitHub answers 404 for a deleted comment or issue and for a private repository the token no longer
sees alike. The writer reads again with the same host before it writes again: the repository not
readable, or everything readable while the write was refused, says the no-permission sentence and
sets no timer (the next task, session or screen tries again); the stored issue or this writer's
comment gone means one more write at once (the comment written again, a deleted issue by point 8's
rule); it never opens a second issue or comment because an edit answered 404.

A project whose docs the other Forerunner keeps (together) shows "The other Forerunner keeps these
docs on GitHub; this project keeps only its status." above its Docs rows (W8a-left-4).

## Amendment, 2026-11-29 (w8-status-read): the read points, and the writer's W8b leftovers

The issue is read at a session's start (after the checklist, before the plan), before every task
and inside the planning of a plan-only intake; a read that fails never blocks and says why with
the last good read's age. Point 10 is amended: an old status pull request this install opened is
closed with one line at the project's first status write whatever the switch and the repository's
marker say (W8b-left-6). The writer also feeds the Waiting for Claude line from the runner's
credential waits (W8b-left-3), moves a running task's "until" forward at each 30-minute refresh
and stops refreshing once the task's row no longer runs (W8b-left-4), rebuilds the body at Quit
and at the daemon's start when a rebuild waited on its interval (W8b-left-7), and a take-over whose
marker is not on the default branch yet says "Status stays in the app until the take-over's docs
pull request is merged; then it goes to the status issue." (W8b-left-8).

## Amendment, 2026-11-29 (w8-github-feed, wave 8): the other Forerunner on screen, and F.6 across Forerunners

- **What the person sees.** The Overview gains an 'On GitHub' block: each other Forerunner whose
  comment passes the one writer filter (D-W8-37), named by its login ("ada's Forerunner"), with
  what it works on now (and when its announcement ends), its pull requests waiting for its
  person's Merge (Open on GitHub), its paused work, its Waiting for Claude line, its last session
  and what it merged lately. The block is information only: no Merge, no Stop, no page of this app,
  never a spend (the comment carries none). Each Forerunner merges its own (D-W8-12): the other's
  open pull requests of the project are listed under "Waiting for ada to merge" with 'ada's
  Forerunner opened #3; ada merges it.'; the merge, the take-out, the conflict notices and the
  watcher keep acting only through this install's task rows.
- **Freshness.** Read from the status board's last good read; the daemon reads again every minute
  while a screen shows the block and every five minutes for any other project worked on with
  another Forerunner, with GitHub's ETag reads; a change is one `project.changed` frame. Reading
  GitHub costs no model money and starts nothing. Nothing of the poller runs after Quit.
- **Updates (D-W8-14).** One line the first time another login's comment appears ('bob's
  Forerunner works on "Team site" too: its work shows under On GitHub.'), at most once per login;
  one line per session of the other Forerunner, from its Last session line ('ada's Forerunner on
  "Team site": did 2 tasks ("A", "B"). Next: "C".'); kept across a restart; no card, no
  notification. A chat turn whose facts carry one of these unread lines reads every change back
  (D-W8-39).
- **F.6 across Forerunners.** The other's open pull requests of the project (its marks; its author
  a writer of the issue) join its comment's Waiting for Merge lines as the overlap check's second
  input. A Waiting for Merge line holds nothing: files it shares give a heads-up ('Heads-up: "X"
  shares index.html with ada's Forerunner's pull request #3, which waits for Merge; it goes on.')
  and the task runs (W8c-left-3; the decisions name only Working on now and Paused as holding,
  D-W8-38). A merged pull request is dated by GitHub's merge time, not its last activity.

## Amendment, 2026-11-30 (w8f-feed-nc, W8e-left-5, -6, -43)

- Which announcement keeps the work (D-W8-8) is read from GitHub's own stamps only: the reader
  dates another writer's Working on now line by the first revision of its comment that carried it
  (the comment's edit history, GraphQL `userContentEdits`; `GitHost.listIssueCommentEdits`), never
  by the comment's last edit and never by a time the writer wrote (D-W8-38). Before, a comment
  rewritten for another task made the earlier announcement look later, and both homes kept the
  same file. The same-second tie rule stays.
- A Waiting for Merge line still holds no files (D-W8-38), except for the same work: a task whose
  every file is in that line under the same title waits for that pull request, and a task whose
  failed try needs files only another Forerunner's open pull request has waits for its Merge
  (one paid try at most). Both are ready again when the reader no longer sees the pull request
  waiting. Next says '"X" waits for bob's pull request #7, which does the same work.' or
  '"X" waits for ada's pull request #5 to be merged.'

## Amendment, 2026-11-30 (fixup-w8f-feed-nc, W8e-left-5, -43)

- The revision that dates another writer's line is the first of the latest unbroken run of its
  comment's revisions that carry it (walked back from the newest the read saw), so a line taken
  back and announced again dates from its new announcement, not its first one.
- Of the files a failed try's review names, only those it is missing make it wait for another
  Forerunner's open pull request: never a file its own runs changed, nor one GitHub has on its
  branch or the base branch. A task that only shares files goes on, as D-W8-38 says.

## Amendment, 2026-12-01 (w8g-github-work: W8f-left-3, W8f-left-4; the session lead's decision (j))

- No Inbox card for a task that waits for another Forerunner's pull request (decision (j),
  W8f-left-69, option 1): there is nothing for the person to answer, and their Forerunner never
  writes to the other person's pull request, so a card would be noise. The wait is said where the
  task is seen, in one set of exact words: its Tasks row and drawer (display key `held`: 'Waits
  for bob's pull request #7' with Next's sentence, no Pause offered and no "it runs at your next
  Start"), Next, the Overview's Ready line and the session log.
- Both waits (the same work, and files only that pull request has) hold while GitHub cannot be
  read, also when the last good read is older than the 14 days a Waiting for Merge line stays
  fresh: the task's reason keeps the wait (`SAME_WORK_REASON`, `needsFilesReason`) and the log
  says it without the login and the number ('"X" waits for another Forerunner's pull request,
  which does the same work.' / '"X" waits for another Forerunner's pull request to be merged.').
  A read that works decides again. Nothing is paid for a try that cannot succeed.

## Amendment, 2026-12-01 (w8f-feed-tail: W8g-ghw2-lapsed, W8e-left-95, W8f-left-20, W8e-left-58)

- The kept waits above are also said on the screens while GitHub cannot be read: the status
  board keeps a "last read failed" mark (status-issue.json, kept across a restart) and, while it
  is set, the Tasks row, the drawer, Next and the header say the kept wait in the same words,
  never "Ready". A read that works clears the mark.
- **Freshness, as built.** The daemon reads every project with a repository whose status issue
  is on: every minute while a screen shows its block, every five minutes otherwise, and at the
  feed's start (before, only a project worked on together or whose issue had another writer was
  read when no screen showed it, so the first person never heard of the second). Every read is a
  conditional read with GitHub's ETag: the issue, its comments, the collaborator roles and the
  pulls list's one page (a 304 when nothing changed, outside the rate limit, answered from the
  last copy); only the open issues of a repository whose status issue was never found are listed
  in full. A screen asking for the block reads nothing itself: it is answered from the last read,
  and starts a read in the background only where the poller would read (a project whose status
  issue is off is never read).
- **One Updates line per session, as built.** When several sessions of the other Forerunner end
  between two reads, each is told once, oldest first: the feed reads the earlier Last session
  lines from the comment's edit history (one read per version of the comment). When the history
  cannot be read, only the latest is told.

## Amendment, 2026-12-01 (w8h-github-work-rest: W8f-left-2)

- **The same work, merged.** A task whose every file is in another Forerunner's merged pull
  request under the same title (what the reader saw merged, kept with the last good read) is not
  run again: the Start leaves it with one line ('"X" is done in bob's merged pull request #7:
  mark it done in Tasks.'), and its row, drawer, Next, the header and the Start dialog say the
  same. Before, the merge ended the same-work wait, so the task read Ready and the next Start
  paid for work already in the default branch. This hold comes before the others (the work is in
  main) and also holds while GitHub cannot be read. A task the person asked to redo (Redo) is
  never held by it: they want it done here again.
- **Mark done, on that row only.** The row of such a task offers Mark done ('Closes it as done:
  the merged pull request did this work, so nothing runs.'), Edit and Cancel. It closes the task
  as done with no run and no cost, and the row reads 'Done in bob's merged pull request #7'. It is
  offered nowhere else: ADR 0102 removed Mark done as a general button because it led to states
  nothing processed, and that stays; here the done state is true (the work is in main) and
  nothing waits on a review. The daemon checks the hold when the action arrives and refuses it in
  words otherwise. Nothing is written to the other person's pull request.

## Amendment, 2026-12-02 (fixup of w8h-github-work-rest: W8f-left-2, review blocking 1 and 2)

- **A task you redo stays yours.** The person's Redo of a done task is recorded (the status
  board's record of the project, kept across restarts), and no merged pull request for the same
  work holds that task again, whatever follows the Redo: the critic sends it back, Stop now, Try
  again, an Edit. Before, only the reason 'Redo asked by you' said it, and the first of those
  replaced it, so the redo was held again as done.
- **A task's own pull request is never "elsewhere".** The reader leaves out a merged pull request
  whose mark names a task of this install and whose author is this install's own GitHub login
  (GitHub's author field and the token's login; a mark alone, which anyone can copy, never hides
  another person's merge). Before, it left out only each task's current branch and pull request,
  and a Redo moves both to a fresh branch: the task's own merged pull request then read as "your
  other computer's", and the redo was dropped or never ran.
- **Mark done has its Undo.** Mark done is a registry command (`task.mark_done`, not a chat tool:
  only the row that shows the hold offers it). It says its line on the Tasks tab with one Undo
  ('Marked "X" done: bob's merged pull request #7 did its work.') and is in Changes as the
  person's click (design §3.5: every action has one Undo right after it; §5 rule 11). Its Undo
  puts the task back as it was, still left to the person ('Undone: "X" is open again; bob's merged
  pull request #7 did its work, so no Start runs it.'), also after a restart.

## Amendment, 2026-12-02 (w8h-start-tests: W8h-st2-statusbody, a check)

- **Another writer's body write was checked, and stays as point 6 says.** A Forerunner rebuilds the
  issue's body (`rebuildBody`: `updateIssue` with the body only) from the comments that pass the
  writer filter, so the body has no part that belongs to one writer: every writer writes the same
  view, and the markers in it (the issue's first line, the quote markers) are the project's. It
  never edits or deletes another writer's comment, and never changes the issue's title, state or
  labels when it rebuilds. The two-home case (apps/ui/test/two-installs-feed-tail.test.ts, W8g-ghw-B3)
  asserts it: Bob's writes on the status issue are his own comment and `issue.update` of the body,
  none names Ada's comment, the body's first line is the project's marker, and the body is exactly
  the view of both comments (so Ada's own next rebuild writes nothing new), with no money or email.
