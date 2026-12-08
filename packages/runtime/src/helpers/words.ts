import { specialistLabel } from "../skills/uses.ts";

/**
 * helpers-core (HL-8, ADR 0125): the Start dialog's and the plan card's sentence for a specialist
 * of the plan that may use helpers (the composition offers them and the specialist's switch is
 * on): what a helper is paid from, and, once its samples show helpers, about how much of its
 * spend went to them: "The coder may use helpers, paid from each task's budget; so far about 12%
 * of its spend went to them." Before a sample with a helper, or below half a percent: "The coder
 * may use helpers, paid from each task's budget." The worst case, the caps and the start check's
 * refusals do not change: a helper spends inside its task's cap.
 *
 * fixup2 of helpers-visible: the figure is money, never a share of the work done. It is
 * `EstimateModel.helperShare`: over the specialist's newest samples, what its helpers cost over
 * what its work cost (`EstimateSample.actualUsdMicro`, the task's ledger less its reviews, which
 * already holds the helpers: `RunTally.cost`), so "of its spend" is the helpers' part of a whole
 * that includes them. It is not HL-12's used measure (`helperMeasuresOf` and the drawer's "Used").
 * Before, "(so far about 12% of its work)" read as "helpers did 12% of its work", which nothing
 * measures.
 */
export function helpersPlanLine(specialist: string, share: number | null): string {
  const label = specialistLabel(specialist);
  const who = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
  const pct = share === null || !Number.isFinite(share) ? 0 : Math.round(share * 100);
  return pct > 0
    ? `${who} may use helpers, paid from each task's budget; so far about ${pct}% of its spend went to them.`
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
 * helpers-visible (HL-22, ADR 0125): the specialists whose helpers were measured (F's live check)
 * and so may use helpers. Every other specialist's helpers are off until measured: its run is
 * never offered `ask_helper`, its switch is not offered, and Settings says so in these words.
 */
export const HELPERS_MEASURED: readonly string[] = ["coder", "researcher"];

/**
 * HL-15: the tag of an eval set's delegation cases ('helper'), graded by their tool_call checks
 * through a run offered ask_helper; the model watch and critic calibration leave them out.
 */
export const HELPER_EVAL_TAG = "helper";
export const HELPERS_OFF_UNTIL_MEASURED = "Helpers: Off until measured";

/** Whether a specialist's helpers were measured (`HELPERS_MEASURED`). */
export function helpersMeasured(specialist: string): boolean {
  return HELPERS_MEASURED.includes(specialist.trim().toLowerCase());
}

/**
 * The switch as the agent set it for a specialist (`model_config.helpers.<specialist>.enabled`,
 * HL-13; the older `false` and `{ <specialist>: false }` read as off), or null when it set none.
 */
export function helpersSwitch(modelConfig: unknown, specialist: string): boolean | null {
  const cfg = (modelConfig ?? {}) as Record<string, unknown>;
  const h = cfg.helpers;
  if (h === false) return false;
  if (!h || typeof h !== "object" || Array.isArray(h)) return null;
  const own = (h as Record<string, unknown>)[specialist];
  if (own === false) return false;
  if (own && typeof own === "object" && !Array.isArray(own)) {
    const enabled = (own as Record<string, unknown>).enabled;
    if (typeof enabled === "boolean") return enabled;
  }
  return null;
}

/**
 * Whether a specialist's helpers are switched on for an agent: a measured specialist's are on
 * unless the agent switched them off (Settings → Models, `model.settings.set` with field
 * `helpers`); any other specialist's are off until measured (HL-22). The executor (at each run
 * and each `ask_helper` call), the Start dialog's and the plan card's sentences and Settings read
 * it here, one rule.
 */
export function helpersSwitchedOn(modelConfig: unknown, specialist: string): boolean {
  if (!helpersMeasured(specialist)) return false;
  return helpersSwitch(modelConfig, specialist) !== false;
}

/** Settings' words for a specialist's helpers: "Helpers: On", "Helpers: Off", or not measured. */
export function helpersSettingWords(modelConfig: unknown, specialist: string): string {
  if (!helpersMeasured(specialist)) return HELPERS_OFF_UNTIL_MEASURED;
  return helpersSwitchedOn(modelConfig, specialist) ? "Helpers: On" : "Helpers: Off";
}
