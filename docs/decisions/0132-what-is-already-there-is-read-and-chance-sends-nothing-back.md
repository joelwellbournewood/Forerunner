# 0132 — What the project already holds is read, and chance sends no work back

Date: 2026-12-23
Status: accepted

Deciders: the agent, for the owner's plan of 2026-12-22 (Part 1, the try of the installed app).
Amends ADR 0112, 0114, 0118 and 0130.

## Context

The installed Linux app was used as the owner will use it, with the real model: a bookshop's website in
a folder of this computer, and a reading club in a GitHub repository. It worked from end to end, and
showed faults no test had, because each test knew what the app was meant to do:

- A plan was made without a look at the project's folder. It asked for the opening hours that stood in
  `my notes.txt` there. Chat could name that file and not say what was in it.
- "The work starts once you answer its questions", said the plan's card. The last answer started nothing.
- Continue on a paused task offered $0.08, three times, and each time it was too little to finish.
- A small script cost $1.43 where $0.18 was expected. It went back three times: twice because two old tests
  of another folder disturb each other in one run of three, once for a sentence in a document that was
  out of date before the task began. Its critic wrote each time that the work was ready.

## Decision

1. **The planning call and Chat read the project's own files.** A plan is given the folder's list (150 files at
   most) and the text of those that say what the project is (20,000 characters in all, 4,000 a file), as
   material and never as instructions. Chat has `file_read` for one file, in parts when it is long. Both read
   from the folder the work happens in. Nothing outside it is read, no link is followed, a file whose name
   says it holds a key or a password is never opened, and what looks like a key in another is covered.
2. **The last answer starts the plan the person started.** Approving a plan whose card says that the work
   starts once its questions are answered is the person's start (ADR 0118), kept with the project until the
   answers are in. It is used once, for that plan's tasks only, and is gone when the person cancels them,
   starts a session themselves or stops the project.
3. **Continue offers what finishing takes.** At least the larger of what is left of the work and one tidy
   stop, with the review's most expensive call on top. The estimate of what is left counts the work
   and the review apart: work that was kept makes the work cheaper, never the review. The person may still
   type less, and the window says what that means.
4. **The Start window is no more hopeful than the run.** A session is "too small for a first step" from
   the step's price with a fifth on top, because the run prices the step with its real words.
5. **A check that failed in a review runs again on the very same files**, at no model's cost. Passes it then:
   - when every test that failed is in a file this task did not change, that pass is its result. The
     critic and the person read which tests failed first, and nothing goes back for it;
   - when one is this task's own, or its runner does not name the file, it is a failure as before, and the
     next try is told that it comes and goes;
   - so it is when the task is there to repair that check or to make it steady.
   Up to two more runs in the first case, one in the others. A run longer than three minutes, one that was
   cut off and a command that cannot start are not repeated. What still fails is then compared with the
   project before the task (ADR 0130 item 7).
6. **What was out of date before the task is told, not held against it.** When the critic accepts the work and
   says itself that the drift in a document is older than the task, the finding is low. The code's own check
   (a module changed without its document) is as strict as it was.
7. **A folder can be chosen.** New project has **Choose folder...** in the desktop app, beside the field, which
   is now called "Folder or GitHub repository".
8. **An open window learns that a card is closed**, also when no person closed it: after each event of a session
   and at each heartbeat, the inbox's list is compared with what the window was told.
9. **"Add a task" with settings of its own goes to Chat's agent.** The fast path knows a title and a priority. A
   line that also names the review, a budget, a draft or what the task comes after was added without them.

## Consequences

- A plan's call is up to about 7,000 tokens longer. It asks fewer questions and knows what is there.
- A race that this task brought into the product, and that shows only in an old test and only now and
  then, can pass the review when the second run passes. The critic is told to hold it against the work
  when what was changed can explain it; before, the same race passed whenever the first run happened to be
  a good one.
- A failing check takes its time two or three times in a review, before the copy of ADR 0130.
- A folder's text goes to the model provider with the plan, as every task's already did.
