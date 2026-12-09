#!/usr/bin/env bash
# Reviewer experiments (never committed): each weakens one guard of A01, runs the root unit tests
# that should catch it, restores the file.
W=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/weaken.sh
RT=packages/runtime/test
$W E01-leftMoney-floor packages/runtime/src/daemon/left-money.ts \
  's|\QfloorToCents(Math.max(0, Math.round(capChfMicro - spentChfMicro)))\E|Math.max(0, Math.round(capChfMicro - spentChfMicro))|' \
  root $RT/left-money.test.ts $RT/start-gate.test.ts $RT/continuation.test.ts $RT/budget-pause.test.ts
$W E02-billing-formatAmount packages/billing/src/money.ts \
  's|\Qconst units = unitsDown(micro, decimals);\E|const units = roundHalfUp(micro / 10 ** (6 - decimals));|' \
  root packages/billing/test/money.test.ts
$W E04-cmd-budget-refine packages/commands/src/commands/budget.ts \
  's|\Q.refine((n) => !numberHasMoreThanTwoDecimals(n), { message: CHF_TWO_DECIMALS })\E||' \
  root packages/commands/test/commands.test.ts
$W E05-cmd-session-refine packages/commands/src/commands/session.ts \
  's|\Q.refine((n) => !numberHasMoreThanTwoDecimals(n), { message: CHF_TWO_DECIMALS })\E||' \
  root packages/commands/test/commands.test.ts
$W E06-cmd-task-refine packages/commands/src/commands/task.ts \
  's|\Q.refine(isWholeCents, { message: CHF_TWO_DECIMALS })\E||' \
  root packages/commands/test/commands.test.ts
$W E07-cmd-settings-budgetchf-refine packages/commands/src/commands/settings.ts \
  's|\Q.max(1000)\E\s*\Q.refine((n) => !numberHasMoreThanTwoDecimals(n), { message: CHF_TWO_DECIMALS })\E|.max(1000)|' \
  root packages/commands/test/commands.test.ts
$W E08-cmd-chat-ask-above-refine packages/commands/src/commands/settings.ts \
  's|\Q.refine((v) => !numberHasMoreThanTwoDecimals(v), {\E|.refine((v) => true \|\| !numberHasMoreThanTwoDecimals(v), {|' \
  root packages/commands/test/commands.test.ts
$W E09-api-BudgetChfMicro-refine packages/runtime/src/daemon/api-types.ts \
  's|\Q.nonnegative()\E\s*\Q.refine(isWholeCents, { message: CHF_TWO_DECIMALS });\E|.nonnegative();|' \
  root $RT/session-join.test.ts $RT/start-gate.test.ts
$W E11-runner-sessionLeftOf-ledger packages/runtime/src/session/runner.ts \
  's|(spent_usd_micro: budget\.snapshot\(\)\.sessionSpentUsdMicro,\s*\},\s*)booked,|${1}null,|' \
  root $RT/continuation.test.ts
$W E12-taskcheck-checkCostChf packages/runtime/src/session/task-check.ts \
  's|\Qreturn bookedChfOf(sum, run.costUsdMicro, chfPerUsd);\E|return Math.round(run.costUsdMicro * chfPerUsd);|' \
  root $RT/task-check.test.ts $RT/chat-fix-tasks.test.ts
$W E14-email-cap-chf packages/capabilities/src/email/commands.ts \
  's|\Qformatchfmicro(cap.chfmicro)\E|formatUsdMicroAsChf(capUsdMicro, rate)|gi' \
  root packages/capabilities/test/email-commands.test.ts
$W E14b-email-cost-chf packages/capabilities/src/email/commands.ts \
  's|\Q...(input.costChfMicro !== undefined\E|...(false|' \
  root packages/capabilities/test/email-commands.test.ts
$W E15-email-money-floor packages/capabilities/src/email/money.ts \
  's|\Qconst cents = (m - (m % 10_000)) / 10_000;\E|const cents = Math.round(m / 10_000);|' \
  root packages/capabilities/test/email-commands.test.ts packages/capabilities/test/email-settings.test.ts
$W E16-mirror-floor packages/capabilities/src/githost/projects-mirror.ts \
  's|\Qconst cents = (m - (m % 10_000)) / 10_000;\E|const cents = Math.round(m / 10_000);|' \
  root packages/capabilities/test/projects-mirror.test.ts
$W E17-stateapi-lineRate services/state-api/src/routes/sessions.ts \
  's|\QeventView(e, lineRate)\E|eventView(e, rate)|' \
  root services/state-api/test/routes.test.ts
$W E18-stateapi-session-spent services/state-api/src/views.ts \
  's|\Qbooked && booked.entries > 0 ? bookedMoney(booked, rate) : money(s.spent_usd_micro, rate),\E|money(s.spent_usd_micro, rate),|' \
  root services/state-api/test/routes.test.ts
$W E19-quote-anchor packages/runtime/src/daemon/event-audience.ts \
  's|\Qconst from = runSentenceAt(p, text);\E|const from = 0;|' \
  root $RT/quote-anchor.test.ts
$W E20-quote-words-own packages/runtime/src/daemon/event-audience.ts \
  's|\Qif (typeof p.outcome === "string" && WORDS_OF_THEIR_OWN.has(p.outcome)) return undefined;\E||' \
  root $RT/quote-anchor.test.ts
$W E21-quote-most packages/runtime/src/daemon/event-audience.ts \
  's|\Q...(most === undefined ? {} : { costQuoteMost: most }),\E||g' \
  root $RT/quote-anchor.test.ts
