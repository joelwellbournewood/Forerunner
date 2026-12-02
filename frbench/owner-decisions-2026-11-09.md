# The owner's answers of 2026-11-09 (verbatim, then what they mean for the work)

Asked: the open questions after wave 15 run A (see NEXT-SESSION.md 'Open owner questions').

1. GitHub test token: "i updated the token in the project settings."
   - The environment variable FORERUNNER_TEST_GITHUB_TOKEN holds the new token from now on; a
     running container keeps the old value until the session restarts (environment variables
     apply at session start). Live check 3 needs a session started after the update.

2. Close forerunner-sandbox pull request #5 (the old status PR live check 2 wrote into): "if it
   will not cause problems, yes. If it will, think of a better solution."
   - Done 2026-11-09 13:49 UTC: #5 belonged to the test project "Sandbox hello page" of a bench
     whose home was deleted; nothing reads it. The fr/status branch stays.

3. Two projects on one repository (W15-112): "There should not be 2 projects in one repo. If
   there are multiple people and agents, and even if they are working on different parts of a
   bigger project, they should be working on one project. Make it such that multiple projects
   are not done on one repo, in an intelligent way."
   - Decision D1: one repository belongs to one project. Linking a repository that a project
     already uses (on this computer, or another person's project, seen from the repository
     itself) offers that project instead of making a second one; people and agents working on
     different parts of a bigger whole work in one project (wave 8's sharing is how a second
     person joins). Existing duplicates get a clear, safe way to become one.

4. A project's sessions list (W15-111): "Yes."
   - Decision D2: every project has a list of its sessions (what each did, spent, how it ended),
     each opening the session's page.

5. Chat and the open cards (W15-148, design §3.9): "chat should be able to intelligently/
   selectively recall anything that has been recorded. Chat should also be able to use more
   effort or a better model, selectively and transparently, in order to be more useful, knowing
   that this will take more time to reply. There should be something indicating what the chat is
   doing when waiting. If this can be harmonized together with viewing only open cards for short
   answers, it makes sense. We are trying to both balance and be flexible with time and tokens
   spent vs quality and relevance of the reponse."
   - Decision D3: chat answers short questions fast from a small context (this project's open
     cards and state), recalls anything recorded on demand (tools that look up history, tasks,
     sessions, cards answered, lessons, decisions, documents), and escalates effort or model
     selectively and transparently when the question needs it, saying so and showing what it is
     doing while the person waits. Spend stays within the budgets and is visible.

6. Tasks-row Redo / Try again starting work (wave7g6-triage owner_questions[0]): "I am not sure
   what you mean, explain the issue in more detail." (explained 2026-11-09; awaiting answer)

7. 'Wait' and a refused API key etc. (U-078, owner_questions[1..3]): "same here" (explained
   2026-11-09; awaiting answer)

