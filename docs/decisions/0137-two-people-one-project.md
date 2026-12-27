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
   repository it waits for the person's yes to put files there. It never opens a pull request alone.
2. **The issue** is opened by the one who joined. A person alone in a folder gets no issue on their GitHub.
3. **Planned next.** A ready task that names its files is announced as soon as it is planned, at most 15. GitHub's time of the
   first edit that shows it counts, without a break until it is done.
4. **Who has a task.** Work somebody does now is theirs, as before. Of two plans for the same files, the one GitHub saw first
   has it; in the same second, the lower login and writer key. A plan holds for two days after its comment last changed.
   Shared files of two different plans are no news: the check before each task sees them once one starts.
5. **Done lately.** Accepted work that is in a folder in step and has no pull request is announced for 14 days, at most 15. The other
   Forerunner reads it as it reads a merged pull request: the same title and files are not done again, and the person marks it done.
6. **Newer work on the same lines** in a project on GitHub only is asked about in plain words, with both
   versions: do the task again on top of it (first, since it needs nothing from the person), "I put them together", or cancel.

## Consequences

- A task without a file name is not announced before it starts.
- Somebody who plans and never starts keeps a task from the other for two days at most; the other may word theirs differently.
- Titles of planned tasks are on GitHub earlier. The switch "Status issue on GitHub" turns all of it off.
- A Forerunner from before this decision announces only what it starts, and is read as before.
