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
   from the folder the work happens in. Nothing outside it is read and no link is followed, also when a
   program swaps one in while the file is opened. A file whose name, or whose folder's name, says that it holds
   a key or a password, in English or German ("My passwords.txt", "WLAN-Schlüssel.txt", "PIN.txt"), is never
   opened. The name is read word by word, so "The Secret History.md" and "Key dates 2026.md" are. A page or
   code that is about passwords (`forgot-password.html`) is opened in Chat when it is asked for, and never put
   in a plan by itself. What looks like a key in any other file is covered. A skill that is off for planning is not read
   as a file either.
2. **The last answer starts the plan the person started.** Approving a plan whose card says that the work
   starts once its questions are answered is the person's start (ADR 0118), kept with the project until the
   answers are in. Only an answer uses it, once, for that plan's tasks and no other work of the project; two
   plans that wait each keep their own. With "Start a session by itself" on, no answer waits for another.
   Cancelling a question starts nothing, and the card says so; with no
   question left the start is gone. So it is after Stop all, and when the last answer's work joins a session
   that runs.
3. **Continue offers what finishing takes.** At least the larger of what is left of the work and one tidy
   stop, with the review's most expensive call on top. The estimate of what is left counts the work
   and the review apart: work that was kept makes the work cheaper, never the review. At a task's own
   budget it also counts the room that budget keeps for the review. The person may still
   type less, and the window says what that means.
4. **The Start window is no more hopeful than the run.** A session is "too small for a first step" from
   the step's price with a fifth on top, because the run prices the step with its real words.
5. **A check that failed in a review runs again on the very same files**, at no model's cost, up to twice.
   Passes it then, the project as it was before the task (the copy of ADR 0130) decides whose failure it was:
   the check runs there until it fails, eight times or about a minute at most.
   - When every failed run is one that happens there now and then too, with the same tests and for the same
     reasons, the pass is the result. The critic reads what the failed runs said, the person reads which
     tests it was, and nothing goes back;
   - in any other case, and in doubt, it is a failure as before. The run that is new is the one shown, with
     the tests that are new by name, and the next try is told that it comes and goes. That check must then
     pass three times in a row;
   - so it is when the task is there to repair that check or to make it steady ("Make the calendar test
     pass", "Kalendertest schlägt gelegentlich fehl").
   A check that fails every time, but not always on the same tests, is compared in the same way. A run longer
   than three minutes, one that was cut off and a command that cannot start are not repeated. What still
   fails is compared with the project before the task as before (ADR 0130 item 7).
6. **What was out of date before the task is told, not held against it.** When the critic accepts the work and
   says itself that a document was already wrong before the task, or that the wrong sentence is older than
   it, the finding is low. Any word of something the document misses, still says, or that this task renamed or
   changed makes it this task's. The code's own check (a module changed without
   its document) is as strict as it was.
7. **A folder can be chosen.** New project has **Choose folder...** in the desktop app, beside the field, which
   is now called "Folder or GitHub repository".
8. **An open window learns that a card is closed**, also when no person closed it: after each event of a session
   and at each heartbeat, the inbox's list is compared with what the window was told.
9. **"Add a task" with settings of its own goes to Chat's agent.** The fast path knows a title and a priority. A
   line that also names the review, a sign-off, the risk, a budget, a draft or what the task comes after was
   added without them.
10. **A question in Chat that stands under other words begins with "Not done yet:".** The model said "The concert
   details are now in the task" above the app's own question, before any yes, although its tool had told it to
   write nothing about it. No list of phrases finds every such sentence, and this one is true under any. After
   the yes it is gone. This completes ADR 0129 item 4.

## Consequences

- A plan's call is up to about 7,000 tokens longer. It asks fewer questions and knows what is there.
- A race that this task brought into the product is found when it shows in one run of a review. Before, it
  passed whenever the first run happened to be a good one, and it still does then.
- A failing check takes its time two or three times in a review, and one that comes and goes up to eight
  times more in the copy. No model is asked for it.
- The first version of items 1, 2, 3, 5 and 6 was reviewed by an agent that had not written it. It found 14
  faults: among them "My passwords.txt" was read, cancelling the last question started paid work, and a race
  the task had brought into an old test was excused because the task had not changed that test's file.
- The same agent then checked the fixes. Four of them held only for its own examples, and the redesign of item
  5 had a new hole: of several failed runs only one was compared, so the task's own failure in another was
  lost. All are fixed.
- What the project had now and then before and this task makes more frequent can still pass as the project's own:
  the runs tell that it happens, not how often.
- A folder's text goes to the model provider with the plan, as every task's already did. An agent at work on a
  task can open any file of the folder, and the folder's history (ADR 0127) keeps a copy of each on this
  computer, those with passwords included. The user guide says so.
