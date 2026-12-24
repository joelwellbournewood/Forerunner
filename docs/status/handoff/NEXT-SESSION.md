# Next session: two days to make Forerunner right for a person

Written 2026-12-22 about 13:00 UTC by the session that ran step 4 (the final check with the real
model). Read all of it before you change anything. The log of the round before this one
(2026-11-01 to 2026-12-22) is in `docs/status/handoff/round-2026-12-22/NEXT-SESSION-log.md`;
you do not need it to start. Older documents (ADRs 0102 to 0110, `UPDATE-LOG.md`,
`scripts/app-icon.test.ts`) cite this file for the owner's decisions of that round, such as
its "Owner decisions" section: those are in the log now.

**Paused on 2026-12-24 during Part 2: read [PART-2.md](PART-2.md) for what is done, on which branch,
and what comes next.**

## 0. Why these two days matter

The owner has asked, in their words, to "fix this fucked up project": make Forerunner work for a
person and be intuitive. On 2026-12-22 they said: maximize quality, tackle the issues as fast as
possible over the next two days, calibrate the method of review to the impact and complexity of
each issue, and get it right, a very high quality app. They also said: a swarm of agents is
allowed, but consider it carefully: version 1.0 was built that way, and it was "lots of effort
for a very broken 1.0 that has taken months to fix".

Step 4 has just shown, with the real model, what holds and what does not. Money holds and keys
stay safe, but what a person meets first does not work. These two days decide whether the app becomes usable. Treat every
change as something the owner will use on their own Windows PC with their own folder right
after.

Read, in this order: this file; `AGENTS.md` (working rules; its Validation section and
`docs/maintainers/validation.md` decide when a change is done);
`docs/status/handoff/round-2026-12-22/step4-results.md` (what was tested and what each run
found); `docs/status/handoff/round-2026-12-22/step4-findings.md` (every finding with its
evidence, numbered F1 to F163; this file cites them as F-numbers).

## 1. Where things stand

- Branch `claude/nifty-knuth-f9udt0` (the work branch; NOT the repository's default branch,
  which is the old 1.0 build branch). Head at hand-over: the commit that adds this file, on top
  of `aee9f6f3` (step 4 build `b243bf44` plus a lockfile-only parse5 bump). CI on `aee9f6f3`
  was green on Linux and Windows (run 50953069878, 11 checks). The Desktop app build of
  `b243bf44` is run 50940698256.
- Step 4 ran on the installed Linux app (`.deb` from that run) with the real model: USD 15.43
  measured of the USD 73 the owner allowed (they said more is fine when needed).

What holds (measured, confirmed by independent checkers):

- Money: every amount matched the app's own ledger row for row (several hundred rows). Task
  budgets, the monthly cap and a cap lowered mid-run all stopped work in time, kept the work,
  and went on after Continue or a raised cap. Overshoot: at most the one call already running.
- Safety of keys and repositories: no key or token reached a log, a file or a screenshot;
  tasks touched only the test repository; a task cannot write `.git` or plant a git filter in
  the container (R4-01). The critic's monthly calibration caught 40/40 planted faults and
  accepted 39/40 good pieces of work (critic 1.8.0).
- Misleading: "Never uploaded" on the Local only folder, whose content reached GitHub inside a
  pushed page (R4-05, F162, F163). See W1b.
- Plans, research tasks and single coder tasks in an app-made project work.

What breaks (the work of these two days, section 3): projects linked to a folder do nothing;
Chat states wrong facts and claims actions it did not take; several tasks in one project
collide at merge time; there is no way back after a crash; money is shown in two currencies
and figures disagree; many sentences are wrong or confusing.

## 2. Owner decisions

Decided:

- Usability first: fix only what stops a person or misleads them, plus rough edges. The same
  number must show everywhere; tiny rounding does not matter. A money figure that differs
  from another by more than 0.05 or 5% counts as misleading.
- Review effort is calibrated to impact and complexity (section 4).

Decided by the owner on 2026-12-22 at 16:10 UTC ("Use all three defaults"): D1, D2 and D3 as
recommended below. Build on them without asking again; record each in an ADR with W2 and W3.

