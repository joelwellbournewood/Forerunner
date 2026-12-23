# 0128 — One currency: US dollars

Date: 2026-12-22
Status: accepted

Deciders: the owner (D1, D3 and D9 of 2026-12-22, `docs/status/handoff/NEXT-SESSION.md`): the whole
app is in the billing currency, dollars everywhere for everything; spend to the nearest cent, never
floored; limits set in francs are converted once, with a notice. Replaces the currency part of
ADR 0008 (points 2 to 4 and its amendments of 2026-12-03, 2026-12-04 and 2026-12-09). Where an
earlier record names an amount in CHF, the figure stands for how the app was then.

## Context

Claude is charged in US dollars. Until now every limit was a figure in Swiss francs with the dollars
it allowed at the day's exchange rate beside it, every ledger row held both and the rate, and each
screen, command and service turned one into the other. Keeping the two in step took ADR 0008 eighteen
amendments in seven days (2026-12-03 to 2026-12-09): a limit moved when the rate did, a figure read a
cent apart on two screens, a card asked for one amount and the start spent another.

Amounts were also cut toward zero, so $0.0199 read as $0.01 and what a person added up was less than
what Anthropic charged.

## Options

1. **Keep francs, fix the conversions.** Every new figure is a new place for the two to differ.
2. **Dollars inside, francs on screen.** The rate still decides what a limit means on a given day.
3. **Dollars only.** Chosen: what is typed, stored, enforced, charged and shown is one number.

## Decision

1. **Every amount is US dollars, held as whole micro-dollars** (`*_usd_micro`, `usdMicro`;
   1 USD = 1 000 000). Nothing reads an exchange rate: the rate source, `FORERUNNER_CHF_PER_USD` and
   every `chf` field are gone from the code, the daemon's API, the state service and the cloud runner.
2. **One set of words** (`packages/billing/src/cents.ts`; screens reach it through
   `@forerunner/runtime/session/money-words`). A figure is shown to the nearest cent, "$1,250.00".
   Above zero and under a cent it reads "less than $0.01", never "$0.00". Limits are enforced on the
   exact micro-dollars. What is left of a budget is kept and shown the same way (amended 2026-12-23: it
   was cut to whole cents, so $0.02 spent of $0.59 left "$0.56"); under a cent nothing is left, and
   the amount a screen says is left can always be typed (`aboveLeft`). A
   total of estimates is its tasks' figures added up as they read, on every screen (`rowsTotal`). Every other
   figure is its own, the same on the session's log, the task and Costs, and a line says so when rounding
   makes a list differ from its total (ADR 0131; the log used to share the session's total out over its
   lines).
3. **Typed amounts** are "5", "$5", "5.50", "5,50", "USD 5" or "5 dollars", with at most two decimals.
   "1,250" is a thousand two hundred and fifty; "1.250" could be $1,250 or $1.25, so both are named and
   neither is taken. In a sentence "50 cents", "5 bucks", "2k" and "1 250" are the dollars they name, and
   words after an amount that are not understood are asked, never left out. Another
   currency ("CHF 5", "5 francs", "20 Fr.", "€5") is refused in words; it is never taken as dollars.
4. **Limits set in francs become dollars once** (`packages/runtime/src/setup/francs-to-dollars.ts`), as
   the daemon starts and before anything reads a limit:
   - dollars = francs / the rate, to the nearest cent. The rate is `FORERUNNER_CHF_PER_USD` if it is
     still set (read here only), else the one the last spending was booked at, else 0.80. A raised
     session budget keeps the rate it was made with.
   - A limit still at the figure the app came with keeps its number: CHF 150.00 becomes $150.00.
   - Each franc figure is taken away in the step that writes its dollars, all in one transaction with
     the notice. So a second start finds nothing to convert, and no change is left untold. If it
     cannot be done, the app does not start: work must not run on limits nobody set.
   - One card in the Inbox, "Forerunner now counts in US dollars", names each limit as it was and is, the
     budgets of unfinished tasks among them.
   - What a person can still act on goes with the limits: a change that offers Undo, the card of a
     task that stopped at its budget, and each session's result, which screens show beside the
     ledger's dollars (`francs-in-records.ts`). Undoing a budget set before the change puts back what
     it allowed then; a limit at the figure the app came with keeps its number here too.
   - **Only the app's own amounts are converted**: numbers in fields named for francs, and the
     sentences the app wrote around them, never what stands in quotes. "CHF 49 a month" in a task, an
     email that waits for a yes, a note or a brief is the person's text and stays as it is.
   - **A change in francs that still waits for a yes is taken back**, and the notice quotes it. It was a franc figure against another; after the conversion a yes to either is a guess.
   - A franc amount that still arrives afterwards, from a phone page loaded before, from the phone's
     queue or through the raw project settings route, is refused in words, also inside a setting.
     Dropped as an unknown field, "CHF 2.00" for a session would have run it on the usual $5.00.
   - A `config.json` that cannot be written is converted again at every start and told once.
5. **History stays as it was written.** Spending was always stored in dollars, so sums, savings and
   learned estimates are unchanged. The franc columns stay in the store, unread and unwritten, because a
   migration that drops them would break an older Forerunner on the same shared store. A session keeps
   the dollars it ran with. An answered card, a change that can no longer be undone and a line of an
   old session log keep the francs they name.

## Consequences

- A figure on screen can be compared with Anthropic's own bill.
- On a store two people share, both should update. Each person's own limits are converted by their
  own Forerunner; a project's by the first of the two that starts. An older one that starts after it
  builds franc figures from the dollars again, at its own rate, and the next start of the newer one
  turns them back. A limit set in dollars takes the franc figure beside it away (`limitsInDollars`,
  `packages/state/src/francs.ts`), so what a person set last is never undone by what an older version
  left there.
- The numbers of the app's defaults are the same in dollars ($150.00 a month, $5.00 a session, $40.00
  subscription allowance), which is somewhat less than the franc figures allowed.
- `pnpm check` refuses "CHF" in the sources outside the places that must know the word
  (`scripts/one-currency.mjs`).

## Evidence

`packages/billing/test/money.test.ts`, `packages/runtime/test/francs-to-dollars.test.ts` (every
converted figure, both rates, a second start, a new install, an install of release 1.0.4) and
`apps/ui/test/real-daemon-dollars.test.ts`: a store the version before this one wrote (commit
047be6b), opened by this one, read through the routes the screens use, and opened again.
