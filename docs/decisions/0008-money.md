# 0008 — Money: USD micro-units in the ledger, CHF at a daily rate, plan usage as a share

Date: 2026-10-20
Status: accepted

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
