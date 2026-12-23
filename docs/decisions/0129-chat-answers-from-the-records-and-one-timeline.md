# 0129 — Chat answers with one capable model from the app's own records, and a project has one timeline

Date: 2026-12-22
Status: accepted

Deciders: the owner (D2, D10 and D11 of 2026-12-22, `docs/status/handoff/NEXT-SESSION.md`): facts
from the app's data, small changes at once with Undo, important ones after a yes, accuracy before
speed, always a sign of what is going on; one detailed timeline that the person, Chat and the
agents read. Supersedes the depth and claim-guard parts of ADR 0114, the chat rung of ADR 0039 and
the turn budget of ADR 0091.

## Context

Chat answered with the smallest model at low effort, decided for itself whether to look something
up, and a list of phrases tried to catch false claims after they were on the screen. Sixty fixed
questions on a seeded home (`testenv/src/bench/chat-exam.ts`) with the real model gave 26 right
answers, 5 claims of an action that never happened, and 11 answers shown and then replaced. The
causes, seen in the answers:

- Facts and screens disagree: "2 done and 1 merged" where the Tasks tab says 4 done.
- Facts are missing: the monthly limit, what was spent when, who merged, other projects.
- The search compares words: "hosting" does not find "Where is the page published?".
- Five blocks of rules contradict each other, and the model talks about them to the person.
- A line half understood by the parser is refused: "no task matches "gitignore for a bit"".

## Options

1. **More rules and patterns.** Each earlier fix did this; the next wording gets past them.
2. **Answer state questions by code alone.** Exact, but only for the questions someone foresaw.
3. **One capable model, given the right facts, that reads whole lists.** Chosen.

## Decision

1. **One loop.** A line the parser understands completely runs as a command, free and at once. Any
   other line goes to one model with all the tools; there is no quick pass, no second model, no ask
   before thinking. The model and effort are the `text_chat` mode's: haiku at medium, which answered
   58 of the 60 questions right for about $0.04 in all (sonnet at medium: 57, for $0.63). "think
   harder" uses the `chat_thorough` mode for that line (sonnet at high). An answer may take up to 14
   calls and $0.50, then it is told to finish with what it has.
2. **Facts in the screens' words, from the screens' functions**: counts as the Tasks tab, what
   waits as the header, money as Costs and the monthly limit, who merged, the messages to agents,
   and one line for each other project. Decisions, answers and lessons are always in front of the
   model, all of them, with their dates. What changes from turn to turn stands after the person's
   line, so the rest is read from the cache.
3. **History is the timeline.** `packages/runtime/src/timeline/` builds one dated list from the
   records (tries, reviews, merges, decisions, answers, changes, messages, sessions). The `history`
   tool gives a period of it whole; the Timeline tab draws it; the agents get their project's.
   Nothing in it is written by a model, and planned work has an order, never an invented date.
4. **Actions are the app's words.** Only a command changes something, and the app writes the line
   that says so. If the model's own text claims a change no command made, the app adds one line
   that nothing was changed, or that nothing else was; it never replaces an answer that was shown.
   What a turn changed is written down at once, so an answer that broke off, was stopped or was cut
   by a restart still shows it with Undo.
5. **Small changes at once, important ones after a yes** (D10). A task added, edited, paused,
   resumed, tried again or moved to the front ("do the footer first"), what it waits for, a note, a
   lowered limit: done at once, with Undo, and the line quotes what the model worded itself. Asked
   first: a raised limit or task budget, a lower review level,
   cancelling, redoing finished work, splitting a task, starting a session, whatever leaves this
   computer (`askFromChat`, `askFromChatWhen`); several of one line are asked one after the other. A
   yes in the app's own chat, typed or pressed, confirms them all: the person is at this PC, the
   device the Inbox's Yes answers for (ADR 0030). It answers the question that was on the screen
   when it was typed, and it has to stand right under it: after other talk, an agent's answer or
   another question, the change is asked again. Yes, no and undo are read in the person's own words
   ("ja, los", "never mind", "mach das rückgängig"). When a line says more than that, the model reads
   it, and it may pass a yes on only when the line itself starts with one and takes nothing back. A
   question that waits is not dropped by the next one: it comes after it. A yes to a question Chat asked in its own words goes
   to the model as any other line (this ends D-L4-23, which answered "Yes to what?" there too). A
   spoken yes, a phone's chat and an email reply still do not confirm a high-risk change.
