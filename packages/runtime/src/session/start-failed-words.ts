/**
 * w8g-start-money (W8f-left-29; W8e-left-14's rest): the warning when the start that follows a
 * person's answer could not be made (the plan they approved, the follow-up of a late approval).
 * At most two sentences (design section 5 rule 1, "Card body ≤ 2 sentences"; rule 8, what went
 * wrong plus what to do, once): what failed with the refusal's reason, then one thing to do: the
 * refusal's own next step when it says one ("Give the session less, or raise the cap in
 * Settings."), else the warning's. Before, a refusal said in whole sentences ran to three, with
 * two things to do ("... could not be started: That is more than ... (CHF 1.60). Give the session
 * less, or raise the cap in Settings. Start the agent by hand; ...").
 */

/** Words a refusal starts with that read on after a colon in lower case ("that is more ..."). */
const LOWER_AFTER_COLON = new Set([
  "That",
  "The",
  "This",
  "It",
  "There",
  "No",
  "Nothing",
  "A",
  "An",
]);

/**
 * A refusal's first sentence (its reason, without the full stop, lower-cased after a colon when it
 * starts with a common word) and its next sentence when that says what to do (it starts with a
 * verb, not "It", "The", ...), or null when it says none.
 */
export function refusalParts(error: string): { reason: string; todo: string | null } {
  const text = error.replace(/\s+/g, " ").trim();
  // A sentence ends at a full stop, "!" or "?" followed by a space and a capital letter
  // ("(CHF 1.60). Give ..."), never inside a figure ("1.60") or a quoted name.
  const cut = /[.!?]\s+(?=[A-Z])/.exec(text);
  const first = cut ? text.slice(0, cut.index) : text;
  const rest = cut ? text.slice(cut.index + cut[0].length) : "";
  const said = /^(.*?[.!?])(?:\s+[A-Z]|$)/.exec(rest)?.[1] ?? (rest ? `${rest}.` : null);
  // What to do starts with a verb ("Give the session less, ..."); a sentence that goes on
  // telling what happened ("It can start once that session ends.") is not one.
  const next = said && !LOWER_AFTER_COLON.has(/^\S+/.exec(said)?.[0] ?? "") ? said : null;
  const word = /^\S+/.exec(first)?.[0] ?? "";
  const reason = (
    LOWER_AFTER_COLON.has(word) ? `${word.toLowerCase()}${first.slice(word.length)}` : first
  ).replace(/[.!?]+$/, "");
  return { reason, todo: next };
}

/**
 * The warning: '<head> could not be started: <reason>. <what to do>' (exact text). `head` names
 * what (the plan for a project, the follow-up of an answer on a task); `orElse` is what to do
 * when the refusal says nothing to do.
 */
export function startFailedWarning(head: string, error: string, orElse: string): string {
  const { reason, todo } = refusalParts(error);
  return `${head} could not be started: ${reason || "it did not start"}. ${todo ?? orElse}`;
}
