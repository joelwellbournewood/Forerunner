# 0137 — Two people on one project: who plans a task first has it, and what is done is told

Date: 2026-12-27
Status: accepted

Deciders: the owner (D4 and D7 of 2026-12-22, `docs/status/handoff/NEXT-SESSION.md`): a project is worked on
alone or with another person, from a folder, GitHub or both; versions stay in step and nobody's work is overwritten.
Amends ADR 0122 (only started work was announced) and ADR 0135 (its projects were left out of all of this).

## Context

Two Forerunners meet only on GitHub: there is no shared server. Each keeps its own tasks and one comment on the
project's status issue. That worked for projects on GitHub only. With a folder on both sides the second person could
not even join, since nothing in the repository said which project it is. A task was announced when it started, so two
people could plan the same one, and the work of a folder project, which has no pull request, was announced nowhere.

## Options

1. **One shared list of tasks.** Needs a server, or a file both write, and settles nothing while one is offline.
2. **Announce earlier and announce results**, in the comment each already keeps. Chosen.

## Decision

1. **The project's mark** (`.forerunner/project.json`) is put into the folder once GitHub's files came down, and goes up like
   any file. It is written once: a person who removes it is not given it again. It is not told as news. Where everyone can read the
   repository it waits for the person's yes to put files there. It never opens a pull request alone, except
   after a take-over, which is the person's yes for this one file. Nobody is asked about it: GitHub's counts, unless this project
   took over from the one it names. One of another project, left in a folder, does not go up; this project's replaces it.
2. **The issue** is opened by the one who joined. A person alone in a folder gets no issue on their GitHub.
3. **Planned next.** A ready task that names its files is announced as soon as it is planned, at most 15. GitHub's time of the
   first edit that shows it counts, without a break until it is done.
4. **Who has a task.** Work somebody does now is theirs, as before. Of two plans for the same files, the one GitHub saw first
   has it; in the same second, the lower login and writer key. A plan holds as long as its Forerunner's comment changed within the last two days.
   Shared files of two different plans are no news: the check before each task sees them once one starts.
5. **Done lately.** Accepted work of a folder in step, once it is on GitHub's default branch, is announced for 14 days, at most 15.
   Until it is there, the task stays announced as planned, so that the other one does not do it as well. The other
   Forerunner reads it as it reads a merged pull request: the same title and files are not done again, and the person marks it done.
   "Add", "Write", "Create" and the like at a title's start count as one: two people seldom write one title.
6. **Newer work on the same lines** in a project on GitHub only is asked about in plain words, with both
   versions: do the task again on top of it (first, since it needs nothing from the person), "I put them together", or cancel.
   What somebody pushed to the task's own branch is never thrown away by a redo: the agent goes on from it.

## Consequences

- A task without a file name is not announced before it starts.
- Somebody who plans much and does it slowly keeps it from the other while they are active. The row says who planned it first; an Edit makes it other work.
- The same title and files planned again within 14 days of the other's work reads as done there, as it does with a merged pull request. Redo does it here.
- Titles of planned tasks are on GitHub earlier. The switch "Status issue on GitHub" turns all of it off.
- A Forerunner from before this decision announces only what it starts, and is read as before.
