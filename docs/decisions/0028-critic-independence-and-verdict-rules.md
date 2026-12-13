# 0028 — Critic independence and verdict rules in code

Date: 2026-10-20
Status: accepted

## Context

Spec module H asks for an independent reviewer: "a different model or at least a clean context
with no access to the worker's reasoning", grades with confidence, findings with severity, four
verdicts, low confidence never accept, findings tracked to resolution, repeat findings turned
into lessons, session reviews and monthly calibration. The open decisions say the critic "gets
independence from a different tier and a clean context, not a different vendor", and that tier
2+ is mandatory for anything touching main, security, data, money or science claims. Module B
says a task cannot close with open findings or failed required checks; module D gives the
critic models (Sonnet medium under 30 s at tier 1, Opus high or max at tiers 2 and 3) and the
retry ladder. The spec leaves open how independence is enforced, what exactly bounds a verdict,
how a verdict is applied to the workflow, and how the calibration is wired to the eval package.

## Decision

1. **Independence is enforced by construction, not by instruction.** The critic runs as its own
   `AgentRow` (kind `critic`) on a capability token issued per review that allows exactly one
   tool, `submit_review`, no paths, no domains, no secrets, and never more budget or lifetime
   than the session token. The system prompt is the registry critic prompt; the only user
   message is rendered from `ReviewEvidence`, a type with no field for a transcript or
   reasoning. Evidence bypasses context compression (ADR 0003, bypass `"off"`). The model is
   picked by tier from the runtime ladder (`critic_t1`, `critic_t23`), capped by the project
   ceiling; a different vendor is not required.
2. **The verdict is bounded by rules in code**, applied after the model answers and recorded as
   adjustments: a medium or higher finding turns accept into revise; accept needs a grade of at
   least 70; confidence below 0.6 never accepts (escalate); tier 3 always ends in `human` with a
   blocking sign-off request. Failed required checks, unmet acceptance criteria and doc drift at
   tier 2+ become findings in code before the rules run. Medium findings block accept because an
   accepting review's findings are stored `wontfix`; letting a medium finding through would
   silently drop it.
3. **Verdicts are applied through the state workflow.** Accept resolves the review's findings
   with the run that produced the work and moves `in_review -> done`; the store's
   `findings_open` rule is the last word. Revise and the first three retry rungs go
   `in_review -> failed -> ready`, which is how the task repository counts an attempt. The
   runtime's `retryAction` decides the rung; the critic returns the decision and the session
   runner applies it. The ladder never exceeds the ceiling: at the ceiling the third failure goes
   to the human.
4. **Session reviews are deterministic first.** Plan quality, cost efficiency and honesty are
   checked against the store; a false "Done: N" is a high finding and a `human` verdict. A model
   read at tier 1+ can only lower the grade.
5. **Finding fingerprints** are a sha256 over the normalised description (paths, line numbers,
   numbers, quotes and case removed). A fingerprint seen in two or more sessions is a pattern
   and becomes a lesson proposal returned to the caller; the critic never writes lessons.
6. **Calibration lives in the critic package and loads the eval runner on demand.**
   `@forerunner/evals` depends on `@forerunner/critic` (the eval gate needs the critic), so the
   critic imports eval types only and obtains `runEvalSet` and `expectedOutputDriver` through a
   dynamic import or an injected port. The gate thresholds (0.8 catch, 0.9 pass) are constants in
   code and the report is written under the data directory per day.

## Consequences

- A prompt change cannot make the critic accept a failing check, a low-confidence review or a
  tier 3 task; tests in `packages/critic/test` prove each rule with the fake provider.
- The critic cannot run commands at tiers 2 and 3; "tests run" is the check results the session
  runner supplies. A read-only sandboxed command tool for the critic can be added later without
  changing the token model (it would be a second allowed tool).
- The session review's honesty check is narrow by design (counts and cost); anything else is
  left to the model and will be extended as summaries get a fixed structure.
