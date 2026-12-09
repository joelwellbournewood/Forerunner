# Billing

`packages/billing`: billing sources, routing between them, the pricing table, the cost ledger
with its CHF view and plan-usage view, hard caps with the 80/100 rule and the review reserve,
and estimate-versus-actual tracking. ADR 0008 records the money decisions.

## Purpose

Every model call is paid by exactly one billing source of the human who owns the agent, is
priced in USD micro-units, converted to CHF at the day's rate, and written to the cost ledger.
The runtime asks `CapChecker` before each call whether the human's caps allow it. A prompt may
ask for budget; only this code and the runtime hooks can grant it.

## How it works

### Sources (`src/sources.ts`)

| Kind | What it is | Ledger kind | Cost in the ledger |
| --- | --- | --- | --- |
| `subscription` | Claude Pro/Max/Team login or `claude setup-token` token in the vault | `subscription` | Estimated API-equivalent (`usd_micro`) plus `plan_usage_share` (0..1) |
| `plan_credits` | Monthly API credits claimed into a Console org; used through that org's key | `plan_credits` | Exact, from the pricing table |
| `api_key` | Console API key in the vault | `api` | Exact, from the pricing table |
| `fake` | The test provider | `api` | Exact, from the pricing table |

`BillingSource` fields: `id`, `kind`, `humanId`, `label`, `credentialRef` (a secret *name*,
validated by `assertCredentialRef`, which rejects anything shaped like a token and never echoes
the value), `enabled`, `priority` (lower first within a kind), `limits`
(`monthlyUsdMicro`, `planShareCap`, `planUsdMicro`, `personalRunner`, `restingUntil`). `planUsdMicro` is a
subscription's allowance as an estimated API-equivalent per UTC month: the daemon computes the
plan usage share from the month's "subscription" ledger rows over it, and a share a probe or a
run reported wins when larger; the daemon always seeds one (`fr setup --plan-chf-monthly` or
its question in CHF, `fr setup --plan-usd-monthly`, `FORERUNNER_PLAN_USD_MONTHLY`, `config.json`,
else USD 50; ADR 0044 item 8), so the plan level
is never silently absent. In the app it is Settings → Claude subscription allowance (U-052):
the person enters CHF a month, `POST /settings/plan-allowance` converts at the day's rate and
writes USD to `config.json` (`subscription.planUsdMonthly`) and to the subscription row's
`limits.planUsdMicro`, so the next pick and plan share use it and the next start resolves it. `BillingSourceProbe.status(source)`
returns `{ available, planUsageShare?, monthSpentUsdMicro?, reason? }`; `FakeProbe` is the
test double, the daemon's probe is `VaultLedgerProbe` in the runtime (below).

