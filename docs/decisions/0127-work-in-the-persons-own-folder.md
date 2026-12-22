# 0127 — A project linked to a folder is worked on in that folder, with its history kept outside it

Date: 2026-12-22
Status: accepted

Deciders: the owner (D6 of 2026-12-22, `docs/status/handoff/NEXT-SESSION.md`): agents work
directly in the chosen folder, with undo; the person's version wins, the agent's is kept beside
it; agents stay inside the folder; local-only first. Amends ADR 0097 (a project without a
repository), 0105 (a stopped run's changes), 0113 (the Local only line) and 0117 (the link check).

## Context

New project takes "a folder's full path on this computer", but until now no agent could work there:
a run of such a project got no folder at all, every path was refused, and each task ended "needs
you" (F116, F117). Working in the person's folder brings four things Forerunner's own folders do not
have: the folder may be under git of the person's own; it holds files Forerunner did not write;
the person saves files in it while a task runs; and it can be the wrong folder (a whole drive).

The review needs to know what a run changed, and Undo needs to know what was there before. In
Forerunner's own folders both come from a git history in the folder's `.git`.

## Options

1. **Work in a copy and copy back.** Safe while a run works, but the person sees nothing until the
   end, and the copy back meets every conflict at once. The owner asked for work in place.
2. **Use the folder's own `.git`, or make one.** Forerunner's snapshots would land in the person's
   branch and staging area, or a hidden `.git` would appear in a folder of photos and notes.
3. **Work in place, with the history outside the folder.** Chosen.

## Decision

1. **The history of a linked folder is a git folder in Forerunner's own data**
   (`<projects>/<project id>/folder-history`), and every git command Forerunner runs there names
   both places (`GIT_DIR`, `GIT_WORK_TREE`; `packages/platform/src/folder-history.ts`). The
   person's `.git`, if there is one, is neither read nor written. Forerunner leaves nothing of its
   own in the folder: no `.gitignore`, marker, guide or template document; the record of
   the answers you give stays in the app, as for a repository. The drafted documents of a plan the
   person approves are part of the work and go in the folder. What it needs there for a
   while (`.forerunner-skills`, `.forerunner-try`) hides itself from the person's git and is
   removed afterwards. Files are kept byte for byte. A file above 50 MB is worked with, and not
   kept in the history.
2. **One task at a time changes the folder, and each run's change is a commit of its own**
   (`FolderWork`, capabilities; `refs/forerunner/did/<task>/<n>` in the history). Its parent is the
   folder without the task's work, its tree the folder with it. The review reads that commit, never
   the live folder, so what the person saves during a review is neither judged nor lost. A run that
   paused, was stopped, failed or was cut short by the app closing keeps its commit too; the task's
   next run is reviewed with it.
3. **What the person changes meanwhile is theirs** (`FolderWriters`, runtime). The folder is looked at
   when a step that can write begins and when it has ended: what differs between two steps is the
   person's, what differs after a step is the task's. That holds for a file copied in with an old
   date, a renamed and a deleted one too. A step that names its file is told by that file alone; a
   command by the size and times of every file. In a page both changed, the person's lines are
   theirs and the rest the task's; on the very same lines the person's count. Where they wrote over
   all the run had changed, their page stays, and Take this work out says so and puts the earlier
   version beside it, as for a change made after the run. A file the run made
   stays its work in the review, and if the person changed it, neither a cancel nor taking the work
   out removes it.
4. **An agent never writes over what it has not read.** In a person's folder `write_file` refuses a
   file that is there and was not read, or that changed since. (Claude Code's own Write and Edit
   check the same.)
5. **One rule for every change Forerunner itself makes in the folder** (`FolderWork.move`): only a
   file the task's work changed, and only while it is as Forerunner last read it. The new version is
   written beside the file and takes its place in one step; a file saved in that very moment is read
   again. Each write is noted first with what it replaces, so a move that fails, or that the app dies
   in, is undone, but for files changed since. Nothing runs `git reset --hard`, `checkout` or `apply`
   in a project's folder.
6. **Take this work out / Put it back** work in the folder at once, on a done, failed or cancelled
   task (`task.folder_work`, migration 0017). File by file: as the task left it, it goes back; changed
   since elsewhere, only the task's change is taken out, changes on neighbouring lines included;
   changed since on the same lines, it stays as it is and the earlier version is put beside it
   ("index (before Add a menu).html"), and a later task that changed those lines is named, to be
   taken out first. A file that cannot be written (open in another program) leaves the folder as it
   was. Not while another task works there. The same holds for a project in a folder Forerunner made.
   Work that is out is not counted on in the brief of a task that builds on it.
7. **Cancel takes the task's changes out of a person's folder too**, as everywhere (before, C-37: what
   it wrote stayed, with no way to take it out); Undo brings them back. Every run nobody accepted
   goes; the cancel of a Redo leaves what the person had accepted before it. Where another task ran
   after it, the work stays, and the answer says so.
8. **A file the folder's `.gitignore` names** that a step of the run wrote is covered by Take this
   work out like any other; the review is told its name and never its content (such files hold keys).
   One a command changed has no earlier copy: the task's report names it, as it does a file over
   50 MB.
9. **Some folders are refused, in words** (`folderLinkRefusal`): a whole drive, the home folder or one
   that holds it, a folder of the computer's own system, Forerunner's own data, one that is not
   there, one that cannot be looked through, one with a git history inside a folder of it (git would
   not look into it, so no review or undo would), and one with more than 50,000 files or 3 GB to
   keep copies of. The place and that it is there are checked again before every run, since a drive
   can be gone. Forerunner never makes a linked folder anew. A link is read as people type it (in
   quotes, `file:`, `~`); a bare name or half a path is refused with the folder it may mean.
10. **"Local only" says what is true** (W1b, amends ADR 0113): "Stays on this computer. Agents can read
   and change it, and use what it says in work that goes to GitHub."

## Consequences

- The person sees the work appear in their folder, and can take any task's work out again.
- The history grows with the folder; it is Forerunner's data and goes with the project.
- When the person changes a file while a command of the task runs, the change counts as the task's:
  nothing of a run is left out of its review. Taking the work out then removes it too; Put it back
  returns it.
- If the app dies while a command runs, what the person changed in those last seconds counts as the
  task's too; what they changed later does not.
- Folders a command fills (`node_modules`, a virtual environment) are in no history: they stay, and
  the answer of Take this work out names them.
- Not part of this: a folder that is also on GitHub (Part 2 of the plan).

Two independent reviews of the first version (2026-12-22; one of the code, one of a person's day with
it) found 35 faults, among them work of the person's lost by a cancel during a review and by a second
press after a take-out that could not finish. They led to 2, 3, 5 and 8 as they are now.

Tests: `packages/runtime/test/persons-folder.test.ts`, `persons-folder-link.test.ts`,
`take-out-words.test.ts`,
`apps/ui/test/real-daemon-folder.test.ts` (the real daemon, a folder with a space and an umlaut
under git of the person's own), `packages/state/test/task-folder-work.test.ts`.