- Two files hold the module-to-doc table (`scripts/docs-check.mjs` and `src/docs-drift.ts`); a
  test keeps them equal.

## Alternatives considered

- **A different vendor for the critic.** Rejected by the spec's open decision; one SDK and the
  fake provider keep the core loop testable, and a different tier plus a clean context already
  removes the shared-context failure mode.
- **Rules in the prompt only.** Rejected: "a prompt may ask; only code can allow" (AGENTS.md).
- **Low or info findings also blocking accept.** Rejected: it would make every nit a revision;
  they are stored `wontfix` and still count for patterns.
- **Revise as `in_review -> in_progress`.** The graph allows it, but it does not count an
  attempt, so the retry ladder would never advance; `failed -> ready` does.
- **Moving the eval task types into the critic package** to avoid the dynamic import. Deferred;
  it is a mechanical move once the registry sync settles.

## Amendment (2026-10-26, D.15: a max-effort review finishes inside its budget)

**Context.** The live D.15 run of 2026-10-25 (`tests/live/test/live-7-critic-tiers.live.test.ts`)
ended both tier 3 reviews (Opus 5.5, effort max) with no verdict. The first call stopped at
`max_tokens` 8192 after about 75 s of thinking (8192 output tokens, about USD 0.17). Tier 2 at
effort high finished in about 2000. A fixed 20000 cap at effort max was rejected in review
for two reasons. First, a review was two calls (`submit_review`, then a closing call after
"Review recorded. You may stop now."), and the loop's precheck prices every call at its full
output cap. Under the live test's USD 0.50 per review the closing call was refused, so the
review ended `budget_exceeded` with its verdict captured. Second, fast mode (USD 40 per MTok
output) priced even the first call over USD 0.50.

**Decision.** At effort `max` only:
1. The verdict ends the run. `submit_review` returns `endRun: true`, a new `ToolResult` field
   the loop driver honours by making no further call. A max-effort review is one model call.
2. The first call's cap comes from the budget. The run sets `maxTokensCeiling` 24000
   (`MAX_EFFORT_TOKENS_CEILING`), and the loop asks for the largest `max_tokens` between 8192
   and 24000 whose priced estimate fits what is left: the critic token's run cap less the
   run's spend, or the session's budget left, whichever is smaller. When 8192 does not fit,
   the precheck refuses the call as before. (Narrowed the same day after the change's own
   review; see "Follow-up" below.)

At every effort:
3. A captured verdict stands. When `submit_review` recorded a verdict and the run then ends
   `budget_exceeded`, `step_cap_exceeded` or `max_turns`, the refused call was not needed. The
   review is `completed` with the verdict; the evidence says what was refused, and the Run row
   keeps the run's outcome. Timeout, kill and error are not covered by this rule.

Tiers 1 and 2 at their default efforts are otherwise unchanged: two calls at 8192.

**Consequences.** One max-effort review never costs more than its run cap: the one call's
priced estimate fits the budget left, and the actual cost is below the estimate. Under USD
0.50 with a few thousand input tokens, Opus 5.5 gets 24000 output tokens (about USD 0.49
priced at the cap) and fast mode about 12000 (about USD 0.50). A review that needs more than
its cap still ends `no_verdict` at `max_tokens`, and the live line shows each call's
`max_tokens`.

**Follow-up (2026-10-26, from the independent review of this amendment, 82, accept).** Two
gaps in rule 2, fixed in the loop (`EnforcementHooks.callRoomUsdMicro`):
- *The 80% line.* The session precheck sets no-new-work for good once spend plus estimate
  reaches 80% of the session cap. Priced at 24000, a review call could cross that line though
  it costs a fraction of its estimate (cap USD 5, USD 3.50 spent: about USD 0.50 priced, about
  USD 0.17 spent), ending the session's new work early. While the session still takes new
  work, the room now stops strictly below that line (and, for the work phase, at the review
  reserve): `SessionBudget.quietRoomUsdMicro`. Once no-new-work is set, only the caps bound it.