$W E23-views-centShares packages/runtime/src/daemon/views.ts \
  's|\Qconst shares = centShares(keys.map((key) => Math.round(k(key) * chfPerUsd)));\E|const shares = keys.map((key) => Math.round(k(key) * chfPerUsd));|' \
  root $RT/promise-total-a01.test.ts $RT/session-review-inbox.test.ts
$W E24-views-rowsTotal packages/runtime/src/daemon/views.ts \
  's|\Qconst estimateWords = rows\E\s*\?|const estimateWords = false ?|' \
  root $RT/promise-total-a01.test.ts $RT/session-review-inbox.test.ts
$W E25-eventlines-rowsTotal packages/runtime/src/daemon/event-lines.ts \
  's|\Qrows.length > 0\E\s*\?\s*formatChf|false ? formatChf|' \
  root $RT/promise-total-a01.test.ts
$W E26-review-rowsTotal packages/critic/src/session-review.ts \
  's|\Qrows\E\s*\?\s*\QrowsTotal(rows.map\E|false ? rowsTotal(rows.map|' \
  root $RT/promise-total-a01.test.ts packages/critic/test/session-review.test.ts $RT/session-review-inbox.test.ts
$W E26b-review-split packages/critic/src/session-review.ts \
  's|\Qconst [a, b] = centShares([first, spentChf - first]);\E|const [a, b] = [first, spentChf - first];|' \
  root $RT/promise-total-a01.test.ts packages/critic/test/session-review.test.ts $RT/session-review-inbox.test.ts $RT/plan-approval-daemon.test.ts
$W E27-helper-capWords packages/runtime/src/helpers/event-line.ts \
  's|\Qcap: capWords(n("capUsdMicro"), chfOf),\E|cap: chfOf(n("capUsdMicro")),|g' \
  root $RT/helpers-visible.test.ts $RT/helpers-room.test.ts
$W E28-depth-yesUsdMicro packages/runtime/src/conversation/depth.ts \
  's|\Qreturn yes.atMostChfMicro !== undefined\E|return false|' \
  root $RT/chat-depth.test.ts $RT/chat-depth-words.test.ts
$W E29-startgate-month-booked packages/runtime/src/daemon/start-gate.ts \
  's|\QleftMoney(cap.chfMicro, bookedChfOf(spent, spent.usd_micro, rate), rate)\E|leftMoney(cap.chfMicro, Math.round(spent.usd_micro * rate), rate)|' \
  root $RT/start-gate.test.ts
$W E29b-startgate-continue-booked packages/runtime/src/daemon/start-gate.ts \
  's|\Qleft = leftMoney(sessionCapChf(earlier, rate), (await booked(earlier)) + taken, rate);\E|left = leftMoney(sessionCapChf(earlier, rate), Math.round(earlier.spent_usd_micro * rate) + taken, rate);|' \
  root $RT/start-gate.test.ts $RT/continuation.test.ts
$W E30-summary-booked packages/commands/src/commands/summary.ts \
  's|\Qspend.entries > 0 && spend.usd_micro > 0 && spend.chf_micro > 0\E|false|' \
  root packages/commands/test/commands.test.ts
$W E30b-summary-floor packages/commands/src/commands/summary.ts \
  's|\Q(unitsDown(Math.max(0, Math.round(spendUsdMicro * chfPerUsd)), 2) / 100)\E|(Math.round(spendUsdMicro * chfPerUsd) / 1e6)|' \
  root packages/commands/test/commands.test.ts
$W E31-cloud-budgetChf services/cloud-runner/src/runner.ts \
  's|\Q...(req.capChfMicro ? { budgetChfMicro: req.capChfMicro } : {}),\E||' \
  root services/cloud-runner/test/runner.test.ts
$W E31b-cloud-costChf services/cloud-runner/src/runner.ts \
  's|\Q...(result.spentChfMicro !== undefined ? { costChfMicro: result.spentChfMicro } : {}),\E||' \
  root services/cloud-runner/test/runner.test.ts
$W E32-request-chfAt packages/runtime/src/daemon/request-words.ts \
  's|\Q(unitsDown(chf, 2) / 100).toFixed(2)\E|(Math.round(chf / 10_000) / 100).toFixed(2)|' \
  root $RT/request-answers.test.ts $RT/plan-approval-daemon.test.ts $RT/closeout-projects.test.ts
$W E33-run-words-calibration packages/runtime/src/daemon/run-words.ts \
  's|\Q(unitsDown(Math.max(0, Math.round(opts.budgetChfMicro)), 2) / 100)\E|(Math.max(0, opts.budgetChfMicro) / 1_000_000)|' \
  root $RT/run-indicator.test.ts $RT/closeout-sessions.test.ts
$W E34-crashContinue-booked packages/runtime/src/daemon/views.ts \
  's|\Qawait store.costLedger.sum({ sessionId: ended.id }).catch(() => null),\E|null,|' \
  root services/state-api/test/routes.test.ts
$W E35-review-answers-floor packages/runtime/src/session/session-review-answers.ts \
  's|\Qconst chf = (micro: number): string => formatChf(Math.max(0, Math.round(micro)));\E|const chf = (micro: number): string => `CHF \${(micro / 1_000_000).toFixed(2)}`;|' \
  root $RT/session-review-inbox.test.ts $RT/closeout-sessions.test.ts
$W E36-taskfix-checkCost packages/runtime/src/conversation/task-fix-tool.ts \
  's|\QcostChf = await checkCostChf(store, run, rate);\E|costChf = Math.round(cost * rate);|' \
  root $RT/chat-fix-tasks.test.ts
echo ALL-ROOT-DONE
