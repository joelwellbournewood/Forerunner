# 0135 — A folder and a GitHub repository of one project are kept in step, file by file

Date: 2026-12-24
Status: accepted

Deciders: the owner (D4, D6 and D7 of 2026-12-22, `docs/status/handoff/NEXT-SESSION.md`): a project can
live in a folder, on GitHub or both; with both, the work happens in the folder and finished work goes from
there to GitHub by itself; the versions stay in step and nobody's work is silently overwritten.
Amends ADR 0127 (its last consequence) and ADR 0097 (one link per project).

## Context

A project had one link: a folder, where agents work in place (ADR 0127), or a repository, where each task
has a branch and a pull request (ADR 0058, 0130). The owner wants both at once. The folder may hold work the
person saved a second ago, a running task's half-done files, files with passwords, and Windows line ends;
GitHub may have moved because someone else works there too.

## Options

1. **Pull requests, and the folder as a copy of the default branch.** The agents would not work in the
   folder, and a page the person changed there would be in the way of every update.
2. **Use the person's own git in the folder.** It needs one, its staging area and commits are theirs, and a
   merge stopped by a conflict leaves marks in their pages.
3. **Compare three versions of every file** (as last in step, the folder's, GitHub's) and carry over what
   only one side changed. Chosen: it needs no git from the person, and one file that needs them stops
   nothing else.

## Decision

1. **The links.** `project.repos` is `[folder, repository]`. The first link decides how the project works, so
   everything of ADR 0127 holds unchanged; the second is what the folder is kept in step with
   (`syncedRepositoryOf`). The rule that one repository or folder is one project already reads every link.
2. **What is remembered** are two trees in the folder's history outside the folder: the folder's files and
   GitHub's files when they last agreed (`refs/forerunner/in-step/folder`, `.../github`). Two, because
   they may differ and still agree: Windows line ends, a file this computer cannot hold.
3. **One round** (`FolderInStep.round`): read both sides; a file only one side changed goes to the other; both
   changed it on different lines: put together on both; on the same lines, or one side removed what the
   other changed: neither is touched, both versions are kept and the person is asked once, in the Inbox
   (**Keep the folder's**, **Keep GitHub's**, **Keep both**). Everything else goes on meanwhile. An answer
   counts for the versions it was asked about.
4. **Up is a commit on the default branch**, on top of what is there, never forced; GitHub moved meanwhile:
   the round starts again. What is about to be pushed is noted before the push, so an app that dies
   between the push and its record takes nothing twice. Where the branch's rules want a pull request, one pull
   request carries the folder's changes and the project says that it waits for a merge on GitHub.
   Commits somebody else put on it stay. One closed by hand is not opened again before the next change.
5. **Down follows ADR 0127 item 5**: only while the file is as it was read, written beside it and put in place
   in one step, all or nothing, undone if the app dies in it.
6. **Only accepted work goes up.** A task that runs, waits for its review or needs the person keeps its files
   out; what the person changed goes up without waiting for it. No round runs while a task works in
   the folder. Rounds happen before a task starts, when work was accepted, taken out or put back, and
   about once a minute when the folder is free, and on **Bring in step now**.
7. **What never goes up:** what `.gitignore` names (a file GitHub has although it is named there is kept in
   step as any other), a top folder `Local only`, files whose name says they hold
   passwords or keys, links, files above 50 MB, and folders with a git history of their own. The project
   says which stay and why.
8. **What does not come down:** links, submodules, files above 50 MB and names this computer cannot hold; they
   stay on GitHub as they are, and the project says so. A repository with Git LFS files is refused.
9. **The first time** nobody knows which version came first. Files on one side go to the other and equal ones
   agree; a different one is asked about like any conflict. If the folder is a clone, its own commit
   is the common version (the only thing ever read from the person's `.git`). The person is asked
   before the first round where it matters: both sides already hold files that have nothing in common, or
   nobody linked the two on purpose (a repository that an import added before this ADR).
   They are also asked before the first file goes to a repository everyone can read, whenever that is:
   it may be made public later. A repository made anew under the same name is a first time again,
   and takes no file away.
10. **Many files gone** (more than 10 and more than half) are never carried over without a yes, in either
    direction: an emptied folder is more often an accident than a wish.

## Consequences

- With both, there is no pull request per task: the review happens here, before the work goes up, and each
  accepted task is a commit with its title. A project only on GitHub works as before.
- The person's own git in such a folder is not told: it shows the work as changes until they pull. The guide
  says so.
- **Take this work out** in the folder reaches GitHub with the next round, as a new commit.
- A file with keys that is already on GitHub is not removed from there.
- Two people with a folder each meet only on GitHub; announcing tasks to each other is a decision of its own, not taken yet.
