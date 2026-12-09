#!/usr/bin/env bash
# Reviewer red-first at the boundary (never committed): daemon guards reverted, the real-daemon UI
# cases the fixers name run against them, the file restored.
W=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/weaken.sh
$W B01-leftcent-real packages/runtime/src/daemon/left-money.ts \
  's|\QfloorToCents(Math.max(0, Math.round(capChfMicro - spentChfMicro)))\E|Math.max(0, Math.round(capChfMicro - spentChfMicro))|' \
  ui test/real-daemon-budgets.test.ts -t "W8j-mgsk-leftcent"
$W B02-budgetround-real packages/runtime/src/daemon/api-types.ts \
  's|\Q.nonnegative()\E\s*\Q.refine(isWholeCents, { message: CHF_TWO_DECIMALS });\E|.nonnegative();|' \
  ui test/real-daemon-budgets.test.ts -t "W8j-lce-budgetround"
$W B03-chf-decimals-reason packages/runtime/src/daemon/server.ts \
  's|\Qif (r.error.issues.some((i) => i.message === CHF_TWO_DECIMALS))\E|if (false)|' \
  ui test/real-daemon-budgets.test.ts -t "W8j-lce-budgetround"
$W B04-sharetasks-real packages/runtime/src/daemon/views.ts \
  's|\Qconst shares = centShares(keys.map((key) => Math.round(k(key) * chfPerUsd)));\E|const shares = keys.map((key) => Math.round(k(key) * chfPerUsd));|' \
  ui test/real-daemon-session-log-money.test.ts
$W B05-quotematch-real packages/runtime/src/daemon/event-audience.ts \
  's|\Qconst from = runSentenceAt(p, text);\E|const from = 0;|' \
  ui test/real-daemon-quote-anchor.test.ts
$W B06-skhv2-real packages/runtime/src/session/runner.ts \
  's|(spent_usd_micro: budget\.snapshot\(\)\.sessionSpentUsdMicro,\s*\},\s*)booked,|${1}null,|' \
  ui test/real-daemon-continuation-money.test.ts
$W B07-stopquote-real packages/runtime/src/daemon/event-audience.ts \
  's|\Q...(most === undefined ? {} : { costQuoteMost: most }),\E||g' \
  ui test/real-daemon-quote-anchor.test.ts test/real-daemon-helpers-visible.test.ts
$W B08-cmd-budget-refine packages/commands/src/commands/budget.ts \
  's|\Q.refine((n) => !numberHasMoreThanTwoDecimals(n), { message: CHF_TWO_DECIMALS })\E||' \
  ui test/real-daemon-budgets.test.ts -t "W8j-lce-budgetround"
$W B09-cmd-session-refine packages/commands/src/commands/session.ts \
  's|\Q.refine((n) => !numberHasMoreThanTwoDecimals(n), { message: CHF_TWO_DECIMALS })\E||' \
  ui test/real-daemon-budgets.test.ts -t "W8j-lce-budgetround"
$W B10-cmd-task-refine packages/commands/src/commands/task.ts \
  's|\Q.refine(isWholeCents, { message: CHF_TWO_DECIMALS })\E||' \
  ui test/real-daemon-budgets.test.ts -t "W8j-lce-budgetround"
$W B11-cmd-settings-budgetchf-refine packages/commands/src/commands/settings.ts \
  's|\Q.max(1000)\E\s*\Q.refine((n) => !numberHasMoreThanTwoDecimals(n), { message: CHF_TWO_DECIMALS })\E|.max(1000)|' \
  ui test/real-daemon-budgets.test.ts -t "W8j-lce-budgetround"
echo ALL-BOUNDARY-DONE
