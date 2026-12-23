# 0130 — Accepted work joins the project by itself, and each task starts from all of it

Date: 2026-12-22
Status: accepted

Deciders: the owner (D7 and D8 of 2026-12-22, `docs/status/handoff/NEXT-SESSION.md`): work that
passes its review joins the project and the next step starts, without waiting for the person; steps
run one after another until that is reliable. Amends ADR 0058, 0106 and 0111.

## Context

In step 4's book-swap project seven accepted tasks sat in seven open pull requests. Each had started
from the same main, so each added its own `swap/CHANGES.md`, and after one merge the others all
conflicted (F106). A reviewer task saw none of the pages it had to read (F90). A redo of one task
rewrote three others without a word (F82). A press on Merge was refused because "#79 changed after
the review", though the person had accepted that very version (F107). "Take this work out" gave up
where later work touched the same lines (F111).

Only tasks named in `depends_on` were started from each other's work. The planner names a dependency
where one task needs another's result; it does not know that two tasks will write the same file.

## Options

1. **Rebuild every open pull request after each merge.** A rebuild that conflicts still needs
   someone, a rebuilt branch needs its checks again, and a reviewer task still sees too little.
2. **Rules for shared files** (keep both additions, or write them at merge time). Works for a change
   log, not for a navigation bar or a style sheet.
3. **Start each task from the project with all accepted work in it.** Chosen: two tasks never write
   the same new file apart, because the second one sees the first one's.

## Decision

1. **Accepted work joins by itself.** A project with no choice of its own merges after the review;
   "You press Merge" stays a choice in Settings, and a project where it was chosen keeps it. The
   Overview says which one is in force. A person whose projects are older than this change is told
   once, in the Inbox, which projects now join work by themselves and how to keep pressing Merge.
2. **A task starts from everything accepted.** Its branch starts from main with every accepted,
   unmerged task of the project on that repository in it, whether or not it depends on them. The
   task keeps their ids (`task.builds_on`), and "builds on" means that list and `depends_on`
   together, everywhere: the order of merges, rebuilds, the words on the Overview, a take-out. Its
   brief says what is there, and which accepted work is elsewhere (a pull request the branch could not
   take in), so that it is not written a second time.
3. **Main moved meanwhile** (someone else's push, an older pull request): main is merged into the
   branch. With checks, they must pass on the result. With none, the work goes in when what main
   gained touches no file of this task (a file that was renamed counts under both names), and
   otherwise waits for the person, who is told which files.
   What a branch holds is looked at again right before **every** merge, by the session, by the app on its
   own and by the person's press: work underneath that was closed, redone, or taken out of main since
   never goes in on the back of this one. A look that fails lets the merge wait.
4. **A redo leaves the others alone.** While a task is redone, what builds on it stays as it is and
   does not merge. Once the redo is accepted, each is brought onto it: the review counts still when
   its own change is the same, and a conflict is asked about. The question before a redo names them.
   Cancelling the redone task takes its work out of them, as before.
5. **The person's accept is a review.** "Mark done anyway" and "Accept the work" pin the commit that
   the person accepted, in the same step, so Merge compares with that one: the version in the task's
   folder, and GitHub's only when the folder holds it.
6. **Take this work out** names every later task that changed the same files, not only the ones that
   depend on it. When git cannot undo it alone, nothing is changed and a card in the Inbox asks whether
   an agent should take it out by hand: a yes adds that task, with what the later work needs kept.
7. **A check is compared with before the task.** When a project's check fails, Forerunner runs it on
   the project as it was at the commit the task started from. One that failed there in the same way is
   told and is not held against this task; one that got worse, or that the task was made to repair,
   still is. **Any doubt counts against the task**, as every failure did before: the same tests (by name
   and file) must fail, as often, for reasons already given then, and the run must have ended the same
   way by itself. The copy stands outside the project, with a sandbox and a repository of its own;
   where it would not be the project as it was (a submodule, a dependency the task changed), nothing
   is compared.
8. **The review sees what ran.** A run that stops part-way hands on its report and the commands it ran
   with what they answered, to the next run of the task and to its reviewer; only the report of the last
   run was read before, and work was sent back for output the app had on record.
9. **A task's limit is one the person wrote.** The planner's own guess of a limit is dropped: the app
   already limits what a task spends, and a limit of $0.30 nobody had asked for paused a task twice.

### Amended 2026-12-23: a take-out is whole, and says first what it will do

The walk through the app took out work that had been redone: only the redo's line went, and the row said
"Taken out". In a folder, half of a work stayed and the row said the same. The question before it promised
what did not happen.

- **The question looks first** (`TaskTakeOut.look`, nothing changes): it says whether all of the work comes
  out, which files stay and why, or that it does not come out by itself, and then offers the agent's task
  right there with about what it costs.
- **A redone task goes whole**: its merge record keeps the merges before the redo (`earlier_merges`), and
  one pull request takes them all back.
- **What stays is said on the row** ("Partly taken out of the folder", `folder_left`), and no copy of a
  version is left among the person's files.
- **Work an agent took out by hand reads as out** (`task.taken_out_by`).
- **Put it back works on GitHub too**, by a pull request that reverts the take-out.

## Consequences

- A pull request shows its earlier neighbours' changes until those merge; its description says so.
  In "You press Merge", pressing the last one merges the ones before it, in order.
- Where a website is published from the repository's main, accepted work goes live by itself. The plan's
  card says so beside **Approve and start**, and so does the setting that turns merging back to the person.
- An accepted task the person does not want has to be closed or cancelled; the ones after it are then
  rebuilt without it, and say so.
- A task in the person's own folder already starts from all earlier work (ADR 0127); nothing changes.
- Side by side (D8) comes later and needs its own rule for where each step starts.

### Amended 2026-12-23 ([ADR 0132](0132-what-is-already-there-is-read-and-chance-sends-nothing-back.md), items 5 and 6)

Before a failed check is compared with the project as it was before the task, it runs again on the very same
files; a failure of old tests that passes then is told, not held against the task.
