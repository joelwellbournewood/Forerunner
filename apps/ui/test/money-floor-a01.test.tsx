import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TWO_DECIMALS } from "../src/lib/money.ts";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * A01 (W8j-mgsk-leftcent, W8j-lce-budgetround; never cut: money; ADR 0008's amendment of
 * 2026-12-09), on the screens the person uses. A figure of what is left is cut to whole cents
 * toward zero, so the person never reads more than is left, and the field takes the figure it
 * names; a typed budget has at most two decimals. The daemon's own answers are read in
 * real-daemon-budgets.test.ts ("A01: what is left is cut to whole cents ...").
 */

async function openStart(harness: Harness) {
  const user = userEvent.setup();
  renderApp("/projects/proj_atlas", harness);
  await screen.findByTestId("summary");
  await user.click(screen.getByTestId("start-session"));
  return { user, dialog: await screen.findByTestId("start-session-dialog") };
}

describe("A01: the Start dialog's month left is cut to whole cents, and a typed budget has at most two decimals", () => {
  it("4,986,712 micro-dollars left this month reads $4.98; $4.99 is refused naming $4.98, $4.985 is refused for its decimals, and $4.98 is sent as 4,980,000", async () => {
    const harness = createHarness({ monthLeftUsdMicro: 4_986_712 });
    const { user, dialog } = await openStart(harness);
    await waitFor(() => expect(dialog).toHaveTextContent("Left this month: $4.98."));
    expect(dialog).not.toHaveTextContent("$4.99");
    const budget = within(dialog).getByLabelText(/Session budget/);
    await waitFor(() => expect(budget).not.toHaveValue(""));
    await user.clear(budget);
    await user.type(budget, "4.99");
    expect(within(dialog).getByTestId("start-session-budget-error").textContent).toBe(
      "That is more than what is left of your monthly cap ($4.98). Give the session less, or raise the cap in Settings.",
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
    await user.clear(budget);
    await user.type(budget, "4.985");
    expect(within(dialog).getByTestId("start-session-budget-error").textContent).toBe(TWO_DECIMALS);
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
    await user.clear(budget);
    await user.type(budget, "4.98");
    expect(within(dialog).queryByTestId("start-session-budget-error")).toBeNull();
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    const sent = (postedCalls(harness, "/sessions")[0]?.body ?? {}) as { budgetUsdMicro?: number };
    expect(sent.budgetUsdMicro).toBe(4_980_000);
  });
});