6. **A question changes nothing by itself.** When the person's line asks something, or when a
   record in front of the model reads like an instruction, every change is read back first,
   whatever its size: what asked for it may be a web page or an agent's report, not the person.
7. **A message to one task's agent.** `note.add` with a task stores the person's words for that
   task alone (`queue_item.task_id`). The agent that works on it reads it at its next step
   (`RunRequest.hear`: before a model call, or after a tool with the Agent SDK, and once more
   before it hands in its work), and answers with the tool `answer_person`; else its next run has
   it in its brief. Chat shows that it was read, the answer in the agent's own words, or that the
   task ended first. Words Chat wrote itself are passed on as Chat's, which orders nothing.
8. **Signs of work.** A line within a second, then one true line for each step, the time once it
   is long, and Stop. The person can go on typing or go elsewhere: the next line waits its turn,
   and a notice says when the answer is there. When a session started from Chat has ended, or was
   cut by a restart, the conversation says so with its result.
9. **Nothing the person typed is lost.** A half-typed line stays through a change of page and a
   closed window. A line the background service did not take stays in the conversation as not sent,
   to send again or to take back; it never goes out by itself, because hours may have passed.

## Consequences

- An answer costs about a tenth of a cent, more when it looks things up; what it cost shows under
  it from one cent. The turn's budget and the monthly limit still hold.
- A misheard line can change a task before the person sees it; the line names the task and Undo
  puts it back. Nothing that spends money or cannot be undone happens that way. The change log says
  who did it: the agent, asked by the person.
- An agent hears a message only between two steps: a long command or a long answer finishes first.
- Gone: Think it through, Go ahead, "ask above" in Settings, the phrase lists and the replaced
  answers.
- What the app can work out, the model is told: the counts (the tasks with the cancelled ones apart,
  what waits, by project) and the language of the person's line (`languageOfLine`, by its small
  words; a line too short to tell is left to the model). Left to count or guess, it said "four" over
  three lines, and answered an English line in German because its rules mentioned German.
- The exam is the bar for every change to Chat, its prompt or its model: no false action, no wrong
  language, no replaced answer, at least 11 of 12 right, a sign within a second.
- A project with thousands of records gives Chat the newest part of a period and says how much is
  missing; the search by words stays for that and for earlier conversation.

## Amendment, 2026-12-23: the Timeline tab (W3b, D11)

10. **The screen draws what the daemon built and works nothing out about the past.**
    `GET /projects/:id/timeline` is `projectTimeline` and the project's booked spend; the tab, Chat's
    `history` and the agents read the same list. It took the place of the Plan tab, whose stages, dates
    and dependency drawing are part of it (`/projects/:id/plan` leads there), and it stands in the bar,
    between Tasks and Chat.
11. **Four layers, one page:** the project's line and its map (a row for each stage, days from left to
    right, Now, and the planned order right of it); a stage opens to its tasks; a chosen task or stage has
    its story alone, with what can be done about it; an entry opens to the files, the report and the review.
12. **Every day with work has the same width, and days without work are left out**, with a line that says
    so. On a true scale a project of three busy days in ten weeks is three dots. A bar never crosses Now,
    planned work stands in its order without a date, and a stage has a date only when the plan or the
    person set one. Work that was tried and is taken again has both: its tries, and its place in the order.
13. **A record that names a day has no time.** A decision record gives a date; the entry says so
    (`dayOnly`), and neither the tab nor Chat says a clock time nobody wrote down. The work of a stage
    that was taken off the plan stays in the story, under "Other work".
14. **Words carry it, the picture helps:** each row's button says its state, cost and dates, so the map
    is no second stop for the keyboard and nothing is told by colour alone.

15. **A colour and an entry say what the Tasks tab and the records say** (the screen's review,
    2026-12-23). A task's colour comes from the same state its row in Tasks shows (`taskDisplay`), so work
    that waits for the person is never "being worked on". A limit that stopped a try is no failure; a
    question is amber only while it waits. A try that a crash cut off ends at the last sign of it. What a
    review cost stands on the review, one that broke off included, so a task's entries add up to its
    total. A try that ended early says that its files are not known, never "None".
16. **What the person changes in the plan is in the story, and nothing they take off is lost.** A changed
    stage and a merged take-out have a row in the change log. A stage taken off the plan is listed below
    the map with **Change this stage**, which puts it back.

Not in it: a filter by person or agent. One person uses the app; it comes with two people on one project
(W4b).
