import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ApiError, createClient, type DaemonClient } from "../src/api/client.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { createHarness, fetchFromApp, renderApp, testConfig } from "./helpers.tsx";

/**
 * w8i-fake-drift, wave 8: the fake daemon answers as the real one does, so the UI's own suite
 * tests what the person meets (validation rule 3). Each case names its real-daemon twin in
 * apps/ui/test/real-daemon.test.ts ('w8i-fake-drift, wave 8: ...').
 */

const clientOf = (daemon: ReturnType<typeof createFakeDaemon>): DaemonClient =>
  createClient(testConfig("tok"), fetchFromApp(daemon.app));

/** budget.set month as Settings sends it: a lowering with a tap, a raise confirmed on this PC. */
async function setMonth(client: DaemonClient, amountChf: number): Promise<void> {
  const raise = amountChf * 1_000_000 > (await client.me()).monthlyCap.chfMicro;
  const sent = await client.executeCommands({
    commands: [{ name: "budget.set", params: { scope: "month", amountChf } }],
    source: "ui",
    ...(raise ? {} : { confirm: "tap" as const }),
  });
  const done =
    sent.status === "pending"
      ? await client.confirmCommand(sent.pendingId ?? "", { answer: "device" })
      : sent;
  expect(done.status, JSON.stringify(done)).toBe("done");
}

const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
  );

/**
 * W8i-chf-anchor and W8h-wf6-fakerate (money): the fake's monthly cap is the CHF figure the person
 * set, its USD at the daemon's rate (`state.chfPerUsd`), and every sentence about what is left of
 * it is said at that rate. Before, the fake kept the USD amount of 0.80 and said every figure at
 * 0.80 whatever the rate (real twin: 'w8i-fake-drift, wave 8: the fake's month figures at 1.25').
 */
describe("w8i-fake-drift, wave 8: the fake's monthly cap and what is left of it at the daemon's rate (W8i-chf-anchor, W8h-wf6-fakerate)", () => {
  it("CHF 100 set, then the rate moves to 1.25: GET /me says CHF 100.00 (USD 80), and a start above what is left is refused at 1.25 (CHF 53.13 left)", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    await setMonth(client, 100);
    expect((await client.me()).monthlyCap).toEqual({
      usdMicro: 125_000_000,
      chfMicro: 100_000_000,
    });
    daemon.state.chfPerUsd = 1.25;
    // Before: { usdMicro: 125_000_000, chfMicro: 100_000_000 } at any rate.
    expect((await client.me()).monthlyCap).toEqual({ usdMicro: 80_000_000, chfMicro: 100_000_000 });
    const [project] = await client.projects();
    const agentId = (await client.agents())[0]?.id ?? "";
    // USD 80 less the month's USD 37.50 spent: USD 42.50 left, CHF 53.13 at 1.25.
    const check = await client.startCheck(project?.id ?? "");
    expect(check.monthLeft).toEqual({ usdMicro: 42_500_000, chfMicro: 53_125_000 });
    expect(
      await refusal(
        client.startSession({
          agentId,
          projectId: project?.id ?? "",
          trigger: "manual",
          budgetUsdMicro: 50_000_000,
        }),
      ),
    ).toBe(
      // Before: "(CHF 120.00)": USD 150 left at 0.80, whatever the rate.
      "That is more than what is left of your monthly cap (CHF 53.13). Give the session less, or raise the cap in Settings.",
    );
  });

  it("the Start dialog at 1.25 after the cap was set at CHF 100: 'Left this month: CHF 53.13.'", async () => {
    const harness = createHarness();
    await setMonth(harness.client, 100);
    harness.daemon.state.chfPerUsd = 1.25;
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(dialog).toHaveTextContent("Left this month: CHF 53.13."));
    expect(within(dialog).queryByText(/CHF 120\.00/)).toBeNull();
  });
});
