# 0131 — After a crash Forerunner starts itself again, and an amount reads the same everywhere

Date: 2026-12-23
Status: accepted

Deciders: the agent, for the owner's plan of 2026-12-22 (Part 1, W5 and W6 in
`docs/status/handoff/NEXT-SESSION.md`). Amends ADR 0029 and 0128.

## Context

Step 4's walk with the real model stopped the background service on purpose. The desktop app said
"Use Open in the tray to start it again", but Open only showed the window that was already there, and
Retry in the window called a service that was gone. The interrupted session's own page had no way on.
Its Docker container kept running (F101, F102, F103).

The same walk read its amounts on every screen. One review was $0.11 in the session's log and $0.10
on the task (F113, F123): the log shared the session's total out over its lines so that they added up. A
paused task was promised at "about $0.01" right after the person had given it $0.30 more (F124). A
stopped answer cost only what it had read (F95). A limit that had been passed was "about to run out"
(F128).

## Decision

1. **A crash is repaired, not reported.** When the background service ends by itself, the desktop app
   starts it again and says so. Twice in a row at most: a service that does not stay up for 30 seconds
   is left stopped, and the app says that it keeps stopping, that finished work is kept, and how to try
   again. Open in the tray always leads back: with no service it starts one. A service the app had only
   attached to (the app was closed hard and opened again beside it) is repaired the same way; one that
   stopped on purpose removes its `daemon.json` first and stays stopped. The restarts an update or a
   rollback asks for are counted apart, so neither uses up the other's.
2. **Nothing is spent by itself after a crash.** The session that was cut stays "Interrupted"; its page,
   the Inbox and the project's row on Home offer the same **Continue**, with what is left of its budget, while anything it had
   promised is ready. Pressed twice, it is one start: a session takes all that was left, so a second one in
   line would spend it again. While it waits behind another project's session the page says so, with Cancel.
3. **Its sandboxes are ended.** Every container and network carries the name of the install that made it: a
   random id kept in its data folder, with the folder's path. The path alone is not enough, because two
   computers can share one engine and keep their data at the same place. The first time the engine answers
   after a start, those of this install that this process did not make are removed; when the engine refuses,
   it is asked again before the next plan. Another Forerunner's are never touched.
4. **An amount is rounded once and reads the same everywhere**: in a log line, beside it, on the task, in
   Costs. Where rounded figures then add up to another total than the one shown, a line says so. This
   replaces ADR 0128's rule that a log's lines share out the session's total.
5. **A limit is told as it is.** One that was passed says what is spent of it, and that a step already
   running is still paid only when that is how it was passed, not when the person had lowered it. The Start dialog says what is left of the month and of the
   project's own budget, and which of them ends the session first.
6. **A paused task that already passed its estimate** and was given more budget is priced at as much again as
   it took so far, within what is left. A budget of its own is the condition: without one, the estimate is
   all there is.
7. **A stopped answer is counted with what it had written.** The provider names the output only at the end, so
   it is counted at four characters a token, as before every call.
8. **What an agent was in the middle of is kept.** Before the paid part of a run the task is marked as
   running. A task still marked at the next start had its run cut: its files are kept as work in progress
   (a commit on its branch, or in the project's folder), the log and the Inbox say so, and its next run is told
   which files were half done. Left as they are: a branch another program had moved, a push still held
   and a git step that was cut half way.
9. **Continue goes on with what it names.** Continue on a session takes the rest of that session's tasks
   and of its budget, and an amount the person types counts instead. Continue on a paused task's card
   goes on with the session it paused in: the task, the rest of what that session had promised, on what
   it had left and the amount on the button. Other ready work waits for a Start of its own.

### Amended 2026-12-23: what the person is told, after the walk through the app

A second walk with the real model, crashes included, found 20 points. The ones that change a rule:

10. **What waits for the person's Merge is said where they look for what waits.** The Inbox says it under
    **Needs you**, one line per project, and never "Nothing needs you" beside it. It is no card and is not
    counted: a Merge has no hurry. The session's Update and its page say it too.
11. **A suggestion says the agent's own reason first**, and what its check noted apart from that. An answer
    that came too late says so and why ("Too late: an agent has started on ..."), and is no decision.
12. **Switching a project to automatic merging takes along what already waits** for the person's Merge, and
    the question before it names those pull requests. Work with a failed check, a conflict or a change after
    its review stays the person's.
13. **Changes lists a take-out and a put-back**, and files a setting that is for all projects under none.
    Merges are the Overview's and the Timeline's.
14. **A Continue with nothing of its session left says so** and names the work that is ready for a new
    session.

## Consequences

- A list can differ from its total by a cent or two, and says so. Before, every figure added up and none
  was certain to be the same on the next screen.
- A crash that comes back more than 30 seconds after each start is repaired each time. No session runs by
  itself then, so it costs nothing, and the shell's log has every one.
- A container left by a version before this one has no install name and stays until the engine or the person
  removes it.
