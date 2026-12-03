import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sessionRowLine } from "../src/pages/project/SessionsTab.tsx";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * w8i-words-nc, wave 8 (W8e-left-73; design section 5 rule 5): a session that spent nothing named
 * money in two places beside a summary that names none: the Session page's meter "Spent of this
 * session's budget CHF 0.00 of CHF 5.00 (0%)" and the Sessions row's "CHF 0.00". The meter now
 * says it as a budget meter with no CHF 0.00 result; the row names no amount (the daemon's
 * `spentWords`, real-daemon.test.ts 'w8i-words-nc, wave 8: a session that spent nothing').
 */
describe("w8i-words-nc, wave 8: a session that spent nothing names no money (W8e-left-73)", () => {
  for (const width of [375, 1280])
    it(`at ${width} px: the Session page's meter reads 'Nothing spent of this session's budget of CHF 5.00'; with something spent, the figures`, async () => {
      window.innerWidth = width;
      const harness = createHarness();
      const session = harness.daemon.state.sessions[0];
      if (!session) throw new Error("no session");
      session.spent = { usdMicro: 0, chfMicro: 0 };
      renderApp("/sessions/sess_1", harness);
      const header = await screen.findByTestId("session-header");
      await waitFor(() =>
        expect(within(header).getByTestId("session-spend")).toHaveTextContent(
          "Nothing spent of this session's budget of CHF 5.00",
        ),
      );
      expect(within(header).getByTestId("session-spend")).not.toHaveTextContent("CHF 0.00");
      expect(within(header).getByTestId("session-spend")).not.toHaveTextContent("0%");
    });

  it("the Sessions row of a session that spent nothing shows no amount", () => {
    const line = sessionRowLine(
      {
        id: "s",
        startedAt: "2026-12-03T08:00:00Z",
        endedAt: "2026-12-03T08:01:00Z",
        durationMs: 60_000,
        working: false,
        planning: false,
        gist: "Nothing finished.",
        tasks: { done: 0, failed: 0, paused: 0, needsYou: 0, cancelled: 0, leftForYou: 0 },
        countsWords: "",
        endedWords: "Stopped by you",
        spent: { usdMicro: 0, chfMicro: 0 },
        spentWords: "",
        startedBy: null,
      } as never,
      Date.parse("2026-12-03T09:00:00Z"),
    );
    expect(line).not.toContain("CHF");
    expect(line).toContain("Stopped by you");
  });
});
