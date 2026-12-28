# Changelog

All notable changes to Forerunner are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

`scripts/release-notes.mjs <tag>` turns the section for a tag into the GitHub Release body, so
every release needs a `## [x.y.z] - YYYY-MM-DD` section here before the tag is pushed. Entries
go under Added, Changed, Deprecated, Removed, Fixed or Security.

Problems and their status, released or not, are tracked in
[`docs/status/UPDATE-LOG.md`](docs/status/UPDATE-LOG.md). Each fix under `[Unreleased]` names its
`U-NNN` entry there.

## [Unreleased]

### Added

- **Your rules hold for every task**: what you tell Chat to keep to in a project ("every page ends with ..."), or
  write as "Always ..." when you send work back, goes to every task of it and the review checks it
  (U-134, ADR 0139).
- **In the cloud, with your PC off**: Start offers "In the cloud". Agents at Anthropic do the ready tasks on a copy of
  the project, up to the limit you set, and your PC checks and adds the work when it is on. It uses your API key;
  a subscription does not cover it. Chat understands "start in the cloud" and "stop the cloud" (U-130, ADR 0138).
- **Two people, a folder each**: a second person joins a project that is in a folder and on GitHub, and
  works in their own folder. The first to plan a task has it, and finished work is not done twice
  (U-129, ADR 0137).
- **Agents side by side**: tasks that do not need each other and change different files are done at the
  same time, under the session's one budget. The plan says which, and **Agents at once** in Settings
  sets how many at most (U-128, ADR 0136).
- **A folder and GitHub together**: a project can be in a folder on this computer and in a GitHub
  repository, and both are kept the same. Accepted work and what you save go to GitHub by themselves,
  what is new there comes into the folder, and when both changed the same lines you choose. **Connect to
  GitHub** does it for a project in a folder (U-127, ADR 0135).
- **Commands on a Claude subscription**: a task's tests and checks run in Docker there too while it is
  ready. Without Docker the plan asks for nothing that needs a command, and no agent asks you to
  allow one (U-125, ADR 0133).
- **Pages opened in your own Edge or Chrome**: a review opens a finished page at computer and phone
  width on every computer that has one of them, says whether it fits, and does so for a task that
  only checks a page (U-126, ADR 0134).
- **Agents work in a folder of yours**: link a project to a folder on this computer and the work
  appears right there, with nothing of Forerunner's left in it and git of your own untouched. What
  you change while a task runs stays yours. **Take this work out** and **Put it back** undo and
  redo any task's work in the folder (U-118, ADR 0127).
- **Finished work joins by itself**: work that passes its review joins the project and the next task
  starts from it, with all that was finished before. **You press Merge** stays a choice. A redo leaves
  the work built on it alone until the new work is accepted, and an old failing test no longer sends a
  new task back. An Inbox card names your projects this now applies to. A plan no longer makes up a
  spending limit for a task, and a task that goes on after a pause keeps what it had already run
  (U-121, ADR 0130).
- **Timeline**: a project's whole story on one page. A map of its stages and tasks with what is done, what
  goes on now, what waits for you and what comes next, and below it every try, review, decision, change and
  cost in words. Press a task for its own story and **Ask about this**. It takes the place of the Plan tab
  (U-123, ADR 0129).
- **Choose folder...** in New project, instead of typing the folder's path (U-124, ADR 0132).
- **What is already in your project's folder is read**: the plan is made with your notes and pages in view and
  asks less, and Chat can open a file and say what is in it. For neither is a file opened whose name says it
  holds passwords or keys (U-124, ADR 0132).
- **Chat says "Not done yet:"** before a change that still waits for your Yes, under whatever else it wrote
  (U-124, ADR 0132).
- **Back after a crash**: when Forerunner's background service stops by itself, the app starts it again
  and says so; the session it cut waits for your **Continue**, also on its own page, and its Docker
  sandboxes are ended (U-122, ADR 0131).
- **Take this work out** says first what will happen and what stays, takes a redone task out completely,
  and has **Put it back** on GitHub too (U-121, ADR 0130).
- With **You press Merge**, the Inbox names the projects whose finished work waits for you; switching a
  project to automatic merging takes that work along. An agent's suggestion starts with its own reason, and
  says when your answer came too late (U-122, ADR 0131).
- **Rename your agent** in Settings → Your agent; it was always "Alice" (U-025).
- **Mark all read** in the inbox marks every unread message read with one click (U-020).
- **Questions only you can answer** (the stack, hosting, a repository) come to the Inbox as
  questions with an answer field each, and nothing is spent on them; agents can ask you too
  (U-022, ADR 0095).
- **Create a repository** for a project that has none, with your confirmation; until then the
  agents work in the project's folder (U-037, ADR 0097).
- **Choose which Claude credential is used first** (subscription or API key) in Settings; every
  model call follows the order and falls back to the next when one hits its limit. An API key
  always goes straight to the API, never through Claude Code, so promotional credits apply
  (U-078, ADR 0100).
- **Settings → Sandbox (Docker)**: tasks that need a full review run their tests and builds
  in Docker, which the app now checks and sets up (it downloads its sandbox); until Docker is
  ready those tasks wait instead of failing (U-079, ADR 0101).
- Settings shows every setting with its own control, the Claude subscription allowance, and
  fields for the mailbox password and cloud voice keys; Settings → Devices explains what
  pairing a phone needs (U-052, U-054, U-055, U-060).
- Task dependencies can be edited and are shown by name; the Start dialog says which ready task
  waits on what (U-040).
- **Your agents use the skills you switch on**: a skill in your project's repository
  (`.claude/skills/` on its default branch) is on for every agent of that project, and on the
  Extensions page you choose which agents use it (Use in) or switch it off; both are kept by your
  Forerunner, so on a shared project they change only your own runs. Every task run on this
  computer, on your Claude subscription or an API key, lists the skills switched on for its
  project and its agent and can read them through Forerunner. A skill switched on while a
  session runs is used from the next session, and so is one merged to the default branch or
  ticked for its first agent then; any other Use in change applies from the agent's next run,
  and a skill switched off is not read again. The session log says which skills a run had and
  which it read. A skill grants no tool, path, domain, secret, budget or autonomy. The project
  manager (when it plans and when it checks a task), the chat and the critic use the skills
  switched on for them too; each is priced in the call that carries it. Task runs on the cloud
  runner use no skill yet, and Extensions says so ("not on the cloud runner yet") (U-099, ADR
  0124).
- **The plan says which skills each task gets**: the project manager picks, for each task, from the
  skills switched on for its specialist, and the plan card says "Skills: release-notes" under the
  task; the task drawer says the same on its first line under the header. A skill the plan names
  that is not switched on for that specialist is left out, and the card says so. Each part of a
  split task keeps the list, and a skill you switch off before the task starts is left out of its
  run. A skill you fetch or switch on for that specialist after the project manager planned
  (also while the plan card waits) joins the task's next run (Start or Redo), its log line, the
  drawer and the card; one the project manager was shown and left out stays out (U-099, ADR
  0124).
- **Find skills** in Extensions → Skills: search the sources you trust (Anthropic's skills to
  start, or a GitHub repository, a git address or a folder you add) and fetch a skill with one
  press for the projects and agents you choose. Its scripts run only where a task may run
  commands (in the sandbox on an API key, or on a Claude subscription with host commands switched
  on), and its copy is never committed or pushed. Updates → Check for updates lists a newer
  version under Skill updates with Update. Your GitHub token goes only to the GitHub you set up
  (U-099, ADR 0124).
- **Helpers for specialists**: the coder and the researcher may hand one precise piece of
  their work to a helper on a cheaper model, one at a time, in its own copy of the project; it
  reads, researches, checks (in its own Docker container) and drafts, and its specialist decides
  what to keep. A helper never changes your project and is paid from its task's budget, never past
  a limit. The session log and the task drawer show each helper, what it cost and how much of its
  draft was kept; the Start dialog and the plan card say which specialists may use helpers and the
  share of their spend that went to them; Settings → Models switches a specialist's helpers off.
  The other specialists use none until they are measured, and nor do task runs on the cloud runner
  (U-101, ADR 0125).

### Changed

- **Quit Forerunner** in the tray now stops the background service and everything it started,
  so nothing keeps the install folder in use (it asks first while a session runs). Closing the
  window still keeps Forerunner in the tray, and the first time it says so. The Windows
  installer stops a running Forerunner, older versions included, before it replaces files
  (U-018, ADR 0094).
- **Chat** answers from what the screens show, everything you decided and the project's history, and no
  longer takes an answer back. Small changes happen at once with **Undo**, important ones after your
  yes. Tell a task's agent something and its answer comes back into Chat. While it works Chat says
  what it is doing and for how long, with **Stop** and **Answer now**; you can type on or go
  elsewhere, and a notice says when the answer is there. "Do this first" puts a task before all
  others, also in a session that runs. When work you started in Chat has ended, Chat says so. What
  you typed is kept, also half a line. "Think harder" takes the stronger model;
  the questions about cost before a longer answer are gone (U-120, ADR 0129).
- Everything is in **US dollars**, the currency Claude is charged in: every limit, cost and card, with
  no exchange rate. Limits you had set in francs are converted once, and one Inbox card names each
  as it was and as it is. Amounts read to the nearest cent, so what you add up matches what
  Anthropic charges (U-119, ADR 0128).
- Task priority is **Low / Medium / High** (U-041). Logs and cards
  use names and plain words, and each Inbox card names its task (U-073, U-074).
- Adding a built-in extension is confirmed in the Extensions panel instead of a second Inbox
  card (U-026, ADR 0096); voice is set up only in Settings → Voice, and email only on the Email
  page (U-023, U-075).
- With only a Claude subscription, Forerunner calls Claude through Claude Code (U-048, ADR 0098).
- An undo that raises a limit asks for the same confirmation as raising it (U-057, ADR 0099).

### Fixed

- Agents can use the servers you connect in Extensions, and see the data you register under Data (U-134).
- The Advisor level asks once per task for file changes and once for commands, in plain words, and then finishes the
  task (U-133).
- Chat answers when a project's budget is used up, and can raise it; the timeline and Chat say when Forerunner closed, you
  stopped or you quit, instead of "finished no task" (U-132).
- A new project's first estimates were almost four times too high; a command that failed was not shown to
  the review; joining a project on GitHub no longer asks for a goal first; and five smaller faults (U-131).
- An amount reads the same on every screen: a review was $0.11 in the session's log and $0.10 on its
  task. A limit that was passed says what is spent of it, the Start dialog names the limit that ends the
  session first, a paused task given more budget is no longer promised at "about $0.01", and a stopped
  answer counts what it had written (U-122, ADR 0131).
- The reviewer's test rule is rewritten so that correct code is not sent back for a test that
  covers only part of it when the task's brief explicitly limits the change to files that are not
  tests, and so that the review does not say your brief asked for tests when it did not. Before, a
  coder task whose brief said "Change only the files named in the goal" came back "revise 72"
  because its own test covered one criterion of three, while tasks under the same limit with no
  test at all were accepted. Now, where nothing asks for tests and an explicit limit keeps the
  change to files that are not tests, a missing or partial test is not held against the work;
  tests a brief, a criterion, your words, a note or a skill the work must follow ask for are
  judged as that ask; and without a limit, new behaviour with no test is still sent back, while a
  test that covers part of it is a minor point at most. A review that leans on one of its own
  rules calls it "the review rules", never your brief (U-117, ADR 0104 amendment of 2026-12-21,
  for the owner to confirm; critic 1.8.0). The calibration report also keeps each review's
  findings in words. These are the reviewer's instructions; the live calibration run that shows
  the reviewer follows them is still to come.
