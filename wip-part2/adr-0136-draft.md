# 0136 — Steps run side by side when fixed rules allow it; everything around the work stays one at a time

Date: 2026-12-24
Status: draft

Deciders: the owner (D8 of 2026-12-22): the app decides, by fixed rules; the person sets only a maximum.

## Context
One session does one task after another (`SessionRunner.start`, one loop). The slow part of a task is the
specialist's run. Claiming, joining the result, the review and the merge read and write what all tasks share.
In a folder a run works in place; two runs there would read each other's half-done files.

## Options
1. Several sessions at once: several limits, claims and Stop buttons for one press of Start.
2. The planner model says what runs side by side: wrong once is a broken page.
3. One session, several tasks at work: the loop's body becomes a turn, and only one turn moves at a time,
   except while its specialist works. Chosen: with a maximum of 1 it is today's loop, line for line.

## Decision
1. **Who may start beside whom** (`besideOf`, a pure function): both tasks ready; neither waits for the other,
   directly or through others; each names the files it expects to change and none is shared (a folder counts for
   all in it; a task that names none runs alone); not two tasks that install packages or need the whole folder
   (checks only, a migration, "clean up"); neither is a try after a clash.
2. **The expected files** come from the plan (`files` per task, asked of the planner), are shown, and are checked
   afterwards: what a run really changed decides, not what was expected.
3. **Copies.** A task that has another beside it works in a temporary copy of the folder as it was when it began (a
   repository project's tasks have their own copies already). Its result goes into the folder in one step when
   nobody writes there, each file only as it was left (ADR 0127 item 5).
4. **A clash** (same lines, or a file one removed): nothing of the later one goes in; it runs again once, alone, from
   what is there now, and the timeline says why. What the first try cost is shown.
5. **One limit.** A turn starts only if what the others may still need fits too.
6. **Stop, Pause, messages** reach every task at work; each keeps its own line, clock and cost.
7. **The maximum** is a setting per project, 2 at first, at most 3, 1 = never. With Docker at its memory line, or a
   subscription that is past its share, one at a time.
