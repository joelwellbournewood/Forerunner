import { specialistLabel } from "../skills/uses.ts";

/**
 * helpers-core (HL-8, ADR 0125): the Start dialog's and the plan card's sentence for a specialist
 * of the plan that may use helpers (the composition offers them and the specialist's switch is
 * on): what a helper is paid from, and, once its samples show helpers, about how much of its work
 * they were: "The coder may use helpers, paid from each task's budget (so far about 12% of its
 * work)." Before a sample with a helper, or below half a percent: "The coder may use helpers,
 * paid from each task's budget." The worst case, the caps and the start check's refusals do not
 * change: a helper spends inside its task's cap.
 */
export function helpersPlanLine(specialist: string, share: number | null): string {
  const label = specialistLabel(specialist);
  const who = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
  const pct = share === null || !Number.isFinite(share) ? 0 : Math.round(share * 100);
  return pct > 0
    ? `${who} may use helpers, paid from each task's budget (so far about ${pct}% of its work).`
    : `${who} may use helpers, paid from each task's budget.`;
}

/**
 * The specialists a plan's tasks run as, each once, in the order they first appear: the lines
 * the Start dialog and the plan card say for them follow it.
 */
export function specialistsInOrder(names: readonly (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const n of names) if (n && !out.includes(n)) out.push(n);
  return out;
}

/**
 * Whether a specialist's helpers are switched on for an agent (the agent's `model_config.helpers`:
 * `false` switches every specialist's off, `{ coder: false }` the coder's). helpers-visible owns
 * the switch's screen; the executor and the sentences read it here, one rule.
 */
export function helpersSwitchedOn(modelConfig: unknown, specialist: string): boolean {
  const cfg = (modelConfig ?? {}) as Record<string, unknown>;
  const h = cfg.helpers;
  if (h === false) return false;
  if (h && typeof h === "object" && (h as Record<string, unknown>)[specialist] === false)
    return false;
  return true;
}
