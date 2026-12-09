#!/usr/bin/env bash
# Reviewer experiments (never committed): each weakens one guard of A01, runs the UI tests that
# should catch it, restores the file.
W=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/weaken.sh
SETTINGS="test/settings-basics.test.tsx test/settings-money.test.tsx test/settings.test.tsx test/settings-models.test.tsx test/email-settings.test.tsx"
FIELDS="test/start-tests-w8h.test.tsx test/words-fake-money.test.tsx test/tasks.test.tsx test/project.test.tsx test/chat.test.tsx test/money.test.ts test/money-floor-a01.test.tsx"
$W U01-ui-formatAmount apps/ui/src/lib/money.ts \
  's|\Qconst units = unitsDown(micro, decimals);\E|const units = roundHalfUp(micro / 10 ** (6 - decimals));|' \
  ui test/money.test.ts
$W U02-ui-chfToMicro-guard apps/ui/src/lib/money.ts \
  's|\Qif (hasMoreThanTwoDecimals(input)) return null;\E||' \
  ui $FIELDS
$W U03-start-budgetProblem apps/ui/src/pages/project/StartSessionDialog.tsx \
  's|\Qif (decimals) return decimals;\E||' \
  ui test/money-floor-a01.test.tsx test/start-tests-w8h.test.tsx
$W U04-drawer-reason apps/ui/src/pages/project/TaskDrawer.tsx \
  's|\QsetError(chfInputProblem(budget) ?? "The budget\E|setError("The budget|' \
  ui $FIELDS
$W U05-newtask-reason apps/ui/src/pages/project/NewTaskDialog.tsx \
  's|\QsetError(chfInputProblem(budget) ?? "The budget\E|setError("The budget|' \
  ui $FIELDS
$W U06-settings-moneyProblem apps/ui/src/pages/SettingsPage.tsx \
  's|\Qif (decimals) return decimals;\E||' \
  ui $SETTINGS
$W U07-settings-runUsdOf apps/ui/src/pages/SettingsFields.tsx \
  's|\Qif (hasMoreThanTwoDecimals(v.budget_chf ?? "")) return null;\E||' \
  ui $SETTINGS
$W U08-settings-chfOfNumber apps/ui/src/pages/SettingsFields.tsx \
  's|\Qconst micro = floorToCents(Math.round(chf * 1_000_000));\E|const micro = Math.round(chf * 1_000_000);|' \
  ui $SETTINGS
$W U09-settings-askabove-initial apps/ui/src/pages/SettingsPage.tsx \
  's|\Q(floorToCents(Math.round(Math.max(0, current) * 1_000_000)) / 1_000_000).toFixed(2)\E|current.toFixed(2)|' \
  ui $SETTINGS
$W U10-session-floor apps/ui/src/pages/SessionPage.tsx \
  's|\QMath.max(centimes, Math.floor(Math.round(total) / 10_000))\E|Math.max(centimes, Math.round(Math.round(total) / 10_000))|' \
  ui test/session.test.tsx test/session-log-figures.test.ts
$W U11-session-keepWithinMost apps/ui/src/pages/SessionPage.tsx \
  's|\Q  keepWithinMost(parts);\E||' \
  ui test/session.test.tsx test/session-log-figures.test.ts
$W U12-session-sayPart apps/ui/src/pages/SessionPage.tsx \
  's|\Qif (part > centimesOfWords(pair[3]) - Math.max(1, helpers))\E|if (false)|' \
  ui test/session.test.tsx test/session-log-figures.test.ts
$W U14-phone-chfShort apps/ui/src/mobile/change-card.ts \
  's|\Qreturn formatChf(Math.round(micro));\E|return `CHF \${(Math.round(micro / 10_000) / 100).toFixed(2)}`;|' \
  ui test/mobile-change-card.test.ts test/mobile-remote.test.tsx test/mobile-changes.test.tsx
$W U15-intake-rowsTotal apps/ui/src/lib/intake-card.ts \
  's|\Qconst shownChfMicro = rowsTotal(estimated.map((t) => chfOf(t) ?? 0));\E|const shownChfMicro = estimated.reduce((s, t) => s + (chfOf(t) ?? 0), 0);|' \
  ui test/inbox.test.tsx test/d1109-oversize.test.tsx test/credential-start.test.tsx test/plan-skills.test.tsx test/helpers-sentence.test.tsx
$W U16-changecard-chfWords apps/ui/src/components/ChangeCardDialog.tsx \
  's|\QCost impact: {chfWords(card.impact.costChfMicro)}\E|Cost impact: CHF {(card.impact.costChfMicro / 1_000_000).toFixed(2)}|' \
  ui test/contracts.test.ts test/email-settings.test.tsx test/fast-mode.test.tsx test/inbox.test.tsx test/settings-models.test.tsx test/settings.test.tsx
echo ALL-UI-DONE
