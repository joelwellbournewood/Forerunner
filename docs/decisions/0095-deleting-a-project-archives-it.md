# 0095 — Deleting a project archives it

Date: 2027-01-02
Status: accepted

## Context

There was no way to delete a project (U-021). The row already had a status `archived`, used only
by the undo of `project.create`, and several places (schedules, browser allowlists, session
starts) did not look at it.

## Decision

- "Delete" in the app, chat and voice runs `project.archive`: medium risk, so it takes a yes, with
  an undo. `project.restore` brings it back. Nothing is erased: costs, decisions and the audit log
  refer to the project, and a mistaken delete must be recoverable.
- A deleted project leaves the project list, chat and the Inbox. Its mirror, handover and allowed
  sites stop at once. No session starts in it and no command acts on it.
- It is refused while a session is running in the project, and for a project that is another
  human's on a shared state.
- It keeps its name. Creating a project with that name says so and offers the choice.
- `GET /projects?status=archived` feeds "Deleted projects" on the Projects page.

## Consequences

- Deleting frees no disk space and does not touch repositories or files. Erasing a project for
  good is a separate decision, not made here.

## Alternatives considered

- Erasing the rows: loses the spending history the budgets are checked against, and cannot be
  undone.
- Renaming a deleted project to free its name: the restore would have to guess the name back.