8. A task whose estimate alone exceeds the session's work budget (W6-23): "it should get a
   warning, but it should get done anyway. when the budget will run out, it should be the case
   that the agent will do as much as it can, and wrap up in an organized and error free way such
   that the work can be continued in the next run."
   - Decision D4: such a task starts (after the Start dialog's warning), works until the budget's
     wrap-up line, then wraps up cleanly (work kept as a commit on its branch, a handoff of what is
     done and what is left), pauses with one card, and continues from there in the next run. No
     limit is passed.

9. Delete the ~14,000 old test folders in /tmp (fr-*, forerunner-test-gitconfig-*): "ok"
   - Approved. The session's auto-mode safety check blocked the deletion on 2026-11-09 13:47 UTC
     ('Shared Scratch Sweep'); not worked around. Needs the owner to allow it (a permission rule)
     or to run it themselves.

10. Delete the four merged backup branches claude/nifty-knuth-f9udt0-backup/fix-*: "try again in
    a new session using new token if needed."
    - The auto-mode safety check blocked `git push --delete` ('Git Destructive') on 2026-11-09;
      not worked around. The token is limited to forerunner-sandbox by the owner's earlier rule.
      SHAs recorded in /tmp/frbench/backup-branch-shas.txt.

## Follow-up answers, 2026-11-09 (after the explanations)

10 (again). "try to do this part yourself in a new session with my permission" (the four merged
    backup branches). Session session_01RnhAjdXMZfF5wFJuSmg7km was started for it with the four
    SHAs, plan-files and the work branch excluded.

6. Tasks-row Redo / Try again / Reopen: "I want to use C, but I have questions. will tasks start
   their own runs in general? Are you saying a task will have its own run when it is reopened? Can
   the system update and reopen and its own tasks if I dont manually do it? E.g. if I say, since it
   didnt run last time re-open it? Let me know how this should all fit together."
   - Decision D6 (option c, with the session lead's proposal of how it fits, sent to the owner on
     2026-11-09): actions that ask for the work now (Redo, Try again; also Resume of a task the
     person paused) start work the same way an Inbox answer does: the task joins the running
     session, or a session of the project starts and runs everything ready. Actions that only bring
     a task back (Reopen of a cancelled task, Make ready of a draft) start nothing: the next session
     takes them. Chat can do any of these when asked in words, with a yes/no first and an Undo
     after. The system on its own retries inside a session up to the retry limit, continues paused
     or waiting work when its limit or credential comes back, and never reopens done or cancelled
     work or retries past the limit without the person.

7. 'When my first choice runs out' (U-078):
   a) "allow the task to be completed by the API, but in a transparent way. It should also be
      possible to give a framework for what to use when ,and then the system just does it. e.g.
      use subscription until runs out --> go to API automatically, or use use subscription until
      runs out --> go to API after asking human, or go to API by default, etc..."
   b) "design it such that it works together with my answer for a). It should definitely not
      automatically do something even when told to wait or showing that it is waiting."
   c) "If a credential is refused, follow the frameowrk for a) or b) as if it has run out, but also
      give the user some kind of notification or information."
   - Decision D5: one credential policy the person sets (a small set of clear presets plus the
     order): which credential first, and what happens when it runs out — go on with the next one
     automatically, ask first (one card: continue on the API key at about CHF N, or wait for the
     reset at a time), or wait. Running out includes a usage limit, a plan-share cap and a monthly
     cap; a refused credential follows the same policy as running out and also tells the person
     (what was refused, how to fix it). Whatever the policy says is what happens, shown in words:
     when the app says it waits, nothing moves; every switch is shown on the task, the session and
     the spend, with its cost.

## Second follow-up, 2026-11-09 (sessions, starts and the agent's own tasks)

- Session budget and joining work: option C ("Join only if it fits"): "the session keeps its
  promise and spare budget isn't wasted, I think that's probably the best."
- When sessions start (owner's words): "the management of the tasks should be able to feed into
  sessions that are already running when appropriate, and it should be dynamic as much as
  possible. But it should also be the case that the user clearly states when a session will run,
  such that they could maybe queue up tasks and then change things and then also give some text
  context into the chat or to tell the project something and only then run a session. Because now
  it might run sessions when I'm in the middle of giving it instructions but haven't yet kind of
  fully figured out what I wanted to do, and maybe I will also tell it things in between
  sessions."
- The agent's control over its own tasks: "I would also like that being talking to the agent
  would also allow the agent to have dynamic control over its tasks. So for example, if I say set
  this up and I approve a plan and then it adds a bunch of tasks, I want it to be able to fix its
  tasks. Like as part of a run, it should be able to do things like that."
- Session lead's proposal sent back (awaiting confirmation): D6 becomes 'the person says when a
  session starts' (Start, Approve and start, 'run it now' in chat, Continue on a budget card, a
  schedule they set; an optional 'start by itself when work is ready' setting, off by default);
  everything else (answers, Redo, Try again, Make ready, Resume, budget raises, a credential
  coming back) prepares work: it joins the running session if it fits (C), else waits for the
  next Start, said in one line. D7: the agent keeps its own task list right during a run and in
  chat (fix wording, split, add a missing step, reorder, change what waits for what, drop a
  duplicate), each change shown with one Undo, never raising a budget or adding work past the
  session's budget, approval by autonomy level.

