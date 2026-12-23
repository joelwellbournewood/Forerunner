# 0112 — A budget stop is a clean pause: Claude Code really stops, each run hears one wrap-up at its line, a run that stops or wraps up with work left is paused, and the stop names its real limit

Date: 2026-11-02
Status: accepted (the owner's decision of 2026-11-02 on budgets, "Q3 yes"; amends ADR 0105; the
'budget-resume' area amends it with the code-side save, the resume and the card)

## Context

The owner asked what happens when a task is too big for its budget
(`/tmp/frbench/owner-answers.md`, section 3, read in the code at `c8c16fb`):

- On the subscription a budget stop did not stop Claude Code. Forerunner's refusal ended only
  its own message loop; nothing aborted the Agent SDK's query, the run left the kill switch (so
  Stop now could not reach it) and the hooks still allowed tools after the run returned. Claude
  Code could go on editing the task's folder and using the plan's allowance, uncounted.
- Subscription usage was counted per streamed message: the messages of parallel tool calls share
  one id and one usage, and a message's output count is a placeholder, so input was counted
  twice and output too low.
- The agent was never told about its budget: the 80% decision was only a warning event, so the
  model started new work until the call that would go over was refused.
- A stop dropped the run's last words: the error replaced the report, and the next run read "It
  failed: The run failed: run budget would be exceeded".
- The limit was misnamed: a stop at the month's cap, the project's budget or the subscription's
  share read as the task's own budget whenever the task's cap was below the session's, so its
  card offered "Raise the budget", and Claude Code's own spending stop read as a passing error.
- A running task could eat the share of the session kept for reviews: its cap was what the whole
  session had left.

The owner chose option B (a stop becomes a pause) with C (Continue starts the next session at
once), built in this order: first the subscription's stop, then the wrap-up, the paused outcome,
the code-side save, the card and the resume. This decision covers the engine's part; the save,
the resume and the card are 'budget-resume''s, the better estimates and the caching 'cost''s.

## Decision

1. **The subscription's stop really stops Claude Code.** Every stop of an Agent SDK run that is
   not the kill switch's (a budget, the run's time limit, an error) aborts the run's controller
   and waits until Claude Code has exited before the run returns: what it still sends is read
   and its usage booked, for at most 15 s; then the query's `close()` ends the process and the
   run waits at most 5 s more. Meanwhile the run stays registered with the kill switch, so Stop
   now or a person's move of the task ends the wait at once. Every hook refuses from the abort
   on, and the run's token is revoked when the run returns, so a tool call that arrives later is
   refused and audited. The kill switch's own stop still returns at once, as its 2 s promise
   says. Claude Code's own spending limit (`maxBudgetUsd`) sits at the run's cap plus 10% and
   USD 0.01, so Forerunner's stop comes first, and its `error_max_budget_usd` result is a stop at
   the run's budget, never a passing error. While Claude Code winds down, a late result only
   books its usage: an aborted query's own error result does not turn the stop into a failure.
2. **Usage is counted once per API message**, and the result's totals (`modelUsage`, else
   `usage`) book what the messages did not count (the real output, subagents' calls).
3. **Each work run has one wrap-up line**, fixed at its first call: its cap less a reserve, the
   larger of a fifth of the cap and the worst case of two calls (the first call's estimate
   twice, from the shared estimate function, so better estimates change it without a change
   here). The call that would take the run past the line brings the wrap-up message, once:
   "About a fifth of this task's budget is left. Start nothing new, leave the files working, and
   end your report with Where I stopped: and Left to do: as a list." On the API key it is one
   text block after the last tool results of that request, never inside a tool result; on the
   subscription it is PostToolUse's `additionalContext`, once. Only a task's run hears it; chat,
   planning and reviews never do. The brief says what the two headings are for.
4. **The tiny-budget rule** (owner-answers.md section 3, option B: "On tiny budgets 20% does not
   pay for one call, so only the code-side save happens"): when the line is at or below the
   worst case of the run's first call (the reserve is at least the cap, or leaves no room for one
   call), no wrap-up is sent and the run pauses at its budget with the code-side save only. The
   run's log line at its start says which applies and names the reserve: "This run may spend CHF
   0.40: at CHF 0.32 it is told to wrap up, keeping a reserve of CHF 0.08 to finish." or "This
   run may spend CHF 0.01, too little to wrap up (two steps may cost CHF 0.02): save only, it
   pauses at its budget with its work kept." A budget below even its first call's worst case is
   refused before that call and still says its line: "This run may spend CHF 0.02, less than its
   first step may cost (CHF 0.05): save only, it pauses at its budget before that step." (On the
   coder's Sonnet, 4 096 output tokens alone cost USD 0.041, so CHF 0.02 is such a budget.) When
   the run is told to wrap up, the log says what it spent and the reserve kept: "Told the coder
   to wrap up: it spent CHF 0.30 of CHF 0.40, and the last CHF 0.08 is kept to finish." (The
   call that would pass the line brings the wrap-up, so more than a fifth is usually left.)