**Limits set in CHF are the CHF set (w8j-chf-budgets, W8j-chf-credcap, 2026-12-03; ADR 0008's
amendment of 2026-12-03).** `limits` also takes `planChfMicro` (the allowance as the person set it)
and `monthlyChfMicro` (a key's monthly cap in CHF). When one is there it is the stored value: the
store's `BillingSourceRepo` rebuilds `planUsdMicro` / `monthlyUsdMicro` from it at the daemon's rate
as each row is read (`budgetAt`, `@forerunner/state/budget-chf`), so the pick, the plan share and
every screen compare against the USD it allows today. `POST /settings/plan-allowance` keeps the CHF
typed (`config.json` `subscription.planChfMonthly`, the row's `planChfMicro`) beside the USD at the
rate of the save. A stop on such a limit is keyed by the CHF figure (`limitKey` in policy.ts:
`chf<micro>`, else the USD), so a rate move does not open a second stop for the same limit. A limit
with no CHF figure keeps its USD, said at the day's rate (an operator's allowance from
`FORERUNNER_PLAN_USD_MONTHLY` or `fr setup --plan-usd-monthly`; the setup question and
`--plan-chf-monthly` keep the CHF typed, w8j-carried-rest). An earlier version's Settings save is read as
the CHF it typed: the daemon's start writes that save's CHF (its audit row) to config.json and the
row (ADR 0008's amendment of 2026-12-04; runtime `fillPlanChfOfSettingsSave`). No screen writes
`monthlyChfMicro` yet. Tests: packages/state/test/budget-chf.test.ts ("billing limits set in CHF"),
test/policy.test.ts ("a stop on a limit set in CHF"), and the runtime's plan-allowance-route.test.ts.

### Routing policy (`src/router.ts`)

`BillingRouter.pick({ humanId, agentId, runner, purpose, modelTier, order? })` returns
`{ source, status, reason, skipped }` or throws `ForerunnerError("unavailable")` whose
`details.skipped` lists every source and why it was not used.

**The person's order (U-078, ADR 0100).** `order` is the person's list of their credential
kinds, first used first (`ORDERABLE_KINDS`: `subscription`, `api_key`, `plan_credits`; the
stored form is read by `billingOrderOf`, which answers null for anything but a non-empty list
of distinct orderable kinds). When it is given, the survivors are ranked by it for **every**
purpose; a kind it does not name ranks after the named ones, in the purpose's own order. The
purpose's `preference` still decides which kinds a purpose may use at all, and the owner and
disabled invariants still hold. Without it (absent or empty) the ranking is the purpose's
`preference`, as before. The runtime reads it from `human.notify_prefs.billing_order`.

Two rules are invariants, not policy: a source is only ever used for its owner's agent (another
human's subscription is skipped with code `other_human`, even if it is the only source), and a
disabled source is never used. Everything else is data in `RoutingPolicy`:

| Field | Default | Meaning |
| --- | --- | --- |
| `planShareCap` | 0.95 | Subscription skipped when `planUsageShare >= cap` (`source.limits.planShareCap` overrides) |
| `subscriptionOnCloudRunner` | `personal_runner_only` | `never`, `personal_runner_only` (needs `limits.personalRunner === true`), `always` |
| `preference` | session/interactive/chat/critic: subscription, plan_credits, api_key, fake; batch: api_key, plan_credits, subscription, fake | Kinds in order per purpose; a kind not listed is never used for that purpose |
| `kindsForTier` | none | Optional allowlist of kinds per model tier (e.g. `{ fable: ["api_key", "plan_credits"] }`) |

Order of evaluation per source: owner, enabled, purpose preference, tier allowlist, cloud-runner
rule, probe status, rest after a usage limit, plan share cap, monthly limit. Survivors sort by
the person's order when given (else the preference rank), then `priority`, then id. Skip
codes: `other_human`, `disabled`, `purpose`, `tier`, `cloud_runner`, `unavailable`,
`cooldown`, `plan_share`, `monthly_limit`.

**The rest after a usage limit (ADR 0100).** A source whose provider answered that the
credential's limit is reached (a Claude subscription's usage limit, an API key's credit balance
or spend limit; the runtime's `provider_usage_limit`) gets `limits.restingUntil` (ISO): the
reset time the error named, else one hour from then. A probe reports
`BillingSourceStatus.restingUntil` while that time is ahead, and the router skips the source
with code `cooldown` ("resting after a usage limit until ..."; the skip carries `until`); the
router itself reads no clock.

**A refused credential and 'Wait' (U-078, ADR 0100 amended 2026-11-03).** A source whose
credential Anthropic refused carries `limits.refusedAt` (with `refusedKey`, a fingerprint of the
refused credential, never its value, and `refusedWhy`); a probe reports
`BillingSourceStatus.refused` while it stands and the router skips the source with code
`refused`. `limits.waiting` lists the projects whose work waits for the source (its reset, or a
new credential). Since run C (ADR 0118, amending 0100) an entry may carry `kept` (`{ by:
"continuation" | "person", continues?, budgetUsdMicro?, at, note? }`, the runtime's `KeptStart`): the
person's own session that waits to go on, or a Start the person pressed while the credential was
out; the runtime's wake starts only those, once, and prepares the other entries' work for the
person's next Start. `noteWait(sourceId, projectId, agentId, sessionId?, kept?)` keeps it, and
`takeReady` answers the entries with their `kept` and `sourceId`; `keepContinuation`,
`keepStartAtReset`, `dropKeptStart`, `keptContinuationOf` and `keptStartOf`
(`packages/runtime/src/wiring/billing-pick.ts`) read and write it with the limits' version
check. `keepStartAtReset` needs the project's entry on the source first: the runtime's
`continuations.keepStart` (a Start pressed while the credential rests, "Start at 15:40") calls
`noteWait` and then it (under "ask before API key" it first records the person's Wait for the
stop, `recordWait`, so `noteWait`'s ask files no card); the entry's `note` is the Start dialog's note, passed to the start. `RouteContext.waitOnRest`
("When my first choice runs out mid-session: Wait", task runs only): a resting source that
ranks ahead of every source that could serve makes `pick` throw `unavailable` with
`details.waitFor` ({ sourceId, kind, until, reason }) instead of moving on; a refused source
holds the same way (`reason: "refused"`, `until: null`; the session lead's default of
2026-11-03, ADR 0100 point 15); without it the next source serves, as before. Tests: `test/router.test.ts` ("skips a refused source", "'Wait'", "'Wait' holds to a refused
first choice too").

**What the task needs (U-078, the credential chooser; ADR 0100 amended).** The router knows
kinds and the order; what a task needs of its credential is the runtime's
(`packages/runtime/src/wiring/billing-pick.ts`): `capabilitiesOf(kind, facts)` says what each
credential can do on this install (reading web pages, searching, running commands, asking the
person), and `RouterTaskBilling.pick` groups the candidates by how many of the task's hard needs
they meet (`groupByNeeds`, page reading before search) and runs `BillingRouter.pick` on the best
group first, so the person's `order` decides among the credentials that can do the task, and a
later group serves only when no source of the earlier ones can now. The router itself is
unchanged: `TaskBillingRequest.needs` never reaches it.

**The pick from the daemon (ADR 0044).** The daemon calls `pick` once per task, from
`LoopTaskExecutor` through `RouterTaskBilling` (`packages/runtime/src/wiring/billing-pick.ts`),
with these inputs: `runner` is the session's (`pc` on the PC; the cloud runner picks once per
start, `services/cloud-runner/src/billing.ts`); `purpose` is `session`; `modelTier` is the
run's starting rung; the policy is `pcRoutingPolicy(personalRunner)` (the package default, with
`subscriptionOnCloudRunner: "always"` on a personal runner, which the PC is unless
`FORERUNNER_RUNNER_PERSONAL=0`); the sources are the daemon human's rows from the state store
(`stateSources`), seeded from the vault at every compose (`seedBillingSources`: a
`subscription` row for `anthropic_subscription_token` carrying the plan allowance in force as
`limits.planUsdMicro`, an `api_key` row for `anthropic_api_key`, both when both exist, a
`fake` row only when nothing else does and disabled once a real source is enabled); a
subscription is withheld before the router runs when the task's agent belongs to another
human (reported as skipped `other_human`, so the API key can still serve that agent), and a
`fake` row is withheld beside any real source (skipped `unavailable`: the stand-in never pays
for real work, so a subscription at its cap and an API key at its limit are `unavailable`,
never a run on the fake row); the
probe is `VaultLedgerProbe`: available when the vault holds the credential, `planUsageShare`
the larger of the month's `MAX(plan_usage_share)` on the source's ledger rows and the month's
"subscription" `usd_micro` over `limits.planUsdMicro`, `monthSpentUsdMicro` the month's sum.
A subscription pick runs the task on the Agent SDK driver, anything else on the loop driver;
the pick is the Run row's `billing_source_id` and an audit row `billing.pick` with the reason.

**Every other call, the person's order and the rest (U-078, ADR 0100).** The same
`RouterTaskBilling.pick` serves every non-task call too: the runtime's `RoutedProvider` asks it
per call with the caller's purpose (`chat`, `interactive`, `critic`, `batch`), so chat, the
intake, the critic, the model watch and the monthly jobs pay with the source the router picks
and their ledger rows name it, with the ledger kind of that source (`api`, `subscription` with
the plan share after the call, `plan_credits`). The pick reads the person's order
(`human.notify_prefs.billing_order`) every time and passes it as `RouteContext.order`; without
one, task runs keep the policy's order and the non-task calls use `CALL_FALLBACK_ORDER` (API
key, plan credits, subscription: ADR 0098's choice kept). `exclude` withholds a source the same
call just failed on (skipped `cooldown`). A source whose provider answered
`provider_usage_limit` rests: `RouterTaskBilling.rest` writes `limits.restingUntil` (the reset
the error named when it is ahead, else one hour, at most 32 days) and a `billing.rest` audit
row, and `VaultLedgerProbe` reports `restingUntil` while it is ahead, so the router skips the
source until then, also after a restart. `GET /settings/billing-order` shows each source with
whether a pick could use it now and why not, from the same rules.

### Pricing (`src/pricing.ts`)

`BUILTIN_PRICING` is keyed by canonical model id (`canonicalModelId` strips `anthropic.`,
dated suffixes, `-v1:0`, `-latest`, `[1m]`). Each row has `input_per_mtok_usd`,
`output_per_mtok_usd`, `cache_read_per_mtok_usd`, `cache_write_per_mtok_usd`, `source`
(`list` | `assumed` | `override`), `as_of` and optional `notes`. Cache defaults follow the price
list: reads 10% of input, writes 125% (models with a different list price for reads carry it
explicitly). `costOf(usage, model)` returns `usd_micro = tokens * price_per_mtok`, rounded
half-up once; an unknown model throws `ForerunnerError("validation")`, never a silent zero.
`estimateUsdMicro({ inputTokens, maxOutputTokens, cachedInputTokens })` is the pre-call worst
case, never below what the provider can bill (ADR 0112, amendment of 2026-11-03, 'cost'): the
runtime's agent loop caches its conversation, so `cachedInputTokens` (the prefix the run's
previous call read from and wrote to the cache, while that call started less than
`CACHE_TTL_MS` less the loop's margin ago) is priced at the cache-read price, the rest of the
input at the cache-write price (the history breakpoint writes it; below the minimum cacheable
length the input price applies, which the write price covers; a row whose write price is below
its input price is priced at the input price), and `max_tokens` at the output price. With no
`cachedInputTokens` the whole input is at the write price. Before, the whole input was priced at
the input price, which a cache write (1.25 times) exceeds. `CACHE_TTL_MS` is the provider's
five-minute entry lifetime, counted from the start of the request that wrote or read it.
`cacheSavingsUsdMicro` values cache reads at the full input price. Tests: `pricing.test.ts`
("the pre-call worst case of a cached conversation").

**Web search ('web-search', the owner's decision of 2026-11-02, ADR 0107 amended 2026-11-08):**
Anthropic bills each web search on an API key at USD 10 per 1,000 (`WEB_SEARCH_USD_MICRO`,
10,000 micro-USD), on top of the tokens; a failed search is not billed, and a search's results
are counted as input inside the same call. `TokenUsage.web_search_requests` (the provider's
`usage.server_tool_use.web_search_requests`) adds that price in `costOf`, so the runtime's
`pricingFor` cost, the ledger row, the budget hooks, the Run row and the bench's model-call log
hold it. `webSearchWorstCaseUsdMicro(n, model)` is what `n` searches may add to a call before it
is made: `n` x (the search price + `WEB_SEARCH_RESULT_TOKENS` (20,000) at the price a new input
token can cost, the cache-write price, never below the input price); the agent loop adds it to
the call's `estimateUsdMicro` and sets the call's `max_uses` so it fits the money left, for a
work run only the money below its wrap-up line (ADR 0112). The whole estimate goes to every cap;
the run's wrap-up line and its wrap-up use the tokens' worst case alone, so offering search moves
neither (review of 'web-search': ten searches' worst case had moved a research run's reserve to
about 60% of its cap). The allowance is about three times the provider's own example of one
search's results; a call that used more is seen by the next precheck, and the run's log names
it. Live check 4 measures it. Tests: `loop-web-search.test.ts` ("the run's cost holds the
search", "max_uses never lets the searches' worst case pass the money left", the allowance and
the overshoot, "offering search leaves a research run's wrap-up line where it is", "a run that
reaches its line hears the wrap-up at the same spend").

**Fast mode rows (spec D.20, ADR 0057):** Opus fast mode is the same model requested with
the provider's speed parameter, priced apart under its own row named for the variant:
`<canonical base id>-fast` (`FAST_MODE_SUFFIX`). `claude-opus-5-5-fast` is the published
generally-available price (8 / 40, twice 4 / 20; `source: "list"`, `as_of` 2026-10-25, read off
the provider's fast-mode page and the "Fast mode pricing" section of its pricing page) with the
prompt-caching multipliers on top: cache writes 10 (5-minute writes, 1.25x input, as every
row's `cache_write_per_mtok_usd`) and cache hits 0.4 (0.05x input, as the `claude-opus-5-5`
row). `claude-opus-4-6-fast` is the research-preview list price published when ADR 0057 was
written (30 / 150, six times 5 / 25, cache multipliers on top); see Known issues. Every fast
row's notes carry `FAST_MODE_RATE_NOTE` ("published fast-mode rate"); whether that model's fast
mode is generally available or a research preview is stated in the row's own notes. The helpers name the
variant: `fastModeVariantId(id)` (a variant stays itself), `fastModeBaseId(id)` (null for a
standard id), `isFastModeVariant(id)`; `canonicalModelId` keeps the suffix, so the variant is a
row of its own and never a spelling of the base. `fastModeBillable(kind)` is the API-only rule:
true for `api_key` and `fake` (which bills like the API), false for `subscription` and
`plan_credits`. Because the runtime records the variant as the run's model, the ledger rows,
`allocation().byModel`, the cost views and `estimateUsdMicro` show and price it apart with no
special case here; an override in `pricing.json` corrects the variant without touching the
standard row.

**Overrides without a release:** `loadPricing()` merges `<appDirs().config>/pricing.json`
(`FORERUNNER_HOME` honoured) over the built-in table. A known model may be partially
overridden (the row is then marked `source: "override"`); a new model needs all four prices and
`as_of`. A malformed file throws so a typo cannot silently zero a price. Example:

```json
{
  "claude-sonnet-5-5": { "input_per_mtok_usd": 2.5, "as_of": "2026-11-03" },
  "claude-new-model": {
    "input_per_mtok_usd": 1, "output_per_mtok_usd": 5,
    "cache_read_per_mtok_usd": 0.1, "cache_write_per_mtok_usd": 1.25,
    "as_of": "2026-11-03", "notes": "added by the model watch"
  }
}
```

### CHF conversion (`src/rates.ts`, `src/money.ts`)

Amounts are integers in micro-units (`usdMicro`, `chfMicro`, `fromCents`, `formatChf`,
`formatUsd` with two decimals). Conversions round half-up, ties away from zero. A figure shown
is cut to whole centimes toward zero (A01, ADR 0008's amendment of 2026-12-09): `formatAmount`
cuts with `unitsDown`, and `src/cents.ts` (dependency free, so the UI reaches it through
`@forerunner/runtime/session/money-words`) holds the one rule: `floorToCents`, `isWholeCents`,
`hasMoreThanTwoDecimals` and `numberHasMoreThanTwoDecimals` (a typed CHF amount has at most two
decimals, refused with `CHF_TWO_DECIMALS`) and `centShares` (the parts of one total, each the
running total cut to whole centimes less the one before, so they add up to the cut total) and
`rowsTotal` (a total of estimates as its rows read: each cut, added up, the exact sum when that
is under a centime; the plan card, the start line and the review's estimate, ADR 0008 point 5).
Tests: `test/money.test.ts` ("A01: the edges ..."), the runtime's `test/promise-total-a01.test.ts`.
`RateSource.quote(dateIso)` gives `{ chfPerUsd, requestedDate, rateDate, origin, fetchedAt }`.
`FrankfurterRateSource` fetches `https://api.frankfurter.app/latest?from=USD&to=CHF` (or
`/<date>` for past days), caches each day's rate in `<appDirs().cache>/rates-usd-chf.json`
(atomic write, newest 400 days kept) and never throws for lack of network: `origin` is
`frankfurter` (live), `cache` (today's cached value), `fallback` (newest cached day on or before
the requested one) or `default` (`DEFAULT_CHF_PER_USD = 0.80`, only when the cache is empty).
`FixedRateSource(rate)` is for tests and pinned rates. The ledger stores `rate_chf_per_usd`
with every entry, so CHF totals never move after the fact.

### Ledger and the plan-usage view (`src/ledger.ts`, `src/sink.ts`)

`CostLedger.record({ usage, model, source, scope, specialist?, planUsageShare?, occurredAt?,
tokensBeforeCompression?, tokensAfterCompression?, usdMicroActual? })` prices the run (a
provider-reported `usdMicroActual` wins), converts at the rate for `occurredAt`, sets `kind`
from the source kind and writes through `LedgerSink.record`. It returns
`{ entry, rate, estimated }`; `estimated` is true for subscription entries, which the UI labels
"plan usage, est. API-equivalent" and shows next to `plan_usage_share`. `totals(filter)` sums any
combination of human, project, session, task, run and time window with a per-kind split;
`monthTotals(humanId)` uses the UTC calendar month. `allocation({ projectId }, outcomeLookup)`
groups by specialist, model and task with runs, tasks, accepted/rejected/open counts,
`successRate` (accepted over decided) and `costPerAcceptedTaskUsdMicro`.

**Savings (ADR 0003 section 3; requirement I.7).** `savings(filter | sessionId)` returns a
`SavingsReport` computed at read time from the Run rows, never from ledger rows: `cost_ledger`
stays spend-only and nothing in it is netted. Three lines are kept apart: `compression`
("estimated": `tokens_before_compression - tokens_after_compression` x the model's input price,
`compressionSavingsUsdMicro`), `cache` ("measured": `cache_read_tokens` x (input price - cache
read price), `cacheSavingsUsdMicro`, with `usdMicroAtFullPrice` / `usdMicroPaid` and the
`cacheWriteTokens` beside it because writes cost 1.25x) and `headroom` (the proxy's own count
from `session.headroom_saved_tokens`, tokens only because a session spans models). Each run is
rounded half-up once in USD micro (ADR 0008) and converted to CHF at `rate_chf_per_usd` of the
run's own ledger entry (`cost_ledger.run_id`; a run without an entry is quoted for its day), then
the integers are summed. `byProject`, `bySpecialist` and `byModel` allocate the same fields
(`SavingsBucket`), `transforms` counts how often each context transform fired, `unpricedRuns`
counts runs whose model has no price row (tokens shown, money honestly zero). A price correction
changes past savings figures, never past spend; that is why savings are not ledger entries.

Sources: `RunSource.listRuns(filter)` and `SessionSource.listSessions(filter)` (optional
`CostLedgerOptions.runs` / `.sessions`); the runtime's `StateLedgerStore` implements both over
the state store (a session filter reads the session's runs; other filters go through the
matching ledger entries' `run_id` / `session_id`). Without a `RunSource` the ledger entries stand
in (`entriesAsRuns`, one run per `run_id`, cache tokens summed), which is what the in-memory
tests use. The daemon's cost view (`costView` in `packages/runtime/src/daemon/views.ts`) shows
`savings.compressionTokens` / `cacheTokens` and the two money pairs from this report.

`LedgerSink` / `LedgerQuery` are the only storage the package needs; `InMemoryLedger`
implements both. The state adapter maps them to `CostLedgerRepo.record` / `.sum` / list with
the same column names (`LedgerFilter` matches `CostFilter`, `LedgerSum` matches `CostSum`).

**A subscription run's rows (ADR 0044).** The runtime's hooks write one row per model call
through `StateLedger` (`packages/runtime/src/wiring/state-ports.ts`), not through
`CostLedger.record`: for a subscription run they carry `kind: "subscription"`, `usd_micro` as
the API-equivalent at list price from the pricing table in force, and `plan_usage_share` as
the run's closure reports it (the month's rows before the run plus the run's spend so far over
`limits.planUsdMicro`; without an allowance the share the pick saw). The session budget and
`CapChecker` sum `usd_micro` regardless of kind, so a subscription run counts against the
session, task, run and month caps as the ledger says, and the plan level is checked on top
(`planUsageShare` against `planShareCap`, 80% finish-current, 100% stop).

### A longer chat answer's budget (d1109-chat-depth, ADR 0091 amended)

A chat answer that thinks longer (`packages/runtime/src/conversation/agent.ts`) runs within its
own `SessionBudget`: min(the person's `chat_ask_above` at the day's rate, the outer room) when it
goes ahead without asking (fixup-d1109-chat-depth: before, also twice the median, so cheap past
answers made a pass wrap up early), min(the "at most" its ask line or Think it through's press
named, the room) after a yes. "At most" is twice the estimate rounded up to the centime; the estimate is the
median cost of the last 20 answers on that rung and model, else five worst cases of the pass's
first call; the floor is three worst cases (below it nothing runs). The outer room is
`CapChecker.room` over the month cap and the project's budget (the smaller names the cap line).
No daily sum. Every call is booked on the ledger as before (run id `<turn id>:thorough`), a
stopped one too; the reply's cost is the turn's rows. On a Claude subscription the same
API-equivalent figures are used.

### Caps (`src/caps.ts`, `src/defaults.ts`)

`Caps = { monthUsdMicro, projectUsdMicro?, sessionUsdMicro, taskUsdMicro?, runUsdMicro?,
reserveShare (0.15..0.25, default 0.2), planShareCap (default 0.95) }`. Defaults come from
`capsFromChf({}, rate)`: CHF 150 per human per month and CHF 5 per session, converted at the
day's rate when the caps are built. `defaultSessionCapUsdMicro(rate)` is the default session cap
alone (CHF 5.00 at the rate): the daemon's `sessionCapNow`, commands' `sessionBudgetOf` and the
cloud runner read it for a session with no budget of its own (w8i-redo-words,
W8i-chf-sessiondefault, 2026-12-03; before, the daemon and the runner kept USD 6.25). `CapChecker.check(scope, estimateUsdMicro, { phase })`
sums the ledger per level the scope names (month by human and UTC month, project, session,
task, run) and adds the estimate:

| Projected spend | Decision | Meaning for the runtime |
| --- | --- | --- |
| below 80% of every cap | `allow` | proceed |
| at or above 80% of any cap | `finish_current` | finish the current task, start no new work |
| at or above 100% of any cap | `stop` | stop and ask the human |

Thresholds compare integers (`projected >= roundHalfUp(cap * 0.8)`), so 79.9% allows and 80.0%
does not. The **review reserve**: in phase `work`, session spend plus estimate above
`sessionCap * (1 - reserveShare)` yields `finish_current` even below 80%; phase `review` may use
the reserve. **Plan usage**: with `planUsageShare` for a subscription source, 80% of
`planShareCap` yields `finish_current` and reaching it yields `stop`. The result names the level
with the worst decision (tightest ratio on ties), `spent`, `cap`, `remaining`, `ratio`, a
human-readable `message` and every measured level. The check is pure given the ledger and the
clock.

`CapChecker.room(scope, opts)` is the inverse the runtime sizes a call's output cap with (ADR
0028, amendment of 2026-10-26): the largest estimate `check` answers without a worse decision
than the scope has now. Per money level (the plan share is a share, not USD, and is skipped):
while the level is at `allow`, strictly below its finish-current line (and, in phase `work`,
the session level at most up to the review reserve); once it is past that line, strictly
below its stop line. It uses the checker's own `thresholds`, so a `stopAt` below 1 is
honoured. The smallest over the levels, never negative; undefined when no money level
applies.

### Estimates (`src/estimates.ts`)

`EstimateTracker.record(specialist, taskType, estimate, actual)` keeps `(actual - estimate) /
max(estimate, 1)` clamped to [-1, 10]. `errorStats(specialist, taskType?)` gives `n`,
`meanAbsErrorRatio` and `bias`; `suggestedMultiplier` is `1 + bias * n / (n + 3)` clamped to
[0.5, 3], which the planner applies to its next estimate. `toJSON` / `fromJSON` persist it.

### The credential policy and stops (`src/policy.ts`, [ADR 0120](../decisions/0120-which-claude-does-the-work.md))

`CREDENTIAL_POLICIES` are the five presets; `ruleOf(id)` gives `{order, whenStopped: next | ask |
wait, kinds}` (`key_only` leaves the subscription out). `credentialPolicyOf(prefs)` reads the
stored `credential_policy`, else derives the earlier choice (`billing_order`, `mid_session_limit`)
at every read, else the default preset (`DEFAULT_CREDENTIAL_POLICY`, `chosen: "default"`).
`moneyRank` orders them by how much money they can move without the person. `stopOf(source,
status, nowMs, planShareCap)` names a source's stop (`limit`, `refused`, `share`, `key_month`), its
end (a share or a month cap: the next month's start UTC) and its key (a new rest, refusal, raised
allowance or cap, or month gives another key); `grantOf` reads `limits.grant`.

The router (`RouteContext.whenStopped`, `heldNow`, `kinds`, `nowMs`) holds every stop under
`wait` and `ask` (`details.waitFor {sourceId, kind, reason, until, stopKey, ask}`); under `next` the
next source serves. A grant for the current stop key lets the granted kind serve, never for
`batch`. The fake row is never left out by `kinds`. `BillingSourceLimits` gains (append-only)
`asking`, `grant`, `switchNotified`, `refusedCard` and `refusedCategory`; none holds a credential.
Tests: `policy.test.ts`, `router.test.ts` ("d1109-cred-engine, run C").

**The share reached mid-run** (l4-cred-engine L4-creds-1, CE-6, 2026-11-22): the hooks' plan level
still refuses the call that would pass the share (caps unchanged); the executor reads that refusal
as the subscription's stop `share`, so the policy decides (next: the key from the kept work; ask:
one card; wait: the person's session goes on at the month's start UTC). `limits.planAllowanceSetAt`
(append-only) is the time the person last set the allowance in Settings: the probe's reported
share counts only the rows booked since then (theirs were worked out with the old allowance), so
a raised allowance ends the stop at once; the month's spend over the allowance in force still
counts whole. The runtime's `takeReady` keeps a wait on the share or a key's monthly cap until the
stop ends, as the pick does (before, every wake took it and the waiting session went on into the
same stop).

`RouteContext.nowMs` is required (l4-cred-engine L4-creds-3): the router never reads the system
clock (before, `ctx.nowMs ?? Date.now()`); the runtime's `RouterTaskBilling` passes its Clock.

`CREDENTIAL_POLICY_LABELS`, `credentialPolicyLabel` and `credentialPolicyEffectWords` are the
presets' names and one-line effects (d1109-cred-screens: the Settings section, the Changes row and
the read-back use the same words; `@forerunner/billing/policy` is imported by the UI's fake daemon,
so it stays free of Node modules).

## How to change it

- **Provider rule change** (subscription allowed on cloud, plan credits order, a new cap):
  edit `DEFAULT_ROUTING_POLICY` in `src/router.ts`, or pass a `RoutingPolicy` when constructing
  the router. Add a test in `test/router.test.ts` for the new rule. Nothing else changes.
- **A price changed or a model launched:** write `<config>/pricing.json` (model watch or human)
  and, when confident, update `BUILTIN_PRICING` with the `as_of` date. Keep the loud banner.
- **New source kind:** extend `BillingSourceKind`, `ledgerKindFor`, the schema in
  `src/sources.ts` and every `preference` list; the state package's `BILLING_KINDS` and
  `COST_KINDS` must agree.
- **A fast-mode variant for another model:** add a `<base>-fast` row next to the base row
  (the runtime applies fast mode only to an Opus id whose variant has a row, so a missing row
  leaves runs standard with an audit row rather than unpriced) and extend
  `test/fast-mode-pricing.test.ts`.
- **Thresholds:** `FINISH_CURRENT_AT`, `STOP_AT`, `DEFAULT_RESERVE_SHARE`, the reserve range
  and `DEFAULT_PLAN_SHARE_CAP` are constants; `CapChecker` accepts per-instance thresholds.
- **Another currency:** `money.ts` is currency-agnostic; `rates.ts` would need a second pair
  and the ledger a column.

## Tests

`pnpm exec vitest run --project unit packages/billing/test` (10 files, 104 tests, no network):
`fast-mode-pricing.test.ts` pins the fast rows (the 5.5 row at the published 8 / 40 / 0.4 / 10,
twice the standard row, `source: "list"`, not called a research preview; the 4.6 list row, the variant naming, costs and estimates at the variant's rate, an override of the
variant alone, the API-only rule, the ledger and `allocation().byModel` listing the variant
apart); money
rounding and formatting; rate fetch, cache, fallback and default flag with an injected fetch;
pricing math including cache tokens, unknown model, id normalisation and overrides; source
validation and the credential-shaped `credentialRef` rejection; every routing rule and the
cross-human invariant, the person's order for every purpose (and the defaults unchanged without
one), the `cooldown` skip and the stored order's reading (`billingOrderOf`); ledger record, totals, month window, allocation and savings with the
in-memory sink, plus savings from Run rows through a `RunSource` (ADR 0008 half-up rounding at
the 0.5 micro boundary, CHF at each run's own rate, allocation by project / specialist / model,
transform counts, Headroom session totals, `entriesAsRuns` folding); cap boundaries (79.9 / 80 /
100%), every level, the reserve, plan share and determinism; the estimate tracker and the CHF
defaults. All time comes from `SimulatedClock`. The runtime's `views.test.ts` and
`executor-context.test.ts` prove the cost view prices a compressed run through the state store.

## Known issues

- Opus 5 and Opus 4.8 fast mode (USD 10 / 50 per MTok, research preview, beta header
  `fast-mode-2026-02-01`) have no `-fast` price rows: a ladder that puts either on the Opus rung
  in a fast-mode project runs at standard speed with the stated reason (no price row), which is
  correct but not offered. Add the rows (and the per-model beta header) if those models are used.
- `cost_ledger` carries no compression columns by design (ADR 0003): `savings()` reads the Run
  and Session rows. The `tokensBeforeCompression` / `tokensAfterCompression` fields on
  `LedgerEntry` are kept for the in-memory sink and are not written by the state adapter.
- Haiku 5.5's second price tier above 100K prompt tokens is not modelled; costs there are
  under-estimated by up to 5x until a tiered price row exists.
- Until 2026-10-25 `claude-opus-5-5-fast` was `source: "assumed"` at 24 / 120 (6x the standard
  row, copied from Opus 4.6's research-preview multiplier). That over-priced every fast 5.5 run
  threefold. The provider's fast-mode and pricing pages (checked 2026-10-25) list Opus 5.5 fast
  mode as generally available at 8 / 40; the row now carries that price (ADR 0057 amendment).
- The provider no longer lists Opus 4.6 as a fast-mode model (fast-mode page, 2026-10-25): a
  request on 4.6 with `speed: "fast"` succeeds but runs at the standard speed (`usage.speed:
  "standard"`). Forerunner would still record and price such a run at the `claude-opus-4-6-fast`
  row (30 / 150), because the runtime does not read `usage.speed` (ADR 0057, Consequences). The
  default ladder runs Opus 5.5, so this only bites a ladder or override that puts 4.6 on the Opus
  rung. Follow-up: price each run by the `usage.speed` the response reports, then retire or
  correct the 4.6 row. Its numbers are unchanged here.
- 5.5-generation prices were taken from the provider reference cached on 2026-10-06. The model
  watch must confirm them weekly; `as_of` says when a row was last confirmed.
- The live `BillingSourceProbe` (plan usage from the subscription, spend from the Console) is
  not in this package; routing uses whatever the probe reports. The daemon's `VaultLedgerProbe`
  reads the ledger: the plan share is the month's subscription spend at list price over
  `limits.planUsdMicro` (always seeded: the setup input, else a default of USD 50), an estimate
  that may stop subscription work before the real plan would until a probe reports the
  provider's share; the live harness checks the plan level with a real token (BLOCKERS.md).
- The rest after a usage limit (ADR 0100) is read off what the providers say: Claude Code's
  `rate_limit_event` (`status: "rejected"`, `resetsAt`) and its "You've hit your limit" text,
  and the Messages API's documented 400/402/429 bodies. These were checked against the Agent
  SDK 0.3.304 binary and the API docs on 2026-10-31, with stand-ins in the tests; a real
  subscription at its limit and a real key with an empty balance have not been seen yet (the
  live harness, BLOCKERS.md). A limit the classification does not recognise stays the call's
  error, shown to the person, and nothing rests.

l4-money-pause, run L4 (2026-11-22, L4-money-109): the session level's note at the work line says "review reserve 20% of the session cap is kept for the critic's reviews" (before: "for review and fixes"; a fix after a send-back is work and stops below it). L4-money-103 reads what the month's cap and the project's budget still allow through `check` (`EnforcementHooks.outerRemainder` in the runtime); no check changed.