- *Outer caps.* The human's month and the project's budget were not read, so a cap with room
  for the 8192 estimate but not the 24000 one refused the call and the review ended
  `no_verdict`, a regression from the fixed 8192. `CapsPort` gains an optional
  `roomUsdMicro(scope, opts)`, billing `CapChecker.room`: per money level (never the plan
  share), the largest estimate below its 80% line while it is still at "allow" (no spurious
  80% warning from a project at 75%), below its stop line once past it, with the checker's
  own thresholds (no assumption that the stop line is the cap).
The room never takes the cap below 8192: when 8192 itself does not fit, the call asks for it
and the hooks decide exactly as they did before this amendment. Also: the ceiling must be a
positive whole number, and it is clamped to the model's output limit when the provider
reports one (`ModelProvider.maxOutputTokens`; the Anthropic adapter reads it from the Models
API), so the ceiling never raises a cap past that limit (a `maxTokensPerCall` above it is
still sent as asked). That read must never hold a review: it gets the run's signal, the loop
waits at most 5 s for it and then goes on unclamped, the adapter makes one attempt of at most
5 s and keeps a failure for 5 minutes (a Models API that rejects a subscription token costs
one round trip per few minutes, not one per review). A max-effort review stays bounded by its
deep-review timeout (10 min by default). Second review of this follow-up: 84, accept.

**Alternatives considered.**
- *A small fixed cap for the calls after the verdict.* That still pays for a call nobody reads,
  and it needs a per-turn cap the loop does not have. Ending the run is simpler and cheaper.
- *`maxTurns: 1` at effort max.* This takes away the retry after a malformed `submit_review`
  (the schema error goes back to the model). With `endRun` the run ends only on a recorded
  verdict.
- *The same shape (one call, budget-sized cap) at every tier.* This changes every review's
  calls and the recordings for no measured gain. At 8192 the closing call fits the usual
  budgets, and rule 3 covers the case where it does not.
- *Sizing the cap in the critic.* The critic would have to count input tokens exactly as the
  loop does (system, transcript, tool definitions). The loop already has these numbers and the
  budget, so the sizing is a loop option (`maxTokensCeiling`) that any run can use.

## Amendment 2026-12-13 (U-104 part A, F24: a test run that writes into the project)

Besides a failed required check, the code makes one more finding whatever the model said: a
check whose run wrote into the project's files (measured by the runtime, ADR 0104's amendment
of this date). It is **medium**, so it blocks an accept, when the check runs tests and the task's
own change adds or edits a test file or one of the files written: a test that writes into the
project races the tests that read those files and hides a wrong committed value behind what it
generates; the required action says to write to a temporary folder and compare with the
committed file. Otherwise it is **low**: worded "(not caused by this task)" when the task changed
no test and none of the files, and never blocking for a build, lint or typecheck script. In the
owner's kite club project the runtime's note of it was filed as a note four times and the work
accepted with grades 80 to 93.

The review keeps one finding per fingerprint, and of two with the same fingerprint the **more
severe** stays. The model's findings are added first and the code's after them; before, the
second of two was dropped, so a model that wrote the code's own finding down as "minor" (a
check that failed, a test run that wrote into the project) made it low and the review accepted
(the fixup's probe: "accept", the point stored as accepted as it is). A model's finding of the
same words at a higher severity keeps its severity; since the F24 join, a finding the runtime
measured keeps the code's words at that severity (the part C amendment below, point 4).

## Amendment 2026-12-13 (F24 part B, U-104): a skill the work breaks sends it back

Item 2 stands with one more rule in code. A task review that quotes the skills the task's run
had (ADR 0124 amendment 2026-12-13) needs one criteria entry per skill, with `skill` set to its
name: `submit_review` refuses a review that leaves one out and names the missing skills, nothing
is recorded, and the critic answers again in the same run (a verdict in text that leaves one out
is no verdict). The critic's own skills that the run did not have are guidance on how to review
and need no entry. An entry not met becomes a high finding before the rules run, "Does not
follow the <name> skill: <entry>" ("Does not meet what the <name> skill asks: <entry>" for an
entry the critic chose to give one of its own), unless the critic already wrote a blocking
finding for it, so the review never accepts work that breaks a skill the person switched on for
it. A skill is judged whole, never split by bullet line. The other half of the same default
lives in the prompt, not in code: a plan criterion that keeps a file as it was is met for the
changes a skill or the person's note asks for, so the unmet-criterion rule does not send back
work for following the skill (ADR 0124 item 50).