5. **Paused.** A task's run is paused when a budget of any level stopped it, or when it heard the
   wrap-up in this run and its report's "Left to do:" list has at least one item. A run that
   ends normally without a wrap-up in this run, or after one with nothing left ("Left to do:
   nothing"), is reviewed as usual, so a resumed run that finishes is reviewed and never loops
   into a new card. A paused run gets no critic and no failed try. Its report is kept, the
   stop's words beside it, and its two headings are kept in the run's artifacts as
   `{ handoff: { stopped, leftToDo, stoppedBy } }`, data only (it may carry web text, so it is
   quoted when read back). The Run row's outcome is `paused` for a graceful pause and stays
   `budget_exceeded` for a hard stop; neither is a sample of what the task costs.
6. **The stop names its real limit**: the task's budget, the specialist's limit, the session's
   budget, the project's budget, this month's cap or the share of the subscription Forerunner
   may use, from the refusal's level. The run's sentence says it ("The run stopped at this
   month's cap of CHF 150.00: it spent CHF 0.40, and its next step would have gone over."), and
   so do the task's status ("Paused at its budget", "Paused at this month's cap") and today's
   card. A pause at the project's budget, the month's cap or the subscription's share ends the
   session: nothing else of it can run there. That session names the limit too, never "the
   session's budget is used": its stop reason is the limit's (`budget_month`, `budget_project`,
   `budget_plan`), its badge reads "Stopped at this month's cap", its result "Stopped at this
   month's cap of CHF 0.23.", and its urgent notification says what helps (raise the monthly
   spending cap, the project budget, or wait for the subscription's usage to reset), never a
   larger session budget, which the month's cap refuses. The phone's push names it as well.
7. **A run cannot eat the review share.** A task's run may spend at most what is left of the
   session's work budget (its cap less the review reserve). With today's reserve of a fifth, a
   task that fills a whole session gets about 0.8 x 0.8 = 64% of it for work, as the owner was
   told.
8. **Until 'budget-resume' replaces it**, a paused task waits on today's budget card (Raise the
   budget, Cancel task), and a pause at the session's own budget goes the way point 8 of ADR
   0105 describes (released at the first stop, one card at the second), with its paused runs
   counted among the stops.

## Consequences

- The person's money and plan allowance stop where the budget says, and a stop is a truthful
  pause: the next run reads what the last one said, not "It failed".
- The critic no longer spends money reviewing half-done work, and the ladder no longer counts a
  budget stop as a failed try.
- On the subscription a run that stops waits up to 20 s for Claude Code to exit before the next
  task starts; Stop now still ends it at once.
- A run's wrap-up line uses the first call's estimate, which the conversation outgrows; 'cost'
  improves the estimate, and the line follows.
- The subscription's stop has no live check in the cloud (no subscription token): it is on the
  owner's checklist, step 6.
- On the subscription the wrap-up reaches Claude Code only with a tool result (PostToolUse): a
  run whose next step is its final answer ends without it and is reviewed as usual.
- A paused run's lessons are recorded like any other run's (what it learned is true whether or
  not it finished).

## Alternatives considered

- Keep today's behaviour (option A): every effect above stays.
- Raise a running session's budget between tasks (option D) or inside a run (option E): not asked
  for; Continue starts the next session at once instead ('budget-resume').
- Anthropic's task budget (option F, beta): advisory, counts tokens not francs, documented for the
  API key only; later, as a measured trial.
- Pause on every run that heard the wrap-up, whatever it listed: a resumed run that finishes would
  be paused again and never reviewed.

## Amendment 2026-11-03 ('cost'): better estimates and caching

The owner's decision of 2026-11-02 on budgets ("Q3 yes") included better estimates and caching;
this builds them. The live checks of 2026-11-02 found one research task at USD 1.32, its
conversation (with the fetched pages) re-sent uncached on every turn (L-15), and plan and start
estimates about ten times what coder and tester tasks cost, so the Start dialog left out tasks
that would fit (L-22).

1. **The agent loop caches its conversation.** Every call asks for `cache: { system, tools,
   messages }`. The Anthropic adapter marks the last block of the last message (what is new is
   written) and the last block of the last user message before the last assistant message (where
   the previous call ended, so its entry is read exactly, whatever the API's 20-block lookback
   would find), beside the system and tools marks: at most four breakpoints.
2. **The pre-call worst case prices what the cache does, never below the bill.** The prefix the
   previous call of the run read from and wrote to the cache, while that call started less than
   five minutes less a 30 s margin ago (an entry lives five minutes from the start of the request
   that wrote or read it), is priced at the cache-read price; the rest of the input at the
   cache-write price (1.25 times input; below the minimum cacheable length nothing is written and
   the input price applies, which the write price covers); the output ceiling at the output
   price. With nothing expected from the cache the whole input is priced at the write price.
   Before, the whole input was priced at the input price on the premise that cache hits only make
   the actual cheaper, which a cache write disproves. The input counted is never less than the
   cached prefix plus what was added since. Every budget check (the hooks, this ADR's two-call
   reserve, the run cap) uses the same estimate and follows without a change.
3. **A long write gets its tokens the first time.** A run that can write files and names no
   output ceiling of its own may ask up to 16,384 output tokens a call, as far as its room allows
   and never more than keeps two calls within the fifth of its budget kept to wrap up, so a small
   budget keeps 4,096 and its reserve does not grow.
4. **Estimates start where the real model's work cost.** A task with no estimate of its own starts
   at a calibrated figure per specialist (`STARTING_ESTIMATES_USD_MICRO`, from the runs of
   2026-11-01 and 2026-11-02: coder USD 0.04, tester 0.06, research 0.50, ...), not half the
   registry's per-run cap (USD 1.50 for a coder). The plan model's guess is kept within 1.5 times
   of its kind's figure; the person's questions (a task for the person) cost nothing and keep 0,
   whatever the reply guessed. The learner's multiplier may go from x0.1 to x10 (was x0.25 to x4)
   and one pseudo-sample holds it (was five): a consistent error is within x2 after three tasks of
   the kind. A task with a run that stopped at a budget (`paused`, `budget_exceeded`) is no
   sample, also once its budget was raised or it was continued and it finished: a pause is a lower
   bound. The work's cost excludes the critic's reviews, which the session's review reserve pays.
   The live feed measures against the task's own estimate (ADR 0019's amendment of 2026-10-20; the
   composed hook had drifted back to the corrected figure) and reads the task's Run rows to leave
   out what the fold leaves out (`observeTaskRuns`), so a restart changes no figure; a call a
   credential stopped (`usage_limit`) is no sample either.
5. **The subscription's estimates.** The Agent SDK path prices its first call from the brief and
   Claude Code's own prompt (about 20,000 tokens) instead of the step cap, and each next call from
   the whole prompt the last one sent (cached) and its reply.

Alternatives considered: trimming page text once it was used (it rewrites the cached history, so
every later turn writes it all again; with the cache the text costs a tenth of the input price a
turn); the one-hour cache (twice the write price, for turns seconds apart); top-level automatic
caching alone (one moving breakpoint, read only through the 20-block lookback). Consequences: a
call can still cost more than its estimate if the provider drops a cache entry early, or a routed
provider moves a run to another credential mid-run (another cache); the next call's estimate
reads what happened. The calibration is Sonnet 5.5's; another model's prices move the cost, and
the learner corrects it per kind.

## Amendment 2026-11-08 ('budget-resume'): the work is saved in code, the next run continues from it, one card with Continue

The owner's decision of 2026-11-02 on budgets ("Q3 yes": code-side save with "where I stopped /
left to do", resume from it, a card naming the real limit with "Continue (CHF N more)" that
starts the next session at once, Cancel that sets the work aside and names the stuck tasks)
builds on the pause above. Before, the executor returned before any commit for every outcome but
done, so a paused run's files stayed uncommitted in the task's worktree; the next run's
`checkout -B <branch> origin/<base>` carried them over or, when main had changed the same file,
git refused and the task failed (Try again failed the same way); in a project's folder the next
task's snapshot took them in. The next brief said only "It paused at a budget"; the card offered
"Raise the budget" (a session that "tries again"), also at the month's cap where the started
session stopped at once; a session-budget stop filed nothing the first time (C-36).

1. **The work is saved in code.** A run that stops before its work is done (a pause; also a
   question for the person, a credential's limit and a stop, which left the same uncommitted
   files) leaves one commit on the task's own branch in its worktree, "Work in progress: <title>
   (paused at its budget)", with the run's "Where I stopped" and "Left to do" in the message;
   `refs/forerunner/wip/<task>` marks it. In a project's folder a pause is one commit of its own
   in the folder, so the next task's snapshot (and the session's commit at its end) does not
   take it in. A failed run's leftovers are set aside under `refs/forerunner/failed/<task>`, so
   the next attempt starts clean (W6-24).
2. **Pushed only when the person says so.** The project setting "Push unfinished work to GitHub"
   (`push_unfinished_work`, off by default: a push starts the repository's automatic checks and
   co-workers see the branch) pushes the work in progress to the task's branch too, through the
   same guard as every push (no Local only file ever leaves this computer, ADR 0113).
