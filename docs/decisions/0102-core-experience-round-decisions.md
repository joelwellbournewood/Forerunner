# 0102 — Core-experience round: the design target, the person's task actions, Stop now, the calibration, and no Docker bypass

Date: 2026-11-01
Status: accepted

## Context

The owner reported that the app "does not work for a person and is not intuitive" after U-001
to U-088 were fixed one ticket at a time, and approved a plan
(`docs/status/handoff/NEXT-SESSION.md`): build a bench on the real daemon and UI, walk the core
journeys hands-on, write a design target, then fix by area. The walks (2026-11-01, stand-in
model, no API key that day) produced `docs/design/core-experience.md`. Its synthesis named four
choices for the owner. The owner asked for action, not another round of questions, so they are
decided here and can be reversed by a later ADR.

## Decision

1. **The design target.** `docs/design/core-experience.md` is the target for the fixes of this
   round. On what a person sees (screens, actions, wording, how a session behaves) it wins over
   the spec's requirement list until the owner says otherwise; the spec still governs limits,
   budgets, enforcement and security.

2. **The person's task actions.** The Tasks tab offers the per-status actions of the design
   (§3.5: Make ready, Edit, Change what it waits for, Pause, Resume, Stop, Try again, Answer,
   Redo, Reopen, Cancel). Mark failed, Send to review, Mark done and Needs me are no longer
   person buttons: they led to states nothing processes or that the person could not explain.
   The underlying transitions stay in the state graph for agents and the daemon. Closing a task
   without a review is offered only on its Inbox card, labelled "Mark done anyway", confirmed,
   and recorded with the reason "accepted without review".

3. **Stop now keeps what was written.** Stopping a running task at once returns the task to
   Ready and leaves the files it wrote in the project's folder. Nothing is rolled back: the
   workspace commits a baseline before every run (U-037), so the person can see and undo the
   change, and the next attempt starts from what is there.

4. **The monthly critic calibration** runs as the critic agent, never holds the person's agent
   or blocks Start, is skipped while no model is configured, and does not run on the day an
   install first sees its schedule (it runs on the next due date).

5. **No Docker bypass on the wait card.** The design's "Run with a light review" option on the
   Docker wait card is not built. ADR 0101 records the owner's decision that full-review (tier
   2+) tasks run only in the Docker sandbox so reviews can be comprehensive. The card offers the
   steps to set up Docker and Cancel task. A person can still choose a task's review level when
   creating or editing a task, as New task allowed before; the choice says what it means
   ("Light review: the critic reads the work, nothing runs in isolation").

## Consequences

- Fixes are judged by a fresh agent walking the journey on the bench against the design, with
  tests at the boundary the person uses (`docs/maintainers/validation.md`).
- Tests that asserted the removed buttons change with the design, and the change is named in the
  commit; no test is weakened to pass.
- A person without Docker sees full-review tasks wait with one card and plain steps, as in ADR
  0101; the rest of the plan goes on.

## Alternatives considered

- Ask the owner each choice first: the owner asked for action, and each choice is reversible.
- Build "Run with a light review": it contradicts ADR 0101, the owner's explicit decision.
- Roll back a stopped task's files: it loses work the person may want, and the workspace
  baseline already makes the change visible and reversible.

## Amendment 2026-11-16 (ADR 0118, d1109-starts-engine S-9): point 2, the Tasks tab's actions start nothing

The owner's decision D6 of 2026-11-09. Make ready, Resume, Go ahead without, Reopen, Redo and Try
again on the Tasks tab, and New task when ready, make the task ready and prepare it: it joins the
running session if its promise has room, else it waits for the person's next Start. Each action's
line says so after its own sentence ('"X" is ready again. It runs at your next Start.'), and its
dialog's explanation too ("Ready to run: the running session takes it if it fits, else your next
Start."); none says a session will pick it up.

## Amendment 2026-12-14 (U-111, step 3 'step3-overview'): four rough edges on the main screens

Seen with the real model on the owner's project; each changes what a point above shows, not what
it decides.

1. **Point 1, the Overview shows a waiting plan once** (W8j-lce-plan-answer). The banner above
   the tabs says "Waiting for you: approve the plan." with **Open the plan**, which opens that
   card in the Inbox (`/inbox#card-<id>`; before: **Open** to the whole Inbox). The Overview's
   **Needs you** leaves that card out while the banner shows it (`needsYouCards`, the card
   `GET /projects/:id/intake` names); before, the same plan was listed again with **Answer**.
   Home's Needs you, which has no banner, still lists it.
2. **Point 1, Your files names the folder** (W8j-lce-folder-id). The Overview's Your files and
   the Files tab show the folder by a name the person knows: "Atlas's folder" for the folder
   Forerunner keeps (its path ends in the project's id), or the folder's own name for a folder
   the person linked. The full path is on hover, in **Copy path** and in **Open folder**; where
   the clipboard refuses, the path is shown to select. A repository project's copy, a task's
   folder and the Local only folder keep their paths.
3. **Point 2, a pause no answer lifts offers Open Settings** (W8j-lce-captask-answer). A task
   paused at this month's cap, the project's budget or the subscription's share has a card that
   offers only **Open Settings** and **Cancel task**. Its row and drawer offer **Open Settings**
   (to the same place the card links: Settings, or Other settings for the project's budget),
   **Edit** in the drawer, and **Cancel**; before, **Answer** opened a card with nothing to
   answer. The daemon names the link on the row's blocker (`blocker.settings`, from
   `outerLimitHold`); a card that asks (the task's own budget, the question after a pause that
   got no further) keeps **Answer**.
4. **Point 3, Stop now says the finished work is kept** (W8j-lce-stopkept-words). When Stop now
   cuts a task whose work is finished and kept for its review (ADR 0112's review-only pass), the
   session's log line and its result say so in the words a restart's Update uses: 'Stopped by
   you during "X". It keeps its work on this computer; your next Start reviews it without
   running it again.' and '"X" keeps its work on this computer; your next Start reviews it
   without running it again.' (with the pull request when its push opened one). Before, they
   said only "It is ready again." and '"X" is ready to continue.', as for a task whose work was
   cut off. A task cut off while it worked keeps the old words. The Tasks row still reads
   "Ready", and chat's facts still list it under "Not reached" (open, W8j-rvcr-readyopenpr).