## Amendment (2026-12-13, F24 part C: an accepted review shows its points; an accept that writes a finding down again does not fix it)

**Context.** In the real project (U-104), all 9 reviewed tasks ended accepted: 11 of the 13
task reviews accepted, and the research task and the season page were each sent back once
first. On 6 of the 9, the accepting review wrote points of low severity down, and 5 of those 6
name a real miss: no Apple source for how an iPhone opens an .ics file, a page never tried in a
browser, tests that rewrite the files other tests read. Decision 2 stores an accepting review's
findings `wontfix`, and nothing showed them: the row said "Reviewed" and the drawer added "The
critic read the work against each point above.", which claims more than the critic checks.
Decision 3 also let an accept resolve every earlier finding. The research task's first review
sent it back with a high "There is no Apple source"; the accept wrote the gap down again as low,
and the high was stored as fixed; the runner wrote a lesson saying so.

**Decision.**
1. *The points are shown.* A done task whose latest review accepted carries what that review
   left. A point is a finding of low and above on the accepting review, or an earlier finding
   that accept closed as "accepted as it is" (point 2). The row says "Accepted, with 2 points
   from the critic" under "Reviewed". The drawer lists at most three under "Points from the
   critic", the most serious first, then "and N more in the review", which links to the review.
   The Reviews tab lists them all as before. A note (info) is no point: it counts in "and N
   more" but never on the row. In the real project's 13 reviews, counting notes made 8 of 9 rows
   loud, two of them for a line count and a diff summary. Without notes, 6 rows are loud, and 5
   of those 6 name a real miss (the sixth is a point the critic itself called acceptable).
2. *An accept that writes points down does not fix what it does not name.* Decision 3 now
   reads: on an accept that leaves points of its own (low and above), an earlier open finding
   of medium or above is resolved only when the critic lists its id in `resolved`, when a
   re-run measured it fixed (ADR 0104 point 9), or when this accept's own structured answer
   judges it (point 2a). Otherwise it is set `wontfix`: it is not in `resolvedFindingIds`, so
   no lesson is written, and the drawer lists it with the accept's points as "(from an earlier
   review)". An accept with no points of its own (nothing, or notes only) still resolves every
   earlier finding, and any accept still resolves earlier low and info findings. A note does
   not start the carry for the same reason it is not on the row: it asks for nothing, and a
   critic that writes an earlier miss down as a note says it is no miss any more. Counting
   notes made a line-count note decide whether a serious finding was fixed. The
   `submit_review` description adds: "an earlier finding you write down again is not fixed:
   leave its id out".

   2a. *What the accept answers itself is not carried.* Some earlier findings are made by the
   code from the critic's structured answer, not written by it: "Acceptance criterion not met:
   X" from a criterion marked unmet, and "Doc drift: ..." from `doc_drift` or from the code's
   own doc check at tier 2 and above. An accept answers the same questions again, so such a
   finding is fixed when the accept marks X met (the same words, ignoring case and punctuation,
   or every criterion met with at least as many listed as the task has, since the critic
   rewords the criteria each time), or says there is no drift (`doc_drift` "none", or the code's
   check ran clean). In the real project, 3 of the 5 earlier serious findings on the two tasks
   sent back once were criterion findings, and each accept marked every criterion met in other
   words; carried, the drawer would have said a criterion was not met under a review that said
   it was.
