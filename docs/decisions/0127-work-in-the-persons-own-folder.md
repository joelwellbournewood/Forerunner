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
2. **One task at a time changes the folder.** Before a run, the folder as it is becomes the
   history's latest state; after it, the difference is the run's change.
3. **What the person changes meanwhile is theirs** (`FolderWriters`, runtime). A step that writes one
   file names it, so the file is read before and after the step: what differs between two steps is
   the person's. In a page both changed, the person's lines are theirs and the rest the task's; on
   the very same lines the person's count. While a command runs it can write anywhere, so a file
   last written then is taken for its work. A file the run made stays its work in the review, and
   if the person changed it, neither a cancel nor taking the work out removes it.
4. **An agent never writes over what it has not read.** In a person's folder `write_file` refuses a
   file that is there and was not read, or that changed since. (Claude Code's own Write and Edit
   check the same.)
5. **Take this work out / Put it back** work in the folder at once, on a done, failed or cancelled
   task (`task.folder_work`, migration 0017). File by file: as the task left it, it goes back; changed
   since elsewhere, only the task's change is taken out; changed since on the same lines, it stays
   as it is and the earlier version is put beside it ("index (before Add a menu).html"). All or
   nothing: a file that cannot be written (open in another program) leaves the folder as it was. One
   cut short by a crash is finished by the next press. Later tasks on the same files are named. Not
   while another task works there. The same holds for a project in a folder Forerunner made.
6. **Cancel takes a run's changes out of a person's folder too**, as everywhere (before, C-37: what
   it wrote stayed, with no way to take it out); Undo brings them back.
7. **Some folders are refused, in words** (`folderLinkRefusal`): a whole drive, the home folder or one
   that holds it, Forerunner's own data, one that is not there, one with a git history inside a
   folder of it (git would not look into it, so no review or undo would), and one with more than
   50,000 files or 3 GB to keep copies of. The first four are checked again before every run, since
   a drive can be gone. Forerunner never makes a linked folder anew.
8. **"Local only" says what is true** (W1b, amends ADR 0113): "Stays on this computer. Agents can read
   and change it, and use what it says in work that goes to GitHub."

## Consequences

- The person sees the work appear in their folder, and can take any task's work out again.
- The history grows with the folder; it is Forerunner's data and goes with the project.
- When a command and the person change the same file within two seconds, the change counts as the
  task's: nothing of a run is left out of its review. Taking the work out then removes it too; Put
  it back returns it.
- If the app dies during a run, what the person changed in that time cannot be told apart from the
  run's work.
- Not part of this: a folder that is also on GitHub (Part 2 of the plan).

Tests: `packages/runtime/test/persons-folder.test.ts`, `persons-folder-link.test.ts`,
`apps/ui/test/real-daemon-folder.test.ts` (the real daemon, a folder with a space and an umlaut
under git of the person's own), `packages/state/test/task-folder-work.test.ts`.
