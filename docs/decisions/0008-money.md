# 0008 — Money: USD micro-units in the ledger, CHF at a daily rate, plan usage as a share

Date: 2026-10-20
Status: accepted; its currency part (points 2 to 4 and the amendments on francs) is replaced by
[ADR 0128](0128-us-dollars-everywhere.md), 2026-12-22: US dollars only, no exchange rate

## Context

The spec prices model calls in USD per million tokens, the humans think and set budgets in
CHF, and subscription usage has no per-token price at all. Caps must be enforced in code
before every call, so the arithmetic has to be exact, deterministic and testable offline.
The design decision "Currency and pricing" says: budgets shown in CHF, converted at a daily
rate, raw USD kept in the ledger.

## Decision

1. **Integers only.** Every amount is an integer in micro-units: `usd_micro` (1 USD =
   1 000 000) and `chf_micro`. Prices in USD per million tokens make the cost exact:
   `usd_micro = tokens * price_per_mtok`. Floats appear only on the way out (display with two
   decimals) and on the way in (decimal inputs, exchange rates). Rounding is half-up with ties
   away from zero, applied once per conversion.
2. **Raw USD plus CHF at the day's rate, both stored.** Each ledger entry carries
   `usd_micro`, `chf_micro` and `rate_chf_per_usd`. Caps are configured in CHF, converted to
   USD when the caps are built, and compared against `usd_micro` sums; CHF totals never
   change retroactively because the rate used is stored with the entry.
3. **Rate source: ECB reference rate via Frankfurter, cached daily, with a documented
   default.** `https://api.frankfurter.app/latest?from=USD&to=CHF` (no key, no account,
   nothing host-specific). One JSON cache file under the app cache directory holds one entry
   per day. When offline the newest cached rate is used and flagged `fallback`; with no
   cache at all the default 0.80 CHF/USD is used and flagged `default`. A missing network
   never blocks recording a cost. The default is deliberately on the expensive side for a
   CHF budget holder so a cold start cannot under-count.
4. **Subscription usage is a share, shown with an estimated API-equivalent.** A subscription
   entry has `kind: "subscription"`, `plan_usage_share` (0..1 of the plan limit, from the
   provider) and `usd_micro` set to what the same tokens would have cost on the API. Caps on
   subscriptions apply to the share (`planShareCap`, default 0.95), not to the estimate; the
   estimate exists so the cost view can compare sources and so allocation reports stay in one
   unit. The UI labels such entries "plan usage, est. API-equivalent".
5. **Pricing is data with provenance.** Each price row carries `source` (`list`, `assumed`,
   `override`) and `as_of`. Humans and the weekly model watch correct prices through
   `<config>/pricing.json` without a release. Unknown models throw; no cost is ever zero by
   accident.

## Consequences

- Sums of micro-units are exact up to about 9 billion units; no decimal library is needed.
- Two people on different days see different CHF for the same USD; that is intended and
  visible through `rate_chf_per_usd`.
- A subscription's `usd_micro` is an estimate and must be labelled as such everywhere it is
  shown; it must not be summed with API spend as if it were money owed.
- Tests run without network by injecting `fetch` and a `SimulatedClock`.

## Alternatives considered

- Cents instead of micro-units: too coarse for per-token prices (0.1 USD per MTok is 0.0000001
  USD per token).
- Floats with rounding at display time: sums drift and tests become order-dependent.
- Storing CHF only: the provider bills in USD; audits and refunds need the raw figure.
- A paid FX API: needs an account and a key; the ECB reference rate is public and stable.
- Not pricing subscription usage at all: the allocation view would lose the comparison that
  tells a human when the API key would be cheaper.

## Amendment of 2026-12-03: the monthly cap is the CHF figure the person set (W8i-chf-anchor)

Point 2 stands and is now built for the monthly cap everywhere a cap is built. Since 2026-11-02 a
monthly cap kept the USD amount it was stored at, and the screens said that amount at the day's
rate, so a cap set at CHF 100.00 at 0.80 (USD 125) allowed CHF 156.25 of spending at 1.25: the CHF
figure the person set could be passed. An interim rule of 2026-12-03 03:50 UTC (a mark on the
untouched default, `monthly_cap_default_usd_micro`) moved only the default with the rate.

The session lead's decision of 2026-12-03 08:15 UTC: the monthly cap is its CHF figure (the one
the person set, or the default CHF 150.00, `notify_prefs.monthly_cap_chf_micro`). The USD amount it
is compared against is built from that figure at the day's rate wherever a cap is built: the
start check, a session's start (its brief), each budget check of the caps hook, chat's room, the
credential ask card and the specialist approval's testing share (`monthlyCapAt` in
`packages/commands`). Every screen says that CHF figure. The daemon's start stores the USD amount at
its rate beside it for readers outside the daemon, takes off the old mark (which changes nothing
now), and gives a row from before the CHF figure was kept (USD only) its CHF figure once, at the
start's rate. A cap of 0 stays "no cap set".

The session budget follows the same rule (it was contained in the same readers): a project's
session budget, and one set until a time, is the CHF figure the person set, its USD built at the
day's rate wherever a session's cap is read.

Consequence: the USD a cap allows moves with the rate, never the CHF. The other CHF budgets
(project, task, plan share, wrap-up line, and the default session cap the runtime keeps in USD)
are not yet built this way; the report of w8i-fake-drift lists them for the session lead.

Amendment of 2026-12-03 (w8i-redo-words, W8i-chf-sessiondefault): the default session cap is
built this way too. A session with no budget of its own runs with CHF 5.00 at the day's rate
(`defaultSessionCapUsdMicro` in `packages/billing`, the one helper the daemon, the commands and
the cloud runner read), so the CHF 5.00 Settings says is what such a session may spend at any
rate. The cloud runner's `FORERUNNER_RUNNER_SESSION_CAP_USD_MICRO` stays an operator's explicit
USD cap; unset, the runner uses the same default.

