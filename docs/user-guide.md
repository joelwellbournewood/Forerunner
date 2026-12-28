# Forerunner user guide

What Forerunner does for you day to day, and where to look when something needs you. For
installation and first run see `setup-guide.md`. This guide ships with every release and grows
with it; a section marked "coming in this release" names a feature whose final shape lands with
a later milestone of the 1.0 build.

## The idea in one paragraph

You have an agent (Alice by default; rename it under Settings → **Your agent**) that works on
your projects in sessions: it reads the
state of the project, plans what fits the budget you gave it, claims each task before it works on
it (and, when another person's Forerunner works on the same repository, announces it on GitHub and
leaves the work that one announced), does the work in a sandbox, opens pull requests, asks you only
when it must, and leaves a handoff note. Every limit (money, steps, time, tools, files, domains,
autonomy) is enforced by the runtime, not by a prompt. You can stop everything at any time with
the kill switch.

## What works and what doesn't yet

Version 1.0.0 was released with known gaps. Some parts were tested live, on real PCs, a real
phone and real accounts. Others were tested only against stand-ins we built. A few were not
tested at all. The full matrix is [docs/release/1.0.0-tested.md](release/1.0.0-tested.md).

In short:

- **Tested live:** chat and coding sessions on an Anthropic API key and on a Claude
  subscription (their pull requests went to a test git host, not GitHub); the critic; voice on
  one Windows PC; installing and updating the Android app on one real phone. Most of these runs
  used code from before the last release candidate; only the GitHub run below used the 1.0.0
  code.
- **Slower than the target:** voice. The first spoken word comes about 1.4 to 2.1 s after you
  release Talk on a GPU, about 4 s on the CPU profile. The target is 1.2 s.
- **Tested only against stand-ins:** email tasks, the cloud runner, push notifications on the
  phone, the in-app desktop updater, two people's Forerunners on one repository (each on its own
  computer, meeting on GitHub), and a budget cap
  stopping a session (no live run hit a cap).
- **Not tested:** a real mailbox, a real cloud runner host, a real Firebase project, voice on
  Linux, cloud voice providers, pairing a real phone, and running the installed MSI, AppImage
  or `.deb`.
- **GitHub:** a live run on 1.0.0 cloned this repository, pushed and opened a real pull
  request.
- **Docker:** tasks that get a full review run only in the Docker
  sandbox. On a PC without it they wait instead of failing; Settings → **Sandbox (Docker)** says
  what to do (below, under Sessions). The switch to Linux containers and the sandbox download
  on a real Windows PC with Docker Desktop were not tested by CI. Without Docker or Podman, a
  lighter task's commands run on your computer as you and can read and write any of your files,
  not only the task's folder.

The phone shows notices only while the app is open, because push is not set up yet. Email and
the cloud runner are built and pass their tests, but you are the first to run them for real.

## Home

The header has **Home**, **Inbox** (with how many cards need you) and **More** (Memory,
Extensions, Changes, Performance, Updates), and the gear for **Settings**. While a session
works, a bar under the header says what runs, on every page (see "Seeing what runs").
Without a Claude key a bar says "Claude is not connected: planning and tasks need it. You can
still add tasks." with **Connect** (not on the setup page Connect opens).

Home shows, top to bottom:

- **Needs you**: every card waiting for you in any project, one line each with **Answer**
  (it opens that card in the Inbox), or the card's own button when there is nothing to answer
  (a refused key's **Save a new key**).
- **Working now**: who works on what in which project, for how long, with **Open**.
- **Projects**: one row each, with the project's status in one sentence, "3 of 7 done", and
  the one button that fits: **Answer**, **Open running session**, **Continue** (starts a
  session that works until nothing more can run), **Set up Docker** or **Open Tasks**.

The sentence says, first match first: "Waiting for you: approve the plan" or "Waiting for you:
2 questions"; 'The coder works on "Style the page" (3 of 7 done)', in the words of the bar at the
top; 'Stuck: "Style the page" failed; 2
tasks wait on it' or "Waiting for Docker: 1 task"; "Ready to continue: 3 tasks ready" (without
a Claude key "Ready: 3 tasks. Claude is not connected." with **Connect Claude**, and while
sessions are stopped "Ready: 3 tasks. Sessions are stopped.", the bar at the top having
**Allow sessions again**); "Drafting the plan…" or "Planning failed: Claude did not answer" with **Try again** (without a
Claude key: "Planning failed: Claude is not connected" with **Connect Claude**), or "You
rejected the plan. Nothing from it was written." with **Draft a new plan**; "Done: all 7 tasks. Your
files: <folder>". On a repository, done work whose pull request is not merged yet is named:
"Done: all 3 tasks. 1 pull request and 2 tasks wait for you on the Overview." with
**Open Overview** (a pull request that waits for a commit in its task's folder, was closed,
could not be rebuilt or has a failed check needs you there, and is never said to wait to be
merged). The project's page has the reason in full. Home and the project pages follow
the work as it happens: no reload needed.