3. **The next run continues from it.** It checks out the task's own branch (never `-B` from the
   host), brings in what a person pushed to it and the base when it moved, by merging, never
   rebasing (ADR 0111's no-replay rule); a conflict files the existing rebase-conflict card, never
   a git error. In a project's folder the task's next run keeps its work in progress out of its
   snapshot while no later task built on it, so its review reads the whole work. The marker goes
   when the work goes to review, when the branch starts again from the base, and on a cancel.
4. **The next brief starts with "## Where the last run stopped"**: that its work is in the
   folder and it continues from it, its note, the files it changed and its to-do list, each
   quoted as data; a run that left no note (a tiny budget, a hard stop) says so and lists the
   files. A resumed run that ends with "Left to do: nothing" is reviewed, never paused again.
5. **One card per pause, at the first stop of any kind.** '"X" paused at its budget of CHF 0.40'
   (the real limit), "Done: ...; left: ..." from the run's note, and **Continue (CHF N more)**:
   the same amount again (the task's budget, the specialist's limit per run, the session's
   budget), at least the task's estimate, rounded up to whole CHF 0.01 so the button says what it
   adds; it raises the task's budget (or gives the session that
   continues it that much, for a stop at the session's budget) and starts the next session at
   once (`resumeWork` with `budgetUsdMicro`); and **Cancel task**. A stop at the session's budget
   pauses with the same card at the first stop and ends the session (C-36's count and its
   three-option card are gone). At this month's cap, the project's budget or the subscription's
   share there is no Continue: the card says where to change it (Settings) and when the month
   resets, and the task goes on by itself once that limit changed and has room (`wakeBudgetWaits`,
   before every scheduler tick): the person raised or removed it in Settings, or a new month
   began. Room alone is no change: a pause at an outer limit comes when the next call's worst
   case would reach it, which can leave the spend under its 80% line, and waking on room there
   started a session every tick that paused again at once (the review of budget-resume). A card
   filed before this change keeps its options.
6. **Cancel sets the work aside.** Cancel of a paused task (its row, its card, the chat) sets its
   work in progress aside (in a repository the branch goes back to its start and a pushed branch
   leaves the host; in a project's folder only while no later task built on it, else its files
   stay and the line says why); Undo, or Reopen later, brings it back as work in progress. The
   dialog and the answer name the tasks that will be stuck. The Cancel line is one place
   (`daemon/cancel-words.ts`) within 100 characters (W6-7); in a project linked to the person's
   own folder it says what the run wrote stays there (C-37); Undo of a cancel promises no session
   (C-30).

Consequences: a paused task's history shows its work in progress (and a merge of main) in its
pull request; the WIP and failed refs are local to the task's worktree and the project's folder.
Not built here: pricing Claude Code's `modelUsage` at each model's own price, and booking usage a
stopped run reports after its token was revoked (both still logged, as before).

## Amendment 2026-11-08 (the leftovers of wave 7, 'leftovers7-session'): a refused review pauses too

Point 5 said a paused run gets no critic and no failed try, but a review the budget refused was
still a verdict: when a task's run fit and its critic review did not (the project's budget, the
month's cap, the session's own), the critic made the refused run an `escalate` with the finding
"Critic review did not complete (budget_exceeded)", the retry ladder ran the specialist again,
each review was refused the same way, and the task ended on '"X" failed 4 times' with Try again /
Mark done anyway / Cancel task (bench, project budget USD 0.01: four coder runs, four refused
reviews).

1. **A review a budget refused before its verdict is no review.** The critic writes its Run row
   (`budget_exceeded`) and no Review or finding, and throws the refusal (`refusedReviewError`);
   a refusal after the verdict was recorded still completes the review, as before.
