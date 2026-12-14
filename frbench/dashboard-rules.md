# How I keep the Forerunner dashboard

The page answers three questions for the owner, in this order: where are we, what is happening
right now, and what do you need from me. Everything else is detail below those answers.

## The page has fixed parts, each with one job

1. **The answer** (one sentence, at most 35 words): which step we are on, what that step is
   doing, and the hand-over date. Rewritten at every update, never extended.
2. **The figures** (five tiles): step 3 progress (done of total), hand-over date, work left
   (an estimate, labelled as one), real-model money spent (measured only), and the weekly
   allowance (the owner's last reading, or "no reading"). A tile holds a figure and one short line.
3. **Right now** (at most 5 short lines): what is running, since when, and what comes next.
   Replaced at every update. It never keeps lines about things that have finished.
4. **What I need from you**: only open asks. A question the owner answered, or one whose
   date has passed, comes off.
5. **The plan** (the five steps and the owner's turn): one line each, with a status and dates.
6. **Step 3, item by item**: one table row per item, with a plain description of what a person
   sees, a status pill and a date. An update changes a pill and a date, and at most one short
   "what changed" line when an item is done. Rows are not rewritten as stories.
7. **How the app stands**: one row per thing a person does, with what was seen for real and
   what changed since. A row changes only when something is tried for real or fixed.
8. **What is set aside**: a short paragraph and a link to the ranked list.
9. **Log**: one line per day, at most 30 words, collapsed. This is the only place for history.

## Writing rules

- Plain words a person who never saw the code would understand. No internal codes in sentences;
  item codes go only in the small grey code column.
- One idea per sentence, about 20 words at most. No running narrative ("then ... then ...").
- Times are UTC and only where a reader needs them: the "Updated" stamp, the Right now box, the
  date column, the log. Run `date -u` before writing any time.
- Money: only measured figures, with the time read. Estimates are marked "about" or "estimate".
- Say what is true now. Delete lines that stopped being true; do not add a correction after them.

## At every update

1. Run `date -u`.
2. Re-read the whole page.
3. Rewrite the answer, the figures and Right now from the sources: the status notes
   (/tmp/frbench/status-notes.md), docs/status/handoff/NEXT-SESSION.md, `git log`, the CI
   check runs (`gh api .../commits/<sha>/check-runs`) and the workflow journals.
4. Change only the pills, dates and one-line results in the item table. Add a log line for
   the day if something finished.
5. Remove anything finished, answered or no longer true from Right now and What I need.
6. Check the page is no longer than before, unless a new item was added to step 3.
7. Publish to the same address, then note the version in the status notes.

## Restart the page when

an update would break these rules, or the owner says it is hard to read. Build it again from
the sources, not from the old page.
