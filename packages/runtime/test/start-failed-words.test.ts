import { describe, expect, it } from "vitest";
import { refusalParts, startFailedWarning } from "../src/session/start-failed-words.ts";

/**
 * w8g-start-money, wave 8 (W8f-left-29): the warning after an answer whose start could not be
 * made is at most two sentences with one thing to do. The person reads it in GET /inbox
 * (real-daemon-start-check.test.ts' cases); these are the refusals it quotes.
 */
describe("w8g-start-money, wave 8: a refusal quoted in the start-failed warning (W8f-left-29)", () => {
  const ORELSE = "Start the agent by hand; it will propose the plan again.";

  it("the month's cap: its reason after the colon in lower case, and its own next step once", () => {
    expect(
      startFailedWarning(
        "The plan you approved for Garden",
        "That is more than what is left of your monthly cap (CHF 1.60). Give the session less, or raise the cap in Settings.",
        ORELSE,
      ),
    ).toBe(
      "The plan you approved for Garden could not be started: that is more than what is left of your monthly cap (CHF 1.60). Give the session less, or raise the cap in Settings.",
    );
  });

  it("a one-sentence error keeps its words and gets the warning's next step", () => {
    expect(startFailedWarning("The plan you approved for Garden", "scheduler down", ORELSE)).toBe(
      "The plan you approved for Garden could not be started: scheduler down. Start the agent by hand; it will propose the plan again.",
    );
    expect(
      startFailedWarning(
        "The plan you approved",
        "Claude is not connected: planning and tasks need it.",
        ORELSE,
      ),
    ).toBe(
      "The plan you approved could not be started: Claude is not connected: planning and tasks need it. Start the agent by hand; it will propose the plan again.",
    );
  });

  it("a second sentence that tells more of what happened is no step: the warning's own is said", () => {
    expect(
      startFailedWarning(
        "The plan you approved for Sample",
        "J's agent is already working in another session, so this one did not start. It can start once that session ends.",
        ORELSE,
      ),
    ).toBe(
      "The plan you approved for Sample could not be started: J's agent is already working in another session, so this one did not start. Start the agent by hand; it will propose the plan again.",
    );
  });

  it("a figure or a quoted name never ends the first sentence; a third sentence is dropped", () => {
    expect(
      refusalParts(
        'The project "Garden 2.0" was removed, so nothing of it runs. Restore it. Then press Start.',
      ),
    ).toEqual({
      reason: 'the project "Garden 2.0" was removed, so nothing of it runs',
      todo: "Restore it.",
    });
  });
});
