# 0136 — Tasks run side by side when fixed rules allow it, each in its own copy, under one limit

Date: 2026-12-27
Status: accepted

Deciders: the owner (D8 of 2026-12-22, `docs/status/handoff/NEXT-SESSION.md`): the app decides, by fixed
rules; the person sets only how many at most.
Amends ADR 0127 (a run always worked in the folder itself).

## Context

A session did one task after another. The slow part of a task is its specialist's run; claiming it, bringing its
result in, the review and the merge are short, and read and write what all tasks share. In a folder a run
works in place, so two runs there would read each other's half-done files.

## Options

1. **Several sessions at once.** Several limits, claims and Stop buttons for one press of Start.
2. **The planning model says what runs together.** One wrong guess is a broken page.
3. **One session, several tasks at work.** The session's loop runs in lanes, and only one lane moves at a time,
   except while its specialist works. Chosen: with a maximum of 1 it is the old loop.

## Decision

1. **Who may start beside whom** (`session/beside.ts`): both are ready; neither needs the other's result, directly
   or through others; each names the files it will change and they share none. A folder counts for all
   in it, a pattern for its folder, and package and lock files for each other. A deploy and a data migration
   run alone, and so does a task that names no file.
2. **The files** come from the plan, from New tasks of the agent and from Chat (`task.files`). They only decide what starts
   together. What a run really changed decides whether its work fits (item 4).
3. **Copies.** In a folder, a task that has another beside it works in a temporary copy of the folder as it is when
   it begins, with what `.gitignore` names. Its result goes into the folder in one step, and each task keeps its own undo. What the history does not hold comes in as well: what `.gitignore` names, files too
   big for it, a repository inside the folder. Where the person changed one that `.gitignore` names meanwhile, theirs
   stays and the task's report says so. A new Python environment works only where it was made, so it is left out. A
   folder over 20,000 files or 500 MB is not copied: its tasks run in turn. A task of a repository project
   has a copy and a branch of its own already.
4. **A clash** (the same lines changed, by another task or by the person): nothing of the later one goes in. It
   is done once more in the same session, alone, from what is there now; no try is counted, and the
   log and the Timeline say which files and what the first try cost. A run that was stopped or never finished is not
   done again: the line says that its work was not added.
5. **One limit.** A model call starts only while it fits beside what the calls under way may still cost, so together
   they never pass the session's budget. Each call may take its part of the room, and what one task spends lowers
   what the others may spend, so the share kept for reviews stays. A task joins only if the budget has room for its estimate as well.
6. **Reviews stay one at a time**, and a review does not hold up another task's work. The check of the task list between tasks waits until no other
   task is at work.
7. **Stop** reaches every task at work, and each has its own line. When one fails, the other is finished first.
8. **After a crash** the work that was done in a copy is brought into the folder at the next start, and the copies are removed. The same
   for work that could not come in because a file was open elsewhere or git failed: its copy is kept until the
   next start or the task's next run. Work that no longer fits is not added, and the session's end says so.
9. **The maximum** is a setting per project, "Agents at once": 2 at first, 3 at most, 1 for never.
10. **It is shown before and while it happens**: the plan says "at the same time as", the Timeline gives such
    tasks one number, and the session's page, the phone and the bar name every task at work.

## Consequences

- Planned files are a guess. A wrong one costs a second try, never somebody's work.
- A cancel takes a task's work out though another one joined after it, when that one worked beside it and so did not
  build on it. A file that both made stays for the other.
- A task made before this decision, or by hand without files, runs alone.
- Docker's memory is not looked at: only full reviews and commands use it, and reviews are serial.
- A subscription's allowance is used up faster while two work, not more of it.