## Third follow-up, 2026-11-09 (confirmed)

- "All this sounds good except the status line that notifies you if work has waited a few hours.
  I think that's not necessary. We don't need notifications like that, but it should at least be
  very clear to a user when a run is ongoing. That should also be very visually clear no matter
  where the person is."
- Confirmed: "Only when you say so" is the default, the hands-off setting optional (off).
- Confirmed: the agent changes its own tasks, the autonomy level deciding when it asks first.
- "Try to build those in."
- So: D6 = the person says when a session starts; prepared work joins a running session if it
  fits (C), else waits for the next Start; no reminder notification for waiting work. D7 = the
  agent keeps its own task list right during a run and in chat, bounded by the budget and the
  autonomy level, every change shown with one Undo. D8 = a running session is unmistakable on
  every screen (the header and navigation on every page, Home, the project, the Talk panel),
  with what it is doing and how to stop it.

## Session lead's notes after the two run C designs (2026-11-09 16:35 UTC)

Two points the D5-D8 design listed as open are already answered by the owner's confirmation of
the roll-up ("All this sounds good except the status line ..."), and are NOT open:
- A session the person started keeps going by itself until its work is done, including after a
  credential wait inside it: when the credential is back (the reset), that session goes on by
  itself (that is what 'wait' means). It is the person's own start continuing, shown on the run
  indicator while it waits ("Waiting until 15:40, then it goes on", with Cancel). It never moves
  onto another credential unless the policy says so. A NEW session after a stop the person did
  not start still needs the person (or the hands-off setting).