2. **The task pauses at that limit, as a run does.** The session moves it to `needs_human` with
   the limit's title, files point 6's one card (at the project's budget, the month's cap or the
   subscription's share: Cancel task and Open Settings, it goes on by itself once the limit
   changed; at the session's budget: Continue), says '"X" paused before its review: the
   project's budget of CHF 0.01 has no room for it.', counts no try and ends the session at a
   stop that ends sessions (the critic's own run cap is the session's budget). When the task goes
   on, its next session runs it again (it continues from its work) and the critic reviews it
   once.

Not built: a session that reviews a paused task without running it again (its run's result is
not kept for a later review); the run costs one more specialist call.

## Amendment 2026-11-08 (the leftovers of wave 7, 'leftovers7-web'): late usage and each model's price

What "Not built here" left above is built. (1) **Late usage is booked** (R-lateusage): booking
what a run already spent needs no live token (`EnforcementHooks.afterModelCall` books first,
checking only the token's signature, and checks the live token after, unless the run is already
stopping), so a message that arrives after Stop all revoked the run's token, or while Claude
Code winds down, reaches the ledger and the session's spend, and never allows a new call. A
killed run (the kill switch, a person's move of the task) still returns at once; what Claude
Code reports after that is read in the background for at most `SDK_STOP_WAIT_MS`, booked, and
added to the run's Run row. The task's own spent figure is not raised by it (the runner adds the
run's returned cost before the tail arrives). (2) **Each model at its own price**
(R-modelusage): a message is priced at its own model, and the result's `modelUsage` is booked
per model at that model's price, less what the messages already booked for it; the ledger row
names the model. A model the price table does not know is priced as the run's model.

## Amendment 2026-11-09 (the run-side leftovers of waves 12 and 14, 'leftovers7-tailrun')

1. **The tail reaches the task's spent figure (TR-13).** A killed run's late usage was booked in
   the ledger, the session's spend and the Run row, but the task's `actual_cost_usd_micro` was
   written by the runner from the row it read after the run returned, so the tail never reached
   it (and a late write would have raced that one). Both additions now go through
   `task.addCost` (one `UPDATE ... + ?` statement, as `session.recordSpend`): the runner adds the
   run's cost, `lateRunCost` adds the tail after the Run row. The task's spent figure equals the
   ledger's sum for the task.
2. **A review paused at a budget says the work is done (TR-14).** The card of a review a limit
   refused (point 6 of the amendment of 'leftovers7-session') carries `review_waits`, and its body
   says "The work is done; its review waits for room in the budget." instead of the run pause's
   "It stopped before it could say where it stood; its work so far is kept."
3. **Still not built: a review-only pass (TR-15).** When only the review was refused, the next
   session still runs the specialist again before the critic reviews (one more specialist call;
   at the task's own budget Continue may have to be pressed twice). What it needs: (a) the run's
   result kept for the review (summary, final report, changed files, PR and branch, web sources
   and search results, checks) on the specialist's Run row (`artifacts`, a `review_pending`
   entry, so no migration) with the head it reviewed (the branch's commit, or the project
   folder's commit of the paused work); (b) the runner, before `execute`, taking a task whose
   latest work run has an unconsumed `review_pending` entry, an unchanged attempt and an unchanged
   head, and going straight to `reviewTask` with that result, then clearing the entry whatever the
   verdict; (c) the executor preparing the review's workspace without running the specialist
   (`PrTaskExecutor` checks the branch out into a worktree; a project folder is already in
   place), since the critic's project checks and its tries run in that workspace; (d) a restart
   test (compose twice: the review-only pass after a restart, the model-call log showing one
   specialist call in all). A changed head or attempt falls back to today's rerun.

## Amendment 2026-11-09 (wave 15, the run side: 'w15-run')

1. **One rule for the write cap and the cut-off retry (W15-13; amends point 3 of the 'cost'
   amendment and U-085).** Live check 2 found a CHF 0.20 coder told "about a fifth of this task's
   budget is left" after spending CHF 0.05, pausing with nothing written (RUN-1), and a CHF 0.48
   research run paying for a reply that was thrown away (F8). The write cap was a flat tenth of
   the run's cap on every call (on Sonnet 5.5 the 4,096 floor for any run under about USD 1.70),
   so the first long write was cut; the cut reply, its complete `write_file` calls included, was
   discarded; and the retry asked four times the limit with no room check and kept it as the
   floor of every later call, whose worst case then passed the line. Now a file-writing run's
   call and the call after a cut are paid only from the money below the run's wrap-up line, as
   web search is (ADR 0107's amendment of 2026-11-08), after the call's searches: once the first
   call fixed the line, the cap is fitted to `line - spent - searches`, so a larger cap never
   brings a wrap-up the floor would not. The first call keeps to half the fifth kept to wrap up,
   since its own worst case fixes the reserve ("a small budget keeps 4,096" holds for that call
   only). The raised limit is the retried call's only. A cut reply's complete tool calls before
   the cut one are kept and run (a cut call never runs; a reply with server blocks goes back only
   whole, so nothing of it is kept), and the next request says the cut call did not run; when the
   money below the line cannot raise the limit, it says to send less in one reply. After the
   wrap-up the reserve pays, as it does every call of a run that finishes.
2. **"Left to do" counts only what the criteria still need (W15-14; amends point 5).** A
   researcher that heard the wrap-up and ended with "Left to do: - Nothing for the acceptance
   criteria. - Optionally, add a section to answer.md" was paused at its budget with its work
   done and no review (live check 2, F4): `parseHandoff` took any line but a bare "nothing" as
   an item. "Nothing"/"none" with what it is about (the criteria, the brief, the task) or with a
   reason that says it is done is nothing, and an optional extra goes to the handoff's
   `optional` notes, never a reason to pause; "Nothing works yet" or "None of the tests pass"
   stays work, and so does a "nothing" that goes on to name work ("Nothing - but the README is
   incomplete", "Nothing in the task works yet") or a hedge alone ("Maybe fix the failing
   build"). The wrap-up and the brief's line ask for only what the criteria still need, as a
   list, or "nothing", with no optional extras.
3. **Searches near the line (W15-15; amends the 'web-search' note in ADR 0107).** A run is no
   longer offered fewer searches call by call as it nears its line: its fixed offer stands while
   the money below the line covers it whole, then goes for the rest of the run (ADR 0107's
   amendment of 2026-11-09, point 2).
4. **The wrap-up's words say what is true (W15-16; amends points 3 and 4).** The wrap-up comes
   before the step that could take the run past its line (its spend plus that step's worst
   case), so on a small budget it can come early: the log said "at CHF 0.07 it is told to wrap
   up" and the run was told at CHF 0.02, and the model heard "About a fifth of this task's budget
   is left" with 87% left (live check 2, F4). The start line now reads "This run may spend CHF
   0.15: before a step that could take it past CHF 0.07 it is told to wrap up, keeping a reserve
   of CHF 0.08 to finish.", the told line "Told the researcher to wrap up: it spent CHF 0.02 of
   CHF 0.15, and its next step could take it past CHF 0.07.", and the model hears "Wrap up now:
   this run has used 15% of what it may spend, and its next step could take it past the share
   kept to finish. Start nothing new, ..." (`wrapUpText`, worded when it is sent; the share is of
   the run's cap, which on a continued run is what is left of the task's budget; the brief's line
   says "If Forerunner tells you to wrap up"). The trigger itself is unchanged. An amount under a
   centime in these sentences and in the pause and stop sentences reads "less than CHF 0.01".
5. **A stopped run teaches the estimates nothing (W15-19; amends point 4 of the 'cost'
   amendment).** After Stop now the task goes back to Ready, but the runner's task.finished hook
   fed the stopped call's partial cost to the live learner, so the plan card and the Start dialog
   gave other figures for the same task until a restart, whose fold takes finished tasks only,
   moved them back (live check 2, RUN-2). A stopped call (`killed`) is no sample, and a task whose
   stopped run no completed run followed is none in either feed; once a later run completes the
   task, the stopped run's cost counts in its sample.
6. **One figure per task, live (W15-20, W15-21; amends point 1 of the 'leftovers7-tailrun'
   amendment).** The Tasks row and the drawer showed the work's cost while Costs > By task showed
   the ledger's, the critic's reviews included (live check 2, RUN-3), and a running task read CHF
   0.00 until its run ended (RUN-4). `actual_cost_usd_micro` stays the work-only figure the task's
   budget counts; the screens show `TaskView.spent`, the ledger's figure for the task, so the row,
   the drawer and Costs agree. Each model call's cost reaches the task and its Run row as the call
   ends (the rest at the run's end, no double count), and a spend increment does not bump the
   task's version, so a person's action during a run never fails on it.

## Amendment 2026-11-09 (wave 15, 'w15-review'): the review-only pass (TR-15) is built

Point 3 of the amendment of 'leftovers7-tailrun' is built as it designed, for a review refused at a
budget and, the same class, for one a credential refused (live check 2, RUN-6: after the project's
budget was raised the writer ran again before the waiting review, although the card said the work
was done).

1. **The run's result is kept** on its Run row (`artifacts`, a `reviewPending` entry; no
   migration): the attempt, the specialist, its summary and report, the changed files, the pull
   request and branch, the site rule it ran under and the search results it saw; the pages it read
   are kept on the row with their text (`reviewSources`, ADR 0107's amendment of this day). The
   head is the work itself: a hash of the changed files as they are in the task's workspace, so a
   session's commit at its end (a project's folder) is no change, and any edit of those files is.
2. **The next session reviews it without a run** while the attempt and the hash are unchanged and
   the executor can make the workspace ready (`prepareReview`: a repository task's worktree back on
   its branch, nothing fetched or pushed; a project's folder in place). The entry is cleared when
   the pass takes it, whatever the verdict; a review refused again keeps a new one. The log has no
   start or finished line for the specialist; the critic's verdict is the session's line for it.
   In a project's folder the critic's diff is the task's files since its last snapshot.
3. **Anything else falls back to today's rerun**: another attempt, a changed file, a worktree that
   is gone or on a branch git cannot check out, a project linked to a folder on the person's own
   computer (its executor offers no `prepareReview`).

The card's "The work is done; its review waits for room in the budget." (TR-14) is now true:
the specialist does not run again for a review that waited.

## Amendment 2026-11-09 (run C, 'd1109-oversize-start'): a task larger than one session runs anyway

The owner's D4 of 2026-11-09 ("it should get a warning, but it should get done anyway"; ADR
0115) changes the U-040 cut this ADR's budget stops sit beside. Before, a task whose figure alone
was more than the session's work budget was left out of every plan (W6-23: the session that had
only it ended with "Nothing could run: ... Start a session with a larger budget.", and the Start
dialog and `POST /sessions` refused it). Now `cutPlanToBudget` returns the first such task apart
and the runner takes it after the work that fits, with what is left of the work budget (at least
a fifth); its run is capped by this ADR's rules unchanged (the task's own budget left, else its
specialist's limit per run; the session's work budget left, the review reserve kept), so it
reaches this ADR's pause at the session's budget: its work kept as a commit of its own and one
card whose Continue goes on from it. The next run of such a task is planned at what is left of
its estimate after the work its paused runs kept (`estimateLeftUsdMicro`, ADR 0115 point 4),
the same condition under which its brief starts with "## Where the last run stopped" (point 4
above). The learner still takes no sample from a paused task (the cost amendment). W6-23's
question of a card for a task that never ran is closed: it runs.

## Amendment 2026-11-15 (run L3, 'l3-handoff-checks'): done work is reviewed, and the pause card lists its items whole

Live check 3 (2026-11-15, the real model on wave 15's code) found the W15-14 rules of the
amendment of 'w15-run' (point 2) too narrow, and the card's words cut.

1. **A "nothing" for the criteria with a reason after it is nothing, and what follows it is a
   note (L3-research-1; amends point 2 of 'w15-run').** A researcher that heard the wrap-up ended
   with "Left to do: - Nothing is needed for the two criteria: each listed page gives its address
   and was opened. - The list isn't exhaustive. Pages I didn't open ... may also mention hint."
   and was paused at its budget with a card that asked for CHF 0.15 more ("listed 2 things left
   to do"); no critic read the finished work, and Continue spent CHF 0.15 on what the criteria did
   not need. `parseHandoff` read a line as nothing with what it is about OR with a reason, never
   both, and judged each item alone. Now:
   - a "nothing" with what it is about may go on with a reason after punctuation ("Nothing for
     the criteria; both are met."), and a criterion may be named by its number ("Nothing for
     criterion 1."); a reason that names work still keeps the line an item ("but", "except",
     "not", "still", "missing", "fails" ...: unchanged), and after what it is about only
     punctuation or the end of the line may follow ("Nothing in the task works yet" stays work);
   - a "nothing" about the whole set ("the criteria", "the two criteria", "the brief", "the
     task", "all criteria are met", "every criterion"; not "criterion 2" or "the first
     criterion") makes the list's other items that name no criterion notes (`optional`): a
     caveat, an observation or what the run did not cover is for the critic or the run that
     continues, never work left. An item that names a criterion stays work, and a bare
     "nothing" moves nothing.
   The run then goes to its review, as point 2 already says for "nothing", and the critic judges
   the criteria with the report (the notes included) as data.
2. **The pause card lists its items whole and agrees with the session on what was spent
   (L3-research-2; amends budget-resume's card words).** The card read "Done: I opened six MDN
   pages ... Two pages define hint:…; left: Nothing is needed for the two criteria: each listed
   page gives its…, The list isn't exhaustive. Pages I didn't open, such as popovertarget…." (its
   note cut at 160 characters, each item at 80, run together into one sentence), and its title
   and notification said '"Search MDN …" paused at its budget of CHF 0.15' beside the session's
   "paused before its budget of CHF 0.15 ran out: it spent CHF 0.09". Now the card keeps the note
   and the items whole as the handoff bounds them; a run that heard the wrap-up is titled '"X"
   paused before its budget ran out' (the specialist's limit per run and the session's budget
   likewise), the body's first sentence says what it spent ("It spent CHF 0.09 of its budget of
   CHF 0.15."), and the note's first sentence and each item left are listed under "Where it
   stopped" and "Left to do" (three, then "and N more"). A hard stop keeps '"X" paused at its
   budget of CHF 0.15'. The session's result and the Sessions list say "paused before ... ran
   out" for such a run too.

   Review of 'l3-handoff-checks' (2026-11-15): the session page's "Tasks in this session" row
   reads "Paused before its budget of CHF 0.15 ran out" for such a run, as the result right under
   it does, and the chat's facts of the last session say 'Paused: "X" before its budget of CHF
   0.15 ran out' (both said "at" beside "before"); a hard stop keeps "Paused at ...". The near
   siblings of point 1's line read as nothing too: a reason after a full stop ("Nothing is needed
   for the two criteria. Each listed page gives its address and was opened."), "to meet" or "to
   satisfy" the criteria, and "No further work is required to meet the acceptance criteria.";
   "though" and "although" name work, as "but" does.

## Amendment 2026-11-15 (run L3, 'l3-money-screens'): the budget line says what the budget counts, and the drawer's run line follows the spend

Two lines of point 6 of the wave 15 amendment ('w15-run', W15-20 and W15-21), after live check 3:

1. **The row's budget line names the figure the budget counts (L3-run-3).** Point 6 moved the
   Tasks row's cost to `TaskView.spent` (reviews included) and kept `actual_cost_usd_micro` (the
   work only) as what the task's budget counts, but the line under the cost still read "of CHF
   0.20 budget". After a review the row read "CHF 0.13 of CHF 0.20 budget" while the run's own
   line said "This run may spend CHF 0.11": the row suggested CHF 0.07 was left when CHF 0.11
   was. While the cost reads the same as the work's figure the line stays "of CHF 0.20 budget";
   once they part it reads "CHF 0.11 of CHF 0.20 budget left; reviews are not counted", from
   `TaskView.cap` (the budget less the work, the run's "This run may spend" figure), or "CHF 0.20
   budget used up; reviews are not counted" when nothing is left. Its tooltip: "Runs of this task
   stop when the work's spend reaches this budget. The critic's reviews are not counted in it."
   The row's cost stays `spent`, so it still matches Costs > By task. Making the task's budget
   count the reviews too is an engine change the owner has not asked for; it is not made here.
2. **The drawer follows the spend through its re-read key (L3-run-4).** A spend increment does
   not bump the task's version (point 6), and the drawer read `GET /tasks/:id` again only when
   the version or the status moved, so its run line kept the figure it read at open ("Running ·
   CHF 0.01" under "spent CHF 0.06"). Its key now also holds the row's `spent` and the Tasks
   tab's polled latest run of the task (its id and cost), since the task's spend and its run's
   cost are two writes: the run line follows each call at the tab's pace (its 5 s poll and
   `project.changed`), with no Loading line, and the version a Stop is sent with stays the one
   the drawer read.

## Amendment 2026-11-15 (run C, C2, 'd1109-oversize-pause'): the wrap-up's words, the kept work's check, the next Start and no loop

The owner's D4 ("wrap up in an organized and error free way such that the work can be continued
in the next run") and answer 5 ("be able to wrap up and continue next time").

- **Point 3's words and the W15-16 wording.** The wrap-up the model hears (`wrapUpText`) and the
  brief's line (`WRAP_UP_BRIEF_LINE`) now say what a good wrap-up leaves: finish the step it is on
  and start nothing new; what it changed builds and runs; a change it cannot finish is undone or
  kept out of use; "Where I stopped:" says what is done, anything half done with its file, and
  any caveat or what it did not cover; "Left to do:" has only what the criteria still need, the
  next step first. The trigger, the line, the reserve, `WRAP_UP_MARK` and `parseHandoff` stay.
- **Point 5.** A paused task is still reviewed only when its work is done. After a pause that
  changed a code file, the project's own checks run once on the kept work in the task's sandbox
  (no network, no model, nothing booked; their output redacted and kept on the Run row as data).
  The card, the result and the next brief say whether they pass; a failing check never reverts,
  hides or reviews the work.
- **The budget-resume amendment's points 4 and 5.** Continue at the session's budget asks for at
  least what lets the estimate left fit the next session's work budget; a pause at a session's
  budget (or at the specialist's limit as its session's last pause) with progress is also taken
  by the next session's start, its card closed as that start went on with it; a pause at the
  specialist's limit with progress goes on at once in the same session while a fifth of the work
  budget is left. A pause that got no further than the last (the same kept work, no shorter list)
  files a card that asks, with a note on Continue, and is never made ready by itself: the wake at
  an outer limit leaves it out and, once the limit has room, files one question card for the same
  pause instead. Cards filed before this amendment read and answer as before.

## Amendment 2026-11-16 (ADR 0118, d1109-starts-engine S-3): a raised or reset limit prepares the paused task

The owner's decision D6 of 2026-11-09. Continue (CHF N more) on a pause's card is the person's
start and starts a session at once, as before. A paused task woken by a raised budget, a raised
monthly cap or a new month is ready again and prepared, not started: it joins a running session if
its promise has room, else it waits for the next Start ("Ready again once you raise the monthly
cap in Settings, or on 1 December; it runs at your next Start."; the row's detail "Ready again
once that limit is raised or resets, for your next Start; or cancel it.").

## Amendment 2026-11-16 (ADR 0119, d1109-selftasks-run): the task check stays inside the budget

A task check's call is booked in the session's spend and is made only when its cap fits the room left after the session's promise; it is never made past the wrap-up line, and the tasks it adds join only by the admit rule.

## Amendment 2026-11-16 ('d1116-budget-all'): a task's budget counts its work, its reviews and its fixes

The owner's answer of 2026-11-16 to "should a task's budget count the critic's reviews?": "yes it
should count critics reviews, and fixes." A task's budget counts one figure, what the task costs:
its work runs, every call of the critic's reviews of it (a call Stop now cut off included), and
every fix after a send-back. This amendment replaces the 'cost' amendment's point 4, last
sentence; the 'w15-run' point 6's "`actual_cost_usd_micro` stays the work-only figure the task's
budget counts"; for a task with its own budget, the 'leftovers7-session' point 2's "(the critic's
own run cap is the session's budget)"; and the 'l3-money-screens' point 1. Point 7 (the session's
fifth kept for reviews) stays.

1. **One figure (BA-1, BA-2).** Each critic call's cost is booked on the task as it ends
   (`task.addCost`, no version bump), on the session and in the cost ledger with the task's id,
   once. `actual_cost_usd_micro` equals the ledger's sum for the task. Migration 0010 raises the
   figure of every task written before to its ledger's sum (data only, never lower).
2. **The review stops at what is left (BA-3).** A task's review may spend at most its budget
   less its figure (`TaskReviewRequest.budgetUsdMicro`; the critic's token budget is the smaller
   of its own and the task's). A refusal names the task's budget ("task_budget"). A review that
   cannot start (what is left is below one critic call's floor, `reviewCallUsdMicro().floor`)
   does not start: the task pauses with its work kept, its card names the estimate the review
   needed, and Continue runs only the review (the review-only pass, W15-27), also after a restart.
3. **The room rule, the task's twin of point 7 (BA-4).** Each work run, a fix after a send-back
   included, keeps room in its task's budget for the review that follows it: R + W, R the review
   part of the task's estimate, W one critic call's worst case at its review tier
   (`CriticPort.reviewCallUsdMicro`). The room is kept only when it is at most half of what is
   left; else the work runs with all that is left (the owner's "it should get done anyway") and
   its review waits for Continue if it does not fit. The run's start line, its pause sentence and
   its card say what is kept ("This run may spend CHF 0.20 (CHF 0.04 of the task's budget is kept
   for its review): ..."; "It spent CHF 0.56 of its budget of CHF 0.80, keeping CHF 0.10 for its
   review."), never when nothing is kept. The run's cap source follows its own cap.
4. **One Continue is enough (BA-5).** A task-budget card stores what the task needs beyond what
   is left (`needs_usd_micro`: a work pause, its estimate left plus W; a review that waits, R plus
   the refused call's worst case), and Continue gives the larger of it and the same amount again.
   The button still names what it adds; nothing is added beyond it.
5. **The screens (BA-9).** The Tasks row, the drawer and Costs > By task show that one figure
   (every ledger row of each task now in the project, `costLedger.byTaskOf`, so a task Make one
   project moved keeps its whole figure); the line under it reads "of CHF 0.20 budget", or "CHF
   0.20 budget used up" once nothing is left, with the tooltip "Its work, the critic's reviews
   and any fixes all count. The task pauses at this budget and keeps its work." The Costs total
   and its other buckets stay the project's own.
6. **What stays out.** The session review, the task check, the critic's lesson reviews and
   monthly check, planning and chat are the session's or the project's spend (no task id); the
   critic's checks and tries, the kept-work check, rebuilds and the merge step book nothing.
   Redo, Try again and a conflict card's Redo keep the task's figure; a Redo with nothing left
   pauses before it runs with one card and Continue.

No budget, wrap-up line, monthly cap or plan-share cap is passed: every call is still checked on
its worst case before it is made. Tests: `packages/runtime/test/task-budget-all.test.ts`,
`task-budget-room.test.ts`, `packages/critic/test/review-price.test.ts`, the session review's,
the estimates', the state suite's `byTaskOf` and the UI's "d1116-budget-all, run C" cases.

## Amendment 2026-11-16 (d1109-cred-engine, [ADR 0120](0120-which-claude-does-the-work.md))

A run its Claude credential stopped keeps its work like a paused one, and the run that continues
it is briefed from it ("## Where the last run stopped", `whereTheCredentialStopped`), never as a
failed attempt.

## Amendment 2026-11-22 (l4-selftasks-check, run L4: a small task's review fits its own budget)

The owner, 2026-11-16: a task's budget counts "critics reviews, and fixes". Live check 4 (LC-C30)
found a README task with a budget of CHF 0.08 doing its work for CHF 0.02 and then pausing before
its review, because every review call asked for 8,192 tokens out (USD 0.08 on Sonnet) whatever
was left. With the session lead's D-L4-8: a review its task's budget caps sizes each call to the
room, from 8,192 down to 2,048 tokens out; the floor below which a review is not started (and none
of its checks runs) is its first call's whole price at 2,048 tokens out. Nothing passes the task's
budget, the session's budget, its wrap-up line, the monthly cap or the plan share: the hooks'
precheck stays the backstop. The plan card warns, in the Start dialog's words, for a task whose own
budget is below its estimate with its review.

Dated note, 2026-11-22 (the review of fix/l4-selftasks-check): a review at effort max (a tier 3
review, or tier 2 raised by the effort slider) is never sized down, its first call asking for
8,192 tokens out at least, so its floor is the first call's whole price at 8,192 tokens out. Priced
at 2,048, a tier 3 review whose room lay between the two prices started, ran its checks and wrote
a critic Run row before its first call was refused.

## Amendment 2026-11-22 (l4-money-pause, run L4: a paused or capped run is read right)

Live check 4 (2026-11-17, the real model) found three ways a pause was read wrong.

1. **Nothing is nothing** (L4-money-101). The researcher's report after its wrap-up ended "Left to
   do: nothing the criteria require." and the run was paused with "one thing left to do", asking
   for CHF 0.40 more. Point 5's parse now reads a "nothing" with a relative clause that names what
   needs it ("nothing [that] the criteria require", "nothing that the brief still needs") as
   empty, and ends the patching one live phrasing at a time (W15-14, L3-research-1, LC-C7) with a
   general rule: a one-clause Left-to-do line that starts with "nothing" or "none", names the
   whole set of criteria, the brief or the task (never one criterion), names no work ("but",
   "still", "fails" ...) and says no state of the work ("Nothing in the task works") is an empty
   list. The wrap-up and the brief's line ask for "only the word nothing when they need nothing
   more". The trigger, the line, the reserve and the save-only rule are unchanged.
2. **A session ends at a pause only when it cannot take more work** (L4-money-102; option C, the
   owner's "the session keeps its promise and spare budget isn't wasted"). Point 6's "a pause at
   the session's budget ends the session" read every pause whose run was capped at the work
   budget left as the end: a larger task's clean wrap-up at CHF 0.23 of a CHF 0.32 work budget
   ended the session, said "the budget is used" on three screens, and left the tagline task after
   it (about CHF 0.06) for the next session. Now such a pause ends the session only when a call
   was refused at its cap, it takes no new work, or the room left is less than the smallest task
   after the larger one; then it names no budget stop unless the spend reached the work line. With
   room left, the re-plan takes the tasks after it that fit. The work budget, the review reserve,
   the wrap-up line and its card are unchanged; nothing passes the work budget.
3. **A run's cap includes what the outer limits still allow** (L4-money-103; the owner's D4, "No
   limit is passed", and point 6). Points 4 and 7 capped a run at its own cap and the session's
   work budget left; the project's budget and the month's cap only refused a call. Under a project
   budget of CHF 0.06 the writer's start line said "This run may spend CHF 1.20" and the run was
   then stopped there with no wrap-up. Now what the project's budget and the month's cap still
   allow, at their stop lines, caps the run when it is smaller: its wrap-up line, its reserve and
   its start line ("This run may spend CHF 0.06, the rest of the project's budget: ...")
   follow it, and the review's room is kept inside it as BA-4 keeps it inside a task's budget,
   when it can hold both. The plan share stays a credential's stop (ADR 0120). Every call is
   still checked against every cap before it is made.

Note 2026-11-22 (review of l4-money-pause): under an outer limit the start line has words of its
own, short enough to stay whole in the session log (200 characters) with every figure, the
review's room included: "This run may spend CHF 0.20, the rest of the project's budget after
CHF 0.04 for its review: it is told to wrap up before a step that could pass CHF 0.16, keeping
CHF 0.04 to finish." The first wording ("what is left of the project's budget less the CHF 0.04
kept for its review: before a step that could take it past ...") ran to about 210 characters and
the session page cut it before its reserve.

## Amendment 2026-11-22 (l4c-workstate, run L4: a line that says work remains is work)

The review of l4-money-pause probed point 1's general rule and found that it read a Left-to-do
line that says the work is not done as an empty list: "Nothing the task requires has been tested",
"Nothing the brief asks for is tested", "Nothing the criteria require is in the repository" and
four more. Such a line named the whole set, and the rule's list of work states knew only a few
verbs, so the task went to its review instead of pausing, and its Continue card never came. The
same probe found two older siblings of the same kind: a reason after punctuation was never read
("Nothing for the criteria: tests and docs remain" was nothing since L3-research-1), and any words
could stand between "for", "in" or "to meet" and what the line is about ("Nothing in the code
works for the task" was nothing since W15-14).

Point 5's parse now leans to the safe side: only a line that clearly says nothing is left is an
empty list, and when unsure a line is work left. Ending a task early closes its Continue; a pause
only asks the person once more. So:

1. The general rule is a closed form, not a whole-set line less a list of work states: "nothing"
   or "none", words that say left ("else", "more", "is left", "is needed", "to do"), what it is
   about (a preposition and the whole set, or a relative clause such as "the criteria require"),
   at most one more of those words or "remains", and nothing else. Any other word ("tested",
   "ready", "pending", "in the repository", "untested") makes the line work. What it is about
   says nothing of it is left on its own only when its verb says what the set needs ("require",
   "ask for") or its preposition what the line is for ("for", "to meet"). A verb that only says
   what the set holds ("lists", "covers", "names", "included") or a place ("in", "on", "from",
   "against") needs a word that says left: "Nothing the brief lists is outstanding" is nothing,
   "Nothing the brief lists", "Nothing on the task" and "None in the brief" are work. A line that
   starts "none of" or "nothing of" is never this form ("None of the deliverables included").
2. The words between the preposition and what a line is about are a closed list ("the", "this",
   "the task's", "acceptance", "the scope of" ...).
3. A reason after punctuation counts only when each of its parts, split at punctuation and
   "and", is a closed form that says the work is done, whole: a state ("both are met", "notes.md
   is written", "each part of it was checked", "all met", "complete"), a subject that does it to
   all of it ("hosts.md covers each of them", "each listed page gives its address", "I checked
   each one"), "all tests pass", or that nothing is left ("nothing remains", "so nothing is
   left", "no work left", "no outstanding items"). A part with a qualifier or a hedge ("mostly",
   "half", "80%", "some", "two of the three", "only", "a draft", "the main parts", "probably",
   "seems", "I think"), an exception or a condition ("apart
   from", "other than", "save for", "bar", "minus", "without", "once", "after", "when", "if",
   "until", "unless", "as soon as"), a future ("to be", "will", "can", "next", "later",
   "awaiting", "to add"), work still to come ("remain", "pending", "left", "need to", "then"),
   "nothing" or "nobody" as what is done, or an order ("check that all are met") is none of these,
   and anything else is work too. So a "nothing" about the whole set makes the other items notes
   only when its reason passes this form.
4. The items under a heading line that reads as nothing ("Left to do: nothing the criteria
   require.") are read as under a "nothing" item: a note beside a whole-set "nothing", work beside
   a bare one. Before, they were dropped.

Corrected on 2026-11-23 (fixup-l4c-workstate, the review of l4c-workstate). Point 3 first said a
reason counts when it "says the work is done and names none still to come", and the code read
that with a done word and a list of words to refuse, the shape this amendment set out to end:
"Nothing for the task: mostly done", "... done apart from the tests", "... done once the tests are
added" and "... the code is written, docs next" read as nothing, and such a line made the next
item, real work, a note. Removing the list of work states had also removed its "none of" guard,
so "None of the deliverables included" read as nothing (it was work before). Points 1, 3 and 4
are now as above.

Every phrasing the earlier points read as nothing (W15-14, L3-research-1, L4-money-101's live
line, the bench stand-in's note line) still is. The trigger, the line, the reserve and the
save-only rule are unchanged.

## Amendment 2026-11-30 (w8-journey, wave 8: the review pause's log line as it reads)

Point 2 of the review-refusal amendment above quotes the log line of a review a budget refused as
'"X" paused before its review: the project's budget of CHF 0.01 has no room for it.'. Since
w8-l4-leftovers (L4i-left-31: one state, one wording) the line is `reviewPausedWords`
(`session/budget-pause.ts`): '"X" is done; its review waits for room in the project's budget of
CHF 0.01.', as the task's row and the session's status say. The rule is unchanged: the task waits
at that limit, no try is counted, and the critic reviews it once when it goes on. The user guide
and `docs/maintainers/runtime.md` quote the line as it reads (w8-journey, W8b-left-42).

## Amendment 2026-12-13 (F8: Continue carries what every stopped run did)

The owner's real project (10 Dec 2026, U-103): a research task read about 20 pages, stopped at its
budget with nothing written, and Continue started a run that read the same pages again and stopped
the same way. The brief of the run that went on carried only the newest stopped run's note and
files: after a hard stop (no note, no file) nothing at all, never the pages any run had read, and
nothing of the runs before it.

"## Where the last run stopped" (and its credential sibling, ADR 0120) now carries what every run
that stopped since the task last finished did, read from their Run rows only (a restart changes
nothing): the newest worker runs back to the last one that completed, the stopped ones among them.
A run that left no note gives its last words instead (its report, at most 600 characters, as
data), and "Read the files it changed" is said only when it changed some. The runs before it give
their notes or last words (once each, at most three) and the files they changed. Then, inside the
untrusted-data envelope, the pages they read (once per address, with the title and the parts read;
at most 30, the rest counted), the pages they could not read and why, and their searches (each Run
row now keeps them, `webSearchQueries`), followed by one line: "Read a page again only for a
passage you need, and write the answer file from what you already found." A run that finished the
task starts the list again.

Unchanged by this amendment: the wrap-up line and the reserve (the next amendment, of the same
day, changes those), when a run pauses, the card and its Continue, and the note the person types
with it (it still reaches the brief as the queued note that names the task).

## Amendment 2026-12-13 (F7, task Q of the real project: the reserve follows the run's context)

Point 3 fixed the reserve at the first call: the larger of a fifth of the cap and two first
calls. A research run's steps get dearer as it reads, since each one sends everything read so
far, and the reserve did not follow. Task Q (2026-12-12, the researcher on Sonnet 5.5): a task
budget of CHF 0.48 with CHF 0.11 kept for its review, so a run cap of CHF 0.36 (about USD 0.45),
its line at CHF 0.27 and a reserve of CHF 0.08. It read about twenty pages and its context grew
to about 77,000 tokens. Its sixth call, the wrap-up, read nothing from the cache and wrote
77,312 tokens to it (ADR 0107's amendment of today: it was also the call that dropped the search
offer), and cost USD 0.2030, twice the reserve. The run "stopped at its budget ... after spending
CHF 0.36", the Inbox card said "It stopped before it wrote anything.", and Continue did the same.

1. **The reserve is at least two steps at today's size.** `SessionBudget.precheck` takes the
   next step's worst case (`stepEstimateUsdMicro`; the loop's call at its usual output cap, 4,096
   tokens unless the run sets another, priced as point 2 says; the Agent SDK path's per-turn
   estimate) and decides the wrap-up at `lineAtStep`: the cap less the larger of the reserve
   fixed at the first call and two such steps. The call whose spend plus worst case passes that
   line brings the wrap-up, once, on both drivers. The reserve never shrinks below the first
   call's; the save-only rule (point 4) and the start line are as fixed at the first call. A
   helper's share stops at the line as it stands (`wrapUpLineNow`).
2. **The step is priced as the later calls will read the cache**: the previous call's whole
   prefix counts as cached, whatever happened to the entry. The steps after a drop, or after a
   pause long enough for the entry to expire (the loop counts four and a half minutes), write the
   cache once and read it again; pricing the reserve's two steps with nothing cached would put
   the wrap-up on the drop itself, or keep most of the cap after a slow tool. The call itself is
   still priced as the cache stands: the call that drops the search offer, and the first call
   after the entry expired, are priced with nothing cached, and the offer goes while the drop
   still fits below this line (ADR 0107's amendment of today). The review of the first fix found
   the reserve priced with nothing cached after a page read of five minutes: the run (cap
   USD 0.45) kept USD 0.33, 73% of its cap, and heard the wrap-up on its fourth call, where
   without the pause it kept USD 0.19 and heard it on its sixth (`loop-research-budget.test.ts`,
   "a page read that takes five minutes"). Now the pause moves the wrap-up by at most one call,
   since the call after it rewrites the cache, and the run keeps no more than without the pause.
3. **The words.** The start line names the least it keeps: "This run may spend CHF 0.37 (CHF
   0.10 of the task's budget is kept for its review): before a step that could take it past CHF
   0.29 it is told to wrap up, keeping at least CHF 0.07 to finish." Under an outer limit:
   "...: it is told to wrap up before a step could pass CHF 0.96, keeping at least CHF 0.24 to
   finish." (shorter by "that", so every form stays within the session log's 200 characters).
   The wrap-up line names the line that applied (`wrap_up_sent` carries it) and, when its reserve
   is more than the start line said, that reserve: "Told the researcher to wrap up: it spent CHF
   0.16 of CHF 0.37, and its next step could take it past CHF 0.21, keeping CHF 0.15 to finish."
4. **What it costs.** A run whose steps are large wraps up sooner, and the worst case of a step
   counts its whole output cap (USD 0.04 on Sonnet), so the reserve is often more than the run
   uses. Replayed through the composed runtime with the prompt-cache and web-search stand-ins
   (`budget-pause.test.ts`, "F7"), task Q's shape now wraps up at CHF 0.16 of CHF 0.37, reads 17
   pages instead of 20, writes its file and is reviewed: CHF 0.26 for the run, every call within
   its worst case. Before, the same replay spent CHF 0.37 (more than its cap) and wrote nothing.

## Amendment 2026-12-14 (U-111, step 3 'step3-overview'): what the row offers, and the kept review's words

1. **A pause at an outer limit is not answered.** The card of a task paused at this month's
   cap, the project's budget or the subscription's share offers only **Cancel task**, with
   **Open Settings** (`outerLimitHold`). The Tasks row offered **Answer**, which opened that card
   (W8j-lce-captask-answer). The row's blocker now carries the card's Settings link
   (`TaskDisplay.blocker.settings`), and the row and the drawer offer **Open Settings** ("Opens
   Settings, where you raise the limit that paused it.") and **Cancel**. A pause at the task's own
   budget, whose card offers Continue, keeps **Answer**.
2. **The review-only pass says so after Stop now.** A task whose review was cut by Stop now (or
   whose push was) keeps its work for the review-only pass (amendment of 2026-11-09). The stop's
   log line and the session's result now say it in the restart's words ('It keeps its work on
   this computer; your next Start reviews it without running it again.'), from the same check
   the next Start uses (`reviewWaitsFor`), instead of "It is ready again." and "is ready to
   continue" (W8j-lce-stopkept-words). The line stays within the log's 200 characters: a long
   title is cut first.

## Amendment 2026-12-21 (U-116, R0-16 'fix/s4-eighty'): at an outer limit's 80% line no new task starts

Context: spec I.5 says "At 80% of a cap: finish the current task, no new work." The caps
checker decided `finish_current` at 80% of this month's cap, the project's budget and the
subscription's share, but only the agent loop heard it: it raised a warning ("finish the
current task, start nothing new") on its in-process event bus, where nothing listened, so no
log, stored event or screen showed it. The session runner took its next task, since it read only
the session's own line. The session ended Done and the money ran on to the cap's pause. The
step-4 plan found it (R0-16) and the owner chose route (i): new tasks wait at the line, rather
than route (ii), changing only the words.

1. **The line is read at every task boundary.** A model call that meets the month's, the
   project's or the share's 80% line notes it on the session's budget. Between tasks the runner
   reads the month's cap and the project's budget again, with nothing cached and no estimate, so
   a limit raised meanwhile counts at once and a line passed by another session's spend is seen
   too. The share has no reading between runs: a line its calls met holds for the session. A
   limit at or past its cap is not a line: the next task starts and its first call meets the
   cap's pause (point 6 and the amendment of 2026-11-08), as before. While the month or the
   project is at or past its cap, no line is read at all: the cap that binds speaks with its own
   stop, never the other limit's 80% line (a raise of the project's budget would not help while
   the month is past its cap).
2. **Past the line the session finishes what runs and takes nothing new.** The running task
   finishes with its review. The tasks after it are not started (no run, no try, still ready),
   no new work is looked for, and no task joins. The session ends cleanly, `completed`, with its
   own stop reason per limit (`budget_month_line`, `budget_project_line`, `budget_plan_line`),
   which are not budget stops: no task paused and no card is filed.
3. **Every place says the line and the way out, in one sentence.** The badge "Stopped at 80% of
   this month's cap"; the log once: '"X" did not start: no new task starts past 80% of this
   month's cap of CHF 40.00; raise it in Settings, or wait for next month.'; the result and the
   Inbox Update: "No new task started past 80% of this month's cap of CHF 40.00: raise it in
   Settings, or wait for next month." with '"X" did not start.' in place of "is ready to
   continue"; the session's notification, which ends with that sentence whole; the phone's
   normal "Budget warning" with the same way out. Nothing starts by itself past a line, so the
   way out says what the person does: raise the limit in Settings, wait for next month (the
   month's cap), or, for the subscription's share, "press Start next month, or raise its
   allowance first" (the share is the month's use against the subscription's allowance; a reset
   of Claude's own usage limit does not lift it). While the month or the project is past its
   line, each ready task's row reads "Waits: this month's cap is past 80%" with **Open Settings**
   (a `limit` blocker carrying the Settings link), and the project's status line says how many
   wait. A raise past the line makes them Ready again.
4. **What it costs.** A session started past the line runs nothing and ends at once with the
   same words, and the Start dialog still lists the ready tasks as if they would run; a
   hands-off start ends the same way. The share has no reading between runs, so a Start after
   its line (before the month turns or the allowance is raised) runs one task, whose first call
   meets the line again. Work on a limit close to its cap now stops at 80% of it:
   whoever plans spend near a cap (the step-4 runs on a CHF 40.00 cap, for one) raises it first.

Alternatives considered: (ii) keep starting tasks and only change the words (the owner chose
(i)); stop at the line only for the next session (a long session would still run past it);
read the line only from the calls (a raise between tasks would not count until a call was made,
and a session past the line at its start would run its first task).

Review of the branch (2026-12-21): the first words for the share said "it goes on once your
subscription's usage resets", the 100% stop's words for a paused card that does wait; past the
line nothing waits, so point 3 now gives the person's own step. The notification cut the
sentence at its 140 characters, and a month past its cap let the project's line speak (point 1);
both are fixed with the words.

### Amended 2026-12-23 ([ADR 0132](0132-what-is-already-there-is-read-and-chance-sends-nothing-back.md), item 3)

Continue on a pause's card offers what finishing takes: the work that is left or one tidy stop, whichever is
more, and the review's most expensive call.