3. *The drawer's sentence says only what is read.* "The critic read the work against what done
   looks like, as written above." It does not claim that skills or the person's asks were
   checked.
4. *The parts together (the F24 join of parts A, B and C, 2026-12-13).* (i) Part A's low
   finding for a check that wrote into the project when the task touched none of it, worded
   "(not caused by this task)", is no point: like a note it counts only in "and N more", is
   never on the row and does not start the carry, as the worker's brief already never takes
   such a finding as an order; the drawer's "See what was checked" lists what the check wrote.
   (ii) Part A's measured finding, a test run that wrote into the project (medium), is closed
   only by a run of that check that wrote nothing (ADR 0104 point 9): `resolved`, the accept's
   own answer (`judgedFixed`) and the carry never reach it, and when the model writes it down in
   its own words at the same severity or higher, the code's words stay, at the more severe of
   the two, so the measurement still reads it (before, an accept that ran no check resolved the
   model's wording). Part B's "Does not follow the <name> skill" and "Does not meet what the
   <name> skill asks" are judged like an unmet criterion: an accept whose entries for that skill
   are all met fixes them, matched by the skill's name, since a skill is judged whole and the
   critic rewords its entry; an accept with points and no entry for that skill (it is off now)
   carries them. (iii) Part B's entries for skills are not criteria: "every criterion met"
   counts only the entries without `skill` against the task's criteria, and a skill's entry
   never marks a criterion met, even in the same words; before, one criterion and one skill's
   entry read as two of two criteria met and closed the other criterion's finding. (iv) A
   prompt a few characters longer moves the session's booked rate (its ledger's CHF over USD,
   each row rounded to the micro-CHF) a hair either side of 0.8, so the real-daemon case
   "d1109-oversize-start" reads its CHF figure from that session's own ledger instead of a
   typed CHF 1.27 or 1.28 (on the joined tree 16,911 micro-CHF over 21,138 micro-USD, 0.80003,
   CHF 1.28). Tests: `packages/critic/test/f24-join.test.ts`, and
   `apps/ui/test/real-daemon-tasks.test.ts` "F24 join".

**Consequences.** No schema change. A carried finding is found by reading the task's reviews
back to the accept before it (`acceptedPointsOf`), so the drawer and row read more rows for
done tasks: one review list and one finding list per review in the cycle. An accept that does
fix an earlier finding and also leaves a new point must list the old id, or the old finding
shows as accepted as it is. That errs toward showing the person too much rather than hiding a
miss. A criterion the accept marks met while it writes a caveat down as low (the season page:
file:// "met" by inspection, then the low "not a real browser run") shows the caveat as the
point, not the earlier "not met". Live calibration with the real model is due at the
independent final check.

**Alternatives considered.**
- *Match the restatement by its text.* Rejected. Word overlap was 0.40 for the Apple
  restatement and 0.12 for the file:// one, and unrelated findings across tasks reached 0.40,
  so no threshold separates them.
- *Keep every earlier finding open on such an accept.* Rejected. An open finding blocks the
  close (`findings_open`), so an accept would turn into a stuck task. Accepted as it is shows
  the finding without blocking.
- *Count notes too.* Rejected. With notes, 8 of 9 rows were loud and the line stopped meaning
  anything.
- *Let a note start the carry.* Rejected (point 2): a trivial note then decided whether an
  earlier serious finding was fixed or shown.
- *Match a reworded criterion by its words.* Rejected for the same reason as restatements; the
  critic rewords criteria between reviews ("Ends with a numbered checklist for Node tests", then
  "Ends with numbered checklist"), so a criterion is matched only by the same words or by every
  criterion being met.
- *Show the points in the "Reviewed" badge itself.* Rejected. The badge says how the work was
  checked. The points are a separate fact, so they get their own line.
