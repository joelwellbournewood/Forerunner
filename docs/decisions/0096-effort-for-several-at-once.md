# 0096 — Effort for several agents and specialists at once

Date: 2027-01-02
Status: accepted (extends 0072)

## Context

`model.settings.set` changes one field of one agent mode or specialist. Changing the effort of
everything took a dialog per row (U-022).

## Decision

- A command of its own, `model.effort.set { targets, value }`: `"all"`, `"specialists"` or a list.
  One write, one change card, one change log row, one undo that gives each its own value back.
- A specialist whose registry file allows less gets its highest allowed effort, and the sentence
  names it. `model.settings.set` still refuses there: a person who picks one row wants to know;
  one low limit must not stop the other nine.
- An unknown name refuses the whole change; nothing is half done.
- Settings → Models has a box per row and one for all. The critic's rows have none (spec H).

## Consequences

- "Set everything to high" can leave some specialists lower; the sentence says which.
- After one change for all, every row counts as set by hand and no longer follows the effort
  table; "default" for all puts them back on it.

## Alternatives considered

- Several `model.settings.set` in one plan: as many undo entries as rows, and the first limit
  refuses the plan.
- Every field, not only effort: nobody asked, and a model or token limit for all is rarely meant.