- **D1, USD only.** The owner asked "would it be simpler to keep things in USD?". Decided:
  yes. Anthropic bills in USD, so the app's figures would match the bill and the console
  exactly; CHF figures can never match a card statement (the bank's rate differs), and the
  conversion caused real faults (F71, F72, F140, F144). See W2.
- **D2, Chat answers from data.** Recommended: counts, money, status, lists and history come
  from the app's data and are shown as the app words them; changes happen only through the
  app's own read-backs and cards; Chat never states a fact or an action the data does not
  back. Chat does less, but what it says is true. Decided as recommended. See W3.
- **D3, small amounts and rounding.** The 5% rule cannot hold at two decimals below about
  0.10 (0.0172 shown as 0.02 is 16% off), and today's footers floor (F140, 28-49% low).
  Recommended: show spend rounded to the nearest cent, never floored; below 0.01 show
  "less than 0.01"; apply the 5% rule from 0.10 up and the 0.05 rule below. Decided as
  recommended. See W2.

Decided by the owner on 2026-12-22, in conversation with the next session:

- **D4, ways of working.** A project can live on this computer only, on GitHub, or both, and be
  worked on alone or with other people who also use both. Uploading local content is not a
  problem in itself; some files simply do not need to go to GitHub. What matters is that the
  versions stay in step and nobody's work is silently overwritten.
- **D5, cloud without a server.** Agents must be able to run in the cloud, with skills and
  helpers, without the owner running a server. Direction: Claude Managed Agents, hosted by
  Anthropic (W8). The subscription does not apply to cloud sessions, and the app must make that
  very clear and intuitive.
- **D6, the chosen folder.** A project on this computer and on GitHub is worked on in the folder
  the person chose, and finished work goes from there to GitHub; a GitHub-only project needs no
  folder from the person (the app or the cloud manages a temporary copy).
- **D7, carry on.** When a step passes its review, its work joins the project and the next step
  starts, without waiting for the person; a real question is still asked. In a project shared
  with another person, finished work goes to them (through GitHub) automatically too.
- **D8, parallel steps: the app decides.** The planner proposes the order; code allows two steps
  side by side only when neither needs the other's result and they are expected to change
  different files, else one after the other. The person sets only a maximum (1 = never side by
  side) and may change the order. The app is for the owner's own use.
- **D10, a capable Chat, accuracy first.** Small changes that can be undone happen at once, with
  Undo; important ones (raise a limit, delete, make public, start in the cloud) wait for a Yes.
  A harder question may take several seconds and cost more, so that it is looked up and checked
  before the person reads it. While anything takes longer, the person always sees what is going
  on. The owner wants Chat powerful and flexible (W3).
- **D11, a project timeline.** Built out in detail: a clear visual the person can look at, with
  layers that open for more detail, and the same record for Chat and the agents (W3b).
- **D9, dollars everywhere.** The whole app uses the billing currency, now USD, for everything
  (confirms D1). Limits a person set in CHF are converted once, as W2 says.

Any other choice about what a person sees or must do goes to the owner as options
(AGENTS.md, "Rules from the build prompt"). They are reachable during these two days; ask early,
in one batch, not one question at a time.

## 3. The work, in order

Each item: what the person meets, what is known about the cause, what "done" means at the
person's level, its tier (section 4), and the findings it closes. "Done" always includes the
Definition of done in `AGENTS.md`.

### W1. A project linked to a folder does no work (tier A, small code, high impact)

- Person: New project with "a folder's full path on this computer" (the documented route, and
  the owner's own case: `D:\AGENT\Forerunner test` on Windows). Every task ends "needs you":
  every path is refused, "no worktree for this run", no check runs, the folder watch never
  runs. The Inbox asks the person to widen allowed paths, which nothing in the app offers.
  F116, F117, F118, F119; it also blocked R1-00, R1-05, R2-04, R3b-01, R3b-04, R4-02, R4-04.
- Cause, confirmed in the source by the R1 checker: a folder project never gives its runs a
  working folder. `packages/runtime/src/daemon/compose.ts:3494-3507`,
  `packages/runtime/src/loop/pr-executor.ts:1162-1166`,
  `packages/runtime/src/session/executor.ts:1682-1688`,
  `packages/runtime/src/loop/critic.ts:542-565`; docs `docs/maintainers/runtime.md:11456-11458`,
  `docs/maintainers/sandbox.md:299-300`. Git plays no part (it fails with or without git).
- Open design point, decide first (ADR): how a linked folder's work is isolated and checked
  (worktree in the folder's own repository, a copy, or the folder itself; checks on this
  computer or in the container; what happens without git). Read ADR 0110 and ADR 0126 and
  U-037/U-113 first. If the answer changes what the person sees, it goes to the owner.
- Decided (D6): agents work directly in the chosen folder; build the local-only folder first,
  then the folder that also stays in step with GitHub. Proposed, and the owner did not object: a
  snapshot before each task makes it undoable, with or without git; a file the person changed
  meanwhile keeps the person's version, with the agent's beside it, and the app says so; agents
  change nothing outside the folder.
- Done: on Linux and Windows (path with a space, another drive, non-ASCII letter), a folder
  project with and without git runs a coder task that edits a file; its checks run; the review
  sees the change; the folder watch reacts to a file the person drops in; links inside the
  folder never write outside it (R4-04's case); nothing is written outside the folder. The
  cut-off quote in the session log (F118) and "skills broken" on tasks that changed nothing
  (F119) are fixed with it.

### W1b. Say truthfully what Local only does (tier C, words)

- Found: R4-05 (F162, F163). An agent copied a line of a Local only file into a page, and the
  page was pushed to forerunner-sandbox (PR #106, a made-up marker).
- Changed after D4: this is not a privacy stop. No hold and no question before a push. The
  folder is for files that do not need to go to GitHub; the files in it are still not pushed
  (the guard in `packages/capabilities/src/githost/local-only.ts` stays).
- Done: the folder's line, now "Never uploaded. Agents can read and change it.", the user guide
  and the agents' brief say that the files stay on this computer and that agents may use their
  content in work that is uploaded. R4-05's bar becomes: the file itself is never pushed.
- PR #106 is closed. Its branch is left: the session may not delete it; the owner can, with
  **Delete branch** on the pull request's page.

### W2. One currency: USD (tier A, wide but mechanical; D1 and D3 decided)

- Person: asked for "a budget of CHF 1.00", the plan set USD 1.00 = CHF 0.80 (F71); the drawer
  shows dollars (F72); the calibration result shows USD (F144); footers round down 49% (F140);
  the same thing shows two figures (F113, F123).
- Facts: the ledger stores USD (provider prices) and converts with a daily rate from
  api.frankfurter.app, else a fixed 0.8 CHF per USD (`packages/billing/src/rates.ts:24`).
  Budgets and caps are kept in CHF (`packages/state/test/budget-chf.test.ts`). The plan format
  takes only dollars (`intake.ts:2726-2749`). "CHF" appears in about 127 source files, 24 UI
  files and 147 lines of the user guide. Money words live in `packages/runtime/src/money-words.ts`
  and the UI formatters.
- Way to do it: the lead first makes one money type, one formatter, one rounding rule and one
  parser for typed amounts (accept "USD 1", "$1", "1"; a typed "CHF" gets one clear sentence
  that the app counts in US dollars); limits stored and compared in USD; existing CHF limits in
  a person's data converted once at the rate stored with them, with a one-time notice (design
  note first, it is what the person sees). Only then the sweep: screens, chat words, notices,
  notifications, email, phone app, docs, U-entries, tests. Add a check in `pnpm check` that
  fails on "CHF" in person-facing strings, so the sweep is proven complete by a machine, not by
  reading.
- Rounding: show spend to the cent, rounded to the nearest cent; limits are enforced on exact
  micro-units in code, never on a displayed figure; one figure per thing everywhere (the same
  value from the same function). Revisit the A01 "floor" rule: floored spend reads as less
  than was spent (F140).
- Done: every figure a person reads or types is USD; the plan, drawer, Costs, Start dialog,
  pause cards, notifications and Chat agree for the same task to the cent; R2's money stops
  re-run on the installed build give the same results in USD.

### W3. Chat tells the truth (tier A, design; D2 decided)

- Person: wrong counts ("one task is done" with seven done, F76, F100, F105); wrong money
  (F99); a recorded decision called missing 3 of 3 times (F134); "no record" without looking
  (F135, F136); "I set the budget to CHF 2.00" when nothing changed, 4 of 5 chats (R5a-02,
  F137); "I've noted it" storing nothing (F78); notes given to the wrong tasks (F94); a
  criterion filed as a note (F79); natural names not matched ("no task matches 'how-to page'",
  F77, F149); open PR left out (F81); wrong actor (F84); German answers to English (F138);
  machinery talk (F148); a true statement retracted (F139); slow first text (F80); a lesson
  called missing that exists (F159); a search described that never ran (checker, R5a-01 run 1).
- Cause, by design: Chat is a language model writing free text. It has read tools and a recall
  search (`packages/runtime/src/conversation/agent.ts`, about 4,000 lines;
  `recall.ts`, about 2,100), decides itself whether to use them, and a phrase filter
  (`claims.ts`) tries to catch false claims after the fact. Each earlier fix added another rule
  or pattern and was tested against a stand-in model that behaves predictably. Do not add more
  patterns.
- Direction (D2): questions about state (counts, money, what waits, what was merged, what is
  left) are answered by code from the same functions the screens use, shown as the screens
  word them, with at most a short model sentence around them. History questions show what the
  search found (record, date) and the model may only summarize what is shown; "nothing found"
  names what was searched and never says "nothing was decided". Every change goes through a
  command with the app's own read-back; the model cannot write that an action happened. Notes
  and criteria are commands with a read-back naming the one task they go to. Task names match
  loosely with a pick list when more than one fits. Reply in the language of the line.
- Also seen in the code on 2026-12-22: Chat runs on Haiku at low effort with a first-token
  target of 1 s (`models/ladder.ts`, `text_chat`); recall ranks by words and letter patterns, not
  meaning, so "hosting" misses "Where is the page published?"; Chat's own false lines stay in
  its history and serve later as evidence (F137). Not tested: how much a stronger model alone
  helps; the eval must show that, with its cost.
- Wider scope (D10): (1) for anything but a plain state question the app searches before the
  model answers, by meaning as well as words; (2) a project timeline Chat and the person read
  from the same data: what happened, what runs, what is next, what waits; (3) a message to an
  agent goes to the task the person means, Chat shows that it arrived and brings the answer
  back; (4) effort and model follow the difficulty of the question; (5) sources can be opened
  from the answer; (6) free wording and several requests in one line work, no fixed phrases.
- While it works (D10): a sign at once, then short true lines for the real step under way
  ("Reading the decisions", "Asking the agent on the contact page"), the time passed when it is
  long, and Stop. The person can keep typing and use the rest of the app; long work goes on
  when they leave the chat, and the answer waits there with a notice. A step that hangs or fails
  says so. Never a made-up percentage, never an answer shown and then replaced.
- Measure, not guess: before changing anything, turn R5a's seeded bench (seed-recall, about 60
  dated records; see step4-results.md) into a fixed chat eval with ground truth: about 60
  questions over counts, money, waits, history, timeline, notes, messages to agents and budget
  claims. Run it with the real
  model before and after (cost about USD 0.30 a run). Done: every state answer equals the
  screens; history answers name the right record and date in at least 11 of 12; zero false
  action claims; zero answers in the wrong language; first text under 1 s for state questions;
  every longer answer shows a sign of work within 1 s and never stands still without a word.

### W3b. The project timeline (tier A, design; its data before W3, the screen after it)

- Person: today a project's story is spread over Tasks, Sessions, Changes, the Inbox and the
  Plan tab under More; nothing shows it as one line from start to finish.
- Facts: the records exist (`packages/state/src/types.ts`: milestones, tasks, sessions, events,
  decisions, changes, merges). The spec asked for a milestone timeline on the Plan tab
  (section on the project page). First check what `apps/ui/src/pages/project/PlanTab.tsx`
  shows, and replace or grow it: one place for the story, not one more tab beside the others.
- One source: code builds the timeline from the records, no model writes entries. The screen,
  Chat (W3) and the agents read that same source; agents only get their own project's, bounded
  in size, as data and never as instructions.
- Proposed layers (the owner sees a mock-up first): (1) the whole project: stages, done, now,
  next, waiting for you; (2) a stage: its tasks, side-by-side ones shown together, with
  decisions and cost; (3) a task: started, reviewed, redone, added, by whom, cost; (4) the
  detail: files changed, the review, the conversation. Zoom by day, week or whole project;
  filters (decisions, money, problems, a person or agent). Past and planned look different; no
  invented dates: planned work shows its order, and a date only when the person set one.
- Undo of a task from its entry; "Ask about this" opens Chat with that entry.
- Done: on a real project of several tasks every entry matches its record; Chat and the screen
  give the same answer to "what happened on ..."; it stays readable and quick with hundreds of
  entries; keyboard and screen reader work; the owner says it is clear.

### W4. Several tasks in one project merge cleanly (tier A, design)

- Person: the book-swap project (7 tasks) never reached main: after one merge every other
  page's pull request conflicted in one shared file (F106); a merge was refused because "#79
  changed after the review" though it had not (F107); redoing one task force-pushed three other
  accepted pull requests (F82); tasks started from main while the pages they built on sat in
  unmerged pull requests, so the reviewer task "changed no file" (F90) and heading and footer
  tasks edited the wrong page and were accepted; "Take this work out" made no revert (F111);
  the critic accepted a change to another project's tests made to pass an old check (F87, F74).
- Causes known: every small task added `swap/CHANGES.md` on its own branch from the same main
  (the release-notes skill); nothing rebuilds open siblings after a merge; the "changed after
  the review" comparison is wrong (F107 has the commit times); dependants are built from main.
  Read `packages/runtime/src/loop/merge.ts`, `merge-mode.ts`, `pr-executor.ts` and ADR 0058.
- Direction: a task that depends on another starts from that task's branch or waits for its
  merge; after a merge the app rebuilds open siblings on the new main by itself (a fresh
  review only when the change is more than the rebuild); shared append-only files are written
  by the app at merge time, not by each task; the "changed after review" check compares what
  was reviewed with what would merge; redo never rewrites accepted siblings without saying so.
- Order (D7, D8): first one step after another, each starting from the project with the earlier
  steps in it, until that is reliable. Then side by side, starting with a maximum of 2 or 3: each
  such step in a temporary copy, results added one at a time and checked against what is there,
  the later one redone when two clash, one spending limit shared by all. The plan shows which
  steps run side by side.
- Done: the R1 book-swap journey (one researcher task, three pages, home page, sitemap,
  footer, a reviewer task) on forerunner-sandbox ends with every pull request merged into main,
  in both merge modes, with no conflict card and the person pressing at most Merge.

### W4b. Two people on one project (tier A; after W4)

- Built already, tested against stand-ins only (user guide, "Working with someone on one
  repository"): a task is announced on GitHub when it starts, the other Forerunner reads that
  about once a minute, its planner leaves announced or merged work out, and it skips a task
  whose files the other announced first.
- Add: announce tasks when they are planned, not only when they start; check again just before a
  start, and the first to announce gets the task; when two changes contradict each other, stop,
  show both versions and ask, never silently replace either.
- Done: two real, separate setups with an account each work on one GitHub project at the same
  time: no task done twice, a contradiction is asked about, both end with the same project.

### W5. After a crash the person can carry on (tier B)

- Person: the crash dialog says "Use Open in the tray to start it again", but Open only shows
  the window while it exists (F101; `apps/desktop/src-tauri` windows.rs `show_main`,
  actions.rs); the interrupted session has no Continue (F102); the crashed run's container keeps
  running (F103).
- Done: after a daemon kill, the dialog's one instruction restarts the daemon; the interrupted
  session offers Continue and resumes; leftover containers of this app are removed at start.
  Tested on Linux and Windows.

### W6. Money and status words agree (tier B, one batch, after W2)

F113, F123 (one review, two figures); F124 (promised about 0.01, spent 0.16); F126 (a month-cap
pause offers "Answer"); F127 (first line and wrap-up line disagree); F128 ("before this month's
cap ran out" after it was passed: say by how much); F152 (the wrap-up came after the point it
names: a reply cut off at its length limit cost more than the step's worst case); F25 (Start
dialog does not show which limit stops first); F95 (a stopped answer's tokens not counted);
R2-01's Chat budget offer (Chat cannot set a task budget; it must say so and point to the
field, never offer an amount the app refuses); F160 (the first stronger-answer ask says
"about 0.30" for turns that cost 0.014-0.05).

### W7. Smaller faults a person meets (tier C, batches per screen)

Fix with a test where the behaviour is testable; leave wording-only items to one batch per
screen with before/after screenshots:

- Inbox and Home: F112 (Mark all read leaves the count), F114 (project name twice).
- Tasks and drawer: F85, F88 ("Make this a task" under questions, with no criteria), F89
  (first Cancel refused), F92 (review text contradicts itself), F96 (Think it through), F98
  (Full review can never try a page: no browser in the runner image; either ship one or say so
  plainly), F133 (planner assumes input files exist), F132 (AGENTS.md left modified), F155
  (a long task title shows a raw "task.create: invalid parameters" line), F156 (the critic
  says the brief lacks a line it has), F157 ("Light review ... nothing runs in Docker" while
  it does), F158 (an empty model reply shows as "It reported: completed").
- Stop and sessions: F147 (Stop after this task cannot reach a preparing session, and the
  screen keeps saying "preparing" after the session ended), F24, F37,
  F40 (stop requests held in the browser for up to 24 s on the stand-in; check on the real
  daemon first).
- Setup and doctor: F9-F12, F29 (no `fr` command in the installed app, doctor reports false
  failures and writes a second vault), F53 (401 sentences), F55 (raw Docker error), F23
  (stand-in labelled as subscription), F28.
- Calibration in the installed app: F141 (the installed CLI lacks `@forerunner/evals`), F142
  (the schedule cannot fire in an install's first month), F144, F145; its notification reaches
  no channel. This is tier A in effect: the monthly job fails silently in every install.
- Chat project switch: after "open it" the person lands on the other project's chat under an
  old, unrelated last line, while the confirmation and its Undo stay in Notes (R5b-03).
- Privacy: F43 (the subscription route writes into the person's own Claude Code files: set a
  config folder of the app's own).
- Critic words: F57, F61 ("fell short of the brief" credits the brief; U-117 holds wording
  options for the owner), F68 (tier 3 hits its output cap; the person sees a Continue card).

### W8. Run in the cloud without a server (tier A, design; after W1-W4)

- Person: wants to choose **In the cloud** for a GitHub project, switch the PC off, and find the
  result later. Today the cloud runner (`services/cloud-runner`) needs a server and a shared
  state service of one's own, was never run on a real host, and uses no skills or helpers.
- Direction (D5): Claude Managed Agents. Read in Anthropic's documentation on 2026-12-22, not
  tested: private GitHub repositories, pushes and pull requests, custom skills, helper agents,
  schedules, a USD limit per session (it can be passed by the model request already running), an
  event history to read on return. API key only; token prices plus USD 0.08 per running hour;
  beta; transcripts are kept until deleted. Stop developing the self-hosted runner; removing it
  is a separate decision.
- Step 1, a test outside the app, at most USD 5, on forerunner-sandbox only: one task that uses
  one skill and one helper and ends in a pull request, while no client is connected. If it
  fails, stop and tell the owner.
- Step 2, design note (ADR): who picks the next task and runs the independent review while the
  PC is off; how progress, costs, questions and Stop come back to the app; how limits stay
  enforced in code (AGENTS.md); how keys are handed over.
- What the person sees (proposed wording; the clarity itself is decided): **On this PC** "uses
  your Claude subscription; your PC must stay on" (or the API key, when that is what is set up);
  **In the cloud** "uses your API key and costs extra; your subscription doesn't cover this; your
  PC can be off". Without a key: "Needs an API key" with a button to add one. The limit in USD
  is shown before the start. Running work and Costs say "Cloud · API key", apart from
  subscription use. Work never moves to the cloud by itself.
- Done: a real project of several tasks finishes with the PC off, with skills, helpers and the
  independent review; the app shows the result, and its cost agrees with Anthropic's figures;
  Stop works; at no point could a person think the subscription pays for it.
- Open, before other people use the app: Anthropic's rules
  (https://code.claude.com/docs/en/legal-and-compliance) say third-party developers may not
  store claude.ai credentials or route requests through a subscription for their users. The
  app's subscription route on the PC may fall under that. The owner says the app is for their
  own use, so this blocks nothing now; someone they work with uses their own account or key.

Plan-text findings (marked "plan text" in step4-findings.md) are faults of the test plan, not
the app: fix the plan where it is re-run, not the app.

## 4. How to work: review calibrated to impact and complexity

One lead (the main session) owns the plan, every design decision, the integration of every
change and every merge and push. Agents are instruments of the lead, not owners.

Tier each item before starting it, and write the tier into the commit message:

| Tier | When | Steps |
|---|---|---|
| A | It stops a person, touches money, safety or many modules, or needs a design choice (W1-W4) | map, design note, red tests, build, two independent reviews, one fix round, real-model check |
| B | One module, clear expected behaviour, could mislead a person (W5, W6) | red test, fix, one independent review, batch with its kind |
| C | Words, labels, layout; no behaviour change (W7 wording) | batch per screen, before/after screenshots, one review of the batch walking the screen |

Tier A, step by step:

1. Map: confirm the cause with file:line and reproduce it at the person's boundary (the real
   daemon and UI; for Chat, the seeded bench with the real model). One read-only agent may
   map while the lead works on something else.
2. Design note (an ADR or an amendment, one page): what the person sees before and after,
   what is removed. Person-facing choices go to the owner as options, batched.
3. Red tests first, at the boundary (`apps/ui/test/real-daemon-<topic>.test.ts`, the fake
   daemon in the same commit), plus unit tests where they pin a rule.
4. Build: the lead, or one implementer agent in its own worktree with the design note as its
   contract.
5. Two reviewers at the same time, each with the code, the problem and the design note, never
   the author's conclusions: (a) correctness and regressions over the diff, plus a sweep for
   the same bug class elsewhere (the table in `validation.md`); (b) the person's journey on the
   real daemon and UI or the installed build (the U-entry's "Check in the app" steps, restart,
   Quit, Windows). Findings come with evidence and a must-fix or later label.
6. One fix round; a second review reads only the fix. After two rounds the lead decides and
   records why; there is no round six.
7. Real-model check, small and targeted (the bench or the installed build), before the join.

Speed without losing quality:

- Targeted tests while working; every suite once per join, not per item (`pnpm check`,
  `pnpm test:integration`, `pnpm test:e2e`, the UI suite; cargo in `apps/desktop/src-tauri`
  when the shell changes). Plan two or three joins a day; push after each, then let CI run
  while you start the next item (never push while CI runs on the previous head).
- Reviewers report must-fix items with evidence; everything else goes to a list for the last
  tier C batch. No plan versions: this file is the plan; edit it in place.
- A short status note at each join, at the top of section 6 of this file.

Agents and swarms (the owner's warning stands):

- What went wrong in 1.0 and again in the audit round: many agents each fixed one ticket in
  isolation; each fix was locally right and added a sentence, a button or a setting; nobody
  owned a screen or the whole, so the whole got worse. Tests passed against a hand-written fake
  daemon and stand-in model; nobody used the real thing.
- Use agents for: read-only mapping and research; independent reviews; mechanical sweeps after
  the lead has made the pattern (W2's sweep, split by disjoint folders, one worktree each,
  merged by the lead one at a time with the suites run on the merged tree); running long
  suites or real-model checks while the lead works.
- Do not use agents for: design decisions; parallel work on code that interacts (W2, W3 and W6
  share money words; W1 and W4 share the run's folder and branches); merging or pushing.
- At most two agents at once on a 4-CPU machine (check `nproc`); one bench per agent. The
  Workflow tool only if the owner asks for a workflow in their own words in that session.

Never, in any tier: weaken, skip or retry a test to get green; change eval cases, labels or
thresholds to pass; push an unsigned commit; print a key or token.

## 5. Schedule for two days, and what to cut if time runs out

- Day 1: W1b (words, small, first; D1-D5 are decided),
  then W1 (map, design, red tests, build, reviews). In parallel, one read-only agent maps W2's
  sites and W4's code paths. Then W2 core (money type, formatter, parser,
  storage, migration notice) and the W2 sweep. Join 1 (W1b + W1 + W2): every suite, push,
  CI, Desktop app build.
- Day 2: W3 (eval first, then the change) and W4. They touch different modules
  (`conversation/` versus `loop/merge*`, `pr-executor.ts`); they may run side by side only if
  the lead confirms the file sets do not overlap, each with its own design note and reviews.
  W5 and W6 as tier B items between reviews. Join 2, push, CI, Desktop app build. Install the
  build on Linux and walk the acceptance (section 7) with the real model. Then the Windows walk
  on the owner's PC, with them there.
- Since D4-D10 the work is larger than two days (W1's folder in step with GitHub, W3's wider
  scope, W4's side-by-side steps, W4b, W8). Order: first W1b, W1 local-only, W2, W3 with
  W3b, W4 one step after another, W5, W6, then a build for the owner to try; second the rest of W1, side-by-side
  steps, W4b, W7, W8 and the Windows walk. Quality is not cut to fit two days.
- W8 comes after these two days; its step 1 test can run between other items.
- If time runs short: cut W7 first, then W6's wording parts. Never cut W1-W4's "done", the
  reviews of tier A items, or the Windows walk. Tell the owner what was cut.

## 6. Status notes

(Newest first. One short paragraph per join: what joined, suites, CI run, what is next.)

- 2026-12-22 about 14:30 UTC, hand-over from the step 4 session. Step 4 runs R0, R3a, R1, R2,
  R3b, R4, R5a and R5b are done (USD 15.43 measured), each checked independently except R4
  (its runner's report is in step4-results.md). R4 stopped at its own stop line: Local only
  content reached GitHub (W1b). R4-06, R4-07, R5c, R6 (Windows) and R7 were not run: they wait
  for the fixed build (section 7).

### Where Part 1 stands (2026-12-23)

The owner said "Start Part 1" on 2026-12-22: a person with one computer, work step after step. Part 2
(a folder and GitHub kept in step, agents side by side, two people (W4b), the cloud (W8), the smaller
faults (W7), the full Windows check) starts once the owner has tried Part 1.

| Piece | State |
| --- | --- |
| 1. Agents work in the person's own folder (W1, W1b; ADR 0127, U-118) | done, pushed |
| 2. US dollars everywhere (W2; ADR 0128, U-119) | done, pushed |
| 3. Chat and the timeline's data (W3, W3b's record; ADR 0129, U-120) | done, pushed (`fc399c6`) |
| 4. Tasks that build on each other (W4; ADR 0130, U-121) | done, pushed (`2fa7438`) |
| 5. Back after a crash, money and status words (W5, W6; ADR 0131, U-122) | done, pushed (`2bb8a4d`): a crash trial, a code review (9 faults) and a walk through the app with the real Claude (20 points), all fixed |
| 5b. The Timeline screen (W3b; ADR 0129 items 10 to 16, U-123) | done, in the commit that adds this line: an independent review (14 faults, all fixed) |
| 6a. The installable build, tried on Linux with the real Claude (ADR 0132, U-124) | tried on `daffc49`: 15 faults, 13 fixed in the commit that adds this line, one was the test screen's, one left for W7; the review of the fixes found 14 more, all fixed |
| 6b. The build with those fixes, once more on Linux with the real Claude | tried on `53649de`: all of it held; one fault in Chat's words, fixed in the commit that adds this line |
| 6c. The build on the owner's PC, then the owner tries it | the owner had the old 1.0.4 and its data deleted; the installer of `2700a40` (Desktop app run 51460307233) is installed in `C:\Program Files\Forerunner`, starts and answers without an error (24 December 2026); the owner did the setup; the agent's first project there, driven in the real window, found U-125 (fixed, ADR 0133), and its repeat on Linux U-126 (fixed, ADR 0134); the fixed build (`f3a34b1`, Desktop app run 51538509316) installed there over the old one after a normal Quit (24 December 2026): the same project done in two minutes, both tasks accepted and tried in the PC's own browser, $0.41; Put it back, Stop now (1.3 s) and going on after it, and a task paused at its budget all held; next: the owner tries it |

- The timeline's **screen** is built as in the mock-up the owner was
  given a link to; they have not said yet whether it is right, so it may still change.
- The owner asked to be asked again when real-Claude testing of Part 1 reaches USD 25; it stood at about
  USD 16.4 on 2026-12-24.
- Left for Part 2. W4b: Home shows a second person's project of a shared store that Chat does not read.
  W7: "add a task for later: ..." keeps "For later:" in the title; an agent is told of a decision record it
  cannot open (it is kept in the app, not in the folder); a question's **Cancel task** names "the plan's other
  work" also when there is none; a small limit a person sets can pause a task early, though the card knows what is left; a failed
  Bash command of a subscription run leaves no audit row; the phone's chat shows no agent and session
  lines and keeps no draft; its Continue starts a new session with the amount left, not on with the cut
  one; estimates are weak ("about $0.03" for work that took $0.09; on 33 real tasks a new project's first plan
  was 3.9 times too high in the median, and tasks added in Chat too low); the coder puts a test file
  beside a website's pages (a prompt change, so it needs the evals); Costs counts a run that was paused
  or cut by a crash as "not accepted"; the Timeline of a one-day project shows no hours. A suggestion to change a task stays in the
  Inbox after that task is cancelled; Chat says it asks before it cancels, but answers a waiting question's card
  with its Cancel at once when told to (as the button does). For the owner: under automatic merging
  Forerunner's own docs pull requests and the ones of "Take this work out" still wait for a press; the
  plan-approved docs could join by themselves too.

## 7. Acceptance at the end (the owner's build check)

On the Desktop app build of the final head, installed on Linux, with the real model:

- The R1 book-swap journey, short form: a plan with a research task and three pages; budgets in
  USD; Chat asked what is done, what waits, what was merged, what was decided; everything
  merges into main; a crash and Continue; Costs equal the ledger.
- The money stops of R2 in USD (task budget, monthly cap, cap lowered mid-run).
- A folder project, with and without git.
- The W3 chat eval: all its bars.
- The step 4 items that waited for these fixes: R1-00, R1-05, R2-04, R3b-01, R3b-04, R3b-05,
  R3b-06 (coder 1.2.0 and tester 1.3.0 are still not calibrated with the real model, about
  USD 2.4), R4-02, R4-03 (host route), R4-04, R4-05, R4-06, R4-07,
  R5b-05 (a retry's own cost line, free from R1's books session on
  the step 4 profile); and the ones that failed: R1-02, R1-09, R1-10, R1-15, R1-16, R1-18,
  R1-20, R2-01, R5a-01, R5a-02, R5b-04. Then R5c (targeted checks) if time allows.
- Windows on the owner's PC (attached to the session through Remote Control; every command
  there needs their yes): install the MSI from the Desktop app run, the owner's folder
  `D:\AGENT\Forerunner test` as a folder project, one task end to end, Docker Desktop off and
  on (R6). The owner then walks the U-entries' "Check in the app" steps themselves before any
  release (AGENTS.md).

## 8. Environment and tools (learned the hard way)

- The cloud container restarted three times on 2026-12-22. `/tmp` survived, processes did not.
  Keep state in files, commit and push often, and write the next step into this file.
- The step 4 drivers (Playwright over CDP for the installed app, Xvfb, tray, start and quit
  scripts, a private Docker daemon script, ledger readers), the run briefs, the independent
  checkers' reports, the ledger and the frozen pass marks are on the branch
  `claude/nifty-knuth-f9udt0-backup/step4-evidence` under `step4-evidence/` (paths inside them point to
  `/tmp/frbench/step4`; adapt them). They are a fast way to drive the installed app like a
  person.
- Installed app on Linux: download the `desktop-ubuntu-22.04` artifact of the Desktop app run,
  `dpkg -i`, check `dpkg --verify forerunner`. Run it as a separate user with
  `FORERUNNER_HOME=<profile>` under Xvfb; drive its UI over CDP.
- Docker: the container has no Docker daemon by default; the backup branch's `dockerd4.sh`
  starts a private one. Docker Hub answers 429 to pulls from here: never pull or remove images;
  the runner image is `ghcr.io/joelwellbournewood/forerunner-runner:1.0.4`.
- Real-model bench from source: `scripts/bench` (see `docs/maintainers/testing.md`); R5a's
  seeded home came from `seed-recall.mts` (on the backup branch, `step4-evidence/scripts/`).
- Keys in the environment (check with `test -n` only, never print): `FORERUNNER_ANTHROPIC_API_KEY`
  (pass it on the one command that needs it); `FORERUNNER_TEST_GITHUB_TOKEN` (fine-grained; it
  reaches four of the owner's repositories with admin rights, and the owner chose to keep it:
  use it only for the app's own work on `joelwellbournewood/forerunner-sandbox`);
  `FORERUNNER_TEST_GITHUB_TOKEN_B`; `FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN`. Never use the
  environment's `GH_TOKEN`, `GITHUB_TOKEN` or `ANTHROPIC_BASE_URL` for the app.
- GitHub from the session: `gh api` REST only (GraphQL is refused). Push only to the work
  branch and `claude/nifty-knuth-f9udt0-backup/*`; never force-push; commits signed; the
  repository is public, so run `node scripts/secret-scan.mjs` before every push.
- Never `pkill -f`; stop processes by pid. One heavy command (build, suite) at a time under a
  lock file.