- The agent changes its own tasks without asking from Standard up; at Advisor and Assisted it
  asks first on one card (the session lead's proposal, confirmed by the owner).

## Answers to the ten questions, 2026-11-09 ~20:05 UTC (verbatim, then the reading)

1. Two people on separate Forerunners, one repository: "im not sure what you mean by this, but if
   multiple people will be running it they will be using their own api and subscription and
   running it on their pc." / "if 2 people are working on the same project they should be able
   to work seamlessly in the same git. Isnt this already built in cleanly?"
   - Reading (D9): every person runs their own Forerunner on their own PC with their own API key
     and subscription. Two people on one repository work in ONE project: the second person's
     Forerunner recognises the repository's project (its id in the repository) and joins it as
     the same project, never a second one and never a take-over; they coordinate through GitHub
     (pull requests, the status issue as the noticeboard, the repository guide). No shared
     database or server is required. Not built cleanly today: two installs on one repository
     share only git; each keeps its own task list and cards, so both can plan the same work.
     Wave 8 is re-planned around this (GitHub is the meeting place); run C's onerepo-link offers
     'Work on it together' (join the same project) instead of 'Take it over' for a project that
     is used on another computer.
2. Chat thinking longer: "as much as needed, but if it will switch models and do an expensive
   task, it should warn/ask first." Model: "whatever is appropriate."
   - Reading: no daily cap of its own; chat may think longer on the same model as needed
     (within the budgets and the monthly cap); before it switches to a stronger model or does
     something expensive it asks in one line with the cost and time ('This needs a stronger
     model: about CHF 0.15 and 20 seconds. Go ahead?'). 'Expensive' default: more than CHF 0.10
     for one answer. The model is chosen by the need, never above the project's highest model.
3. "For all work." (the yes on 'Use your API key until …?' covers all work and chat until the
   stop ends; matches the default).
4. Order when never chosen: "it should use the order that the user specifies, I thought we
   talked about that already. There should be a nice clean options menu."
   - Reading: one order for every call (tasks, chat, planning, reviews, the task check, jobs),
     the one the person picks in one clean options menu; until they pick, the default preset
     (subscription first) for everything; no hidden split.
5. A task too big for its session: "As i said, it should work on tasks even when it cannot
   complete them, and be able to wrap up and continue next time. Again, I thought we talked
   about this."
   - Reading: no special ordering: the larger task runs in its normal turn (priority, then the
     plan's order) like any task, works until the wrap-up line, wraps up and continues next
     time. C1's d1109-oversize-start builds 'after the tasks that fit'; a follow-up item in C2
     (d1109-oversize-pause) removes that hold.
6. Calibration: "sure, but also please explain what function this serves." (keep it monthly,
   show it in the running-session bar; explained to the owner).
7. "sure" (the agent only suggests changes to tasks the person wrote, one card, at every level).
8. "sure" (one credential setting for all projects).
9. "fine" (with 'Start by itself' on, pull request comments and CI results do not start a
   session).
10. "yes": forerunner-sandbox #1, #2, #3, #6 and #7 closed 2026-11-09 20:10 UTC.

Also: "Take these answers into account, specify the roadmap, and start to wrap up for this
session. You can let some things finish if they are ongoing, but then stop and schedule to
continue next weekly reset on sunday morning."

## Answer of 2026-11-16 ~07:58 UTC (binding; overrules the run L3 default)

Question (run L3): "a task's budget counts only the work, not the critic's reviews of it, so a
task's cost can read higher than its budget. ... Should the budget count the reviews too?"

Owner, verbatim: "yes it should count critics reviews, and fixes."

- Reading: a task's budget counts everything spent on the task: the specialist's work, the
  critic's reviews of it, and the fixes (the work done again after a review sent it back, and
  any later rounds of review and fix). A task pauses at its budget on that total (ADR 0112's
  clean pause), its estimate includes the reviews and fixes, and the Tasks row, the drawer and
  Costs show one figure against the budget. The default built by run L3 (work only, with the
  screens saying which figure each line counts) is replaced.

## 2026-11-17: the owner's answers to run L4's questions (asked 15:50 UTC, answered the same day)

1. Chat confirmations ("Make these 2 changes? Yes / No"): **wait until I answer.** Every chat read-back stays open in chat and the Inbox until the person presses Yes or No (design section 3.9); none lapses after 10 minutes.
2. While a failed task's card is open in chat (text from a specialist or a web page): **keep asking first.** Every change in that project is read back for the person's Yes, even when the scanner flagged nothing.
3. Chat's own fixed lines when the person writes in German: **stay English**, like every other screen.
4. (answered 2026-11-18) A cancelled task whose pull request is still open on GitHub: **add a Close button.** One press closes that pull request on GitHub (it can be reopened there); the Overview's 'Cancelled, still open on GitHub' list offers it beside Open.

## 2026-11-30 ~07:15 UTC: skills (D10, binding)

Context: the owner asked whether skills are built in. Finding: the Extensions panel has a Skills group and the data model a skill kind, but no skill ships, the forerunner-registry repository was never made, and agent runs load no skill (the Claude Agent SDK is called with settingSources: [] in packages/runtime/src/agent/sdk.ts and provider/claude-code.ts).

Owner, verbatim: "Of course, agents should be able to use skills, and they should be able to use them as we decide and declare. And we don't need to worry that much about a repository's files because they're our repositories. So chill out."

- Reading (D10): agents use skills. Which skills an agent may use is what the owner decides and declares (in the app: per project, per specialist or principal, in the Extensions panel and the registry), and a run loads exactly the declared, enabled skills. A project repository's own skills are the owner's and may be used; they do not need the suspicion given to text from web pages, email or other people. The injection rules for outside content (web pages, email, issue comments from people without write access) stay as they are.
- Status: not built. Planned as an area after W8e (planning workflow started 2026-11-30); the owner sees the plan in a status report. The feature status table stays information only.

### 2026-11-30 ~07:25 UTC: skills, addendum (D10, binding)

Owner, verbatim: "we should be able to easily fetch and search for trusted skills and implement them per project and per agent (with agents who spawn sub agents able to declare which skills it can use)"

- Reading (D10, added): (1) finding skills: the person can search trusted skill sources from the app (the Extensions panel) and fetch a skill with one action; trusted sources are a list the person controls (for example Anthropic's skills, the person's own registry or repositories); (2) the person enables a fetched skill per project and per agent (principal, specialist, critic); (3) an agent that spawns a sub-agent declares in the delegation brief which skills the sub-agent may use, never more than the parent itself may use; the sub-agent's run loads exactly those.

### 2026-11-30 ~20:00 UTC: helpers for specialists (D10 addendum 2, answers SKQ-2; binding)

The owner's words, verbatim: "I like C, but they shouldn't only be able to read and search. They should also be able to perhaps draft things and give them to their parent agent that the parent agent can coordinate. So, for example, like the coder might have the need for something that could be delegated to a sub-agent in a very precise way, cost effectively, and then like a junior coder type, and then could kind of get it back from the sub agent and integrate it. Is that viable? I think all the sub-agents of the project manager should each be able to spawn one agent of their own at a time. Not to write, but to read and to draft things that should be considered by the parent."

Reading (session lead): every specialist the project manager hands work to (coder, tester, writer, researcher, designer, reviewer, ...) may start ONE helper at a time. The helper reads the project and drafts (code, text, tests, a plan) and returns the draft to its parent; it never writes to the project, pushes, merges, comments on GitHub or spends outside its parent's task budget. The parent decides what to take and integrates it itself; the critic reviews the parent's finished task as today. The parent's brief to the helper is precise (the delegation brief form) and names the helper's skills, never more than the parent's own (D10). The helper runs on a cheaper model by default, its cost counts in the task's budget and estimate, and the session log shows the helper's line and what it returned. The helper cannot start helpers of its own (depth stays capped). Text from outside stays data for the helper as for every run. Also on 2026-11-30 the owner said they did not stop the W8f workflow and asked to continue it; resumed (wf_639b5613-dc5, task wpr9kay4l).

### 2026-11-30 ~20:00 UTC: helpers, addendum (D10 addendum 3; binding)

The owner's words, verbatim: "Okay, sounds good. A helper could also check something or research something or use a specific skill or a set of skills, a subset of skills from the parent, or could use something as well. Essentially, it could do whatever the parent wants it to do, but the parent should also use wisely. You think that they'll be able to understand the situation when to do that correctly?"

Reading (session lead): a helper may do whatever its parent asks within the parent's own permissions, except change the project (the earlier "Not to write, but to read and to draft" stands): read, research (web reads under the same site rules and routing as the parent), check (run tests, linters, builds or a page in its own sandbox copy, never the parent's working tree), draft, and use a subset of the parent's skills and tools. Its result returns to the parent, who decides. "Use wisely": the runtime enforces the limits (one helper at a time, a cheaper model by default, a share of the task budget per helper, no write tools), the specialist prompts say when a helper pays off and when it does not, the specialists' eval sets get delegation cases, and the session log and the task record show each helper call, its cost and whether the parent used the result, so over-use is visible and measurable.

## 2026-12-01 ~15:35 UTC (owner, in chat)
"you say you stop at 86% but change it to 96%": the weekly wrap-up starts at 96% usage (replaces the 90% line, practised as about 86%).
~15:50 UTC (owner, in chat): "ok lets say 92%": the weekly wrap-up starts at 92% usage (replaces 96%).

## 2026-12-02 ~12:40 UTC (owner, in chat)
"keep going, i reset": the owner reset the weekly usage (0% at 12:42 UTC); work continues now. The 92% wrap-up line stands.