## Amendment of 2026-12-03: every budget the person sets is the CHF set (w8j-chf-budgets)

The decision of 2026-12-03 10:55 UTC: every budget a person sets is the CHF amount they set; what
it allows in US dollars follows the day's exchange rate. The amendments above built this for the
monthly cap and the session budgets. Before this one, a project's budget, a task's budget, the plan
allowance, a key's monthly cap and a monthly job's run cap kept the USD amount they were stored at,
and the screens said that USD at the day's rate: CHF 3.00 set at 0.80 read CHF 4.69 at 1.25 and
CHF 2.63 at 0.70, and the limit stopped spending at that other figure.

1. **The CHF figure is the stored value.** `project.budget_chf_micro` and `task.budget_chf_micro`
   (migration 0012), the plan allowance's `subscription.planChfMonthly` in `config.json` and
   `limits.planChfMicro` on its billing source, a key's `limits.monthlyChfMicro`, and a monthly
   job's `budget_chf` (the calibration and the handover test, Settings).
2. **One helper builds the USD.** `budgetAt` (`packages/state/src/budget-chf.ts`) gives the CHF set
   and the USD it allows at a rate. The store's project, task and billing source repositories
   call it at the daemon's rate of the day as each row is read, so the planner, the runner, the
   caps hook, the budget card, the Tasks tab and every screen read the same pair. A write that
   names one figure stores the other (`budgetWrite`). A writer that still computes USD (the
   planner's task budgets, an older client) gets its CHF at the rate of the write, and from then
   on that CHF is the budget. `jobBudgetUsdMicro` builds a job run's cap the same way.
3. **Migration 0012's fill.** For each row with a budget and no CHF figure: the CHF pair a
   project already kept (`settings.budget_chf_micro`, written by budget.set since W8i), else the
   USD at the row's stored rate (only a project with a session-budget window stores one,
   `settings.session_budget_override.rate_chf_per_usd`; a task row stores none), else the USD at
   0.80. So an old store at its usual rate still shows what it showed.
4. **Stops follow the CHF.** A billing stop on a limit with a CHF figure is keyed by that figure
   (`chf<micro>`), so a rate move is not a new stop.
5. **The wrap-up line follows the CHF.** A run's cap is its budget's USD at the day's rate. The
   reserve is a share of that cap, and the line is the cap less the reserve. So the amounts the
   session log names read back as the CHF set, and the wrap-up message's share ("used 50% of
   what it may spend") is the same share of the CHF at any rate.