- At 80% of this month's spending cap or a project's budget, no new task starts. Before, nothing
  you could see marked the 80% line (an internal warning was raised and nothing read it), the
  next task started anyway, and the session ended Done. Now the task that runs finishes and the
  ones after it wait: the session ends "Stopped at 80% of this month's cap", its log names the
  tasks that did not start, its result, the Inbox and the session's notification say "No new
  task started past 80% of this month's cap of CHF 40.00: raise it in Settings, or wait for next
  month.", and the phone's budget warning says "No new task started past 80% of this month's
  cap: raise it in Settings, or wait for next month." On the Tasks tab those tasks read "Waits:
  this month's cap is past 80%" with **Open Settings**, and the project's status line says so.
  They start at your next Start once the limit is raised or, for the monthly cap, the month
  turns (a project's budget counts all of the project's spending, with no month); nothing starts
  by itself. While this month is past its cap, the project's 80% line is not said, since raising
  the project's budget would not help. The same holds at 80% of the share of your Claude
  subscription Forerunner may use, seen while a task runs; there the words are "press Start next
  month, or raise its allowance first", and a Start before then runs one task before its calls
  meet the line again (U-116, ADR 0112).
- Quit no longer leaves git running in a project's folder of the app. When the Skills panel
  stopped waiting for a slow read of a project's repository (after 3 s), that read went on
  after Quit; on Windows the folder then could not be moved or deleted until it ended. Quit
  now waits for the read to end (ci-win-skillsauth).
- While a plan waits for approval, the project's Overview shows it once: the line above the
  tabs, whose button now reads **Open the plan** and opens the plan's card in the Inbox. Before,
  **Needs you** listed it again with **Answer**, and the line's **Open** went to the whole Inbox
  (U-111, W8j-lce-plan-answer, ADR 0102).
- **Your files** on the Overview and the **Files** tab name the project's folder ("Atlas's
  folder", or the name of a folder you linked) instead of a long path ending in the project's
  id; the full path shows when you point at it, and **Copy path** and **Open folder** use it
  (U-111, W8j-lce-folder-id, ADR 0102).
- A task paused at this month's cap or the project's budget offers **Open Settings** and
  **Cancel** on the Tasks tab. Before, it offered **Answer**, which opened a card with nothing
  to answer (U-111, W8j-lce-captask-answer, ADR 0112).
