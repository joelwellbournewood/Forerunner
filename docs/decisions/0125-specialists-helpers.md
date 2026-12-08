# 0125 — A specialist's helpers: one sealed helper at a time, inside its task's budget

Date: 2026-12-07
Status: accepted

Deciders: the owner (D10 of 2026-11-30, addenda 2 and 3), the session lead (the skills and
helpers plans, sub-run SK, the binding fix rules of 2026-12-06). Notes ADR 0004 (agent
drivers), ADR 0043 (Claude Code tool names), ADR 0100 (an API key never runs through Claude
Code), ADR 0112 (a run's wrap-up line and its pause), ADR 0120 (which Claude does the work) and
ADR 0124 (skills; its depth rule for a helper's skills). Sub-run SK, area helpers-core.

## Context

The owner's addenda to D10 give each specialist "one helper at a time" that "reads, researches,
checks and drafts, never writes", with "a subset of skills from the parent". A specialist's run
often needs a piece of work that does not need its own model or its own folder: read a
dependency's source, try a command, draft the tests for one module, look up how a library is
used. Before this ADR a run had no way to hand that off: everything ran on the parent's model,
in the parent's folder, with the parent's full authority.

A helper is a second model run started by a model, inside a run that already holds a token, a
folder, secrets, a budget and (on a subscription) Claude Code. Each of those is a way out. The
run token's tool list cannot be the filter by action class: `routine_reversible` holds opening a
pull request, a comment, a push through a connector, a browser click and an email draft
(autonomy.ts, extensions/mcp.ts), so no class rule can tell a draft in the helper's own copy
from a write to the world. A linked git worktree shares the parent's `.git` (its config, hooks
and refs), so a helper there could plant a hook the parent runs at its commit. Claude Code's own
sub-agents (`Agent`, `Task`) and shell are outside Forerunner's hooks.

## Decision

1. **One tool, `ask_helper`, on both drivers.** A specialist's task run is offered `ask_helper`
   (a registry tool on the loop driver, the in-process tool server's `ask_helper` on Claude
   Code) when the composition offers helpers (`ComposeOptions.helpers.offered`, or
   `FORERUNNER_HELPERS=1` at the daemon's start; off by default until helpers-visible ships the
   switch, the log lines and the prompts), the registry ships the helper prompt
   (`evals/registry/helper/helper.md`) and the agent's switch for that specialist is on
   (`model_config.helpers`). Its class is read: it changes no state and its money is inside the
   task's cap, so no card is filed for it at any autonomy level. The cloud runner offers no
   helper (point 11).
2. **The brief.** `{ goal (>= 20 chars), contextLinks (>= 1), returns (>= 10 chars), acceptance
   (>= 1), tools?, skills?, tier: cheaper | same (same needs a why of >= 10 chars), budgetShare?
   (<= 0.25) }`. A brief missing a field is refused `brief_incomplete` naming each field;
   nothing starts.
3. **Refusals before anything starts** (no Run row, no ledger row, no copy, nothing spent):
   `depth_exceeded` (a helper's run, or a parent at its token's max depth), `brief_incomplete`,
   `helpers_off`, `helper_busy` (one helper per parent at a time; the lock is taken before any
   await), `helper_limit` (four per run), `helper_no_room` (the parent was told to wrap up, the
   session takes no new work, or one first call at its worst on the helper's model does not fit
   the helper's cap, the task's, the session's, the project's or the month's room). A refusal is
   the tool's error text to the model; it is never a GitHub 403 or `provider_rate_limit`.
4. **The token.** `CapabilityClaims.role` is `"task"` or `"helper"`, signed like every claim.
   `derive({ role: "helper" })` names the helper's tools (it never inherits its parent's), cuts
   them to the closed list `HELPER_TOOLS` by identity (read tools on each driver, drafting in its
   own copy when its parent writes files, `run_command` only on a container lease) plus a
   bridged or capability tool whose decided class is read, each held by the parent; never
   `HELPER_NEVER` (GitHub writes, the merge, the browser's clicks and typing, email, asking the
   person, `ask_helper`, Claude Code's Bash, Agent, Task, WebFetch and Skill, and a connector's
   push, file write or pull request by its name's suffix). Its paths are its copy only, it holds
   no secret (the derive rule allows only secrets its parent holds and the runtime names none),
   its skills are a subset of its parent's (ADR 0124), its depth one more than its parent's, its
   budget its cap.
   The hooks check the role again at each call (`helper_not_allowed`), and a call that would
   need an approval is refused (`helper_cannot_ask`), never filed: no person waits on a helper.
5. **The copy.** A standalone folder of plain files under
   `<worktrees>/helpers/<parent run>/<helper run>`, never a linked worktree or a clone with `.git`
   inside: the file list from `git ls-files -z --cached --others --exclude-standard` (no index
   write), the parent's deletions left out, the never-pushed folders and every run's skills copy
   left out, links never followed. Its git data is a fresh repository Forerunner makes outside
   the copy (`<worktrees>/helpers-git/<helper run>`, one snapshot commit), outside both tokens,
   used only by Forerunner's own git steps with system and global config off, hooks pointed at an
   empty folder, no fsmonitor, no external diff or text conversion. Dependency folders are copied
   as plain files only for a helper that may run commands and only under 2 GB in all; copy-on-write
   cloning is not done. The copy and its git data are removed at the helper's end, and every
   copy a crash left is swept at the daemon's start. The parent's folder, refs, `.git/config`
   and hooks are byte-for-byte unchanged by a helper.
6. **Driver and money.** A helper runs on its parent's driver and billing source, one rung below
   its parent's model (fable to opus, opus to sonnet, sonnet and haiku to haiku), or the same with
   a why. Its cap is the smaller of `budgetShare` (default and most 25%) of what its parent's run
   has left and the outer rooms (amended 2026-12-08, fixup2 of helpers-visible, item E: and of
   what the parent has left below its wrap-up line, ADR 0112, so a helper never spends the
   reserve the parent keeps to finish; a save-only run has no line); each of its calls is booked live to the task, the session and
   (through `SessionBudget.linkHelper`) its parent's run, so the parent's cap and wrap-up line see
   the parent plus its helpers. The task's spent figure is the sum of its runs' rows, helpers
   included, and equals its ledger rows; the session's spend includes every helper. Its end
   writes `helper.finished` once with its cost in the payload (`costUsdMicro`) and the event's
   own cost 0, so a person line's sum counts that money once.
7. **Every way a helper ends.** Finished, out of its cap, the task's or the session's budget
   (said as which), timed out (15 minutes, or what its parent has left less 5 minutes), failed,
   stopped (Stop, Stop all, Quit: the parent's run waits for its helper's end before it ends, so
   no session reads as ended while a helper's row says running), crash (the next start's run
   sweep closes the helper's row as killed like any other, and the copy sweep removes its
   copy). Each writes its Run row's figures and its end once; a stopped Claude Code's late usage
   joins its row, its task and the session once.
8. **The result is data.** The helper's final text and its patch (a diff of its copy against
   the snapshot, when it drafts) are redacted, capped at 20,000 characters and handed to the
   parent as `agent_output` from `helper:<run id>`: inside the untrusted-content envelope, with
   the injection scanner's flags, on both drivers. The parent decides what to apply; the helper
   never changes the project, pushes, merges, comments or asks the person.
9. **Records.** The helper's Run row: `parent_run_id` the parent, `depth` the parent's plus one,
   `specialist` `<parent>-helper`, its model, billing source and `prompt_version`; artifacts
   `helper_brief` (goal, returns, tools, skills, tier, cap, snapshot time) and `helper_result`
   (summary, size, patch lines, the redacted capped text, how it ended). The parent's row holds
   `helper_used` (`runs`, `costUsdMicro`). A helper's row is never its task's work run: every
   reader of "the task's latest run" or "its runs" skips a row with `parent_run_id` (the
   continued run's context, the Tasks row and drawer, `taskHeldWork`, the cost view's
   tries/accepted, the phone's current task, the review's earlier pages, the status board's
   paused list, the follow-up's tries, the runner's last specialist and earlier pauses). The
   drawer lists it as its own kind, "coder's helper", with how it ended and what it spent.
10. **Estimates.** A helper's cost is part of its task's work cost (the learned ratio holds it);
    `helperShare(specialist)` is the share over the specialist's newest 20 samples. The Start
    dialog and the plan card say once per specialist that may use helpers "The coder may use
    helpers, paid from each task's budget (so far about 12% of its work)." The worst case, the
    caps and the start check do not change.
11. **The cloud runner** offers no helper until a case on its own composition proves the copy,
    the token's paths and the process stand-in there; it logs once at start "Helpers are off on
    the cloud runner until they are checked there."

## Consequences

- A specialist can hand off a piece of work on a cheaper model without widening anything: the
  helper holds less than its parent on every axis and the hooks check it twice.
- Money is the parent's: no helper passes a budget, a wrap-up line, the monthly cap or the
  plan's share, and a refused ask spends nothing.
- Every "latest run" reader has to skip helper rows; a new reader that forgets will read the
  helper as the task's run. The records tests (`helpers-records.test.ts`) list them.
- Helper words for the person (log lines, the switch's screen, the Inbox) belong to
  helpers-visible; this ADR's person-facing part is the drawer kind and the plan sentence.
- macOS and Windows: the copy and its git data use the platform's path helpers; the code
  compiles there but the copy was walked only on Linux.

## Alternatives considered

- **A linked worktree or `git clone --shared` for the copy.** Rejected: both share or point at
  the parent's object store, config or hooks.
- **Filter the helper's tools by action class.** Rejected: see Context; the closed list is by
  identity.
- **Claude Code's own sub-agents for the subscription.** Rejected: they run outside Forerunner's
  hooks, token and ledger (ADR 0124 point 2 disallows `Agent` and `Task`).
- **Copy-on-write cloning of dependency folders.** Deferred: the capped plain copy under 2 GB
  stays; cloning is the cut line's one allowed item.
- **A helper that asks the person.** Rejected: nobody waits on a helper; the parent asks.

## Amendment 2026-12-07 (helpers-visible, sub-run SK)

Deciders: the session lead (helpers-visible's area plan, HL-11 to HL-22, and the binding fix rules
of 2026-12-06). Point 1's default changes and points 5, 8 and 9 gain what follows; the rest
stands.

1. **On by default for the measured specialists (HL-22).** The composition offers helpers unless it
   says no (`ComposeOptions.helpers.offered: false`, which the cloud runner now passes, point 11)
   or the daemon starts with `FORERUNNER_HELPERS=0`; any other value keeps the default, and
   `FORERUNNER_HELPERS=1` is no longer needed. A run is offered `ask_helper` only when its
   specialist's switch is on. The switch is per specialist in Settings, Models
   (`model_config.helpers.<name>.enabled`, through `model.settings.set` with field `helpers`, one
   change log row with its Undo), read at each run and at each `ask_helper` call: switched off
   while a helper works, that helper finishes and hands back its draft, and the next ask is
   refused `helpers_off`. Only the specialists whose helper cases were measured
   (`HELPERS_MEASURED`: the coder and the researcher) are on by default and have a switch; the
   eight others read "Helpers: Off until measured" and are offered no `ask_helper` until step F
   measures them (the Performance page row that would show their measure is not built: HL-12's
   cut line). A run without `ask_helper` reads one line in its prompt's Helpers section,
   "Helpers are off for you.", and no other word of helpers; the model watch's eval runs are such
   runs. The session's grant holds `ask_helper` only where this install offers helpers.
2. **The person sees every helper (HL-11).** `helper.started`, `helper.finished`, `helper.used` and
   `helper.refused` are session log events, worded once (`helpers/lines.ts` through
   `helpers/event-line.ts`) for the daemon, the state service and the UI's stand-in daemon. A
   helper's end line states its own spend once and the asker's end line only its own run's, so
   the person's lines still add up to the session's spend. A `helpers_off` or `helper_no_room`
   refusal is a person line; the four the model deals with (`brief_incomplete`,
   `depth_exceeded`, `helper_busy`, `helper_limit`) are Details. The task drawer has a Helpers
   section (`GET /tasks/:id` `helpers[]`, built by `helpers/entry.ts`).
3. **The used measure (HL-12).** After the asker's run ends, `helpers/used.ts` counts the draft's
   added lines (whitespace at the edges ignored) found in the asker's folder, less the lines the
   file already held when the helper ended, and keeps `helper_used` (`addedLines`, `keptLines`,
   `share`, `said`, `reason`) on the helper's own row, at most once. The asker's own line,
   "Helper result: used | partly used: <what> | not used: <why>", is kept beside it ("not said"
   when missing) and never replaces the measure. Point 9's `helper_used` on the asker's row now
   names its helpers only (`runs`); their money is their own rows'.
4. **The specialists are told (HL-14).** Each of the ten specialist files has a "## Helpers"
   section (its version bumped): when a helper pays off, when it does not, how to write the brief,
   how to integrate a draft, and the result line. `ask_helper`'s description says when the helper
   cannot run checks, and the helper's brief asks it to give each fact its source.
5. **The review knows (HL-16).** The critic's request holds a "Helpers on this task" block
   (`helpers/review.ts`): each helper's ask, cost, end, the used measure and the hunks of the
   task's diff that match its draft, never the draft's own text, with the rule that work copied
   from a helper is reviewed as the specialist's own. A page a helper read is in the review's
   pages marked "(read by its helper)".
6. **Measured before it is relied on (HL-15, HL-21).** Twelve `helper` eval cases each for the
   coder and the researcher (five that should delegate, five that should not, two with a scripted
   draft), graded by a `tool_call` check, and an executor eval driver (`executorEvalDriver`,
   `pnpm helpers:eval`) that runs a case through the real executor on either driver. The model
   watch and the critic's calibration skip the `helper` cases. On the stand-in the driver proves
   the wiring only; the real model's judgement is step F's.
7. **Hardening (check2 and the review of helpers-core).** Point 5's copy never follows a folder on
   the way that is a link; a link or a nested repository the helper makes in its copy is reset
   to the snapshot's entry before the patch, so the patch never carries one; the git data's own
   `info/attributes` unsets every filter, diff driver and line-end conversion for every path.
   Point 8's result is scrubbed of the values the parent's run was handed
   (`EnforcementHooks.redactKnown`, the secrets port's known values) before the credential
   patterns, on both drivers.

## Amendment 2026-12-08 (fixup2 of helpers-visible): the Start dialog's figure is money

Deciders: the session lead (fixup2 of helpers-visible, item A). Point 10 of the decision and
the earlier amendments stand except for the sentence's words.

Point 10's sentence, "The coder may use helpers, paid from each task's budget (so far about 12%
of its work).", read as "helpers did 12% of the coder's work". Nothing measures that. The figure
is `EstimateModel.helperShare`: over the specialist's newest 20 samples, what its helpers cost
over what its work cost. A sample's `actualUsdMicro` is the task's ledger less its reviews, with
its helpers' rows in it (`RunTally.cost` counts a helper's run), so the figure is the helpers'
part of a whole that includes them. It is not HL-12's used measure (`helpers/used.ts`, the
drawer's "Used" line) and not `helperMeasuresOf`, which only the eval driver reads. The sentence
now says money: "The coder may use helpers, paid from each task's budget; so far about 12% of
its spend went to them." Before a sample with a helper, it still reads "The coder may use
helpers, paid from each task's budget."

## Amendment 2026-12-08 (fixup2 of helpers-visible): the sentence only where a helper has room

Deciders: the session lead (fixup2 of helpers-visible, item G). Point 10 stands, with one
condition. The review saw a CHF 0.02 task's coder refused a helper (`helper_no_room`) while the
Start dialog said "The coder may use helpers, ...". The Start dialog and the plan card now say
a specialist's sentence only when one of its tasks there has room for a helper:
`HELPER_SHARE` of its run's cap at the start, less the worst case of the parent's first call
(the call that asks is paid before the ask is read), covers the least a helper's first call can
cost on the model it would get. Where the check cannot be read exactly (the run's brief holds
lines only the run writes), it counts more, so the sentence is left out rather than said for a
run that cannot get a helper. The run's cap in that check is capped as the run's own is: by
the session's work budget (the budget the Start dialog prices, the project's session budget for
the plan card), the project's budget and this month's cap, and it is priced on the driver the
task's billing pick gives the run (Claude Code on the subscription holds its own long prompt in
its first call, so a subscription run needs a larger budget for a helper); when no pick can be
read now, the driver with the least room answers. Nothing else moves: the helper's cap and
refusals (HL-4) and the start check's estimates and refusals are as before; the Start estimate
counts the helpers' cost and the dearer calls through the specialist's samples, which hold them
(the task's ledger, helper rows included).