Limits that stay as they were:
- An allowance with no CHF figure keeps its USD, said at the day's rate: one from
  `FORERUNNER_PLAN_USD_MONTHLY` or `fr setup --plan-usd-monthly` (an operator's explicit USD).
  Saving it in Settings once stores the CHF. (The setup question and an earlier version's
  Settings save are no longer on this list: the amendments "a store an earlier version wrote
  reads the CHF set" and "an allowance typed at setup is the CHF typed" below.)
- No screen or setup path writes a key's monthly cap yet. The store and the billing policy read
  it as a CHF figure when one is there.

The tests are the "w8j-chf-budgets, wave 8" cases at 0.70, 0.80 and 1.25 in `packages/state`,
`packages/billing`, `packages/runtime`, `apps/ui/test/real-daemon.test.ts` (with the fake daemon
kept in step) and `tests/e2e/scenarios/05-budget` (a world at 1.25).

## Amendment of 2026-12-04: a store an earlier version wrote reads the CHF set (w8j-chf-budgets)

The old-store check (the session lead, 2026-12-04 00:30 UTC: "a store made by 3ca9f16b's code with
every budget set in CHF at 0.80 opened at 1.25 and 0.70: same CHF everywhere, USD only where code
needs it") found three figures the 2026-12-03 amendment left in USD. The earlier version's Settings
sent a monthly job's run cap as USD only (`budget_usd` 7.50 for CHF 6.00 typed at 0.80) and kept
the allowance as USD only (config.json's `planUsdMonthly` 200 for CHF 160). Opened at 1.25 they read
CHF 9.38, CHF 6.25 and CHF 250.00. Project, task, session and monthly-cap figures read as set.

1. **A job run cap stored as USD only reads as its CHF at 0.80** (`jobRunChf`), the rate migration
   0012 reads a task budget without a CHF figure at. Settings and the run's cap both read it this
   way, so CHF 6.00 set at 0.80 reads CHF 6.00 at any rate. `settings.set` now keeps `budget_chf`
   beside a `budget_usd` given alone (the model, `fr settings`), at the rate of the write, so only
   an old store reads at 0.80. The model's tool descriptions name `budget_chf`.
2. **An allowance an earlier version's Settings saved reads the CHF that save typed.** The save's
   audit row holds both ("chf_monthly: 160", "usd_monthly: 200 at 0.8 CHF/USD"). When the newest
   save stored the USD config.json holds and config.json has no CHF figure, the daemon's start
   writes that CHF to config.json (`fillPlanChfOfSettingsSave`) before it works out the allowance,
   and the billing row keeps it too. No new allowance is marked: the month's shares stand. An
   allowance given in USD another way (`fr setup --plan-usd-monthly`, the environment) matches no
   save and stays the USD given. (The setup question asks in CHF and keeps the CHF since
   w8j-carried-rest: the amendment "an allowance typed at setup is the CHF typed" below.) This replaces "or saved by an earlier
   version" in the 2026-12-03 amendment's list of limits.

The defaults a person never set stay USD amounts said at the day's rate: the calibration's USD 10
and the handover test's USD 5 per run ("up to about CHF 12.50" at 1.25). The report of
w8j-chf-budgets lists them. (Replaced by the amendment "a monthly job's default run cap is CHF"
below.)

The tests are the "w8j-chf-budgets, wave 8" old-store cases in `apps/ui/test/real-daemon.test.ts`
(calibration, handover test and allowance at 1.25 and 0.70),
`packages/runtime/test/plan-allowance-route.test.ts` (the row, config.json, and a USD given after
the save) and `packages/commands/test/task-budget-chf.test.ts` (a USD-only value set at 1.25).

## Amendment of 2026-12-04: a session's budget is the CHF typed, at the rate of the day it runs (w8j-start-truth)

The 2026-12-03 amendment left the Start dialog's session budget in USD: the dialog sent the CHF
typed as USD at the rate of the press, and a start the app kept for later (a credential's reset,
a start in line behind another session) kept that USD. A session's cap was stored in USD only. So
CHF 8.00 typed at 0.80 and started after a restart at 1.25 ran on USD 10.00 (CHF 12.50), and the
session's page said CHF 12.50; at 0.70 it said CHF 7.00. This replaces the 2026-12-03 amendment's
limit "The Start dialog's session budget stays USD", which is removed from that list.

1. **The dialog sends the CHF typed.** `budgetChfMicro` on `POST /sessions` and on the start check
   (`GET /projects/:id/start-check`). `budgetUsdMicro` stays accepted for callers that hold USD; a
   start that names both runs on the CHF.
2. **One helper builds the USD at the moment the session starts.** `startBudgetAt`
   (`packages/runtime/src/session/triggers.ts`, over `budgetAt`) gives the CHF named and the USD
   it allows at a rate. The daemon calls it when the request arrives, when a kept or queued start
   starts (the wake at a credential's reset, the scheduler's line, a missed kept start), and in
   the cloud runner. A kept start (`KeptStart.budgetChfMicro`, in the billing source's waiting
   list) and a queued `StartRequest` keep the CHF.
3. **A session's cap is its CHF figure.** `session.budget_cap_chf_micro` (migration 0013) holds
   the CHF the session was set to; the session repository rebuilds `budget_cap_usd_micro` from it
   at the day's rate as each row is read, as for project and task budgets. The session page, its
   meter, the run bar's wait block ("left of its budget"), Continue's figure and the
   `session.started` line say that CHF. A continuation keeps what is left in CHF.
4. **What an earlier version kept reads at 0.80.** A kept start an earlier version stored with USD
   only (`budgetUsdMicro`) reads as that USD at 0.80 (`BUDGET_FILL_CHF_PER_USD`), the rate every
   install ran at unless `FORERUNNER_CHF_PER_USD` said otherwise. Migration 0013 fills a session
   row's CHF the same way. A `session.started` event an earlier version wrote names the USD only
   and is said at the day's rate.

A session that is running when the rate moves keeps the USD it started with until it ends: the
rate is read when it starts, as the 2026-12-03 amendment reads a run's cap.

The tests are the "w8j-start-truth, wave 8" cases in `apps/ui/test/real-daemon.test.ts` (a start
kept at 0.80 with CHF 8.00 started at 1.25 and 0.70 runs on USD 6.40 and USD 11.43; an earlier
version's kept USD; a session that waits at its limit across a restart), `packages/state/test/
budget-chf.test.ts` (migration 0013 and a session reopened at three rates) and the UI cases that
read the dialog's request (with the fake daemon kept in step).

## Amendment of 2026-12-04: a monthly job's default run cap is CHF (w8j-carried-rest)

The 2026-12-04 old-store amendment left the run caps a person never set as USD amounts said at the
day's rate: the calibration's USD 10 and the handover test's USD 5 per run. Settings said "up to
about CHF 12.50" and CHF 6.25 at 1.25, CHF 7.00 and CHF 3.50 at 0.70, beside a cap that was set
and stayed. Point 2 of the 2026-12-03 amendment ("every budget is the CHF set; one helper builds
the USD") now covers the defaults too, as the session default CHF 5.00 already did
(`defaultSessionCapUsdMicro`).

1. **The defaults are CHF.** The calibration run's cap is CHF 8.00
   (`DEFAULT_CALIBRATION_RUN_CHF`), the handover test run's CHF 4.00 (`DEFAULT_HANDOVER_RUN_CHF`):
   the CHF the USD defaults stood for at 0.80, so an install at its usual rate runs as before.
2. **Their USD is built at the day's rate.** `jobDefaultUsdMicro` (`packages/runtime/src/jobs/
   calibration.ts`, over `budgetUsdOfChf`) gives the USD a default allows at the rate the run
   starts at: USD 6.40 and USD 3.20 at 1.25, USD 11.43 and USD 5.71 at 0.70. A caller with no
   rate (one that only schedules) reads it at 0.80.
3. **Settings shows the CHF.** The calibration's and the handover test's rows carry `budget_chf`
   8 and 4 with the USD they allow today (`budget_usd`), so the dialog opens at the CHF and sends
   the USD of the CHF typed at the day's rate. The calibration row's description says "up to
   about CHF 8.00" at every rate, and the calibration session's figure (`budgetChfMicro`) is the
   CHF as set, never the USD turned back.

The test is "w8j-carried-rest, wave 8: the monthly jobs' default run caps are CHF" in
`apps/ui/test/real-daemon.test.ts` (Settings and the caps the runs are held to at 0.70, 0.80 and
1.25), with the Settings dialog's case in `apps/ui/test/settings.test.tsx`.

## Amendment of 2026-12-04: an allowance typed at setup is the CHF typed (w8j-carried-rest)

The 2026-12-03 amendment's "Limits that stay as they were" left an allowance from the setup
question as USD: `fr setup` asked "Enter a number of USD" and kept that USD only
(`config.json`'s `planUsdMonthly`), so the CHF Settings read moved with the rate until the person
saved it again there. CHF 160 meant at 0.80 and typed as USD 200 read CHF 250.00 at 1.25 and
CHF 140.00 at 0.70.

1. **The setup question asks in CHF and keeps the CHF typed.** The question says the default in
   CHF at the rate of the run ("about CHF 40.00 a month at today's rate") and takes "160",
   "160.50", "160,50" or "CHF 160". `config.json` keeps `planChfMonthly` (the value) beside
   `planUsdMonthly` (its USD at that rate, for an earlier version), as a Settings save does, so
   the daemon reads the CHF at its rate of the day (`configPlanAllowance`) and the billing row
   keeps `planChfMicro`. The rate is FORERUNNER_CHF_PER_USD, else 0.80 (`chfPerUsdOfEnv`, the
   rate the daemon starts at too).
2. **`fr setup --plan-chf-monthly <chf>` is the CLI path in CHF**, kept the same way.
3. **An operator's USD stays USD.** `fr setup --plan-usd-monthly` and
   `FORERUNNER_PLAN_USD_MONTHLY` are an operator's explicit USD: kept as USD (the environment
   decides while it is set, and Settings says so), said in CHF at the day's rate. Giving both
   flags at once is refused before anything is stored.
4. **No setup path asks for a key's monthly cap.** The setup question, the CLI flags, the app's
   setup assistant and Settings were checked: none writes `limits.monthlyUsdMicro` or
   `monthlyChfMicro`. The store and the billing policy read a CHF figure when one is there.

This replaces "from the setup question" in the 2026-12-03 amendment's list of limits that stay:
only an operator's USD (the flag, the environment) keeps its USD.

The tests are "w8j-carried-rest, wave 8: an allowance typed at setup is the CHF typed" in
`packages/runtime/test/plan-allowance-route.test.ts` (the question and the CHF flag at 0.80, then
Settings, the billing row and the composed allowance at 1.25, 0.70 and 0.80; the USD flag kept as
USD; both flags refused) and its UI case in `apps/ui/test/real-daemon.test.ts` (Settings read at
the three rates through the app's client).

## Amendment of 2026-12-04: the start check's CHF and an old start line read the CHF set (w8j-plain-words)

Two figures still turned a USD back into CHF at the day's rate, so they could differ from the CHF
the person set.

1. **The start check's work budget is the CHF set less the reserve's CHF.** The check built the
   work budget as the session's USD less the review reserve, floored, then turned it back into
   CHF: CHF 8.00 at 0.70 gave CHF 6_399_999 micro, one micro short of the CHF 6.40 the CHF 8.00
   leaves. The check now carries the CHF the session is set to (the CHF typed; else the
   project's CHF, or the default CHF 5.00) and builds its CHF figures from it:
   `workBudgetChfMicro = chf - round(chf × reserve share)`. Its sentences, the chat's oversize
   warning and the session result's work budget read the same CHF. The USD the work may use is
   unchanged (the session's USD less the reserve, floored), so nothing may spend more.
2. **A `session.started` event an earlier version wrote reads its session's CHF.** Point 4 of
   the amendment above said such a line, USD only, "is said at the day's rate": a CHF 7.00
   session started at 0.80 read "CHF 10.94" at 1.25 and "CHF 6.13" at 0.70 while the meter
   beside it read CHF 7.00. Its session's row holds the CHF set (migration 0013 fills it, and a
   session's cap does not change after its start), so `GET /sessions/:id/events` and its stream
   fill the event's `budgetCapChfMicro` from the row (`withStartedChf`). This replaces the last
   sentence of point 4. A row without a CHF figure reads as before.

The tests are "w8j-plain-words, wave 8: one sentence for one fact, the CHF as set" in
`apps/ui/test/real-daemon.test.ts`: the start check at 0.70 and 1.25 with CHF 5.00 and CHF 8.00,
and a session an earlier version started read at 1.25 and 0.70 after a restart.

## Amendment of 2026-12-04: which figure each reader of a running session's cap uses (w8j-plain-words)

The amendment "a session's budget is the CHF typed" says a running session "keeps the USD it started
with until it ends". That is true of what may be spent, not of every figure read from the store, and
this says which reader uses which figure (W8j-rvst-adrread):

1. **What may be spent is the runner's cap, fixed at the start.** The runner builds the session's
   `SessionBudget` once, from the USD `startBudgetAt` gave at the start (`runner.ts`), and the hooks
   enforce that figure until the session ends. A rate that moves while it runs changes nothing it
   may spend.
2. **The store's USD is rebuilt at the reader's rate, for display only.** The session repository
   rebuilds `budget_cap_usd_micro` from `budget_cap_chf_micro` at the day's rate on every read
   (`SessionRepo.decode`). The screens say the CHF figure, which does not move; the hooks never
   read the rebuilt USD (`enforcement/` reads only the runner's `SessionBudget`).
3. **A continuation starts from the CHF.** It keeps what is left in CHF (point 3 of that
   amendment), and its own USD is built at the rate of its own start (point 2).

No code changed; the tests are those of the amendment above.

## Amendment of 2026-12-04: the default plan allowance is CHF 40.00 at every rate (sk-carried-nc)

Point 2 of this ADR says a budget the person is offered is the CHF set. The plan allowance's
default was not: it was USD 50 (`DEFAULT_PLAN_USD_MONTHLY`) said at the day's rate, so Settings
read "CHF 40.00 a month (the default)" at 0.80, CHF 62.50 at 1.25 and CHF 35.00 at 0.70, and the
setup question said "about CHF 40.00 a month at today's rate" (W8j-rvcr-allowdefault).

1. **The default is CHF 40.00 a month, its USD at the day's rate.** `DEFAULT_PLAN_CHF_MONTHLY`
   is the value; `resolvePlanAllowance` builds its USD at the rate it is given (the daemon's
   rate at start, the setup run's FORERUNNER_CHF_PER_USD) with `planAllowanceOfChf`, as the job
   defaults do. The subscription row the daemon seeds keeps `planChfMicro` beside the USD, so
   the store builds the USD again at the day's rate (`BillingSourceRepo.decode`).
2. **A row an earlier version seeded with the USD 50 default reads as the CHF default.** A
   subscription row holding exactly USD 50 and no CHF (`isEarlierDefault`) was the earlier
   default, not a value the person set, so the next start gives it CHF 40.00 at the day's rate.
   An allowance the person set in USD (`--plan-usd-monthly`, FORERUNNER_PLAN_USD_MONTHLY) is
   still that USD.
3. **One way to say an allowance (W8j-rvcr-allowformat).** The setup question, its summary and
   Settings say "CHF 40.00 a month" (`chfAMonth`): the question reads "press Enter for the
   default, CHF 40.00 a month", and an answer of 160 reads "Plan allowance CHF 160.00 a month
   accepted." This replaces the quoted words of point 1 of the amendment of 2026-12-03 on the
   setup question.

The tests are "sk-carried-nc, SK: the default allowance is CHF 40.00 at every rate" in
`packages/runtime/test/plan-allowance-route.test.ts` (0.80, 1.25 and 0.70, an old row, the setup
question) and "sk-carried-nc, SK: the default plan allowance is CHF 40.00 at the daemon's rate" in
`apps/ui/test/real-daemon.test.ts` (1.25, across a restart).

## Amendment of 2026-12-04: every figure of what was spent reads the CHF booked with it (sk-carried-nc)

Point 2 says CHF totals never change retroactively because the rate used is stored with each
entry. The session meter and its result read the ledger's CHF (U-074), but most other figures of
what was spent read the USD at the reader's rate: a session booked at 1.25 and read at 0.70 said
"Session over: 1 done. CHF 0.02." beside a meter at CHF 0.03, and a paused task read "CHF 0.11 of
CHF 0.12" at 1.25 and "CHF 0.06 of CHF 0.12" at 0.70 (W8j-mg4-loglines). The user guide said that
was intended; it was not.

1. **A sum of what was spent is the sum of the CHF booked.** `bookedMoney` (daemon/views.ts)
   turns a ledger sum into money: its `chf_micro` when it has entries, else the USD at the
   reader's rate (an earlier version's counter). The task's spent figure, the project's spend,
   Costs (the total, each bucket, by task and by credential), Settings' month on a credential
   (`PlanUsage.monthChfMicro`), "Left this month" in the start check (`monthLeftMoney`: the CHF
   set less the CHF booked) and the month sentences of the start gate read it. The start gate
   refuses a session budget above that same CHF figure (its USD at the day's rate), never above
   the cap's USD less the USD spent.
2. **A USD a line or a row carries reads at the rate its session booked at.** A log line's amount
   (a session's end, a review's cost, a started task's estimate), a run's cost in the task drawer
   and in a project's runs read at `bookedRate`: the session's ledger CHF over its USD. A session
   that booked nothing reads at the rate of its start line (its budget's CHF over the USD built for
   it that day); only a session with neither reads at today's rate.
3. **Budgets are unchanged.** A budget is still the CHF set, its USD at the day's rate
   (amendment of 2026-12-03); what is left of a budget is that CHF less the CHF booked.

No amendment above says a spent figure moves with the rate. The test is "sk-carried-nc, SK: what
was spent reads the CHF booked with it at every later rate" in `apps/ui/test/real-daemon.test.ts`
(booked at 1.25, read at 1.25 and after a restart at 0.70).

## Amendment of 2026-12-09: a figure of money is cut to whole centimes, never rounded up (A01)

A figure the person reads was rounded half-up wherever it was formatted, so it could say more
than there was: after a crash with 4,986,712 micro-CHF left the desktop's Update said "the CHF
4.99 left of its budget" while the phone's card said CHF 4.98 (it floored on its own), a task
given CHF 0.015 "paused at its budget of CHF 0.02", a helper's cap of CHF 0.296 read CHF 0.30,
and the session review's parts were each rounded on their own beside the total
(W8j-mgsk-leftcent, W8j-lce-budgetround, W8j-lce-reviewround, the helper cap figure).

1. **One rule for every figure shown: whole centimes toward zero.** `formatAmount` (billing and
   the UI) cuts with `unitsDown`; `floorToCents` (`packages/billing/src/cents.ts`, dependency
   free, so the UI reaches it through `@forerunner/runtime/session/money-words`) is the one
   helper. An amount above zero that would read "CHF 0.00" reads "less than CHF 0.01"
   (`moneyWords`, the UI's `chfWords`), the helper's cap included. Conversions between USD and
   CHF stay half-up (they are not figures shown), and so does what a Continue on a budget card
   adds (ADR 0112: a whole amount rounded up so the run has what it needs).
2. (Superseded in part by ADR 0128, amended 2026-12-23: what is left is no longer cut.) **What is left is the
   CHF set less the CHF booked, cut to whole centimes, and a Continue starts with exactly that.** `leftMoney` (`daemon/left-money.ts`) builds it for the interrupted
   session's Update (`crashContinueOf`, on the desktop and the phone), the session page's
   Continue (`waitBlockOf`), the start check's "Left this month" (`monthLeftMoney`) and the start
   a Continue sends (`prelude`: the earlier session's cap less its booked CHF and what a session
   that went on with it took). Its USD is that CHF at the day's rate. Before, the Continue started
   with the USD left turned back into CHF at the day's rate, another figure once the rate moved.
   A kept continuation of a session that waited for a credential keeps the same cut CHF (the
   amendment below on the continuation says how it reads the CHF booked).
3. **A CHF amount a person types has at most two decimals.** The fields (Start, the task drawer,
   New task, Settings' money fields and the monthly jobs' caps), the daemon's bodies
   (`BudgetChfMicro`: task, project and start bodies) and the commands (`budget.set`
   `amountChf`, `session.start` `budgetChf`, a task's `budgetChfMicro`, a monthly job's
   `budget_chf`) refuse more in one sentence: "A CHF amount has at most two decimals, like 0.01
   or 0.02." A limit stored off a centime before this rule reads cut to whole centimes.
4. **The parts of one total are shares of it.** A line that says a total in parts (the session
   review's planned tasks and own checks, or work and reviews) cuts them as the session log cuts
   each line's share (`centShares`: the running total cut to whole centimes less the one before),
   so they add up to the total the header says.
5. **A total of estimates is its rows as each reads, added up.** The plan card says each task's
   figure cut to whole centimes and its total as their sum, so the total adds up as read (W15-72:
   three rows of about CHF 0.44 total CHF 1.32, never 1.33). Approve and start's start line ("It
   promised 2 tasks, about CHF X.") and the session review's "against an estimate of" cut the sum
   of the estimates instead, so two tasks of CHF 0.1255 and CHF 0.1350 read "about CHF 0.25" on the
   card and "about CHF 0.26" in the session (W8f-left-24). One helper now gives all three:
   `rowsTotal` (`cents.ts`), each row cut, added up, or the exact sum when that is under a centime
   (it then reads "less than CHF 0.01"). The promise keeps its rows (`session.promised`
   `estimatesUsdMicro`); a promise written before it kept them reads its sum, cut, as before.

Tests: `apps/ui/test/real-daemon-budgets.test.ts` ("A01: what is left is cut to whole centimes
..." at 0.70, 0.80 and 1.25 across restarts; "A01: a typed CHF budget has at most two decimals
..."), `services/state-api/test/routes.test.ts` ("A01: the phone's Continue carries the CHF left
..."), `apps/ui/test/money-floor-a01.test.tsx`, `packages/runtime/test/helpers-visible.test.ts`
("A01: a helper's cap is never said above the cap"), `packages/runtime/test/session-review-inbox.test.ts`
(449,999 micro-CHF reads CHF 0.44), `packages/billing/test/money.test.ts`,
`packages/runtime/test/promise-total-a01.test.ts` (point 5 at 0.70, 0.80 and 1.25 over a
twelve-task plan at real prices) and `apps/ui/test/real-daemon-start-check.test.ts` ("learned
estimate: Approve and start's start line ...", the card's figure and the start line through the
real daemon).

## Amendment of 2026-12-09 on a line's own figure (A01)

The session page says each line's part of the session's spend where the line's sentence says its
own figure (`costQuote`). That place was found loosely: a paused run's quote was the last "it
spent CHF x" anywhere in its line, so a task titled "Fix: it spent CHF 9.99" whose pause line had
no figure of its own read "Fix: it spent less than CHF 0.01"; a failed run whose words ended
"(CHF 0.03)." had the model's figure replaced; and the page fell back to the last place the words
appeared. And the part, a centime more than the run's own figure at times, could read past what
the sentence bounds it by: "this run spent CHF 0.13, CHF 0.13 in all", or a helper "stopped at
its cap of CHF 0.29 ... for CHF 0.30" (W8j-lce-quotematch, W8j-lce-stopquote).

1. **A line's quote is the figure its own sentence wrote, found where it wrote it.** The run's
   sentence is its summary after "The run " at the line's end (`runSentenceAt`), its first spend
   figure the quote; a `task.finished` line has one only in its "finished" or "tried again" form
   matched whole, a helper's end only after how long it ran. A line with none says no part in its
   text: the page substitutes only at `costQuoteAt`.
2. **A part never reads past what its sentence bounds.** The daemon names `costQuoteMost`, the
   limit the sentence names less the room kept for its review, or a helper's cap, where the run's
   own figure is within it; the page reads a part above it at that most and gives the centime to
   the nearest line, earlier first, whose part was cut down, so the parts still add up to the
   header. A part below its own figure by more than a centime happens only where the sentence was
   written at another day's rate than the ledger booked (a run over midnight): its sentence stays
   true. A run's "this run spent CHF a, CHF b in all" whose part reaches what is left of b after
   its helpers says it in one figure, "it spent CHF b" (the earlier runs then spent less than a
   centime): never the run's figure and the task's in all as one figure twice.
3. **A chat yes covers the CHF its line said.** An ask line's "at most" (rounded up to the
   centime, as it is a promise of the most) is kept as `atMostChfMicro`; a Go ahead, a typed yes
   or Think it through budgets that CHF at today's rate, so its step says the line's figure and
   the pass spends no more CHF than the person accepted. Before, the yes kept the offer day's
   USD: offered at 0.80 with "at most CHF 0.04", a Go ahead at 1.25 said "at most CHF 0.07".

Tests: `packages/runtime/test/chat-depth.test.ts` ("A01: a Go ahead after the rate moved ...",
0.80 to 1.25, 0.80 to 0.70 and 1.25 to 0.70 across a restart), `packages/runtime/test/chat-depth-words.test.ts`,
`packages/runtime/test/quote-anchor.test.ts` (0.70, 0.80 and 1.25, a helper cap of CHF
0.296), `apps/ui/test/session-log-figures.test.ts` ("A01: a paused run's part is said where its
sentence wrote it ...", 400 random sessions of paused runs and helpers at real prices),
`apps/ui/test/session.test.tsx` ("A01: the page says a line's part only where ...") and
`apps/ui/test/real-daemon-quote-anchor.test.ts` (a run paused at 0.70, read again after a restart
at 1.25).

## Amendment of 2026-12-09: a credential wait's continuation goes on with the CHF its page names (A01)

A session the person started that ended to wait for its Claude credential keeps its
continuation with the rest of its budget, and its page names that rest: the wait block's figure
over the meter and Continue's "the CHF x left of its budget". The runner kept the CHF set less
the session row's live USD counter at the rate of the moment, while the page reads the CHF its
ledger booked; the counter misses what only the ledger books (the critic's review of a finished
task), so at 1.25 a CHF 8.00 session with CHF 0.16 booked went on with CHF 7.98 under a page
saying CHF 7.83, more than was left of the CHF set (SK-hv-2, rule continue-budget-chf-roundtrip).

1. **The continuation keeps the figure its page names.** `sessionLeftOf`
   (`daemon/left-money.ts`): the CHF set less the CHF the session's ledger booked (each entry at
   the rate of its day), cut to whole centimes, read by the wait block, the interrupted session's
   Continue and the runner's kept continuation alike. None is kept when that is under a centime:
   a continuation kept with CHF 0 would start with the project's default budget, as a start that
   names no budget does.
2. **It carries the CHF alone.** The CHF figure is the budget (W8i-chf-anchor): at the reset its
   session runs on the USD that CHF allows at that day's rate (`startBudgetAt`), whatever the rate
   when it was kept; that USD, spent to the last micro and booked at the same rate, never comes to
   more CHF than was kept. Its USD may differ from the USD left on the day it was kept, by design.

Tests: `apps/ui/test/real-daemon-continuation-money.test.ts` (booked at 0.70, 0.80 and 1.25, the
page, the kept continuation and the session that goes on after a restart at another rate),
`packages/runtime/test/continuation.test.ts` ("A01: the continuation a credential wait keeps
..."), `packages/runtime/test/left-money.test.ts` and `packages/runtime/test/start-gate.test.ts`
("A01: a continuation kept as CHF alone ...", every whole centime up to CHF 100.00 at 0.70, 0.80
and 1.25).

## Amendment of 2026-12-09: a task check's cost and an email command's cap and cost (A01)

The amendment of 2026-12-04 made every sum of what was spent the CHF booked. Three figures still
converted a USD at the reader's rate (SK-hv-17, rule spent-figure-from-booked-ledger): the
session's "Checked the task list after ..." line, chat's "Checking the tasks cost ..." and an
email session's completion "Cost:". An email command's cap was also read back from its USD.

1. **A task check's cost is the CHF its run booked.** `checkCostChf` (`session/task-check.ts`):
   the ledger's CHF for the check's run, its USD at the rate only when the ledger has no row.
   The session's line and chat's footer both read it.
2. **An email session's "Cost:" is the CHF its ledger booked.** The cloud runner hands the
   session result's `spentChfMicro` to the completion mail; the USD at today's rate is said only
   by an older caller that gives no CHF.
3. **The per-email cap is the CHF set.** The over-cap reply and the acknowledgement name that
   CHF; the task's budget is it beside its USD; the session is started on it, its USD at the rate
   when it starts (`startBudgetAt`), so a start queued across a rate change is given the cap the
   person set. An explicit USD cap stays a USD cap, its CHF at the day's rate.

Tests: `packages/runtime/test/task-check.test.ts` and `chat-fix-tasks.test.ts` (booked at 0.80,
read at 0.70 and 1.25), `packages/capabilities/test/email-commands.test.ts` ("A01: an email
command's cap and cost are the CHF set and the CHF booked", a 40-call session at Sonnet's list
price) and `services/cloud-runner/test/runner.test.ts` (an emailed task at 0.70 and 1.25).

## Amendment of 2026-12-09: the phone's log lines and the amount above which chat asks (A01)

Two figures part (a) of A01 left behind. The phone's session log (the state service's
`/sessions/:id/events`) read each line's USD at the service's rate while the desktop's reads it at
the rate its session booked at (point 2 of the amendment of 2026-12-04), so a review booked as
CHF 0.05 at 0.80 read CHF 0.04 at 0.70 and CHF 0.08 at 1.25 on the phone. And the amount above
which chat asks first took CHF 0.015 through `settings.set` and said it as CHF 0.01.

1. **The phone's log reads at the booked rate.** One helper, `sessionBookedRate`
   (`daemon/left-money.ts`), gives the rate for the desktop's log and the phone's.
2. **The amount above which chat asks first has at most two decimals**, refused in the one
   sentence every typed CHF is refused with.

Tests: `services/state-api/test/routes.test.ts` ("a session's log lines read at the rate it booked
at", at 0.70 and 1.25), `packages/commands/test/commands.test.ts` ("A01: CHF 0.015 and 0.008 are
refused ...") and `apps/ui/test/real-daemon-budgets.test.ts` ("CHF 0.015 is refused on a task,
...").

## Amendment of 2026-12-09: every place a CHF is typed, and every figure read, follows the rule (A01, fix-up 1)

The review of A01 found the rule of point 3 (amendment of 2026-12-09, "a figure of money is cut to
whole centimes") missing where a CHF is typed outside the desktop's fields, and guards of points 1,
3 and 4 that no test would miss:

- The phone's Remote amount field and its typed or spoken sentences took CHF 0.015: the card said
  CHF 0.01 while `amountChf` 0.015 was sent. The phone now refuses it in the one sentence at three
  places: the parser (`mobile/intent.ts`, a refusal and no plan), the card builder
  (`planAmountProblem` in `mobile/change-card.ts`, whatever built the plan) and the controller's
  one send (`sendPlan`). Phone chat says it in place and relays nothing. An undo restores a stored
  project budget or month cap in whole centimes. A decimal comma ("1,50") stays one amount.
- A monthly job's "Budget for the run (CHF)" refused 0.015 by greying out Apply with no word of
  why. The field is now a CHF field (`runChfProblem`) that says the one sentence, or why else it is
  refused, under it.
- The Claude subscription allowance (Settings, its route `POST /settings/plan-allowance`, the
  setup question and `fr setup --plan-chf-monthly`) kept 160.005 as CHF 160.01 and 99.999 as
  CHF 100.00. It is refused in the one sentence: the route answers 400 `validation` with
  `details.reason` `chf_decimals`, the setup question keeps the default and says why, the flag
  fails.
- The test daemon (`apps/ui/test/fake-daemon.ts`) refused none of the commands and answered the
  bodies 400 where the daemon answers 409 `conflict` `chf_decimals`; it now answers as the daemon
  does, and one probe (`apps/ui/test/chf-refusals.ts`) reads both.

Tests: `apps/ui/test/mobile-remote.test.tsx` and `apps/ui/test/mobile-intent.test.ts` ("A01
fixup1"), `apps/ui/test/money-typed-a01.test.tsx` (every desktop field, the stored half-centime on
Settings and the change card, the fake's answers), `apps/ui/test/settings-plan-allowance.test.tsx`,
`apps/ui/test/real-daemon-budgets.test.ts` ("A01 fixup1: the allowance takes at most two decimals",
across a restart), `packages/runtime/test/plan-allowance-route.test.ts`,
`packages/runtime/test/subscription-path.test.ts`, and for the figures read:
`packages/capabilities/test/email-commands.test.ts` (an email's Cost, CHF 3.717677 reads CHF 3.71),
`packages/commands/test/commands.test.ts` (the summary read aloud says the CHF booked at 1.25 on a
day at 0.70, CHF 5.60), `services/cloud-runner/test/runner.test.ts` (the email port runs on the
cap's CHF and hands the completion the CHF booked), `packages/runtime/test/run-indicator.test.ts`,
`apps/ui/test/mobile-change-card.test.ts`, `packages/critic/test/session-review.test.ts` and
`packages/runtime/test/promise-total-a01.test.ts` (the parts of CHF 0.18 add up to it). Each
fails when its guard is taken out.

## Amendment of 2026-12-09 on figures under a centime (A01 fix-up 2)

Point 1 of the first amendment of this day says an amount above zero that would read "CHF 0.00"
reads "less than CHF 0.01". The floor itself moved every amount of 5,000 to 9,999 micro-CHF from
"CHF 0.01" (half-up) to "CHF 0.00", so each place that formatted a spent or estimated figure
without `moneyWords` began to say money that was spent as none. The review of A01 fix-up 1 found
it in the session review ("cost CHF 0.00", "the ledger shows CHF 0.00" for a session that booked
CHF 0.0068); following the data found it in the session log's critic review line, the start line
and the line of a task made ready while a session ran, the task drawer's run line after a switch,
the switch lines, a plan's approval steps, the chat's facts about the last session, the
calibration notice, the model watch's eval cost, the summary's correction and the email's Cost.

1. **Every spent or estimated figure goes through the words.** The runtime's `chfMicroWords`
   and `chfWordsAt` (`src/money-words.ts`), `moneyWords` and `aboutWords`, the UI's `chfWords`,
   and the email module's `chfMicroWords` (the capabilities package cannot use the runtime's
   helper). A part of a total that cuts to zero but holds money reads "less than CHF 0.01" too.
   Nothing spent stays "CHF 0.00". A budget or cap the person typed has whole centimes and is
   said as typed. A guard (`packages/runtime/test/money-words-sweep.test.ts`) holds each source
   file to the bare formatter calls this sweep read, each with its reason.
2. **A figure the person set is said as set.** The session review's "budget" is the session's
   `budget_cap_chf_micro`, never its USD read back at the ledger's rate, which tiny rows each
   rounded on their own put a hair under the day's ("budget CHF 4.99" for CHF 5.00 at 1.25).
3. **A task's title or the model's words are never the summary's claim** (rule
   cost-quote-anchor, the amendment on a line's own figure): the review reads only the summary's
   own sentences (`ownSummaryText`), so a task titled "Fix: it spent CHF 9.99" files no cost
   finding and leaves the grade alone.
4. **Conversions that set a budget stay half-up.** `withRunChfSet` (`commands/settings.ts`) and
   `jobRunChf` (`jobs/calibration.ts`) turn a monthly job's legacy USD budget into the CHF kept,
   rounded half-up to the centime: they set a limit, they do not say a figure, and the CHF they
   keep is then said as set. A figure read back from them is cut like every other.

Tests: `packages/critic/test/session-review-a01-fixup2.test.ts`,
`packages/runtime/test/under-a-centime-a01.test.ts`,
`packages/runtime/test/session-review-inbox.test.ts` (the card and the corrected summary),
`packages/runtime/test/credential-switch.test.ts` (the drawer's run line),
`packages/capabilities/test/email-commands.test.ts` (the Cost, and a cap of CHF 0.60 at 1.30
whose USD reads back as 599,999 micro-CHF), and `apps/ui/test/real-daemon-quote-anchor.test.ts`
(the session review through the real daemon at 0.70 and 1.25, read again after a restart). Each
was run against the code before this amendment and failed.
