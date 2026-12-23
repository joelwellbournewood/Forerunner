import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, postedCalls, renderLive } from "./helpers.tsx";

/**
 * F102 (ADR 0131): a session Forerunner closed on goes on from its own page: what waits, and
 * Continue, which opens Start with the rest of it. Before, the page said "Interrupted" and had no
 * button. Against the fake daemon, which `real-daemon-sessions.test.ts` keeps honest.
 */
describe("a session Forerunner closed on", () => {
  it("says what waits and goes on with Continue", async () => {
    const harness = createHarness();
    const { state } = harness.daemon;
    const session = state.sessions.find((s) => s.projectId === "proj_atlas");
    if (!session) throw new Error("the fake daemon has no session of Atlas");
    for (const s of state.sessions) if (s.projectId === "proj_atlas") s.status = "completed";
    Object.assign(session, {
      status: "stopped",
      stopReason: "interrupted",
      endedAt: "2099-01-01T00:00:00.000Z",
      budgetCap: { usdMicro: 5_000_000 },
      spent: { usdMicro: 1_250_000 },
    });
    const ready = state.tasks.filter((t) => t.projectId === "proj_atlas" && t.status === "ready");
    renderLive(harness, `/sessions/${session.id}`);
    const block = await screen.findByTestId("session-wait");
    expect(block).toHaveTextContent(`Forerunner closed while this ran: "${ready[0]?.title}"`);
    expect(block).toHaveTextContent("the $3.75 left of its budget");
    const user = userEvent.setup();
    await user.click(within(block).getByRole("button", { name: "Continue" }));
    const dialog = await screen.findByRole("dialog");
    const go = within(dialog).getByTestId("confirm-start-session");
    await waitFor(() => expect(go).toBeEnabled());
    await user.click(go);
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    expect(postedCalls(harness, "/sessions")[0]?.body).toMatchObject({ continues: session.id });
  });
});
