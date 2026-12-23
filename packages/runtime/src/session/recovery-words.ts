/**
 * The first sentence of the one Update a restart posts for the sessions a dead process left
 * (design §5: '... "Create the page skeleton" is ready again. [Continue]'). The Inbox reads it to
 * offer Continue (l4-starts-sessions, L4-money-207; `crashContinueOf` in daemon/views.ts). A leaf
 * module with no imports, so the UI's fake daemon reads the same words.
 */
export const INTERRUPTED_UPDATE_LEAD = "Your last session was interrupted when Forerunner closed.";

/** The part of that Update that says its tasks wait: `readyAgainWords`, in recovery.ts. */
export const READY_AGAIN_PART =
  /\b(is|are) ready again(?:: its work so far is kept)?\.(?: The work so far on .+? is kept\.)?/;

/**
 * w8h-own-devices-rest: the run bar's words for another device's session whose computer was not
 * seen within the claim's TTL and has no last-seen time (`goneComputerWhat`'s fallback). The
 * Overview's Last result says it, capitalised, when the project card marks its working session
 * gone before the bar's list has an entry for it.
 */
export const OTHER_COMPUTER_NOT_SEEN_WHAT = "on your other computer, not seen lately";
