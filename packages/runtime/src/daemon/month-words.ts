/**
 * w8g-start-money (W8f-left-30): the month's cap refusal of a start that names a budget above
 * what is left (design section 3.6, "Budget ... above what is left this month is refused in
 * words"; section 5 rule 8, what went wrong plus what to do). One place for the daemon's start
 * gate (`POST /sessions`, chat, the phone) and the Start dialog's own check of the typed budget,
 * so the dialog says what to do as the daemon does. No imports: the UI bundles it.
 */
export function monthRefusalSentence(leftChf: string): string {
  return `That is more than what is left of your monthly cap (${leftChf}). Give the session less, or raise the cap in Settings.`;
}