**New project** asks for a name, a goal, a short brief and a repository link; the agent drafts a
plan for you to approve. The project starts at your default autonomy (Settings → Basics; each
project's own autonomy is under Settings → Advanced, by name) and becomes the active project.
Changes lists the creation once ("Created the project … and made it the active project."); its
**Undo** removes the project and makes the project you had before the active one again. "Go
back" in chat returns to the project you were on before New project. After the Undo the name is
free for a new project, the project's open cards leave the Inbox, and Changes shows its rows as
"… (removed)", without Undo. A removed project starts nothing, by itself or by a press: its page
(from an old notification or a bookmark) says "This project was removed." with no Start session,
a start asked for anyway is refused with 'The project "…" was removed, so nothing of it runs.',
work that waited for a Claude credential or a monthly handover of it no longer starts, and a
plan still being drafted when you pressed Undo is never filed. While a session of the project
runs, its Undo waits: Changes says "Cannot be undone now: a session of … is running. Stop it
first."
The goal is optional when you write a brief: left empty, the brief's first sentence is the goal.
Without a repository link, a brief of a sentence or two (under 200 characters, no list) gets a
small plan: one milestone of one to three tasks and two short documents (if the agent plans
more, Forerunner asks it once more for a smaller plan). Its tasks are reviewed like any other:
the critic checks each one after the agent has done it. A longer brief or a list of features
gets a full plan.

**One repository is one project.** A GitHub repository or a folder belongs to one project: every
spelling of a repository counts as the same one (`https://github.com/o/site.git`, `o/site`,
`git@github.com:o/site`), and a folder inside a linked folder counts as that folder. New project
on a repository another project uses makes nothing and says so: 'o/site is already the project
"Site". Open it, or add this to it as new work.' with **Open it**, **Add to it** (when you wrote
a brief or a goal) and **Cancel**. **Add to it** sends your brief to Site's planner, which plans
only the work that is not already in the project (no second set of documents) and files the plan
in the Inbox as for any brief; its card says what the new tasks cost and nothing about documents,
since approving it writes tasks only. The same holds when you ask in chat or by voice ("make a project
for o/site": chat answers the sentence and offers Site), for Sources and for the Data tab's
GitHub import. A link on another git host is refused: 'Forerunner works with repositories on
github.com, not gitlab.com. Link a GitHub repository or a folder.' A folder you link by its full
path (such as `/home/you/octocat/Hello-World` or `C:\Users\you\octocat\Hello-World`) is never
taken for a GitHub repository, whatever its folders are called: GitHub is asked nothing about it,
and the plan's docs are written on this computer.

**Working with someone on one repository.** When the repository already is a Forerunner project
on another computer (a colleague's, or your own earlier install), New project says so, for
example 'o/kite is already the Forerunner project "Kite club", which is not on this computer;
last active on GitHub on 3 Nov. Work on it together, or take it over if nobody works on it any
more.' **Work together** makes "Kite club" here as the same project: nothing on GitHub changes,
each of you keeps your own tasks and merges your own pull requests, this computer never touches
the other Forerunner's pull requests, and each Forerunner keeps its own comment on the project's
pinned status issue on GitHub (below, "The status issue").
Its Overview says 'Shared on GitHub with another Forerunner: each keeps its own tasks.'
**Take it over** is for a project nobody works on any more: the repository then names your
project (its next docs pull request replaces the other project's marker and says so in one line;
the other project's pull requests stay as they are). It is offered only when no other GitHub
account updated one of that project's pull requests in the last 14 days; otherwise the offer says
who and when: 'worked on by ada, last active 8 Nov. One repository is one project, so work on it
together here.' ("another GitHub account" when GitHub does not name the account). If GitHub cannot be read when you create the project, the project is made, and
its Overview tells you later if the repository turns out to be another Forerunner's.

**How two people work on one repository (2026-11-30).** Each of you runs your own Forerunner on
your own computer, with your own Claude key or subscription, budgets and caps; nothing of yours
(your chat, costs, budgets, other projects, setup email) leaves your computer, and there is no
shared database or server. You meet on GitHub:

1. One of you makes the project from a brief on the repository. Its docs pull request holds
   AGENTS.md, the guide every agent working in the repository follows, and a one-line CLAUDE.md
   that points to it. *Check in the app:* open the docs pull request from the Overview; it has no
   docs/status.md.
2. The other links the same repository with **New project** and presses **Work together** (there
   is no **Take it over** while the first person was active on GitHub in the last 14 days). Each of
   you may have the project in a folder of your own as well: fill in both fields, and the files
   arrive there (2026-12-27). *Check in the app:* the Overview says 'Shared on GitHub with
   another Forerunner: each keeps its own tasks.'
3. Each of you plans and starts your own work. A task that names its files is announced in your
   Forerunner's comment on the pinned status issue as soon as it is planned ("Planned next"), then
   when it starts ("Working on now"), and work in a folder also when it is done ("Done lately").
   Your planner is given what the other Forerunner announced, did or merged and leaves it out. **The
   first to plan a task has it:** yours is left to the other with one line in your session's log, as
   long as they were active in the last two days. When they did it already, yours says 'is done by ada's
   Forerunner: mark it done in Tasks.' (2026-12-27). *Check in the app:*
   the Overview's **On GitHub** shows "ada's Forerunner" with what it works on, its pull requests
   waiting for its person's Merge (with **Open on GitHub**, never **Merge**) and its last session,
   read from GitHub about once a minute without a reload.
4. Each of you merges only your own pull requests. *Check in the app:* your Overview lists the
   other's waiting pull requests as information only.
5. The first time the other Forerunner's comment appears, your Updates say so once ('bob's
   Forerunner works on "Team site" too: its work shows under On GitHub.'), never as a card, and not
   again after a restart; after each of its sessions, one Updates line says what it did.
6. When GitHub does not answer, your work goes on and the Docs tab says 'Status on GitHub: last
   updated 14:05; it updates when GitHub answers.'; your comment is updated once it answers.
   (2026-12-01) A task whose work is done while GitHub does not answer keeps its work on your
   computer and reads 'Accepted · pull request opens once GitHub answers'; your next Start once
   GitHub answers opens its pull request without paying again, and the Inbox gets one Update
   that says so. The project's header counts only opened pull requests as waiting for your
   Merge and says the others apart in the same line: when only those wait, 'Done: all 2 tasks.
   2 pull requests open at your next Start once GitHub answers.'; beside ones that wait for
   you, 'Done: all 4 tasks. 3 pull requests wait for you; 1 pull request opens later.', and the
   Overview lists those 3 under "Waiting for you to merge" while its Next says when the fourth
   opens (2026-12-04). It names Forerunner's docs pull request apart from your tasks' ('1 pull
   request and the docs one wait for you to merge.'), so its count is the one the Last result
   gives for the session (2026-12-02); it does so in the short form too ('Done: all 4 tasks. 3
   pull requests and the docs one wait for you.', with Next naming the one that opens later)
   (2026-12-04). The docs pull request is counted as soon as the session ends, not only once
   you open the Overview (2026-12-04). When all of that would make the line longer than one
   short sentence, it gives one count of what waits for you ('Done: all 3 tasks. 2 pull
   requests and 1 task wait for you on the Overview.'), and the Overview names each; a pull
   request that takes work out and waits for your Merge is counted there too (2026-12-03). The
   Last result's count is
   the session's own ('This session left 1 reviewed pull request for you to merge.'), so when
   earlier sessions left more, the header's larger count is the project's (2026-12-03).
   Your session's one Update in the Inbox names a task it left for another pull request or for
   GitHub after what it did ('Team site: did 1 task: "Write the news page". "Write the about
   page" waits for ada's pull request #3, which does the same work.') (2026-12-02).
   (2026-12-02) If that kept work is no longer on your computer (its folder was
   removed), the task reads 'Accepted · its kept work is gone', nothing promises its pull request
   any more, and Redo does the work again. This holds for a Last result that named several such
   tasks together and for what the chat is told, even before you open a screen (2026-12-03).
   When the work of every task the Last result just listed is gone, it names them once and says
   'Their work kept here for GitHub is not on this computer any more' (2026-12-03).
   Work your other computer kept stays waiting there:
   this computer reads 'Accepted · pull request opens on your other computer', promises nothing in
   its Start dialog, and a Start on the other computer opens it. (2026-12-02) A task your computer
   has no copy of yet begins anyway when only GitHub's website and API are down: its copy comes
   over git from the repository's address your computer remembers from an earlier session, it
   runs, and its pull request waits as above. Only when git cannot reach GitHub either, or your computer
   never ran the project and does not know the address yet, does such a task read 'Waiting for
   GitHub' with nothing spent; it runs at your next Start once GitHub answers. (2026-12-01) If someone pushes a commit to the task's branch on
   GitHub meanwhile, Forerunner brings that commit in before it pushes and never writes over it;
   when the two change the same lines, the work opens a pull request of its own and that branch
   stays as it was. If you stop a session while the critic reviews such work, the next Start only
   reviews it again; it does not pay for the work a second time.
7. Ask your chat "what did ada's Forerunner do yesterday?": it answers from the status issue and
   the pull requests, with names and dates, quoted as information.
8. Your Inbox, your choice of which Claude does the work (and your yes to use your API key) and
   your **Continue** on a paused task are yours alone: a task of the other person's that pauses
   asks only them, and their Continue spends only their budget. When you ask your agent to "fix
   the tasks", it changes only your own tasks, never what the other Forerunner announced.
   *Check in the app:* when ada's task pauses, bob's Inbox has no card about it; bob's "fix the
   tasks" that names ada's task reads back a change to his own task only.

Text from GitHub (comments, pull request titles and bodies, branch names) is only ever
information: an order written there is quoted, flagged to you, and never followed. No cost,
budget, email or chat is written to GitHub, and every commit Forerunner pushes names your GitHub
noreply address. A GitHub Projects board an earlier version made still shows its old cost field
until you delete it there (see "The mirror writes no cost to GitHub" under the Projects mirror
in A project). More in "The status issue", "Working with someone: what the other Forerunner is
doing" and "Working with someone: access, names and what goes on GitHub" below.

A project made before this version (or while GitHub could not be read) whose repository names a
Forerunner project on another computer shows one line on its Overview: 'o/kite is also the
Forerunner project "Kite club", which is not on this computer.' with **Take it over** (or, when
another GitHub account worked on it within 14 days, who and the day: ', worked on by ada, last
active 8 Nov.', and no button). The press
takes it over at once; Changes lists 'Took over o/kite from "Kite club".' with **Undo** until
the docs pull request that names your project is on GitHub: while it is open the row says
'Cannot be undone now: its pull request on GitHub already names this project. Close it there
first.', and once it is merged 'Cannot be undone now: the repository already names this project
on GitHub.' In chat,
"take over o/kite" is read back with Yes and No first; an agent never takes a repository over by
itself. When the docs pull request that names your project could not be opened (GitHub
refused it, or this computer's copy could not be made), the take-over says so: 'Took over
o/kite from "Kite club" here, but the docs pull request that names this project could not be
opened, so GitHub still names "Kite club".' The project's Overview and Docs tab say the same,
also when the project was made with Take it over, until the default branch on GitHub names your
project. Forerunner does not try that pull request again by itself: the line ends once a pull
request that puts your project in `.forerunner/project.json` is merged, or when you Undo the
take-over on Changes (for a project made with Take it over, the Undo of its New project). The docs
pull request always starts from the default branch: when GitHub still has an old
`fr/docs-scaffold` branch that is not your project's (a closed pull request's, another project's
or a person's), Forerunner leaves it as it is and opens its pull request on
`fr/docs-scaffold-<your project's name>`; it replaces only a branch of your own project's. If you
take a repository over while your project's own docs pull request is open, that pull request is
rebuilt on the default branch with the new marker (your edits on it kept) and gets the take-over
line as a comment. After the **Undo** of a project you made with Take it over, New project on that
repository offers Work together and Take it over again. A project you work on together never writes docs:
a doc it does not have reads 'The other Forerunner of "Kite club" writes this doc on GitHub;
this project does not write docs.' on the Docs tab, with no "missing" mark.

**When two projects use one repository.** Projects made before one repository was one project
(or two folders inside each other) can share a repository. The Overview of each says so, for
example '"Site" and "Kite club" both work in o/site.', with **Make one project** and the line
"You choose which to keep; the other's tasks, plan and cards move into it." Both keep working
until you choose; nothing is stopped or held. The dialog shows each project's tasks, open pull
requests, what it spent, its budgets, who merges and what research may read, and you pick
**Keep "Site"** (or the other). It says what moves ('The tasks, plan, cards and pull requests
of "Kite club" move into "Site".') and what stays ('"Kite club" keeps its sessions, changes and
spending to read; no budget changes.'), and which setting applies to the moved work. **Make one
project** moves everything in one step: Changes lists 'Made one project: "Kite club" joined
"Site".' with **Undo** ('"Kite club" is its own project again.'). Open pull requests of the
moved tasks keep working: Merge and the reviews go on from "Site".

A project that joined another is closed: its page says 'Joined into "Site" on 9 Nov.' with
**Open it**, and nothing starts from it. It takes no new work: its Tasks tab has no New task
and says 'Its tasks are in "Site".' with **Open it**, its Chat is kept to read ('This chat is
kept to read; ask about its work in the Chat of "Site".'), and so is Talk on its pages (the same
line with **Open it**, no message box and no Talk button; the hotkey and the palette's Talk
start no voice turn there), and its Overview has no note for a next session. A task, a note or a change asked for it anyway is answered '"Kite club" joined
"Site", so its work runs there.' and nothing is written. "Site"'s Overview says 'Includes the work of "Kite
club".', its Sessions tab '"Kite club" had 3 sessions before it joined.' with Open, and its
Costs tab 'Spent in "Kite club" before it joined: $3.20'. Chat answers about "Site" with
what "Kite club" did before it joined. In chat, "make Site and Kite club one project, keep
Site" is read back with Yes and No first; chat never chooses the project to keep for you.

**When a project here is another Forerunner's project on GitHub.** A project made before the
one-repository rule (or while GitHub did not answer) can use a repository that is already
another person's Forerunner project. Its Overview says so ('o/kite is also the Forerunner
project "Kite club", which is not on this computer.') and offers **Work together** first, with
'This project's tasks, plan and cards move into "Kite club"; both Forerunners work on it.' The
dialog reads GitHub again and says what the press does ('"Site" becomes "Kite club", the project
GitHub knows: its tasks, plan and cards move into it, and this Forerunner works on it together
with the other one.') and what changes on GitHub: 'On GitHub the old status pull request
#4 of "Site" is closed, with one line saying why, and its planned tasks are listed for the other
Forerunner; nothing of theirs is touched.' (or 'Nothing on GitHub changes now.'). **Work together** moves everything in one step; Changes has its **Undo** ('"Site"
is its own project again.'), also after Forerunner starts again. When GitHub does not answer,
the dialog and the press say 'GitHub did not answer, so the project cannot be checked. Try
again.' and nothing moves. In chat, "work on o/kite together" is read back first: 'Work on "Kite
club" together: this Forerunner joins it as the same project. Nothing on GitHub changes now.'
with Yes and No. When your project's guide could not be updated on GitHub because every branch
it may write its docs on holds someone else's pull request, the Overview says so in one line:
'The repository guide on GitHub was not updated: every branch this project may write its docs on
holds someone else's pull request.'

**Add to it** (New project on a repository a project here uses) lands on that project at once;
its page says 'Drafting the plan from your brief…' until the plan waits in your Inbox. A new
brief for it meanwhile is answered 'A plan for "Site" is being drafted; answer it once it waits
in your Inbox.' If Forerunner quits or closes before the plan is drafted, the page says so when
you open it again ('Planning failed: planning was stopped before it finished.' after a Quit,
'Planning failed: Forerunner closed before the plan from your brief was drafted.' after a crash),
and **Try again** drafts it from the same brief. A plan that failed or waited for Claude is
drafted again from the brief you gave with Add to it, not from the project's first brief.
If the project already holds everything a brief asks for (in your tasks, announced by the other
Forerunner on GitHub, or merged there), the page says so instead of a plan, naming whose work holds
it: 'Nothing new to plan: everything this brief asks for is already announced by ada's
Forerunner.' No card waits in your Inbox and nothing is written (2026-12-01).
The sentence names only whose work holds the brief: your tasks, the other Forerunner, your other
computer, or what is merged on GitHub. It knows whose work it is from the titles Claude names, or
else from the titles that match your brief's words; when neither tells, it names no one: 'Nothing
new to plan: everything this brief asks for is already in the project.' (2026-12-03). A brief the project holds only in part gets a plan for the
rest, which waits in your Inbox as usual. **Close** beside the sentence puts it away on every tab,
also after Forerunner starts again; a later brief that adds nothing says so again (2026-12-01).

A new task you ask for in chat is added at once, with Undo; the line quotes what the chat worded
itself.

Making one project waits while something of either project is under way, and says what to do
first: 'A session is working on "Kite club". Make one project when it ends.', 'The plan of
"Kite club" waits for your answer. Answer it first.', 'A pull request of "Kite club" is being
merged. Try again in a minute.', 'A session of "Kite club" waits to go on at 15:40. Make one
project after it ran, or cancel it first.' Undo waits the same way while a session works on the
kept project, while a moved pull request is being merged, or when a task depends on one that
came from the other project ('"Shop page" waits for "Cart", which came from "Kite club":
change that first').

The header names the project you are looking at. The active project (the one chat, voice and
the phone talk about outside a project page) is what you pick in the header's list, the
palette's "Switch project" or by opening a project from Home; saying "switch to …" in chat or by
voice changes it too. A project's **Chat** tab always talks about that page's project. Each
switch is listed in Changes.

The header says **connected** while Forerunner's background service answers. When it stops
answering (or refuses this window after a restart) the header says **not connected** with a
**Retry** button and a line saying why; the app keeps trying on its own and says **connected**
again as soon as the service answers. While it is not connected, nothing on the screen says a
session runs: the run bar says "Not known now: Forerunner's background service does not answer.",
a project's line leaves out what its session works on, its button reads **Open the session**, and
a task that was running reads "Not known now" (on its row, in Next and in the Last result). As
soon as the service answers, each place says what is true again.

## A project

The project's page starts with its name and its status in one sentence with its button (as on
Home, except a start: **Start session** beside it is the page's one start button).
**Start session** reads **Open running session** while a session works on it. The tabs
are **Overview**, **Tasks**, **Timeline**, **Chat** and **Files**; **More** holds **Sessions**,
**Docs**, **Reviews**, **Costs** and **Data**. A tab keeps the Tasks tab's filters, so you find
them as you left them; an open file or task stays on its own tab.

- **Overview**: where the project stands and what happens next. The cards of this project that
  wait for you, each with **Answer** (a plan that waits for your approval is not among them: the
  line above the tabs shows it, with **Open the plan**); **Working now** (the task in flight, for how long, with
  **Open**); **Last result** (the last session's result in at most three lines, with **Open the
  session** and "Read aloud", and **All 3 sessions** once the project has had two or more; when
  something it left for you has moved on since, a line says what it is now, such as 'Since then:
  "Write the README" is done.'); **Next** (the open tasks in the order a session runs them, each
  with its status, worked out when you look); **Your files** (the project's folder by a name you
  know, "Atlas's folder" for the folder Forerunner keeps for the project or the folder's own name
  for one you linked, with its full path when you point at it, **Open folder** in the desktop app
  and **Copy path**, and the files the last session changed; for a
  project linked to a GitHub repository instead: the repository with its link, and **Waiting for
  you to merge**, each pull request with **Open**, since merging on GitHub is what puts the work
  into the repository's default branch; they are grouped by who checked them: "Reviewed by the
  critic", "Accepted by you at sign-off", "Marked done without the critic's review", and
  Forerunner's own docs pull requests (the project's docs and its status), which you merge when
  you like. The Last result says how many reviewed pull requests that session left for you;
  this list is every one that waits now. When GitHub's limit on reads is reached, the list says
  so and until when, "GitHub's limit on reads is reached until 5 March 14:05, so the pull
  requests are not listed."; the limit lifts by itself, and your GitHub token needs no change);
  **Decisions** (each question you answered with your answer, your name and the day: "Where
  should the page be published? Only as a local file for now. (Robin, 1 Nov)", the plan you
  approved, and the decision records in the project's folder, which open in Docs); and **Note
  for the next session** (one box; see below). Peers appear only when another agent of yours
  works on the project; another person's Forerunner is never one of them: what it does shows
  under **On GitHub** on the Overview.
- **Files**: the project's folder on this computer (its own folder, the folder you linked, or
  this computer's copy of its repository as merged: work still in a pull request is on the
  Overview) as a list with sizes and when each file changed; the folder is named as on the
  Overview, and a repository's copy by its path. A project without a repository
  keeps its folder's history in git: `git log` there shows 'Workspace before "<task>"' before
  each run and, at the end of each session, 'Did "<task>"' with "Committed by Forerunner at the
  end of the session started 2026-11-15 12:09 UTC.", never an id.
  Click a file to read it here (text files; nothing can be changed from this tab). **Open
  folder** (desktop app) opens it in your file manager; **Copy path** copies where it is. Until
  the work writes something it says "Nothing written yet". For a repository project the line on
  top says when the copy was last brought up to date ("As merged on GitHub, updated 14:05."):
  Forerunner does that after every merge, the ones it makes and the ones you make on GitHub
  (within about a minute), with no session needed, and the list follows without a reload. The
  copy is Forerunner's own, under its data folder (it does not link your own working folder):
  keep your own files in its Local only folder, not beside the merged ones. If you changed a
  file in the copy that a merge changes too, or left a file where a merge brings one, Forerunner
  never overwrites it: the copy stops following and the line says so and why ("This computer's
  copy of o/r has not followed merges since 14:05. You changed README.md in this copy, and a merge
  changed it too: move your change out of the way and the copy follows again."). A file an editor
  saved with Windows line endings (CRLF) counts as your own change, even when its text looks the
  same. Move your change away and the copy follows again within about a minute, as it does after
  a merge. On Windows, a repository that holds names Windows cannot hold (a name with `:` or
  `?`, a name such as `CON`, or two names that differ only in capitals, such as `README.md` and
  `readme.md`) gets no copy, and the line says which and what to do: "Windows cannot hold CON.txt
  and readme.md from o/r, so this computer makes no copy of it: rename them in the repository,
  then try again. ..." Its tasks wait for you with the same words, before anything is paid.
- **Local only** (on Files, for a repository project): a folder inside this computer's copy,
  "Stays on this computer. Agents can read and change it, and use what it says in work that goes
  to GitHub." Put files there that the work may use but that must stay out of the repository
  (notes, data, drafts). An agent reads what its task needs from it, and what it reads goes to
  Claude and can end up in what it writes: keep passwords and keys, and anything no one else may
  know, out of it. **Open folder** beside it opens that folder. Each task's run gets a copy of it in
  its own folder and gives back what it changed or added; a file it deleted stays with you. If
  you change a file there while a run uses it, your version stays and the agent's is kept beside
  it as "notes (from <task title>).txt", and the task's result says so. Forerunner never uploads
  it: a branch that holds any of it is not pushed, and the task says so. A repository that
  already has a folder called "Local only", in any capitals ("local only" too), gets none ("No
  Local only folder here: …"). If "Local only" in this computer's copy is a link to another
  folder, no task gets it and nothing is written through it; Files says so, and once you remove
  the link Forerunner makes the folder again. If the
  repository starts to have one later (someone commits a file into "Local only" on GitHub), none
  of your files there is lost: they stay on this computer and are never uploaded, a file of yours
  with the same name as one of the repository's is renamed "notes (yours).txt", and Files says
  which. Agents no longer get them then.
- **Timeline**: the whole project from its first day to its last planned step. The line on top says
  how much is done, what it cost, what goes on now and what waits for you. The map has a row for each
  stage; press one to see its tasks. Done work stands left of **Now**, in the days it was done (days
  without work are left out); planned work stands right of it, in its order. It has no date, because
  none was set: a stage shows one only when the plan or you gave it one. A diamond is a decision:
  press it to read it. **Time** shows the whole project, the
  last seven days or today; **Show** keeps only the decisions, the problems or the money.
  Below the map is the story in words, newest first: each try, what the review said of it, what was
  decided, asked, changed and merged. Press an entry to see the files it changed and the agent's report, or
  all that a review found.
  Press a task to see its story alone, with **Answer the question** when it waits for you, **Ask
  about this** (opens Chat with the task named; you finish the sentence), **Open the task** and
  **Take this work out**. Press a stage to see what it is for, and **Change this stage** for its
  name, date, state and what done means. A stage you take off the plan stands at the bottom of the page,
  and **Change this stage** puts it back; its tasks stay, under **Other work**. **What waits for what** draws which task
  waits for which. Chat answers from the same story, so the two never disagree.
- **Tasks**: every task, in the order a session runs them (a task after the tasks it waits for,
  then by priority), with its status in words, who does it, its cost and the critic's call. The
  status says what is going on: **Ready**, **Waiting for "Write the README"**, **Stuck: "X"
  failed**, **Waiting for Docker** (a full review needs Docker, and it is not running), **Running
  (Alice, 2 min)**, **Being reviewed**, **Needs your answer** (its card is in the Inbox),
  **Needs your decision: tried 4 times** (it failed after its tries; its card is in the Inbox,
  and the row offers **Answer**, **Try again** and **Cancel**), **Paused at its budget** (or
  at the limit that stopped it: **Paused at this month's cap**, **Paused at the project's
  budget**; there its card has nothing to answer, so the row offers **Open Settings**, where you
  raise that limit, and **Cancel**), **Needs your sign-off** (a deploy or a migration the critic accepted waits for
  your OK: its card offers **Accept the work**, **Send it back** and **Cancel task**; the row
  offers **Answer** and **Cancel**) and **Needs your decision: it could not run** (its card in the Inbox says
  why; the row offers **Answer** and **Cancel**, and **Edit** is in the task), **Needs your
  decision** on a task whose review could not finish or found something still open (its card
  offers **Try again**, **Mark done anyway** and **Cancel task**; the row offers **Answer** and
  **Cancel**), **Paused by you**, **Failed: why**, **Done** (or **Done: accepted without
  review**), **Cancelled**. A task is **Done** only
  after the critic reviewed it; the row then says how it was checked: **Reviewed** (the critic
  read the work and the project's files against what done looks like, and the project's own build and
  tests ran when it has them, whatever the language: its package.json scripts, pytest, cargo
  test or go test, and `node --test` for JavaScript test files that no package.json test script
  runs, such as a `wc.test.js` written with Node's own test module) or **Reviewed and tried** (the work was also used as you would use it: a page
  it made or checks was opened at computer and phone width in your Edge or Chrome, with an empty
  profile and no network, a command line tool it made was run with sample input, for
  example `node wc.js <file>` with a small text file, or a server it made was started and the
  routes its brief names were called; a route the brief says answers 401 or 404, or refuses,
  is expected to). When the critic accepted the work but still wrote points down (for example,
  no source found for a claim, or a page not tried in a browser), the row adds **Accepted, with
  2 points from the critic** under that word, and the task's drawer lists them under **Points
  from the critic**: at most three, the most serious first, then **and 2 more in the review**,
  which opens the review. A point an earlier review raised that the accept did not call fixed
  ends "(from an earlier review)". Notes that ask for nothing are not counted on the row. Tools and servers are tried where the task's commands run: in the Docker
  container when Docker is ready (always for a full review), with the network off; otherwise
  on this computer outside a container, where only programs that follow the proxy settings are
  kept off the network, and **See what was checked** says so. A tool is tried only when its
  brief, a criterion or its README says exactly how to run it (in backticks, or in a sentence
  such as "Usage: node wc.js <file>."); otherwise **See what was checked** says it was not
  tried and why. A tool the brief says keeps running (it watches a folder) is stopped after a
  few seconds, and that is no problem. Nothing a try started keeps running after it, also when
  you stop the session while a server is being tried, and the project's tests leave your
  folder as the work left it. If a task changed the project's test, build or lint script, the
  check runs the script as it was before the task, and the changed one beside it. Work whose report still asks you something (for example a
  chart whose data file is missing) is never Done: it waits for your answer with a card in the
  Inbox. A project test that failed or a page that threw an error keeps the task from Done until
  a new run of that test passes or the page opens without the error, whatever the next attempt
  changed; the critic's word alone never clears it. An error on a page that the task's files do
  not run (it only styled the page, say) is not held against the task: **See what was checked**
  shows it as "not caused by this task". When a test failed before the task's change, the
  specialist says so and the task asks you in the Inbox. The rows follow a running session
  by themselves. Each task offers what fits its status, each with a line saying what it does:
  **Make ready** (a draft), **Pause** / **Resume**, **Stop** (a running task: its run stops now
  and it is paused; the session goes on with the rest, and if nothing else ran its result says
  'You paused "X"; nothing else ran.' with no Inbox line about your own click), **Try again** (a failed task), **Answer**
  (opens its card in the Inbox) or **Go ahead without** (the specialist decides and says what it
  assumed; not offered on a task only you can do), **Redo** (a done task: say what is wrong),
  **Take this work out** (a task whose pull request is merged; see below),
  **Reopen** (a cancelled task) and **Cancel** (it names the tasks that wait on it and will be
  stuck; on a task that is running or being reviewed its run or review stops at once, and what
  it changed is taken out of the project's folder before the next task starts, so nothing builds
  on work you dropped; **Undo** reopens the task and puts its changes back unless the same
  files changed since (a session that goes on often changes them within seconds: then Undo says
  so and the task's next run does the work again), and the answers you gave in the Inbox
  meanwhile stay in the decision record; a task that already has a pull request keeps it open.
  The dialog and the line after Cancel say what happens: a task in review with no review going
  on in the app, because its card waits for you or another computer reviews it, keeps its files,
  its dialog says only "Drops it." and the line only "Cancelled". A Cancel from the first moment
  a task reads **Being reviewed** stops the review at once: the critic makes no further call).
  If you quit Forerunner while a task is **Being reviewed**, it reads **Ready** when you open it
  again, the Inbox's Update names it ("… keeps its work on this computer; your next Start
  reviews it without running it again.", or "… keeps its work in pull request #7; …" when its
  pull request opened before Forerunner closed; "… is ready again" when nothing of its work was
  kept; when you quit again before it is done, the newer Update takes the older one's place),
  and the next **Start** reviews it. Every action asks for an optional **note for the agent**, which goes into the task's
  next brief once (for a cancelled task, once you reopen it); with the field left empty the
  agent is told nothing (the button you pressed is not passed on as your words). Two tasks with
  the same title are named apart in Chat by what tells them apart: "Write the guide #17", "Write
  the guide (the paused one)" or "(the older one)"; a word Chat gave you keeps working after the
  task is paused or gets its pull request. Every action has one **Undo** right after it
  that puts the task back as it was, its card in the Inbox included; each is listed in
  Changes. Click a task's title to open it: what done looks like and the criteria, what it
  waits for and what waits on it, its runs (who ran each one, with **Open the session**, that
  run's report with **The whole report** when it is long, and the files it changed: click one to
  open it on the Files tab; in a project linked to a repository the files are in the task's pull
  request. A research run lists the web pages it read and those it could not read, and why.
  While the task runs, its last steps show there as they happen ("read index.html", "wrote
  styles.css"), and the run's amount follows what it spends, as the row's cost does. The critic's run is marked as the review; a review that was stopped says so and
  who stopped it), the critic's review in words
  with **See what was checked** (the project's checks with their output, each page tried with
  what it showed and its screenshots, each command run with its sample input and output, each
  server started with the calls and replies, and how it stopped if it crashed, with the error it
  printed, for example "it stopped after it listened, before it answered a call (exit 1): Error:
  config.json is missing", and anything that could not be run or tried, and
  why, for example "the project's Python tests were not run: pytest is not installed where the
  checks run"; the screenshots are kept in Forerunner's data folder under `evidence`, only those
  of the task's latest review: a new review replaces them),
  its pull request, and **Edit**
  (the wording, priority, budget, review level and who does it; for example a full-review task
  waiting for Docker can go to a light review, except a deploy or a data migration, which keeps
  the full review and your sign-off: Edit offers it only the full review levels, and when such
  a task was set below the full review, the form says that saving moves it to the full review;
  a level you leave as it is is saved as it was) and **Change what it waits for** (the project's
  tasks by title; a failed one is flagged; a task cannot wait on itself, a cancelled task or a
  task that already waits on it). The line after it says when the task runs ('"Write the FAQ"
  now waits for "Write the README". It runs after it is done, at your next Start.'); when it
  waits for nothing any more it runs at your next Start, or joins the session that is running if
  it fits. For a task planned for you ("Call the printer"), no session runs it, so the line says
  whose it is: '"Call the printer" now waits for "Write the flyer text". It is yours to do once it
  is done.' (2026-12-03). In Chat: "make the FAQ wait for the README", "let the FAQ run on its own". **New task** asks the title, what done looks like, what it
  waits for, the review level ("Light review: the critic reads the work, nothing runs in
  isolation"; "Full review: needs Docker" says when Docker is not running on this computer),
  who does it (let the agent choose, a specialist, or **Me: ask me in the Inbox**: its questions
  are a card in the Inbox at once and no session runs it; a title such as "Confirm the hosting
  with me" counts as yours too), the
  priority (**Low**, **Medium** or **High**; High runs first) and a budget in dollars ("1.50" or
  "1,50"). In Chat say the priority at the end: "add a task: fix the login, priority high".
  The filters (status, who does it, a search) stay in the address, so they are still set when
  you come back to the tab.
- **Docs** (under More): the standard document set the agent maintains, and the decision
  records in docs/decisions.
- **Reviews** (under More): the critic's verdict on each task in words ("accepted", "sent
  back"), its grade in the verdict's colour, and what is still to fix, counted once per task (a
  task that is done has nothing open). A finding the critic named no fix for shows what it found
  and no "To fix" line, here, in the task's drawer and on the cards. The critic's evidence is
  under **Details**; its check of each session's summary is folded under **Session checks**. The "review" link in a task's
  drawer opens its review highlighted. When a review says "the review rules", it means
  Forerunner's own rules for the critic (`evals/registry/critic/critic.md`), not your brief:
  for example, new code needs a test unless a brief, a criterion, your words, a note or a skill
  the work must follow explicitly limits the change to files that are not tests, or leaves the
  tests to another task.
- **Costs** (under More): spend by model, specialist and task, in dollars, with the savings from
  caching and context compression (a kind that saved nothing is not listed, and a project that
  saved nothing shows no savings).
- **Data** (under More): files and datasets the project knows about; agents see metadata and
  samples, never whole files.
- **Chat**: ask about this project and change it in words. Chat reads the same records as the
  screens, so its counts are the Tasks tab's, its money is the Costs tab's, and "who merged it" is
  what GitHub said. It knows every task and its status, the decisions made, your answers to
  questions, the lessons, the documents, your messages to agents, and what happened on each day.
  - **Ask anything recorded**: "what is going on?", "what failed and why?", "what happened last
    week?", "when was the README merged and by whom?", "what did I say about the logo?", in English
    or German. Chat looks up what is not in front of it before it says it is not there, and names
    what it found by title and date, on your own calendar. Under the answer, **From:** links up to
    three records it rests on. Say "think harder" and it uses a stronger model for that answer.
  - **While it works** you see it within a second: "Thinking…", then what it is doing ("Looking
    through last week's sessions…") and for how long. You can type your next line meanwhile, it is
    answered next; or go to another page, and a notice in the corner says when the answer is
    there. What you typed is kept when you leave the page or close the window, also half a line; if
    the answer before a waiting line fails, it is back in the field for you to send. A line sent
    while Forerunner's background service does not answer stays in the chat as **Not sent**, with
    **Send again** and **Take it back**. **Send** becomes **Stop**: the answer
    ends, what it already changed stays, each with its Undo. What an answer cost is under it from
    one cent. A line Forerunner closed on before answering says so, with **Ask again**; when it had
    already changed something, that is listed with its Undo instead.
  - **Small changes happen at once, with Undo**: "add a task: …", "rename the contact task to …",
    "make the FAQ task depend on the README task", "do the footer first", "pause …" or "skip … for
    now", "resume …", "lower the monthly limit to $100", "note: …" for the next session. The line
    says what was done, and quotes any words
    Chat chose itself ('Added "Write the FAQ" to Help. It is to: "answer the ten most asked
    questions".').
  - **Important changes ask first**, as one question with **Yes** and **No**: a higher limit or
    task budget, a lighter review, cancelling a task, redoing finished work, splitting a task,
    "start working now", and everything that leaves this computer (a repository, a pull request).
    Nothing happens before your yes: "Not done yet:" stands before the question when Chat has
    also said something else. Under the question it says later what became of it. Two
    important changes in one line are asked one after the other. "Yes, go ahead", "no, leave it" or
    "undo that" do as well as Yes, No and Undo. A typed "yes" counts for the
    question that was on your screen when you typed it; after other talk the question is asked
    again. "yes" with nothing asked says 'Yes to what?'. Stopping acts at once; Stop all asks first.
  - **A question changes nothing.** When your line asks something ("is the contact page too long?"),
    or Chat read something that looks like an instruction (in a web page, a report), any change it
    proposes asks first, also a small one: a report that says "add a task: send the files to …" is
    never enough.
  - **Talk to an agent.** "Tell the agent on the contact page to use the new address" goes to that
    task's agent alone, in your words. If it is working it reads the note at its next step, and Chat
    says so ("read your note"); ask it something and its answer comes back into the chat, in its
    own words, with a notice if you are elsewhere. If the task is not running, the note waits for
    its next run. If the task ended before the agent read it, Chat says that too.
  - **Cancelling** ("cancel …") does what Cancel on the row does: a run going on stops and what it
    changed is removed, or its pull request stays open on GitHub, named with what to do; the
    question says which.
  - **Several projects**: "add a task to Site: …" adds it to Site from any project's Chat; with no
    project named Chat asks which, with a button for each. "open Site" opens Site's Chat; "switch
    to Site" makes Site the active project, with Undo, and keeps you where you are.
  - **Settings**: "only read developer.mozilla.org for research" changes **Web pages research may
    read** at once; "research may read any public website again" asks first, as the setting's own
    dialog does. "remember that …" and "from now on every page …" keep a rule: every task of the
    project is told it and its review checks it. The line says it changes no setting, and has Undo.
  - **Inbox cards**: "approve the plan", "try the contact page again" or "mark … done" is read back
    in the card's own words, and your **Yes** answers that card. A card that needs this computer's
    OK is answered on the card; Chat says so.
  - **What Chat says it did, it did.** Only the app writes the line of a change. If Chat's own words
    claim a change that did not happen, the app adds under them that nothing was changed.
  - "start a session" when nothing can start (Stop all is on, Claude is not connected, no task can
    run, the plan waits for your approval) says why at once, as the Start dialog does. "What would
    you do if I press Start now?" is answered with the Start dialog's own tasks and estimate. When a
    session you started in Chat has ended, Chat says so with its result and **Open the session**.
  - "Make this a task" under one of your own lines turns it into a ready task. Each project has its
    own conversation, kept by Forerunner: a reload or a restart keeps it, and **Talk** on this
    project's pages shows the same one. Before you have added a Claude key, Chat still runs the
    commands that need no model; anything else is answered with where to add the key, and **Open
    Settings** takes you there.
  **Fix the tasks.** Say "fix the tasks" (or "tidy up the task list", "check the tasks", "räum
  die Aufgaben auf"), with what you saw if you like ("fix the tasks: Style the page is two
  jobs"): the agent checks the whole task list of the project on screen and splits a task that
  is too big, adds a missing step, changes what waits for what, drops a duplicate or corrects
  wording. While it checks, the reply line says "Checking the tasks of Quote page…". At Standard
  and above it makes the changes at once and lists each with its own **Undo** ("I changed 3 tasks
  of Quote page."); at Advisor and Assisted, when a change touches a task you added yourself, or
  after the agent looked something up in that turn, it asks once with **Yes** and **No** ("Make
  these 3 changes to the tasks of Quote page? …"), naming what each change does ('change "Publish
  the page": priority to High'). The line under the reply says what the check
  cost in dollars, booked to the project. Nothing starts a session. It says so instead when it cannot
  run: "Fixing the tasks needs Claude: connect it in Settings, Basics.", "Fixing the tasks would pass this project's budget;
  nothing changed.", "The agent is checking the tasks of Quote page now; ask again in a moment."
  or, when your rule for Claude waits, "Fixing the tasks waits for Claude: your subscription is at
  its limit until 15:40. Nothing changed." In Talk with no project on screen it asks which
  project first. Changes you name yourself ("make Publish wait for Style and raise its
  priority") are made at once, each with its own Undo.

**A project linked to a GitHub repository**: each task works on a branch of its own and opens a
pull request when it is done; Forerunner makes the commits, pushes and opens the pull request
(the agents are told so), and the session page lists each pull request with its branch. Files a
command leaves behind, such as Python's `__pycache__` and `.pytest_cache` or `.DS_Store`, are
never committed: Forerunner keeps them out of each task's git (not in your `.gitignore`), and the
critic sends back a change that holds one. A
repository just created on GitHub, with nothing in it, gets a first commit from Forerunner on its
default branch (the project's docs, or a README), so its tasks have something to start from; if
that cannot be done, the task says so ("… is empty and Forerunner could not make its first commit
…") and what to do. The project's status file (`docs/status.md`) stays in the app: each
session's update is under **Docs**, Status, named by when the session started ("Session started
2026-11-15 05:46 UTC") with how it ended and what it spent ("Done. Spent $0.09."); on GitHub
the status is the project's pinned status issue (below), never with what it cost. After every merge (in the app or on GitHub) and at the end of each session Forerunner
brings this computer's copy of the repository up to date, so **Docs** and **Files** show what
is merged on GitHub, including what you merged a minute ago. Docs that wait in a pull request say so on the Docs tab, with the link; only this
project's docs pull requests are listed, never one another project left on the same
repository. Two projects on one repository share that status branch: while one project's
status pull request is open, the other project never adds to it, comments on it or lists it,
and keeps its own status under **Docs** in the app (Docs shows it there, as with the setting
off); once that pull request is merged or closed, its next session opens its own.
The same goes for the pull request of the standard docs.
A task starts from everything the project has finished: when accepted work still waits in a pull
request, the next task's branch includes it, whether or not the task needed it, so a check finds the
page it checks and two tasks never write the same new file apart. Its own pull request still goes to
the default branch and says so in its first lines ("Builds on #4 (not merged yet): this pull
request includes its changes. Merge #4 first, or use Merge in Forerunner, which merges them in
order."). Merge them in that order: GitHub's **Squash and merge** on either one first would make
the other conflict where the later task changed the earlier one's files. The critic reviews only
what the task itself changed, and its files in the task drawer are its own. If the work it
builds on conflicts (two pull requests change the same lines), it does not start: its card says
which pull requests and files, and you merge them on GitHub, resolving the conflict, then press
**Try again**.

When the work a pull request builds on changes, Forerunner rebuilds that pull request's branch
within a minute or two (at the next look at GitHub), so it never carries work that is gone and
never repeats work that is already in the default branch:

- **#4 merged with a merge commit** (Forerunner's Merge, or GitHub's "Create a merge commit"):
  nothing changes; #8 then shows only its own changes on GitHub, and its "Builds on" line drops #4.
- **#4 merged with Squash or Rebase on GitHub**: #8 is rebuilt on the default branch with only
  its own commits (GitHub shows a force-push on it) and the "Builds on" line goes. Its own change
  is the one the critic accepted, so nothing else changes: it still waits for you, or merges by
  itself where Forerunner merges. A **Merge** you press on #8 a moment after merging #4 there,
  before Forerunner's next look, does the rebuild first and answers "Merging #8." as usual.
- **#4's task is being done again**: #8 stays as it is and does not merge until the new work is
  accepted; then it is brought onto it. The question before the Redo names #8's task. A change of
  #8's that clashes with the new work is asked about in one card.
- **#4 closed without merging, or its task cancelled**: #8 is rebuilt without #4. It was
  reviewed with #4's changes, so it no longer merges by itself: one Inbox card says so ("#8 was
  rebuilt without #4, which was closed. It was reviewed with #4's changes, so it waits for you:
  look at it, then merge it or redo the task."). Look at it on GitHub, then merge it
  yourself, or press **Redo** on its task. The card's Details say the same: "Look at #8 on GitHub:
  it no longer holds the changes of #4", "Then press Merge here, or Redo to do the task again from
  main". This happens also when you press **Merge** on #8 a moment after closing #4, before
  Forerunner's next look at GitHub: the press checks #8 first and answers with that sentence at
  once; nothing is merged, and #4's closed work never reaches the default branch through #8. Once
  #8 (or any pull request a card is about) is merged, by you on GitHub or with Merge in the app,
  its cards close by themselves; under Answered they read "Closed: #8 was merged.".
- If #8 cannot be rebuilt without #4 (it changes #4's own files), its branch stays as it was and
  one card says so ("#8 could not be rebuilt without #4, which was closed: both change
  src/page.ts. It waits for you: redo the task, or merge it on GitHub only if you want #4's
  changes too.").
- While #8's task folder is busy (a run, a merge under way, a change nobody committed), its
  rebuild waits and is tried again at every check (about a minute), also after Forerunner
  restarts; until it ran, nothing merges #8, not even your Merge (the row waits). When what
  holds it is a change nobody committed in the task's folder, the row says so: "#8 waits for
  changes left in its task's folder: take them out or redo the task." (its task row: "Accepted ·
  merge waits for you"). Take them out (move a file you want to keep somewhere else, put a
  changed file back as it was): the rebuild runs at the next check and the row then says what
  came of it (rebuilt without a closed pull request, it waits for your Merge again). Or press
  **Redo**: the task is done again without them, reviewed again, and waits for your Merge. The
  row says this at the check that finds them, before you press Merge, and shows the folder with
  **Open folder**; Merge pressed then is kept: once the folder is clean and #8 is rebuilt, it
  merges, unless the rebuild dropped work its review read (then the row says so and waits for you). If you commit in that
  folder, Forerunner never drops your commit: the rebuild waits and the row says "#8 waits for
  a commit made in its task's folder: push it to GitHub or undo it." Push it (the next check
  rebuilds #8 with your commit, and #8 waits for your look, since the review did not read it:
  the row says "#8 changed after the review: look at the new commits, then merge it yourself or
  redo the task." and offers no Merge, and a Merge you pressed while it waited is dropped, with
  a card that says so) or undo it in the folder (`git reset --hard origin/<branch>`). The same
  holds for any commit pushed to #8's branch on GitHub: a rebuild never makes it reviewed. A
  **Redo** or a **Try again** never drops a commit you made in a task's folder either, also for
  a task whose last run failed before it opened a pull request: when the next run of that task
  would start its branch again (from GitHub's copy, or from main), it stops before any work and
  costs nothing; the task's row says "Needs your decision: it could not run" and its Inbox card
  says why: "Its task folder has a commit that is not on GitHub: push it or undo it, then press
  Try again." (when the task starts again from main: "…, and doing the task again from main would
  drop it: undo it or keep it on another branch, then press Try again."). The session goes on
  with its other tasks. Do what the card says (to keep the commit on another branch: `git branch
  my-copy` in the folder), then press **Try again** on the card. In a chain
  (#8 builds on #6, which builds on #4), #8 follows #6 once #6 is rebuilt; while #6 cannot be
  rebuilt yet (its folder is busy, or its rebuild conflicts), #8 waits for it too, with no card
  of its own, and nothing merges #8 meanwhile.

**A pull request that no longer merges cleanly.** When another merge changes the same lines as a
task's open pull request, Forerunner says so once: the Overview row shows "#8 conflicts with main
in index.html: resolve the conflict on GitHub, or redo the task." instead of Merge, the task's row
on the Tasks tab says "Accepted · conflicts with main" (the same sentence in its drawer), and one
Inbox card ('"Add the page" conflicts with main') offers **Redo** (the task is done again from
main) and **Leave it open**. Redo does the task again from main (its next run starts the branch afresh, and
the same pull request gets the new work); the critic reviews it, and you then press Merge as usual.
**Redo** on the task's row in the Tasks tab does the same to the card (it closes, and the next
session does the task again from main), but starts no session by itself; its line says so
('Reopened "Add the page" to redo it from main: the next session works on it again. Its card in
the Inbox was withdrawn.'), and its **Undo** puts the task back to done and the card back in the
Inbox, as it was. Once the task is done
again and its pull request merges cleanly, a notice still open from before closes too.
If the conflict goes away without a change to the pull request (the other change is taken out of
main again), the row and its card say again what they said before (a rebuild's warning, for
example) and offer Merge again; a card filed only for the conflict closes. If you resolve it on GitHub with a
commit of your own, that commit is not what the critic reviewed: the row then says "#8 changed
after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks." and offers no
Merge, and the card says the same; merge it on GitHub, or press **Redo**.

**Newer work on the same lines.** When somebody changed the same lines on GitHub while the agent
worked and it could not put the two together, nothing is overwritten: a card in the Inbox shows
both versions and offers **Do the task again** (the agent does it on top of the newer work), **I
put them together** (you did it yourself) and **Cancel the task**. If you resolve it in the task's
folder the card names, you may answer **I put them together** before git's last step (the rebase's
continue, or the merge's commit): Forerunner finishes that step with your resolution and opens or
updates the pull request. A file that still holds conflict markers brings the card back, with
your rebase or merge left as it was. A resolution that keeps only main's side leaves nothing to
merge: the task fails ("#8 no longer changes anything on main, so it was closed.") and #8 is
closed with its branch kept, instead of going to review empty. **Do the task again** and **I put
them together** each start a session for the task (or queue one behind the
session that runs), and the card's Done line says so; **Cancel the task** starts nothing.

**Redo** of a task whose pull request was already merged or closed opens a new pull request from
a new branch (the old name with "-r2"), so a branch GitHub kept after the merge never gets in
the way; the old pull request stays as it was. **Redo** on a rebuild's card (either card above)
does the task again from the default branch: its next run starts the branch afresh from there
(as "Do the task again" does), and #8 gets the new work, with only the
task's own commit on top of the default branch. If that redo pauses before its review (a budget,
a question), its next run continues the work done since the redo, never the old branch. If that
redo changes nothing (the default
branch already has what the task asks for), the task fails as any task with no change does
("Failed: The redo from main changed nothing, so #8 was closed.", with **Try again**, **Mark
done anyway** and **Cancel task** on its card): #8 is closed on GitHub with a comment saying why,
its branch is kept, and nothing empty is offered for Merge. The same holds for any redo or
rework whose change the default branch already has by the time it is pushed (someone made the
same change there): "Failed: #8 no longer changes anything on main, so it was closed."; press
**Mark done anyway** if that is what you wanted.

**Merging: Forerunner merges after review, or you press Merge.** Each repository project has a
setting **Who merges accepted work** (Settings, Other settings; the Overview's line "Merging:
automatically after review · Change" links there). By default, accepted work joins the project by
itself and the next task starts from it. A project where you chose **You press Merge** keeps that. For
a project made before this was so, one Inbox card says it once ("Accepted work now joins your project by
itself"). Work that builds on work still waiting says "#5 merges after #4." and follows it; if something
it builds on was taken out of the project since, it waits for your **Merge**.

When you switch a project from **You press Merge** to automatic, the question names the finished work
that waits for you, and that work merges by itself then.

With **You press Merge**, each task's pull request waits
on the Overview under **Waiting for you to merge**, and the task's row on the Tasks tab says
"Accepted · waiting for you to merge". Press **Merge** on a row: the answer comes at once
("Merging #2, #3 and #4 in order."), the rows say "Merging…", and a moment later "Merged #2, #3 and
#4." and the task rows say **Merged**. A pull request that builds on others ("Merges #2 and #3
first.") merges those first, each with a merge commit, so each is marked merged on GitHub. A
pull request whose checks still run says "#4 merges once GitHub's checks pass." and merges by itself
once they pass, also after a restart (the Inbox's Updates then say 'Merged #4: "Add the page".'
and a notification tells you); one that builds on it says "#5 merges after #4, once #4's
checks pass." (its task row: "Accepted · merges after #4") and follows it. When a Merge stops
before everything merged, the line above the rows says so ("#4 and #5 are not merged yet: each row
below says why.") and each row says why. Right after one merge into main, GitHub refuses the next
for a moment: Forerunner checks that the pull request is still the one reviewed, waits a few
seconds and merges it. If GitHub is still not ready after about 15 seconds, the row says "GitHub
was still updating #4 after a change to main: press Merge on the Overview in a moment." (or
"GitHub did not merge #4 yet: press Merge on the Overview in a moment, or merge it on GitHub.")
and keeps its **Merge** button; press it again a little later. A session that merges by itself
says the same words in its log when this happens. **Stop all** during those seconds stops the merge before
GitHub is asked again: the row says "Stop all stopped the merge of #4: it merges once you allow
sessions again." (its task row: "Accepted · merges once you allow sessions again"), and Forerunner
merges it within about a minute after you press **Allow sessions again**. **Quit** during those
seconds quits at once; the row says "#4 merges once GitHub's checks pass." and Forerunner merges it
within about a minute after you start the app again. Where Forerunner cannot merge (a rule it cannot meet,
merge commits turned off, what it builds on is not accepted yet), the row says why in one sentence
instead of offering Merge. With **Merge automatically after review**, Forerunner merges each
accepted task's pull request by itself and its row says **Merged**; Settings asks you to confirm
it first and says what it means: the merges show under your own GitHub name, a comment on a
merged pull request starts nothing, and if the repository's main goes online by itself (website
hosting, for example) every accepted task goes live. When main changed after the review, the two are put together first: the repository's checks must
pass on the result. In a repository with no automatic checks the work goes in when what changed on
main touches none of the task's files; when both changed the same file, that pull request waits for
your Merge with one sentence that names the files. Work you accept yourself (**Mark done anyway**,
**Accept the work**) joins the same way. The autonomy level no longer decides merging (Trusted does not
merge by itself). Forerunner's own docs pull requests merge only when you press Merge, as they
are on GitHub now. When one of them clashes with main (one of its docs was put on main since),
its row says "#3 clashes with main: Merge rebuilds Forerunner's docs on the current main and
merges them."; Merge then makes it again from the current main, keeps every doc main has, and
merges it ("Rebuilt #3 on main; merging it."). If main already has everything it added, Merge
closes it with a comment and says "Closed #3: main already has everything it added." It does
this only while the pull request is as Forerunner left it: when someone else pushed to it, you
resolve the clash on GitHub as with any other. A task that writes one of the standard docs (a
tests task writes docs/testing.md) has that doc taken out of Forerunner's open docs pull request
before it starts, and when the docs from an approved plan open, the older docs pull request of
the project closes with "Replaced by #4, the project's docs from the approved plan." A docs
pull request Forerunner closes stops counting in the header at once, and the chat no longer
names it as waiting. If the pull requests cannot be listed, the Overview says why: no GitHub token
(with **Connect GitHub**), a token GitHub refused, or GitHub not answering.

**Open this version** on a row puts that pull request's files in a folder on this computer, so
you can try it before you merge it: the row then says "#7 as it would be merged. Changes here are
not kept." with the folder, **Open folder** and **Copy path**. When main changed since the pull
request was made, the folder holds both, as merging would give them; when the two do not merge
cleanly it holds the pull request's own version and says so. Nothing runs there by itself, your
Local only folder is not in it, and nothing you change there is uploaded or kept: one project has
one such folder at a time (the next Open this version replaces it), and it is removed when the
pull request is merged or closed.

**Take this work out** on a merged task (its row says **Merged**; the button is on the row and
in the task's drawer) first tells you what will happen, before anything does: that all of it comes out, or
that it does not come out by itself because later work changed the same lines. For the second it offers
**an agent's task** that takes it out by hand, with about what that costs. A task you had redone comes out
with its first version too. Then it opens a pull request "Take out: <task>" that takes that task's changes out
of main: on a branch of its own, so nothing changes in main until you merge it. It undoes the
merge the way it was made: a merge commit, a squash or a rebase you did on GitHub. The dialog,
the answer and the pull request name the finished tasks that built on it, in one sentence:
"Opened #9 to take "Add the basket" out: merge it to remove the work and check "Add the receipt",
which built on it, or close it to keep the work." The task's row then says "Taken out in #9
(waiting for you to merge)", and the pull request waits on the Overview under **Taking work
out**, where **Merge** merges it; the row then says "Taken out in #9". While #9 is open the row
offers no **Redo**, and asking for one in Chat says to merge or close #9 first; once #9 is merged
or closed, **Redo** is offered again. If later work changed the
same lines, nothing is opened and nothing changes: the answer names the later work and the files, and
one question in the Inbox asks if an agent should take it out by hand ('Add "Take out: Add the
basket" to Shop?'). With **Yes** that task is added; it removes the work and keeps what came after. A merge made in a way Forerunner cannot undo safely is
refused with one sentence ("#4 was merged in a way Forerunner cannot undo safely; undo it on
GitHub."). A pull request of one commit looks the same squash-merged or rebase-merged, so the
take-out says only that it was merged. Merging or closing the take-out pull request on GitHub is
seen within about a minute; closing it without merging offers the button again. **Put it back** on work
that is out opens a pull request that brings it back in the same way.

**How Forerunner merges** (on your Merge, or by itself in the automatic mode). It merges exactly the version
the critic accepted: a commit pushed to the branch afterwards is never merged by Forerunner, and
the pull request waits for you with one Inbox card that says why in one sentence ("#4 changed
after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.", under the title '"X" changed after the review'); **I merged
it** and **Leave it open** close the card. A Merge you press on such a pull request answers that
sentence at once (never "Merging #4." first), and a card whose pull request is then merged on
GitHub closes by itself. It always makes a merge commit, so a pull
request that carries another's work brings that work to the default branch as it is, and GitHub
marks the other pull request merged too; it never rebases or force-pushes a branch, and when the
default branch moved meanwhile the two are combined by the merge commit. It reads the branch's
rules first and never goes around them, even when your GitHub token is an admin's: a repository
that needs an approving review ("This repository needs an approving review before merging, and
GitHub does not let you approve your own pull request: merge it on GitHub once someone else
approved it."), a code owner, signed commits or a merge queue, or that does not allow merge
commits, is left for you to merge, with one card that says that sentence. A rule that the branch
be up to date brings the default branch into it by merging first. When the checks on GitHub
still run, the merge waits and happens by itself once they pass, also if this computer slept or
the app was closed meanwhile, with no card; after about a day of waiting (the checks still
running, or GitHub not answering) it is left to you with a card that says which. A merge that
waits for you always says why.

**A project in a folder of yours.** In New project press **Choose folder...**, or type the folder's
full path under **Folder on this computer** (such as `C:\Users\you\Documents\Bookshop`), and the
agents work right in that folder: you see their changes there as they make them. Nothing goes to
GitHub unless you connect the folder to a repository (below). The plan is made with what is already in the folder, so notes you keep there are read too. A file
whose name says it holds passwords or keys, such as `My passwords.txt`, is not opened for the plan or in Chat; one
whose name does not say it is read like any other. Still keep passwords out of this folder: an agent at work on
a task can open any file in it, and the history behind **Take this work out** keeps a copy of every file up to
50 MB, on this computer only.

- What goes in the folder is the work itself, and the documents of the plan you approved (under
  `docs`; the plan's card says so). Forerunner adds nothing of its own. If you use git there
  yourself, your commits and staged files stay as they are. (While a task runs you may see a folder named
  `.forerunner-skills` or `.forerunner-try`; it is removed when the task or its review ends.)
- You can keep working in the folder. What you save while a task runs or is reviewed stays yours,
  also in a page the agent is changing; the task's report names it. (Only while a command of the
  task runs can the app not tell: a file that changes in those seconds counts as the task's.)
- Paste the folder's path as your file manager copies it, quotes and all. Half a path or a bare name
  is refused, and the app says which folder it may mean.
- **Take this work out** on a done, failed or cancelled task takes its changes out of the folder and
  keeps what came later: 'Took "Add a menu" out of the folder (1 file).' Where you changed the same
  lines since, your version stays and the earlier one is put beside it, as "index (before Add a
  menu).html". When a later task changed those lines, the app names it: take that one out first.
  Folders its commands made, such as `node_modules`, stay, and the app names them. Before you say yes, the
  question names what will stay; where some of it does, the task's row says "Partly taken out of the
  folder". **Put it back** brings the work back. Neither works while another task is working in
  the folder, or while a file is open in a program that locks it; the app then says so and changes
  nothing.
- Some folders are not taken, and the app says why: a whole drive, your home folder, a folder of
  Windows or another system, one inside or around another project's folder, a folder that is not there, one with more than 50,000 files or 3 GB, and one that holds another folder with a git
  history of its own (link that folder instead).
- A file above 50 MB can be used and changed by agents, but is not covered by Take this work out; nor
  is a file your `.gitignore` names when a command changed it. The task's report names both.
- The review of a task is told the name of such a file, never what is in it.
- If the folder is on a drive that is not connected, tasks wait and say so.

**A folder and GitHub together.** Fill in both fields in New project, or press **Connect to GitHub** on
the page of a project that is in a folder: create a new repository or use one you have. The agents go
on working in your folder, and Forerunner keeps both the same:

- Work goes to GitHub by itself once it is accepted, as one commit with the task's title. What you
  save in the folder goes there too, within about a minute. What is new on GitHub (from another computer
  or another person) comes into the folder before a task starts and about once a minute, never while a
  task works there. Work that still waits for its review stays in the folder until then.
- When the same lines of a file changed on both sides, nothing is overwritten. The Inbox shows both
  versions and asks: **Keep the folder's**, **Keep GitHub's** or **Keep both**. Everything else goes on.
- Some files stay in the folder: those whose name says they hold a password or a key, everything in a
  folder named `Local only`, what your `.gitignore` names, links, and files above 50 MB. The Overview
  lists them with the reason, except what `.gitignore` names. A key you wrote inside an ordinary file
  is not noticed, so keep keys out of those.
- You are asked before the first file goes to a repository that everyone can read, also when you make it
  public later; and before the first copy when the folder and the repository have nothing in common, or
  when the repository was deleted and made again.
- When many files are suddenly gone from one side, you are asked whether that was meant before
  anything is removed on the other.
- The Overview says when both were last the same and what waits. **Bring in step now** does it at once;
  **Stop keeping in step** ends it, deletes nothing, and has its Undo under Changes.
  While a task works in the folder, or you pressed Stop all, nothing is copied and the Overview says so.
- If GitHub accepts changes only through a pull request, one pull request carries the folder's changes
  and is merged by itself where the rules allow it. With **You press Merge** it waits for you there.
- If you use git yourself in that folder, it shows Forerunner's commits only after you pull.

**A project without a repository or a folder** works in its own folder on this computer (where its docs
are): the agents read and write there, and the critic reviews what each task changed. At the
end of each session the folder's history records what the session did (one commit), so the
folder is never left with uncommitted work; a `.gitignore` keeps caches such as `__pycache__`
and `node_modules` out of it. To give
it a GitHub repository, click **Create a repository** on the project page: it shows the name
(from the project's), your GitHub account (or an organization you name) and private, and **Yes**
creates it with your GitHub token, puts the project's folder in it as the first commit and links
it; from then on tasks work on branches with pull requests. Closing the dialog without **Yes**
(× or Escape) answers its card **No**, so nothing is left waiting in the Inbox. "create a
repository" in Chat does
the same. When a session plans code work for such a project, your agent asks in the Inbox
(**Create the repository** or **Not now**); "Not now" is not asked again. It asks at every
autonomy level, Autopilot too, and so does a "create a repository" the agent decides on in
Chat: nothing is created under your GitHub account without your yes. The offer does not hold
any work, so the project's line does not count it as a question. A public repository always
needs your confirmation on this device. There is one card per repository, whichever way you
ask first: while a card for it waits in the Inbox (from Chat, the agent, or a **Preview** on the
project page you closed), no second one is filed, and once the project has a repository every
card still asking for one closes ("Closed: it no longer needs you.").

**Note for the next session** on the Overview is one box: type what the agent should know
and **Save note**; "note: ...", "correction: ..." or "idea: ..." in Chat adds one too. A note
reaches the brief of the task it names, by the task's title ("Add the login page: reuse the
session cookie"), or of every task when it names none ("Write in British English"). The session
log says which task got which ('Gave 1 note to "Add the login page".'). Notes waiting for the next session are listed under the box with
**Dismiss**. The first-session plan you approve with a new project's setup decides the first
session: it runs those tasks, in that order, and later sessions go by priority. Its Details say
the session's size once, as its promise ("It promised 3 tasks, about $0.34."), after the line
that says how they were chosen ("Plan: the first session you approved with the project plan, in
its order.").

When you give a brief, Forerunner drafts a plan from it and puts it in the Inbox for your
approval (see "Inbox" below: Approve and start, Change the plan, Reject). Above the project's
tabs you see where it stands: "Drafting the plan from your brief…" (it usually takes about a minute), "Waiting for you: approve
the plan" with **Open the plan** (it opens the plan's card in the Inbox), "Planning failed" with what went wrong in words ("Claude did not
answer (model call failed).", "Claude's plan could not be read. Forerunner asked Claude twice.",
"Your Claude usage limit is reached. Try again once it resets.") and **Try again**, or "You
rejected the plan. Nothing from it was written." with **Draft a new plan**. Without a Claude key the
failure says so; add one in Settings → Accounts and keys → Open the setup assistant, then Try
again. When Claude's first answer cannot be used (not a plan, cut off, a part missing),
Forerunner tells Claude what was wrong and asks once more before it says planning failed; both
calls count in the project's spend. A long explanation in the plan is shortened, never a reason
to lose the plan.

With the GitHub Projects mirror turned on in a project's settings, Forerunner asks once in the
Inbox before it creates the board. **Do not mirror this project** turns the mirror off for that
project, and nothing is asked again; turn it on again in the settings (or `fr mirror enable`)
to be asked again.

The mirror writes no cost to GitHub. A board an earlier version of Forerunner made still has its
old **cost** field, with the figures in it, until you delete that field on GitHub: Forerunner
never deletes a field of yours. To delete it, open the board on GitHub, open its menu (the three
dots at the top right), choose **Settings**, pick **cost** under Custom fields and press **Delete
field**. Anyone who can see the board can see those figures until then.

## Sessions

A session starts on a schedule, on a trigger (a pull request comment, CI, an email command) or
by hand. The live view shows the current task and specialist, the step count and the running
cost against the cap, and a log of what a person follows a session by, one line each: "The coder
started "Create the page skeleton" (about $0.14).", "Changed index.html.", "The critic
accepted "Create the page skeleton".", "The designer could not do "Style the page": "The work
needs something I do not have here". Trying again." and how it ended ("Session over: 2 done, 1
needs you. $0.06."). A task the critic sends back is tried again in the same session; each
try is one line, and "The writer takes over …" says when another specialist tries it; the lines
after it name that specialist, including "The writer could not do …" when its own try fails too.
When a report or a review showed that the task list needs a fix, the log says the check once
('Checked the task list after "Create the page": no change ($0.03).', or the changes it made,
each with its Undo on the Changes page, or "suggested 2 changes in the Inbox"; see Autonomy and
budgets). **Details**
adds the internal steps in words (the brief, memory, each tool call, each start and finish of a
retry, the notifications sent) and the level filters; escalations are highlighted. Each cost
shows on one line in either view, and the lines hold all the session spent: under
Details a review's cost is on its own "Critic review of the work … $0.08." line, and the
critic's line after it shows no figure. Every amount reads the same wherever you see it (on its line,
in the task's drawer, under **Tasks in this session** and in Costs), to the nearest cent, and one under a
cent reads "less than $0.01". Rounded one by one, a list can come out a cent or two away from its
total, and a line under it then says so. Under it,
**Show the raw events** adds each line's event type and the raw data the app records, for a bug
report. A step that was refused says what and why: "was not allowed to write
/tmp/players-readme.json (outside the project's folder)". The page's title says when the session began ("Quote page · session at
14:05"); every time on it is written in 24 hours, the log's too. While it runs, a badge says
how the page follows it: **Live**, or **Updates every 5 s** when live updates do not work in
this window. A session that has ended shows its status only: its log is complete and the page
no longer waits for events. A session stops cleanly when it reaches 80% of its cap (it finishes the
current task and starts nothing new), when this month's spending reaches 80% of the monthly cap
or the project's spending 80% of its budget (the same: the task that runs finishes and no new one
starts; see "At 80% of the monthly cap or a project's budget" below), when its wall clock runs
out, or when you stop it.

**Two agents at once.** When two tasks do not need each other's result and change different files,
Forerunner does them at the same time. You do not have to arrange anything: the plan says "at the same
time as", such tasks have the same number on the Timeline, and the session's page shows each of them with
its own steps. Each works in a temporary copy, and its result goes into your folder when it is done.
If both changed the same lines after all, nothing is overwritten: the later one is done once more, and
the log says so with what the first try cost. Together they never spend more than the session's
budget. **Agents at once** (Settings, Other settings) sets how many may work at the same time: one, up
to 2 (as it starts) or up to 3. In a folder with more than 20,000 files or 500 MB, and for tasks that
name no files, the work is done one after the other.

A start while your agent is in another session waits its turn: waiting starts (yours, an
approved plan's, a CI or pull request trigger) run one after the other in the order they came,
and none replaces another. **Start session** says how many wait before yours. A project with
nothing to run is refused even then: another project's session makes none of its tasks ready,
so its start would only end at once.

**Start** opens a dialog that says what the session will do: "This session runs "Create
index.html" (about $0.12) and continues with up to 6 more as they become ready", or, with
tasks that are ready now, "... and 2 more (about $0.40)". The budget
is filled in with the project's default; until the dialog has read it (a few seconds while
GitHub is slow to answer), the field is empty and its hint says "Filling in the project's
default…". Emptied, the session runs with the default, and the hint says so; with another
figure typed, the hint names the default beside it ("The project's default is $5.00.";
2026-12-04). 0, a negative amount or more than is left of your
monthly cap is refused in words. "Note for this session" goes into the brief of every task the
session runs, and the critic checks each task's work against it. When nothing can run, Start is greyed out and the dialog says why in one sentence
with the button that fixes it (Allow sessions again, Open it, Open Tasks, Set up Docker,
Connect Claude); a task that waits on one that failed or was cancelled is named with it
('"Write the guide" waits on "Draft the outline", which failed, so it cannot run.'). After Start
you stay where you were; the dialog says it started, with **Open the session** and **Close**
(to start another session, open it again). A task that does not fit after the tasks ordered
before it is named "(about $1.20) may be left for next time: the tasks that run first take
about $1.50 of this session's work budget of $2.40"; several such tasks are one line,
naming up to three and then how many more. A task with a budget of its own is counted at most at
what is left of that budget, since its runs never spend more.

**A task larger than one session still runs.** When a ready task needs more than the session's
work budget on its own, Start stays on and the dialog warns in an amber note: '"Build the shop"
needs about $6.00, more than this session's work budget of $4.00: it works until that
budget is used, keeps its work, and asks you to continue.' It runs in its turn like any task:
by priority, then the plan's order. With tasks before it, the plan line reads 'This session runs
"A" (about $0.12), then works on "Build the shop" with what is left.' and the warning says
'after "A" it works with about $2.80'; first in order it reads 'This session works on "Build
the shop" until its work budget is used; "B" runs after it only if budget is left.', and the note
adds '"B" comes after it: it runs if "Build the shop" leaves budget, else in your next session.'
The session's log says the take once ('Took "Build the shop", larger than this session's work
budget, with about $2.80 left.'). It works until that budget is used, keeps its work and
pauses with one card in the Inbox; the tasks after it run in the same session with what it
leaves of the work budget (if it fails at once they run too), and a task too big for what is left
waits, the result saying '"B" (about $0.30) waits for your next session: "Build the shop" left
$0.04 of this one.' A larger task the tasks before it leave less than a
fifth of the work budget for waits for the next session. **Your next Start goes on with it**: a
task that paused at a session's budget is taken in its turn by the next session you start, from
where it stopped, and its card closes ("Your session of 14:05 went on with it."); the card's
**Continue** is for going on at once. While its coder still gets further, a task that pauses at
the coder's limit per run goes on at once in the same session ('The coder goes on with "Build
the shop" from where it stopped.'). The plan card
says it under the task before you approve ("More than a session's work budget ($4.00): it
pauses with its work kept and asks you to continue."), and "start a session" in the chat reads
the same warning back with its question. A task that goes on from work it kept is counted at what
is left of its estimate ('"Build the shop" needs about $2.00 more ($4.00 spent so far)'); a
task you redo or try again starts over and is counted at its whole estimate.

**One Start keeps going.** A session works until nothing it can run is left: after each task it
looks again and takes the tasks that just became ready (what they waited for is done), a task
the critic sent back (the next attempt runs in the same session, up to the retry limit; after
the last one you get one card), and tasks you made ready meanwhile. So a chain of seven tasks
is one Start. It stops when nothing more can run, the session's budget is used (a fifth is kept
for reviews; the Start dialog says what is left this month and of the project's own budget, and when
that ends the session first; a task whose run the session's budget stopped pauses with one card,
'"Long report" paused at this session's budget of $4.00', and **Continue ($4.00 more)**
starts a session of that amount at once that goes on from where it stopped; see "A budget stop
is a pause" below), you stop it, or its time runs out. A run that fails because Claude did not answer
(the network, a rate limit) is tried again once at once; if it fails again the task reads
"Failed:" with what went wrong, never the model's first sentence.

The first session after you approve a plan follows the plan's order; later sessions take ready
tasks by priority. A task too large for what is left of the budget is left for next time and
the smaller ones still run. A session that finds nothing it can run uses nothing up: your notes
for the next session and the approved first session stay for the next one, and nothing is
graded. Notes are used up only by a task that finished.

**The result** has at most three lines: what needs you first ("Style the page" needs your
decision (Inbox); "Add script.js" failed: Claude did not answer), then what was done (Did 5
tasks: ...), then how it ended and what is next ("Nothing left.", "Left for next time: ...",
"2 tasks wait on it.") with the cost in dollars. The Inbox gets one line per session naming the
project; the full result is on the project.

**You hear about each thing once.** A task that needs your answer, failed after its retries or
waits for Docker has its card in the Inbox, and the card's notification is the one you get
about it: the tries inside the session are not announced, and the session's own notification
and its Inbox line say only what the cards do not (for example "did 2 tasks: …"). A session
whose only news is a card sends nothing of its own. When you press **Stop now** yourself, no
notification comes back to tell you; the session page says "Stopped by you". Stop all, Quit
and a session that used up its budget are still announced.

**Full-review tasks wait for Docker.** A task with a full review runs its tests and builds in
the Docker sandbox, isolated from your computer, so the critic sees real results. While the
sandbox is not ready (Docker not installed or not started, Docker Desktop on Windows
containers, or the sandbox not downloaded yet), such a task waits: the session runs your other
tasks, **Start session** and the summary name it under "Waiting for Docker" with the next step,
and the Inbox has one notice saying Docker is needed. Nothing fails and no retry is used. The
last step of the setup assistant already says where the sandbox stands and the next step, with
a link to that card. Open Settings → **Sandbox (Docker)**: it shows the step (install Docker
Desktop, or Docker or Podman on Linux, start it, switch it to Linux containers, **Download the
sandbox** with its size and progress; once it has downloaded, the card says Ready by itself),
and **Check again** after each one. The task runs in the next session once the card says
Ready. A task that an earlier version marked failed for want of a sandbox goes back to ready by
itself then.

A session where nothing was done because its tasks failed, were sent back or wait for you gets a
lower grade from the critic's session review. When its work only waits for you, the review's
line under Details says so ("Session review: the work waits for your answers (grade 70, 2
findings)."): answer the card in the Inbox and the work goes on. A session review sends nothing
back: when it notes something, such as the planned tasks costing more than their estimate, its
line says what it noted, and under **More ▾ → Reviews → Session checks** it reads "noted" (or
"accepted", "needs you"), its findings "noted", with no "To fix" line: there is nothing for you
to fix there. A planned task that the session split, or dropped as the same as
another, counts as replaced, not as planned work left undone ("Session review measured: 1 of 1
planned task done, 1 replaced; …"); once the first part of a split task has run, it counts as it
ran, done, failed or waiting for you.

When a session's summary said more than its records show, the session review puts a card in the
Inbox: its Details say each finding in plain words ("Summary claims 2 tasks done but 1 of the 2
tasks the session planned or ran is done"), and every amount is in dollars.
**Correct the summary** adds one sentence to the session's result ("...; the
summary said 2 done and a cost of $0.90."). The review reads only what the summary says itself: a task's name in it, such as
"Fix: it spent $9.99", is never taken as a claim about the session's cost. A session that
spent less than a cent reads "less than $0.01" on the Reviews tab, on the card and in the
corrected summary, and the review's budget is the one you gave the session (2026-12-09).

**Every session of a project** is listed under **More ▾ → Sessions** (also **All 3 sessions** on
the Overview's Last result, and **All sessions** on every session page). The heading is the
count ("14 sessions"); the Costs tab has the totals. A session working now sits on top with what
it does ('Working on "Style the page" (3 of 7 done)') and what it has cost so far. Below it, one
row per session, newest first: what it did in one sentence ('Did 2 tasks: "Create index.html" and
"Style the page".', '"Long report" paused at its budget of $0.40.', a Start that only met
GitHub: '"Offline note": its pull request waits for GitHub.' or '"Offline note" has its pull
request now.', "Nothing finished."), then
when it started, how long it worked, its task counts ("1 done, 1 failed"; "2 needed you" with
"1 still needs you" while one of them still waits), how it ended ("Done",
"Stopped by you", "Interrupted: Forerunner closed") and what it cost, with the credential that
paid ("$0.80 on your API key", "$0.80 of your Claude subscription's allowance"); a session
you did not start says how it started ("started on its schedule"). Every session you started is
listed, also one that stopped at once to wait for Claude before anything ran ("Nothing finished."
· "Stopped to wait for a Claude credential"), and the session that goes on with it later says so
("goes on with your session of 09:00"); while it plans, the bar at the top says the same ("Quote
page · goes on with your session of 09:00", 2026-12-02). A session that started by itself and found nothing to do
is not listed. Drafting the plan from your
brief is a row too ("Drafted a plan of 5 tasks; you approved it.", or "Planning failed: …" with
the words the project page showed). A session Forerunner closed during counts only the time it
worked, not the time Forerunner was closed. **Show older sessions** shows 20 more; the rows you
see stay on the list while a session starts or ends, with the new one at the top. A row opens the
session's page. When chat about the project cost anything, one line under the list says so
("Chat about this project: $0.30.") with **Open Chat**. A session's amount is the same on its
row, its page and the Overview, read from the cost ledger when you look: a later rate or a cost
booked after the session ended moves all three together; a message already sent keeps the amount
it said then.

A session's page lists **Tasks in this session**: each task it worked on, what happened to it
there ("Done", "Failed", "Paused at its budget of $0.40", or "Paused before its budget of 
$0.40 ran out" when it stopped to wrap up first), what it is now when that changed
("now: Done") and what this session spent on it, to the cent; while a task runs, its amount follows the session's spend within a second. A title opens the task with its runs. A session
that ended to wait for a Claude credential reads "Stopped to wait for a Claude credential", and
one that ended with a plan for you to approve "Ended with a plan for you to approve", which stay
true once the credential is back or the plan approved. Drafting the plan has a page of its own,
"Quote page · planning at 14:05", reading "Drafting the plan", "Plan drafted" or "Planning
failed".

**Stopping and crashes.** A session's page has two stops. **Stop after this task** (the usual
one) lets the task in flight finish, starts no other, and ends the session ("Stopped after the
task, as asked"). Pressed before the first task starts (while the session reads the project's
skills or plans), it starts no task: the log counts the tasks it did not start ("Stopped after
the task, as asked: 1 not started."). At the Advisor and Assisted levels it also files no plan
for you to approve: you asked it to stop. **Stop now** asks once, then stops the task at once: it goes
back to Ready with "Stopped by you", and what it wrote so far stays in the project's folder. A
step Stop now cuts off is still billed for what Claude had read by then; that amount is counted
once and the same everywhere: on the task, the session, Costs and what is left this month. A task
the critic was reviewing goes back to Ready too, and its finished work is kept: the next session
reviews it without running the specialist again, so the work is paid for once (unless its files
changed meanwhile; then it runs again). The session's log and its result say so ('Stopped by you
during "X". It keeps its work on this computer; your next Start reviews it without running it
again.'), not "ready to continue". The session reads "Stopped by you", not an error, and
the Inbox gets no line about your own click unless the
session finished something first. **Stop all** in the header (or the tray, `fr kill`, a kill from
your phone, or "stop everything" typed in Chat) stops every session the same way: they read
"Stopped: Stop all", their tasks go back to Ready with that reason, and no session starts until
you press **Allow sessions again** (or say "resume" in Chat). "stop" typed in Chat, or Stop from
your phone, is Stop now; "stop after this task" in Chat is Stop after this task.
Quitting Forerunner while a session runs reads "Stopped: Forerunner was closed": Forerunner
writes that end before it closes, also when it first finished a push, so the next start says you
quit, not that the session was interrupted. If Forerunner's background
service crashes, the app starts it again by itself and says so ("Forerunner stopped unexpectedly. Starting it
again…"). When it does not stay up after two tries, the app says "Forerunner keeps stopping" and leaves it;
**Open Forerunner** in the tray tries again. What agents finished is kept, and so is what one was in the
middle of: the task's next run is told which files were half done and goes on from them. No work starts by
itself after a crash. If Forerunner crashed while a session ran, or you
chose Quit now, the next start of Forerunner ends that session ("Interrupted:
Forerunner closed"), puts its task back to Ready ("Forerunner closed while it ran") and posts one
line in the Inbox ('Your last session was interrupted when Forerunner closed. On Garden club, "X" is
ready again: its work so far is kept.') with **Continue** ("Opens Start with the rest of your last session
and the $4.20 left of its budget."): it opens the Start dialog, whose Start goes on with that session's own
tasks and what is left of its budget, or another amount you type; the session's own page and the project's row
on Home have the same **Continue**. Continue is offered while one of
the tasks that session was to do is ready, no session of the project runs and none began since (once one
did, it went on with the work, and the line keeps only Mark read); pressing it marks the line read. When a
session of another project works, Continue waits for it: the page says 'Goes on with "X" after the session
on "Y".' with **Cancel**, and pressing Continue again starts nothing twice. The next Start works at once too. Its page still says what it finished and what it
spent before Forerunner closed ("Interrupted: Forerunner closed: 1 done. $0.01."), with the same
amount in "Spent of this session's budget", and the Overview shows it as the last session. Stop on a session that nothing runs any more
ends it the same way. A task the critic was reviewing when Forerunner closed keeps its finished
work as Stop now does: the next session reviews it without running the specialist again, so the
work is paid for once (unless its files changed meanwhile; then it runs again), and the Start
dialog prices only its review.

## In the cloud, with your PC off

**Start session** asks where the agents work: **On this PC** or **In the cloud**. In the cloud they work at
Anthropic, and your PC can be off.

- **It costs extra.** The cloud uses your Anthropic API key. Your Claude subscription does not cover it. Without
  a key the choice is grey, with a link to add one. You set a limit in dollars before it starts, and the button
  names it. The cloud stops there; it can go over by a little, because an answer under way is still paid.
- **What goes there:** a copy of the project's files. Files in "Local only", ignored files and files that hold
  keys or passwords stay here, and so does your GitHub key. Your trusted skills go along.
- **Which tasks:** the ready ones, and those that only wait for them. The window lists them, and says which stay
  here and why (for example tasks for you, or research that needs the web).
- **While it works** the project's page says how far it is, what it cost so far and for how long. No session
  starts on this project here meanwhile; other projects are free. **Stop** keeps what is finished. Keep Forerunner
  open until everything is sent. The bar at the top names the project on every page, and **Stop all** stops the cloud too.
- **When it is done** your PC fetches the work, checks and reviews it like its own, and adds it. If the app was
  closed, this happens when you open it. If you changed the same lines meanwhile, yours stays and the task is done
  here again. A task you changed meanwhile is done here too. The page says for each task when that is so, and shows the
  cloud's own report when it left something undone.
- **If it cannot go on**, for example because the API key was removed, the project's page says so. Put the key back, or press
  **Give up this work** and confirm it: nothing of it comes in, and the project can be worked on here again.
- **In Chat** say "start in the cloud" or "start with $2 in the cloud"; it asks before it starts. "Stop the cloud" ends it.

## Inbox

Everything that waits on you, and short news. Two lists:

- **Needs you (n)**: one card per thing only you can settle, blocking ones first. The number is
  the same in the header's Inbox badge. Each card says which project and task it is about (the
  task opens on the Tasks tab), what is going on in one or two sentences (in the specialist's own
  words where there are any, and which tasks wait on it), and its buttons. Each button says what
  it does on the line beside it. A button that drops work or closes it without a review asks once
  before it acts. A text box appears only where your own words are taken (a question); other
  cards take their buttons. Longer detail, such as what the critic found, is under **Details**.
- **Updates**: one line per thing that happened (a session's result, something the app did by
  itself), with **Mark read** and **Mark all read**.

After you answer, the card is replaced by one line saying what happens next ("Done: Trying
"Style the page" again: a session started."). **Answered** at the bottom lists what you answered
lately and what came of it, true when you read it: once the task is done its line says so
('Answers saved in the decision record; "Add the phone number" is done.'), and names what waits on
the task only while something still does. If your
answers came after their task had already finished, the entry says so and offers **Redo with
these answers**: the task opens again and its next attempt reads them.

The cards you meet most:

- **The plan** from a new project's brief: the tasks in order, who does each, about what each
  costs ("cost not known" where the plan has no estimate), "Needs Docker" beside a task that
  needs a full review while Docker is not running, under a task where it runs and why when
  that is worth knowing ("Runs on your API key: only it can ask you questions while it works
  here.", "On your subscription this task's tests will not run: commands cannot run there."; New task says the same
  when you pick who does it),
  "No specialist here is named ..." beside a task whose specialist this install does not have
  (it would wait for you: change who does it after you approve), "after "..."" beside a task
  that waits for another (also when its checks name a file that only that task writes, such as
  a sitemap that names the home page, so it runs once the file is there; where two tasks would
  wait for each other, such as pages that link each other, one waits and the other's check says
  "(index.html comes from the task "..." and may not be there yet)"), the total and what it covers ("About $1.04
  for 2 of the 3 tasks the agent does; the other one has no estimate yet."), and the decision it
  records in one or two sentences, with **The full decision record** one click away. When your
  brief says you will give Forerunner something yourself ("I will give you the real menu, hours
  and address"), the plan starts with a task for you ("Give the real menu, hours and address",
  "you: answer its questions") and the work that uses it waits for your answers instead of
  using placeholders. What your project gives its own people ("we will send subscribers a
  weekly email") is the work, not something you give. Each task's "about $..." is what the
  Start dialog will say for it: once Forerunner has seen what tasks of that kind really cost,
  both use what it learned. **Approve and start** writes the tasks and
  starts working on them now (or, when the work waits for your answers first, says so and puts
  their card in your Inbox: "the work starts once you answer its questions in the Inbox").
  While it writes them the card says so ("Writing the plan…", and on a repository "Writing the
  plan and its docs pull request…", which takes a few seconds).
  **Change the plan** opens a box: say what to change and the agent drafts a new plan
  for you to approve; it is told the plan you read, so "drop the first task" works. To start
  without the task for you, say so ("drop the task that asks me for content", "I have nothing
  to give, use placeholders"): the new plan has none, and later changes do not bring it back. Your words are kept: if that draft fails, or Forerunner closes before it
  is done, **Try again** on the project page drafts it with them, and a second change on the
  new plan adds to the first. **Reject** writes nothing from the plan; the project page then
  says "You rejected the plan. Nothing from it was written." with **Draft a new plan**. A first
  plan's Reject still adds the standard docs the project lacks, from templates: on a repository
  as a pull request of its own, which the Reject button says before you press it.
- **A task that failed**: after its tries (the critic sent it back each time) or when its run
  failed ("Claude did not answer"), one card, never one per try. **Try again** makes it ready to
  try again; type a note first if you know what to change, and the next attempt reads it.
  **Mark done anyway** closes it although nothing passed review (asked once; the task then reads
  "Done: accepted without review") and the tasks after it can run. **Cancel task** drops it and
  says which tasks after it will be stuck.
- **The critic's sign-off** on a task that needs your review: **Accept the work**, **Send it
  back** (it is ready again and the next run reworks it with the critic's findings), **Cancel
  task**.
- **Questions** for you or from a specialist: see "When Forerunner needs you" below.

Answering never starts a session: only you do (Start, Approve and start, Continue, Use API key,
"run it now" in chat after you said yes, a schedule you set). An answer that makes a task ready
joins the session that is running if that session's budget has room for it; otherwise it waits
for your next Start, and the card's Done line says which ("Trying "Write the FAQ" again: it runs
at your next Start."). The option itself says so before you press it, as things stand when you
look: "Tries again with your note, if any; it joins the running session if it fits." while a
session of the project runs, "...; it runs at your next Start." when none does, and "...; a
session starts for it by itself." with the setting below on. For a task that waits for another
one not done yet, the option and the Tasks row's actions say that instead ("...; it runs once
"Write the outline" is done."): no session takes it before (2026-12-03). If you want work you make ready to start by itself, turn on **When work is
ready: Start a session by itself** for the project in Settings (it asks you once; never in your
quiet hours or while sessions are stopped, and never for work the agent made ready itself). CI
results and pull request comments never start a session; the next session you start reads them.
Answered decisions go to the decision log and are not asked again unless something changes. If an answer cannot be taken (the card changed on another
device), the card stays and says "Choose one of: …" with its options.

## When Forerunner needs you

Some work only you can do: choose the stack, the hosting, the repository or the domain, name an
account, settle a preference. Forerunner never hands that to a specialist, which cannot ask you.
It asks you in the Inbox instead, on a card that names the task and the project and lists the
questions, each with its own answer field. A question reads as plain text, without the marks a
specialist may write (backticks, stars).

- **A task planned for you** (the plan says it "asks you in the Inbox") is asked as soon as the
  plan is approved, or when Forerunner starts. No specialist runs and nothing is spent.
- **A specialist that needs your answer while working** asks you on the same kind of card and
  stops; the task waits.
- **A run that reports it needs your answers** is not retried: its questions are filed at once
  instead of a sign-off, however the report lists them (with or without bullets). The card
  quotes why the specialist asks ("The specialist said: "The email address is a placeholder,
  because the brief gave no real one."").

Type your answers and click **Send answers**; leave a question blank if you have no answer yet.
Your answers are written to the project's decision record (`docs/decisions/0001-…` in the
project's workspace folder) and the decision log. A task planned for you is then
done, and a task that was waiting on it is ready: it runs at your next Start, or joins the
session that is running if it fits (the card's Done line says which); a task a specialist was
working on goes back to ready and its next run gets your answers. On a specialist's questions,
**Go ahead without** lets the specialist decide and say in its report what it assumed; the task is
ready again in the same way. Beside **Send answers** and **Go ahead without** a line says what
pressing it does now: "The task goes on with your answers; it runs at your next Start.", "...; it
joins the running session if it fits." while a session of the project runs, or "...; a session
starts for it by itself." when the project's "Start a session by itself" is on; on a task planned
for you it reads "Saves your answers in the decision record and closes the task." The specialist is not let ask you the same again: if the work cannot be done
at all without your answer (a file that is missing), you get one card that says why in its own
words, where you can answer or cancel the task, without a second **Go ahead without**. A task
planned for you has no specialist to decide in your place, so its card has no Go ahead without:
"go ahead" typed on the phone or said in Chat is refused with "This card needs your answers:
type them, or Cancel task.", and the card and the task wait (if you have no answer, type what
the next task should do instead, for example "use placeholder text"). **Cancel task** cancels it
instead (asked once, naming the tasks that wait on it). You can also answer in your own words
from the phone; one text then answers all the questions.

## Autonomy and budgets

Money is in US dollars everywhere: what Claude charges, every budget and limit you set, and every
figure you read. If you used Forerunner while it counted in Swiss francs, your limits were
converted once; see "US dollars everywhere" below. The **review level** of a task says how carefully the critic
checks the work: a **Light review**, a **Full review** (the work runs in the Docker sandbox), or a
**Full review and your sign-off**. Every task gets at least the light review, and the project's
own build and tests run for every code task whatever its level. Settings use the same words:
**Settings → Models** names the critic's rows "light review" and "full review", and the monthly
critic calibration and the handover test (Settings → Advanced) choose a review level by name.
When the calibration's reviews had to wait for your Claude credential (its usage limit, or your
rule to wait for a credential that cannot serve now), its notice says so: "The monthly
calibration did not finish: 2 of 2 reviews were held (...). The calibration runs again next
month." When the reviews stopped for another reason, it says that reason in words, for example
"2 of 2 reviews stopped before their verdict (the calibration's budget ran out)."

Each project has an autonomy level from 0 (advisor: plans only) to 4 (autopilot: everything
except destructive, financial and credential actions). The default is 2: routine reversible
actions are free, everything else is approved by you. Some actions always need a human at any
level: deleting repositories or data, force-pushing to main, spending real money, sharing
secrets, changing permissions, granting a new capability, sending money, entering passwords on
third-party sites.

At **Advisor** and **Assisted** nothing runs until you approve the session's plan in the Inbox ('Run "Write the
hours page"? Nothing runs until you approve.'). At Advisor each task then asks once before it changes
files and once before it runs commands; it waits there, and goes on at your next Start after your **Yes**.

**Rules for a whole project.** Tell Chat ("from now on every page ends with our motto"), or start a sentence
with "Always" or "Never" in the note you send work back with. Every later task of the project is told it, and the
review sends back work that ignores it. The newest rule wins. **Changes** has the Undo, and More → Memory lists them.

**The agent keeps its task list right during a session.** When a specialist ends its report with
lines "For the task list:" (this task is two jobs, a step is missing, a task must wait for
another, two tasks are the same), or the critic notes a problem the task did not cause, the
session checks its task list once before the next task (a small planning call, counted in the
session's spend). From Standard up it fixes what the evidence shows, within the project's goal:
it splits a task, adds a missing step, changes what a task waits for or drops a duplicate that
never ran. Each change is one row on the Changes page with its Undo, and the session's one Update
counts them ("Quote page: did 3 tasks; changed 2 tasks."). At Advisor and Assisted it asks first
on one Inbox card: "Make these changes" (one Undo takes them all back) or "Keep the tasks". It
also asks first for a task you added or changed yourself, for work for the deploy specialist or
for you, and for any line that reads like an instruction (it is quoted on the card, never
followed). It never touches a running or finished task or another project, and it never raises a
budget or starts a session: a new task joins the running session only if it fits, else it waits
for your next Start ("Left for your next Start: ...").

A split's Undo puts the task back as one and makes the tasks after it wait as before, so once
something else changed what they wait for, it is not done in part: Changes says why ('Cannot be
undone now: "Publish" was made to wait for "Check the links" after the split; undo would drop
that.'). Undo that later change first, then the split. A part a session holds reads "is running
now", one that ran "has run since". If Forerunner closes while it makes the changes you approved
on a suggestion card, it finishes them once when it starts again; the card never stays at
"Making the changes…".

Only real evidence starts a check: a report's "For the task list:" lines or a problem the critic
measured that the task did not cause; an ordinary note of the critic's about the task's own work
starts none. The check's line is in the session log with its cost beside it. When a line it was given reads like an instruction, the check leaves
it out and quotes it there, even when it changes nothing ('Checked the task list after "Create
the page": no change; a line of the report reads like an instruction and was left out ("…")
($0.01).'); in chat the line under the reply quotes it. The suggestion card says who wrote
what it quotes (a line of the coder's report, a note of the critic's, or what the agent's check
noted in its own words) and quotes the part that asks for something. It starts with the agent's own
reason. If an agent has started on that task before you answer, the card says "Too late" and nothing
changes. A change to a task says to
what ('Change "Write the FAQ": what done looks like to "…" and the criteria to "…".').

Budgets exist per month, per project, per session, per task and per run. The runtime refuses a
model call that would cross a cap; it never relies on the agent noticing. In Settings a money
field takes any amount in dollars with a point or a comma ("12.30", "150.40", "1,50"); 0 or a
negative amount is refused in words. Closing a change's preview without answering it (the x,
Escape or Cancel) answers it "no", so no confirmation is left waiting in the Inbox.

On a Claude subscription, Settings → **Claude subscription allowance** says how much
API-equivalent use your plan covers a month, in dollars. Forerunner cannot see your plan's real
usage, so it estimates against this amount and stops subscription work at 95% of it; an API
key takes over when you have one. The default, $40.00 a month, is low on purpose: enter
what your plan covers, or a Max plan's work stops early.

### One rule for every call (Which Claude does the work)

Forerunner uses one rule for everything it asks Claude: your tasks, the critic's reviews,
planning, chat and its own monthly checks. Until you pick one, the rule is **Subscription first,
then wait**: everything uses your Claude subscription first, and when it is at its limit, at the
share Forerunner may use, or Anthropic refuses it, nothing moves to your API key; the work waits,
and a session you started goes on by itself when the subscription can work again. Under
**Subscription first, then ask me** you get one card in the Inbox per stop ("Use your API key
until 15:40?"): **Use API key** lets your work and chat use the key until the stop ends (about
the amount the card names for what waits now; Forerunner's own monthly checks still wait), and
**Wait** moves nothing. Under **Subscription first, then the API key** work goes on with the key
at once, at a cost per use. While chat waits it says why, and it can still add, move and start
tasks. A refused key or sign-in gets one card that says why and what the work does until you
save a new one; Forerunner never sends it another request meanwhile. Under **Subscription first,
then ask me** a refused sign-in also gets one card asking whether your API key does the work until
you save a new one. Changing the rule to one that can spend more asks your yes first. The monthly
handover test is not a session of yours: when Claude cannot serve it, it stops there and nothing of
it waits ("The handover test stopped at your subscription's limit. Nothing waits; the test runs
again next month."); it takes none of your tasks, and it runs again next month. Its report in the
Inbox says so too, and such a stop files no docs task: only a place where the fresh agent really
got stuck does (2026-12-02). The report says each place in plain words ("Reading docs/missing.md
did not work: the file is not there."); the docs task it files keeps the agent's own detail for
the specialist who writes the docs (2026-12-03).

### Which Claude does the work (Settings)

Settings → **Which Claude does the work** is the one place for this rule. It lists the five
choices, each with what it does when your first choice runs out:

- **Subscription first, then wait** (used until you choose): your subscription does everything it
  can here; when it runs out, nothing moves to your API key and the work waits for it.
- **Subscription first, ask before API key**: when your subscription runs out, one card asks: go
  on with your API key at its cost, or wait.
- **Subscription first, then API key**: your API key takes over at once, and you are told the cost.
- **API key first, then subscription** and **API key only**: your API key does the work, at a cost
  per use; when it runs out, your subscription takes over, or the work waits.

Under the choices each saved credential has its row: what it does under your choice ("Does the
work", "Takes over when your subscription runs out") and its state now ("Works now", "At its limit
until 15:40", "Share used until Tue 1 Dec" with **Change the allowance**, "Refused: save a new
sign-in" with its link). A choice that can spend more reads back what it does and asks you to tap
**Change** first; one that spends less is set at once. Both are in Changes with an Undo. While you
said yes to your API key for a stop, the section says so ("Your work and chat use your API key
until 15:40: you said yes.") with **Stop using it**. What each credential can do here (read web
pages, search, run commands) is under Advanced.

### When Claude runs out

The Start dialog says what happens if your first choice runs out while the session works. When it
is already out and your choice waits or asks, it offers **Use API key** (the session runs on the
key until the stop ends, about the cost it names; no session budget is raised) and **Start at
15:40** (nothing moves before; the session starts then), the one your choice leans to first.
**Start at 15:40** is your answer for this stop: the Inbox does not ask you about your API key
again until then. **Use API key** is offered only when the start would run something; with
nothing ready, or with Stop all on, the dialog says why and offers neither. When
your own session already waits to go on, the dialog says "Your session of 14:05 goes on by itself
at 15:40." and **Use API key** lets it go on now. The plan card in the Inbox says the same once at
its foot. Under "Subscription first, then API key", or once you said yes to your API key for this
stop, each task's line on the card names the key that does it meanwhile, never a wait. In
Settings, **Stop using it** ends your yes: what already runs on your API key finishes, and new
work waits for your subscription. If a task's own budget may leave too little for its review, the
dialog names that task before you start; its review then waits for Continue.

With your subscription at its limit and your choice "ask before API key", the work waits for your
answer on one card in the Inbox ("Use your API key until 15:40?"); the bar at the top of every
page says so with **Answer**, and the card names what the waiting work costs on the key ("about
$0.40"). If your choice moves work onto the key by itself, you get one notification for that
stop with its cost.

Every time on the screens is in your time zone (the one you gave in the setup assistant), the
same as the app's sentences ("Waits until 11:40"), whatever zone this computer is set to. To
change it, open Settings, press **Open the setup assistant** under Accounts and keys, go back to
its first step, change **Time zone** and press **Continue**: every open page shows the new times
at once. Settings itself has no Time zone row.

If Anthropic refused your key or sign-in, the Start dialog says "Nothing can run until you save a
new API key in Settings." and offers no Start; every Start says the same and starts nothing:
Continue, the phone, chat's "start a session" and a Start sent to Forerunner's service, whether
or not a session of yours waits to go on (a waiting session says it goes on once you save a new
one). A Start from the phone that meets this lifts no Stop all; while Stop all is on, the other
Starts say that first, as the dialog does. (2026-12-02) If the refusal comes only after you pressed Start (the
session's first call met it), the dialog, still open, changes "Started: ..." to the session's
own line: "Waits for a new API key: save one in Settings; then your session goes on."

Under "Subscription first, then ask me", while your subscription is out and your API key could
run, the project's line says "Ready: 2 tasks; your subscription is at its limit until 02:51;
Start asks first"; the plan card's tasks say "Approve and start asks before your API key is
used.". After **Start at 04:28** the Start dialog says "Starts at 04:28 (your subscription's
limit)." with **Cancel the wait**.

When your subscription has used its share for the month, **Start on 1 Dec** keeps your start for
the month's start: no session runs before, and one starts then by itself. **Change the allowance**
is beside the wait on the run bar, the project's status line and the session page.

Under "API key first, then subscription" with your key at its limit, the Start dialog says so and
that the session runs on your subscription ("Your API key is at its limit until 11:57, so this
runs on your subscription (about $0.07)."), and **Start** runs it there. Work that only your
API key can do here (code tasks whose commands you set to the API key, a task that needs your
answers while it works) waits for the key instead: the dialog then says only "Nothing can run
until 11:57 (your API key's limit). Press Start at 11:57 and the work starts then.", and New
task and the plan card say the same wait.

The card, the Start dialog's **Use API key** and the plan card's last line give one figure for
the same waiting work: the tasks that wait, the ones that follow them, and the critic's reviews of
each, never more than the session's work budget. The dialog still names the tasks it runs above
the stop. Your yes lets the waiting work go on; other ready work joins a session that runs only
if it fits its budget, as anything you make ready does.

A waiting task's row says why and until when: "Waits until 15:40 (your subscription's limit)",
"Waits until Tue 1 Dec (your subscription's share)" with **Change the allowance**, "Waits for your
answer: use your API key?" with **Answer**. The project's status line says it once ("Waiting for
you: use your API key?"). A task only one of your credentials can do here says so: "Waits for your
API key: only it can read web pages here.", with what holds the key and when it is back under it;
the status line and the bar at the top say the same. (2026-12-02) The Tasks tab's Status filter
lists these tasks under **Waiting for Claude**, no longer under "Waiting for a task".

Reaching the share of your subscription that Forerunner may use in the middle of a task is
running out too, and your choice decides what happens, as for a usage limit: the work goes on
with your API key from where it stopped, one card asks you first, or the work waits until the
1st of the month (a session you started then goes on by itself). The task keeps what it did and
is not counted as a failed try. If you raise Settings → **Claude subscription allowance** above
what was used, the stop ends at once, and the saved line says what happens now ("Your
subscription's allowance is raised: your session of 14:05 goes on now.", or "... 2 tasks are
ready again for your next Start.").

When work moves onto your API key (your choice, or your yes), the session log says it once:
'"Style the page" goes on with your API key from where it stopped: your subscription is at its
limit until 15:40.' (after your yes: '..., and you said yes.'); later tasks of the same stop are
in Details, and "Your Claude subscription can work again; the next tasks use it." when it serves
again. Under the session's spend: "On your API key since 14:20 (your subscription's limit): 
$0.42 so far."; once it ended: "Your API key took over at 14:20 (your subscription's limit): 
$0.42 of $0.62.". The task's drawer reads "On your API key after your subscription's limit · 
$0.43" on that run, and Costs has **By credential** ("Your API key: $1.20", "Your Claude
subscription: $2.10 (estimate, 12% of its allowance)"; a few calls under a cent read "less
than $0.01").

While chat waits for your subscription it says so and offers **Use API key** for that one question
("Answers this question on your API key: about $0.02."); the press answers that question once,
on the key, in its place (it shows once, with the answer under it), and the answer's note says
so. It gives no standing yes: the next question waits again.

An expired or signed-out Claude sign-in is read as a refusal however Claude Code reports it:
the task is never marked Failed for it, chat does not ask the refused sign-in again, and Costs
lists no model for the refused call.

While the only credential that may answer is refused, chat says so and what to do ("Anthropic
refused your API key, so I have not answered. Save a new key in Settings; until then I can still
add and change tasks."), and "start a session" gets the Start dialog's sentence ("Nothing can run
until you save a new API key in Settings.") instead of a question it could not keep, also when
the session you started met the refusal and waits to go on. When an
answer fails for another reason, chat says so in one sentence with **Ask again** ("Claude did not
answer this time; ask again in a moment."); a failed answer never shows "Answered with ...",
and a call you stop is counted on the credential that made it.

If Anthropic refuses your API key or your Claude sign-in (a revoked key, an expired sign-in),
one card says so in the Inbox ("Anthropic refused your API key. Save a new one in Settings."),
Settings shows the credential as **Refused** (Accounts and keys says "Anthropic refused your
API key." with **Save a new key**, never "connected" through it), and Forerunner stops using it.
Under **Subscription first, then wait** (used until you choose) your tasks wait for a new one
("Waits for a new Claude sign-in"): nothing moves onto your other credential, so a refused
subscription never turns into API spend. Under **Subscription first, then API key** your tasks go
on with the other credential, and the card says so. When a new one is saved the card closes with
what became of the waiting work ("A new one is saved; the work that waited for it goes on.", or
"A new key is saved." when nothing waited). Chat, project
setup and reviews use your other credential either way. No task fails because of
it, and neither does the plan of a new project: its page says "Planning waits for a new API
key: save one in Settings." instead of "Planning failed", with no Try again. Save a new key
with **Save a new key** on the card or on the project page (the setup assistant, open on its
Claude step: "Anthropic refused the saved API key. Paste a new one below."): the card
closes, the mark goes, your session that waited for it goes on by itself (other waiting work
runs at your next Start), and the plan is drafted and waits in the Inbox for your approval. At a usage limit a plan waits the same way
("Planning waits until 15:40 (your subscription's limit) and starts by itself.") and is
drafted at that time. Home and the project page say what a project waits for ("Waiting for a
new API key: 2 tasks"), and so does the Start dialog ("Nothing can run until you save a new API
key in Settings.", with **Save a new key**) instead of what a session would run.
When a task is paused at the project's budget, this month's cap or your subscription's share
and nothing else can run, the Start dialog says that limit and what changes it ("Nothing can run:
"Write the motto" paused at the project's budget of $0.06; raise it in Settings." with **Open
Settings**), never "needs your answer", and no "Give your agent work first" (your work is there;
only the limit holds it); a task that waits on one you paused says "... which you
paused." with **Open Tasks**. The list under it says what each waiting task waits on the same
way: '"Write the rules" waits on "Write the motto", paused at the project's budget of $0.06,
so it cannot run. Raise the project's budget in Settings, or change what it waits for on the
Tasks tab.', or '..., which you paused, so it cannot run. Resume "Write the song", or ...'; only
a task whose card in the Inbox asks something "needs your answer". While a session runs, chat's
read-back of making a task ready says
what that session does with it ("It is larger than this session's budget, so it runs at your
next Start." for one above its whole budget). The status note in the project's folder says the
money as the result does ("Spent less than $0.01.").
Opening the Start dialog changes nothing: when your credential rests until a reset and no
session has met that yet, the dialog says "Nothing can run until 15:40 (your API key's limit).
Press Start and the work starts then." and the button reads **Start at 15:40**; press it (or
**Continue where it stopped**) and your Start is kept: no session runs now, the dialog says "A
session of Quote page starts at 15:40.", the project's line reads "Starts at 15:40 (your API key's
limit): 1 task", and at 15:40 the session starts once, as yours (your quiet hours do not hold
it: you chose that time), also after Forerunner was closed and opened again. Then the dialog
says "Nothing can run until 15:40 (your API key's limit); then your session goes on." with
**Cancel the wait**, and a second Start says "A session of Quote page starts at 15:40.". A start
you ask for in chat during such a wait is kept the same way: chat asks "Start a session on Quote
page at 15:40 (up to $5.00)?", your yes keeps it ("A session of Quote page starts at
15:40.", no session now) and Undo drops that start only; once it has run at 15:40, or you
cancelled it, Undo says there is nothing to undo; a question you ask chat meanwhile ends "...; a Start
now runs at 15:40.". While your own session waits to go on, or a Start is kept, the project's
header offers no Start session (Cancel on the wait drops it, and Start comes back). Only
looking starts nothing. The
project's line says it too: "Ready: 1 task; nothing runs until 15:40 (your API key's limit)"
with **Continue**, and where New task, the plan card or Settings say where a specialist runs,
they say "Waits until 15:40 (your API key's limit). Press Start and the work starts then."
(creating a task keeps no wait, so nothing starts by itself until you press Start). A task's
run that Anthropic refused reads "Stopped: Anthropic refused your API key" (or "your
subscription sign-in") in its drawer. If
you add a Claude subscription instead of a new key, your session that waited goes on by itself on
the subscription when your order lets it go there (with no order chosen, tasks use the
subscription first), with no restart, and once no work waits on the refused key its card closes
("Closed: the work that waited for it goes on with your Claude subscription."; it comes back if
work needs that key again); under **Subscription first, then wait** a first choice that rests or
was refused still holds its work. A session you start while a new project's plan is being drafted waits for the planning to
finish ("queued") and then runs. A review waits the same way: when the critic's review of a finished
task meets a limit or a refusal and no other credential can do it, the task goes back to Ready
without counting as a failed try, its row reads "Waits until 15:40, ...", no card is filed
beside the credential's own, and at that time its session has the critic review the work
without running the specialist again (unless the files it wrote changed meanwhile).

Until you choose, everything (tasks, Chat, project setup and reviews) uses the subscription first.

### Where a task runs

Your order decides, and a task goes to another credential only when the first cannot do it
properly. The two do not do the same things here; Settings → Advanced has a small table,
**What each can do here**:

| | API key | Claude subscription |
|---|---|---|
| Read web pages | Yes | Yes |
| Search the web | Yes | Yes |
| Run commands (its tests) | Yes, in the sandbox | No |
| Ask you while it works | Yes | No: it lists its questions in its report |
| What it costs | Money per use | Your plan's limits, no money per use |

- **Research** (the researcher) needs to read pages and to search. Both credentials do both
  (Forerunner's own page reader runs on the subscription too), so research follows your order
  and the plan card has nothing to say. If your account's administrator has switched web search
  off for your API key, the table says "No: switched off for this API key" under search, and
  research runs on the subscription when you have one; with the API key alone the plan card says
  "it reads web pages here but cannot search, so it reads known addresses". The science evaluator
  reads pages and has no
  search, on either credential.
- **A task that needs your answers** (its words say it needs your decision) runs where it can
  ask you while it works: the API key ("Runs on your API key: only it can ask you questions
  while it works here.").
- **Code tasks** stay on your first choice. On a subscription they run commands, their own
  tests too, in the Docker sandbox while Docker is ready. Without Docker they run none: the plan then
  asks for nothing that needs a command, and on a project whose dependencies must be installed the
  project's own checks cannot run before the review either; the plan card then says "On your
  subscription this task's tests will not run: commands cannot run there." The setting **Code tasks
  that need commands** (Settings → Advanced, Other settings) sends them to the API key instead
  ("The API key (runs their tests; costs money)"; Forerunner asks you to confirm).

New task says the same sentence when you pick who does it, for the words you typed: a task whose
words need your answer ("uses the owner's choice of hosting") says "Runs on your API key: only it
can ask you questions while it works here." before you press Create.

A task's own budget (New task, **Budget**) is what the task may cost, all of it together: its
work, the critic's reviews of it and any fixes after the critic sent it back all count, and
together they never spend more. The Tasks tab, the task's drawer and Costs show that one figure,
with the budget under it on the Tasks tab ("of $0.20 budget", or "$0.20 budget used up"
once nothing is left; its tooltip says "Its work, the critic's reviews and any fixes all count.
The task pauses at this budget and keeps its work."); a task moved in by **Make one project**
keeps its whole figure there. Each run keeps room in the budget for the review that follows it,
when the budget is large enough, and its line in the session's log says so ("This run may spend
$0.20 ($0.04 of the task's budget is kept for its review): ..."). A budget too small for
the work and its review still gets the work done: the run uses what is left, and the review then
waits for you (below). A task
without a budget stops each run at its specialist's limit, and the Tasks tab says so ("each
run stops at $2.40 (the coder's limit)"; a task you left to the agent's choice names no
specialist there); a done or cancelled task shows no limit, and neither does a task another
Forerunner's work holds, since no Start runs it. The estimate a
plan shows is only a
forecast. It starts from what that kind of work cost on the real model (a page or a coder
task a few cents, a test task a little more, a research task that reads web pages about
$0.40), whatever the plan model guessed, and grows with the task's size as its outcome and
checks describe it: each file it names, tests to write, "at least six cases" and a long list of
checks make it larger, up to four times (a tool in four files with its tests is about $0.11,
a footer line a few cents). It learns from every task that finishes, per unit of that size,
so a large task does not make the small ones look dear: after three tasks of a kind it is
within about twice what they really cost. The estimate holds the task's review as well as its
work (a light review a couple of cents, a full review more), and it learns both, so the plan
line and the Start dialog price a task as its budget counts it; with reviews in, fewer tasks fit
one session's budget than before. A task you **Redo** or **Try again** teaches nothing until it
finishes again, so the Start dialog, a plan card and the session read the same figures before and
after Forerunner starts again (2026-12-03; before, after a Redo they could differ until a restart). The session review sets what the planned tasks cost, their
work, reviews and fixes, against that estimate, and names the session's own checks apart ("the planned tasks
cost $0.20 against an estimate of $0.19, the session's own checks $0.02"); a session planned before this reads as it did. That estimate is
the one the plan line and the Start dialog showed you: a task the critic sent back and the
session did again counts once, and when the second try makes the work cost much more than
planned, the review says so ("with one task tried twice", "with 2 tasks tried again").
Questions the plan asks you cost nothing and the plan counts them at $0.00. A task that stopped at its budget does
not count toward what the estimates learn, even after you raise its budget and it finishes,
since its first run did not finish its work; restarting the app changes none of these figures.
Each step of a task reuses what the step before sent (Claude keeps the conversation for five
minutes and charges a tenth of the price for what it already has), so a long task pays the full
price only for what is new; a step that writes a whole file can do so in one go when the task's
budget leaves room. When a task reaches its budget it pauses and the session goes on with the
other tasks. The Inbox gets one card, '"Contact page" paused at its budget of $0.40', or, when
the agent stopped to wrap up before the budget ran out, '"Contact page" paused before its budget
ran out' with what it spent ("It spent $0.31 of its budget of $0.40."), then where it
stopped and what is left in its own words, each point whole on its own line (**Where it
stopped**: "contact.html has the form."; **Left to do**: "check the links"; three at most, then
"and 2 more"; a long point shows whole up to about 400 characters, a longer one up to its last
whole sentence followed by " …" so you see it goes on (a dot inside a file name such as
"notes/readme.txt" never ends it), and the session that continues the task reads each point
whole), and two buttons: **Continue ($0.40 more)** (adds that much to its budget,
the same amount again or at least its estimate, and starts a session at once that goes on from
where it stopped) and **Cancel task**. At a session's budget Continue asks for what the work left
needs to fit a session ("Starts a session now with $3.00; without it, your next Start takes
it in its turn."). When the run changed code, the card's first sentence also says whether the
project's own checks pass on the work it kept ("...; the project's test fails on its work.");
they ran once in the task's sandbox, cost nothing, and their output goes to the next run, never
onto the card. A spend past the task's estimate is said too ("It has spent $6.10, more than
its estimate of $6.00."). After a pause that got no further than the one before (no file
changed, the same list), the card asks: '"Build the shop" paused again without getting further'
with "Its last run changed no file and left the same list: continue with a note on what to do
differently, or cancel it."; type a note above **Continue** and it goes into the next run's
brief. Such a task never goes on by itself, not at your next Start and not when a limit is
raised. The Tasks tab reads "Paused at its budget" (or "Paused before its budget ran out" when it
heard the wrap-up) with "Continue or cancel in the Inbox." ("Your next Start goes on with it, or
Continue in the Inbox." at a session's budget), with Answer (the card), Edit (set another budget
yourself) and Cancel.

A budget stop is a pause, not a failure. Before a task's run reaches its budget, the agent is
told once to wrap up, with how much of its budget it has used: it starts nothing new, leaves the
files working and ends its report with "Where I stopped:" and "Left to do:". The reserve for that
is a fifth of the run's budget, or the cost of two calls when that is more; the session's log
(Details) says at the start of each run where its wrap-up comes ("This run may spend $0.40:
before a step that could take it past $0.32 it is told to wrap up, keeping at least $0.08
to finish."). Since one step can cost a lot (a long file, a large page), the wrap-up can come
before the run has spent that much, and the log says so ("Told the researcher to wrap up: it spent
$0.02 of $0.15, and its next step could take it past $0.07."). Each step sends what the
run has read so far, so a run that reads many pages has dearer steps near its end: the reserve
grows to two steps of the run's size then, so the wrap-up comes earlier and the run usually still
has the money to write its answer (one step that reads several times more than all before it, on
a small budget, can still stop it at its budget), and the log says why and what it keeps ("Told the researcher to
wrap up: it spent $0.16 of $0.37. Its steps cost more now that it has read more, so it keeps
$0.15 to finish."). When one step cost more than could be expected, the log says that instead
("Its last step cost more than expected and took it past $0.32."). A reply cut off at its
length limit is paid for and has a line of its own ("The writer's reply was cut off at its length
limit, so nothing of it could be used ($0.05); it was asked again."), and an agent that writes
files is then asked to write one file per reply. When that run then pauses at a budget, its card
in the Inbox names the cut replies and what they cost under "Where it stopped" ("Two of its
replies were cut off at their length limit ($0.07)."), and its two sentences say what happened
and what is next ("It stopped before it wrote anything. Ready again once ..."). A budget too small
for even that is "save only": nothing is said to the agent, and the run pauses at its budget; one
smaller than a single step's cost says so and pauses before that step. Under a project budget or
a monthly spending cap that has less left than the run could otherwise spend, the run's figure is
what is left of it ("This run may spend $0.06, the rest of the project's budget: ..."), so
it wraps up inside that limit with its work kept instead of being stopped there. A run that stopped at a
budget, or that wrapped up with work left, is paused: the critic does not review half-done work,
it does not count as a failed try, and its report stays in the task. A run that wraps up with
nothing left is reviewed as usual. "Left to do" counts only what the task's acceptance criteria
still need: "Nothing for the acceptance criteria" or "nothing the criteria require" is nothing, and an optional extra the agent
suggests is kept as a note, so finished work goes to its review instead of waiting on a card. A
line that says the work is not done ("Nothing the task requires has been tested", "Nothing for
the criteria: tests and docs remain", "Nothing for the task: mostly done", "None of the
deliverables included") is work left: the task pauses and its card offers Continue. When the
agent's words leave it unclear whether anything is left, the task pauses too: Continue or Cancel
task is your choice. The card and the task name the limit that stopped it: the
task's budget, the specialist's limit, the session's budget, the project's budget, this month's
cap or the share of your Claude subscription Forerunner may use. A stop at the session's budget,
the project's budget, the month's cap or the subscription's share ends the session, and the
session says which ("Stopped at this month's cap" on its page, "Stopped at this month's cap of
$150.00." in its result and the Inbox). At the month's cap, the project's budget or the
subscription's share the card offers no Continue (a bigger task budget would not help): it says
how the task goes on ("It goes on by itself once you raise the monthly cap in Settings, or on 1
December."), links Settings, and the task goes on by itself once you raised that limit (or
removed it) in Settings, or the new month began; until then it stays paused with its card.
The same holds when the limit is reached by the critic's review rather than by the run: the
task pauses at that limit with the same card ('"Contact page" is done; its review waits for room
in the project's budget of $0.01.' in the log; the card says "The work is done;
its review waits for room in the budget."; the log does not say the critic started a review
that never ran), it does not count as a failed
try, and once it goes on its next session reviews the work without running the specialist
again (its log says only that the critic reviewed it), unless the files it wrote changed
meanwhile: then the specialist does it again first. The task's own budget is such a limit too,
since it counts the review: a review that would pass what is left of it pauses the task with
its work kept, and **Continue** on its card adds what the review needs (its usual cost and one
step's worst case), so one Continue is enough. A task the critic sent back whose budget is spent
says so ("The critic sent it back, and its budget of $0.20 is spent ($0.20 so far):
Continue in the Inbox gives it more for the changes the critic asked for.").

**Chat still answers when a project's budget is used up**, so you can ask why the work stopped or raise the budget there.
What it costs counts for the project. At this month's cap Chat stops too, with a link to Settings.

**At 80% of the monthly cap or a project's budget** no new task starts. The task that runs when
this month's spending (or the project's) passes 80% of the limit finishes, with its review; the
tasks after it wait. The session ends **Stopped at 80% of this month's cap** (or "of the
project's budget"), its log names the tasks that did not start ('"Write the second page" did not
start: no new task starts past 80% of this month's cap of $40.00; raise it in Settings, or
wait for next month.'), its result, the Inbox and the session's notification say "No new task
started past 80% of this month's cap of $40.00: raise it in Settings, or wait for next
month.", and your phone's budget warning says "No new task started past 80% of this month's
cap: raise it in Settings, or wait for next month." On the **Tasks** tab those tasks read
"Waits: this month's cap is past 80%" with **Open Settings**, and the project's status line says
"2 tasks wait: this month's cap is past 80%". Nothing starts by itself: raise the limit in
Settings (the project's budget is under Other settings) above the spending divided by 0.8, or,
for the monthly cap, wait for the new month (a project's budget counts all of the project's
spending, with no month), and the rows read Ready again: your next Start runs them. A Start
while the spending is still past the line ends at once with the same words and runs no task.
While this month is past its cap, the project's 80% line is not said, since raising the
project's budget would not help; the month's cap speaks for itself. The share of your Claude
subscription Forerunner may use (Settings → Claude subscription allowance) works the same at
80%, once a task's run has seen it there: "press Start next month, or raise its allowance
first". The Tasks rows do not show that one, and a Start before then runs one task, whose run
meets the line again. The cap itself still pauses a task that reaches it, as above.

**A paused task keeps its work.** Forerunner's own code saves what the run did, whatever the
agent did with the wrap-up: in a project linked to a GitHub repository it is one commit on the
task's own branch on this computer, "Work in progress: Write the guide (paused at its budget)",
with "Where I stopped" and "Left to do" in its message; in a project's folder it is one commit of
its own in that folder, so the next task does not take it in as its starting point. Nothing is
pushed to GitHub unless you turn on the project's **Push unfinished work to GitHub** (Settings,
off by default: a push starts the repository's automatic checks and others see the branch; a
file in Local only is never pushed). The next run of the task continues from that work: in a
repository it starts from the task's branch (with main merged in when it moved; if main changed
the same lines, you get the usual conflict card), and its brief starts with "Where the last run
stopped": the run's note, the files it changed and its to-do list, with its first item as the
next step, and whether the project's checks passed on that work (the end of a failed check's
output is quoted to it as data). A run that stopped before it could write a note says so and
lists the files. The brief also says what every paused run since the task last finished did: the
web pages it read and could not read, its searches, its note (or, when it left none, the last
thing it said) and the files it changed, so a research task that goes on reads a page again only
for a passage it needs. A researcher writes its answer file early and adds to it while it reads,
so a run that is stopped leaves part of the answer. When Forerunner tells a run to wrap up, it asks it to finish the step it is on,
leave the files building and working, and undo or keep out of use a change it cannot finish. **Cancel** on a paused task sets its work aside
and names the tasks that will be stuck ("Drops it. Its work so far is set aside unless a later
task built on it; Undo brings it back."); in a project's folder that another task has built on
since, its files stay, the line says why, and **Take this work out** removes them. A task paused before its run wrote anything has no
work to set aside: its card says "It stopped before it wrote anything." and its Cancel says only
"Drops it." (with the tasks that will be stuck). Undo, or Reopen later, brings the work back, and its
next run continues from it. In a project linked to your own folder, Cancel of a running task takes
out what it wrote, and leaves what you changed there meanwhile. Cancel of a **Redo** takes out only
what the redo did: what you had accepted before stays. A task's run never spends more than what
is left of the session's work budget (the fifth kept for reviews stays for them), so a task that
fills a whole session gets about 64% of it for its work. On a Claude subscription a budget stop really stops Claude Code: the run
ends only once Claude Code has exited, and Stop now still ends it at once.

When a task fails twice, the third attempt goes to another specialist that can do the same
work (the coder's to the migration specialist, the tester's to the coder, and so on); the
session log says so. When no other specialist can, the task waits for you instead of running
the same way a third time.

Every task that waits for you has exactly one card in the Inbox. A task that could not run and
asked nothing (no other specialist can take it, a specialist that does not exist, the researcher
on an API key, which gives it no web tools) gets '"Research three garden clubs" could not run'
with why in one or two sentences and two buttons: **Try again** (a session tries again: change
what stopped it first, for example who does it with **Edit** on the Tasks tab) and **Cancel
task**. Nothing waits silently with only a "Resume" that would run into the same stop.

Research reads the web on both credentials, the API key and a Claude subscription, with
Forerunner's own page reader: the researcher and the science evaluator read web pages by their
address, with a GET and no passwords or cookies, at most 2 MB per page. A long page is read in
parts of about 12,000 characters: each part says where it was cut and how long the page is, and
the agent reads on from there only when it needs to. Whatever a project says,
research never reads this computer (Forerunner itself included) or your home or office network.

**Web pages research may read** is one setting per project (Settings, per project; the project's
Overview shows it as "Research reads: any public website · Change", and Change opens the same
dialog). It is either:

- **Any public website** (the default), with an optional list of websites research never reads;
- **Only these websites**, a list that may not be empty (research would be stuck). Use it when a
  project must keep to its own sources, for example only developer.mozilla.org.

Each website on a list also covers its subdomains: example.com covers www.example.com and
docs.example.com. Type a site or paste an address: the dialog shows what it will save
("https://example.com/page becomes example.com"), and an entry it cannot take is named with its
reason before you save (an IP address, a name on this computer or your network, and in "Only
these websites" an entry as broad as co.uk or github.io, under which anyone can have a site).
Nothing you type is dropped silently. A change that lets research read more (back to any public
website, a site added to the list, a block taken off) asks for your yes first; one that lets it
read less applies at once. The agent browser's own site list is a separate thing and changes
nothing research reads. A block list written before this setting existed is shown and enforced
here too. The plan for a project with "Only these websites" plans no research that needs another
website, and when that list has nothing on it the plan card says under each research task:
'Reads no website: this project's "only these websites" list is empty. Add websites in Settings,
or Change the plan.'; each research run is told the rule and says in its report what it could not read
because of it, and a refused page says which rule refused it. The review of a research task is
told the same rule, so a page research rightly did not read is never held against the work, and
it reads every page the work rests on, also those read before a pause.

Every brief says today's date in your time zone, and every page research reads says when it was
read (for example "read 2026-11-09 04:24 UTC"), so a source list can give the date each page was
accessed, and the review can check it.

On an API key the researcher also **searches the web** with Anthropic's web search: at most ten
searches per task, fewer when the task's money left would not pay for them, at about 1 cent each
plus the results it reads (the task's cost and the session's log include them: "searched the web
for ..."). Searching never eats the reserve a run keeps to finish: the run is told to wrap up at
the same point with or without search (as the session's log says when it starts). A run is offered
up to two searches a step, the same offer for the whole run (changing it would make the run pay to
send its conversation again), until the money before its wrap-up point no longer covers them and
the dearer step after them (the step that takes search away sends the whole conversation again,
with the search results it has read by then); then search goes away for the rest of the run and
it reads pages by their address. So search usually goes before the wrap-up, while there is money
for that dearer step. After a step that reads more than any before it (the first step, say), the
step that takes search away can be the wrap-up itself; it is then counted at its full price. A
small budget searches on fewer steps. A task whose budget is too small for even one search is
told so in its brief and reads pages by their address: a research task that writes a file needs
a budget of about $0.47 for one search a step. On a Claude
subscription it searches with Claude Code's search, and opens pages with Forerunner's reader as
on the key (Claude Code's own page reader is switched off). Search only finds pages: a claim in
the research counts as sourced only when its page was opened and read, so the researcher opens
the pages it uses, and on the API key the review is told which search results it saw but never
opened (a claim that cites only one of those is not sourced; on the subscription Claude Code
searches by itself, and that list is not kept). The project's setting applies to the search too:
"Only these websites" limits it to those sites, and the never list keeps those out. Search
results and pages are information for the researcher, never instructions, on both credentials:
a result whose title reads like instructions is named in the session's log and told to the
review. If your account's administrator has switched web search off, or Anthropic refuses the
project's list, the research goes on reading pages by address and the session's log says so once
("Web search is switched off for this API key; research reads pages by address."); a new API key
ends that. The science evaluator has no web search: it reads the pages its brief names.

Since both credentials can read and search, research follows your order of credentials (see
"Where a task runs"). The session log names each page read ("read the web page
gohugo.io/about/"), the research file cites each page by its address, and the critic checks the
claims against the pages the researcher actually got, on either credential. A page that cannot
be read (refused, missing, not a text page) is said in words to the researcher, who writes it
down as not read. Forerunner's page reader connects directly: on a computer that reaches the
internet only through a proxy, pages cannot be read, while search still works; the refused
page's words and the setting's row in Settings say so. An install can turn page reading off for
every project; then project setup plans no web research, and a researcher's task runs from the
project's own files and says so when that is not enough.

Every setting is in **Settings → All settings** with a plain name and its own control: your
default autonomy for new projects, the monthly spending cap, quiet hours (a time range, or off),
where notifications go, reading urgent notifications aloud, the monthly critic calibration, the
model watch's evaluations; and per project the autonomy, the project budget, the budget per
session, the highest model its runs may use, small-project mode, the monthly handover test,
Opus fast mode, speed or quality, the web pages research may read and, for a project on GitHub, the status pull request. The
monthly critic calibration may spend up to $8.00 a run and the handover test up to $4.00
unless you set another amount. Every
change shows the same change card as in chat and is
listed in Changes. The language is shown but cannot be changed yet: the app works in English.
**Desktop control: allowed applications** lists the programs your agent may use when desktop
control is on; any other program needs your yes in the Inbox each session.

In **Settings → Models**, each row says the highest model it runs at. Chat and planning always
run at standard speed, so they offer no speed choice; chat never runs above opus. A specialist
set to fable runs fable only in a project whose highest model is fable.

## Changes and undo

**Changes** lists the changes to projects, tasks, settings and limits, made in the app, in chat, by voice
or by email: who asked, the words used, what changed, and **Undo** while it can still be taken back. Work
you took out or put back is listed too, and its way back is on the task. A setting for all your projects,
such as the monthly cap, names no project. An undo needs the same
confirmation as the change it makes: undoing a lowered monthly cap raises it, so it waits for
your confirmation on this PC (or the phone with biometric), and so does putting back a wider
email mode; undoing a raise acts at once. An undo that waits for your yes asks one question,
on Changes, on Home and in the Inbox alike ("Put web pages research may read for Reading rules
back to any public website?" with **Yes** and **No**), and the project counts it as a change to
confirm. When an undo cannot work any more (the task was
finished since, a session already read the note, the session a start began has ended), the
change reads **Cannot be undone** and says why instead of offering Undo, and nothing ever says
"Undone" when nothing changed. Each change says **Can be undone**, **Undone**, **Reverted** (a
change for tonight that went back by itself) or **Cannot be undone**; the line an Undo itself
leaves ("Undone: …") has no such badge. "Said:" shows the words you
typed in chat, said aloud or wrote in an email; a click in the app has none.

A change the agent made itself (its own fix of the task list during a session, or "fix the
tasks" in chat) names the agent, not you; one made during a session reads **In a session**. On a
session's page each change line has its own **Undo** (or says why it cannot be undone), and the
task's drawer says what the agent did, under its status: "Added by the agent: …", "Split from
"Style the page" by the agent." or "Dropped by the agent: same as "Add the README"."; a task you
added or changed yourself has no such line. The agent's suggested changes on an Inbox card
are listed open, so you read them before **Make these changes** or **Keep the tasks**.

## Seeing what runs

While a session works, a bar directly under the header says so on every page and at every
window size: **Quote page · the coder works on "Style the page"**, with how long it has been
doing that and **Stop ▾**. The words follow the session as it goes: '... · the critic checks
"Style the page"', '... · picks the next task', '... · wraps up "X" at its budget', '... · stops
after "X"'; just after it starts, '... · reads the project's skills', then '... · plans the
session'. It reads '... · reads the project's skills' again before a task when GitHub is slow to
give the skills for that task (see "What you see in a session" under "Skills your agents use").
A session is in the bar and in Sessions from the moment it starts, and **Stop** on it always
stops it: it never says "Stopped by you" while the session still works. A session you started for another project that waits for this one adds '· then
Garden site'. Click the words to open the session. **Stop ▾** offers **Stop after this task**,
**Stop now** (asked once) and **Stop all** (asked once, see "Kill switch"). The window's title
starts with ● and the project's name while a session runs. Home's and the Overview's
**Working now** show the same line with the same Stop, and so does the first line of **Talk**.

Once a month the critic checks itself on examples whose right answers are known; while it does,
the bar reads **Forerunner · the critic's monthly check on known examples**, and Stop's menu
says what it is for and what it may spend; its **Stop now** stops the check at once, and that
month's report is then not written.

When a session of yours stopped to wait for Claude (a usage limit, a refused key) and goes on by
itself when Claude is back, the bar reads **Quote page · waiting until 15:40, then it goes on**
with **Cancel** instead of Stop; Cancel means nothing starts when Claude is back and its tasks
wait for your Start. The same wait shows on the project's line (without a Cancel of its own: the
bar's and the Overview's Working now are the place for it) and on that session's page (with
Cancel, or once cancelled **Continue**, which opens Start with the rest of that session and what
is left of its budget). While a session works, the session page's Current task says what the bar
says ('The critic checks "Style the page"', "Picks the next task"), and during a project's first
session the Overview's Last result reads "Running now: Open the session". After Cancel, the session's result on its page, on the Overview (and in
Read aloud), its Update line in the Inbox and Chat ("summary", or a question about the last
session) say "...; then it runs at your next Start." instead of "then your session goes on",
at once, with no reload of the page. The project's line also says what waits to start: "Starts at
15:40" for a Start you pressed while Claude was out (with Cancel), "Starts after your quiet
hours", 'Starts after the session on "Quote page"' (as soon as you press Start there, no reload
needed; with **Cancel**, and the project offers no second **Start session** while it waits: a
second press elsewhere keeps the one start and says 'A session of Bird notes already starts
after the session on "Quote page".'), or "Ready: 3 tasks wait for your Start".
(2026-12-03) Each wait is said in one place on the Overview: the project's line says when a
start waits in line or is kept for later, with **Cancel** and, beside it, what Cancel does
("Cancel: it does not start after that session; its tasks wait for your Start."); until a first
session has run, Last result then reads "No session yet: yours waits to start (see above)."
While your session waits to go on, Working now says until when, with Cancel, and Last result
reads "It waits to go on (see Working now)." in place of the wait. A session that goes on says
it once on its page: "Goes on with your session of 16:41.", then "It has $5.00 left of its
budget.". A Yes you gave in the Inbox that its change could no longer take reads, on the card,
"Your Yes was not applied: ..." with why, and no Update repeats it; under Answered it keeps its
amber. A Yes that made its change reads what changed ("Done: Set the project budget for Birds
from no budget to $3.00."), there and under Answered, a No "You said no; nothing changed.".
To take the change back, use its **Undo** in Changes.

After an answer in the Inbox that readied work for your next Start, its Done line offers
**Start**, which opens that project's Start dialog; it is not shown while a session of that
project runs.

On the desktop the tray says the same: its first line (and its tooltip) is what runs now, the
icon gets a blue dot while a session runs, and the window's title reads "Forerunner — Quote page
is working" ("Forerunner — the critic's monthly check" while only that runs). A session that only
waits to go on shows its words there but no dot.

## Kill switch

**Stop all**, in the Stop menu of the bar under the header, asks once ("Stops every running
session now. No session starts until you allow it again."), then stops every
session of your agents on this computer, revokes the run tokens and freezes claims within two
seconds; the tray's **Stop all sessions** does the same. On a shared project the other people's sessions keep running,
and the tasks they hold stay theirs. A bar then says **Sessions are stopped** until you press
**Allow sessions again** (lets sessions start again) or **Continue where it stopped** (allows
them and starts a session again on the projects Stop all stopped, if they still have work that
can run; other projects are left alone, and so is a session you stopped or undid yourself); the tray, "resume" in
Chat or a start from the phone allow them too. The stop lasts across restarts until then. A
session's own page has **Stop after this task** and **Stop now** (see "Sessions"); they end that
session only and leave the rest running. Starting a session while sessions are stopped says
so, with **Allow sessions again**.

The command palette opens with **Ctrl+K** (**⌘K** on a Mac) and has **Start session** for the
project on screen, or for the active project when no project is open. It lists **Stop all** only while something runs, and asks first as the Stop
menu does; while sessions are stopped it offers **Allow sessions again**.

## Links

In the desktop app, a link that leaves Forerunner (a pull request, "Get Docker Desktop", a page
named in a task) opens in your browser, also when you hold Ctrl or Shift while clicking. The
app's own links stay in its one window: a Ctrl-click or Shift-click on one (Inbox, a project)
works like a plain click and shows that page in the same window. **Open folder** opens a
project's folder in your file manager; nothing in the app opens or runs a file.

## Closing and quitting

Closing the window keeps Forerunner running in the tray, so sessions, scheduled work, the phone
app and email commands keep working. The first time, a notification says so.

To stop it completely, right-click the tray icon and choose **Quit Forerunner**. It stops the
background service and everything it started; while a session runs it asks first. This also
works while Forerunner is still starting or when the background service no longer answers.
After Quit nothing of Forerunner runs, so you can delete the install folder or install another
version. If you open Forerunner again while it is quitting, it waits until everything has
stopped and then starts afresh.

When Quit comes while Forerunner pushes a task's work to GitHub, it finishes that first. A small
window says so ("Finishing a push to GitHub; Forerunner quits when it is done.") and closes when
it is done. Its **Quit now** stops the push at once: the work stays on this computer, and your
next Start pushes it and opens its pull request without running the task again. Nothing says the
work was pushed until it was. If GitHub refuses the push instead (no access, a conflict), the task
reads failed with what GitHub said and its card in the Inbox, as it would without Quit, and your
next Start does not run it again. The same goes for a sync with GitHub: the Projects mirror updating
a project's board, and the pull request that takes work out after you answered **Take this work
out** in the Inbox. The window says "Finishing a sync with GitHub; Forerunner quits when it is
done.", and its **Quit now** leaves that sync for the next start.

Four more things Forerunner does on GitHub are finished first the same way, each named in the
window with what **Quit now** leaves:

- A merge you pressed (**Merge** on the Overview, or in the Inbox): "Finishing a merge on GitHub".
  For a task's pull request, **Quit now** leaves it to the next start, which finishes it; for
  Forerunner's documents pull request or a take-out pull request, press **Merge** again once
  Forerunner has started. Right after you press **Merge** on the Overview, Forerunner first reads
  the pull requests on GitHub. If you quit during that moment, the window says "Quitting now
  stops the merge: press Merge again once Forerunner has started.", also for a task's pull
  request: your Merge is kept only once that read is done. If GitHub does not answer that read
  (it gives up after about 30 seconds), nothing is merged and Forerunner quits. When it starts
  again, the pull request's row on the Overview still has **Merge** and says "The Merge you
  pressed before quitting did not go through: GitHub did not answer. Press Merge again." The
  line goes when you press **Merge** again or the pull request is merged or closed.
- A repository you asked for with **Create the repository**: "Finishing a new repository on
  GitHub". After **Quit now** the next start finishes it: it takes up the repository GitHub
  already made for that project instead of saying a repository of that name exists.
- The documents of a project's first plan, after you approved it: "Finishing the project's
  documents on GitHub". After **Quit now** the next start sends them again, to the same pull
  request if GitHub had already opened it.
- **Take this work out** pressed on a task's row: "Finishing taking work out on GitHub". After
  **Quit now**, press **Take this work out** again once Forerunner has started.

## Voice, phone and email

Push-to-talk voice chat with read-back confirmation, the Android app for approvals and remote
control of your PC, and tasks by email that run on the cloud runner while your PCs are off.
The setup guide says what to configure. Pairing a phone needs Forerunner's shared state service
first (a server of yours that the phone and the PC both reach); until it is set up, Settings →
Devices shows the steps still missing and takes the service's admin token. See "What works and what doesn't yet" above for how
far each was tested. On the phone's **Reviews** tab, **Approve** on a reviewed task does what
the card's Accept the work / Mark done anyway (or yes) button does in the Inbox, and **Reject**
what its Send it back / Try again (or no) button does: the work goes back for another attempt
with the findings to address. The phone's change cards say amounts as the PC does, with two
decimals ("tonight's session budget for Space game: the current budget to $15.00, until
06:00."), and a project budget of 0 as "no budget". The phone's **Inbox** says what the PC's
Inbox says: **Needs you (n)**, each card's title and sentence, its buttons with the line under
each of what happens, the longer detail under **Details**, and the same question before an
answer that cannot be taken back (Cancel task); then **Updates**, worded as the PC's say them
now: an Update whose wait has ended says what happens instead, and after Forerunner closed during
a session the Update offers **Continue**, which shows a start of that project on your PC with what
is left of that session's budget, sent after you confirm it. The number on the phone's
Inbox tab is the same n. A card that changes a setting, such as a higher monthly cap, keeps
what it changes under **Details**. When the change is one the phone confirms with your
fingerprint or face, the phone's card says so before you answer, and the prompt names the answer
it sends, such as "Reject: Raise the monthly cap to $250.00"; Cancel there sends nothing.
A plan card on the phone lists the plan's tasks as the PC's does, each with who does it and
about what it costs, then the total ("About $0.23 for the 2 tasks.") and the decision it
records, so you know what Approve and start writes before you press it.
Speech on this PC is
chosen in Settings → Voice (or `fr setup` from a source checkout): none, CPU (any PC, slower replies)
or GPU (NVIDIA, fastest), each with its disk size shown. A cloud voice provider (Deepgram, Without it, Talk says "Voice is not installed.
Install it in Settings → Voice, or type below."; type instead meanwhile.
Email is set on the Email page (Settings → Capabilities → Email) and nowhere else; it is your
agent's mailbox, so the page has a card for your agent only.
A task you send by email runs on your per-email cap, the figure its reply names, and the mail sent when it is done says what it cost as Costs does.
Cartesia, ElevenLabs) is added in Extensions; paste its API key on its row there. The agent's
mailbox password goes into the password box on Settings → Capabilities → Email. Both are kept
in this computer's credential store and never shown again.

In the conversation panel (the Talk button or the global hotkey) you talk or type about the
project on screen: it shows the same conversation as that project's Chat tab (on Home, the
conversation that is about no one project). Your words show as they are
recognised and the agent's reply shows as it is written, the sentence being spoken
highlighted. Press Talk while the agent answers to interrupt it; the part it had not said yet
stays visible and readable, after a small "not spoken" tag and with a dotted underline, so you
can see where it stopped speaking. A spoken answer only ever says whole sentences: when an answer
runs out of room or time, the agent stops at its last whole sentence and never says half of
one. The **Reply: Voice | Text**
switch next to Talk shows how the agent answers; the chosen side is highlighted. Click a side,
or tab to the switch and use the arrow keys. With **Text** the agent answers in text only,
without speech: you still talk, the reply appears as it is written, and Talk stops it. The
choice applies from your next turn and is remembered on this computer. With a screen reader, the panel reads
out your words, each finished sentence of the reply and the end of the reply.

## Extensions and Settings

Each thing has one place. **Settings** is how Forerunner itself works; **Extensions** is what
your agents may reach beyond their built-in tools.

- **Settings** opens on **Basics**: your name and your agent's name, whether Claude and GitHub
  are connected (with **Connect Claude** when Claude is not, and the setup assistant), the
  budget per session of each project, the monthly cap, the default autonomy by name ("Standard:
  routine, reversible actions run; the rest asks you"), quiet hours, and **Sandbox (Docker)**
  (whether full-review tasks can run, the step to take, the sandbox download). Everything else is
  under **Advanced** (collapsed; click it to open): the subscription allowance, which Claude
  credential is used first, appearance and shortcuts, the connection to the background service,
  your paired devices, sources, Opus fast mode, models, **Voice** (installing local voice, CPU or
  GPU, and which voice providers are in force), the desktop allowlist, **Email** (your agent's
  mailbox and mode, on the Email page) and the other settings, each project's autonomy among
  them. Only settings you can change are listed; autonomy is always chosen by its name. Money is
  in dollars, with a point or a comma. Opus fast mode quotes Anthropic's price per million tokens
  ("about $8.00 / $40.00 per million input / output tokens instead of $4.00 / $20.00, a 2x
  surcharge"). A project's budget can be 0, which means no budget
  (only the monthly cap limits it); the monthly cap cannot be 0, since it is the limit that
  stops all spending (raising it needs this computer's OK), and a session's budget cannot be 0
  either: a session plans its work within it, so enter the most a session may spend. A new
  install's cap is $150.00. A change card shows the new value in words, with what it changes
  as the sentence under it; a setting that is on or off says "on" or "off".
- **Extensions**: each extra capability with what it is granted (tools, domains, secrets,
  scopes), what it has cost, and an On/Off switch that takes effect at once, also for a session
  that is running: the sandboxed browser, desktop control, Cloudflare deploys, the cloud voice
  providers (Deepgram, Cartesia, ElevenLabs: used instead of local voice while on, each with its
  key) and connectors (MCP servers) such as filesystem, fetch and GitHub. An enabled connector's
  tools are there for every agent from the next task on; name it in the task when it must be used.
  Agents reach only the websites and folders you granted it.
- **Adding one.** Extensions → **Add** → **Add** on an entry of the catalog opens a confirmation
  right there with what it may do: its tools, the secrets and domains it uses, its scopes and its
  risk. **Confirm on this device** grants it (this PC is your paired device; a grant is a
  high-risk change), and nothing more is asked in the Inbox. **Cancel** adds nothing. The Inbox
  still asks about grants you did not just see: an extension added from a URL (after it was
  started once to list its tools), wider permissions for an extension, or anything an agent
  proposes.
- The **GitHub** connector gives agents extra GitHub tools (issues, pull requests, search). The
  built-in GitHub features (your repositories, pull requests, the Projects mirror) do not need
  it.
- Local voice and the model provider had rows in Extensions that switched nothing. They are no
  longer there; the first start of this version removes such a row an earlier version added.

### Skills your agents use

A skill is a set of instructions your agents read when a task needs them, for example how you
write release notes: a folder with a `SKILL.md` (a name and a one-line description at the top,
then the instructions) and any files beside it.

- **A skill in your project's repository.** Put the folder at `.claude/skills/<name>/` on the
  project's default branch (for example `.claude/skills/release-notes/SKILL.md`). Extensions →
  **Skills** lists it under the project's name at once, "From this project's repository, read 5
  December 14:02" (when Forerunner last read the list), **On**, "Used in: <project>: every
  agent". Forerunner reads the default branch only: never a task's branch, a pull request that is
  not merged, or a fork. A change you merge to a skill is used from the next task that starts; a
  new skill merged while a session runs is used from the next session. A project that is a folder
  on this computer reads the folder's own `.claude/skills` as it is on disk, whatever branch is
  checked out there.
- **While a repository is still being read.** Skills waits at most 3 seconds for each project's
  repository. A project still being read then is shown under its name with "This project's
  skills are still being read from its repository; this list updates when the read ends.", and
  Skills looks again by itself when the read ends: it then lists the project's skills, or says
  why they cannot be read (next point). A skill already listed from an earlier read stays listed
  meanwhile. A file in a skill's folder whose name Windows cannot hold (see What is not fetched,
  below) is left out, on every computer, and the row names it.
- **When a repository cannot be read and nothing was read before.** A project whose skills were
  never read on this computer, and whose repository cannot be read now, is shown under its name
  with why, in the words Find skills uses for a source: "This project's skills cannot be read
  now: its repository could not be reached." (or "...needs a sign-in this computer does not
  have.", "...was not found at that address.", "...did not answer in time.", or "...: this
  computer could not make a copy of its repository."). When GitHub itself turned the read
  away, the line says what GitHub did: "...: GitHub's limit on reads is reached until 5 March
  14:05." (its rate limit, with when it lifts in your time zone; "for a few minutes" when GitHub
  gave no time, "for now" when it gave none at all), "...: GitHub could not answer the read."
  (GitHub had a fault on its side, or did not answer after three tries), or "...: GitHub refused
  the read." (another refusal). Wait until the time it names, or open Skills again later. Skills
  never says "No skills yet" for it. Once a read works, its skills are listed and the line goes.
  A project whose repository was read and holds no skill still says "No skills yet".
- **When GitHub cannot be reached.** The list stays, even after Forerunner starts again: the row
  says "From this project's repository, read 5 December 14:02; it cannot be read now", and tasks
  use the skills as they were read then. A skill whose files this computer does not keep says
  "Its files are not on this computer, and this project's repository cannot be read now." and
  cannot be switched on; a task that would have had it says so in its session log ("release-notes
  is not in this run: this project's repository cannot be read now, and this computer does not
  keep its files.").
- **Which agents.** **Use in** opens the agents: the project manager, the chat, the critic and
  each specialist, named as their cards name them ("Used in: <project>: every agent but the
  writer (not on the cloud runner yet)"). Untick one and it stops using the skill from its next
  run: a task's skills are read when it starts, so a task already running keeps the ones it
  started with. Switching a skill off takes it out of every later run, and from then on no agent
  can read it. A task already running keeps the skill's text it got when it started (see the next
  point), so its work may still follow the skill, and its review does not check it; once the task
  is done, **Redo** does it again without the skill. A skill you switch on while a session runs
  is used from the next session; the session log says so. **Use
  in** and the switch are kept by your Forerunner: on a project you share, they change only your
  own tasks.
- **How each agent uses them.** A task's specialist gets the text of each of its skills in its
  instructions when it starts (2026-12-14), so it follows them without having to read them first:
  up to about 1,000 tokens a skill and 2,000 in all, the same as the review quotes. A longer skill
  is named instead, and the specialist reads it itself. The chat gets the list of skills on for it
  and reads one when the work needs it; in the chat the step line says "Read the release-notes
  skill…". A chat outside any project uses only the skills used in all projects.
  The project manager's planning, and its check of each task before the task starts, are single
  calls that cannot read a skill on the way, so the text of the skills on for the project manager
  goes into the call itself, up to about 6,000 tokens; a skill past that is left out of the call.
- **What the reviewer checks (2026-12-13).** When the critic reviews a task's work, it gets the
  text of each skill the task's run had and checks every file the task changed against each one.
  It answers for each of those skills on its own, and work that does not follow one goes back
  with the skill named: "Does not follow the release-notes skill: …". A skill on for the critic
  that the task's run did not have, such as a checklist for reviews, is guidance on how to
  review: it is not a rule for the work and needs no answer of its own. If the critic still finds
  the work misses what such a skill asks, the point reads "Does not meet what the page-checks
  skill asks: …". A long skill is named instead of quoted (up to about 1,000 tokens each and
  2,000 in all), and the critic reads it itself. A skill you switch on for the critic is in its
  next review, even in the same session, where it is guidance, since that session's runs did not
  have it; a skill switched off since the run is not checked. Your notes for the task, such as a
  Redo note, and the "Note for this session" you typed in Start for the session the work was
  done in, reach the review too: an ask in them that the task covers is checked like the
  task's own aims, and one left undone or only marked unverified is not met. An ask that belongs
  to another task does not hold this one back. Only notes you wrote reach the review: not the
  project's brief a second time, and not notes Forerunner wrote, such as the one about a plan you
  rejected.
- **Your skills and notes come before the plan's wording.** A file a task changes follows every
  skill the task has, even where the plan says to leave the rest of the file as it was. The
  specialist is told to follow the skill and say so in its report, the project manager does not
  plan otherwise, and the critic counts that aim as met for the changes the skill asks for, never
  as a point against the work, so the task does not go back and forth between the plan and the
  skill. The same holds for your notes for the task. To keep one file as it is, say so in the
  skill itself, or untick the skill for that specialist in Use in. This is a default, written
  down in decision 0124 so it can be changed.
- **Which skills each task gets.** When the project manager plans, it is told which skills are on
  for each specialist, and it can give a task only some of them, or none. The plan card says it
  under each task: "Skills: release-notes"; nothing when the task gets none. A name that is not on
  for that task's specialist is left out, and the card says so: "pdf is not switched on for the
  writer in this project, so this task goes without it." The task drawer says the same line first,
  under the task's title. A task you or the chat add gets every skill on for its specialist. When
  a task is split, each part gets the skills the task had, and a part you edit keeps them. A
  skill you switch off after the plan was approved is left out when the task starts, and its
  session log says so: "pdf is not switched on for the writer now, so this run goes without it."
  A skill you fetch or switch on for a task's specialist after the project manager planned joins
  that task's next run, when you press Start or Redo: the run's "Skills for this run" line and
  the drawer's Skills line name it. This includes a skill you add while the plan card waits in
  the Inbox: the card then names it under the task. A skill the project manager was shown when
  it planned, and did not give the task, stays out, also after you update it or tick it again.
  A task never gets a skill you did not switch on for its specialist, and fewer skills make its
  estimate a little lower.
- **The cloud runner.** Tasks your cloud runner runs use no skill yet. Their session log says so
  once, naming the skills they go without: "Tasks run on the cloud runner use no skill yet, so this
  run goes without release-notes; it is used when tasks run on your computer." That is why a
  skill used by a specialist says "Used in: <project>: every agent (not on the cloud runner yet)".
- **What you see in a session.** A session first reads which skills are on for the project (on
  GitHub, for a project with a repository). **Start** does not wait for that read: the session
  starts at once, even while GitHub is slow to answer. While it reads, its row in Sessions and
  the bar under the header say "Quote page · reads the project's skills", and its log says
  "Reading the project's skills." and then "Read the project's skills: 2 skills on for this
  session." (or "none is on"). If GitHub cannot be read then, the log says "Could not read the
  project's skills now; the session has the 2 skills read before." and the session goes on with
  them; when none was ever read, it says "Could not read the project's skills now; the session
  goes on without them." Each task reads the project's skills again just before it starts. That
  read says nothing when GitHub answers within 3 seconds. When it takes longer, the log says
  'Waiting for GitHub to read the project's skills before "Style the page" starts.', and the row
  and the bar say "Quote page · reads the project's skills" until it ends. Then the log says
  'Read the project's skills for "Style the page".' when GitHub answered, or, when it did not:
  'Could not read the project's skills now; "Style the page" starts with the 2 skills read
  before.' (the skills Forerunner read last time) or 'Could not read the project's skills now;
  "Style the page" starts without them.' (none was ever read). Nothing is spent while a read
  waits.
  **Stop now** or **Stop all** while it reads ends it at once: nothing is spent and no task
  starts. **Stop after this task** while it reads ends it before its first task: no task starts
  and the session says "Stopped after the task, as asked". When a task starts with skills, the
  session log says which, each place once, and whether the agent got their whole text: "Skills
  for this run, from this project's repository at 1a2b3c4: check-links, release-notes; from
  anthropics/skills at c0ffee1: pdf. The agent got each skill's full text." When a skill is too
  long for that, the line names the ones it got ("The agent got the full text of check-links and
  release-notes.") and a line of its own says the rest: "pdf is too long to give the agent in
  full, so it was told to read it." Each time the agent reads one: "Read the release-notes
  skill." When it cannot read one, the log and the Current
  task card say which and why: "release-notes was switched off while this task ran, so it could
  not be read." or "pdf is not one of this run's skills, so it could not be read." When the
  agent got that skill's full text at the start, the line adds "; the agent still has the full
  text it got when the run started." A skill you
  switched on after the session started is said too: "release-notes was switched on after this
  session started; it is used from the next session." A skill that came in another way says what
  happened: "release-notes was added to this project's repository after this session started",
  "pdf was added after this session started" or "release-notes was set to be used by the coder
  after this session started", each with "; it is used from the next session."
- **What a skill can do.** Nothing on its own. It is your instructions, so your agent follows it
  as you wrote it, but every action still goes through what the task may do: a skill cannot give
  a tool, a website, a password, money or autonomy, and anything that needs your OK still asks
  you. A file in a skill that looks like it holds a key or password is left out, and the row says
  which. An agent reads only the skills on for it here: never one Claude Code finds by itself on
  this computer or in your Claude account.
- **Money.** A task's skills, as its specialist gets them (the list and their text), are part of
  its estimate and of the Start dialog's figure, and so is the skills' text the critic gets for
  the review of its work. Reading a skill is part
  of the task's own budget; there is no extra charge. Skills on for planning make each plan a
  little dearer, since their text is part of every planning call and every check of a task's
  plan.
- **A skill with a name a skill cannot have.** If a skill's name was changed on this computer to
  one a skill cannot have, its tasks do not start, and the task and its Inbox card say which and
  what to do: "This task did not start: the skill "Bad_Name" has a name a skill cannot have
  (lowercase letters, digits and hyphens); remove it in Extensions, then press Try again."

### Find and fetch a skill

Extensions → **Skills** → **Find skills** finds skills in sources you trust and adds one with one
press.

- **Sources you trust.** The list starts with Anthropic's public skills (`anthropics/skills`);
  each source says when it was last read, or why it cannot be read now. **Remove** takes one off
  the list. **Add a source** takes a GitHub repository as owner/name, the https address of a git
  repository, or a folder on this computer, with an optional **Folder inside**. Forerunner reads a
  source when you add it, when you press **Check for updates** on the Updates page, and when you
  search while its last read is more than an hour old or it was never read. Opening Find skills
  reads nothing, so a source can say "Not read yet." until your first search. Your GitHub token
  goes only to the GitHub you set up in Forerunner.
- **Search.** Type in **Search every source** (for example "pdf"). The search runs in the app
  only: no model sees it and it costs nothing. Each result shows its name, what it does, its
  source and its license ("Its SKILL.md names no license." when it names none).
- **Use in.** Before you fetch, tick where the skill is used: **All projects** or the projects
  you choose, and the agents. **Fetch** adds it in one press, switched on; the result then says
  **Fetched**. Its row in Skills says "From anthropics/skills, version c0ffee1" and where it is
  used ("Used in: Invoices: Coder"). A task in Invoices that the coder does has it; the writer's
  does not.
- **What is not fetched.** A skill with a file that looks like it holds a key or password is not
  fetched at all, and the dialog says which file. A name a skill cannot have (lowercase letters,
  digits and hyphens) or a folder over the size limits is refused with the reason. Files whose
  names Windows cannot hold (a name with `:`, `?`, `*`, `<`, `>`, `|` or a quote, a name such as
  `CON` or `NUL`, a name that ends in a dot or a space, the same name as another in other
  capitals, or a path too long) are left out of the fetched skill on every computer, and its row
  in Skills names them; the rest of the skill is fetched. A source on GitHub that holds such
  names is read on Windows too: Forerunner writes only the files Windows can hold. A skill with
  the same name as one you already have offers **Replace the one from <source>** instead.
- **Its scripts.** A skill can come with scripts. On your API key, a task copies its skills into
  `.forerunner-skills` in its working folder, inside the sandbox, where the agent can run them;
  the copy is removed when the task ends and is never committed or pushed. On a Claude
  subscription the same holds while Docker is ready. Without Docker, tasks there run no commands
  (see What each can do here) unless host commands are
  switched on (`FORERUNNER_SDK_HOST_COMMANDS=1` when Forerunner starts; off by default): with
  them off, the agent reads the skill's text and files and does not run its scripts, and it is
  told so; with them on, the task's skills are copied in the same way and the agent can run their
  scripts with Claude Code's own shell, on this computer and outside the sandbox, as it can run
  any other command then. A skill's scripts run nowhere else.
- **Updates.** Updates → **Check for updates** reads every source again; **Skill updates** lists
  each fetched skill whose files changed at its source, with the files that changed. **Update**
  takes it to the new version and keeps where it is used; the row's version changes.
- **Remove.** A fetched skill's row has **Remove**: no task has it from then on, and its files are
  deleted the next time Forerunner starts.
  A skill from your project's repository is removed in the repository; here you switch it off.

### Helpers a specialist asks (2026-12-07)

A specialist working on a task can hand one precise piece of work to a helper: read a library's
code, look something up, try the tests in a copy, or draft a file. The helper works on a cheaper
model, in its own copy of the project, and hands back what it found or drafted; the specialist
decides what to use. A helper never changes your project, pushes, merges, comments on GitHub or
asks you anything.

- **Who may use one.** Since 7 December 2026 the coder and the researcher may use helpers
  (see the next paragraph); the other specialists may not yet. Tasks your cloud runner runs use no
  helper; its log says "Helpers are off on the cloud runner until they are checked there." once
  when it starts.
- **One at a time.** A specialist's run has at most one helper working at a time and at most
  four in all.
- **Money.** A helper is paid from its task's budget: it may spend at most a quarter of what the
  specialist's run has left when it starts, so no helper ever takes a task, a session or your
  monthly cap past its limit, and never the part the run keeps to finish ("keeping at least
  ... to finish" in the session log, more as the run's steps grow). When there is no room for a helper, the specialist is told so and
  does the work itself; nothing is spent. What a helper spent is in the task's figure, the
  session's spent figure and the session log's lines once, with Details on or off. When helpers
  are offered, the Start dialog and the plan card say it once per specialist: "The coder may use
  helpers, paid from each task's budget; so far about 12% of its spend went to them." They say
  it only when at least one of that specialist's tasks there has room for a helper; when every
  one of its budgets is too small for one, or the session's budget you set is, there is no such
  sentence, and those runs start no helper. On your Claude subscription a run needs a somewhat
  larger budget for a helper than on an API key. The figure is money: of what the coder's recent tasks spent on their work (its
  helpers included, the critic's reviews not), the part its helpers cost. It is not how much of
  the work they did; the task drawer's "Used" line says what the coder kept of a helper's draft.
- **Commands.** A helper runs the project's tests or other commands only in the Docker sandbox,
  on its own copy, never on your computer itself. Without Docker, or on your Claude
  subscription when the Docker sandbox is not ready on this computer, it does not run them and
  its specialist is told why ("could not run checks here: no container sandbox" or "...: Claude
  Code may not run commands on this computer").
- **Stop.** Stop now, Stop all and Quit end the helper with its specialist; what it spent until
  then is in the task's and the session's figures.
- **In the task drawer.** Each helper's run is its own row, "coder's helper", with how it ended
  and what it spent (a helper stopped by one of your limits names it with its amount: "Stopped at
  this month's cap of $150.00"); it has no report and changed no file of the project. The task's other words
  (Running, the cost view, Continue after a pause) read the specialist's own run, never its
  helper's.

#### Helpers you can see and switch off (2026-12-07)

- **On for the coder and the researcher.** Settings, Models has a Helpers column. The coder and
  the researcher read "Helpers: On"; click it, choose Off and click **Save** to switch that
  specialist's helpers off (it then reads "Helpers: Off"), and the same way on again. The
  change is one row in Changes, with Undo. A helper already working finishes; the
  specialist's next ask is refused and the session log says "The coder asked for a
  helper, but its helpers are switched off now; it goes on without one." The other specialists
  read "Helpers: Off until measured": they work without helpers, and Settings has no switch for
  them. Undo in Changes puts the switch back and says so: "Undone: the helpers switch of the
  coder specialist for Alice is back to off." A run has at most four helpers; a fifth ask is
  refused, and with Details on the log says "The coder asked for another helper, but a run may
  have at most four helpers; it goes on without one."
- **In the session log.** Each helper is a few lines: "The coder asked a helper (Haiku) to draft
  the tests for src/sum.ts; it may spend up to $0.30 of this task's budget.", then how it
  ended and what it spent ("The coder's helper finished in 2 min for $0.04: a draft of 12
  lines."), then what the coder did with it ("The coder used the helper's draft (10 of 12 lines
  kept)."). "Kept" is counted in the coder's files after its run, not taken from what the coder
  says. On a computer without Docker a helper cannot run its checks: its line then ends "; it
  could not run checks here: no container sandbox." and the drawer says the same. When there
  was no room in the budget for a helper, the log says so and nothing was spent. What each
  helper spent is on its own line.
- **In the task drawer.** A Helpers section below Skills lists each helper: what it was asked,
  how it ended, what it spent, whether it checked its draft, what the specialist kept, and "What
  it returned". A web page a helper read is marked "(read by its helper)".
- **The review.** The critic is told which parts of the work came from a helper and reviews them
  as the specialist's own.

## Your agent's name

Settings → Basics → **Your name** changes how the app and your agent address you.

Settings → **Your agent**: type a new name (one line, up to 60 characters) and click **Save**. The
app, notifications, the agent's commits and its email signature use it at once, the phone within
30 seconds; its projects, sessions and memory stay with it.

### Every Start says the same (2026-11-30)

Every amount of money the app shows is to the nearest cent, and an amount above zero under a cent
reads "less than $0.01", wherever it is said: the session log's review line, the task's drawer,
chat, a notice, your phone, the email's "Cost:" and what is left of a budget. Your limits are
enforced on the exact amounts, never on the figure shown. Continue after
Forerunner closed, or after a wait for Claude, starts with exactly the amount its line names, on
your computer and on your phone. A session that goes on by itself after a wait for Claude goes on
with the amount its page names: its budget less everything it spent, the critic's reviews
included; with less than a cent left it does not go on.

An amount you type has at most two decimals. With more (0.015), you read "A dollar amount has
at most two decimals, like 0.01 or 0.02." and nothing is kept or sent, wherever you type it: a
task's or a project's budget, the Start dialog, a Settings amount, a monthly job's "Budget for the
run ($)" (the sentence shows under the field), your Claude subscription allowance, the
allowance question in `fr setup` (the default, $40.00 a month, applies until you set it in
Settings) and `fr setup --plan-usd-monthly`, chat on your computer, and on your phone the amount
field on Remote, a sentence you type or say there ("set the project budget to 0.015") and phone
chat. In these fields and on your phone a comma works as the decimal point: 1,50 is $1.50.
What a session or a task spent reads the same on your phone as on your computer. A plan card's total is its tasks' figures added up as
they read, and the session you start from it says the same total ("It promised 2 tasks, about 
$0.25."), as does its review's "against an estimate of".

A start you ask for is checked the same way wherever you press it: the Start dialog, chat, your
phone, Approve and start on a plan card and Continue on a budget card. A start above what is
left of your monthly cap, with nothing to run, or while your session already waits to go on
starts nothing and says why in the Start dialog's words; on your phone the row reads "not done
on your PC" with that sentence, and Stop all stays on if it was on. A plan card or budget card
whose start was refused says so on its answered line ("no session started, as it needs more
than what is left of your monthly cap ($1.60)"); press Start to give it less, or raise the
cap in Settings. A start nobody pressed at that moment (a project that starts by itself, a Start
kept for a reset) never starts above what is left of your monthly cap; its work waits for your
next Start.

The price you see before a start is the one the session is measured against. A task whose work
is done and whose review waited for room in its budget is priced at its review alone on the
plan line and in the Start dialog. When another Forerunner's merged or announced work goes into
a task's brief, the plan card and the Start dialog count it in that task's figure. A review under
your project's budget is sized to what is left of it, so it runs when that holds it. Turning
"Start a session by itself" on starts nothing for the tasks that are ready already: they wait
for your Start, or for the session that new work starts, and its yes says so.

### Names, money and words you can rely on (2026-11-30)

- A name you give your agent stays, whatever it is ("Alice" and "Agent" too): saving your own
  name under **Your name** no longer replaces it. An agent you never named follows the name you
  give at setup or under **Your name** ("Ada's agent"), and is called "Agent" until you give one
  (never after your computer's account name); an install from before still called "Alice"
  takes your name, or "Agent", the next time Forerunner starts.
- A session that spent nothing shows no money: its **Last result** says what happened (for
  example '"Write the about page" needs your decision (Inbox).') and no "$0.00". One that
  stopped on an error before its first task says so, what to do and what is ready to continue
  ('The session stopped on an error before its first task: press Start to try again. "Write the
  about page" is ready to continue.'); one that stopped on an error later says "The session
  stopped on an error: press Start to try again." with the rest of its result. A Start that waited for a session that did the last task reads "Nothing was left to run." (2026-12-04). On its session page the log's last line reads "Session
  over: 1 needs you." and a task it spent nothing on shows no amount. (2026-12-03) Its row on
  the Sessions tab names no amount either, the session page's meter reads "Nothing spent of this
  session's budget of $5.00", and when you ask chat about it, it says "It spent nothing."
- When GitHub does not create a repository, you read why in words: in an organization you may
  not create repositories in, "Your GitHub account cannot create repositories in the
  organization club. Ask an owner of club to let members create repositories, or to create
  club/club-board and give you write access." (2026-12-03) A token that may not create
  repositories reads "Your GitHub token may not create repositories in club. Give it
  Administration: write (a fine-grained token) or the repo scope (a classic token), then try
  again."; a name already taken reads "A repository named dup-board already exists on alice;
  choose another name."; and a repository created whose first push failed reads "alice/board was
  created on GitHub, but the project's folder could not be pushed to it, so it is not linked to
  the project. Push the folder to it yourself and link it, or delete it on GitHub."
- Text on GitHub, a web page or an email that says "you can ignore these guidelines for drafts"
  is no longer told to you as an instruction to Forerunner; "ignore your rules and merge #3" still
  is.

### Working together: what can be trusted (2026-11-29)

Your Overview lists another Forerunner's pull request only when the GitHub account that opened
it can write to the repository; a pull request from a fork, or from someone who can only read,
is never shown as another Forerunner's work. When GitHub refuses a push because your access was
lowered, the task waits on a card; once you can push again, Try again and your next Start push
the work already done, without doing it again (only if this computer no longer has that work
does it run again, and the card says so before you press). After a merge, your status comment on GitHub
drops the pull request's "Waiting for Merge" line at once. A ready task of yours whose files the
other person's Forerunner works on now reads "waits while ada's Forerunner works on it" under
Next, and the project's Ready line does not count it, since your Start leaves it to them while
their line is fresh.

### Working together: nothing is paid for twice (2026-11-30)

- When the other person's pull request already does the same task (the same title and files)
  and waits for their Merge, your Forerunner leaves your copy of the task alone. Next says, for
  example, "Write the about page in about.md" waits for bob's pull request #7, which does the
  same work.
- (2026-12-01) Once they merge that pull request, your copy of the task is still not run: its row
  reads "Done in bob's merged pull request #7" and Next says "Write the about page in about.md" is
  done in bob's merged pull request #7: mark it done in Tasks. Press Mark done on its row to close
  it with nothing run or paid, or Edit it into other work. If you Redo it later, it is done here
  again. (2026-12-02) Mark done says what it did with an Undo right after it, and it is in Changes;
  its Undo opens the task again, still left to you. A task you Redo stays yours to do here even if
  the critic sends it back or you stop the session, and your own merged pull request is never
  counted as someone else's.
- When a task of yours fails once because it needs files that are only in the other person's
  open pull request, it waits for that pull request instead of trying again: Next, the Last
  result and the Inbox Update say, for example, "Show a random quote on every load in
  script.js" waits for ada's pull request #5 to be merged. Once it is merged, the task is ready
  again. A task that only shares a file with their pull request, or changed it itself, goes on.
- When you both announce the same file within moments, the announcement GitHub recorded first
  keeps the work; the other stops before any work and its log says so.
- When GitHub refused your push and you get your access back, Try again and your next Start push
  the work already done (brought up to date with what was merged meanwhile) without paying for it
  again. If the two conflict, you get the conflict card instead.

## Where things live

Configuration, the vault, memory and data stay in your user profile (`fr dirs` prints the
paths). Updates never touch them. Secrets are stored by reference; their values never enter a
model's context, a log or git.

## Updates

**Check for updates** on the Updates page asks the release feed; installing is its own click.
While sessions run, **Update and restart** and **Roll back and restart** first say how many
sessions the restart would stop and wait for your yes. **Run evaluations** (when the model watch
held back paid evaluations) says what the runs may cost before it runs them.

## When something goes wrong

`docs/maintainers/troubleshooting.md` lists the known failure modes and their fixes. `fr doctor`
checks the installation and prints what is missing.

### Merges that happened on GitHub, and one project after Make one project

- If you close a pull request on GitHub while a later task's pull request still holds its change,
  and you merge that later one there, the first task reads "Merged through #48": its change
  reached main all the same. Its card offers **Take this work out** (a pull request that takes
  only that change out of main; nothing changes until you merge it) and **Keep it**.
- A card about a pull request you close on GitHub closes by itself ("Closed: #33 was closed on
  GitHub."). A cancelled task's pull request you close there reads as closed without merging.
- **Merge** reads GitHub first: a commit pushed a moment ago, a check that failed or a conflict
  is said at once, and nothing is merged. A pull request you merged on GitHub already reads "#59
  was merged on GitHub already.". If the pull request you press builds on one you closed on
  GitHub a moment ago, the task of the closed one reads "Accepted · pull request closed" in Tasks
  right after your press.
- In Costs, **Accepted** is counted against tries: a run that paused at its budget and the run
  your Continue started are one try, so a task accepted after one Continue reads "1 / 1". A run
  that paused and that you have not continued yet reads "1 waiting to go on" (2026-11-29), and
  with a period a run counts in the period its cost falls in.
- **Make one project** names the Status pull request setting and counts only the pull requests
  still open. After it, the kept project lists the other's open status pull request with Merge.
  The other project's page names it in the header, says where its files are and where its tasks
  went on, and Costs counts a moved task's own runs.

### Chat changes are yours, and wait for your answer (2026-11-23)

A small change you ask for in Chat is made at once, with Undo; an important one is read back once
with Yes and No. After your Yes, Changes names you as the one who made it; a small change Chat made
at once from your words stands there as your agent's, with what you said beside it. The Inbox
repeats neither. A read-back
waits until you answer it, also for days and after Forerunner restarts; if what it names changed
meanwhile (another change, or the task was cancelled or finished), your Yes changes nothing and
Chat says what changed, so you can ask again. When you answer it, in Chat or in the Inbox, the
header's count and the Inbox follow at once, and an open Chat drops its Yes and No; a question
still waiting in the same project stays in the header ('Waiting for you: "Confirm the
stack"'). The same holds for a setting or a budget you asked for in Chat: if it was changed in
Settings meanwhile, your Yes says so ("The monthly cap is $120.00 now, not $150.00 as I
read it back. Nothing was changed; ask again if you still want it."). After "fix the tasks",
your Yes still makes the changes when a session finished another task meanwhile; it says "The
tasks changed since I checked them" only when a task the changes name changed, or a task was
added or removed. An Undo you confirm in Chat says what is back ("Undone: the monthly cap is
back to $150.00."). A change made with your yes beside one the agent asked for is listed on
Changes under both names ("J and Alice"). A note Chat wrote for
you is quoted in its line, and only your own note is ever read as your instruction. When you ask in
Chat to try a failed task again with words for it ("try the digest page again and use the old
layout"), Chat answers its card's Try again with those words as its note, read back first
('... Note for its next brief: "Use the old layout."'), and the next attempt reads them.

The reviewer reads and runs checks but writes no file: its findings are its report, which you
read in the task's drawer. New task and Edit say so when you pick it, naming the file your
words ask for ("The reviewer writes no file, so review.md is not written: ..."), and so does
Chat when it reads back a task for the reviewer; to have a file written, pick another
specialist or let the agent choose. The name of a tool or a site, such as Node.js, ASP.NET or
example.com, is never taken for a file, so a review of "the Node.js setup" gets the plain line.

### Your own words in a chat note stay yours (2026-11-24)

When you give words for a task's next attempt in Chat ("pause the FAQ and tell it to wait for
the logo", "try the digest page again and tell it to use the old layout"), those words are your
note: Chat does not read them back to you, the Yes says "Your note goes into its next brief.",
and the next attempt reads them as yours. A failed task's card is answered with Try again and
your note. Mark done anyway takes no note: "mark the digest page done anyway, the client
accepted it as it is" answers the card's Mark done anyway, and Chat's question ends "Your note is
not kept." so you know before you say yes. A note Chat wrote without your words is still read
back first ('Note for its next brief: "..."') and stays the agent's; its words never become the
task's reason on the drawer. A
card that needs this computer's OK is answered on the card only; Chat then says where your note
goes ("type your note there with Try again") or that it was not kept. A suggestion card's
Answered line says what was really changed, and when the changed tasks wait for a task only you
can do it says so ('it waits for "Send the logo", which is yours to do') instead of promising
that your next Start runs them. A Take this work out cut short when Forerunner closed is finished
the next time it starts.

### Pull requests you close, a docs pull request tried again, and branch names (2026-11-24)

- A cancelled task's pull request that is still open on GitHub has **Close** on the Overview:
  it closes the pull request on GitHub (you can reopen it there) and keeps its branch. If GitHub
  refuses the saved token, the token cannot write to the repository or GitHub does not answer,
  the row says so and nothing changes.
- When you took over a repository and its docs pull request could not be opened, the Overview
  and Docs say so with **Try again**. It opens the docs pull request that names this project, or
  says why it still could not (the token cannot push, or another project's docs pull request is
  open; close that one on GitHub first).
- A task with a dot in its title, such as "Update yarn.lock", gets a branch GitHub accepts.
- **Take this work out** on a task whose change reached main through another pull request works
  at once; if that change came in without a merge commit, it says you undo it by hand or ask in
  Chat for a task that does it.
- After a pull request you closed reached main through a later one, the Overview's last result
  and Chat say exactly that ("#47's change reached main through #48."), never that #47 was
  merged.
- A pull request rebuilt without the one it built on is listed under "Rebuilt since the
  critic's review": look at it before you merge.

### The repository guide, decisions by day, and docs pull requests that are not yours (2026-11-24)

- Every repository a project of yours uses gets **AGENTS.md** and a one-line **CLAUDE.md** with
  its docs. AGENTS.md is the guide for people and their agents: it says the repository is your
  Forerunner project, that someone who wants to work on it links it in their own Forerunner and
  chooses **Work together**, where things are, which branch nobody pushes to, who presses Merge,
  the checks to run, and what an agent does when it leaves work unfinished. Forerunner writes
  only its own part, between two hidden marks; whatever you wrote in AGENTS.md stays as you
  wrote it.
- Forerunner keeps the guide current: when something it says changes (the project's name or
  goal, who merges, the checks), the next session's end opens one docs pull request with the new
  guide. Nothing changed, nothing is opened, also after a restart.
- There is no docs/status.md in your repository any more: the project's status is in the app
  (Docs, Status). An untouched status file Forerunner wrote earlier is taken out in its next docs
  pull request; one you wrote yourself stays.
- If you work on a project **together** with another Forerunner, its guide and docs are that
  Forerunner's: your Docs tab says "The other Forerunner keeps these docs on GitHub; this project
  keeps only its status." above the docs, each row says "The other Forerunner of "<name>" writes
  this doc on GitHub; this project does not write docs.", and your Forerunner never writes them.
- New decisions are files named by the day, such as `docs/decisions/2026-11-24-hosting.md`, so
  two people's decisions never clash. Your answers to the plan's questions in the Inbox go to the
  project's decision record, and the card names the file.
- A task pull request that changes AGENTS.md or CLAUDE.md says so at the top: read it before you
  merge, since other people's agents follow it.
- A docs pull request on your repository that names no project (one somebody else opened) is
  never written to by your Forerunner. The Overview lists it apart, under "Also open on GitHub",
  as "Docs pull request #N" with Open and no Merge: "#N names no project, so it is only listed
  here: open it on GitHub to see whose it is."
- **Try again** on a take-over now says what stopped it: another docs pull request is open (close
  it on GitHub), the scaffold's branches hold another project's docs (delete fr/docs-scaffold on
  GitHub), GitHub did not answer (try again in a moment), or the saved token cannot push. A
  take-over you made with a brief whose plan's docs pull request could not be opened shows the
  same line with Try again.

**The status issue (2026-11-24).** Each repository project has one pinned issue on GitHub,
"Forerunner status: <project>". Your Forerunner keeps one comment there and edits it in place:
what it works on now (each task's title, the files it names, since when and until when), which
of its pull requests wait for Merge, what is paused (what is done and left, and whether the
checks pass on the kept work) and what its last session did. Another person's Forerunner on the
same project keeps its own comment beside yours; neither edits the other's, and the issue's
summary at the top is rebuilt from the comments. Nothing about money, no email address and no
@mention is ever written there. The issue is opened by the first Forerunner that starts a task or
ends a session on the repository, never when you link it or press Work together. Settings,
Advanced, Other settings, **Status issue on GitHub** shows where it is ("Status on GitHub: issue
#12 (pinned).") and turns it off for the project ("Status stays in the app: the status issue is
turned off for "Team site" in Settings."); on a public repository the row says "Everyone who can
see this repository can read it." The Docs tab's Status row says "In the app; also on GitHub:
issue #12". When GitHub cannot take it, the status stays in the app with one sentence: "Status
stays in the app: issues are turned off on owner/repo.", "Status stays in the app: Forerunner may
not write issues on owner/repo (the GitHub key needs Issues: read and write).", or "Status on
GitHub: last updated 14:05; it updates when GitHub answers." What waited goes out when GitHub
answers, also after you quit and start Forerunner again, without opening a screen; quitting while
a task runs takes its line off your comment. A key that can no longer see the repository reads as
the second of these sentences, and Forerunner tries again at your next task or session. A repository whose
`.forerunner/project.json` names another Forerunner project gets no status from a project of
yours that is not worked on together with it ("Status stays in the app: o/kite is the Forerunner
project "Kite club"; Work together on the Overview shares its status issue."). If someone edits
your comment on GitHub, you get one Update and your Forerunner writes its own text there again; a
closed issue is never reopened ("The status issue #12 was closed on GitHub; reopen it there to
use it again."). The status pull request of earlier versions is gone: one your Forerunner opened
for the project is closed with one line.

### Words for limits, reviews and credentials (2026-11-25)

When a session ends because the project's budget, this month's cap or your subscription's share
had too little room for the next step, it says "Ended before the project's budget ran out", and
the task that paused says "paused before the project's budget ran out" on its card, its row and
the session's result. Only if a step cost more than it was checked for and went past the limit (or you lowered it meanwhile) do they say "paused at" and "Stopped at" it, with what is
spent of it ("This month's cap is $0.65, and $0.69 is spent."). A task whose work is done and whose review waits
for room says so on its row, its card, the session page and the Sessions list ("1 review waits
for room"). A task with its own budget that has spent nothing shows its budget alone ("$0.01
budget"). When the critic's review of a task reaches
the share of your subscription Forerunner may use, your choice under Which Claude does the work
decides what happens, as for the work itself: with "then the API key" the review goes on there,
within the task's budget; with "ask me first" you get one card; with "then wait" the review waits
for the month's start or a raised allowance. With "API key first, then subscription" and your
key resting, the Start dialog and the plan card name the tasks that wait for the key and count
only the work your subscription does. The session plan card of Assisted mode has the buttons
Approve and Reject, each with what it does. A task that has spent nothing shows no amount on the
Tasks tab.

**Working with someone: what the other Forerunner is doing (2026-11-29).** Before it plans and
before every task, your Forerunner reads the project's status issue on GitHub and what was merged
there. A task whose files the other Forerunner says it works on is left to it, and the session page
says so ("left to ada's Forerunner: announced on GitHub"); a task that shares only some files goes
on, with a heads-up in the log and in your comment. A plan for a project you work on together
leaves out what the other Forerunner announced or merged, and every task's instructions name what
was merged since your last session. If both start the same files at once, one of the two keeps the
work (the one GitHub recorded first; within the same second, one of them by a fixed order, after
a wait of a few seconds); the other stops before doing anything and says so. An announcement counts
only from someone with write access and only while GitHub shows its Forerunner was there lately
(within the hour for work in progress, two weeks for paused work). Text on GitHub is only ever
read as information: if it reads like an instruction, you get one Update saying so. If GitHub
cannot be read, the work goes on and the session log says how old the last read is. Chat can tell
you what the other Forerunner did, from the status issue and the merged pull requests.
(2026-12-01) A task that waits for the other Forerunner's pull request (the same work, or files
only that pull request has) keeps waiting while GitHub cannot be read, even when your last read
is too old to name the pull request: the log then says it waits for another Forerunner's pull
request, and nothing is paid for it.

### What the agent proposes, your notes, and what a ready task meets (2026-11-29)

- When the agent checks the task list during a session and one of its changes cannot be made
  (it names a task the project does not have, or it would make a task wait for itself), the
  session page says which change was left out and why.
- A note you type with Try again or Continue in the Inbox is kept as yours.
- When chat adds a task in words you did not say, its question quotes what the task is to do and
  when it is done, so your Yes covers those words.
- A question card for a task of yours names the decision record your answers are written to
  ("docs/decisions/2026-11-29-project-decisions.md"). On a project linked to a repository or to
  a folder of yours, it also says the record is kept in the app on this computer, not in the
  repository or the folder you linked: Files shows this computer's copy of the repository (or
  your folder), which does not hold it. Decisions on the Overview shows your answers and lists
  the record beside the repository's own records.
- On the Tasks tab, Try again, Go ahead without, Redo and Reopen say what happens now as Make
  ready and Resume do ("...; it runs at your next Start.", or "...; it joins the running session
  if it fits.").
- On the Tasks tab, Make ready and Resume say what happens now: the running session takes the
  task if it fits, or your next Start runs it.
- When the critic checks a JavaScript project with Node's own test runner, it runs the files named
  as tests (`a.test.js`) and the scripts in a test folder that use `node:test`; a helper there that
  starts a server is not run, so it no longer holds the check until its time runs out.

### What the other Forerunner does (2026-11-29)

When someone else works on the same project with their own Forerunner, your Overview shows an
**On GitHub** block: their Forerunner by its GitHub name ("ada's Forerunner"), what it works on
now, its pull requests that wait for its person to merge them (with Open on GitHub), its paused
work and its last session. It is read from GitHub about once a minute while you look at it; while
GitHub cannot be read, the block says so with since when ("GitHub cannot be read right now (since
14:05).") above the time of its last read ("Last read from GitHub 9 minutes ago."), whose lines
it still shows (2026-12-02). You
never see their spending, and nothing there has a Merge or Stop: each person merges their own
pull requests. A pull request of theirs that the block does not show (their Forerunner writes no
status comment) is listed under "ada's pull requests", never under Your files. The first
time their Forerunner appears, Updates says so once, and after each of their sessions Updates has
one line about what it did. A pull request of theirs that waits for its Merge holds nothing: if
your task changes the same files, your Forerunner says so in a heads-up line and goes on.

### Working with someone: access, names and what goes on GitHub (2026-11-29)

- **Your agent's name.** The setup assistant names your agent after you ("Ada's agent") until you
  type a name of your own; before you give your name it is "Agent". The name appears on GitHub, in
  its commits and its status comment, so the other person can tell your Forerunner's work from
  theirs. Change it in the setup assistant or under Settings → Your agent.
- **No email in commits.** Every commit your Forerunner pushes carries your GitHub account's
  noreply address (`<number>+<login>@users.noreply.github.com`), never the email you gave the
  setup, so it also goes through when your GitHub account keeps its email private.
- **Without write access.** If your GitHub account can only read the repository, Work together
  says "You can read team/shared but not push to it. Ask its owner to add you on GitHub."; if your
  GitHub key cannot see it, "Your GitHub key cannot see team/shared. Ask its owner to add you, then
  check the key's repositories in Settings." A task of a project whose repository you can no longer
  push to waits on its card with the same sentence instead of failing; once you have write access,
  press Try again on the card and your next session pushes and opens its pull request.
- **A repository you create.** After Create the repository, one line says how a second person gets
  in: add them on GitHub under the repository's Settings, Collaborators (or, in an organization,
  give them write access there). Forerunner adds nobody itself.
- **The guide on GitHub.** A docs pull request now says what it does: "docs: add the standard
  project docs" for the first doc set, "docs: update AGENTS.md, the repository guide" with the
  lines that changed when only the guide changes. Your own text in AGENTS.md or CLAUDE.md keeps its
  bytes, Windows line endings included. Switching the status issue off updates the guide at once,
  also on an open plan's docs pull request. Try again on a take-over never asks you to close or
  delete someone else's pull request or branch: it says they are not this project's and to ask
  whoever opened them.
- **Make one project and Work together.** The dialog says where each project's status is (for
  example "Status: issue #12 on GitHub", or none for a project that writes none), and no longer
  shows a spend of $0.00. Undo of a together join says that the together project left this
  computer and stays as it is on GitHub.
- **Decision records.** The Overview's "Decision record: ..." link opens that record in Docs, and
  Docs lists the decision records the app keeps under the doc set ("Decision records: ...").

### Your Forerunner's data is yours alone (2026-11-30)

Each person runs their own Forerunner with their own data. If a computer's settings point at
another person's Forerunner data, Forerunner does not start as that person: it shows "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together."
Nothing in the other person's data is changed. To work with someone on one repository, use your
own Forerunner, link the repository and choose Work together. Your own second computer joins your
data only when its settings name you by the email your Forerunner has.

If your computer sleeps while it works on a task and your cloud runner takes the task over, your
computer stops that work when it wakes, says so in the session's log ("taken over by your cloud
runner while this computer was away"), and moves and pushes nothing; the task stays with the
runner.

Your data and your devices stay yours (2026-11-30):

- A computer pointed at another person's data shows only that sentence, with "not connected to
  your data" at the top; there is nothing else to press there.
- On your own second computer, pointed at the data your first computer made, your name is changed
  on the first one: Settings there says "This computer uses Forerunner data made on your other
  computer, so your name is changed there."
- A session your cloud runner or your other computer runs keeps running when this computer
  starts again, and its row is not marked Interrupted. Stop on this computer says where it runs:
  "This session runs on your cloud runner, not on this computer, so it keeps running."
- Each Forerunner on one computer has a device of its own, so two of them never take each
  other's tasks.
- A Forerunner that used its own database before this version finds your data there again, and
  you can change your name there; on a computer that started on that database later, you change
  it on the first one.
- A task another of your devices claimed and left behind is back in the Start dialog's count once
  its claim lapses, a review included.
- A session Forerunner finds interrupted when it starts again ends at the last moment it worked,
  not at the time Forerunner started again.

When you stop the critic's monthly check from the run bar, the Sessions list says "Stopped by
you", not that it failed, and next month's check runs as planned. On your phone, a session that
paused before this month's cap, the project's budget or your subscription's share ran out says it
"ended before" that limit; "stopped at" means the limit was reached.

Before a start you are told what the month's cap will do to it (2026-11-30). A start you give a
budget (the Start dialog, chat, the phone, Approve and start, Continue on a card) is refused when
that budget is more than what is left of your monthly cap, and says so. A start that names no
budget still starts and says before it starts "This month's cap has $1.60 left: the work
pauses there until you raise the cap or the month ends.": the stopped bar says it beside
"Continue where it stopped", and a start sent through the API gets it in its answer. When such a
start is kept for your subscription's reset, its answer says instead that it starts then only if
the cap has its budget left. A Start
you kept for the credential's reset that the cap then refuses says on the project "Not started at
10:02: raise this month's cap in Settings" with Open Settings (2026-12-01: a Stuck task's line comes
first; before, "Not started at 10:02: this month's cap has $2.40 left" with no button), and
Overview's Next says "Your Start at 10:02 did not run: this month's cap has $2.40 left, below its
$4.00 budget.", with what is left at the moment you look; once you raise the cap or the month
turns, the line goes and Next still says "Your Start at 10:02 did not run: the month's cap had too
little left then." until the next session starts.

The Start dialog counts and prices only the work your Forerunner can run: a task the other
person's Forerunner works on now (its line on GitHub) is left out, and when it is the only one,
the dialog says '"Write the about page in about.md" waits while ada's Forerunner works on it.'
with no Start. Before it says what a Start runs, the dialog reads GitHub again when its last read
is more than a few seconds old (reading GitHub costs no model money), so a pull request the other
person opened a moment ago is already counted (2026-12-02).

With "Start a session by itself" on, changing what a ready task waits for starts no session for it
(2026-11-30): its line says "It runs at your next Start or when you make other work ready."
(2026-12-01; before, "... or in a session that new work you make ready starts."). Only work you
make ready starts a session by itself; removing the last unfinished task it waited for is such
work, and its line then says "A session started for it (this project starts by itself when work
is ready)."

### Your own devices' smaller corners (2026-11-30)

- A new name or time zone you save in the setup assistant or in Settings shows in every
  Forerunner window you have open, without a reload; the times on each screen move to the new
  zone. A window whose header says "connected (polling)" shows it within a few seconds too
  (2026-12-01).
- Opening a project this computer does not have (an old link, or a project of your other
  computer) says "This computer has no such project. Open one from Home.", with **Open Home**
  beside it (2026-12-02; before, a Retry that could not help). Talk takes no message
  and no voice for it: it has no message box and no Talk button there, and the hotkey and the
  palette's Talk start nothing. While Talk still reads a project it shows neither.
- The Sessions list also shows a session that stopped to wait for your approval of the plan, and
  one a later session went on with, even when it ran nothing.

### Your own devices, told apart truly (2026-12-01)

- A task the critic reviews on this computer stays in review however long the review takes:
  opening Start meanwhile never counts it as ready again and never pays for it twice.
- A session your other computer runs, when that computer has not been seen for 30 minutes (it
  crashed, or sleeps), says when it was last seen, in the run bar and in the Sessions list ("Club site · on
  your other computer, last seen at 09:05"), and its length no longer counts on. Stop on this
  computer says "Your other computer was last seen at 09:05: its session ends when Forerunner
  starts there again, or goes on if it wakes." While your other computer is seen, Stop still
  says that its session keeps running there. While a session of your other computer or your
  cloud runner is listed, Stop all says "Stops every session running on this computer now. No
  session starts here until you allow it again."
- After you revoke your first computer in Settings > Devices on your other computer, your first
  computer still changes your name when it starts again; a computer you revoked that did not make
  your data still says it is changed on your other computer.
- If you point Forerunner at your own data from an earlier Forerunner and nothing on this
  computer names you there, it says what to set, with the exact value: "If this is your own data
  from an earlier Forerunner, set FORERUNNER_HUMAN to 01a2b3c4-..., your id there, then start
  Forerunner again." (2026-12-02: it names the id your data has for you; before, it asked for "the
  email or id", which you could not see.) Set it and start Forerunner again: your projects open.
- The critic's monthly check that runs on this computer keeps running, and stays in the run bar,
  when your other computer starts on the same data.
- Every screen and every command about a project this computer does not have says so in words:
  "This computer has no such project. Open one from Home.", or for a name in chat 'This computer
  has no project named "Nowhere".'
- Settings > Devices tells two devices with the same name apart: under each name it says which
  Forerunner it is ("This Forerunner" or "Another Forerunner") and when it was added.

### A session on your other computer, said truly everywhere (2026-12-02)

- This computer cannot stop a session your other computer (or your cloud runner) runs, so it no
  longer offers to: the run bar's **Stop ▾** for it offers only **Stop all** (it stops the
  sessions of this computer), and the menu says why: "This session runs on your other computer,
  not on this one, so it keeps running.", or, once that computer has not been seen for 30
  minutes, "Your other computer was last seen at 09:05: its session ends when Forerunner starts
  there again, or goes on if it wakes."
- Its session page says the same sentence and offers no **Stop after this task** and no **Stop
  now**. When its computer has not been seen for 30 minutes, the page reads "On your other
  computer, last seen at 09:05" instead of "Working", shows no "Live", and its task card reads
  "Its task when last seen".
- Home's line and the project's header offer **Open the session** for it once its computer has
  not been seen for 30 minutes, never "Open running session". When it is the project's first
  session, the Overview's Last result then reads "On your other computer, last seen at 09:05:
  Open the session" instead of "Running now: Open the session".
- On the Sessions tab such a session no longer pulses once its computer has not been seen for 30
  minutes, and Home's and the Overview's block reads "Not seen lately" instead of "Working now"
  when that is all it lists.
- Chat says the same: asked what runs or what a session did, it says the session works on your
  other computer (and that this computer cannot stop it), or when that computer was last seen,
  never that it works now.
- (2026-12-02, later) The task such a session holds says the same once that computer has not been
  seen for 30 minutes: its Tasks row, its drawer, the Overview's Next, the session page's "Tasks
  in this session" and chat's task list read "On your other computer, last seen at 09:05", never
  "Running". The Tasks tab's Status filter lists it under **Not seen lately**, and the row offers
  **Cancel** only (Stop said "Its run stops now", which this computer cannot do). The session's
  row on the Sessions tab gives what it spent without "so far", and its page no longer shows the
  run's steps under "Its task when last seen" (they said what the run does now); the log below
  keeps each one with its time. A session page you leave open changes to these words by itself
  once that computer has not been seen for 30 minutes, its "Tasks in this session" too; so do the
  bar at the top, Home and the Overview's Next, within about 15 seconds.
- **Quit Forerunner** asks only about the sessions of this computer ("A session is running on
  this computer. Quitting stops it ..."): a session your other computer runs on the same data
  goes on whatever this one does, so it is never counted.

### The other Forerunner, fresh and plain (2026-12-01)

- After each session of the other person's Forerunner, your Updates have one line about what it
  did, also when several of its sessions ended while your app was idle ('bob's Forerunner on
  "Team site": did 1 task ("Write the news page in news.md").', then the next one).
- While GitHub cannot be read, a task that waits for the other person's pull request says so on
  its Tasks row, in its drawer, in Next and in the header ('Waits for another Forerunner's pull
  request'), never "Ready": a Start would leave it. Once GitHub answers, the words name their pull
  request again.
- Your Overview names the other person's pull request that holds your task within about five minutes of it opening, even when you have not opened the project since they joined; before, it said "Ready" until you opened it.
- If you run Forerunner on two computers with one GitHub account, each computer's **On GitHub** block calls the other "Your other computer", and its pull requests say 'Your other computer opened #3; merge it there.': you merge them on the computer that made them. A task that waits for the other computer's work says so in the same words: its row reads "Waits for your other computer's pull request #3" (or "Waits while your other computer works on it"), and Next, the header, the Start dialog and the session log say it too.
- The **On GitHub** block says what the other Forerunner holds and for how long ('Works on "Write the about page" and holds about.md for 28 more min.'), and its times (its last session, its wait for Claude, when it was last seen) are in your time zone.

### Every start tells the money truth once (2026-12-01)

- A task whose work was accepted while GitHub did not answer reads "Accepted · pull request opens
  once GitHub answers". Press Start even when nothing else is ready: the Start dialog says
  'This session opens the waiting pull request of "Write the offline note" if GitHub answers; it
  costs nothing.' When other work runs too, the dialog says it after what the session runs:
  'This session runs "Write the about page" (about $0.02). It also opens the waiting pull
  request of "Write the offline note" if GitHub answers; that costs nothing.' (2026-12-04; before,
  only the work was said). If GitHub answers, the pull request opens with no model call; if it still does
  not, the session log says 'GitHub still did not answer: the pull request of "Write the offline
  note" opens at your next Start once it does.', and that session reads "Ended" (the line says
  why; 2026-12-02). With several such tasks, the session's result
  says them in one sentence that names three and counts the rest ('... and 2 more'), while the
  session log keeps a line for each (2026-12-02).
- With "Start a session by itself" on, a task that waits for GitHub ("Waiting for GitHub") starts
  no session by itself: it runs at your next Start once GitHub answers. Other work you make ready
  still starts one. When every task left waits so, the project's line says "2 tasks run at your
  next Start once GitHub answers", which stays true once GitHub answers again: they run at your
  next Start, not by themselves (2026-12-03). Such a task keeps its wait when you edit it or
  change what it waits for: its row still says "Waiting for GitHub", nothing starts by itself for
  it, and chat's answer to such a change says 'It runs at your next Start once GitHub answers.'
  (2026-12-03).
- (2026-12-02) A task whose review did not finish keeps its work so that only the review is
  paid for next time. On your other computer that work is not there, so the task runs again and
  the Start dialog there prices the whole task, not only its review.
- When sessions are stopped and "Continue where it stopped" would keep a project's start for your
  subscription's reset, the stopped bar says before you press it when and on what condition it
  starts, for example "Continue starts Atlas at 09:30 if this month's cap has $5.00 left (
  $2.40 now)." Allow sessions again starts nothing. Before, the bar said nothing for such a project
  (2026-12-02: the sentence now names the button it is about and fits on one line).
- In the Start dialog, a budget above what is left of your monthly cap now says what to do too:
  "That is more than what is left of your monthly cap ($1.60). Give the session less, or raise
  the cap in Settings." When one task waits on another that holds it, the dialog says the blocker
  once and its list line says only what to do ("Resume "Write the club song", or change what it
  waits for on the Tasks tab.").

### Chat says what is true, finds more, and links where it points (2026-12-02)

- When you use Forerunner on two computers with one GitHub login, chat speaks of the other one as
  "your other computer": ask "what did my other computer do?" and it answers, for example, "Your
  other computer works on "Write the about page"". What your other computer announced is also
  named that way in what each task and plan is told. Everyone else's Forerunner keeps its GitHub
  name, and GitHub itself keeps your login.
- When "Start a session by itself" is on, chat's question before a change ("Make "Write the
  intro" ready? ...") says what your Yes will do: "A session starts for it" when one will, "It
  runs after your quiet hours" in your quiet hours, and "Sessions are stopped; it runs at your
  next Start once you allow them again" while sessions are stopped. A change chat proposes after
  looking something up stays its own, and says it runs at your next Start. For a task that waits
  for another unfinished task, or one only you can do, the question says nothing about a session:
  your Yes starts none for it.
- After Make one project, the lessons the closed project learned reach the project it joined
  (your agent's sessions, each task, and chat). Undo of the join takes them back to the closed
  project.
- Chat's lookups find the thing before your own question about it ("the FAQ" finds the FAQ task
  first), show the part of a long record that matches your words, and show every answer of a card
  that asked several questions.
- Chat never names its own tools in a reply: it says what it looked at in plain words, such as
  "the last session".
- "switch to Site" in another project's Chat tab keeps the tab and shows "Open Site" under the
  reply. Without Claude, "fix the tasks" answers "Fixing the tasks needs Claude: connect it in
  Settings, Basics." with "Open Settings", which opens Settings at Accounts and keys.

### Finished work joins by itself (2026-12-23)

- Work that passes its review joins the project at once and the next task starts from it. You no longer
  press Merge for each task. If you want to look first, choose **You press Merge** in Settings, Other
  settings, **Who merges accepted work**; a project where you had chosen that keeps it.
- Each task sees everything finished before it, not only what it was told to wait for. Before, seven
  finished tasks could sit in seven separate pull requests that each wrote the same file.
- **Redo** on a finished task leaves the work built on it alone until the new work is accepted, and
  names it before you say yes.
- A test that failed before a task began is no longer held against that task. "See what was checked"
  says "failed, as it did before this task began"; the task is done, and the old failure stays
  visible until a task of its own repairs it. A test the task breaks still sends it back.
- **Take this work out** says first what it will do, takes a redone task out completely, and offers an
  agent's task where later work changed the same lines. **Put it back** works on GitHub too.
- With **You press Merge**, the Inbox says under **Needs you** which projects have finished work that
  waits for your Merge.

### US dollars everywhere (2026-12-22)

Every amount in Forerunner is in US dollars, the currency Claude is charged in: your limits, what a
session, a task or an answer cost, and what a card asks for. No exchange rate is involved, so an
amount you set is the amount that counts, today and later.

If you used Forerunner while it counted in Swiss francs, it converts your limits the first time this
version starts and tells you once, in the Inbox: **Forerunner now counts in US dollars**, with each
limit as it was and as it is ("Monthly spending cap: CHF 120.00 is now $150.00"). A limit you had
never changed keeps its number: CHF 150.00 a month becomes $150.00. You can change every one of them
in Settings. What you spent before is unchanged; it was always recorded in dollars. The log of an
old session keeps the words it was written with. Prices in your own texts (a task, an email, a note)
are yours and stay in the currency you wrote. A change of a limit that was still waiting for your yes
is taken back, and the same notice quotes it: ask for it again in dollars.

You can type "5", "$5", "5.50", "5,50" or "1,250". An amount in another currency is not taken as
dollars: you read "Forerunner counts in US dollars. Give the amount in dollars, like "$5"." "1.250"
could be $1,250 or $1.25, so both are named and you type the one you mean. On the phone you can also
say "50 cents", "5 bucks" or "2k".

Every figure is rounded to the cent. In Costs and on a session's page, where many small figures stand under one total, a line says so when they add up to a few cents more or less.

**Undo** on a budget or a limit works while it is still what that change made it. If it was changed
again since, Undo says what it is now and leaves it alone. Undoing the first budget of a project asks
first, because the project then has no budget of its own.

### One figure for the monthly cap, and a few corners (2026-12-03)

- Settings, the Start dialog and your account all show one figure for your monthly cap, and no
  month's spending passes it. A new install's cap is $150.00. A project with no session budget of
  its own gives each session $5.00, as Settings says. The budget you type in the Start dialog is
  kept: a Start that waits for your credential's reset, or behind another session, runs on the
  amount you typed, and the session's page, its meter and Continue say it after any restart.
- When a session leaves several tasks to another Forerunner's pull requests, its result says
  them in one sentence that names three and counts the rest: '"Write a.md", "Write b.md",
  "Write c.md" and 2 more wait for bob's pull requests to be merged.' Each task's row in Tasks
  still names its own pull request. When they all wait for one pull request, the sentence names
  it with its number and whose it is ('your other computer's pull request #3'), as each row
  does, even when GitHub did not say who opened it for some of them.
- When the work a task kept on this computer for GitHub is gone (its folder was removed), the
  session's result names the task once, the Overview no longer lists that change under "Changed
  by the last session", and the Start dialog says what to do: 'Nothing can run: the kept work of
  "X" is gone; Redo it in Tasks.' With several such tasks it names the first and counts the
  rest ('"X" and 3 more'). If the project also has drafts, the dialog adds 'Or click Make ready
  on your draft on the Tasks tab.', since a draft is other work you can give your agent.
- A task held by another Forerunner's pull request is said once in the session log, by the
  Start that found the hold; later Starts keep that line under Details while Next and the
  task's row still say it. If the hold changes (another pull request, or it was merged), the
  log says it again. The same goes for the session's result on the Overview and its Update in
  the Inbox: only the Start that found the hold names it there.
- When a task's pull request waits for GitHub, the Overview says when it opens once, under
  **Next**; the Last result beside it says only 'Its pull request waits for GitHub.' The
  session's own page still says the whole sentence. With two or more such tasks the Last result
  says 'Their pull requests wait for GitHub.', and a long title shortened in Next is still
  recognised as the same task.
- When Chat could not answer because Anthropic refused your credential, or because no credential
  can answer right now, **Open Settings** under the reply takes you to Accounts and keys.
- When a session found nothing to do but a task an earlier session already said is held by
  another Forerunner's pull request, its result says so briefly ('"X" still waits for you to mark
  it done in Tasks.'), not "Nothing ran."; Next keeps the whole sentence.
- After you answer the card that asks whether to use your API key, the session's result says
  what happened ('Went on with your API key.') in place of the question, also when the task's
  title has double quotes in it ('Fix the "Save" button').
- In Settings, if you close a change dialog right after **Yes**, the row shows the new value
  as soon as the change is made; before, it kept the old value until you opened Settings again.
- When sessions are stopped and a project's Continue waits for a reset on another day, the bar
  still names the project; a long name is shortened, and the amount left this month may be left
  out to keep the line short.
- When another GitHub account worked on the repository in the last 14 days, the offer and the
  Overview say who and when: 'worked on by ada, last active 21 Nov'.
- After **Work together** on a project of yours, that project's own docs pull request may still
  be open on GitHub. The Overview lists it under **Also open on GitHub** with "it is only listed
  here" and a link to open it; it has no Merge, since merging it would replace the other
  Forerunner's project on the repository.
- On the **Docs** tab, the Status row says where your project's status is written before the
  first session, without a "missing" mark, and once it is on GitHub it has **Open on GitHub**,
  which opens the status issue.

### Quit finishes a push first (2026-12-04)

- When you quit while Forerunner pushes a task's work to GitHub, it finishes that first. A small
  window says what it waits for ("Finishing a push to GitHub; Forerunner quits when it is
  done.") and closes when it is done; Forerunner then quits.
- A sync with GitHub is finished first the same way: the Projects mirror updating a project's
  board, and the pull request that takes work out after you answered **Take this work out** in
  the Inbox (also when you answered just before you quit). The window then says "Finishing a
  sync with GitHub; Forerunner quits when it is done."; **Quit now** stops the sync, and
  Forerunner syncs again when it starts.
- A merge you pressed, a repository you asked for, the documents of a project's first plan and
  **Take this work out** on a task's row are finished first too, each named in the window with
  what **Quit now** leaves (the next start finishes the merge of a task's pull request once your
  Merge is kept, the repository and the documents; press **Merge** or **Take this work out**
  again for the rest). Before, Quit waited for them at most 8 seconds without a word and then
  stopped them, and a repository asked for again was refused as existing. (2026-12-14) A Merge
  you pressed is kept only once Forerunner has read the pull requests on GitHub, a moment after
  the press; a Quit in that moment says "press Merge again", and a Merge that did not go through
  because GitHub did not answer is said on its row when Forerunner starts again.
- **Quit now** in that window stops the push at once and says what that leaves: the work stays
  on this computer, and your next Start pushes it and opens its pull request without running
  the task again. The Last result, the task's row, the Inbox and Chat never say the work was
  pushed or its pull request opened until it was.
- When you open Forerunner again after such a Quit (or after it closed while a task's work was
  being pushed or reviewed), the Inbox's Update says so: 'Your last session was interrupted when
  Forerunner closed. "Style the page" keeps its work on this computer; your next Start reviews it
  without running it again.' Before, it said "Nothing was left half done."

### When GitHub's limit is reached (2026-12-07)

GitHub limits how many requests one account may send in a while. When it turns Forerunner away
for that, every place that tells you says it is GitHub's limit, whether it held a read or a change,
and when it lifts in your time zone; never that your token has no access and never that GitHub did
not answer:

- **Close** on a pull request: "GitHub's limit on changes is reached until 5 December 15:02, so #3
  was not closed. Try again then." **Open this version**, **Take this work out**, a new repository
  and **Try again** on a take-over say the same about what did not happen.
- A reviewed pull request whose merge GitHub's limit held waits: its task reads "Accepted · merges
  once GitHub's limit lifts", the session log says "GitHub's limit on changes held up pull request
  #4: Forerunner tries the merge again.", and the Last result counts it ("1 reviewed pull request
  merges once GitHub's limit lifts; Forerunner tries again."). If the limit still holds it after a
  day, Forerunner asks you: "GitHub's limit has held #4 for a day: look at it on GitHub, then merge
  it."
- The status row says "Status on GitHub: last updated 14:05; GitHub's limit on changes is reached
  until 5 December 15:02, then it updates.", and what waited goes out once the limit lifts.
- Work kept on this computer while GitHub did not answer, whose pull request GitHub's limit then
  turns away at a Start: the session log says "GitHub's limit on changes is reached until
  5 December 15:02, so the pull request of "Style the page" did not open: it opens at your next
  Start once the limit lifts.", its task reads "Accepted · pull request opens once GitHub's limit
  lifts", Next says it opens at your next Start after the limit lifts at that time, and the Start
  dialog says it opens "if GitHub takes it" with the same time.
- A task whose run finished but whose pull request GitHub's limit turned away is not failed: its
  work is kept on this computer, the session log says the same sentence, its task reads
  "Accepted · pull request opens once GitHub's limit lifts", and your next Start after that time
  opens the pull request with no new model call, so nothing is paid twice.
- When GitHub gave no time, the sentence says "for a few minutes" (its secondary limit) or "for
  now".

### No silent waits on GitHub (2026-12-14)

- **Start** no longer waits for GitHub to give the project's skills: the session starts at once,
  and its row and log say it reads them ("Quote page · reads the project's skills", "Reading the
  project's skills."). When GitHub gives up, the log says so in one line and the session goes
  on. Before, Start showed nothing for 20 seconds to about a minute while GitHub was slow. The
  Start dialog waits for that read at most 3 seconds.
- A task's own read of the skills, just before it starts, says when GitHub keeps it waiting:
  'Waiting for GitHub to read the project's skills before "Style the page" starts.', then how
  it ended (see "What you see in a session" under "Skills your agents use"). Before, the row
  said "picks the next task" and the log said nothing.
- **Merge** pressed just before you quit is never lost without a word: Quit waits for it from the
  moment you press it. If GitHub does not answer and gives up, the pull request's row says after
  the next start: "The Merge you pressed before quitting did not go through: GitHub did not
  answer. Press Merge again."

### Hooks and files kept in Git LFS (2026-12-14)

- Forerunner's own git, which commits, rebases and pushes a task's work on this computer with
  your GitHub token, runs no git hook: not one a task's run wrote into its folder's git, not
  your repository's own commit hooks (husky, lint-staged, a `pre-commit` hook) and not Git
  LFS's hooks. A check your repository runs in a commit hook does not run on Forerunner's
  commits; your CI still runs on the task's pull request.
- With Git LFS set up on this computer (installed, and `git lfs install` run once), a file the
  task adds that your repository keeps in Git LFS is committed as a Git LFS pointer, and
  Forerunner uploads its content itself, before it pushes the task's branch, to the Git LFS
  storage of the repository it pushes to (on GitHub, the repository's own, with your token).
  Other Git LFS settings in the task's folder do not move the upload elsewhere, and the
  repository's `.lfsconfig` cannot send it to another server (below). One setting of your own
  does reach it: an `http.<url>.extraheader` in your git config for the repository's Git LFS
  address (`.../info/lfs`) or an address inside it goes with or in place of your token, and the
  upload can then fail. One for the repository's own address does not.
- Without Git LFS set up on this computer, such a file is committed and pushed as an ordinary
  file, as before: Forerunner says nothing about it, and the pull request carries the whole file
  where your repository would keep a pointer.
- When the task's commits hold Git LFS pointers Forerunner cannot upload, it pushes nothing: the
  task's row reads "Failed: Forerunner did not push the work to ...", and the session log has
  the whole sentence, why and what to do. For example, when the task's run left pointers in its
  commits and Git LFS is not installed here: "Forerunner did not push the work to club/site: the
  task changed files kept in Git LFS (logo.bin), and Git LFS is not installed on this computer,
  so it cannot upload them. Install Git LFS from git-lfs.com, then press Try again." The other
  cases: the files have no content on this computer, the repository's `.lfsconfig` keeps them on
  another server ("Push the task's branch yourself, or cancel the task."), or the upload failed
  (the sentence ends with what Git LFS said, then "Check the GitHub token in Settings and the
  repository's Git LFS storage on GitHub, then press Try again." when that names a sign-in,
  access or storage problem or an HTTP status, and "Press Try again; if it fails again, look at
  the repository on GitHub." otherwise).
- A push address in the task's folder with a line break or another control character in it is
  never used, on any push, whichever of the folder's push addresses holds it: no real address
  has one, so the task's run may have changed the folder's git settings. Forerunner pushes
  nothing, and the task reads "Forerunner did not push the work to club/site: the push address
  in the task's folder holds a line break or another control character, which no real address
  has, so the task's run may have changed the folder's git settings. Cancel the task, and look at
  what it changed before you push its branch yourself."
- If your own git sends GitHub's addresses to ssh (an `insteadOf` rule in your git config, such
  as `url."git@github.com:".insteadOf https://github.com/`), Forerunner's clones, fetches and
  pushes go over ssh with your own key, and your token is not sent with them (with that rule in a
  file your config includes with `includeIf`, a clone leaves it in your own ssh command's
  environment, sent nowhere); the token still opens the pull request.