- After **Stop now** while the critic reviewed a task, the session's log and result say that
  its finished work is kept and the next Start only reviews it ('It keeps its work on this
  computer; your next Start reviews it without running it again.'). Before, they said only
  that it was "ready to continue" (U-111, W8j-lce-stopkept-words, ADR 0112).
- Start no longer waits for GitHub with nothing on screen. Before, when GitHub was slow to give
  the project's skills, Start answered only once GitHub had: 20 seconds in one test, about a
  minute when GitHub hangs. Now the session starts at once, its row says "reads the project's
  skills", and its log says "Reading the project's skills.". When GitHub gives up, the log says
  the session goes on without them (U-112, ADR 0124).
- The Start dialog's figures now come within a few seconds while GitHub is slow to give the
  project's skills. Before, the dialog waited for GitHub, and the review price under it read the
  skills from GitHub again (U-112, ADR 0124).
- A task whose skills GitHub is slow to give now says so before it starts: 'Waiting for GitHub to
  read the project's skills before "X" starts.', then whether they were read. If they could not
  be read, it says the task starts with the skills read before, or without them. Before, the
  row said "picks the next task" and the log said nothing (U-112, ADR 0124).
- Merge pressed just before Quit, while GitHub was slow, is no longer lost without a word. Quit
  now waits for the press and says "Finishing a merge on GitHub; Forerunner quits when it is
  done.", and the next start merges the pull request. Before, Forerunner quit at once and the pull
  request still waited (U-112, ADR 0111).
- A Merge that GitHub never answered before Quit is now said on its row. When GitHub gives up
  while Quit waits for a Merge you pressed, the pull request's row on the Overview says after the
  next start "The Merge you pressed before quitting did not go through: GitHub did not answer.
  Press Merge again." until you press Merge again. Before, the row offered Merge with no word,
  so you could take the Merge for done (U-112, ADR 0111).
- A task's specialist now gets the text of each skill the task has in its instructions when it
  starts, so it follows them without choosing to read them first. Before, it got only a list of
  the skills' names and was told to read one; in a planned run on the real model on 6 December
  the coder read one of its two skills and the tester did not read its one. A skill too long to
  give in full (about 1,000 tokens each, 2,000 in all, as the review quotes) is named, and the
  specialist reads it itself. The session log's "Skills for this run" line now says which skills
  the agent got in full, and the task's estimate includes their text (U-109, ADR 0124).
- Extensions no longer says that switching a skill off stops it at once. A task already running
  got the skill's text when it started and keeps it; the switch takes the skill out of every
  later run and stops further reads. The **Use in** editor says so, and a refused read of such a
  skill in the session log now ends "the agent still has the full text it got when the run
  started." (U-109, ADR 0124).
- A task whose pull request GitHub's limit refuses after its paid run is now done, with its work
  kept on this computer: its row says "Accepted · pull request opens once GitHub's limit lifts",
  and your next Start after that time opens the pull request with no model call. Before, the
  task was marked failed ("GitHub's limit on changes is reached until ..., so this run
  stopped."), though its work was finished (U-110, W8j-lce-paidlimit).
- A plan's task whose checks name a file that only another task of the plan writes, and that is
  not on the default branch yet, now waits for that task; the plan card shows it as "after ...".
  Before, it ran first and its review sent it back on every run, because the file was not there
  (U-110, X-6, ADR 0055). Where two tasks would wait for each other, such as pages that link each
  other, the task that cannot wait gets the words "(index.html comes from the task "..." and may
  not be there yet)" on its check instead, and its review leaves that file to the other task.
- On Windows, a repository with names Windows cannot hold (such as `CON.txt`, `what?.md`, or
  `readme.md` beside `README.md`) no longer leaves a broken copy: no copy is made, the Files tab
  names the files and says to rename them in the repository, and a task's run waits for you
  with the same words before any model call. Before, the copy failed half-written and every file
  read as deleted (U-110, W8j-wf-wincopy, ADR 0113).
- A private repository with files in Git LFS no longer fails now and then to get its copy or a
  task folder. Before, about one in five failed at their first LFS file ("smudge filter lfs
  failed"), because Git LFS sometimes read a setting for the repository's address that had no
  GitHub token (U-110, ADR 0113). Still open (BLOCKERS.md): an LFS file that reaches the default
  branch after the copy or the task folder was made fails there. And if your own git config sets
  an `http.<url>.extraheader` for the repository's address, Git LFS sends that header as well.
  Set for the address with a trailing slash, it goes beside the token on every LFS request, and
  a server that accepts only one Authorization header (as our tests' stand-in for GitHub does;
  GitHub itself is not tested) refuses every LFS download. Set for the address without one, Git
  LFS now and then sends it in place of the token, and that copy or task folder fails at its
  first LFS file. Set for an address inside the repository's, such as `.../info/lfs`, it takes
  the token's place on every LFS request.
- The chat now knows about a docs pull request merged with Merge on the Overview. Before, it
  said "Nothing has been merged yet today" two minutes after such a merge, and while the docs
  pull request waited it did not know about it, though the header said "and the docs one". The
  header also stops counting a docs pull request as soon as Merge merges it (U-105, F15,
  ADR 0114 and ADR 0111).
- "Go on with "X"" (or carry on, continue) said in chat about a task you paused now asks
  'Resume "X"? It is ready again. It runs at your next Start.' with Yes, as 'resume "X"' does.
  Before, the chat answered "Nothing changed, and nothing waits for your yes." with only Make
  this a task under it. It is asked only when the words name that one task among all the
  project's tasks: a ready task's title never resumes a paused task whose title starts the same
  (U-105, F13, ADR 0114).
- "Go on with the season page" when two paused tasks fit those words now names both and asks
  for more of the title, as a task command does. Before, the line went to the model (U-105,
  F13, ADR 0114).
- 'Go ahead with "X"', 'Let's continue with "X"' and "go on with it" (when one task is paused)
  now say the task is paused and ask 'Resume "X"? …' with Yes, when the chat's answer would
  otherwise have been "Nothing changed, and nothing waits for your yes." Before, that line stood
  alone with Make this a task under it (U-105, F13, ADR 0114).
- "Go ahead with that" or "proceed with it", said after the chat proposed a change of its own,
  no longer asks to resume a paused task the line never named. When the chat claims that change
  without making it, the answer is "Nothing changed, …" again. Before, with one task paused, it
  asked 'Resume "X"? …' about that task (U-105, F13, ADR 0114).
- 'continue with "X" now' and "continue with the README task now" now ask to resume the task
  they name. Before, they answered 'Not done: no task matches …' (U-105, F13).
- A chat change to a task's criteria or what done looks like now says the words it changes
  ('a new criterion "…"', 'the criterion "…" to "…"', 'the criterion "…" removed', 'what done
  looks like to "…"'), in the question and after the yes; a long one is quoted from where it
  changes, so words added at its end show, and words it drops are said too ('…, removing "…"').
  Before, it said only "what done looks like" or "the criteria" (U-105, F6, ADR 0030).
- A new "what done looks like" whose words only moved no longer says ', removing "…"' about
  words it still holds. Before, 'shows dates and the email' to 'shows the dates and email' read
  ', removing "dates and the"' (U-105, F6, ADR 0030).
- Settings → Sandbox (Docker) says **ready** once Download the sandbox has finished. Before, the
  card could keep "downloading", the bar at "9 of 11 parts" and a greyed-out Check again until
  you left Settings, although its own log said the sandbox was downloaded: the background
  service ended the download's progress before it had looked at Docker again. It now looks
  first, and the card reads again until the download no longer shows as running; if it still
  does after about 20 seconds, the card says so and Check again works (U-106).
- Settings → Sandbox (Docker) no longer keeps a red "network error" under a card that says
  ready when the download's progress broke off and the card followed the download again
  (U-106, ADR 0101).
- The last setup step says where the Docker sandbox stands on this computer (Docker missing,
  not running, the sandbox not downloaded, or ready), that full-review tasks wait until it is
  ready while other tasks run, and the one next step for this computer (Docker or Podman on
  Linux, Docker Desktop on Windows), with a link to Settings → Sandbox (Docker). Before, it said
  "For safer coding tasks, install Docker Desktop; Forerunner works without it." whatever was
  installed (U-106).
- Leaving the last setup step through **Open Settings → Sandbox (Docker)** finishes the setup
  assistant, with or without a new key. Before, when no key was added there, the assistant
  opened again the next time Forerunner started (U-106, ADR 0092).
- Continue on a research task that paused at its budget no longer starts over. The run that goes
  on is told the pages every paused run since the task last finished read (address and title),
  the pages they could not read, their searches, their notes, the last words of a run that
  stopped before it could write a note, and the files they changed; it reads a page again only
  for a passage it needs. A researcher writes its answer file early and adds to it while it
  reads, so a run that is stopped leaves part of the answer. A long web page is read in parts:
  the note at its top says where it was cut and how long the page is ("Cut at 12,000 of 372,000
  characters: read on with offset 12000."), where before it said "only the first 2048 KiB" when
  far less had been read. One part costs no more than one tool result could before, and the
  session log and the task's drawer say where a later part starts ("from character 12,000"), so
  going on through a page no longer looks like reading it again (U-103, F8, ADR 0112, ADR 0107
  and ADR 0003).
- A research task with a small budget no longer reads many pages and then stops at its budget
  with nothing written. The step on which a run stops offering web search is priced as it is
  billed (the prompt cache no longer helps it), at the size it will have then, and usually comes
  before the wrap-up. After a step that reads more than any before it (the first step, say),
  it can be the wrap-up itself, and it is then priced in full. The money a run keeps to finish
  grows with what it has read, so it is told to wrap up while it can still write, also after a
  slow step (one step that reads several times more than all before it, on a small budget, can
  still stop it at its budget). Web search on an API key now needs a larger budget: a research task that writes a
  file, with a budget below about CHF 0.47, reads pages by their address. The session log says a
  run keeps "at least" its first reserve, and the wrap-up line says the line that applied:
  "Told the researcher to wrap up: it spent CHF 0.16 of CHF 0.37, and its next step could take it
  past CHF 0.21, keeping CHF 0.15 to finish." (U-103, F7, ADRs 0112 and 0107).
- Running the project's checks during a review no longer changes or loses your work, and a test
  that writes into the project is no longer accepted. A file a check changed or deleted is put
  back as it was, so the reviewer reads what you committed (in a real project a test regenerated
  ten files and hid a wrong time); a file the review could not see before the check is never
  deleted (with more than 5000 files one could be). A test run that writes into the project now
  sends the work back when the task added or edited the test or one of those files, with "write
  to a temporary folder and compare with the committed file"; otherwise it is told, not blamed.
  "See what was checked" lists every file a check wrote and what became of it (U-104, F24).
- The review's checks no longer follow a link a check made: such a link could have them delete
  your committed files or write over a file outside the project. A file or folder a check
  replaced with a link is put back as it was. A failed check, or a test that writes into the
  project, still sends the work back when the reviewer notes it as a small point. In a project of
  more than 5000 files, a check that wrote nothing no longer reads "new files the run wrote were
  not removed" (U-104, F24).
- A helper stopped at this month's cap names the cap as Settings shows it: a cap of CHF 0.01 could
  read "less than CHF 0.01" in the session log and the task drawer (found with U-104).
- The reviewer now checks a task's work against the skills the task had, not only its own
  skills' names: it gets each skill's text and answers for each one, and work that does not
  follow a skill goes back with the skill named ("Does not follow the release-notes skill: …").
  A skill on only for the specialist, or switched on after the session started, reaches the
  review too. A skill on only for the critic, such as a review checklist, guides the review and
  is not a rule the work must follow. Your notes for the task, such as a Redo note, reach the
  review as asks to check, and an ask left undone or only marked unverified is not met; the
  project's brief reaches it once, and notes Forerunner wrote are not taken for yours. Your
  skills and notes come before the plan's wording: a file a task changes follows every skill the
  task has, even where the plan says to leave the rest of the file as it was, and the reviewer
  counts that aim as met for the skill's changes, so the task no longer goes back and forth
  between the plan and the skill (U-104, part B, ADR 0124).
- A task the critic accepted with points still written down no longer reads like clean work. The
  row adds "Accepted, with 2 points from the critic" under "Reviewed", and the task's drawer
  lists them under "Points from the critic" (at most three, then "and N more in the review").
  Notes that ask for nothing are not counted. An accept that writes an earlier serious finding
  down again no longer marks that finding fixed: it shows as one of the points. The drawer no
  longer says the critic read the work "against each point above"; it says what done looks like
  was read (U-104, F24, ADR 0028).
- The three parts of that fix now agree. A task whose project test writes into the project's
  files, when the task touched none of them, no longer reads "Accepted, with 1 point": that
  finding is counted like a note. The finding for a test the task made write into the project
  stays open until a run writes nothing, also when the critic writes it down in its own words. A
  "Does not follow the skill" point is fixed once a later review marks that skill followed. And
  a skill's answer no longer counts as one of the task's criteria (U-104, ADR 0028).
- A note you give in chat in your own words about a task, such as 'Please keep in mind for
  "X": one line per club day.', now reaches that task's review as an ask to check; before, it
  was kept as Forerunner's note and the review never saw it. A note the chat wrote in its own
  words still does not. The worker is no longer told that notes Forerunner queued were left by
  you: they come under their own heading (U-104, part B, ADR 0119).
- The note you type in Start under "Note for this session" now reaches the review of each task
  the session works on, as an ask to check, as it already reached the work. Before, the critic
  never saw it and could accept work that ignored it. Work reviewed in a later session, after
  Forerunner closed during its review, is checked against the note of the session it was done
  in (U-104, ADR 0042).
- The session log's "Skills for this run" line no longer cuts a long skills source mid-word with
  no mark (on Windows it ended "\\kite-s at 1376a8f"). A source over 80 characters now keeps its
  end after "…", so a long Windows folder path still names the repository and the folder
  (U-099, F20).
- Merge on a pull request that builds on others no longer stops after the first one with "changed
  after the review" when nothing changed. Right after one merge into main, GitHub refuses the next
  for a moment; Forerunner now checks that the pull request is still the reviewed one, waits a few
  seconds and merges it, and the rest of the chain goes on. If GitHub is still not ready, the
  pull request says "GitHub was still updating #67 after a change to main: press Merge on the
  Overview in a moment." and the Overview keeps its Merge button (U-102, F19, ADR 0111); the
  session log says the same words. GitHub's "Pull Request is not mergeable" in that moment is
  checked the same way: a real conflict is named with its files, and one GitHub has not worked
  out yet is tried again. Stop all and Quit during those seconds stop
  the merge before GitHub is asked again: the row says "Stop all stopped the merge of #67: it
  merges once you allow sessions again.", and Forerunner merges it once sessions are allowed again
  or the app starts again. In a session, those seconds never run past the session's time.
- The plan's docs pull request no longer makes a conflict with a task of the same plan. It used
  to write docs/testing.md while the plan's tests task wrote the same file, so after you merged
  the docs, the tests task's pull request read "conflicts with main in docs/testing.md". A doc
  that a planned task writes (the tests task's docs/testing.md, or a doc a task names, such as
  README.md) is now left to that task, and the docs pull request says so: "Left to the tasks that
  write them: docs/testing.md". The docs pull request Forerunner opens later for the repository
  guide does not add that doc either while the task's pull request is open, and when it is
  updated it never adds a doc main already has. Whichever order you merge them in, with sessions
  ending before, between or after, they merge (U-107, F18, ADR 0058).
- Forerunner's docs pull requests that were already open no longer clash with what comes later.
  A tests task added after the docs pull request opened (by hand, or after a rejected plan) has
  docs/testing.md taken out of it before the task starts. When the docs from an approved plan
  open, the project's older docs pull request is closed with "Replaced by #4, the project's docs
  from the approved plan.". A docs pull request that clashes with main says "#3 clashes with
  main: Merge rebuilds Forerunner's docs on the current main and merges them, or closes #3 if
  nothing is left to add.", and Merge does that ("Rebuilt #3 on main; merging it."), keeping
  every doc main has, or closes it when main already has everything it added ("Closed #3: main
  has the rest, and docs/testing.md is left to the task that writes it.", shown as the press's
  outcome, not as an error). A docs pull request someone else pushed to is left as it is.
  Two tasks that write the same doc are still left to Redo (U-107, F18, ADR 0058).
- A commit you push to one of Forerunner's docs pull requests is never dropped. A guide refresh
  that added Forerunner's commit on top of yours made that pull request look like Forerunner's
  alone again, so a later rebuild could replace your commit; now only a docs pull request that is
  Forerunner's work alone is rebuilt or closed, and the rebuild's push is refused if anyone
  pushed in between. Merge on a docs pull request right after main changed no longer merges it
  as it is and then says "resolve the conflict on GitHub": it waits for GitHub to work out the
  clash and rebuilds it first. A rebuilt docs pull request's description lists what it carries
  now (U-107, F18, ADR 0058).
- The plan's docs, sent again when the app starts after a cut (Quit now, a crash), keep a commit
  you pushed to their pull request in the meantime, and no second pull request opens. A docs
  pull request you have just pushed to is not closed, and its row promises no rebuild, while
  GitHub's pull request still shows the old commit. Two rebuilds of one docs pull request no
  longer run at once (U-107, F18, ADR 0058).
- A docs pull request that Merge closes after it started (GitHub showed the clash only at the
  merge, and main had everything it added) now reads "Closed #3: main already has everything it
  added." on the Overview. It read "Merged #3." (U-107, F18).
- A docs pull request whose checks were still running at Merge says "#3 was not merged: its
  checks were still running. Press Merge again once they pass.", which stays true once the
  checks have passed or failed. It said "#3 merges when its checks pass.", but nothing merges a
  docs pull request by itself (U-107, F18).
- The plan's docs, sent again when the app starts after a cut, also close the docs pull request
  of a plan you rejected before (as the approval does) when they keep your commit on the plan's
  pull request. A commit you push while they are being sent again stays, and Forerunner keeps
  the open docs pull request as the plan's instead of writing the docs to this computer. A
  failed look-up on GitHub no longer stops them, except on a docs branch Forerunner has
  no record of: there nothing is sent to GitHub, so a commit you pushed stays, and the docs are
  written to this computer instead. On a project you took over whose default branch on GitHub
  still names the other project, the Overview and Docs then say the docs pull request could not
  be opened, with Try again (U-107, F18, ADR 0058).
- Reject on a plan says what it still does: on a repository "Nothing from this plan is written.
  Forerunner opens a pull request with any standard docs the repository lacks.". It said
  "Nothing is written.", and the project page's "You rejected the plan. Nothing was written."
  now reads "Nothing from it was written." (U-107, F18).
- A docs pull request Forerunner closes itself (replaced by the approved plan's, or left with
  nothing to add at a task's start or at Merge) is no longer counted in the header or told to
  the chat as waiting. Until the Overview listed again, the chat said "Waiting for your Merge
  (the project's docs, no task): ... press Merge on the Overview." with the closed pull
  request's address (U-107, F18, with U-105).
- When Merge on a pull request stops at one it builds on, only the pull requests that build on
  that one say "#68 builds on #67, which is not merged yet: merge #67 first.". Another pull
  request of the same press that does not build on it keeps its plain Merge on the Overview and
  merges on its own (U-107, F25, ADR 0111).
- On an install set up for a company GitHub server, importing a repository by its short name
  (owner/name) on the Data tab reads it from that server with your token. Before, it was read
  from github.com and your company token was sent there, so a private company repository did
  not import (U-108, ADR 0069).
- A skill source whose server answers that it moved is read again without your GitHub token,
  and a private one that moved says "... cannot be read now: it moved to another address."
  Before, git followed the move and sent your token to the new address, whatever server it was
  on (U-108, ADR 0124).
- What a coding task's run writes into its folder's git can no longer send Forerunner's push of its
  work to main, or run a hook, a remote's command or an alternate refs command with your GitHub
  token. A run could write a push rule, a hook or such a command into its folder's own git;
  Forerunner's push of the task's work then went to main, or the hook or command ran on your
  computer during Forerunner's push or fetch with your token in its environment. Forerunner now
  pushes a task's branch only to the branch of the same name, never pushes the default branch, and
  runs no git hook on its commits and pushes, the repository's own (husky, lint-staged) and Git
  LFS's included. While a fetch or push carries your token, its git talks to remotes over http(s)
  only and runs no alternate refs command, so a command a remote in the folder names (its
  upload-pack, ssh, proxy or helper command) and an alternate refs command do not run then. Your
  token goes only with an address that, after your own git's insteadOf rules, is your GitHub server
  over http(s): if your git sends GitHub to ssh, Forerunner clones, fetches and pushes over ssh with
  your own key (with that rule in a file your git config includes with includeIf, a clone leaves
  your token in your own ssh command's environment, sent nowhere). It pushes nothing when any push
  address of the folder's remote holds a line break or another control character. It uploads a
  task's files kept in Git LFS itself before the push; when the task's commits hold Git LFS pointers
  it cannot upload (Git LFS is not installed, a file's content is not on your computer, the
  repository's .lfsconfig keeps them on another server, or the upload fails), it pushes nothing and
  the task says why. Without Git LFS set up on your computer, a file the task adds is committed and
  pushed as an ordinary file, as before. Still open (docs/status/BLOCKERS.md): without Docker, a
  command in a run that turns git's proxy off can push main with your own git sign-in; and, with
  Docker too, other commands a run names in its folder's git config still run on your computer when
  Forerunner's git works in the folder (such as a filter or diff driver on its commits and the
  review's diff, or a remote's upload-pack or an alternate refs command on a git command that does
  not carry your token), a proxy or TLS setting there applies to Forerunner's push with your token,
  and a push address a run sets on another server still receives the task's branch and its history,
  without your token; and a header your own git config sets for the repository's Git LFS address
  (`.../info/lfs`) or one inside it goes with or in place of your token on the upload, which can
  then fail (U-108, ADR 0007).
- A server a task made that opens its port and then crashes (it fails to read its config, say)
  is sent back with its crash and the error it printed, not as "GET /health did not answer"; a
  server that never listens is no longer sent back for "it stopped before it listened (exit
  SIGKILL)", a stop the try made itself (U-100).
- On Windows, the app no longer waits for a background service that has stopped, believing it
  slow, instead of starting it (U-065). Commits in a project's folder work on a computer
  where git knows neither your name nor your address; they are made as "Forerunner" unless
  you set your own (U-037). Leaving the setup assistant through the sidebar no longer sends
  you back to its first step (U-049). A GitHub token you replace in the app is used by every
  push and clone at once, not only after a restart (U-082). Tasks no longer fail at their start
  while another pull request (such as the project's docs one) is open on GitHub (U-083). A
  specialist's reply cut off at the output limit is asked again with a larger limit instead of
  ending the task with no changes (U-085).
- Inbox cards and buttons that did nothing or the wrong thing: Approve on a review from the
  phone (U-027), the rebase conflict and merge cards (U-028), a yes to a change from Chat on a
  normal install (U-029), cards left open after deciding in Extensions or on Updates (U-030,
  U-035), a session review that never reached you (U-033), and a typed answer that matched no
  option and left the task stuck; it is now refused with the options (U-034).
- "Do not mirror this project" was asked again every 15 minutes (U-031).
- The work loop: a project without a repository could do no file work (U-037); the
  next-session queue and the approved first session were ignored (U-038); cancelling a running
  task failed the whole session (U-039); "Nothing to plan" while tasks were ready (U-040); a
  task's budget was not enforced (U-042); waiting starts were replaced (U-043); retries reran
  the same specialist (U-044); a failed review left the task stuck (U-045); a failed project
  setup was invisible (U-046); Chat refused everything without a key (U-047).
- Setup and keys: a replaced key was ignored until restart (U-049); a lost data folder stopped
  the service from starting (U-050); the GitHub check ignored repository access (U-051); a key
  with a line break was shown in full in the error (U-053).
- Settings: two active projects that disagreed (U-056); new projects ignored the default
  autonomy (U-058); model choices that did nothing (U-059); Undo said "Undone" when nothing
  changed, and task moves were not in Changes (U-061).
- Windows and the desktop app: Quit during the first start left the service running (U-062);
  Quit released other people's claims on a shared store (U-063); slow actions were reported as
  failed (U-064); two services could run on one data folder (U-065); the installer step was
  not exercised in CI and broke on some paths (U-066); uninstall left the voice dependencies
  (U-067); arguments with `&` or `%` broke through `cmd` (U-068); voice failed in a deep install
  folder (U-069); an installer was accepted as an update (U-070).
- In the desktop app, a link clicked with Ctrl or Shift held (the PR link, "Get Docker
  Desktop", any link that leaves the app) and a link that opens a new window did nothing; they
  now open in your browser. A Ctrl-click on one of the app's own links keeps you where you are.
- When GitHub refuses a push for its own reason (an archived repository, a rule), the failed
  task quotes GitHub's sentence instead of git's generic "pre-receive hook declined".
- The voice install could not open the speech model it downloaded (U-024).
- Status and counts: "connected" while the service was gone, Chat lost on a tab switch (U-071);
  counts that disagreed between the summary, the log and the notification (U-072); Update and
  Run evaluations without asking first (U-076); and smaller details (U-077).
- The kill switch came back after a restart when it was lifted by a start from the phone, and a
  session's Stop lifted Stop all (U-032).

- The kill switch came back every time Forerunner started, even after Resume, and sessions
  refused to start ("kill switch is active for this agent; resume it first"). Resume now
  clears it for good (U-019).
- Approving an extension in the Inbox showed two "[object Object]" buttons, and either one
  denied it. They now read Approve and Deny, and removing an extension takes its approval out
  of the Inbox instead of leaving a second card (U-021).

### Security

- The library that reads the text of an HTML email in the project mailbox is on a patched version:
  a specially built email could have kept the computer busy (GHSA-42h4-gpjh-8xhf,
  GHSA-67qx-9g9r-35qr).
- A repository that tracks a link (for example `docs` pointing to another folder of the
  computer) no longer makes Forerunner write there: on Linux and macOS, the docs pull request's
  documents, the project's `.forerunner/project.json`, the intake's drafted docs and each
  session's `docs/status.md` went where the link pointed, outside the repository's folder.
  Forerunner now leaves such a file out and the docs pull request names it ("Not written: ...
  Forerunner writes no file outside the repository's folder, into its .git folder, through a
  link, or where the repository has a file in place of a folder."); a repository's status is
  kept in the app. The same holds for the Local only folder of this computer's copy, whose
  name Windows and macOS read in any capitals: a repository that tracks `local only` gets no
  Local only folder, and one that is a link is given to no task (U-113).
- With Docker or Podman, a task's commands can no longer change its folder's git settings or
  Forerunner's records there: they see the folder's `.git` read-only, so a command such as
  `git config` fails with "Read-only file system", nothing it would have set runs on your
  computer, and the task's work still arrives as before. A file the task writes with a tool
  rather than a command can still be sent there, as the next item says. This was tried on
  Linux; with Docker Desktop on a Mac or on Windows, or Podman machine on Windows, whose folders
  read names in any capitals, a command that writes `.GIT/config` instead has not been tried
  yet and may still get through. Without a container engine, lighter tasks' commands still
  can: they run on your computer, in the task's folder (U-114).
- A task's run is no longer allowed to write the files in its folder's `.git` with its file
  tools: a setting it wrote in `.git/config` could name a program that Forerunner's own git
  commands in that folder then ran on this computer, outside the sandbox. The agent is told "A git folder
  (.git) is read-only for a run" and goes on with its work; the session's log says "was not
  allowed to write .git/config (git's own files are read-only for a task)". Reading `.git`
  stays allowed. One way is still open: a task's command that swaps a link in its folder at the
  moment a file is written can send that write into `.git`, on a Mac or on Windows, and with
  Claude Code's own file tools (a subscription run) on every computer. A named pipe a task
  leaves where Forerunner writes a file is refused at once; before, Forerunner waited there for
  a reader and stopped answering. Forerunner's own git no
  longer looks into a git repository the run made inside its folder, nor fetches into one, so a
  program that repository's own settings name does not run either; the files in such a repository stay in
  the task's folder and are not part of the pull request. A new commit the task checked out in
  the project's own submodule is still part of it (U-114).
- A run that rewrites the note Forerunner keeps in its folder's `.git` no longer gets its Local
  only files copied into another folder of this computer: they go back only into the project's
  own Local only folder, and when the note names another, nothing is copied back and the task's
  result says "Local only was not copied back after this run: ...". A `.git` that a run replaced
  with a link or with a file naming another git folder is refused before Forerunner writes there
  or runs git in that folder (U-114).
- Dependencies moved to their patched releases: cross-spawn 7.1 (command injection when a batch
  file is started on Windows, GHSA-ghv9-86vm-4v8m; it comes with the MCP SDK, and Forerunner
  starts connector processes itself), react-router 7.18.5 or later (GHSA-2rq8-3rm6-2w8f,
  GHSA-qhgm-jj2j-75wj) and ws 8.23 (GHSA-37g9-w4hg-h9qr).
- Vite moved to its patched releases (GHSA-p4f5-76q4-ffq7: a Vite development server reachable
  from the network let others run code on the computer): 7.3.8 for the desktop app and the web
  fallback for approvals and chat, 8.3.8 for the repository's own tests. Vite only builds the
  apps and serves them during development and tests; the installed app does not contain it.
- parse5 moved to its patched release 8.1.1 (GHSA-wp8c-jm64-5g84: denial of service when it
  parses HTML with wrongly paired low surrogates). It comes with jsdom, which only the tests of
  the desktop app, the phone app and the web fallback for approvals and chat use; no installed
  app contains it.
- A project linked to a folder on this computer is no longer looked up on GitHub. When the
  folder's path, written with `/`, ended in two names a repository could have (such as
  `.../fr4-work/watch-check`) and a GitHub token was saved, Forerunner took those two names for
  a repository on GitHub: the plan's check asked GitHub for that repository's files, the plan
  card said the docs would go "as a pull request on fr4-work/watch-check", and Approve and start
  cloned that repository with your token and pushed the docs there as a pull request (GitHub
  refused the push unless you could write to that repository). Other places each read the link
  their own way: a link such as `file:///home/me/site` gave the GitHub project board the owner
  `home`, and the cloud runner asked GitHub about a repository named after the path's first
  folder. Every place now reads a project's link by one rule: a folder, written the way any
  system writes one (`/home/me/site`, `C:\Users\me\site`, `\\server\share\site`, `file:///...`,
  `~/site`, `./site`), names no repository, so GitHub is asked nothing about it; the plan's
  check reads the folder's own files, and the docs are written on this computer. A link to a
  repository (`owner/name`, a web address, `git@...` or `ssh://...`) is read the same way
  everywhere, so the docs pull request, the status issue and the cloud runner now also know a
  repository given by its `git@...` address (U-115).

## [1.1.0-beta.1] - 2026-12-28

A test version. Try it with a new, empty folder and a small budget first; the setup guide below says how to install it
and what to know. On Windows, choose the file that ends in `.msi`; if Windows warns about an unknown publisher,
choose **More info**, then **Run anyway**.

You need your own Claude subscription or Anthropic API key, and you pay for what the agents use. You do not need GitHub or
Docker to start.

New since 1.0.4, in short (the full list is under Unreleased in `CHANGELOG.md`):

### Added

- Agents work directly in a folder you choose, and you can take any task's work out again.
- Projects can be in a folder, on GitHub, or both, alone or with a second person.
- Finished work is reviewed, joins the project by itself, and the next step starts from it. Steps that do not need
  each other run at the same time.
- Chat answers from what the app really knows, changes small things at once with Undo, and asks before
  important ones. Rules you give it hold for every task.
- A Timeline shows the project's whole story.
- Agents can go on in the cloud with your PC off, paid with an API key.

### Changed

- All amounts are in US dollars, and the app says before work starts what it may cost.

## [1.0.4] - 2026-10-30

Fixes for what the first sessions with 1.0.3 found. Install 1.0.4 over 1.0.3; your settings and
data stay. Each fix names its entry in `docs/status/UPDATE-LOG.md`.

Tasks you clicked Claim on in 1.0.3 go back to ready by themselves at the start of your next
session. Tasks a 1.0.3 plan gave to "ops", "writer" or a similar name run with the right
specialist.

### Fixed

- Clicking Claim on a task took it out of every session's plan for good ("Nothing to plan: no
  task is ready"). Claiming is the agent's job, so the Tasks tab no longer offers Claim or
  Start; the next session puts tasks claimed that way back to ready and works on them (U-013).
- A planned task failed at once with "specialist ops is not in the registry". The planner's
  names for specialists now run the specialist they mean; a name that means none waits for you
  and lists the specialists instead of failing (U-014).
- "add a task: ..." in Chat was not understood without a model for Chat. It creates a ready
  task (U-015).
- "Make this a task" in Chat (the button and the phrase) made a draft that no session worked
  on. It makes a ready task (U-016).
- A session whose tasks all failed looked fine: the notification now counts failed tasks, the
  session review no longer grades it 100, and the review shows once in the log. Project setup
  no longer plans tasks that ask you something; it records the choice in the first decision
  doc for you to read before approving (U-017).

## [1.0.3] - 2026-10-30

Fixes for what the first days with 1.0.2 found. Install 1.0.3 over 1.0.2; your settings and data
stay. Each fix names its entry in `docs/status/UPDATE-LOG.md`.

A voice install made with 1.0.2 keeps working where it is. To move it next to Forerunner (and off
C:), choose the profile again in Settings → Voice; the old copy is removed once the new one works.

### Fixed

- Start session showed "daemon response for POST /sessions does not match the contract". The
  session now opens, or the dialog says it is queued behind a running one (U-003).
- The project page's Next session panel and Docs tab showed "Route not available": both work
  now (U-004, U-005).
- Import on the Data tab failed; it uses the import the app's service has and says what came in
  and where it went (U-006).
- "Not available in this version" no longer sends you to Updates for something no version
  has (U-007).
- A session with no ready task ended at once without saying why. The Start dialog now says so
  first and how to give your agent work, and so does the session's summary (U-009).
- Voice packages and models (about 8 GB for the GPU profile) always went to C:. They now go
  into a `dependencies` folder inside the folder Forerunner is installed in, with pip's cache
  and temporary files. They fall back to your data folder, with the reason in Settings → Voice,
  when that folder cannot be written (U-011).

### Changed

- Moving a task or editing a milestone no longer requires a typed reason; left empty, the app
  records what changed (U-010).

### Added

- A test runs the app's own client against the real background service, so a screen and the
  service can no longer drift apart unnoticed (U-008).

## [1.0.2] - 2026-10-30

Fixes 1.0.1 on Windows: the app now starts wherever it is installed. Install 1.0.2 over 1.0.1;
your settings and data stay.

### Fixed

- On Windows, 1.0.1 showed "The Forerunner daemon did not start: fr daemon exited with code 1".
  The app handed Node the folder of its own runtime in Windows' extended form
  (`\\?\D:\AGENT\Forerunner\...`), and Node cannot start a script named that way
  ("EISDIR: illegal operation on a directory, lstat 'D:'"). The app now always passes the
  plain form, for any drive, folders with spaces or non-English letters, and network shares.

### Added

- `forerunner-desktop --self-test`: starts the app's background service the way a normal launch
  does, without a window, and reports whether it came up. Before every release, CI installs the
  real installers and runs it from several folders:
  - Windows: the default `Program Files` folder; `D:\AGENT\Forerunner`; `D:\My Apps\Forerünner Ä`;
    a long path. Each install folder is read-only for the test. A start over a network share and
    from a mapped network drive is tested and reported too.
  - Linux: the `.deb` from the read-only `/usr/lib`; the AppImage from a folder with spaces and
    non-English letters.

  A release is not published unless every one of these folders starts.

## [1.0.1] - 2026-10-30

Installing Forerunner is now one download: the app carries everything it needs and sets itself
up. No PowerShell, git, Node.js or source code on the PC (ADR 0092).

### Added

- The installers carry the runtime. The MSI, AppImage and `.deb` include Node.js, the runtime
  and its dependencies, so the app starts its own background service on a new PC.
  `scripts/build-runtime-payload.mjs` builds it before every `tauri build`, and
  `scripts/runtime-payload-smoke.mjs` starts it in CI on Windows and Linux. The installers are
  larger: about 200 MB instead of 4 to 80 MB, mostly Node.js and the Claude Agent SDK's binary.
- Setup assistant in the app. A new install opens it on first start:
  - your name and time zone;
  - the Claude API key or subscription token;
  - the GitHub token, with a button that opens GitHub's token form with Forerunner's
    permissions already filled in.

  Each key is checked the moment it is pasted, with the same checks as `fr setup`, and kept in
  the OS credential store; it is never shown again. The daemon restarts once to use the new
  keys. Settings → Accounts and keys opens the assistant again. Daemon routes: `GET /setup`,
  `POST /setup/{profile,anthropic,github,finish}`.

### Fixed

- "daemon response for GET /me does not match the contract: desktopDeviceId" after installing
  1.0.0. The shell started whatever checkout an earlier `fr setup` had recorded in
  `install.json` (a 0.1.0 copy of the repository's stale default branch) and attached to any
  daemon that answered. The app now runs the runtime it carries ahead of `install.json`. When
  the background service already running is older than that runtime, the app stops it and
  starts its own.
- The GitHub permission list asked for "Workflows: read". It now asks for "Commit statuses:
  read", which is what Forerunner reads for CI results.
- The repository's default branch was 722 commits behind the 1.0.0 release, so "Download ZIP"
  gave a 0.1.0 copy. It now carries the released code.
- `fr setup` kept only the `config.json` keys it writes, dropping notification settings. It now
  keeps the others.

### Known issues

- On the desktop, "Update and restart" cannot replace the running build yet. It would stage
  the release's installer file, which holds no runnable runtime, so the update would roll back.
  The Updates screen therefore offers **Download the installer** for such a release: run it
  over the old version and your data stays (`docs/maintainers/updates.md`).

## [1.0.0] - 2026-10-26

First stable release. It is 1.0.0-rc.4 (ef18b5a) plus the git authentication fix below,
merged before the tag. The human chose to release with known gaps. What was tested live, what
only against stand-ins, and what not at all is in the test matrix:
[`docs/release/1.0.0-tested.md`](https://github.com/joelwellbournewood/Forerunner/blob/v1.0.0/docs/release/1.0.0-tested.md).

Installers: Windows MSI (unsigned), Linux AppImage and `.deb`, Android APK (sideloading).
The rc.4 publish run (`release.yml` run 40395549204) produced every one of them, the signed
manifest and `SHA256SUMS.txt`.

### Fixed

- Git over HTTPS sent the GitHub token as a bearer header, which GitHub's git endpoint refuses;
  it now uses Basic authentication. Found by the live docs handover run (V.8) on 2026-10-26.
  1.0.0 includes the fix (merged before the tag); it has no live run yet.

### Known gaps

Passes against stand-ins (the fake provider, the test mail server, the fake git host, the
hosted emulator) are weaker evidence than live runs. Real runs on 2026-10-26 found bugs the
stand-ins had passed over: the git bearer header above; paid model-watch evaluations that fresh
installs started unasked (about USD 13; fixed by the consent rules of ADR 0089 in rc.4); and
on a real phone, one versionCode shared by rc.3, rc.4 and 1.0.0 and a header under the status
bar (the header fix, ee056ae, is not confirmed on the phone).

- **Code tested:** the live suite, the tier 1 critic calibration and the emulator smoke ran on
  a76e259, 94 commits before rc.4. CI is green on the 1.0.0 code (run 40423095845); the V.8 re-run is the only live run on it.
- **Email:** tested only against the test mail server. Not tested with a real mailbox (L.3).
- **Cloud runner:** tested only in process. Not tested on a real host (S.12). Anthropic-hosted
  runs through Claude Managed Agents are planned for 1.1 (the human's wish, reported
  2026-10-26).
- **Push notifications:** tested only against fake FCM endpoints; the app polls. Not tested
  with a real Firebase project or on a device (R.6, K.8).
- **Voice:** works end to end on one Windows PC (CPU and NVIDIA GPU profiles), but first audio
  misses the 1.2 s target (GPU median 1383 ms, then 2139 ms, 4 turns each; CPU about 4 s). Not
  tested on Linux or with cloud voice providers.
- **GitHub:** git over HTTPS is fixed and confirmed live (the V.8 re-run of 2026-10-27 cloned,
  pushed and opened pull request #2). The handover still ends stuck: without a sandbox the
  agent cannot run the check command, so the critic sends the change back and the retry ladder
  spends up to about three more attempts before asking you. Workaround: Docker or Podman, or
  `FORERUNNER_SDK_HOST_COMMANDS=1` (commands then run unsandboxed). That run uses a token with admin rights, which the human chose to keep (reported 2026-10-26).
  Every other pull request in testing went to the fake git host.
- **Desktop app:** the installers were built and published, but no record shows the installed
  MSI, AppImage or `.deb` being run. No real Linux desktop session was tested. The MSI is
  unsigned.
- **Android:** installed and updated (rc.3 to rc.4) on a real phone. Pairing and approvals were
  tested on the emulator only.
- **Updates:** the desktop in-app updater was tested against the fake git host feed only.
- **Model watch:** no deliberate live run; tested on the fake provider. Its only live use was
  the unasked paid evaluations above.
- **Response times:** D.9, D.13 (one task) and D.15 (one clean and one seeded review per tier)
  met live. D.10, D.11 and D.14 met earlier and were not re-measured on the final code; D.11
  only because this build plans in code without a model call. D.8 (voice) not met.

### Known issues

No open P0 or P1 (severity triage of 2026-10-23, re-read on 2026-10-25:
`docs/status/reports/triage-2026-10-25.md`). The findings of 2026-10-26 (the last block below)
were not re-triaged. Every P2 below has a workaround; the maintainer docs' "Known issues"
sections carry the detail.

**Desktop app**

- Settings → Devices pairs phones only; the paired list refreshes on Done or Refresh and the pairing
  countdown follows the PC's clock. Workaround: Refresh; keep the PC clock in sync. [10]
- Pages for the project queue, docs and the import form show "route not available". Workaround:
  add notes in chat (`note.add`) or from the phone; import through `POST /projects/:id/data/import`
  or register data by locator. [12, 78, 152]
- An undo made from the Changes screen is logged with source `chat`. No workaround needed. [13]
- Extension permissions can be approved or denied, not narrowed or widened from the panel;
  a connector update is applied by remove-and-add. Workaround: deny and re-approve. [14, 15, 98]
- The Inbox reloads only when the blocking count changes. Workaround: Refresh. [16]
- Read aloud and spoken alerts play only while the app window is open; a browser tab stays
  silent until clicked; the conversation panel shows a voice reply as text. Workaround: keep the
  window open; read the text. [17, 18]
- Export audit log may do nothing on the Linux desktop shell. Workaround: `fr audit export`. [19]
- The fast-mode card shows an archived project by its id. [9]
- Clicking an OS notification does not open the window. Workaround: the tray or the window. [20]
- Global hotkey: unavailable in a pure Wayland session, delivered only while an X window has
  focus under some compositors, and a press before the window exists is not queued. Workaround:
  X11; press again once the window is up. [22, 23]
- The Linux tray icon needs an AppIndicator host (GNOME: the AppIndicator extension); the window
  and the daemon work without it. [24]
- Windows-only shell code has been built and tested on CI's `windows-latest` only. [21]
- The specialist and skill toggles in the Extensions panel do not yet reach the loader.
  Workaround: set the specialist's `status` in its file. [99]
- The desktop-control banner lives in the app window; while the window is hidden the tray title or
  tooltip is the indicator. [82]
- "Update available" notifications open Settings, not the Updates page. [124]

**Phone (Android) and approvals web page**

- A phone with an old WebView (and the API 30 emulator image, Chrome 83) renders the app
  unstyled. A phone needs a current Android System WebView. Workaround: update Android System
  WebView from the Play Store. [33]
- After the 45 s biometric bound the phone has refused the change but the system prompt stays on
  screen; a late touch confirms nothing. Workaround: dismiss it and tap Confirm again. [35]
- Push-to-talk in the Android app relays the typed line, and the reply is spoken by the phone's own
  synthesis. Workaround: open `/m` in a browser on the phone to record audio. [38]
- Uploads use the web file picker (no share target); queued uploads over 2 MiB in total are held
  in memory and lost if the app closes before they are sent; progress is shown by phase.
  Workaround: keep the app open until the upload is sent; upload again otherwise. [39]
- The phone treats a monthly-cap change as high risk because `/me` does not carry the cap yet. [30]
- The phone's change log is per phone; the desktop's and the phone's logs are joined only through
  the remote command rows. [32]
- Push notifications are a polling stand-in until a Firebase project exists; notices appear only
  while the app is open. (BLOCKERS.md, Firebase row)
- Approvals web page: high-risk answers and chat are not relayed yet ("does not relay chat yet");
  nothing issues the web link and the service does not serve the page's build. Workaround: the
  desktop or the phone; mount the `dist/` folder behind a proxy and start the pairing by the admin
  route. [26, 27, 28, 29]

**Agents, sessions and approvals**

- A plan approved while the agent is busy is `queued` in the scheduler's single slot; a later
  trigger replaces it and the plan is proposed again. [128]
- Open chat confirmations live in memory: a daemon restart drops them and a pending high-risk card;
  a restart also forgets scheduled starts, so an undo of such a start is a no-op. Workaround: ask
  again. [70, 134, 153]
- A bare "yes" typed right after a voice answer is reported "Not done"; nothing runs twice.
  Workaround: type the line again. [136]
- "and" inside a project name splits a typed sentence. Workaround: rename, or let the model parse
  it. [71]
- A line said during a live session reaches the agent after the task in flight; a long task delays
  it. [153]
- Sessions started from a subscription (Agent SDK path) cannot run shell commands or tests unless
  `FORERUNNER_SDK_HOST_COMMANDS=1`; flagged file content is not rewritten on that path and git over
  SSH is unavailable. Workaround: the API-key path; HTTPS remotes with a token. [138, 146]
- The subscription plan share is an estimate (default USD 50 a month) until a probe reports the
  real plan; it can stop subscription work early. Workaround: `FORERUNNER_PLAN_USD_MONTHLY`. [43]
- The critic reviews the diff with the project's checks listed as "not run" at tier 1; at tiers 2
  and 3 it runs only the checks passed to it; a few quality edges in its grading. [73, 74, 75, 76]
- Screenshots taken under desktop control never reach the model; audit rows of that module carry no
  token id; screenshots include overlapping windows. [81, 83, 84]
- Desktop control works through X11/XWayland only and Windows SendKeys are ignored by elevated
  windows. [79, 80]
- After an accepting review at autonomy level 3 the merge waits up to 10 minutes for CI; a
  repository whose CI runs only on push leaves the PR to you. [155]
- CI triggers read check runs only (not commit statuses), a reopened PR is not watched again,
  there is no webhook receiver, and a crash between the poll's cursor save and the start can lose
  that one event's inbox message (the PR still shows it). [150]
- Intake: a daemon that dies during the planning call leaves the intake session running until
  closed by hand; the PR path needs `git` and a host token; a re-run reuses the brief. [131]
- Project docs: the critic's docs-drift check may list `docs/status.md` before the session-end
  write; a project created from chat gets no doc scaffold. Workaround: create from the dashboard.
  [132]
- Source discovery marks nothing as an existing install until a marker is written by hand; GitLab
  and plain git remotes are refused. [133]
- Chat docs search is lexical with no index, reads the last checked-out clone, and the registry's
  chat prompt does not yet mention the docs. Workaround: ask in the doc's own words. [109]
- Memory: contradictions are detected by polarity words only; `fr memory check` and the start-time
  reconcile are not wired; lint-failing lessons are still served; usage is a hit count; the format
  migrator is a placeholder; `offerToProjects` is narrower for direct callers. [103–108, 110]
- The private memory index is unencrypted on disk (like the solo state store); the spec's encrypted
  backup is not built; it is a second schema whose cross-store supersede is refused. [101, 102]
- Fast mode: chat, intake and the model watch's evals never go fast; the critic's model settings
  follow its tiers; a fast request the API served at standard speed is still priced as fast (an
  over-statement); the Agent SDK path takes no speed or output cap. [1, 2, 151]
- A proposed specialist needs at least 10 mechanically checked tasks (rubric-only sets cannot pass
  yet); a promotion is reflected in the registry hash at the next start; no agent tool proposes a
  specialist yet. Workaround: `fr specialists approve`. [5, 6, 210]
- Only coder and researcher have eval sets; researcher grading relies on the rubric and the critic
  for oddly phrased wrong answers. [4, 8]
- Monthly jobs (critic calibration, handover test) have run on the fake provider only; their
  reports are per-install files; a run deferred by quiet hours is lost on a restart. Workaround:
  `fr jobs ... --force`. [156]
- Shared secrets reach an agent on its owner's PC only (the cloud runner has no wrapping key);
  there is no app screen for grants and `propose` is not a chat command. Workaround: the daemon's
  `/secrets/shared` routes. [154]
- The install's wrapping key is an ordinary vault entry; never grant `forerunner.install_wrap_key`
  to an extension or a run. [166]
- An approval card for a production Cloudflare deploy below level 3 is asked twice; custom domains
  are not attached. [64, 65]

**Email, notifications and the cloud runner**

- Email: one connection per operation; HTML-only mail through a small tag stripper; the per-email
  estimate is a constant plus words; the daily digest has no scheduler entry; sends held while paused
  are not resent on resume; a changed mode or mailbox takes effect at the next session or daemon
  start; a mode change from the Settings page has no undo (set it again); the private command marker
  stays in the sent log and audit rows; a refusal whose audit row could not be written is recorded
  only in the daemon log. [85–87, 89–94]
- A cloud command from a human with no cloud runner stays pending until cancelled; an email session
  for a busy agent fails at once instead of queueing; run one watcher per mailbox. [60, 61, 62]
- The cloud runner unlock card needs the runner's key on the answering device; there is no phone
  key-import screen yet. Workaround: `fr runner-key import` on the desktop. [63]
- Notifications: held and digest queues, the dedupe memory and the state service's quiet-hour push
  notices live in memory and are dropped by a restart (the inbox keeps the records); the desktop
  channel probes `notify-send`/`powershell` once per process; the email channel is resolved at
  start; Telegram is one-way and Signal needs `signal-cli` set up by hand; peer messages and email
  commands raise no notification of their own. Workaround: the inbox; restart the daemon after
  installing a notifier. [119–123, 171]

**Browser capability**

- Without Chromium only static pages are read; a Chromium that fails to launch is not demoted at
  run time (restart with it fixed). The block list is the project's and has no UI; the registry's
  researcher names Claude Code's web tools, which the loop path cannot map (name `browser_*`). [44,
  45, 46]
- A capability installed before the `browser_*`/`email_*` rename keeps its old tool names until
  removed and re-added from the catalog (1.0.0 is the first release, so no install is affected).
  [48]
- Redirects 307/308 are followed as GET; a read right after a blocked navigation may see Chromium's
  error page; downloads by URL cannot use page state; a purchase or password guard inside a tool
  call ends the call with `approval_required` and the model re-calls after the answer; a few
  extraction and hidden-text heuristics. [49–56]

**Billing, pricing and the model watch**

- Haiku 5.5's price tier above 100K prompt tokens is not modelled (an under-estimate of up to 5x on
  those calls; the cap check still runs per call); the `claude-opus-5-5-fast` price is assumed at six
  times standard; 5.5 prices date from 2026-10-06 until the weekly model watch confirms them. [40,
  41, 42]
- A model adopted from `fr models watch` on the command line reaches a running daemon at its next
  start (answers in the app apply at once); the cost estimate learns from the plan's figure rather
  than the base estimate; new models are unpriced until a row exists; lower-effort probes exist for
  coder and researcher only. [111–118]
- Connector (MCP) calls report no price; a weekly tier 2+ eval needs a container engine. [97, 140]
- Context compression: the Headroom proxy's panel entry, CLI and savings line are not wired; stored
  originals are pruned after 30 days. [141, 142, 143]

**Sandbox, security and updates**

- Node 22 `fetch` ignores proxy variables inside the allowlist sandbox (use `EnvHttpProxyAgent`);
  the gateway route falls back to `0.0.0.0` with a warning (prefer the sidecar); the sidecar needs
  `node` in the task image or `FORERUNNER_EGRESS_IMAGE`; a symlink planted between the walk and the
  open on Windows is not caught. [157–160]
- Linux without a Secret Service keeps the device key next to the data at 0600 (logged at startup);
  two processes on one file vault are not coordinated (use separate profiles). [163, 164]
- Updates: a release built without `UPDATE_SIGNING_KEY` is unsigned and no install takes it; an
  update that waits for an inbox answer is not re-issued by itself (retry after answering); the
  sync gate learns of a peer's migration lazily; Android updates go through the system installer;
  the Windows MSI is unsigned (BLOCKERS.md). [193–199]
- A connector closed by a global stop reconnects only when the registry restarts; a URL typed for
  a new connector is probed before approval. [95, 96]

**Collaboration and the state service**

- Several state-service instances need sticky sessions and a shared volume; run the GitHub mirror
  and push on one instance. [169]
- The GitHub Projects mirror: item index per process (run one mirror per project), milestones as
  labelled issues, no `task.mirrored_url` column, no "sync now" route, `cost_ledger` not polled.
  [57, 167, 168, 170, 172]
- The mirror's `secret_ref` can name any vault entry (it is only ever sent to the GitHub API);
  the session grant does not add `api.cloudflare.com`. [67, 69]
- Which human shares a project is read from the project's settings until the service exposes
  membership. [72]
- On an install created before 1.0.0 with an empty email, `fr setup --email` makes the next start
  create a second human; `fr doctor` warns. Workaround: `fr setup --human-id <id>`. [129]
- Revoking this PC's own desktop device row refuses high-risk confirmations until the daemon
  restarts. [130]
- Voice: faster-whisper re-transcribes partials; Cartesia opens one WebSocket per sentence; open mic
  without echo cancellation can barge in (use push-to-talk); stored audio has no cap or retention
  (keep storage off); a provider that ignores its abort delays the turn's end. [200–204]

**For maintainers (no user-visible effect)**

- Test hygiene: scenario worlds and helpers compose the daemon by hand; relative imports in the
  e2e project, the app's fake service and the voice package; scenario 6's own reader copy; the fake
  git host's REST-only board and real-time webhooks; no recorded provider traffic yet; the live
  harness's older `FORERUNNER_E2E_LIVE` path; phase 7 gate tests share one world; `newId` has no
  per-millisecond counter; a phone plan's change source is `chat`; the CI e2e step's name; scenario
  3's voice answer and the phone specs' pairing seam still to add; the CDP driver covers the smoke
  only and the CI Android job builds twice; DKIM/SPF verification runs with an injected verifier in
  tests; B.5's four low review findings (inserts need no reason, a stale comment, a shared test id, a
  missing dialog test). [3, 31, 34, 36, 37, 47, 58, 88, 137, 173–176, 178–180, 186, 187, 189–191,
  208]
- Live harness: a call killed before `message_start` and output before the disconnect stay outside
  the ledger; the pre-call estimate can undercount by its heuristic; a crash can leave a tmp ledger
  file; hooks' ledger rows carry no `specialist`; a `0/0` row for a subscription run that ended
  early; projected first audio over the 1.2 s anchor until measured on devices. [177, 181–185]
- Docs and ADRs: ADR 0007's older interface; the cloudflare force-push note; ADRs still to write for
  the specialist, mirror and harness decisions; requirement rows that do not list the shell's test
  modules; the Gradle proxy note; `@forerunner/platform` by relative path from `scripts/`; the
  desktop shell's missing `client` declaration; `gate: "registry"` set by the loop, not the spec
  builder; the file tools' second containment check still lexical (the hooks' real-path check runs
  first); the session handoff does not list lessons; `update_applied` sent while exiting; the
  daemon has no `notFound` handler and no daily-schedule route; the data routes' bounded limits.
  [7, 11, 25, 59, 66, 68, 77, 100, 125–127, 135, 139, 144, 147, 148, 149, 161, 162, 165, 188,
  192]
- Known issues lines a merge left behind after their fix (email routes mounted, `StateApprovals`
  one-shot, `tests/live` in CI, the daemon's voice routes, the Q requirement rows, the solo
  store's desktop row); corrected in the next docs pass. [209, 212]

**Added on 2026-10-25 night and 2026-10-26**

- Android push (FCM) is built but has not run on a device; without `google-services.json` in
  the build the app polls as before. Workaround: the inbox and approvals poll.
- Upgrading from a release candidate: a `.deb` or APK of 1.0.0 may not be offered over
  1.0.0-rc.N. dpkg ranks the candidate higher. On Android, rc.3, rc.4 and 1.0.0 all carry
  versionCode 1000000, because the code ignores the pre-release part of the version. R.1
  showed an APK with an equal code installs over a candidate (rc.4 over rc.3), so the code
  does not tell the builds apart. For the `.deb` (not tested): uninstall the candidate first.
- On rc.3 the Android app's header sat under the status bar. ee056ae pads the WebView below the
  status bar and above the navigation bar; the fix is not confirmed on a phone.
- The voice panel's heard-first-audio figure can be slightly low for hotkey turns and some
  turns can go unmeasured (`docs/maintainers/voice.md`). Workaround: use Send.
- Voice first audio misses the 1.2 s target: median 1383 ms and 2139 ms on the GPU profile
  (RTX 3060, two runs of 4 turns on 2026-10-26), about 4 s on the CPU profile. Workaround: the
  GPU profile where a card exists; text chat (first token median 682 ms).
- The speech-recognition helper crashed once with 0xC0000005 on Windows on a first utterance;
  the cause is not proven. It restarts and retries the utterance. Workaround: say it again.
- The setup wizard's GitHub check lists "Workflows: read (to see CI results)". The code reads
  commit statuses and check runs, not Actions: grant "Commit statuses: read" (setup guide).
  Workaround: follow the setup guide's permission table.

## [1.0.0-rc.4] - 2026-10-26

### Added

- Voice install profiles: none, CPU or GPU, chosen in `fr setup` and switchable from Settings ->
  Voice or `fr voice install|remove|status`; a managed Python 3.12 environment per profile with
  hashed, pinned packages, model download with progress, and a device check with a loud CPU
  fallback (ADR 0090).
- The voice panel shows the reply text as it is generated and the sentence being spoken; a
  Reply: Voice | Text switch (text replies skip speech entirely); pressing Talk interrupts.
- `fr models watch --evals --model <provider/id>` evaluates a named model, with consent and
  within the run budget.

### Changed

- Model watch: paid evaluations run only with the human's consent; the first run on an install
  records a quiet baseline; stale requests the baseline covers close at start (ADR 0089).
- The conversation agent mentions an open request at most once per conversation unless asked.
- Chat and voice replies: thinking off at low effort, a 1024-token cap, a reply cut at the cap
  ends on its last full sentence and is recorded as truncated; a per-turn budget of at most
  USD 0.25 when none is configured (ADR 0091).
- The critic at effort max reviews in one call sized to the budget left (ADR 0028).

### Fixed

- Voice playback cut-outs: a jitter buffer in the player and a drift-free paced sink.
- A crashed speech-recognition helper restarts and retries the utterance once with a
  different decode (on the CPU after a GPU crash), and leaves a traceback.
- Release workflow uploads only the installers (the rc.3 publish hit GitHub's upload limit).

## [1.0.0-rc.3] - 2026-10-26

### Added

- Monorepo scaffold, `@forerunner/platform`, CI on Windows and Linux, secret scan, docs check.
- Shared state schema v1 with SQLite and Postgres adapters, vault, billing sources and routing.
- Agent runtime: enforcement hooks, session budget, kill switch, `fr` CLI with the setup wizard.
- Fresh-install scripts for Windows and Linux, local Postgres helper, release tooling
  (release notes, Android keystore, gates verification, path lint).
- PM intake: a pasted brief becomes one proposal (docs, milestones, tasks, a first-session
  plan) in the inbox, written only on approval (A.2, A.1, J.3; ADR 0055).
- Source discovery: connect GitHub orgs, accounts, repositories and local folders, scan,
  one proposed project per source, existing-install and duplicate detection, accept, rescan,
  remove; `fr sources`; migration 0003 (A.4; ADR 0056).
- Project docs by pull request: the standard doc set scaffolded at project creation and
  `docs/status.md` rewritten at session end (G.5; ADR 0058).
- Cross-project promotion of `general` lessons through the critic at session end, offers
  and Share on the memory page (G.6; ADR 0059).
- Shared secrets wrapped to the named agents' install keys, approved by both humans, served
  by reference; migration 0004 (S.13, S.10; ADR 0065).
- CI results and PR comments start sessions: the daemon polls the git host for the agent's
  open PRs and fires the `ci` and `pr_comment` triggers once per check run, green head,
  comment, review line comment or review, the comment quoted as data and flagged when
  instruction-like; the human's comments fire even when the token is their own PAT (what the
  port writes carries a hidden agent mark); the git host port reads every page of PR comments
  with `since` and lists reviews and review line comments (E.1; ADR 0075).
- The daemon serves the Performance view (`GET /performance?projectId=&days=`) from the Run
  rows and the chat and voice turns: per mode p50 and p90 of first token and total time
  against target, met or not, and the effort in force (the project's speed-versus-quality
  slider in every mode it reaches, from the principal's D.4 effort setting where one is set,
  held at the registry's `max_effort`); the intake call writes a Run row and chat replies
  record their total time, effort and project (D.7, D.19).
- Settings → Devices on the desktop: pair a phone from the QR of the `fr://` link with the
  typed code and its expiry, list the paired devices, revoke one at once; the daemon's
  `/devices` routes keep the state service's admin token out of the app (R.2; ADR 0009).
- Settings → Capabilities → Email: the capability's routes on the daemon, a page per agent
  with the mode picker and the full-discretion confirmation, pause and resume from the tray,
  the command audit (S.15, S.28, S.29, T.14, L.3; ADR 0066).
- What you say during a live session reaches the principal agent at its next task boundary
  (O.9, O.2, E.4; ADR 0078).
- The phone contributes: an Upload screen (photos, files, documents; the cap shown, queued
  offline, idempotent by `clientId`), a Reviews screen (PRs and critic findings; comment,
  approve, reject, high risk behind the biometric prompt) and push-to-talk relayed to the PC's
  voice loop as a `kind: "voice"` remote command (R.5, R.3, O; ADR 0080).
- Opus fast mode per project for urgent work: API-key runs on the Opus rung, specialist and
  critic, are sent with `speed: "fast"` and priced apart as `claude-opus-5-5-fast`; a
  subscription ignores it with an audit row (D.20; ADR 0057).
- The quick chat searches the project's docs and the principal's lessons under measured token
  budgets and cites the paths; `memory.record` keeps a lesson the human states (J.1, O.2;
  ADR 0061).
- At autonomy level 3 the runtime merges a reviewed PR after an accepting review, once its
  checks and commit statuses pass, rebased when the base moved (J.9; ADR 0062).
- Read aloud and spoken alerts: the project and session summaries through the daemon's voice
  provider, `summary.speak`, and a voice channel for urgent notifications (L.6, A.6; ADR 0063).
- Monthly jobs: the critic calibration with its drift notice and the docs handover test on a
  fresh agent that files a docs task where it got stuck (H.7, P.15; ADR 0060).
- A global hotkey brings up the conversation and starts a push-to-talk turn; the chord is
  changed in Settings (O.1; ADR 0064).
- The voice providers enabled in the Extensions panel are the ones the daemon uses, read again
  at every voice session (O.4).
- Milestone and session plan changes carry author and reason; the Plan tab's milestone edit
  asks for one; migration 0005 (B.5).
- A desktop-control banner on every page and a tray state while an agent controls the
  desktop, with "Stop desktop control" (S.32; ADR 0067).
- The cloud runner unlock card in the desktop and Android inboxes with an auto-unlock window,
  and `fr runner-key` to put a runner's key where the daemon reads it (S.12; ADR 0068).
- A proposed specialist goes live only after the human approves it and its eval set passes;
  `fr specialists approve` (C.5; ADR 0071).
- Model, effort, max tokens, speed mode and timeout per agent and specialist in Settings and
  through `model.settings.set`; temperature only where the provider accepts one (D.4; ADR 0072).
- A speed-versus-quality slider per project that shifts every mode's effort one step, held at
  each registry entry's `max_effort` (D.16).
- The state service sends Android push through FCM HTTP v1 for approvals, finished sessions,
  budget warnings and messages, with quiet hours; the app's Firebase wiring waits for a
  project (R.6, K.8; ADR 0085).

- Import an existing GitHub repository into a project: cloned under the install's data dir onto
  `forerunner/migration-<date>`, the default branch never written, the token by reference and
  sent only to the repository's own origin, a re-import idempotent (A.3; ADR 0069).
- The PM proposes a specialist from a session with `specialist.propose` (`specialist_propose` on
  the model path): medium risk, the human's yes, then the C.5 approval card and eval gate; the
  proposal stays `runnable: false` in code until the gate passes; withdraw as the undo (C.5;
  ADR 0071 point 8).
- An always-human approval answered after its session ended is consumed once by a follow-up
  session of the task that the daemon and the cloud runner share a mark for; a refused late
  answer is consumed and recorded on the task (J.7, S.6; ADR 0088).
- `adding-a-connector.md` filled in and `security.md` describes the injection test suite; the
  docs close-out test asserts both (P.2, P.7, P.11).
- Per-package `test` scripts run vitest from the workspace root on the package's own test
  directory (they matched no files before); `scripts/package-test-scripts.test.ts` pins the shape.
- Android emulator driver: a layout-settle wait, the measurement, hit test and click guard in one
  in-page call before the mouse events, and a fallback ladder announced as `click fallback:` lines
  (shifted mouse click, touch tap, `element.click()`); the hosted emulator smoke passes end to end
  (ADR 0087 amendment).
- `fr vault set <name>` stores a connector secret from stdin or a hidden prompt, never from an
  argument, with one audit row; the shipped `mcp-github` entry references `secret:github_token`,
  the name `fr setup` stores.
### Changed

- Update checks are manual: opening Updates never asks the release feed; **Check for updates**
  does, and installing stays a separate **Update and restart** click. The tray item is
  "Updates…" and only opens the screen. Fresh installs know the project's release feed
  (`github:joelwellbournewood/Forerunner`) and trust its update key `26fae7f48427e5eb`; both
  can be replaced in `update.json` or the environment, and a broken `update.json` turns updates
  off instead of falling back (M.3; ADR 0015 amendment).
- The app's version is one committed value, equal to the tag: `scripts/release-version.mjs`
  writes it into every package and shell manifest (the MSI gets the numeric core), the release
  workflow refuses a tag whose commit carries another version, and the daemon, `fr` and the
  cloud runner report the root `package.json` version.
- An approved plan starts the session it was filed for, bound to the plan the human saw; the
  filing session ends `stopped` instead of `paused` (J.6, J.7, E.1; ADR 0053).
- The Android emulator smoke attaches to the WebView over raw CDP on the page target instead
  of Playwright's browser-level connection (R.1, R.2, R.5, V.3; ADR 0054).
- The inbox is re-checked once more before the session-end writes; a stop read there ends the
  session `stopped` and the handoff says what was and was not written (E.4).
- Email commands need a sending mode other than off: switching to off turns them off with an
  audit row and a notice, and the cloud runner's watcher stands down (T.1; ADR 0081).
- The Known issues entries the 2026-10-23 triage found already fixed are closed with their
  evidence (V.4).

- A cloud voice provider switched off in the Extensions panel is excluded from the registry's
  fallback ("switched off in Extensions"); a cloud row whose grant lost its key is skipped as
  "key not granted" and the vault is never asked; the `voice-local` badge counts any of its
  providers; removing a voice row reloads the voice card (O.4).
- A milestone insert, and a session insert that carries a plan, require a reason and an author
  like every other write (B.5).
- The milestone edit dialog's reason input is `data-testid="milestone-change-reason"`.
### Fixed

- `fr update manifest --version <v>` wrote no manifest: the program's own `--version` took the
  flag (rc.2's publish job, run 40243511397). Program options now count only before a
  subcommand.
- The release workflow's publish job downloads only the build artefacts (the Docker build
  record failed rc.1's run), `SHA256SUMS.txt` covers the signed manifest and never lists
  itself, and the broken manual dispatch trigger is gone.
- Small-project mode: the one milestone is placed after the milestones on file, and a task
  created by email takes the project's default critic tier (B.6; the review of ADR 0051).
- A high-risk change confirmed from the desktop app works on a solo install: the daemon
  registers its own desktop device row and `GET /me` names it (J.3, Q.5, Q.8; the triage P1).
- The live harness records a call the kill switch aborts as `aborted`, and a killed call's
  input tokens stay in the run's cost (ADR 0040 amendment).
- The emulator smoke's clicks are guarded: a click that lands on what moved under the point
  is stopped and sent again, and the runner waits for Home's list (R.1, V.3; ADR 0087).
- A high-risk answer on a phone that cannot confirm is refused with the platform's reason in
  bounded time, and the emulator runner shows the WebView's console (R.5, R.7; ADR 0086).
- Scenario 9's replayed envelope runs once, and the cloud runner's executor keeps a third
  attempt under the project's `critic_ceiling` (R.4, D.3, H.4, V.3).

- `scripts/dev-postgres.sh` set no password and created no database when root ran it with a
  `pg_ctlcluster` server (the SQL now arrives on stdin).
- The phase 2 gate's "offline for 48 simulated hours" clause points at the state service's test
  instead of a skipped placeholder.
- `shell.run()` returns when a killed child exits even if a grandchild keeps the inherited pipes
  open (a clone against a host that never answers no longer blocks the import).
- The startup checklist's "changed since last session" diff reads the last ended session; it read
  the session being started, so the list was always empty.
- Install identity: a recorded `config.json` humanId that names nobody in the configured store
  falls through to the configured email and is re-recorded, never to another human's row; the
  cloud runner's composed runtime is the runner's own agent; `fr doctor` never creates or
  migrates the store; a refused start closes the private memory index (review of
  w4-install-identity).
- Source discovery: a repository URL on another host is refused instead of being read as a GitHub
  source; one scan is bounded at 1,000 candidates; the 409 for another human's source names no
  row; `fr sources` validates kind and status (review of w2-a4-sources).
- Shared secrets: the `secret_ref` mirror keeps the owner's own local grant when a shared grant
  ends; a proposal and a revocation each run in one transaction (review of w2-s13-shared-secrets).
- The handover job checks the fresh agent's memory in the store the memory loop reads (review of
  w4-private-memory).
- Saving the mailbox form keeps the stored TLS, folder and drafts-folder values; the sent-log
  `since=` query takes an ISO instant only (review of w2-email-page).
- PM intake: a proposal with a dependency cycle is refused before it reaches the inbox and an
  approved proposal the writer refuses is recorded once instead of retried for ever; two installs
  apply one approval once; an intake session a dead daemon left running is closed at its deadline;
  a brief that embeds the intake's own markers stays data; a new brief while a proposal is open is
  refused with 409 (review of w2-a2-intake).
- The standard doc set is scaffolded on every project creation path (an accepted source proposal,
  chat and voice `project.create`) and after a rejected intake; the install marker
  `.forerunner/project.json` is written with the doc set so a scan recognises a repository
  Forerunner manages; the critic's drift check leaves `docs/status.md` to the PM (review of
  w2-g5-docs).
- The human is told why a cross-project promotion was declined; an accepted-offer copy cannot be
  proposed again (review of w2-g6-promotion).
- `keystore.properties` escapes non-ASCII as Gradle reads it; the secret keystore, password and
  alias are checked with `keytool` before the build; `release.yml`'s SDK setup names its packages
  (review of w4-android-signing).
### Security

- Always-human approvals: one answer admits one call, spent by the durable port as it is
  handed out and keyed on the raw canonical input (S.6, S.1, J.8, J.10; ADR 0052).
- Email routes fail closed when mounted without an identity port and an owner-check refusal
  is an audited 403; the log masks every key-name form and an empty-user connection string
  (S.4, S.15; ADR 0084).
- An install on a shared store binds to its own human by selector (`FORERUNNER_HUMAN`,
  `fr setup --email`, `config.json`), never to the store's first row, `identity_ambiguous`
  otherwise; `fr doctor` names the binding (F.1, S.4, U.2, U.3; ADR 0082).
- Private memory next to a shared state: a local SQLite index routed by scope; the Postgres
  adapter refuses an `agent_private` write with `MEMORY_SCOPE_VIOLATION` (G.1, G.3, S.1, S.10;
  ADR 0083).
- The Android release APK is signed from the keystore the build writes and verified with
  `apksigner` in the Android and release workflows (R.1, M.3).
- The wave-1 review findings: a Cloudflare approval card shows a `secret:` reference, never
  its value, and an approved plan starts once, under the cap the human saw, on every answer
  path and on the cloud runner (S.4, S.6, J.6, J.7, B.6; ADR 0052 and ADR 0053 amendments).
- Reserved `forerunner.*` secret names (the install's own wrapping key first) are refused on every
  grant, share and reference path with `secret_reserved`; a shared-secret proposal naming the
  wrapping key would have wrapped the install's private key to the peer.
- A private lesson's text no longer reaches the shared store through the weekly consolidation's
  approval request (ids only next to a shared state; ADR 0083 amendment).
- Revoking a device drops the shared-secret copies wrapped to it; only the owner's install can
  revoke a shared grant (the recipient's daemon got 403); revoked installs are refused on serve
  and never targeted again.
- The GitHub token is never sent to a `Link` page on another origin (the release upload origin is
  the one opt-in).
- An email mode change from the Settings page goes through `email.mode.set` (the high-risk card,
  this PC's device answer, the change log and undo); the daemon's `PUT` refuses a mode change
  (403, the command named); `email.mode.set` refuses another human's agent.
- A tagged release refuses to build without the Android release keystore secret and its verifier
  refuses a development-signed APK (ADR 0015 amendment).
- A "stop" said or typed during a live session is the kill switch even with other words in the
  sentence or a change card pending; `/chat` and `/chat/stream` refuse a body naming another human
  (403) and a line never reaches another human's live session (ADR 0078 amendment).
- Cross-project offers follow the repository's ownership rule on a shared store; a proposed lesson
  text is screened by the injection gate again (ADR 0059 amendment).
- The docs clone's token is scoped to the repository's origin (ADR 0069).

### Known issues

Moved to the `[1.0.0]` section, the list that shipped with 1.0.0.
