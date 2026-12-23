import { roundToCents } from "@forerunner/billing/cents";

/**
 * w8g-start-money (W8f-left-30): the month's cap refusal of a start that names a budget above
 * what is left (design section 3.6, "Budget ... above what is left this month is refused in
 * words"; section 5 rule 8, what went wrong plus what to do). One place for the daemon's start
 * gate (`POST /sessions`, chat, the phone) and the Start dialog's own check of the typed budget,
 * so the dialog says what to do as the daemon does. The UI bundles it.
 */
export function monthRefusalSentence(leftUsd: string): string {
  return `That is more than what is left of your monthly cap (${leftUsd}). Give the session less, or raise the cap in Settings.`;
}

/**
 * Whether a budget is above what is left, as both are shown: to the nearest cent. The amount the
 * screen says is left can always be typed, though a fraction of a cent of it may be spent.
 */
export function aboveLeft(budgetUsdMicro: number, leftUsdMicro: number): boolean {
  return roundToCents(budgetUsdMicro) > roundToCents(leftUsdMicro);
}
