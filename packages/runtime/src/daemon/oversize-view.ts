import { formatUsd } from "@forerunner/billing";
import type { StartCheck } from "../session/start-check.ts";
import type { StartCheckView } from "./api-types.ts";
import {
  comesAfterSentence,
  leftOutSentence,
  oversizedAsk,
  oversizedSentence,
  type UsdAmount,
} from "./oversize-words.ts";
import { money } from "./views.ts";

/**
 * The Start check's facts about a task larger than one session, as the routes and the chat say
 * them (d1109-oversize-start, D4): every sentence from
 * `oversize-words.ts`. One place for `GET /projects/:id/start-check` and the chat's read-back.
 */

/** An amount as the sentences take it: the figure and its text. */
export function usdAmountOf(usdMicro: number): UsdAmount {
  const whole = Math.max(0, Math.round(usdMicro));
  return { usdMicro: whole, text: formatUsd(whole) };
}

/** The check's work budget as the sentences take it (the dialog's figure and its sentences read it). */
export function workBudgetUsdOf(check: StartCheck): UsdAmount {
  return usdAmountOf(check.workBudgetUsdMicro);
}

/** `StartCheckView.oversized`: the larger task the session takes, with its warning; or null. */
export function oversizedView(check: StartCheck): StartCheckView["oversized"] {
  const o = check.oversized;
  if (!o) return null;
  const at = (n: number) => usdAmountOf(n);
  return {
    taskId: o.taskId,
    title: o.title,
    estimate: money(o.estimateUsdMicro),
    room: money(o.roomUsdMicro),
    after: o.after,
    ...(o.spentUsdMicro ? { spent: money(o.spentUsdMicro) } : {}),
    sentence: oversizedSentence({
      title: o.title,
      estimate: at(o.estimateUsdMicro),
      workBudget: workBudgetUsdOf(check),
      room: o.after ? at(o.roomUsdMicro) : null,
      before: o.before,
      spent: o.spentUsdMicro ? at(o.spentUsdMicro) : null,
    }),
    // d1109-oversize-pause (OP-0): the tasks after it, named once.
    comesAfter: [...o.comesAfter],
    afterSentence: comesAfterSentence(o.comesAfter, o.title),
  };
}

/** `StartCheckView.overBudget`: each task left out of the work that fits, with why and its sentence. */
export function overBudgetView(check: StartCheck): StartCheckView["overBudget"] {
  const at = (n: number) => usdAmountOf(n);
  const big = oversizedView(check);
  return check.overBudget.map((t) => {
    const why = t.reason ?? "after_others";
    return {
      taskId: t.taskId,
      title: t.title,
      estimate: money(t.estimateUsdMicro),
      // C-45 (polish-screens): what the tasks before each left-out one take.
      ...(t.aheadUsdMicro !== undefined ? { ahead: money(t.aheadUsdMicro) } : {}),
      why,
      sentence:
        why === "oversized" && big
          ? big.sentence
          : leftOutSentence(why === "oversized" ? "no_room" : why, {
              title: t.title,
              estimate: at(t.estimateUsdMicro),
              workBudget: workBudgetUsdOf(check),
              ahead: at(t.aheadUsdMicro ?? 0),
              after: big?.title ?? null,
            }),
    };
  });
}

/**
 * The chat's warning after its "Start a session on Shop (up to $5.00)?" (OS-6): '"Build the
 * shop" needs more than its work budget of $4.00: it pauses with its work kept and asks you to
 * continue.', then the tasks after it in the plan's order (d1109-oversize-pause, OP-0): '"B"
 * comes after it: it runs if "Build the shop" leaves budget, else in your next session.'. Null
 * when the session would take no task larger than its work budget.
 */
export function oversizedWarning(check: StartCheck): string | null {
  if (!check.oversized) return null;
  const after = comesAfterSentence(check.oversized.comesAfter, check.oversized.title);
  const ask = oversizedAsk(check.oversized.title, workBudgetUsdOf(check));
  return after ? `${ask} ${after}` : ask;
}
